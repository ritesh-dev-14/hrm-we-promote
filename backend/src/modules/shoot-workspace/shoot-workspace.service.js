const prisma = require("../../config/prisma");
const ApiError = require("../../utils/ApiError");
const ERRORS = require("../../utils/errors");
const {
  sendShootTaskAssignedToEmployeeMail,
  sendSubmissionMailToManager,
  sendApprovalMailToEmployee,
  sendRejectionMailToEmployee,
} = require("../mail/mail.service");
const { incrementUnread } = require("../../services/sidebarUnread.service");

const assignedEmployeeSelect = {
  id: true,
  employeeId: true,
  name: true,
  email: true,
  role: true,
};

const shootTaskInclude = {
  subtasks: true,
  extraContent: {
    include: {
      submittedBy: { select: assignedEmployeeSelect },
    },
    orderBy: { submittedAt: "desc" },
  },
  assignments: {
    include: { user: { select: assignedEmployeeSelect } },
  },
};

const formatExtraContent = (content) => ({
  id: content.id,
  taskId: content.taskId,
  type: content.type,
  extraPics: content.extraPics,
  extraReels: content.extraReels,
  driveLink: content.driveLink,
  referenceLink: content.referenceLink,
  notes: content.notes,
  submittedAt: content.submittedAt,
  submittedBy: content.submittedBy
    ? {
        id: content.submittedBy.id,
        employeeId: content.submittedBy.employeeId,
        name: content.submittedBy.name,
      }
    : null,
});

const countExtraContent = (items = [], type) => (items || []).reduce(
  (total, item) => total + (item.type ? (item.type === type ? 1 : 0) : Number(item[type === "PIC" ? "extraPics" : "extraReels"] || 0)),
  0,
);

const formatShootTask = (task) => ({
  id: task.id,
  workspaceId: task.workspaceId,
  title: task.title,
  description: task.description,
  noOfPics: task.noOfPics,
  noOfReels: task.noOfReels,
  date: task.date,
  arrivalTime: task.arrivalTime,
  location: task.location,
  setupType: task.setupType,
  createdById: task.createdById,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
  assignedEmployees: (task.assignments || []).map((assignment) => ({
    assignedAt: assignment.assignedAt,
    ...assignment.user,
  })),
  extraContent: (task.extraContent || []).map(formatExtraContent),
  extraPics: countExtraContent(task.extraContent, "PIC"),
  extraReels: countExtraContent(task.extraContent, "REEL"),
  submittedPics: (task.subtasks || []).filter((subtask) => subtask.type === "PIC" && subtask.status !== "DRAFT").length,
  submittedReels: (task.subtasks || []).filter((subtask) => subtask.type === "REEL" && subtask.status !== "DRAFT").length,
  approvedPics: (task.subtasks || []).filter((subtask) => subtask.type === "PIC" && subtask.status === "APPROVED").length,
  approvedReels: (task.subtasks || []).filter((subtask) => subtask.type === "REEL" && subtask.status === "APPROVED").length,
  subtasks: (task.subtasks || []).map((subtask) => ({
    id: subtask.id,
    dayId: subtask.dayId,
    title: subtask.title,
    description: subtask.description,
    type: subtask.type,
    referenceLinks: subtask.referenceLinks,
    videoType: subtask.videoType,
    setupType: subtask.setupType,
    submissionLinks: subtask.submissionLinks,
    unableToSubmitReason: subtask.unableToSubmitReason,
    submittedById: subtask.submittedById,
    submittedAt: subtask.submittedAt,
    status: subtask.status,
    reviewReason: subtask.reviewReason,
    reviewedById: subtask.reviewedById,
    reviewedAt: subtask.reviewedAt,
    createdAt: subtask.createdAt,
    updatedAt: subtask.updatedAt,
  })),
});

const formatManagerShootSubmissions = (workspaces) =>
  workspaces.map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    project: workspace.project
      ? {
          id: workspace.project.id,
          projectName: workspace.project.projectName,
          clientName: workspace.project.clientName,
        }
      : null,
    shoots: (workspace.tasks || [])
      .filter((task) => (task.subtasks || []).some((subtask) => subtask.status === "APPROVED" && Array.isArray(subtask.submissionLinks) && subtask.submissionLinks.length > 0) || (task.extraContent || []).some((item) => item.type))
      .map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      noOfPics: task.noOfPics,
      noOfReels: task.noOfReels,
      date: task.date,
      arrivalTime: task.arrivalTime,
      location: task.location,
      setupType: task.setupType,
      assignedEmployees: (task.assignments || []).map((assignment) => ({
        assignedAt: assignment.assignedAt,
        ...assignment.user,
      })),
      submissions: (task.subtasks || [])
        .filter((subtask) => subtask.status === "APPROVED" && Array.isArray(subtask.submissionLinks) && subtask.submissionLinks.length > 0)
        .map((subtask) => ({
          id: subtask.id,
          dayId: subtask.dayId,
          title: subtask.title,
          description: subtask.description,
          type: subtask.type,
          referenceLinks: subtask.referenceLinks,
          videoType: subtask.videoType,
          setupType: subtask.setupType,
          submissionLinks: subtask.submissionLinks,
          submittedBy: subtask.submittedBy
            ? {
                id: subtask.submittedBy.id,
                employeeId: subtask.submittedBy.employeeId,
                name: subtask.submittedBy.name,
                email: subtask.submittedBy.email,
              }
            : null,
          submittedAt: subtask.submittedAt,
          status: subtask.status,
          reviewReason: subtask.reviewReason,
          reviewedBy: subtask.reviewedBy
            ? {
                id: subtask.reviewedBy.id,
                employeeId: subtask.reviewedBy.employeeId,
                name: subtask.reviewedBy.name,
                email: subtask.reviewedBy.email,
              }
            : null,
          reviewedAt: subtask.reviewedAt,
        })),
      extraContent: (task.extraContent || [])
        .filter((item) => item.type)
        .map((item) => ({
          id: item.id,
          taskId: task.id,
          type: item.type,
          title: item.type === "PIC" ? "Extra Pic" : "Extra Reel",
          description: item.notes,
          referenceLink: item.referenceLink,
          driveLink: item.driveLink,
          submittedBy: item.submittedBy
            ? { id: item.submittedBy.id, employeeId: item.submittedBy.employeeId, name: item.submittedBy.name }
            : null,
          submittedAt: item.submittedAt,
        })),
      })),
  }));

const getWorkspace = async (workspaceId) => {
  return prisma.shootWorkspace.findUnique({
    where: { id: workspaceId },
    include: {
      createdBy: true,
      project: { select: { id: true, projectName: true, clientName: true } },
      members: {
        include: {
          user: true,
        },
      },
      tasks: {
        include: shootTaskInclude,
      },
    },
  });
};

const formatWorkspace = (workspace, viewer) => {
  let pendingSubmissionsCount = 0;

  const visibleTasks = (workspace.tasks || []).filter((task) => {
    const userRole = (viewer?.role || "").toUpperCase();
    return userRole !== "EMPLOYEE" || task.assignments.some((assignment) => assignment.userId === viewer.id);
  });

  const formattedTasks = visibleTasks.map((task) => {
    const taskPendingCount = (task.subtasks || []).filter(
      (sub) => sub.status === "SUBMITTED"
    ).length;

    pendingSubmissionsCount += taskPendingCount;

    return {
      ...formatShootTask(task),
      subtaskCount: task.subtasks?.length ?? 0,
      pendingSubmissionsCount: taskPendingCount,
    };
  });

  return {
    id: workspace.id,
    name: workspace.name,
    project: workspace.project || null,
    description: workspace.description,
    createdBy: {
      id: workspace.createdBy.id,
      employeeId: workspace.createdBy.employeeId,
      name: workspace.createdBy.name,
      email: workspace.createdBy.email,
    },
    members: (workspace.members || []).map((member) => ({
      id: member.user.id,
      employeeId: member.user.employeeId,
      name: member.user.name,
      email: member.user.email,
      role: member.user.role,
    })),
    tasks: formattedTasks,
    pendingSubmissionsCount,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
};

const sanitizeString = (value) => (typeof value === "string" ? value.trim() : "");

const getWorkspaceEditorItemScope = (workspace) => {
  const projectId = workspace.projectId || workspace.project?.id;
  const projectNames = [...new Set(
    [workspace.name, workspace.project?.projectName]
      .map(sanitizeString)
      .filter(Boolean),
  )];

  return {
    OR: [
      { shootTask: { workspaceId: workspace.id } },
      ...(projectId ? [{ task: { projectId } }] : []),
      { task: { project: { shootWorkspaces: { some: { id: workspace.id } } } } },
      ...projectNames.map((projectName) => ({
        task: { projectName: { equals: projectName, mode: "insensitive" } },
      })),
    ],
  };
};

const normalizeShootSubtaskType = (value) => {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "IMAGE" || normalized === "PHOTO") return "PIC";
  if (normalized === "VIDEO") return "REEL";
  return normalized;
};

exports.normalizeShootSubtaskType = normalizeShootSubtaskType;

const getVerifiedEditorMediaCounts = async (workspaces) => {
  const projectIds = workspaces.map((workspace) => workspace.project?.id).filter(Boolean);
  const projectNames = workspaces
    .flatMap((workspace) => [
      sanitizeString(workspace.project?.projectName),
      sanitizeString(workspace.name),
    ])
    .filter(Boolean)
    .filter((name, index, names) => names.indexOf(name) === index);

  if (projectIds.length === 0 && projectNames.length === 0) return new Map();

  const editorItems = await prisma.taskItem.findMany({
    where: {
      mediaType: { in: ["VIDEO", "PIC"] },
      assignments: { some: { status: "VERIFIED" } },
      task: {
        OR: [
          ...(projectIds.length > 0 ? [{ projectId: { in: projectIds } }] : []),
          ...projectNames.map((projectName) => ({
            projectName: { equals: projectName, mode: "insensitive" },
          })),
        ],
      },
    },
    select: {
      id: true,
      title: true,
      mediaType: true,
      task: { select: { projectId: true, projectName: true } },
      shootTask: { select: { title: true } },
      assignments: {
        where: { status: "VERIFIED" },
        select: {
          employee: { select: { name: true } },
          submission: { select: { id: true, driveLink: true, submittedAt: true } },
        },
      },
    },
  });

  const counts = new Map();
  for (const item of editorItems) {
    const itemProjectId = item.task.projectId;
    const itemProjectName = sanitizeString(item.task.projectName).toLowerCase();
    const keys = new Set([
      itemProjectId,
      itemProjectName ? `name:${itemProjectName}` : null,
    ].filter(Boolean));

    workspaces.forEach((workspace) => {
      const workspaceProjectId = workspace.project?.id;
      const workspaceNames = [
        sanitizeString(workspace.project?.projectName),
        sanitizeString(workspace.name),
      ].filter(Boolean);
      const matchesWorkspace = Boolean(
        (itemProjectId && workspaceProjectId === itemProjectId)
        || (itemProjectName && workspaceNames.some(
          (name) => name.toLowerCase() === itemProjectName,
        )),
      );
      if (!matchesWorkspace) return;

      if (workspaceProjectId) keys.add(workspaceProjectId);
      workspaceNames.forEach((name) => keys.add(`name:${name.toLowerCase()}`));
    });

    for (const key of keys) {
      const existing = counts.get(key) || { videos: 0, pics: 0, videoLinks: [], picLinks: [] };
      const isPic = item.mediaType === "PIC";
      existing[isPic ? "pics" : "videos"] += 1;
      item.assignments.forEach((assignment) => {
        const url = sanitizeString(assignment.submission?.driveLink);
        if (!url) return;
        existing[isPic ? "picLinks" : "videoLinks"].push({
          id: `${item.id}-${assignment.submission.id}`,
          title: item.title,
          shootTitle: item.shootTask?.title || item.task.projectName || "Editor task",
          submittedBy: assignment.employee?.name || "Editor",
          submittedAt: assignment.submission.submittedAt,
          url,
        });
      });
      counts.set(key, existing);
    }
  }
  return counts;
};

const buildShootManagementSummary = (workspaces = []) => {
  const summary = {
    totalReels: 0,
    totalPics: 0,
    extraReels: 0,
    extraPics: 0,
    reelsApprovedByManager: 0,
    picsApprovedByManager: 0,
    totalVideosAvailable: 0,
    totalPicsAvailable: 0,
    rawDataLink: "",
    pendingForEdit: 0,
    pendingForVideoEdit: 0,
    pendingForPicEdit: 0,
    pendingForUpload: 0,
    videosUploaded: 0,
    videosEdited: 0,
    picsEdited: 0,
    workspaceCount: 0,
  };

  const workspaceList = Array.isArray(workspaces) ? workspaces : [];

  for (const workspace of workspaceList) {
    const tasks = Array.isArray(workspace?.tasks) ? workspace.tasks : [];
    summary.workspaceCount += 1;
    if (workspace.pendingUploadCount !== undefined) summary.pendingForUpload += Number(workspace.pendingUploadCount);
    summary.videosUploaded += Number(workspace.videosUploadedCount || 0);
    summary.videosEdited += Number(workspace.editorVideosEdited || 0);
    summary.picsEdited += Number(workspace.editorPicsEdited || 0);

    for (const task of tasks) {
      const reels = Number(task?.noOfReels || 0);
      const pics = Number(task?.noOfPics || 0);
      const extraContent = Array.isArray(task?.extraContent) ? task.extraContent : [];
        const extraReels = countExtraContent(extraContent, "REEL");
        const extraPics = countExtraContent(extraContent, "PIC");
      const approvedReels = (task?.subtasks || []).filter((subtask) => subtask?.type === "REEL" && subtask?.status === "APPROVED").length;
      const approvedPics = (task?.subtasks || []).filter((subtask) => subtask?.type === "PIC" && subtask?.status === "APPROVED").length;
      const rejectedReels = (task?.subtasks || []).filter((subtask) => subtask?.type === "REEL" && subtask?.status === "REJECTED").length;
      const rejectedPics = (task?.subtasks || []).filter((subtask) => subtask?.type === "PIC" && subtask?.status === "REJECTED").length;
      const pendingEdit = extraReels + extraPics + approvedReels + approvedPics;

      const pendingUpload = (task?.subtasks || []).filter(
        (subtask) => (subtask?.type === "REEL" || subtask?.type === "PIC") && subtask?.status === "REJECTED"
      ).length;

      summary.totalReels += reels;
      summary.totalPics += pics;
      summary.extraReels += extraReels;
      summary.extraPics += extraPics;
      summary.reelsApprovedByManager += approvedReels;
      summary.picsApprovedByManager += approvedPics;
      summary.pendingForEdit += pendingEdit;
      if (workspace.pendingUploadCount === undefined) summary.pendingForUpload += pendingUpload;

      const firstDriveLink = extraContent.find((item) => sanitizeString(item?.driveLink).length > 0)?.driveLink || "";
      if (firstDriveLink && !summary.rawDataLink) {
        summary.rawDataLink = firstDriveLink;
      }
    }
  }

  summary.totalVideosAvailable = summary.extraReels + summary.reelsApprovedByManager;
  summary.totalPicsAvailable = summary.extraPics + summary.picsApprovedByManager;
  summary.pendingForVideoEdit = Math.max(0, summary.totalVideosAvailable - summary.videosEdited);
  summary.pendingForPicEdit = Math.max(0, summary.totalPicsAvailable - summary.picsEdited);
  summary.pendingForEdit = summary.pendingForVideoEdit + summary.pendingForPicEdit;

  return summary;
};

exports.buildShootManagementSummary = buildShootManagementSummary;

const formatShootManagementWorkspace = (workspace) => {
  const tasks = workspace.tasks || [];
  const reelsApprovedByManager = tasks.reduce(
    (sum, task) => sum + (task.subtasks || []).filter((subtask) => subtask.type === "REEL" && subtask.status === "APPROVED").length,
    0,
  );
  const picsApprovedByManager = tasks.reduce(
    (sum, task) => sum + (task.subtasks || []).filter((subtask) => subtask.type === "PIC" && subtask.status === "APPROVED").length,
    0,
  );
  const workspaceVideosAvailable = tasks.reduce(
    (sum, task) => sum + countExtraContent(task.extraContent, "REEL"),
    0,
  ) + reelsApprovedByManager;
  const workspacePicsAvailable = tasks.reduce(
    (sum, task) => sum + countExtraContent(task.extraContent, "PIC"),
    0,
  ) + picsApprovedByManager;
  const workspacePendingVideoEdit = Math.max(0, workspaceVideosAvailable - Number(workspace.editorVideosEdited || 0));
  const workspacePendingPicEdit = Math.max(0, workspacePicsAvailable - Number(workspace.editorPicsEdited || 0));

  return {
    id: workspace.id,
    name: workspace.name,
    project: workspace.project || null,
    description: workspace.description,
    createdBy: workspace.createdBy ? { id: workspace.createdBy.id, name: workspace.createdBy.name } : null,
    taskCount: tasks.length,
    totalReels: tasks.reduce((sum, task) => sum + Number(task.noOfReels || 0), 0),
    totalPics: tasks.reduce((sum, task) => sum + Number(task.noOfPics || 0), 0),
    extraReels: tasks.reduce(
      (sum, task) => sum + countExtraContent(task.extraContent, "REEL"),
      0,
    ),
    extraPics: tasks.reduce(
      (sum, task) => sum + countExtraContent(task.extraContent, "PIC"),
      0,
    ),
    extraReelLinks: tasks.flatMap((task) =>
      (task.extraContent || [])
        .filter((item) => item.type === "REEL" || (!item.type && Number(item.extraReels) > 0))
        .filter((item) => sanitizeString(item.driveLink))
        .map((item) => ({
          id: item.id,
          shootTitle: task.title,
          submittedBy: item.submittedBy?.name || "Shoot team",
          submittedAt: item.submittedAt,
          title: item.notes || "Extra reel submission",
          url: item.driveLink,
          referenceLink: item.referenceLink,
        })),
    ),
    extraPicLinks: tasks.flatMap((task) =>
      (task.extraContent || [])
        .filter((item) => item.type === "PIC" || (!item.type && Number(item.extraPics) > 0))
        .filter((item) => sanitizeString(item.driveLink))
        .map((item) => ({
          id: item.id,
          shootTitle: task.title,
          submittedBy: item.submittedBy?.name || "Shoot team",
          submittedAt: item.submittedAt,
          title: item.notes || "Extra photo submission",
          url: item.driveLink,
          referenceLink: item.referenceLink,
        })),
    ),
    editedVideoLinks: workspace.editorVideoLinks || [],
    editedPicLinks: workspace.editorPicLinks || [],
    reelsApprovedByManager,
    picsApprovedByManager,
    totalVideosAvailable: 0,
    totalPicsAvailable: 0,
    rawDataLink: tasks.flatMap((task) => task.extraContent || []).find((item) => item?.driveLink)?.driveLink || "",
    pendingForEdit: tasks.reduce(
      (sum, task) => sum
        + countExtraContent(task.extraContent, "REEL") + countExtraContent(task.extraContent, "PIC")
        + (task.subtasks || []).filter((subtask) => subtask.status === "APPROVED").length,
      0,
    ),
    pendingForVideoEdit: Math.max(0,
      tasks.reduce((sum, task) => sum + countExtraContent(task.extraContent, "REEL"), 0)
      + reelsApprovedByManager
      - Number(workspace.editorVideosEdited || 0),
    ),
    pendingForPicEdit: Math.max(0,
      tasks.reduce((sum, task) => sum + countExtraContent(task.extraContent, "PIC"), 0)
      + picsApprovedByManager
      - Number(workspace.editorPicsEdited || 0),
    ),
    pendingForUpload: workspace.pendingUploadCount !== undefined
      ? Number(workspace.pendingUploadCount)
      : tasks.reduce((sum, task) => sum + (task.subtasks || []).filter((subtask) => subtask.status === "REJECTED").length, 0),
    videosUploaded: Number(workspace.videosUploadedCount || 0),
    videosEdited: Number(workspace.editorVideosEdited || 0),
    picsEdited: Number(workspace.editorPicsEdited || 0),
    shoots: tasks.map((task) => ({
      id: task.id,
      name: task.title,
      date: task.date,
      totalReels: Number(task.noOfReels || 0),
      totalPics: Number(task.noOfPics || 0),
      extraReels: countExtraContent(task.extraContent, "REEL"),
      extraPics: countExtraContent(task.extraContent, "PIC"),
      reelsApprovedByManager: (task.subtasks || []).filter((subtask) => subtask.type === "REEL" && subtask.status === "APPROVED").length,
      picsApprovedByManager: (task.subtasks || []).filter((subtask) => subtask.type === "PIC" && subtask.status === "APPROVED").length,
      pendingForEdit: tasks.length === 1
        ? workspacePendingVideoEdit + workspacePendingPicEdit
        : countExtraContent(task.extraContent, "REEL") + countExtraContent(task.extraContent, "PIC")
          + (task.subtasks || []).filter((subtask) => subtask.status === "APPROVED").length,
      pendingForVideoEdit: tasks.length === 1 ? workspacePendingVideoEdit : undefined,
      pendingForPicEdit: tasks.length === 1 ? workspacePendingPicEdit : undefined,
      pendingForUpload: tasks.length === 1 && workspace.pendingUploadCount !== undefined
        ? Number(workspace.pendingUploadCount)
        : (task.subtasks || []).filter((subtask) => subtask.status === "REJECTED").length,
      videosUploaded: tasks.length === 1 ? Number(workspace.videosUploadedCount || 0) : undefined,
    })),
  };
};

const buildWorkspaceSummaries = (workspaces) => workspaces.map((workspace) => ({
  ...buildShootManagementSummary([workspace]),
  ...formatShootManagementWorkspace(workspace),
  totalVideosAvailable: formatShootManagementWorkspace(workspace).extraReels + formatShootManagementWorkspace(workspace).reelsApprovedByManager,
  totalPicsAvailable: formatShootManagementWorkspace(workspace).extraPics + formatShootManagementWorkspace(workspace).picsApprovedByManager,
}));

exports.buildWorkspaceSummaries = buildWorkspaceSummaries;

const buildProjectSummaries = (workspaces) => {
  const projectGroups = new Map();

  for (const workspace of workspaces) {
    const project = workspace.project;
    const projectId = project?.id || "unassigned";
    const existing = projectGroups.get(projectId) || {
      id: projectId,
      name: project?.projectName || "Unassigned Project",
      clientName: project?.clientName || "",
      workspaces: [],
    };
    existing.workspaces.push(workspace);
    projectGroups.set(projectId, existing);
  }

  return Array.from(projectGroups.values()).map((projectGroup) => ({
    id: projectGroup.id,
    name: projectGroup.name,
    clientName: projectGroup.clientName,
    ...buildShootManagementSummary(projectGroup.workspaces),
    workspaces: projectGroup.workspaces.map(formatShootManagementWorkspace).map((workspace) => ({
      ...workspace,
      totalVideosAvailable: workspace.extraReels + workspace.reelsApprovedByManager,
      totalPicsAvailable: workspace.extraPics + workspace.picsApprovedByManager,
    })),
  }));
};

exports.buildProjectSummaries = buildProjectSummaries;

const verifyWorkspaceOwnership = async (user, workspaceId) => {
  const workspace = await getWorkspace(workspaceId);
  if (!workspace) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot workspace not found.",
    });
  }
  if (workspace.createdById !== user.id) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  return workspace;
};

const verifyWorkspaceAccess = async (user, workspaceId) => {
  const workspace = await getWorkspace(workspaceId);
  if (!workspace) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot workspace not found.",
    });
  }

  const userRole = (user.role || "").toUpperCase();
  const isMember = workspace.tasks.some((task) =>
    task.assignments.some((assignment) => assignment.userId === user.id)
  );
  const isOwner = workspace.createdById === user.id;
  const canView = ["ADMIN", "HR", "MANAGER", "COORDINATOR", "EA"].includes(userRole) || isMember || isOwner;
  if (!canView) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  return workspace;
};

const verifyShootTaskAccess = async (user, workspaceId, taskId) => {
  const workspace = await verifyWorkspaceAccess(user, workspaceId);
  const task = workspace.tasks.find((candidate) => candidate.id === taskId);
  if (!task) {
    throw new ApiError(404, {
      code: ERRORS.TASK.NOT_FOUND.code,
      message: ERRORS.TASK.NOT_FOUND.message,
    });
  }

  const userRole = (user.role || "").toUpperCase();
  if (
    userRole === "EMPLOYEE" &&
    !task.assignments.some((assignment) => assignment.userId === user.id)
  ) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  return { workspace, task };
};

exports.createShootWorkspace = async (user, body) => {
  if (body.projectId) {
    const project = await prisma.project.findUnique({ where: { id: body.projectId }, select: { id: true } });
    if (!project) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Project not found.",
      });
    }
  }

  const existingWorkspace = await prisma.shootWorkspace.findFirst({
    where: {
      createdById: user.id,
      OR: [
        ...(body.projectId ? [{ projectId: body.projectId }] : []),
        {
          projectId: null,
          name: { equals: body.brandName.trim(), mode: "insensitive" },
        },
      ],
    },
    select: { id: true },
  });
  if (existingWorkspace) {
    throw new ApiError(409, "A shoot workspace already exists for this project.");
  }

  const workspace = await prisma.shootWorkspace.create({
    data: {
      name: body.brandName,
      description: body.description || null,
      createdById: user.id,
      projectId: body.projectId || null,
      members: {
        create: [],
      },
    },
    include: { createdBy: true, project: { select: { id: true, projectName: true, clientName: true } }, members: { include: { user: true } }, tasks: { include: shootTaskInclude } },
  });
  return formatWorkspace(workspace, user);
};

exports.getShootWorkspaces = async (user, query = {}) => {
  const userRole = (user.role || "").toUpperCase();
  const projectFilter = query.projectId
    ? {
        OR: [
          { projectId: String(query.projectId) },
          ...(query.projectName
            ? [{
                projectId: null,
                name: { contains: String(query.projectName), mode: "insensitive" },
              }]
            : []),
        ],
      }
    : {};

  if (["ADMIN", "HR", "EA", "COORDINATOR"].includes(userRole)) {
    const workspaces = await prisma.shootWorkspace.findMany({
      where: projectFilter,
      include: { createdBy: true, project: { select: { id: true, projectName: true, clientName: true } }, members: { include: { user: true } }, tasks: { include: shootTaskInclude } },
      orderBy: { createdAt: "desc" },
    });
    return workspaces.map((workspace) => formatWorkspace(workspace, user));
  }

  if (userRole === "MANAGER") {
    const workspaces = await prisma.shootWorkspace.findMany({
      where: { createdById: user.id, ...projectFilter },
      include: { createdBy: true, project: { select: { id: true, projectName: true, clientName: true } }, members: { include: { user: true } }, tasks: { include: shootTaskInclude } },
      orderBy: { createdAt: "desc" },
    });
    return workspaces.map((workspace) => formatWorkspace(workspace, user));
  }

  const workspaces = await prisma.shootWorkspace.findMany({
    where: {
      ...projectFilter,
      tasks: { some: { assignments: { some: { userId: user.id } } } },
    },
    include: { createdBy: true, project: { select: { id: true, projectName: true, clientName: true } }, members: { include: { user: true } }, tasks: { include: shootTaskInclude } },
    orderBy: { createdAt: "desc" },
  });

  return workspaces.map((workspace) => formatWorkspace(workspace, user));
};

exports.getShootManagementSummary = async (user, monthStr) => {
  const userRole = (user.role || "").toUpperCase();

  let workspaces = [];

  if (["ADMIN", "HR", "EA", "COORDINATOR"].includes(userRole)) {
    workspaces = await prisma.shootWorkspace.findMany({
      include: {
        createdBy: true,
        project: { select: { id: true, projectName: true, clientName: true } },
        members: { include: { user: true } },
        tasks: {
          include: {
            ...shootTaskInclude,
            subtasks: true,
            extraContent: {
              include: { submittedBy: { select: assignedEmployeeSelect } },
              orderBy: { submittedAt: "desc" },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  } else if (userRole === "MANAGER") {
    workspaces = await prisma.shootWorkspace.findMany({
      where: { createdById: user.id },
      include: {
        createdBy: true,
        project: { select: { id: true, projectName: true, clientName: true } },
        members: { include: { user: true } },
        tasks: {
          include: {
            ...shootTaskInclude,
            subtasks: true,
            extraContent: {
              include: { submittedBy: { select: assignedEmployeeSelect } },
              orderBy: { submittedAt: "desc" },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  } else {
    workspaces = await prisma.shootWorkspace.findMany({
      where: { tasks: { some: { assignments: { some: { userId: user.id } } } } },
      include: {
        createdBy: true,
        project: { select: { id: true, projectName: true, clientName: true } },
        members: { include: { user: true } },
        tasks: {
          include: {
            ...shootTaskInclude,
            subtasks: true,
            extraContent: {
              include: { submittedBy: { select: assignedEmployeeSelect } },
              orderBy: { submittedAt: "desc" },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  if (monthStr) {
    const [year, month] = monthStr.split("-").map(Number);
    workspaces.forEach((ws) => {
      ws.tasks = (ws.tasks || []).filter((task) => {
        const taskDate = task.date ? new Date(task.date) : new Date(task.createdAt);
        return taskDate.getFullYear() === year && taskDate.getMonth() + 1 === month;
      });
    });
  }

  const editorMediaCounts = await getVerifiedEditorMediaCounts(workspaces);
  const summaryWorkspaces = workspaces.map((workspace) => {
    const projectKey = workspace.project?.id || `name:${sanitizeString(workspace.project?.projectName || workspace.name).toLowerCase()}`;
    return {
      ...workspace,
      editorVideosEdited: editorMediaCounts.get(projectKey)?.videos || 0,
      editorPicsEdited: editorMediaCounts.get(projectKey)?.pics || 0,
      editorVideoLinks: editorMediaCounts.get(projectKey)?.videoLinks || [],
      editorPicLinks: editorMediaCounts.get(projectKey)?.picLinks || [],
      tasks: (workspace.tasks || []).map((task) => ({
        ...task,
        extraContent: task.extraContent || [],
        subtasks: task.subtasks || [],
      })),
    };
  });

  const summary = buildShootManagementSummary(summaryWorkspaces.map((workspace) => ({
    ...workspace,
  })));

  const projects = buildProjectSummaries(summaryWorkspaces);
  const workspaceSummaries = buildWorkspaceSummaries(summaryWorkspaces);

  return {
    ...summary,
    workspaceCount: workspaces.length,
    workspaces: summaryWorkspaces.map(formatShootManagementWorkspace).map((workspace) => ({
      ...workspace,
      totalVideosAvailable: workspace.extraReels + workspace.reelsApprovedByManager,
      totalPicsAvailable: workspace.extraPics + workspace.picsApprovedByManager,
    })),
    projects,
    workspaceSummaries,
  };
};

const formatEditorUploadItem = (item) => ({
  id: item.id,
  shootTaskId: item.shootTaskId,
  title: item.title,
  description: item.description,
  status: item.status,
  dueDate: item.dueDate,
  priority: item.priority,
  mediaType: item.mediaType,
  referenceLink: item.referenceLink,
  rawDataLink: item.rawDataLink,
  clientApproved: item.clientApproved,
  clientApprovedAt: item.clientApprovedAt,
  instagramUploaded: item.instagramUploaded,
  instagramUploadedAt: item.instagramUploadedAt,
  shoot: item.shootTask
    ? { id: item.shootTask.id, title: item.shootTask.title, date: item.shootTask.date }
    : { id: null, title: item.task?.projectName || "Project editor task", date: null },
  assignments: (item.assignments || [])
    .filter((assignment) => assignment.status === "VERIFIED" || assignment.submission?.verifiedByManager)
    .map((assignment) => ({
      id: assignment.id,
      status: assignment.status,
      submittedAt: assignment.submittedAt,
      verifiedAt: assignment.verifiedAt,
      employee: assignment.employee,
      submission: assignment.submission,
    })),
});

const formatWorkspaceUploadFeed = (workspace, editorItems) => ({
  id: workspace.id,
  name: workspace.name,
  description: workspace.description,
  project: workspace.project || null,
  pendingUploadCount: workspace.pendingUploadCount,
  videosUploadedCount: workspace.videosUploadedCount,
  approvedByClientCount: editorItems.filter((item) => item.clientApproved).length,
  editorItems: editorItems.map(formatEditorUploadItem),
  shoots: (workspace.tasks || []).map((task) => ({
    id: task.id,
    title: task.title,
    description: task.description,
    noOfPics: task.noOfPics,
    noOfReels: task.noOfReels,
    date: task.date,
    arrivalTime: task.arrivalTime,
    location: task.location,
    setupType: task.setupType,
    editorItems: editorItems.filter((item) => item.shootTaskId === task.id).map(formatEditorUploadItem),
  })),
});

exports.getWorkspaceUploadFeed = async (user, workspaceId) => {
  const workspace = await verifyWorkspaceAccess(user, workspaceId);
  const fullWorkspace = await prisma.shootWorkspace.findUnique({
    where: { id: workspace.id },
    include: {
      project: { select: { id: true, projectName: true, clientName: true } },
      tasks: {
        include: {
          assignments: { include: { user: { select: assignedEmployeeSelect } } },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  const editorItems = await prisma.taskItem.findMany({
    where: {
      ...getWorkspaceEditorItemScope(fullWorkspace),
      assignments: {
        some: {
          OR: [
            { status: "VERIFIED" },
            { submission: { is: { verifiedByManager: true } } },
          ],
        },
      },
    },
    include: {
      shootTask: { select: { id: true, title: true, date: true } },
      task: { select: { projectName: true } },
      assignments: {
        include: {
          employee: { select: assignedEmployeeSelect },
          submission: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return formatWorkspaceUploadFeed(fullWorkspace, editorItems);
};

const findManagedEditorItem = async (user, workspaceId, itemId) => {
  const workspace = await verifyWorkspaceOwnership(user, workspaceId);
  const item = await prisma.taskItem.findFirst({
    where: {
      id: itemId,
      ...getWorkspaceEditorItemScope(workspace),
    },
    include: {
      shootTask: { select: { id: true, title: true, date: true } },
      task: { select: { projectName: true } },
      assignments: { include: { employee: { select: assignedEmployeeSelect }, submission: true } },
    },
  });
  if (!item) {
    throw new ApiError(404, { code: ERRORS.TASK.NOT_FOUND.code, message: "Editor task item not found." });
  }
  if (!item.assignments.some((assignment) => assignment.status === "VERIFIED" || assignment.submission?.verifiedByManager)) {
    throw new ApiError(400, { code: ERRORS.VALIDATION.INVALID_INPUT.code, message: "Editor submission is not verified yet." });
  }
  return item;
};

exports.approveEditorItemByClient = async (user, workspaceId, itemId) => {
  const item = await findManagedEditorItem(user, workspaceId, itemId);
  if (item.clientApproved) return { item: formatEditorUploadItem(item), alreadyApproved: true };
  return {
    item: formatEditorUploadItem(await prisma.taskItem.update({
    where: { id: itemId },
    data: { clientApproved: true, clientApprovedAt: new Date(), clientApprovedById: user.id },
    include: {
      shootTask: { select: { id: true, title: true, date: true } },
      assignments: { include: { employee: { select: assignedEmployeeSelect }, submission: true } },
    },
    })),
    alreadyApproved: false,
  };
};

exports.markEditorItemUploaded = async (user, workspaceId, itemId) => {
  const item = await findManagedEditorItem(user, workspaceId, itemId);
  if (!item.clientApproved) {
    throw new ApiError(400, { code: ERRORS.VALIDATION.INVALID_INPUT.code, message: "Approve this edited video by client before uploading." });
  }
  if (item.instagramUploaded) return formatEditorUploadItem(item);

  return prisma.$transaction(async (transaction) => {
    const updatedItem = await transaction.taskItem.update({
      where: { id: itemId },
      data: { instagramUploaded: true, instagramUploadedAt: new Date(), instagramUploadedById: user.id },
      include: {
        shootTask: { select: { id: true, title: true, date: true } },
        assignments: { include: { employee: { select: assignedEmployeeSelect }, submission: true } },
      },
    });
    const workspace = item.mediaType === "VIDEO"
      ? await transaction.shootWorkspace.update({
          where: { id: workspaceId },
          data: { videosUploadedCount: { increment: 1 } },
          select: { id: true, videosUploadedCount: true },
        })
      : null;
    return { item: formatEditorUploadItem(updatedItem), workspace };
  });
};

exports.formatWorkspaceUploadFeed = formatWorkspaceUploadFeed;

exports.getShootWorkspaceById = async (user, workspaceId) => {
  const workspace = await verifyWorkspaceAccess(user, workspaceId);
  return formatWorkspace(workspace, user);
};

exports.updateShootWorkspace = async (user, workspaceId, body) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  if (body.projectId) {
    const project = await prisma.project.findUnique({ where: { id: body.projectId }, select: { id: true } });
    if (!project) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Project not found.",
      });
    }
  }

  const workspace = await prisma.shootWorkspace.update({
    where: { id: workspaceId },
    data: {
      ...(body.brandName !== undefined ? { name: body.brandName } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.projectId !== undefined ? { projectId: body.projectId || null } : {}),
      ...(body.pendingUploadCount !== undefined ? { pendingUploadCount: body.pendingUploadCount } : {}),
      ...(body.videosUploadedCount !== undefined ? { videosUploadedCount: body.videosUploadedCount } : {}),
    },
    include: { createdBy: true, project: { select: { id: true, projectName: true, clientName: true } }, members: { include: { user: true } }, tasks: { include: shootTaskInclude } },
  });

  return formatWorkspace(workspace, user);
};

exports.deleteShootWorkspace = async (user, workspaceId) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const workspace = await prisma.shootWorkspace.delete({
    where: { id: workspaceId },
  });

  return { id: workspace.id, deleted: true };
};

exports.addShootWorkspaceMembers = async (user, workspaceId, body) => {
  const workspace = await verifyWorkspaceOwnership(user, workspaceId);

  const employees = await prisma.user.findMany({
    where: {
      employeeId: { in: body.employeeIds },
      role: "EMPLOYEE",
    },
  });

  if (employees.length !== body.employeeIds.length) {
    throw new ApiError(400, {
      code: ERRORS.TASK.EMPLOYEE_NOT_FOUND.code,
      message: ERRORS.TASK.EMPLOYEE_NOT_FOUND.message,
    });
  }

  const existingMembers = await prisma.shootWorkspaceMember.findMany({
    where: {
      workspaceId,
      userId: { in: employees.map((emp) => emp.id) },
    },
  });

  const existingUserIds = existingMembers.map((member) => member.userId);
  const newMembers = employees.filter((emp) => !existingUserIds.includes(emp.id));

  if (newMembers.length > 0) {
    await prisma.shootWorkspaceMember.createMany({
      data: newMembers.map((emp) => ({
        workspaceId,
        userId: emp.id,
      })),
      skipDuplicates: true,
    });
  }

  const updatedWorkspace = await getWorkspace(workspace.id);

  // 🔥 Send email to each newly added member (fire-and-forget)
  if (newMembers.length > 0) {
    const managerUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { name: true },
    });

    for (const emp of newMembers) {
      if (emp.email) {
        sendShootTaskAssignedToEmployeeMail({
          email: emp.email,
          employeeName: emp.name,
          managerName: managerUser?.name || null,
          workspaceName: workspace.name,
          taskTitle: null,
          taskDate: null,
          taskLocation: null,
          description: workspace.description || null,
        }).catch((err) =>
          console.error(`[Mail] Failed to send shoot workspace email to ${emp.email}:`, err.message)
        );
      }
      
      // 🔔 Increment sidebar unread badge for new employee
      incrementUnread(emp.id, "shoots").catch(() => {});
    }
  }

  return formatWorkspace(updatedWorkspace, user);
};

exports.removeShootWorkspaceMember = async (user, workspaceId, memberId) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const member = await prisma.shootWorkspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId: memberId,
      },
    },
  });

  if (!member) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Workspace member not found.",
    });
  }

  await prisma.shootWorkspaceMember.delete({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId: memberId,
      },
    },
  });

  const workspace = await getWorkspace(workspaceId);
  return formatWorkspace(workspace, user);
};

exports.assignShootTaskEmployees = async (user, workspaceId, taskId, body) => {
  const workspace = await prisma.shootWorkspace.findUnique({
    where: { id: workspaceId },
    select: { createdById: true, name: true },
  });
  if (!workspace) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot workspace not found.",
    });
  }
  if (workspace.createdById !== user.id) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const task = await prisma.shootTask.findFirst({
    where: { id: taskId, workspaceId },
    select: {
      id: true,
      title: true,
      date: true,
      location: true,
      description: true,
    },
  });
  if (!task) {
    throw new ApiError(404, {
      code: ERRORS.TASK.NOT_FOUND.code,
      message: ERRORS.TASK.NOT_FOUND.message,
    });
  }

  const employeeIds = [...new Set(body.employeeIds)];
  const [assignees, existingAssignments, manager] = await Promise.all([
    employeeIds.length
      ? prisma.user.findMany({
          where: { employeeId: { in: employeeIds }, role: { in: ["EMPLOYEE", "MANAGER"] } },
          select: assignedEmployeeSelect,
        })
      : [],
    prisma.shootTaskAssignment.findMany({
      where: { taskId },
      select: { userId: true },
    }),
    prisma.user.findUnique({
      where: { id: user.id },
      select: { name: true },
    }),
  ]);
  if (assignees.length !== employeeIds.length) {
    throw new ApiError(400, {
      code: ERRORS.TASK.EMPLOYEE_NOT_FOUND.code,
      message: "One or more selected shoot assignees could not be found.",
    });
  }

  const assigneeUserIds = assignees.map((assignee) => assignee.id);
  const selectedUserIds = new Set(assigneeUserIds);
  const existingUserIds = new Set(existingAssignments.map(({ userId }) => userId));
  const newAssignees = assignees.filter((assignee) => !existingUserIds.has(assignee.id));

  await prisma.$transaction(async (transaction) => {
    if (assigneeUserIds.length) {
      await transaction.shootTaskAssignment.deleteMany({
        where: { taskId, userId: { notIn: assigneeUserIds } },
      });
      if (newAssignees.length) {
        await transaction.shootTaskAssignment.createMany({
          data: newAssignees.map((assignee) => ({ taskId, userId: assignee.id })),
          skipDuplicates: true,
        });
      }
    } else {
      await transaction.shootTaskAssignment.deleteMany({ where: { taskId } });
    }
  });

  for (const assignee of newAssignees) {
    if (assignee.email) {
      sendShootTaskAssignedToEmployeeMail({
        email: assignee.email,
        employeeName: assignee.name,
        managerName: manager?.name || null,
        workspaceName: workspace?.name || null,
        taskTitle: task.title,
        taskDate: task.date,
        taskLocation: task.location,
        description: task.description,
      }).catch((err) =>
        console.error(`[Mail] Failed to send shoot task email to ${assignee.email}:`, err.message)
      );
    }
    incrementUnread(assignee.id, "shoots").catch(() => {});
  }

  const assignments = await prisma.shootTaskAssignment.findMany({
    where: { taskId, userId: { in: [...selectedUserIds] } },
    select: {
      assignedAt: true,
      user: { select: assignedEmployeeSelect },
    },
  });
  return {
    assignedEmployees: assignments.map((assignment) => ({
      assignedAt: assignment.assignedAt,
      ...assignment.user,
    })),
  };
};

exports.removeShootTaskEmployee = async (user, workspaceId, taskId, employeeId) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const task = await prisma.shootTask.findFirst({ where: { id: taskId, workspaceId } });
  if (!task) {
    throw new ApiError(404, {
      code: ERRORS.TASK.NOT_FOUND.code,
      message: ERRORS.TASK.NOT_FOUND.message,
    });
  }

  const employee = await prisma.user.findFirst({
    where: { employeeId, role: { in: ["EMPLOYEE", "MANAGER"] } },
    select: { id: true },
  });
  if (!employee) {
    throw new ApiError(404, {
      code: ERRORS.TASK.EMPLOYEE_NOT_FOUND.code,
      message: ERRORS.TASK.EMPLOYEE_NOT_FOUND.message,
    });
  }

  await prisma.shootTaskAssignment.deleteMany({ where: { taskId, userId: employee.id } });
  const updatedTask = await prisma.shootTask.findUnique({
    where: { id: taskId },
    include: shootTaskInclude,
  });
  return formatShootTask(updatedTask);
};

exports.submitShootExtraContent = async (user, workspaceId, taskId, body) => {
  const { task } = await verifyShootTaskAccess(user, workspaceId, taskId);

  const userRole = (user.role || "").toUpperCase();
  if (!["EMPLOYEE", "MANAGER"].includes(userRole)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  if (!task.assignments.some((assignment) => assignment.userId === user.id)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const extraContent = await prisma.shootExtraContent.create({
    data: {
      taskId: task.id,
      submittedById: user.id,
      type: body.type || null,
      extraPics: body.extraPics || 0,
      extraReels: body.extraReels || 0,
      driveLink: body.driveLink.trim(),
      referenceLink: body.referenceLink?.trim() || null,
      notes: body.notes || null,
    },
    include: {
      submittedBy: { select: assignedEmployeeSelect },
    },
  });

  return formatExtraContent(extraContent);
};

exports.getShootExtraContent = async (user, workspaceId, taskId) => {
  await verifyShootTaskAccess(user, workspaceId, taskId);

  const content = await prisma.shootExtraContent.findMany({
    where: { taskId },
    include: {
      submittedBy: { select: assignedEmployeeSelect },
    },
    orderBy: { submittedAt: "desc" },
  });

  return content.map(formatExtraContent);
};

exports.createShootTask = async (user, workspaceId, body) => {
  const workspace = await verifyWorkspaceOwnership(user, workspaceId);

  const task = await prisma.shootTask.create({
    data: {
      workspaceId: workspace.id,
      title: body.title,
      description: body.description || null,
      noOfPics: body.noOfPics,
      noOfReels: body.noOfReels,
      date: body.date ?? null,
      arrivalTime: body.arrivalTime ?? null,
      location: body.location ?? null,
      setupType: body.setupType ?? null,
      createdById: user.id,
    },
    include: shootTaskInclude,
  });

  return formatShootTask(task);
};

exports.getShootTasks = async (user, workspaceId) => {
  await verifyWorkspaceAccess(user, workspaceId);

  const tasks = await prisma.shootTask.findMany({
    where: {
      workspaceId,
      ...(user.role === "EMPLOYEE"
        ? { assignments: { some: { userId: user.id } } }
        : {}),
    },
    include: shootTaskInclude,
    orderBy: { createdAt: "desc" },
  });

  return tasks.map(formatShootTask);
};

exports.getMyShootTasks = async (user) => {
  const where =
    ["ADMIN", "HR"].includes(user.role)
      ? undefined
      : { assignments: { some: { userId: user.id } } };

  const tasks = await prisma.shootTask.findMany({
    where,
    include: { workspace: true, ...shootTaskInclude },
    orderBy: { createdAt: "desc" },
  });

  return tasks.map((task) => ({ ...formatShootTask(task), workspaceName: task.workspace?.name ?? null }));
};

exports.getManagerShootSubmissions = async (user) => {
  const workspaces = await prisma.shootWorkspace.findMany({
    where: { createdById: user.id },
    include: {
      project: { select: { id: true, projectName: true, clientName: true } },
      tasks: {
        include: {
          assignments: {
            include: { user: { select: assignedEmployeeSelect } },
          },
          subtasks: {
            where: { submissionLinks: { isEmpty: false } },
            include: {
              submittedBy: { select: assignedEmployeeSelect },
              reviewedBy: { select: assignedEmployeeSelect },
            },
            orderBy: { submittedAt: "desc" },
          },
          extraContent: {
            include: { submittedBy: { select: assignedEmployeeSelect } },
            orderBy: { submittedAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return formatManagerShootSubmissions(workspaces);
};

exports.formatManagerShootSubmissions = formatManagerShootSubmissions;

exports.getShootTaskById = async (user, workspaceId, taskId) => {
  await verifyShootTaskAccess(user, workspaceId, taskId);

  const task = await prisma.shootTask.findFirst({
    where: { id: taskId, workspaceId },
    include: shootTaskInclude,
  });

  if (!task) {
    throw new ApiError(404, {
      code: ERRORS.TASK.NOT_FOUND.code,
      message: ERRORS.TASK.NOT_FOUND.message,
    });
  }

  return formatShootTask(task);
};

exports.updateShootTask = async (user, workspaceId, taskId, body) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const task = await prisma.shootTask.findFirst({ where: { id: taskId, workspaceId } });
  if (!task) {
    throw new ApiError(404, {
      code: ERRORS.TASK.NOT_FOUND.code,
      message: ERRORS.TASK.NOT_FOUND.message,
    });
  }

  const updatedTask = await prisma.shootTask.update({
    where: { id: taskId },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.noOfPics !== undefined ? { noOfPics: body.noOfPics } : {}),
      ...(body.noOfReels !== undefined ? { noOfReels: body.noOfReels } : {}),
      ...(body.date !== undefined ? { date: body.date ?? null } : {}),
      ...(body.arrivalTime !== undefined ? { arrivalTime: body.arrivalTime ?? null } : {}),
      ...(body.location !== undefined ? { location: body.location ?? null } : {}),
      ...(body.setupType !== undefined ? { setupType: body.setupType ?? null } : {}),
    },
    include: shootTaskInclude,
  });

  return formatShootTask(updatedTask);
};

exports.deleteShootTask = async (user, workspaceId, taskId) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const task = await prisma.shootTask.findFirst({ where: { id: taskId, workspaceId } });
  if (!task) {
    throw new ApiError(404, {
      code: ERRORS.TASK.NOT_FOUND.code,
      message: ERRORS.TASK.NOT_FOUND.message,
    });
  }

  await prisma.shootTask.delete({ where: { id: taskId } });
  return { id: taskId, deleted: true };
};

exports.createShootSubTask = async (user, workspaceId, taskId, body) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const task = await prisma.shootTask.findFirst({ where: { id: taskId, workspaceId } });
  if (!task) {
    throw new ApiError(404, {
      code: ERRORS.TASK.NOT_FOUND.code,
      message: ERRORS.TASK.NOT_FOUND.message,
    });
  }

  // 🔥 Validate dayId if provided
  let validDayId = null;
  if (body.dayId && typeof body.dayId === "string" && body.dayId.trim() !== "") {
    const day = await prisma.projectMonthlySheetDay.findUnique({
      where: { id: body.dayId.trim() },
    });
    if (day) {
      validDayId = day.id;
    }
  }

  const subtask = await prisma.shootSubTask.create({
    data: {
      task: { connect: { id: taskId } },
      ...(validDayId ? { day: { connect: { id: validDayId } } } : {}),
      title: body.title,
      description: body.description || null,
      type: normalizeShootSubtaskType(body.type),
      referenceLinks: Array.isArray(body.referenceLinks) ? body.referenceLinks : [],
      videoType: body.videoType || "HORIZONTAL",
      setupType: body.setupType ?? null,
      status: "DRAFT",
    },
  });

  const result = {
    id: subtask.id,
    taskId: subtask.taskId,
    dayId: subtask.dayId,
    title: subtask.title,
    description: subtask.description,
    type: subtask.type,
    referenceLinks: subtask.referenceLinks,
    videoType: subtask.videoType,
    setupType: subtask.setupType,
    status: subtask.status,
    createdAt: subtask.createdAt,
    updatedAt: subtask.updatedAt,
  };

  // Notify only employees assigned to this shoot.
  try {
    const workspace = await prisma.shootWorkspace.findUnique({
      where: { id: workspaceId },
      include: {
        tasks: {
          where: { id: taskId },
          include: {
            assignments: {
              include: { user: { select: { id: true, name: true, email: true } } },
            },
          },
        },
      },
    });

    const assignedEmployees = workspace?.tasks[0]?.assignments || [];
    if (assignedEmployees.length > 0) {
      const managerUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { name: true },
      });

      const taskDateStr = task.date
        ? new Date(task.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
        : null;

      for (const assignment of assignedEmployees) {
        if (assignment.user.email) {
          sendShootTaskAssignedToEmployeeMail({
            email: assignment.user.email,
            employeeName: assignment.user.name,
            managerName: managerUser?.name || null,
            workspaceName: workspace.name,
            taskTitle: subtask.title,
            taskDate: taskDateStr,
            taskLocation: task.location || null,
            description: subtask.description || null,
          }).catch((err) =>
            console.error(`[Mail] Failed to send shoot subtask email to ${assignment.user.email}:`, err.message)
          );
        }
        
        incrementUnread(assignment.user.id, "shoots").catch(() => {});
      }
    }
  } catch (mailErr) {
    console.error("[Mail] Error fetching workspace members for shoot subtask email:", mailErr.message);
  }

  return result;
};

exports.submitShootSubTask = async (user, workspaceId, taskId, subtaskId, body) => {
  const { task } = await verifyShootTaskAccess(user, workspaceId, taskId);
  if (
    (user.role || "").toUpperCase() === "MANAGER" &&
    !task.assignments.some((assignment) => assignment.userId === user.id)
  ) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const subtask = await prisma.shootSubTask.findFirst({
    where: {
      id: subtaskId,
      taskId,
    },
  });

  if (!subtask) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot subtask not found.",
    });
  }

  if (subtask.status === "SUBMITTED" || subtask.status === "APPROVED") {
    throw new ApiError(400, {
      code: ERRORS.TASK.ALREADY_SUBMITTED.code,
      message:
        subtask.status === "APPROVED"
          ? "This shoot subtask has already been approved and cannot be resubmitted."
          : "This shoot subtask is already pending review. Wait for the manager's decision.",
    });
  }

  // ✅ REJECTED status is explicitly allowed for resubmission — fall through

  const normalizedType = body.type !== undefined ? normalizeShootSubtaskType(body.type) : undefined;
  const updatedSubtask = await prisma.shootSubTask.update({
    where: { id: subtaskId },
    data: {
      submissionLinks: body.submissionLinks ?? [],
      unableToSubmitReason: body.unableToSubmitReason ?? null,
      submittedById: user.id,
      submittedAt: new Date(),
      status: body.submissionLinks ? "SUBMITTED" : "UNABLE_TO_SUBMIT",
      reviewReason: null,
      reviewedAt: null,
      reviewedById: null,
    },
  });

  // 🔥 Email the workspace creator (manager) about submission (fire-and-forget)
  if (body.submissionLinks && body.submissionLinks.length > 0) {
    const isResubmission = subtask.status === "REJECTED";

    prisma.shootWorkspace.findUnique({
      where: { id: workspaceId },
      include: { createdBy: true },
    }).then(async (workspace) => {
      if (!workspace?.createdBy?.email) return;
      const manager = workspace.createdBy;
      const emp = await prisma.user.findUnique({ where: { id: user.id } });
      // 🔔 Increment sidebar unread badge for workspace creator (manager)
      incrementUnread(manager.id, "shoots").catch(() => {});

      return sendSubmissionMailToManager({
        email: manager.email,
        managerName: manager.name,
        employeeName: emp?.name || "Employee",
        taskTitle: updatedSubtask.title,
        remarks: isResubmission
          ? `[RESUBMISSION] Employee has resubmitted this shoot subtask after rejection. Workspace: ${workspace.name}`
          : `Shoot subtask submission in workspace: ${workspace.name}`,
        driveLink: (body.submissionLinks || []).join(", "),
      });
    }).catch((err) =>
      console.error("[Mail] Failed to send shoot submission email to manager:", err.message)
    );
  }

  return {
    id: updatedSubtask.id,
    taskId: updatedSubtask.taskId,
    dayId: updatedSubtask.dayId,
    title: updatedSubtask.title,
    description: updatedSubtask.description,
    type: updatedSubtask.type,
    referenceLinks: updatedSubtask.referenceLinks,
    videoType: updatedSubtask.videoType,
    setupType: updatedSubtask.setupType,
    submissionLinks: updatedSubtask.submissionLinks,
    unableToSubmitReason: updatedSubtask.unableToSubmitReason,
    submittedById: updatedSubtask.submittedById,
    submittedAt: updatedSubtask.submittedAt,
    status: updatedSubtask.status,
    reviewReason: updatedSubtask.reviewReason,
    reviewedById: updatedSubtask.reviewedById,
    reviewedAt: updatedSubtask.reviewedAt,
    createdAt: updatedSubtask.createdAt,
    updatedAt: updatedSubtask.updatedAt,
  };
};

exports.reviewShootSubTask = async (user, workspaceId, taskId, subtaskId, body) => {
  await verifyWorkspaceAccess(user, workspaceId);

  const subtask = await prisma.shootSubTask.findFirst({
    where: {
      id: subtaskId,
      taskId,
    },
    include: { day: true },
  });

  if (!subtask) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot subtask not found.",
    });
  }

  if (subtask.status !== "SUBMITTED") {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Only submitted subtasks can be reviewed.",
    });
  }

  const updatedSubtask = await prisma.shootSubTask.update({
    where: { id: subtaskId },
    data: {
      status: body.status,
      reviewReason: body.reviewReason || null,
      reviewedById: user.id,
      reviewedAt: new Date(),
    },
  });

  // 🔥 When approved, update the monthly sheet day with submission links
  if (body.status === "APPROVED" && subtask.dayId && subtask.submissionLinks.length > 0) {
    // Get the current day's submissionLinks
    const day = await prisma.projectMonthlySheetDay.findUnique({
      where: { id: subtask.dayId },
    });

    if (day) {
      // Merge existing submission links with new ones (avoid duplicates)
      const mergedLinks = Array.from(
        new Set([...day.submissionLinks, ...subtask.submissionLinks])
      );

      // Update the day with merged submission links
      await prisma.projectMonthlySheetDay.update({
        where: { id: subtask.dayId },
        data: {
          submissionLinks: mergedLinks,
        },
      });
    }
  }

  // 🔥 Email the employee who submitted about the review result (fire-and-forget)
  if (subtask.submittedById) {
    prisma.user.findUnique({ where: { id: subtask.submittedById } })
      .then((emp) => {
        if (!emp?.email) return;
        if (body.status === "APPROVED") {
          return sendApprovalMailToEmployee({
            email: emp.email,
            employeeName: emp.name,
            taskTitle: subtask.title,
          });
        } else if (body.status === "REJECTED") {
          return sendRejectionMailToEmployee({
            email: emp.email,
            employeeName: emp.name,
            taskTitle: subtask.title,
            reason: body.reviewReason || "No details provided",
          });
        }
      })
      .catch((err) =>
        console.error("[Mail] Failed to send shoot review email to employee:", err.message)
      );
  }

  return {
    id: updatedSubtask.id,
    taskId: updatedSubtask.taskId,
    dayId: updatedSubtask.dayId,
    title: updatedSubtask.title,
    description: updatedSubtask.description,
    type: updatedSubtask.type,
    referenceLinks: updatedSubtask.referenceLinks,
    videoType: updatedSubtask.videoType,
    setupType: updatedSubtask.setupType,
    submissionLinks: updatedSubtask.submissionLinks,
    unableToSubmitReason: updatedSubtask.unableToSubmitReason,
    submittedById: updatedSubtask.submittedById,
    submittedAt: updatedSubtask.submittedAt,
    status: updatedSubtask.status,
    reviewReason: updatedSubtask.reviewReason,
    reviewedById: updatedSubtask.reviewedById,
    reviewedAt: updatedSubtask.reviewedAt,
    createdAt: updatedSubtask.createdAt,
    updatedAt: updatedSubtask.updatedAt,
  };
};

exports.getShootSubTasks = async (user, workspaceId, taskId) => {
  await verifyShootTaskAccess(user, workspaceId, taskId);

  const subtasks = await prisma.shootSubTask.findMany({
    where: { taskId },
    orderBy: { createdAt: "desc" },
  });

  return subtasks.map((subtask) => ({
    id: subtask.id,
    taskId: subtask.taskId,
    dayId: subtask.dayId,
    title: subtask.title,
    description: subtask.description,
    type: subtask.type,
    referenceLinks: subtask.referenceLinks,
    videoType: subtask.videoType,
    setupType: subtask.setupType,
    submissionLinks: subtask.submissionLinks,
    unableToSubmitReason: subtask.unableToSubmitReason,
    submittedById: subtask.submittedById,
    submittedAt: subtask.submittedAt,
    status: subtask.status,
    reviewReason: subtask.reviewReason,
    reviewedById: subtask.reviewedById,
    reviewedAt: subtask.reviewedAt,
    createdAt: subtask.createdAt,
    updatedAt: subtask.updatedAt,
  }));
};

exports.getShootSubTaskById = async (user, workspaceId, taskId, subtaskId) => {
  await verifyShootTaskAccess(user, workspaceId, taskId);

  const subtask = await prisma.shootSubTask.findFirst({
    where: { id: subtaskId, taskId },
  });

  if (!subtask) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot subtask not found.",
    });
  }

  return {
    id: subtask.id,
    taskId: subtask.taskId,
    dayId: subtask.dayId,
    title: subtask.title,
    description: subtask.description,
    type: subtask.type,
    referenceLinks: subtask.referenceLinks,
    videoType: subtask.videoType,
    setupType: subtask.setupType,
    submissionLinks: subtask.submissionLinks,
    unableToSubmitReason: subtask.unableToSubmitReason,
    submittedById: subtask.submittedById,
    submittedAt: subtask.submittedAt,
    status: subtask.status,
    reviewReason: subtask.reviewReason,
    reviewedById: subtask.reviewedById,
    reviewedAt: subtask.reviewedAt,
    createdAt: subtask.createdAt,
    updatedAt: subtask.updatedAt,
  };
};

exports.updateShootSubTask = async (user, workspaceId, taskId, subtaskId, body) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const subtask = await prisma.shootSubTask.findFirst({
    where: { id: subtaskId, taskId },
  });

  if (!subtask) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot subtask not found.",
    });
  }

  let validDayId = undefined;
  if (body.dayId !== undefined) {
    if (body.dayId && typeof body.dayId === "string" && body.dayId.trim() !== "") {
      const day = await prisma.projectMonthlySheetDay.findUnique({
        where: { id: body.dayId.trim() },
      });
      validDayId = day ? day.id : null;
    } else {
      validDayId = null;
    }
  }

  const normalizedType = body.type !== undefined
    ? normalizeShootSubtaskType(body.type)
    : undefined;

  const updatedSubtask = await prisma.shootSubTask.update({
    where: { id: subtaskId },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(normalizedType !== undefined ? { type: normalizedType, videoType: body.videoType || "HORIZONTAL" } : {}),
      ...(body.referenceLinks !== undefined ? { referenceLinks: Array.isArray(body.referenceLinks) ? body.referenceLinks : [] } : {}),
      ...(body.videoType !== undefined && normalizedType === undefined ? { videoType: body.videoType || "HORIZONTAL" } : {}),
      ...(body.setupType !== undefined ? { setupType: body.setupType ?? null } : {}),
      ...(validDayId !== undefined ? { dayId: validDayId } : {}),
    },
  });

  return {
    id: updatedSubtask.id,
    taskId: updatedSubtask.taskId,
    dayId: updatedSubtask.dayId,
    title: updatedSubtask.title,
    description: updatedSubtask.description,
    type: updatedSubtask.type,
    referenceLinks: updatedSubtask.referenceLinks,
    videoType: updatedSubtask.videoType,
    setupType: updatedSubtask.setupType,
    submissionLinks: updatedSubtask.submissionLinks,
    unableToSubmitReason: updatedSubtask.unableToSubmitReason,
    submittedById: updatedSubtask.submittedById,
    submittedAt: updatedSubtask.submittedAt,
    status: updatedSubtask.status,
    reviewReason: updatedSubtask.reviewReason,
    reviewedById: updatedSubtask.reviewedById,
    reviewedAt: updatedSubtask.reviewedAt,
    createdAt: updatedSubtask.createdAt,
    updatedAt: updatedSubtask.updatedAt,
  };
};

exports.deleteShootSubTask = async (user, workspaceId, taskId, subtaskId) => {
  await verifyWorkspaceOwnership(user, workspaceId);

  const subtask = await prisma.shootSubTask.findFirst({
    where: { id: subtaskId, taskId },
  });

  if (!subtask) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Shoot subtask not found.",
    });
  }

  await prisma.shootSubTask.delete({ where: { id: subtaskId } });
  return { id: subtaskId, deleted: true };
};
