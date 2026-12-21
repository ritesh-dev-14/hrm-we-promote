const prisma = require("../../config/prisma");
const ApiError = require("../../utils/ApiError");
const cloudinary = require("../../utils/cloudinary");
const {
  normalizeDepartmentName,
  getDepartmentReportFilter,
  getWeeklyPeriod,
  getWeeklyPeriodBounds,
  getMonthWeeks,
} = require("./weekly-voice-report.utils");

const parseCalendarDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
};

const calendarDateKey = (date) => new Date(date).toISOString().slice(0, 10);
const isAllowedVoiceDepartment = (departmentName) => {
  const name = String(departmentName || "").toLowerCase();
  return name.includes("seo") || name.includes("social") || name.includes("smm")
    || name.includes("marketing") || name.includes("meta");
};
const parseReportClients = (clients) => {
  if (Array.isArray(clients)) return clients;
  if (typeof clients !== "string") return [];
  try {
    const parsed = JSON.parse(clients);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const isThreeGpRecording = (file) =>
  file.mimetype === "video/3gpp" || /\.3gp$/i.test(file.originalname || "");

const isActiveVoiceProject = (project) =>
  project?.status !== "PAUSED" &&
  (project?.isRunning === true || project?.status === "ONGOING");

const activeVoiceProjectWhere = {
  status: { not: "PAUSED" },
  OR: [
    { isRunning: true },
    { status: "ONGOING" },
  ],
};

const filterReportsForActiveProjects = async (reports) => {
  if (!Array.isArray(reports) || reports.length === 0) return [];
  const projectIds = [...new Set(reports.flatMap((report) =>
    parseReportClients(report.clients)
      .map((client) => String(client?.id || ""))
      .filter(Boolean),
  ))];
  if (projectIds.length === 0) return reports;

  const activeProjects = await prisma.project.findMany({
    where: {
      id: { in: projectIds },
      ...activeVoiceProjectWhere,
    },
    select: { id: true },
  });
  const activeProjectIds = new Set(activeProjects.map((project) => String(project.id)));

  return reports.flatMap((report) => {
    const activeClients = parseReportClients(report.clients)
      .filter((client) => activeProjectIds.has(String(client?.id || "")));
    return activeClients.length > 0
      ? [{ ...report, clients: activeClients }]
      : [];
  });
};

exports.submitReport = async (user, body, files, singleFile) => {
  const { department, clients, weekNumber, year, reportType: requestedReportType, reason } = body;
  
  if (!department || !weekNumber || !year) {
    throw new ApiError(400, "Missing required fields (department, weekNumber, year)");
  }

  let rawClients = clients || [];
  if (typeof rawClients === "string") {
    try {
      rawClients = JSON.parse(rawClients);
    } catch {
      throw new ApiError(400, "A valid project list is required.");
    }
  }
  if (!Array.isArray(rawClients)) {
    throw new ApiError(400, "A valid project list is required.");
  }
  const parsedClients = rawClients.map((client) => ({
    ...client,
    ...(reason && reason.trim() ? { reason: reason.trim() } : {}),
  }));
  if (parsedClients.length > 0) {
    const projectIds = [...new Set(parsedClients.map((client) => String(client.id)).filter(Boolean))];
    if (projectIds.length > 0) {
      const activeProjects = await prisma.project.findMany({
        where: {
          id: { in: projectIds },
          ...activeVoiceProjectWhere,
        },
        select: { id: true },
      });
      if (activeProjects.length !== projectIds.length) {
        throw new ApiError(400, "One or more projects are deactivated or not active.");
      }
    }
  }
  const scheduledDate = body.scheduledDate ? parseCalendarDate(body.scheduledDate) : null;
  if (body.scheduledDate && !scheduledDate) {
    throw new ApiError(400, "A valid scheduled report date is required.");
  }
  if (scheduledDate) {
    const period = getWeeklyPeriod(scheduledDate);
    if (Number(weekNumber) !== period.weekNumber || Number(year) !== period.year) {
      throw new ApiError(400, "The selected report week does not match the scheduled date.");
    }
    if (parsedClients.length === 0 || parsedClients.some((client) => !client.id)) {
      throw new ApiError(400, "A scheduled project is required for this report.");
    }
    const scheduledEntries = await prisma.weeklyVoiceCalendarEntry.findMany({
      where: {
        date: scheduledDate,
        projectId: { in: parsedClients.map((client) => String(client.id)) },
        project: { assignments: { some: { managerId: user.id } } },
      },
      select: { projectId: true },
    });
    const scheduledProjectIds = new Set(scheduledEntries.map((entry) => entry.projectId));
    if (parsedClients.some((client) => !scheduledProjectIds.has(String(client.id)))) {
      throw new ApiError(400, "One or more projects are not assigned to you for that report date.");
    }
  }

  // Extract audio file if provided
  let audioFiles = [];
  if (singleFile) {
    audioFiles = [singleFile];
  } else if (files?.audio) {
    audioFiles = Array.isArray(files.audio) ? files.audio : [files.audio];
  } else if (Array.isArray(files)) {
    audioFiles = files.filter(
      (f) =>
        f.fieldname === "audio" ||
        f.fieldname === "audio[]" ||
        f.mimetype.startsWith("audio/") ||
        f.mimetype === "video/mp4" ||
        isThreeGpRecording(f)
    );
  }

  // Extract screenshot files if provided
  let screenshotFiles = [];
  if (files?.screenshots) {
    screenshotFiles = Array.isArray(files.screenshots) ? files.screenshots : [files.screenshots];
  } else if (Array.isArray(files)) {
    screenshotFiles = files.filter(
      (f) =>
        f.fieldname === "screenshots" ||
        f.fieldname === "screenshots[]" ||
        f.mimetype.startsWith("image/")
    );
  }

  // Determine report type
  let reportType = requestedReportType;
  if (!reportType) {
    if (audioFiles.length > 0) {
      reportType = "VOICE";
    } else if (screenshotFiles.length > 0) {
      reportType = "SCREENSHOTS";
    } else {
      throw new ApiError(400, "Please provide either a voice recording, conversation screenshots, or reason why unable to submit.");
    }
  }

  let audioUrls = [];
  let screenshotUrls = [];

  if (reportType === "UNABLE_TO_SUBMIT") {
    if (!reason || !reason.trim()) {
      throw new ApiError(400, "Please provide a reason explaining why you are unable to submit the report.");
    }
  } else if (reportType === "VOICE") {
    if (audioFiles.length === 0) {
      throw new ApiError(400, "Please upload a voice recording audio or MP4 file.");
    }
    const invalidFile = audioFiles.find((audioFile) =>
      !audioFile.mimetype?.startsWith("audio/") &&
      audioFile.mimetype !== "video/mp4" &&
      !isThreeGpRecording(audioFile) &&
      !/\.mp4$/i.test(audioFile.originalname || "")
    );
    if (invalidFile) throw new ApiError(400, "Please upload supported audio, MP4, or 3GP files.");

    const uploadedAudioUrls = await Promise.all(
      audioFiles.map((audioFile) =>
        cloudinary.uploadBuffer(audioFile.buffer, {
          folder: "weekly_voice_reports",
          resource_type: "video"
        })
      )
    );
    audioUrls = uploadedAudioUrls.map((result, index) => {
      if (isThreeGpRecording(audioFiles[index])) {
        return cloudinary.getVideoDeliveryUrl(result.public_id, "mp4");
      }
      return result.secure_url;
    });
  } else if (reportType === "SCREENSHOTS") {
    if (!screenshotFiles || screenshotFiles.length === 0) {
      throw new ApiError(400, "Please upload at least one conversation screenshot.");
    }
    const uploadPromises = screenshotFiles.map((file) =>
      cloudinary.uploadBuffer(file.buffer, {
        folder: "weekly_voice_reports/screenshots",
        resource_type: "image"
      })
    );
    const results = await Promise.all(uploadPromises);
    screenshotUrls = results.map((r) => r.secure_url);
  } else {
    throw new ApiError(400, "Invalid report type. Expected 'VOICE', 'SCREENSHOTS', or 'UNABLE_TO_SUBMIT'.");
  }

  // Check if an existing report for this manager, weekNumber, year, and client exists (Revision / Re-submit)
  const targetClientId = parsedClients[0]?.id;
  let existingReport = null;

  if (targetClientId) {
    const reportPeriodBounds = scheduledDate
      ? getWeeklyPeriodBounds(scheduledDate)
      : null;
    const candidateReports = await prisma.weeklyVoiceReport.findMany({
      where: {
        managerId: user.id,
        OR: [
          { weekNumber: parseInt(weekNumber), year: parseInt(year), scheduledDate: null },
          ...(reportPeriodBounds
            ? [{
              scheduledDate: {
                gte: reportPeriodBounds.start,
                lt: reportPeriodBounds.end,
              },
            }]
            : []),
        ],
      }
    });

    existingReport = candidateReports.find((r) => {
      const cls = Array.isArray(r.clients)
        ? r.clients
        : typeof r.clients === "string"
        ? JSON.parse(r.clients)
        : [];
      return cls.some((c) => String(c.id) === String(targetClientId));
    });
  }

  if (existingReport) {
    return prisma.weeklyVoiceReport.update({
      where: { id: existingReport.id },
      data: {
        department,
        scheduledDate: scheduledDate || existingReport.scheduledDate,
        weekNumber: parseInt(weekNumber),
        year: parseInt(year),
        reportType,
        audioUrl: reportType === "VOICE" ? (audioUrls[0] || null) : null,
        audioUrls: reportType === "VOICE" && audioUrls.length > 0 ? audioUrls : null,
        screenshots: reportType === "SCREENSHOTS" && screenshotUrls.length > 0 ? screenshotUrls : null,
        status: reportType === "UNABLE_TO_SUBMIT" ? "Unable to Submit" : "Submitted",
        qaStatus: "PENDING", // Resets QA review back to PENDING so QA reviews the updated submission!
        qaFeedback: null,    // Clears the revision feedback
        qaReviewedAt: null,
        qaReviewerId: null,
        clients: parsedClients,
        updatedAt: new Date()
      }
    });
  }

  const report = await prisma.weeklyVoiceReport.create({
    data: {
      managerId: user.id,
      department,
      scheduledDate,
      reportType,
      audioUrl: audioUrls[0] || null,
      audioUrls: audioUrls.length > 0 ? audioUrls : null,
      screenshots: screenshotUrls.length > 0 ? screenshotUrls : null,
      status: reportType === "UNABLE_TO_SUBMIT" ? "Unable to Submit" : "Submitted",
      qaStatus: "PENDING",
      weekNumber: parseInt(weekNumber),
      year: parseInt(year),
      clients: parsedClients
    }
  });

  return report;
};

exports.getActiveClients = async (user) => {
  const assignments = await prisma.projectAssignment.findMany({
    where: { managerId: user.id },
    include: {
      project: {
        include: {
          department: true,
        },
      },
    },
  });

  return assignments
    .map(a => a.project)
    .filter(isActiveVoiceProject);
};

exports.getMyReports = async (user, query) => {
  const { weekNumber, year } = query || {};
  const assignments = await prisma.projectAssignment.findMany({
    where: { managerId: user.id },
    select: {
      projectId: true,
      project: {
        select: {
          assignments: { select: { managerId: true } },
        },
      },
    },
  });
  const projectIds = new Set(assignments.map((assignment) => String(assignment.projectId)));
  const managerIds = [...new Set([
    user.id,
    ...assignments.flatMap((assignment) =>
      (assignment.project?.assignments || []).map((projectAssignment) => projectAssignment.managerId),
    ),
  ])];
  const where = { managerId: { in: managerIds } };
  if (weekNumber) where.weekNumber = parseInt(weekNumber);
  if (year) where.year = parseInt(year);

  const reports = await prisma.weeklyVoiceReport.findMany({
    where,
    include: {
      manager: { select: { id: true, name: true, employeeId: true } },
    },
    orderBy: { createdAt: 'desc' }
  });
  const sharedProjectReports = reports
    .map((report) => ({
      ...report,
      clients: parseReportClients(report.clients)
        .filter((client) => projectIds.has(String(client?.id || ""))),
      isOwnReport: report.managerId === user.id,
    }))
    .filter((report) => report.clients.length > 0);
  return filterReportsForActiveProjects(sharedProjectReports);
};

exports.getCalendar = async (user, query = {}) => {
  const canManageCalendar = ["ADMIN", "HR"].includes(String(user.role || "").toUpperCase())
    || (user.roles || []).some((role) => ["ADMIN", "HR"].includes(String(role).toUpperCase()));
  const isManager = String(user.role || "").toUpperCase() === "MANAGER"
    || (user.roles || []).some((role) => String(role).toUpperCase() === "MANAGER");
  if (!canManageCalendar && !isManager) {
    throw new ApiError(403, "You are not allowed to view the weekly voice calendar.");
  }

  const from = parseCalendarDate(query.from);
  const to = parseCalendarDate(query.to);
  if (!from || !to || from > to) {
    throw new ApiError(400, "Valid from and to dates are required.");
  }
  const toExclusive = new Date(to.getTime() + 24 * 60 * 60 * 1000);
  const entries = await prisma.weeklyVoiceCalendarEntry.findMany({
    where: {
      date: { gte: from, lt: toExclusive },
      ...(isManager && !canManageCalendar
        ? { project: { assignments: { some: { managerId: user.id } } } }
        : {}),
    },
    include: {
      project: {
        select: {
          id: true,
          projectName: true,
          clientName: true,
          status: true,
          isRunning: true,
          department: { select: { id: true, name: true } },
          assignments: {
            select: { manager: { select: { id: true, name: true, employeeId: true } } },
          },
        },
      },
    },
    orderBy: [{ date: "asc" }, { project: { projectName: "asc" } }],
  });
  const activeEntries = entries.filter((entry) =>
    isActiveVoiceProject(entry.project),
  );
  if (activeEntries.length === 0) return [];

  const periodByDate = new Map(
    activeEntries.map((entry) => [calendarDateKey(entry.date), getWeeklyPeriod(entry.date)]),
  );
  const periods = [...new Map(
    [...periodByDate.values()].map((period) => [`${period.year}:${period.weekNumber}`, period]),
  ).values()];
  const reportDateRanges = [...new Map(
    activeEntries.map((entry) => {
      const bounds = getWeeklyPeriodBounds(entry.date);
      return [`${bounds.start.toISOString()}:${bounds.end.toISOString()}`, bounds];
    }),
  ).values()];
  const managerIds = [...new Set(activeEntries.flatMap((entry) =>
    entry.project.assignments.map((assignment) => assignment.manager.id),
  ))];
  const reports = managerIds.length > 0
    ? await prisma.weeklyVoiceReport.findMany({
      where: {
        managerId: { in: managerIds },
        OR: [
          ...periods.map(({ year, weekNumber }) => ({ year, weekNumber })),
          ...reportDateRanges.map((range) => ({
            scheduledDate: { gte: range.start, lt: range.end },
          })),
        ],
      },
      include: {
        manager: { select: { id: true, name: true, employeeId: true } },
      },
      orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
    })
    : [];

  return activeEntries.map((entry) => {
    const period = periodByDate.get(calendarDateKey(entry.date));
    const projectReports = reports.flatMap((report) => {
      const reportPeriod = report.scheduledDate
        ? getWeeklyPeriod(report.scheduledDate)
        : { year: report.year, weekNumber: report.weekNumber };
      if (reportPeriod.year !== period.year || reportPeriod.weekNumber !== period.weekNumber) return [];
      const client = parseReportClients(report.clients)
        .find((item) => String(item.id) === String(entry.projectId));
      if (!client) return [];
      return [{
        id: report.id,
        managerId: report.managerId,
        manager: report.manager,
        reportType: report.reportType,
        audioUrl: report.audioUrl,
        audioUrls: report.audioUrls,
        screenshots: report.screenshots,
        status: report.status,
        qaStatus: report.qaStatus,
        qaFeedback: report.qaFeedback,
        reason: client.reason || null,
        createdAt: report.createdAt,
        updatedAt: report.updatedAt,
      }];
    });

    return {
      id: entry.id,
      date: calendarDateKey(entry.date),
      weekNumber: period.weekNumber,
      year: period.year,
      projectId: entry.projectId,
      project: {
        ...entry.project,
        department: entry.project.department
          ? {
            ...entry.project.department,
            name: normalizeDepartmentName(entry.project.department.name),
          }
          : null,
      },
      reports: projectReports,
    };
  });
};

exports.saveCalendar = async (user, body = {}) => {
  const canManageCalendar = ["ADMIN", "HR"].includes(String(user.role || "").toUpperCase())
    || (user.roles || []).some((role) => ["ADMIN", "HR"].includes(String(role).toUpperCase()));
  if (!canManageCalendar) {
    throw new ApiError(403, "Only HR or Admin can manage the weekly voice calendar.");
  }
  const rawDates = Array.isArray(body.dates) ? body.dates : [body.date];
  const projectIds = Array.isArray(body.projectIds) ? body.projectIds : [];
  if (rawDates.length < 1 || rawDates.length > 31 || projectIds.some((id) => typeof id !== "string")) {
    throw new ApiError(400, "Select between 1 and 31 valid dates and provide a project list.");
  }
  const parsedDates = rawDates.map(parseCalendarDate);
  if (parsedDates.some((date) => !date)) {
    throw new ApiError(400, "Select between 1 and 31 valid dates and provide a project list.");
  }
  const dates = [...new Map(parsedDates.map((date) => [calendarDateKey(date), date])).values()];
  const uniqueProjectIds = [...new Set(projectIds)];
  if (uniqueProjectIds.length > 0) {
    const projects = await prisma.project.findMany({
      where: {
        id: { in: uniqueProjectIds },
        ...activeVoiceProjectWhere,
      },
      select: { id: true, department: { select: { name: true } } },
    });
    if (projects.length !== uniqueProjectIds.length) {
      throw new ApiError(400, "One or more selected projects are not active or were not found.");
    }
    if (projects.some(({ department }) => !isAllowedVoiceDepartment(department?.name))) {
      throw new ApiError(400, "Only Meta Ads/Marketing, SEO, and Social Media projects can be scheduled.");
    }
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.weeklyVoiceCalendarEntry.deleteMany({ where: { date: { in: dates } } });
    if (uniqueProjectIds.length > 0) {
      await transaction.weeklyVoiceCalendarEntry.createMany({
        data: dates.flatMap((date) => uniqueProjectIds.map((projectId) => ({
          projectId,
          date,
          createdById: user.id,
        }))),
        skipDuplicates: true,
      });
    }
  });
  const dateKeys = dates.map(calendarDateKey).sort();
  const entries = await exports.getCalendar(user, { from: dateKeys[0], to: dateKeys[dateKeys.length - 1] });
  const selectedDates = new Set(dateKeys);
  return entries.filter((entry) => selectedDates.has(entry.date));
};

exports.getUploads = async (user) => {
  const canViewAll = ["ADMIN", "HR", "EA", "COORDINATOR"].includes(String(user.role || "").toUpperCase())
    || (user.roles || []).some((role) => ["ADMIN", "HR", "EA", "COORDINATOR"].includes(String(role).toUpperCase()));
  const isManager = String(user.role || "").toUpperCase() === "MANAGER"
    || (user.roles || []).some((role) => String(role).toUpperCase() === "MANAGER");
  if (!canViewAll && !isManager) {
    throw new ApiError(403, "You are not allowed to view weekly voice report uploads.");
  }
  return prisma.weeklyVoiceReport.findMany({
    where: canViewAll ? {} : { managerId: user.id },
    include: {
      manager: { select: { id: true, name: true, employeeId: true } },
    },
    orderBy: [{ year: "desc" }, { weekNumber: "desc" }, { updatedAt: "desc" }],
  });
};

exports.getAllReports = async (query) => {
  const { department, weekNumber, year, reportType } = query;
  const where = {};
  const filters = [];

  if (department) filters.push(getDepartmentReportFilter(department));
  if (weekNumber) {
    const targetWeekNumber = parseInt(weekNumber);
    const targetYear = year ? parseInt(year) : null;
    const matchingWeek = targetYear
      ? Array.from({ length: 12 }, (_, monthIndex) => getMonthWeeks(targetYear, monthIndex))
        .flat()
        .find((week) => week.weekNumber === targetWeekNumber)
      : null;
    const reportPeriodFilter = { weekNumber: targetWeekNumber };
    if (targetYear) reportPeriodFilter.year = targetYear;
    if (matchingWeek) {
      const end = new Date(matchingWeek.endDate.getTime() + 24 * 60 * 60 * 1000);
      filters.push({
        OR: [
          { ...reportPeriodFilter, scheduledDate: null },
          { scheduledDate: { gte: matchingWeek.startDate, lt: end } },
        ],
      });
    } else {
      filters.push(reportPeriodFilter);
    }
  } else if (year) {
    where.year = parseInt(year);
  }
  if (reportType) where.reportType = reportType;
  if (filters.length === 1) Object.assign(where, filters[0]);
  if (filters.length > 1) where.AND = filters;

  const reports = await prisma.weeklyVoiceReport.findMany({
    where,
    include: {
      manager: {
        select: {
          id: true,
          name: true,
          email: true,
          employeeId: true
        }
      }
    },
    orderBy: { createdAt: 'desc' }
  });
  return filterReportsForActiveProjects(reports);
};

exports.getQAMetaAdsTracking = async (query) => {
  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1; // 1-12

  const year = query.year ? parseInt(query.year) : currentYear;
  const month = query.month ? parseInt(query.month) : currentMonth;

  // Month metadata
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const months = monthNames.map((name, idx) => ({
    monthIndex: idx + 1,
    name,
    isCurrent: year === currentYear && idx + 1 === currentMonth
  }));

  // Calculate the app's seven-day date blocks in the selected month.
  const monthIndex = month - 1;
  const weekChunks = getMonthWeeks(year, monthIndex);

  // Get active Meta Ads projects
  const activeProjects = await prisma.project.findMany({
    where: {
      ...activeVoiceProjectWhere,
      department: {
        name: {
          in: ["Marketing", "Marketing Department", "Meta Ads", "Meta Ads Department"]
        }
      }
    },
    include: {
      assignments: {
        include: {
          manager: {
            select: { id: true, name: true, email: true, employeeId: true }
          }
        }
      }
    },
    orderBy: { projectName: "asc" }
  });

  // Fetch reports for each weekly date block in the selected month.
  const rawReports = await prisma.weeklyVoiceReport.findMany({
    where: {
      OR: weekChunks.flatMap((week) => [
        { year: week.year, weekNumber: week.weekNumber },
        {
          scheduledDate: {
            gte: week.startDate,
            lt: new Date(week.endDate.getTime() + 24 * 60 * 60 * 1000),
          },
        },
      ]),
    },
    include: {
      manager: {
        select: { id: true, name: true, email: true, employeeId: true }
      }
    },
    orderBy: { createdAt: "desc" }
  });

  // Fetch QA reviewers if any
  const reviewerIds = [...new Set(rawReports.map((r) => r.qaReviewerId).filter(Boolean))];
  const reviewers = reviewerIds.length > 0
    ? await prisma.user.findMany({
        where: { id: { in: reviewerIds } },
        select: { id: true, name: true, email: true }
      })
    : [];
  const reviewerMap = new Map(reviewers.map((u) => [u.id, u]));

  const reports = rawReports.map((r) => ({
    ...r,
    qaReviewer: r.qaReviewerId ? reviewerMap.get(r.qaReviewerId) || null : null
  }));

  // Build weekly summaries
  const weeks = weekChunks.map((c, idx) => {
    const weekNum = c.weekNumber;

    const weekReports = reports.filter((report) => {
      const reportPeriod = report.scheduledDate
        ? getWeeklyPeriod(report.scheduledDate)
        : { year: report.year, weekNumber: report.weekNumber };
      return reportPeriod.year === c.year && reportPeriod.weekNumber === weekNum;
    });

    // Map which projects are submitted in this week
    const submittedProjects = [];
    const submittedProjectIds = new Set();

    weekReports.forEach((report) => {
      const clientList = Array.isArray(report.clients)
        ? report.clients
        : typeof report.clients === "string"
        ? JSON.parse(report.clients)
        : [];

      clientList.forEach((cl) => {
        if (cl?.id && !submittedProjectIds.has(String(cl.id))) {
          submittedProjectIds.add(String(cl.id));
          const projectMatch = activeProjects.find((p) => String(p.id) === String(cl.id));
          submittedProjects.push({
            projectId: cl.id,
            projectName: cl.name || projectMatch?.projectName || projectMatch?.clientName || "Unknown Project",
            project: projectMatch || null,
            reportId: report.id,
            reportType: report.reportType,
            audioUrl: report.audioUrl,
            screenshots: report.screenshots || [],
            status: report.status,
            reason: cl.reason || (report.reportType === "UNABLE_TO_SUBMIT" ? report.status : null),
            qaStatus: report.qaStatus || "PENDING",
            qaFeedback: report.qaFeedback,
            qaReviewedAt: report.qaReviewedAt,
            qaReviewer: report.qaReviewer,
            submittedAt: report.updatedAt || report.createdAt,
            manager: report.manager
          });
        }
      });
    });

    // Unsubmitted projects
    const unsubmittedProjects = activeProjects
      .filter((p) => !submittedProjectIds.has(String(p.id)))
      .map((p) => ({
        projectId: p.id,
        projectName: p.projectName || p.clientName,
        clientName: p.clientName,
        status: p.status,
        manager: p.assignments?.[0]?.manager || null
      }));

    return {
      weekIndex: idx + 1,
      weekLabel: c.label,
      weekNumber: weekNum,
      year: c.year,
      startDay: c.startDay,
      endDay: c.endDay,
      startDate: c.startDate.toISOString(),
      endDate: c.endDate.toISOString(),
      stats: {
        totalProjects: activeProjects.length,
        submittedCount: submittedProjects.length,
        unsubmittedCount: unsubmittedProjects.length,
        approvedCount: submittedProjects.filter((sp) => sp.qaStatus === "APPROVED").length,
        rejectedCount: submittedProjects.filter((sp) => sp.qaStatus === "REJECTED").length,
        pendingReviewCount: submittedProjects.filter((sp) => sp.qaStatus === "PENDING").length,
        unableToSubmitCount: submittedProjects.filter((sp) => sp.reportType === "UNABLE_TO_SUBMIT" || sp.status === "Unable to Submit").length
      },
      submittedProjects,
      unsubmittedProjects
    };
  });

  return {
    year,
    selectedMonth: month,
    monthName: monthNames[monthIndex],
    months,
    weeks,
    totalActiveProjects: activeProjects.length
  };
};

exports.reviewReportByQA = async (reportId, user, body) => {
  const { qaStatus, qaFeedback } = body;
  if (!["APPROVED", "REJECTED", "PENDING"].includes(qaStatus)) {
    throw new ApiError(400, "qaStatus must be APPROVED, REJECTED, or PENDING");
  }

  const existing = await prisma.weeklyVoiceReport.findUnique({
    where: { id: reportId }
  });
  if (!existing) {
    throw new ApiError(404, "Weekly report not found");
  }

  const updated = await prisma.weeklyVoiceReport.update({
    where: { id: reportId },
    data: {
      qaStatus,
      qaFeedback: qaFeedback !== undefined ? qaFeedback : existing.qaFeedback,
      qaReviewedAt: new Date(),
      qaReviewerId: user.id
    },
    include: {
      manager: {
        select: { id: true, name: true, email: true, employeeId: true }
      }
    }
  });

  const reviewer = await prisma.user.findUnique({
    where: { id: user.id },
    select: { id: true, name: true, email: true }
  });

  return {
    ...updated,
    qaReviewer: reviewer || null
  };
};
