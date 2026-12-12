const prisma = require("../../config/prisma");
const ApiError = require("../../utils/ApiError");
const ERRORS = require("../../utils/errors");
const cloudinary = require("../../utils/cloudinary");

const SEO_DEPARTMENTS = ["SEO", "SEO Department", "Seo Department"];
const hasRole = (user, role) =>
  (user.roles?.length ? user.roles : [user.role])
    .some((userRole) => String(userRole).toUpperCase() === role);
const SEO_CALENDAR_PROJECT_INCLUDE = {
  project: {
    select: {
      id: true,
      projectName: true,
      clientName: true,
      assignments: {
        select: {
          manager: { select: { id: true, name: true, employeeId: true } },
        },
      },
    },
  },
};

const parseCalendarDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return null;
  }
  return date;
};

const calendarDateKey = (date) => new Date(date).toISOString().slice(0, 10);
const normalizeCalendarDate = (date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const parseOptionalPageNumber = (value) => {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const pageNumber = Number(value);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 999999) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid page number is required.",
    });
  }
  return pageNumber;
};

const requireScheduledSeoReport = async (projectId, reportDate) => {
  const scheduledEntry = await prisma.seoCalendarEntry.findUnique({
    where: {
      projectId_date: {
        projectId,
        date: normalizeCalendarDate(reportDate),
      },
    },
  });
  if (!scheduledEntry) {
    throw new ApiError(400, "This project is not scheduled for an SEO report on that date.");
  }
};

const formatReport = (report) => ({
  id: report.id,
  projectId: report.projectId,
  managerId: report.managerId,
  keywords: report.keywords,
  clientContactNumber: report.clientContactNumber,
  rankingNo: report.rankingNo,
  pageNumber: report.pageNumber,
  checkDate: report.checkDate,
  sheetUrl: report.sheetUrl,
  screenshotUrl: report.screenshotUrl,
  screenshotPublicId: report.screenshotPublicId,
  remarks: report.remarks,
  createdAt: report.createdAt,
  updatedAt: report.updatedAt,
  manager: report.manager
    ? {
        id: report.manager.id,
        name: report.manager.name,
        employeeId: report.manager.employeeId,
        role: report.manager.role,
      }
    : null,
  project: report.project
    ? {
        id: report.project.id,
        projectName: report.project.projectName,
      clientName: report.project.clientName || null,
        department: report.project.department || null,
      }
    : null,
});

exports.createSeoReport = async (user, body, file) => {
  if (!hasRole(user, "MANAGER")) {
    throw new ApiError(403, {
      code: ERRORS.AUTH.ACCESS_DENIED.code,
      message: "Only managers can submit SEO reports.",
    });
  }

  if (!file) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Screenshot is required.",
    });
  }

  // Validate required fields
  if (
    !body.projectId ||
    !body.keywords ||
    body.rankingNo === undefined ||
    body.rankingNo === null ||
    String(body.rankingNo).trim() === "" ||
    !body.checkDate ||
    !body.sheetUrl
  ) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "projectId, keywords, rankingNo, checkDate, and sheetUrl are required.",
    });
  }
  const pageNumber = parseOptionalPageNumber(body.pageNumber);

  const checkDate = new Date(body.checkDate);
  if (Number.isNaN(checkDate.getTime())) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid check date is required.",
    });
  }

  const rankingNo = Number(body.rankingNo);
  if (!Number.isInteger(rankingNo) || rankingNo < 0 || rankingNo > 9999) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid ranking number is required.",
    });
  }

  let sheetUrl;
  if (typeof body.sheetUrl !== "string") {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid online spreadsheet link is required.",
    });
  }
  try {
    sheetUrl = new URL(body.sheetUrl);
  } catch {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid online spreadsheet link is required.",
    });
  }
  if (!["http:", "https:"].includes(sheetUrl.protocol)) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "The spreadsheet link must use HTTP or HTTPS.",
    });
  }

  const project = await prisma.project.findUnique({
    where: { id: body.projectId },
    include: {
      department: true,
      assignments: true,
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });8
  }

  if (!SEO_DEPARTMENTS.some((d) => project.department?.name?.toLowerCase().includes("seo"))) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "SEO reports can only be submitted for SEO department projects.",
    });
  }

  // Check manager is assigned to this project
  const isAssigned = project.assignments.some(
    (a) => a.managerId === user.id
  );
  if (!isAssigned) {
    throw new ApiError(403, {
      code: ERRORS.AUTH.ACCESS_DENIED.code,
      message: "You are not assigned to this project.",
    });
  }

  await requireScheduledSeoReport(project.id, checkDate);

  // Parse keywords (could be JSON string or array)
  let keywords = body.keywords;
  if (typeof keywords === "string") {
    try {
      keywords = JSON.parse(keywords);
    } catch {
      keywords = [keywords];
    }
  }
  if (!Array.isArray(keywords) || keywords.length === 0) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "At least one keyword is required.",
    });
  }

  // Upload screenshot to Cloudinary
  let screenshotUrl = "";
  let screenshotPublicId = null;
  try {
    const result = await cloudinary.uploadBuffer(file.buffer, {
      folder: "seo-reports",
      resource_type: "image",
    });
    screenshotUrl = result.secure_url;
    screenshotPublicId = result.public_id;
  } catch (uploadErr) {
    throw new ApiError(500, {
      code: ERRORS.SERVER.INTERNAL_ERROR.code,
      message: `Screenshot upload failed: ${uploadErr.message}`,
    });
  }

  const report = await prisma.seoReport.create({
    data: {
      projectId: body.projectId,
      managerId: user.id,
      clientContactNumber: body.clientContactNumber || null,
      keywords,
      rankingNo,
      pageNumber,
      checkDate,
      sheetUrl: sheetUrl.toString(),
      screenshotUrl,
      screenshotPublicId,
      remarks: body.remarks || null,
    },
    include: {
      manager: {
        select: { id: true, name: true, employeeId: true, role: true },
      },
      project: {
        select: {
          id: true,
          projectName: true,
          department: { select: { id: true, name: true } },
        },
      },
    },
  });

  return formatReport(report);
};

exports.createUnableSubmission = async (user, body, file) => {
  if (!hasRole(user, "MANAGER")) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const reportDate = typeof body.reportDate === "string" ? body.reportDate.trim() : "";
  if (!body.projectId || !reason || reason.length > 2000 || !reportDate || !file) {
    throw new ApiError(400, "Project, report date, reason, and screenshot are required.");
  }
  if (!file.mimetype?.startsWith("image/")) {
    throw new ApiError(400, "The evidence file must be an image.");
  }
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDate);
  const date = dateMatch
    ? new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3])))
    : null;
  if (!date || date.toISOString().slice(0, 10) !== reportDate) {
    throw new ApiError(400, "A valid report date is required.");
  }

  const project = await prisma.project.findUnique({
    where: { id: body.projectId },
    include: { department: true, assignments: true },
  });
  if (!project) {
    throw new ApiError(404, "Project not found.");
  }
  if (!project.department?.name?.toLowerCase().includes("seo")) {
    throw new ApiError(400, "Unable-to-submit entries can only be added to SEO projects.");
  }
  if (!project.assignments.some((assignment) => assignment.managerId === user.id)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  await requireScheduledSeoReport(project.id, date);

  const nextDate = new Date(date.getTime() + 24 * 60 * 60 * 1000);
  const existingReport = await prisma.seoReport.findFirst({
    where: {
      projectId: project.id,
      managerId: user.id,
      checkDate: { gte: date, lt: nextDate },
    },
  });
  if (existingReport) {
    throw new ApiError(409, "An SEO report has already been submitted for this date.");
  }
  const existingUnableSubmission = await prisma.seoUnableSubmission.findUnique({
    where: {
      projectId_managerId_reportDate: {
        projectId: project.id,
        managerId: user.id,
        reportDate: date,
      },
    },
  });
  if (existingUnableSubmission) {
    throw new ApiError(409, "An unable-to-submit entry already exists for this date.");
  }

  let uploadedScreenshot;
  try {
    uploadedScreenshot = await cloudinary.uploadBuffer(file.buffer, {
      folder: "seo-reports/unable-to-submit",
      resource_type: "image",
    });
  } catch (uploadErr) {
    throw new ApiError(500, `Screenshot upload failed: ${uploadErr.message}`);
  }

  try {
    const submission = await prisma.seoUnableSubmission.create({
      data: {
        projectId: project.id,
        managerId: user.id,
        reportDate: date,
        reason,
        screenshotUrl: uploadedScreenshot.secure_url,
        screenshotPublicId: uploadedScreenshot.public_id,
      },
      include: {
        manager: { select: { id: true, name: true, employeeId: true, role: true } },
      },
    });
    return {
      id: submission.id,
      projectId: submission.projectId,
      managerId: submission.managerId,
      reportDate: submission.reportDate,
      reason: submission.reason,
      screenshotUrl: submission.screenshotUrl,
      createdAt: submission.createdAt,
      manager: submission.manager,
    };
  } catch (error) {
    if (error.code === "P2002") {
      throw new ApiError(409, "An unable-to-submit entry already exists for this date.");
    }
    throw error;
  }
};

exports.getUnableSubmissions = async (user, projectId) => {
  const canViewAllReports = ["ADMIN", "HR", "EA", "COORDINATOR"].some((role) =>
    hasRole(user, role),
  );
  const isManager = hasRole(user, "MANAGER");
  if (!canViewAllReports && !isManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  if (!projectId) {
    throw new ApiError(400, "projectId query param is required.");
  }
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { assignments: true },
  });
  if (!project) {
    throw new ApiError(404, "Project not found.");
  }
  if (isManager && !canViewAllReports && !project.assignments.some((assignment) => assignment.managerId === user.id)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  const submissions = await prisma.seoUnableSubmission.findMany({
    where: { projectId },
    orderBy: { reportDate: "desc" },
    include: {
      manager: { select: { id: true, name: true, employeeId: true, role: true } },
    },
  });
  return submissions.map((submission) => ({
    id: submission.id,
    projectId: submission.projectId,
    managerId: submission.managerId,
    reportDate: submission.reportDate,
    reason: submission.reason,
    screenshotUrl: submission.screenshotUrl,
    createdAt: submission.createdAt,
    manager: submission.manager,
  }));
};

exports.updateSeoReport = async (user, reportId, body, file) => {
  if (!hasRole(user, "MANAGER")) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const existingReport = await prisma.seoReport.findUnique({
    where: { id: reportId },
    include: { project: { include: { assignments: true } } },
  });

  if (!existingReport) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "SEO report not found.",
    });
  }
  if (existingReport.managerId !== user.id) {
    throw new ApiError(403, {
      code: ERRORS.AUTH.ACCESS_DENIED.code,
      message: "You can only edit SEO reports that you submitted.",
    });
  }
  if (!existingReport.project.assignments.some((assignment) => assignment.managerId === user.id)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  let keywords = body.keywords;
  if (typeof keywords === "string") {
    try {
      keywords = JSON.parse(keywords);
    } catch {
      keywords = [keywords];
    }
  }
  if (!Array.isArray(keywords) || keywords.length === 0 || keywords.some((keyword) => typeof keyword !== "string" || !keyword.trim())) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "At least one keyword is required.",
    });
  }

  const rankingNo = Number(body.rankingNo);
  if (String(body.rankingNo ?? "").trim() === "" || !Number.isInteger(rankingNo) || rankingNo < 0 || rankingNo > 9999) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid ranking number is required.",
    });
  }
  const pageNumber = body.pageNumber === undefined
    ? existingReport.pageNumber
    : parseOptionalPageNumber(body.pageNumber);

  const checkDate = new Date(body.checkDate);
  if (!body.checkDate || Number.isNaN(checkDate.getTime())) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid check date is required.",
    });
  }
  if (calendarDateKey(checkDate) !== calendarDateKey(existingReport.checkDate)) {
    await requireScheduledSeoReport(existingReport.projectId, checkDate);
  }

  if (typeof body.sheetUrl !== "string") {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid online spreadsheet link is required.",
    });
  }
  let sheetUrl;
  try {
    sheetUrl = new URL(body.sheetUrl);
  } catch {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A valid online spreadsheet link is required.",
    });
  }
  if (!["http:", "https:"].includes(sheetUrl.protocol)) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "The spreadsheet link must use HTTP or HTTPS.",
    });
  }

  let screenshotUrl = existingReport.screenshotUrl;
  let screenshotPublicId = existingReport.screenshotPublicId;
  if (file) {
    try {
      const result = await cloudinary.uploadBuffer(file.buffer, {
        folder: "seo-reports",
        resource_type: "image",
      });
      screenshotUrl = result.secure_url;
      screenshotPublicId = result.public_id;
    } catch (uploadErr) {
      throw new ApiError(500, {
        code: ERRORS.SERVER.INTERNAL_ERROR.code,
        message: `Screenshot upload failed: ${uploadErr.message}`,
      });
    }
  }

  const updatedReport = await prisma.seoReport.update({
    where: { id: reportId },
    data: {
      clientContactNumber: body.clientContactNumber || null,
      keywords: keywords.map((keyword) => keyword.trim()),
      rankingNo,
      pageNumber,
      checkDate,
      sheetUrl: sheetUrl.toString(),
      remarks: body.remarks || null,
      screenshotUrl,
      screenshotPublicId,
    },
    include: {
      manager: {
        select: { id: true, name: true, employeeId: true, role: true },
      },
      project: {
        select: {
          id: true,
          projectName: true,
          department: { select: { id: true, name: true } },
        },
      },
    },
  });

  return formatReport(updatedReport);
};

exports.getSeoReports = async (user, projectId) => {
  const canViewAllReports = ["ADMIN", "HR", "EA", "COORDINATOR"].some((role) =>
    hasRole(user, role),
  );
  const isManager = hasRole(user, "MANAGER");
  if (!canViewAllReports && !isManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { assignments: true },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  if (isManager && !canViewAllReports) {
    const isAssigned = project.assignments.some(
      (a) => a.managerId === user.id
    );
    if (!isAssigned) {
      throw new ApiError(403, {
        code: ERRORS.AUTH.ACCESS_DENIED.code,
        message: "You are not assigned to this project.",
      });
    }
  }

  const reports = await prisma.seoReport.findMany({
    where: { projectId },
    orderBy: { checkDate: "desc" },
    include: {
      manager: {
        select: { id: true, name: true, employeeId: true, role: true },
      },
      project: {
        select: {
          id: true,
          projectName: true,
          department: { select: { id: true, name: true } },
        },
      },
    },
  });

  return reports.map(formatReport);
};

exports.getSeoUploads = async (user) => {
  const canViewAllReports = ["ADMIN", "HR", "EA", "COORDINATOR"].some((role) =>
    hasRole(user, role),
  );
  const isManager = hasRole(user, "MANAGER");
  if (!canViewAllReports && !isManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const reports = await prisma.seoReport.findMany({
    where: isManager && !canViewAllReports
      ? { project: { assignments: { some: { managerId: user.id } } } }
      : {},
    orderBy: [{ checkDate: "desc" }, { createdAt: "desc" }],
    include: {
      manager: {
        select: { id: true, name: true, employeeId: true, role: true },
      },
      project: {
        select: {
          id: true,
          projectName: true,
          clientName: true,
          department: { select: { id: true, name: true } },
        },
      },
    },
  });

  return reports.map(formatReport);
};

exports.getSubmittedProjectIds = async (user, query = {}) => {
  if (!["ADMIN", "HR"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const from = new Date(query.from);
  const to = new Date(query.to);
  if (!query.from || !query.to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Valid from and to date boundaries are required.",
    });
  }

  const submittedProjects = await prisma.seoReport.findMany({
    where: { createdAt: { gte: from, lt: to } },
    distinct: ["projectId"],
    select: { projectId: true },
  });

  return submittedProjects.map(({ projectId }) => projectId);
};

exports.getSeoCalendar = async (user, query = {}) => {
  const canViewAll = hasRole(user, "ADMIN") || hasRole(user, "HR");
  const isManager = hasRole(user, "MANAGER");
  if (!canViewAll && !isManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const from = parseCalendarDate(query.from);
  const to = parseCalendarDate(query.to);
  if (!from || !to || from > to) {
    throw new ApiError(400, "Valid from and to dates are required.");
  }
  const toExclusive = new Date(to.getTime() + 24 * 60 * 60 * 1000);
  const entries = await prisma.seoCalendarEntry.findMany({
    where: {
      date: { gte: from, lt: toExclusive },
      ...(isManager && !canViewAll
        ? { project: { assignments: { some: { managerId: user.id } } } }
        : {}),
    },
    include: SEO_CALENDAR_PROJECT_INCLUDE,
    orderBy: [{ date: "asc" }, { project: { projectName: "asc" } }],
  });

  if (entries.length === 0) return [];

  const reports = await prisma.seoReport.findMany({
    where: {
      projectId: { in: [...new Set(entries.map((entry) => entry.projectId))] },
      checkDate: { gte: from, lt: toExclusive },
    },
    include: {
      manager: {
        select: { id: true, name: true, employeeId: true, role: true },
      },
      project: {
        select: {
          id: true,
          projectName: true,
          department: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });
  const unableSubmissions = await prisma.seoUnableSubmission.findMany({
    where: {
      projectId: { in: [...new Set(entries.map((entry) => entry.projectId))] },
      reportDate: { gte: from, lt: toExclusive },
    },
    include: {
      manager: { select: { id: true, name: true, employeeId: true, role: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });
  const reportsByDateAndProject = new Map();
  for (const report of reports) {
    const key = `${calendarDateKey(report.checkDate)}:${report.projectId}`;
    if (!reportsByDateAndProject.has(key)) {
      reportsByDateAndProject.set(key, formatReport(report));
    }
  }
  const unableByDateAndProject = new Map();
  for (const submission of unableSubmissions) {
    const key = `${calendarDateKey(submission.reportDate)}:${submission.projectId}`;
    if (!unableByDateAndProject.has(key)) {
      unableByDateAndProject.set(key, {
        id: submission.id,
        reason: submission.reason,
        screenshotUrl: submission.screenshotUrl,
        manager: submission.manager,
      });
    }
  }

  return entries.map((entry) => ({
    id: entry.id,
    date: calendarDateKey(entry.date),
    projectId: entry.projectId,
    project: entry.project,
    report: reportsByDateAndProject.get(`${calendarDateKey(entry.date)}:${entry.projectId}`) || null,
    unableSubmission: unableByDateAndProject.get(`${calendarDateKey(entry.date)}:${entry.projectId}`) || null,
  }));
};

exports.saveSeoCalendar = async (user, body = {}) => {
  if (!hasRole(user, "ADMIN") && !hasRole(user, "HR")) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const rawDates = body.dates ?? [body.date];
  const projectIds = body.projectIds;
  if (
    !Array.isArray(rawDates) ||
    rawDates.length === 0 ||
    rawDates.length > 31 ||
    !Array.isArray(projectIds) ||
    projectIds.some((id) => typeof id !== "string" || !id)
  ) {
    throw new ApiError(400, "Select between 1 and 31 valid dates and provide a project ID list.");
  }
  const parsedDates = rawDates.map(parseCalendarDate);
  if (parsedDates.some((date) => !date)) {
    throw new ApiError(400, "Select between 1 and 31 valid dates and provide a project ID list.");
  }
  const dates = [...new Map(parsedDates.map((date) => [calendarDateKey(date), date])).values()];
  const uniqueProjectIds = [...new Set(projectIds)];

  if (uniqueProjectIds.length > 0) {
    const projects = await prisma.project.findMany({
      where: { id: { in: uniqueProjectIds } },
      select: { id: true, department: { select: { name: true } } },
    });
    if (projects.length !== uniqueProjectIds.length) {
      throw new ApiError(404, "One or more selected projects were not found.");
    }
    if (projects.some(({ department }) => !department?.name?.toLowerCase().includes("seo"))) {
      throw new ApiError(400, "SEO calendar entries can only be created for SEO projects.");
    }
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.seoCalendarEntry.deleteMany({
      where: {
        date: { in: dates },
        ...(uniqueProjectIds.length > 0 ? { projectId: { notIn: uniqueProjectIds } } : {}),
      },
    });
    if (uniqueProjectIds.length > 0) {
      await transaction.seoCalendarEntry.createMany({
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
  const entries = await exports.getSeoCalendar(user, {
    from: dateKeys[0],
    to: dateKeys[dateKeys.length - 1],
  });
  const selectedDateKeys = new Set(dateKeys);
  return entries.filter((entry) => selectedDateKeys.has(entry.date));
};

exports.deleteSeoCalendarEntry = async (user, entryId) => {
  if (!hasRole(user, "ADMIN") && !hasRole(user, "HR")) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  const entry = await prisma.seoCalendarEntry.findUnique({ where: { id: entryId } });
  if (!entry) {
    throw new ApiError(404, "SEO calendar entry not found.");
  }
  await prisma.seoCalendarEntry.delete({ where: { id: entryId } });
  return { id: entryId, deleted: true };
};

exports.getSeoReportById = async (user, reportId) => {
  const canViewAllReports = ["ADMIN", "HR", "EA", "COORDINATOR"].some((role) =>
    hasRole(user, role),
  );
  const isManager = hasRole(user, "MANAGER");
  if (!canViewAllReports && !isManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const report = await prisma.seoReport.findUnique({
    where: { id: reportId },
    include: {
      manager: {
        select: { id: true, name: true, employeeId: true, role: true },
      },
      project: {
        include: {
          department: true,
          assignments: true,
        },
      },
    },
  });

  if (!report) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "SEO report not found.",
    });
  }

  if (isManager && !canViewAllReports) {
    const isAssigned = report.project.assignments.some(
      (a) => a.managerId === user.id
    );
    if (!isAssigned) {
      throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
    }
  }

  return formatReport(report);
};

exports.deleteSeoReport = async (user, reportId) => {
  if (!["ADMIN", "HR", "EA"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const report = await prisma.seoReport.findUnique({
    where: { id: reportId },
  });

  if (!report) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "SEO report not found.",
    });
  }

  await prisma.seoReport.delete({ where: { id: reportId } });

  return { id: reportId, deleted: true };
};
