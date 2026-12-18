const prisma = require("../../config/prisma");
const ApiError = require("../../utils/ApiError");
const ERRORS = require("../../utils/errors");
const mailService = require("../mail/mail.service");
const { incrementUnread } = require("../../services/sidebarUnread.service");

// All roles that should receive upload notifications
const NOTIFIABLE_ROLES = ["EMPLOYEE", "MANAGER", "ADMIN", "HR", "COORDINATOR", "EA", "QA"];

const isTodayInIST = (date) => {
  const d = new Date(date);
  const today = new Date();
  const opts = { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" };
  return d.toLocaleDateString("en-IN", opts) === today.toLocaleDateString("en-IN", opts);
};

exports.getSubmittedProjectIds = async (user, query = {}) => {
  if (user.role !== "ADMIN") {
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

  const submittedProjects = await prisma.projectMonthlySheet.findMany({
    where: {
      OR: [
        { createdAt: { gte: from, lt: to } },
        { updatedAt: { gte: from, lt: to } },
      ],
      createdBy: { role: "MANAGER" },
    },
    distinct: ["projectId"],
    select: { projectId: true },
  });

  return submittedProjects.map(({ projectId }) => projectId);
};

const getTodayStartInIST = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return new Date(Date.UTC(Number(dateParts.year), Number(dateParts.month) - 1, Number(dateParts.day)));
};

/**
 * Notify ALL users about a today's upload sourced from the Content Calendar.
 */
const notifyAllUsersAboutMonthlySheetDay = async (project, day) => {
  const allUsers = await prisma.user.findMany({
    where: { role: { in: NOTIFIABLE_ROLES } },
    select: { id: true, name: true, email: true, role: true },
  });

  const uploadDateFormatted = new Date(day.date).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const items = [];
  if (day.contentUploadLinks && day.contentUploadLinks.length > 0) items.push({ dataType: "Content Uploads" });
  if (day.videoUploadLinks && day.videoUploadLinks.length > 0) items.push({ dataType: "Video Uploads" });

  const itemSummary = items.map((i) => i.dataType).join(", ");
  const notificationTitle = "📌 Today's Upload Alert";
  const notificationMessage = `Today's upload for "${project.projectName}" (Client: ${project.clientName || "N/A"}) is now available on the Content Calendar.${itemSummary ? ` Items: ${itemSummary}` : ""} Please review.`;

  for (const targetUser of allUsers) {
    try {
      await prisma.notification.create({
        data: {
          userId: targetUser.id,
          title: notificationTitle,
          message: notificationMessage,
          type: "TODAY_UPLOAD",
          level: "INFO",
          entityId: day.id,
        },
      });
    } catch (err) { }

    incrementUnread(targetUser.id, "projects").catch(() => { });

    if (global.io) {
      global.io.to(`user-${targetUser.id}`).emit("today-upload-popup", {
        type: "TODAY_UPLOAD",
        title: notificationTitle,
        message: notificationMessage,
        uploadId: day.id,
        projectName: project.projectName,
        clientName: project.clientName,
        totalUploads: 1,
        uploadDate: day.date,
        items,
        timestamp: new Date(),
      });
    }

    if (targetUser.email) {
      mailService
        .sendTodayUploadNotification({
          email: targetUser.email,
          userName: targetUser.name,
          projectName: project.projectName,
          uploadDate: uploadDateFormatted,
          clientName: project.clientName,
          totalUploads: 1,
          items,
          applicationUrl: process.env.APP_URL || "http://localhost:5173",
        })
        .catch(() => { });
    }
  }
};

const FREQUENCY_DEPARTMENTS = [
  "SEO",
  "Social Media",
  "Social Media Department",
];

const formatDay = (day) => ({
  id: day.id,
  date: day.date,
  reelType: day.reelType,
  postType: day.postType,
  videoType: day.videoType,
  title: day.title,
  referenceLinks: day.referenceLinks || [],
  submissionLinks: day.submissionLinks || [],
  contentUploadLinks: day.contentUploadLinks || [],
  videoUploadLinks: day.videoUploadLinks || [],
  script: day.script,
  description: day.description,
  uploadStatus: day.uploadStatus || "PENDING",
  uploadRejectReason: day.uploadRejectReason,
  uploadRetryDate: day.uploadRetryDate,
  uploadedAt: day.uploadedAt,
  createdAt: day.createdAt,
});

const hasUploadLinks = (contentUploadLinks, videoUploadLinks) =>
  [...(contentUploadLinks || []), ...(videoUploadLinks || [])]
    .some((link) => String(link || "").trim());

const countApprovedUploads = (days = []) =>
  (days || []).reduce(
    (counts, day) => {
      if (day.uploadStatus !== "APPROVED") return counts;
      counts.reels += (day.videoUploadLinks || []).filter((link) => String(link || "").trim()).length;
      counts.posts += (day.contentUploadLinks || []).filter((link) => String(link || "").trim()).length;
      return counts;
    },
    { reels: 0, posts: 0 }
  );

const syncMonthlySheetUploadTotals = async (client, sheetId) => {
  const sheet = await client.projectMonthlySheet.findUnique({
    where: { id: sheetId },
    include: { days: true },
  });
  if (!sheet) return null;

  const counts = countApprovedUploads(sheet.days);
  return client.projectMonthlySheet.update({
    where: { id: sheetId },
    data: {
      totalReelsUploaded: counts.reels,
      totalPostsUploaded: counts.posts,
    },
  });
};

const formatSheet = (sheet) => ({
  id: sheet.id,
  projectId: sheet.projectId,
  month: sheet.month,
  year: sheet.year,
  totalReels: sheet.totalReels,
  totalPosts: sheet.totalPosts,
  totalReelsUploaded: countApprovedUploads(sheet.days).reels,
  totalPostsUploaded: countApprovedUploads(sheet.days).posts,
  moodBoardLink: sheet.moodBoardLink,
  createdBy: {
    id: sheet.createdBy.id,
    employeeId: sheet.createdBy.employeeId,
    name: sheet.createdBy.name,
    role: sheet.createdBy.role,
  },
  days: [...sheet.days]
    .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
    .map(formatDay),
  createdAt: sheet.createdAt,
  updatedAt: sheet.updatedAt,
});

const verifyProjectAccess = async (user, projectId, allowUnsupported = false) => {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      assignments: true,
      department: true,
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  const supportsMonthlySheets = FREQUENCY_DEPARTMENTS.includes(project.department.name);
  if (!supportsMonthlySheets && !allowUnsupported) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Monthly sheets are only supported for SEO and Social Media projects.",
    });
  }

  const assignedManager = project.assignments.find(
    (assignment) => assignment.managerId === user.id
  );

  return { project, assignedManager };
};

exports.createProjectMonthlySheet = async (user, projectId, body) => {
  if (user.role !== "MANAGER") {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const { project, assignedManager } = await verifyProjectAccess(user, projectId);

  if (!assignedManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const existingSheet = await prisma.projectMonthlySheet.findFirst({
    where: {
      projectId,
      month: body.month,
      year: body.year,
    },
  });

  if (existingSheet) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "A monthly sheet for this project and month already exists.",
    });
  }

  const sheet = await prisma.projectMonthlySheet.create({
    data: {
      projectId,
      month: body.month,
      year: body.year,
      totalReels: body.totalReels,
      totalPosts: body.totalPosts,
      totalReelsUploaded: 0,
      totalPostsUploaded: 0,
      moodBoardLink: body.moodBoardLink,
      createdById: user.id,
      days: {
        create: body.days.map((day) => ({
          date: new Date(day.date),
          reelType: day.reelType || null,
          postType: day.postType || null,
          videoType: day.videoType || null,
          title: day.title || null,
          referenceLinks: day.referenceLinks || [],
          submissionLinks: day.submissionLinks || [],
          contentUploadLinks: day.contentUploadLinks || [],
          videoUploadLinks: day.videoUploadLinks || [],
          script: day.script || null,
          description: day.description || null,
        })),
      },
    },
    include: {
      createdBy: true,
      days: true,
    },
  });

  // Notify if any of the created days fall on today (IST)
  const todayDays = sheet.days.filter((d) => isTodayInIST(d.date));
  for (const d of todayDays) {
    notifyAllUsersAboutMonthlySheetDay(project, d).catch((err) =>
      console.error("[MonthlySheet] Notification error:", err.message)
    );
  }

  return formatSheet(sheet);
};

exports.getProjectMonthlySheets = async (user, projectId) => {
  const { project, assignedManager } = await verifyProjectAccess(user, projectId, true);

  if (user.role === "MANAGER" && !assignedManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  if (!FREQUENCY_DEPARTMENTS.includes(project.department.name)) {
    return [];
  }

  const sheets = await prisma.projectMonthlySheet.findMany({
    where: { projectId },
    include: {
      createdBy: true,
      days: true,
    },
    orderBy: [{ year: "desc" }, { month: "desc" }],
  });

  return sheets.map(formatSheet);
};

exports.getAllUploadCalendarSheets = async (user, query = {}) => {
  const allowedRoles = ["ADMIN", "HR", "EA", "MANAGER", "EMPLOYEE", "COORDINATOR", "QA"];
  if (!user?.role || !allowedRoles.includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const projectAccess = user.role === "MANAGER"
    ? { assignments: { some: { managerId: user.id } } }
    : {};
  const isSummary = query.summary === "true";
  const activeProjectsOnly = query.activeProjectsOnly === "true";

  const sheets = await prisma.projectMonthlySheet.findMany({
    where: {
      project: {
        ...projectAccess,
        ...(activeProjectsOnly ? { status: { not: "PAUSED" } } : {}),
        department: { name: { in: FREQUENCY_DEPARTMENTS } },
      },
    },
    select: {
      id: true,
      projectId: true,
      month: true,
      year: true,
      totalReels: true,
      totalPosts: true,
      days: isSummary
        ? {
            select: {
              id: true,
              date: true,
              title: true,
              reelType: true,
              postType: true,
              uploadStatus: true,
              uploadRejectReason: true,
              videoUploadLinks: true,
              contentUploadLinks: true,
              uploadedAt: true,
            },
          }
        : true,
      project: {
        select: {
          projectName: true,
          clientName: true,
        },
      },
    },
    orderBy: [{ year: "desc" }, { month: "desc" }],
  });

  return sheets.map((sheet) => ({
    ...sheet,
    totalReelsUploaded: countApprovedUploads(sheet.days).reels,
    totalPostsUploaded: countApprovedUploads(sheet.days).posts,
    projectName: sheet.project?.projectName,
    clientName: sheet.project?.clientName,
    project: undefined,
  }));
};

exports.getProjectMonthlySheetById = async (user, projectId, sheetId) => {
  const { project, assignedManager } = await verifyProjectAccess(user, projectId);

  if (user.role === "MANAGER" && !assignedManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const sheet = await prisma.projectMonthlySheet.findFirst({
    where: {
      id: sheetId,
      projectId,
    },
    include: {
      createdBy: true,
      days: true,
    },
  });

  if (!sheet) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Monthly sheet not found.",
    });
  }

  return formatSheet(sheet);
};

exports.updateProjectMonthlySheet = async (user, projectId, sheetId, body) => {
  if (user.role !== "MANAGER") {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const { project, assignedManager } = await verifyProjectAccess(user, projectId);

  if (!assignedManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const sheet = await prisma.projectMonthlySheet.findFirst({
    where: { id: sheetId, projectId },
    include: { days: true },
  });

  if (!sheet) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Monthly sheet not found.",
    });
  }

  const data = {};
  if (body.totalReels !== undefined) data.totalReels = body.totalReels;
  if (body.totalPosts !== undefined) data.totalPosts = body.totalPosts;
  delete data.totalReelsUploaded;
  delete data.totalPostsUploaded;
  if (body.moodBoardLink !== undefined) data.moodBoardLink = body.moodBoardLink;

  const updateData = {
    data,
    where: { id: sheetId },
    include: {
      createdBy: true,
      days: true,
    },
  };

  if (body.days && Array.isArray(body.days)) {
    const existingDays = sheet.days || [];
    const existingDaysByIdMap = new Map();
    const retainedDayIds = [];

    existingDays.forEach((d) => {
      existingDaysByIdMap.set(d.id, d);
    });

    for (const dayInput of body.days) {
      const inputDate = new Date(dayInput.date);
      const existingDay = dayInput.id ? existingDaysByIdMap.get(dayInput.id) : null;
      if (dayInput.id && !existingDay) {
        throw new ApiError(400, {
          code: ERRORS.VALIDATION.INVALID_INPUT.code,
          message: "Calendar row does not belong to this monthly sheet.",
        });
      }

      // Preserve submission links from shoot subtask approvals / existing day data
      let submissionLinksToKeep = existingDay ? (existingDay.submissionLinks || []) : [];
      if (Array.isArray(dayInput.submissionLinks) && dayInput.submissionLinks.length > 0) {
        submissionLinksToKeep = Array.from(
          new Set([...submissionLinksToKeep, ...dayInput.submissionLinks])
        );
      }

      let contentUploadLinksToKeep = existingDay ? (existingDay.contentUploadLinks || []) : [];
      if (Array.isArray(dayInput.contentUploadLinks)) {
        contentUploadLinksToKeep = dayInput.contentUploadLinks;
      }

      let videoUploadLinksToKeep = existingDay ? (existingDay.videoUploadLinks || []) : [];
      if (Array.isArray(dayInput.videoUploadLinks)) {
        videoUploadLinksToKeep = dayInput.videoUploadLinks;
      }

      const uploadLinksChanged = existingDay
        && (JSON.stringify(contentUploadLinksToKeep) !== JSON.stringify(existingDay.contentUploadLinks || [])
          || JSON.stringify(videoUploadLinksToKeep) !== JSON.stringify(existingDay.videoUploadLinks || []));
      const uploadedAt = hasUploadLinks(contentUploadLinksToKeep, videoUploadLinksToKeep)
        ? (uploadLinksChanged ? new Date() : existingDay?.uploadedAt || null)
        : null;

      if (existingDay) {
        retainedDayIds.push(existingDay.id);
        // Update existing day record IN-PLACE so day ID and shootSubTask relations are preserved!
        await prisma.projectMonthlySheetDay.update({
          where: { id: existingDay.id },
          data: {
            date: inputDate,
            reelType: dayInput.reelType !== undefined ? (dayInput.reelType || null) : existingDay.reelType,
            postType: dayInput.postType !== undefined ? (dayInput.postType || null) : existingDay.postType,
            videoType: dayInput.videoType !== undefined ? (dayInput.videoType || null) : existingDay.videoType,
            title: dayInput.title !== undefined ? (dayInput.title || null) : existingDay.title,
            referenceLinks: dayInput.referenceLinks !== undefined ? (dayInput.referenceLinks || []) : existingDay.referenceLinks,
            script: dayInput.script !== undefined ? (dayInput.script || null) : existingDay.script,
            description: dayInput.description !== undefined ? (dayInput.description || null) : existingDay.description,
            submissionLinks: submissionLinksToKeep,
            contentUploadLinks: contentUploadLinksToKeep,
            videoUploadLinks: videoUploadLinksToKeep,
            uploadedAt,
          },
        });
      } else {
        // Create new day record if it didn't exist before
        const createdDay = await prisma.projectMonthlySheetDay.create({
          data: {
            sheetId,
            date: inputDate,
            reelType: dayInput.reelType || null,
            postType: dayInput.postType || null,
            videoType: dayInput.videoType || null,
            title: dayInput.title || null,
            referenceLinks: dayInput.referenceLinks || [],
            submissionLinks: submissionLinksToKeep,
            contentUploadLinks: contentUploadLinksToKeep,
            videoUploadLinks: videoUploadLinksToKeep,
            uploadedAt,
            script: dayInput.script || null,
            description: dayInput.description || null,
          },
        });
        retainedDayIds.push(createdDay.id);
      }
    }

    await prisma.projectMonthlySheetDay.deleteMany({
      where: {
        sheetId,
        ...(retainedDayIds.length ? { id: { notIn: retainedDayIds } } : {}),
      },
    });
  }

  await syncMonthlySheetUploadTotals(prisma, sheetId);

  const updatedSheet = await prisma.projectMonthlySheet.update({
    where: { id: sheetId },
    data,
    include: {
      createdBy: true,
      days: true,
    },
  });

  // Notify if any of the days that were included in the request payload fall on today
  if (body.days && Array.isArray(body.days)) {
    const inputDates = body.days.map(d => new Date(d.date).toISOString().split("T")[0]);
    const updatedTodayDays = updatedSheet.days.filter(d => {
      const dKey = new Date(d.date).toISOString().split("T")[0];
      return inputDates.includes(dKey) && isTodayInIST(d.date);
    });

    for (const d of updatedTodayDays) {
      notifyAllUsersAboutMonthlySheetDay(project, d).catch((err) =>
        console.error("[MonthlySheet] Notification error:", err.message)
      );
    }
  }

  return formatSheet(updatedSheet);
};

exports.deleteProjectMonthlySheet = async (user, projectId, sheetId) => {
  if (user.role !== "MANAGER") {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const { assignedManager } = await verifyProjectAccess(user, projectId);
  if (!assignedManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const sheet = await prisma.projectMonthlySheet.findFirst({
    where: { id: sheetId, projectId },
    select: { id: true },
  });
  if (!sheet) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Monthly sheet not found.",
    });
  }

  await prisma.projectMonthlySheet.delete({
    where: { id: sheetId },
  });

  return { id: sheetId };
};

exports.updateUploadStatus = async (user, projectId, sheetId, dayId, body) => {
  // Allow MANAGER or HR to update
  if (!["MANAGER", "HR"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  // Verify project access
  const { project, assignedManager } = await verifyProjectAccess(user, projectId);

  if (user.role === "MANAGER" && !assignedManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const sheetDay = await prisma.projectMonthlySheetDay.findFirst({
    where: {
      id: dayId,
      sheetId,
      sheet: { projectId },
    },
  });

  if (!sheetDay) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Monthly sheet day not found.",
    });
  }

  const updateData = {
    uploadStatus: body.uploadStatus,
    uploadRejectReason: body.uploadStatus === "REJECTED" ? body.uploadRejectReason : null,
  };

  if (body.uploadStatus === "APPROVED") {
    if (body.contentUploadLinks !== undefined) {
      updateData.contentUploadLinks = body.contentUploadLinks;
    }
    if (body.videoUploadLinks !== undefined) {
      updateData.videoUploadLinks = body.videoUploadLinks;
    }
  }

  const updatedDay = await prisma.$transaction(async (tx) => {
    const currentDay = await tx.projectMonthlySheetDay.findFirst({
      where: { id: dayId, sheetId, sheet: { projectId } },
    });

    if (!currentDay) {
      throw new ApiError(404, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Monthly sheet day not found.",
      });
    }

    if (body.uploadStatus === "REJECTED") {
      const retryDate = new Date(currentDay.uploadRetryDate || currentDay.date);
      retryDate.setUTCHours(0, 0, 0, 0);
      const today = getTodayStartInIST();
      if (retryDate < today) {
        retryDate.setTime(today.getTime());
      }
      retryDate.setUTCDate(retryDate.getUTCDate() + 1);
      updateData.uploadRetryDate = retryDate;
    } else {
      updateData.uploadRetryDate = null;
    }

    if (body.uploadStatus === "APPROVED") {
      const linksChanged =
        (body.contentUploadLinks !== undefined
          && JSON.stringify(body.contentUploadLinks) !== JSON.stringify(currentDay.contentUploadLinks))
        || (body.videoUploadLinks !== undefined
          && JSON.stringify(body.videoUploadLinks) !== JSON.stringify(currentDay.videoUploadLinks));
      const contentUploadLinks = body.contentUploadLinks ?? currentDay.contentUploadLinks;
      const videoUploadLinks = body.videoUploadLinks ?? currentDay.videoUploadLinks;
      if (!hasUploadLinks(contentUploadLinks, videoUploadLinks)) {
        updateData.uploadedAt = null;
      } else if (linksChanged || !currentDay.uploadedAt) {
        updateData.uploadedAt = new Date();
      }
    }

    const updated = await tx.projectMonthlySheetDay.update({
      where: { id: dayId },
      data: updateData,
    });

    await syncMonthlySheetUploadTotals(tx, sheetId);
    return updated;
  });

  return formatDay(updatedDay);
};
