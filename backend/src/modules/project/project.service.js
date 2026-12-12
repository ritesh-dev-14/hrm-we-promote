const prisma = require("../../config/prisma");
const ApiError = require("../../utils/ApiError");
const ERRORS = require("../../utils/errors");
const cloudinary = require("../../utils/cloudinary");
const { sendProjectAssignedToManagerMail } = require("../mail/mail.service");
const { incrementUnread } = require("../../services/sidebarUnread.service");
const { shouldEnableProjectOnboarding } = require("../project-onboarding/project-onboarding.checklist");
const { getDepartmentReportFilter } = require("../weekly-voice-report/weekly-voice-report.utils");

const VALID_PRIORITIES = ["P1", "P2", "P3", "P4"];

const FREQUENCY_DEPARTMENTS = [
  "SEO",
  "SEO Department",
  "Seo Department",
  "Social Media",
  "Social Media Department",
];

const isFrequencyDepartmentName = (departmentName = "") => {
  const normalizedName = departmentName.toLowerCase();
  return (
    FREQUENCY_DEPARTMENTS.some((name) => normalizedName === name.toLowerCase()) ||
    normalizedName.includes("seo") ||
    normalizedName.includes("social media") ||
    normalizedName.includes("smm")
  );
};

const SEO_DEPARTMENTS = [
  "SEO",
  "SEO Department",
  "Seo Department",
];

const WEB_DEV_DEPARTMENTS = [
  "Web Development",
  "Web Development Department",
  "IT",
];

const countExtraContent = (items = [], type) => (items || []).reduce(
  (total, item) => total + (item.type ? (item.type === type ? 1 : 0) : Number(item[type === "PIC" ? "extraPics" : "extraReels"] || 0)),
  0,
);

const formatShootContent = (workspaces = []) => {
  const totals = {
    plannedPics: 0,
    plannedReels: 0,
    submittedPics: 0,
    submittedReels: 0,
    approvedPics: 0,
    approvedReels: 0,
    extraPics: 0,
    extraReels: 0,
  };

  const shoots = [];
  for (const workspace of workspaces) {
    for (const task of workspace.tasks || []) {
      const summary = {
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        shootId: task.id,
        shootName: task.title,
        date: task.date,
        plannedPics: task.noOfPics,
        plannedReels: task.noOfReels,
        submittedPics: (task.subtasks || []).filter((item) => item.type === "PIC" && item.status !== "DRAFT").length,
        submittedReels: (task.subtasks || []).filter((item) => item.type === "REEL" && item.status !== "DRAFT").length,
        approvedPics: (task.subtasks || []).filter((item) => item.type === "PIC" && item.status === "APPROVED").length,
        approvedReels: (task.subtasks || []).filter((item) => item.type === "REEL" && item.status === "APPROVED").length,
        extraPics: countExtraContent(task.extraContent, "PIC"),
        extraReels: countExtraContent(task.extraContent, "REEL"),
        extraContent: (task.extraContent || []).map((item) => ({
          id: item.id,
          type: item.type,
          extraPics: item.extraPics,
          extraReels: item.extraReels,
          driveLink: item.driveLink,
          referenceLink: item.referenceLink,
          notes: item.notes,
          submittedAt: item.submittedAt,
        })),
      };

      for (const key of Object.keys(totals)) totals[key] += summary[key];
      shoots.push(summary);
    }
  }

  return { totals, shoots };
};

const formatProject = (project) => {
  const department = project.department || { id: null, name: null };
  const createdBy =
    project.createdBy ||
    {
      id: null,
      employeeId: null,
      name: null,
      role: null,
    };

  return {
    id: project.id,
    projectName: project.projectName,
    description: project.description,
    department: {
      id: department.id,
      name: department.name,
    },
    startDate: project.startDate,
    endDate: project.endDate,
    renewalDate: project.renewalDate,
    frequency: project.frequency,
    clientName: project.clientName,
    monthlyBudget: project.monthlyBudget,
    objective: project.objective,
    area: project.area,
    fundsAddedBy: project.fundsAddedBy,
    isRunning: project.isRunning,
    location: project.location,
    phone: project.phone,
    fbEmail: project.fbEmail,
    fbPassword: project.fbPassword,
    instaEmail: project.instaEmail,
    instaPassword: project.instaPassword,
    reference: project.reference || [],
    taste: project.taste || [],
    instaUsername: project.instaUsername,
    facebookUsername: project.facebookUsername,
    linkedinEmail: project.linkedinEmail,
    linkedinPassword: project.linkedinPassword,
    youtubeEmail: project.youtubeEmail,
    youtubePassword: project.youtubePassword,
    twitterEmail: project.twitterEmail,
    twitterPassword: project.twitterPassword,
    logo: project.logo,
    endScreenVideoUrl: project.endScreenVideoUrl,
    reasons: project.reasons || [],
    projectStartDate: project.projectStartDate,
    // Web Development Department specific fields
    domainName: project.domainName,
    domainPassword: project.domainPassword,
    clientEmail: project.clientEmail,
    clientEmailPassword: project.clientEmailPassword,
    requirements: project.requirements,
    // SEO Department specific fields
    seoEmail: project.seoEmail,
    seoPassword: project.seoPassword,
    seoName: project.seoName,
    seoContact: project.seoContact,
    // Client classification
    clientPriority: project.clientPriority || null,
    status: project.status,
    createdBy: {
      id: createdBy.id,
      employeeId: createdBy.employeeId,
      name: createdBy.name,
      role: createdBy.role,
    },
    assignments: project.assignments
      .filter((assignment) => assignment.manager)
      .map((assignment) => ({
        id: assignment.id,
        assignedAt: assignment.assignedAt,
        manager: {
          id: assignment.manager.id,
          employeeId: assignment.manager.employeeId,
          name: assignment.manager.name,
          role: assignment.manager.role,
          position: assignment.manager.position,
        },
      })),
    shootContent: project.shootWorkspaces
      ? formatShootContent(project.shootWorkspaces)
      : { totals: null, shoots: [] },
    lastCommunication: project.whatsappMessages && project.whatsappMessages.length > 0 
      ? project.whatsappMessages[0].createdAt 
      : null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
};

exports.createProject = async (user, body) => {
  if (!["ADMIN", "HR", "EA", "COORDINATOR"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const assignToList = Array.isArray(body.assignTo)
    ? body.assignTo
    : body.assignedToId
      ? [body.assignedToId]
      : [];

  const finalProjectName = (body.projectName || body.clientName || "").trim();
  if (!finalProjectName) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "projectName or clientName is required.",
    });
  }

  const department = await prisma.department.findUnique({
    where: { id: body.departmentId },
  });

  if (!department) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Department not found.",
    });
  }

  const isFrequencyDepartment = isFrequencyDepartmentName(department.name);
  const isSocialMediaDepartment = [
    "Social Media",
    "Social Media Department",
  ].includes(department.name);
  const isWebDevDepartment = WEB_DEV_DEPARTMENTS.includes(department.name);
  const isMarketingLikeDepartment = [
    "Social Media",
    "Social Media Department",
    "Marketing",
    "Marketing Department",
    "Meta Ads",
    "Meta Ads Department",
  ].includes(department.name);

  if (isFrequencyDepartment) {
    if (!body.frequency) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Frequency is required for SEO and Social Media departments.",
      });
    }

    if (!body.renewalDate) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Renewal date is required for SEO and Social Media departments.",
      });
    }

    if (new Date(body.renewalDate) <= new Date(body.endDate)) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Renewal date must be after the end date.",
      });
    }
  } else {
    if (body.frequency || body.renewalDate) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Frequency and renewal date are only allowed for SEO and Social Media departments.",
      });
    }
  }

  if (isSocialMediaDepartment || isMarketingLikeDepartment) {
    // Social Media and marketing-style projects may be created before credentials are collected.
    // The assigned manager will fill these fields later.
  } else if (
    (!isWebDevDepartment && (body.clientName || body.phone)) ||
    body.location ||
    body.fbEmail ||
    body.fbPassword ||
    body.instaEmail ||
    body.instaPassword ||
    body.projectStartDate ||
    body.instaUsername ||
    body.facebookUsername
  ) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message:
        "Social Media credential fields are only allowed for Social Media and marketing projects.",
    });
  }

  const uniqueAssignments = new Set(assignToList);

  if (uniqueAssignments.size !== assignToList.length) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Duplicate manager IDs are not allowed in assignTo.",
    });
  }

  if (assignToList.length === 0) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "At least one manager must be assigned.",
    });
  }

  const managers = await prisma.user.findMany({
    where: {
      OR: [
        { id: { in: assignToList } },
        { employeeId: { in: assignToList } },
      ],
    },
  });

  let currentUser = null;

  if (user?.id) {
    currentUser = await prisma.user.findUnique({
      where: { id: user.id },
    });
  }

  if (!currentUser && user?.employeeId) {
    currentUser = await prisma.user.findUnique({
      where: { employeeId: user.employeeId },
    });
  }

  if (!currentUser) {
    throw new ApiError(401, ERRORS.AUTH.UNAUTHORIZED);
  }

  user = currentUser;

  if (managers.length !== assignToList.length) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "One or more assigned managers were not found.",
    });
  }

  const invalidAssigned = managers.find(
    (manager) => manager.role !== "MANAGER"
  );

  if (invalidAssigned) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Assigned users must be managers.",
    });
  }

  const project = await prisma.project.create({
    data: {
      projectName: finalProjectName,
      description: body.description || null,
      departmentId: body.departmentId,
      startDate: new Date(body.startDate),
      endDate: new Date(body.endDate),
      renewalDate: body.renewalDate ? new Date(body.renewalDate) : null,
      frequency: body.frequency || null,
      clientName: body.clientName || finalProjectName,
      monthlyBudget: body.monthlyBudget != null && body.monthlyBudget !== "" ? Number(body.monthlyBudget) : null,
      objective: body.objective || null,
      area: body.area || null,
      fundsAddedBy: body.fundsAddedBy || null,
      isRunning: body.isRunning ?? false,
      location: body.location || null,
      phone: body.phone || null,
      fbEmail: body.fbEmail || null,
      fbPassword: body.fbPassword || null,
      instaEmail: body.instaEmail || null,
      instaPassword: body.instaPassword || null,
      projectStartDate: body.projectStartDate
        ? new Date(body.projectStartDate)
        : null,
      reference: body.reference || [],
      taste: body.taste || [],
      instaUsername: body.instaUsername || null,
      facebookUsername: body.facebookUsername || null,
      linkedinEmail: body.linkedinEmail || null,
      linkedinPassword: body.linkedinPassword || null,
      youtubeEmail: body.youtubeEmail || null,
      youtubePassword: body.youtubePassword || null,
      twitterEmail: body.twitterEmail || null,
      twitterPassword: body.twitterPassword || null,
      logo: body.logo || null,
      reasons: body.reasons || [],
      // Web Development Department specific fields
      domainName: body.domainName || null,
      domainPassword: body.domainPassword || null,
      clientEmail: body.clientEmail || null,
      clientEmailPassword: body.clientEmailPassword || null,
      requirements: body.requirements || null,
      // SEO Department specific fields
      seoEmail: body.seoEmail || null,
      seoPassword: body.seoPassword || null,
      seoName: body.seoName || null,
      seoContact: body.seoContact || null,
      // Client classification
      clientPriority: body.clientPriority || null,
      onboardingEnabled: shouldEnableProjectOnboarding(department.name),
      createdById: user.id,
      assignments: {
        create: managers.map((manager) => ({
          managerId: manager.id,
        })),
      },
    },
    include: {
      department: true,
      createdBy: true,
      assignments: {
        include: {
          manager: true,
        },
      },
      whatsappMessages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true }
      }
    },
  });

  const formatted = formatProject(project);

  // 🔥 Send email notifications to each assigned manager (fire-and-forget)
  const startDateStr = project.startDate
    ? new Date(project.startDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : null;
  const endDateStr = project.endDate
    ? new Date(project.endDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : null;

  for (const assignment of project.assignments) {
    if (assignment.manager && assignment.manager.email) {
      sendProjectAssignedToManagerMail({
        email: assignment.manager.email,
        managerName: assignment.manager.name,
        projectName: project.projectName,
        departmentName: project.department?.name || null,
        startDate: startDateStr,
        endDate: endDateStr,
        hrName: user.name || null,
        description: project.description || null,
      }).catch((err) =>
        console.error(`[Mail] Failed to send project assignment email to ${assignment.manager.email}:`, err.message)
      );

      // 🔔 Increment sidebar unread badge for assigned manager
      incrementUnread(assignment.manager.id, "projects").catch(() => {});
    }
  }

  return formatted;
};

exports.getProjects = async (user, query = {}) => {
  const {
    page = 1,
    limit = 15,
    search = "",
    department = "",
    status = "",
    activation = "",
    isRunning,
    clientPriority = "",
    managerId = "",
  } = query;

  const take = Math.min(Number(limit), 100);
  const skip = (Math.max(Number(page), 1) - 1) * take;
  const normalizedPriority = String(clientPriority).toUpperCase();
  if (
    normalizedPriority &&
    normalizedPriority !== "ALL" &&
    normalizedPriority !== "UNSET" &&
    !VALID_PRIORITIES.includes(normalizedPriority)
  ) {
    throw new ApiError(400, "Invalid project priority filter.");
  }

  const roleFilter =
    user.role === "MANAGER"
      ? { assignments: { some: { managerId: user.id } } }
      : undefined;

  if (!roleFilter && !["ADMIN", "HR", "EA", "COORDINATOR", "EMPLOYEE", "QA"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  // Build where clause
  const where = {
    ...roleFilter,
    ...(search ? {
      OR: [
        { projectName: { contains: search, mode: "insensitive" } },
        { clientName:  { contains: search, mode: "insensitive" } },
      ],
    } : {}),
    ...(department ? { department: { name: { contains: department, mode: "insensitive" } } } : {}),
    ...(status ? { status } : {}),
    ...(activation === "active" ? { status: { not: "PAUSED" } } : {}),
    ...(activation === "deactivated" ? { status: "PAUSED" } : {}),
    ...(isRunning !== undefined ? { isRunning: isRunning === "true" || isRunning === true } : {}),
    ...(normalizedPriority === "UNSET"
      ? { clientPriority: null }
      : normalizedPriority && normalizedPriority !== "ALL"
        ? { clientPriority: normalizedPriority }
        : {}),
  };
  if (managerId && user.role !== "MANAGER") {
    where.AND = [
      ...(where.AND || []),
      { assignments: { some: { managerId } } },
    ];
  }
 
  if (["ADMIN", "HR", "MANAGER"].includes(user.role) && query.summary === "true") {
    const [projects, total] = await Promise.all([
      prisma.project.findMany({
        where,
        skip,
        take,
        select: {
          id: true,
          projectName: true,
          clientName: true,
          startDate: true,
          endDate: true,
          monthlyBudget: true,
          monthlyBudgets: {
            select: { month: true, year: true, amount: true },
          },
          clientPriority: true,
          objective: true,
          area: true,
          fundsAddedBy: true,
          isRunning: true,
          logo: true,
          status: true,
          department: {
            select: { id: true, name: true },
          },
          createdBy: {
            select: { id: true, employeeId: true, name: true },
          },
          assignments: {
            select: {
              manager: {
                select: { id: true, name: true, employeeId: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.project.count({ where }),
    ]);

    return {
      data: projects,
      pagination: {
        total,
        page: Number(page),
        limit: take,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  const [projects, total] = await Promise.all([
    prisma.project.findMany({
      where,
      skip,
      take,
      include: {
        department: true,
        createdBy: true,
        assignments: {
          include: { manager: true },
        },
        shootWorkspaces: {
          include: {
            tasks: {
              include: { subtasks: true, extraContent: true },
            },
          },
        },
        whatsappMessages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { createdAt: true }
        }
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.project.count({ where }),
  ]);

  return {
    data: projects.map(formatProject),
    pagination: {
      total,
      page:       Number(page),
      limit:      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

exports.getAssignedProjects = async (user, query = {}) => {
  const userRoles = (user.roles?.length ? user.roles : [user.role])
    .filter(Boolean)
    .map((role) => String(role).toUpperCase());
  if (!userRoles.includes("MANAGER")) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const { page = 1, limit = 15, search = "", status = "", isRunning } = query;
  const take = Math.min(Number(limit), 100);
  const skip = (Math.max(Number(page), 1) - 1) * take;

  const where = {
    assignments: { some: { managerId: user.id } },
    ...(search ? {
      OR: [
        { projectName: { contains: search, mode: "insensitive" } },
        { clientName:  { contains: search, mode: "insensitive" } },
      ],
    } : {}),
    ...(status ? { status } : {}),
    ...(isRunning !== undefined ? { isRunning: isRunning === "true" || isRunning === true } : {}),
  };

  const [projects, total] = await Promise.all([
    prisma.project.findMany({
      where,
      skip,
      take,
      include: {
        department: true,
        createdBy: true,
        assignments: {
          include: { manager: true },
        },
        shootWorkspaces: {
          include: {
            tasks: {
              include: { subtasks: true, extraContent: true },
            },
          },
        },
        whatsappMessages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { createdAt: true }
        }
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.project.count({ where }),
  ]);

  return {
    data: projects.map(formatProject),
    pagination: {
      total,
      page:       Number(page),
      limit:      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

exports.getProjectById = async (user, projectId) => {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      department: true,
      createdBy: true,
      assignments: {
        include: {
          manager: true,
        },
      },
      shootWorkspaces: {
        include: {
          tasks: {
            include: { subtasks: true, extraContent: true },
          },
        },
      },
      whatsappMessages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true }
      }
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  const userRoles = (user.roles?.length ? user.roles : [user.role])
    .filter(Boolean)
    .map((role) => String(role).toUpperCase());
  const canViewAllProjects = userRoles.some((role) =>
    ["ADMIN", "HR", "EA", "COORDINATOR", "EMPLOYEE", "QA"].includes(role),
  );
  const isManager = userRoles.includes("MANAGER");

  if (!canViewAllProjects && !isManager) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  if (isManager && !canViewAllProjects) {
    const assigned = project.assignments.some(
      (assignment) => assignment.managerId === user.id
    );

    if (!assigned) {
      throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
    }
  }

  return formatProject(project);
};

const assertPendingItemProjectAccess = async (user, projectId) => {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      assignments: { select: { managerId: true } },
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  const userRoles = (user.roles?.length ? user.roles : [user.role])
    .filter(Boolean)
    .map((role) => String(role).toUpperCase());
  const isManager = userRoles.includes("MANAGER");
  const isAdmin = userRoles.includes("ADMIN");
  const canViewProject = userRoles.some((role) =>
    ["ADMIN", "HR", "EA", "COORDINATOR", "EMPLOYEE", "QA"].includes(role)
  );

  if (!isManager && !canViewProject) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  if (!isAdmin && isManager && !project.assignments.some((item) => item.managerId === user.id)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  return project;
};

exports.getPendingItems = async (user, projectId) => {
  await assertPendingItemProjectAccess(user, projectId);

  return prisma.projectPendingItem.findMany({
    where: { projectId },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    include: {
      createdBy: {
        select: { id: true, name: true, employeeId: true },
      },
      followUps: {
        orderBy: { createdAt: "desc" },
        include: {
          submittedBy: { select: { id: true, name: true, employeeId: true } },
        },
      },
    },
  });
};

exports.getAssignedClientPendingOverview = async (user, department) => {
  const userRoles = (user.roles?.length ? user.roles : [user.role])
    .filter(Boolean)
    .map((role) => String(role).toUpperCase());
  const canViewAllProjects = userRoles.some((role) => ["ADMIN", "HR", "EA", "COORDINATOR"].includes(role));
  if (!canViewAllProjects && !userRoles.includes("MANAGER")) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const departmentFilters = {
    seo: ["seo"],
    marketing: ["marketing", "meta"],
    social: ["social media", "social"],
  };
  const filters = departmentFilters[department];
  if (!filters) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "department must be seo, marketing, or social.",
    });
  }

  return prisma.project.findMany({
    where: {
      ...(!canViewAllProjects ? { assignments: { some: { managerId: user.id } } } : {}),
      OR: filters.map((name) => ({
        department: { name: { contains: name, mode: "insensitive" } },
      })),
    },
    select: {
      id: true,
      projectName: true,
      clientName: true,
      department: { select: { name: true } },
      pendingItems: {
        orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
        include: {
          createdBy: {
            select: { id: true, name: true, employeeId: true },
          },
          followUps: {
            orderBy: { createdAt: "desc" },
            include: {
              submittedBy: { select: { id: true, name: true, employeeId: true } },
            },
          },
        },
      },
    },
    orderBy: { projectName: "asc" },
  });
};

exports.getClientConversation = async (user, projectId) => {
  const userRoles = user.roles?.length ? user.roles : [user.role];
  if (!userRoles.includes("ADMIN")) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      department: { select: { id: true, name: true } },
      pendingItems: {
        orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
        include: {
          createdBy: { select: { id: true, name: true, employeeId: true } },
          followUps: {
            orderBy: { createdAt: "desc" },
            include: {
              submittedBy: { select: { id: true, name: true, employeeId: true } },
            },
          },
        },
      },
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  const departmentName = project.department.name.toLowerCase();
  const voiceDepartment = departmentName.includes("seo")
    ? "SEO"
    : departmentName.includes("social") || departmentName.includes("smm")
      ? "Social Media"
      : departmentName.includes("marketing") || departmentName.includes("meta") || departmentName.includes("ads")
        ? "Marketing"
        : null;
  const candidateReports = voiceDepartment
    ? await prisma.weeklyVoiceReport.findMany({
      where: {
        ...getDepartmentReportFilter(voiceDepartment),
      },
      include: {
        manager: { select: { id: true, name: true, email: true, employeeId: true } },
      },
      orderBy: [{ year: "desc" }, { weekNumber: "desc" }, { createdAt: "desc" }],
    })
    : [];

  const voiceReports = candidateReports.flatMap((report) => {
    const clients = Array.isArray(report.clients)
      ? report.clients
      : typeof report.clients === "string"
        ? JSON.parse(report.clients)
        : [];
    const client = clients.find((item) => String(item?.id) === String(projectId));
    if (!client) return [];
    return [{
      id: report.id,
      reportType: report.reportType,
      audioUrl: report.audioUrl,
      audioUrls: report.audioUrls,
      screenshots: report.screenshots,
      reason: client.reason || (
        report.reportType === "UNABLE_TO_SUBMIT" ? report.status : null
      ),
      weekNumber: report.weekNumber,
      year: report.year,
      reportDate: report.reportDate,
      submittedAt: report.updatedAt || report.createdAt,
      status: report.status,
      qaStatus: report.qaStatus,
      qaFeedback: report.qaFeedback,
      manager: report.manager,
    }];
  });

  return {
    project: {
      id: project.id,
      projectName: project.projectName,
      clientName: project.clientName,
      department: project.department,
    },
    voiceReports,
    pendingItems: project.pendingItems,
  };
};

exports.createPendingItem = async (user, projectId, body, files = {}) => {
  await assertPendingItemProjectAccess(user, projectId);

  const screenshotFiles = files.screenshots || [];
  if (screenshotFiles.some((file) => !file.mimetype.startsWith("image/"))) {
    throw new ApiError(400, "All uploaded screenshots must be image files.");
  }

  const uploadResults = await Promise.all(screenshotFiles.map((file) =>
    cloudinary.uploadBuffer(file.buffer, {
      folder: "project_pending_items/screenshots",
      resource_type: "image",
    }),
  ));
  const screenshots = uploadResults.map((result) => result.secure_url);

  return prisma.projectPendingItem.create({
    data: {
      projectId,
      createdById: user.id,
      dueDate: new Date(body.dueDate),
      note: body.note.trim(),
      screenshots: screenshots.length ? screenshots : undefined,
    },
    include: {
      createdBy: {
        select: { id: true, name: true, employeeId: true },
      },
    },
  });
};

exports.createPendingItemFollowUp = async (user, projectId, pendingItemId, body, files = {}) => {
  await assertPendingItemProjectAccess(user, projectId);

  const pendingItem = await prisma.projectPendingItem.findFirst({
    where: { id: pendingItemId, projectId },
    select: { id: true },
  });
  if (!pendingItem) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Pending item not found for this project.",
    });
  }

  const audioFile = files.audio?.[0];
  const screenshotFiles = files.screenshots || [];
  let audioUrl = null;
  let screenshotUrls = [];

  if (body.mediaType === "VOICE") {
    if (!audioFile || !audioFile.mimetype.startsWith("audio/")) {
      throw new ApiError(400, "Please upload a valid audio recording.");
    }
    if (screenshotFiles.length > 0) {
      throw new ApiError(400, "Upload either an audio recording or screenshots, not both.");
    }
    const uploadResult = await cloudinary.uploadBuffer(audioFile.buffer, {
      folder: "project_pending_items/follow_ups/audio",
      resource_type: "video",
    });
    audioUrl = uploadResult.secure_url;
  } else if (body.mediaType === "SCREENSHOTS") {
    if (audioFile || screenshotFiles.length === 0) {
      throw new ApiError(400, "Please upload at least one conversation screenshot.");
    }
    if (screenshotFiles.some((file) => !file.mimetype.startsWith("image/"))) {
      throw new ApiError(400, "All uploaded screenshots must be image files.");
    }
    const uploadResults = await Promise.all(screenshotFiles.map((file) =>
      cloudinary.uploadBuffer(file.buffer, {
        folder: "project_pending_items/follow_ups/screenshots",
        resource_type: "image",
      }),
    ));
    screenshotUrls = uploadResults.map((result) => result.secure_url);
  } else {
    throw new ApiError(400, "Choose voice recording or screenshots as the evidence type.");
  }

  return prisma.projectPendingItemFollowUp.create({
    data: {
      pendingItemId,
      submittedById: user.id,
      status: body.status,
      mediaType: body.mediaType,
      audioUrl,
      screenshots: screenshotUrls.length ? screenshotUrls : undefined,
    },
    include: {
      submittedBy: { select: { id: true, name: true, employeeId: true } },
    },
  });
};

exports.updateProject = async (user, projectId, body) => {
  if (!["ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      department: true,
      assignments: true,
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  if (user.role === "MANAGER") {
    const assigned = project.assignments.some(
      (assignment) => assignment.managerId === user.id
    );

    if (!assigned) {
      throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
    }

    const allowedManagerFields = new Set([
      "clientName",
      "monthlyBudget",
      "objective",
      "area",
      "fundsAddedBy",
      "isRunning",
      "location",
      "phone",
      "fbEmail",
      "fbPassword",
      "instaEmail",
      "instaPassword",
      "reference",
      "taste",
      "instaUsername",
      "facebookUsername",
      "linkedinEmail",
      "linkedinPassword",
      "youtubeEmail",
      "youtubePassword",
      "twitterEmail",
      "twitterPassword",
      "logo",
      "reasons",
      "projectStartDate",
      // Web Development Department specific fields
      "domainName",
      "domainPassword",
      "clientEmail",
      "clientEmailPassword",
      "requirements",
      // SEO Department specific fields
      "seoEmail",
      "seoPassword",
      "seoName",
      "seoContact",
      "status",
    ]);

    const invalidFields = Object.keys(body).filter(
      (field) => !allowedManagerFields.has(field)
    );

    if (invalidFields.length > 0) {
      throw new ApiError(403, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message:
          "Managers can only update credential fields on assigned projects.",
      });
    }
  }

  let department = project.department;

  if (body.departmentId && body.departmentId !== project.departmentId) {
    department = await prisma.department.findUnique({
      where: { id: body.departmentId },
    });

    if (!department) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Department not found.",
      });
    }
  }

  const isFrequencyDepartment = isFrequencyDepartmentName(department.name);
  const isSocialMediaDepartment = [
    "Social Media",
    "Social Media Department",
  ].includes(department.name);
  const isMarketingDepartment = department.name
    ?.toLowerCase()
    .includes("marketing");
  const isWebDevDepartment = WEB_DEV_DEPARTMENTS.includes(department.name);
  const isSeoDepartment = department.name?.toLowerCase().includes("seo");
  const currentEndDate = body.endDate
    ? new Date(body.endDate)
    : project.endDate;
  const currentRenewalDate = body.renewalDate
    ? new Date(body.renewalDate)
    : project.renewalDate;

  if (isFrequencyDepartment) {
    if (currentRenewalDate && currentRenewalDate <= currentEndDate) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Renewal date must be after the end date.",
      });
    }

    if (
      body.departmentId &&
      !project.frequency &&
      !body.frequency &&
      !project.renewalDate &&
      !body.renewalDate
    ) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message:
          "Frequency and renewal date are required when moving a project into SEO or Social Media.",
      });
    }
  } else if (body.frequency || body.renewalDate) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message:
        "Frequency and renewal date are only allowed for SEO and Social Media departments.",
    });
  }

  const currentClientName =
    body.clientName !== undefined ? body.clientName : project.clientName;
  const currentLocation =
    body.location !== undefined ? body.location : project.location;
  const currentPhone =
    body.phone !== undefined ? body.phone : project.phone;
  const currentFbEmail =
    body.fbEmail !== undefined ? body.fbEmail : project.fbEmail;
  const currentFbPassword =
    body.fbPassword !== undefined ? body.fbPassword : project.fbPassword;
  const currentInstaEmail =
    body.instaEmail !== undefined ? body.instaEmail : project.instaEmail;
  const currentInstaPassword =
    body.instaPassword !== undefined
      ? body.instaPassword
      : project.instaPassword;
  const currentProjectStartDate =
    body.projectStartDate !== undefined
      ? body.projectStartDate
        ? new Date(body.projectStartDate)
        : null
      : project.projectStartDate;
  const currentReference =
    body.reference !== undefined ? body.reference : project.reference;
  const currentTaste =
    body.taste !== undefined ? body.taste : project.taste;
  const currentInstaUsername =
    body.instaUsername !== undefined ? body.instaUsername : project.instaUsername;
  const currentFacebookUsername =
    body.facebookUsername !== undefined ? body.facebookUsername : project.facebookUsername;
  const currentLinkedinEmail =
    body.linkedinEmail !== undefined ? body.linkedinEmail : project.linkedinEmail;
  const currentLinkedinPassword =
    body.linkedinPassword !== undefined ? body.linkedinPassword : project.linkedinPassword;
  const currentYoutubeEmail =
    body.youtubeEmail !== undefined ? body.youtubeEmail : project.youtubeEmail;
  const currentYoutubePassword =
    body.youtubePassword !== undefined ? body.youtubePassword : project.youtubePassword;
  const currentTwitterEmail =
    body.twitterEmail !== undefined ? body.twitterEmail : project.twitterEmail;
  const currentTwitterPassword =
    body.twitterPassword !== undefined ? body.twitterPassword : project.twitterPassword;
  const currentLogo = body.logo !== undefined ? body.logo : project.logo;

  if (isSocialMediaDepartment) {
    // 🔥 Only require fields if project is NEWLY moving to Social Media department
    const isMovingToSocialMedia = body.departmentId && !isFrequencyDepartmentName(project.department.name);
    
    if (isMovingToSocialMedia) {
      // When moving TO Social Media, require all credential fields
      if (
        !currentClientName ||
        !currentLocation ||
        !currentPhone ||
        !currentFbEmail ||
        !currentFbPassword ||
        !currentInstaEmail ||
        !currentInstaPassword ||
        !currentProjectStartDate
      ) {
        throw new ApiError(400, {
          code: ERRORS.VALIDATION.INVALID_INPUT.code,
          message:
            "Social Media credential fields are required when moving a project to Social Media department.",
        });
      }
    }
    // 🔥 If already in Social Media, allow partial updates without requiring all fields
  } else if (
    (!isWebDevDepartment &&
      !isMarketingDepartment &&
      !isSeoDepartment &&
      (body.clientName || body.phone)) ||
    body.location ||
    body.fbEmail ||
    body.fbPassword ||
    body.instaEmail ||
    body.instaPassword ||
    body.projectStartDate ||
    body.instaUsername ||
    body.facebookUsername
  ) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message:
        "Social Media credential fields are only allowed for Social Media projects.",
    });
  }

  const data = {};

  if (body.projectName !== undefined) data.projectName = body.projectName;
  if (body.description !== undefined)
    data.description = body.description || null;
  if (body.clientPriority !== undefined)
    data.clientPriority = body.clientPriority || null;
  if (body.departmentId !== undefined) data.departmentId = body.departmentId;
  if (body.startDate !== undefined) data.startDate = new Date(body.startDate);
  if (body.endDate !== undefined) data.endDate = new Date(body.endDate);
  if (body.renewalDate !== undefined)
    data.renewalDate = body.renewalDate ? new Date(body.renewalDate) : null;
  if (body.frequency !== undefined) data.frequency = body.frequency || null;
  if (body.clientName !== undefined) data.clientName = body.clientName || null;
  if (body.monthlyBudget !== undefined)
    data.monthlyBudget = body.monthlyBudget == null || body.monthlyBudget === ""
      ? null
      : Number(body.monthlyBudget);
  if (body.objective !== undefined) data.objective = body.objective || null;
  if (body.area !== undefined) data.area = body.area || null;
  if (body.fundsAddedBy !== undefined) data.fundsAddedBy = body.fundsAddedBy || null;
  if (body.isRunning !== undefined) data.isRunning = body.isRunning;
  if (body.location !== undefined) data.location = body.location || null;
  if (body.phone !== undefined) data.phone = body.phone || null;
  if (body.fbEmail !== undefined) data.fbEmail = body.fbEmail || null;
  if (body.fbPassword !== undefined) data.fbPassword = body.fbPassword || null;
  if (body.instaEmail !== undefined) data.instaEmail = body.instaEmail || null;
  if (body.instaPassword !== undefined) data.instaPassword = body.instaPassword || null;
  if (body.reference !== undefined)
    data.reference = body.reference || [];
  if (body.taste !== undefined)
    data.taste = body.taste || [];
  if (body.instaUsername !== undefined)
    data.instaUsername = body.instaUsername || null;
  if (body.facebookUsername !== undefined)
    data.facebookUsername = body.facebookUsername || null;
  if (body.linkedinEmail !== undefined)
    data.linkedinEmail = body.linkedinEmail || null;
  if (body.linkedinPassword !== undefined)
    data.linkedinPassword = body.linkedinPassword || null;
  if (body.youtubeEmail !== undefined)
    data.youtubeEmail = body.youtubeEmail || null;
  if (body.youtubePassword !== undefined)
    data.youtubePassword = body.youtubePassword || null;
  if (body.twitterEmail !== undefined)
    data.twitterEmail = body.twitterEmail || null;
  if (body.twitterPassword !== undefined)
    data.twitterPassword = body.twitterPassword || null;
  if (body.logo !== undefined) data.logo = body.logo || null;
  if (body.reasons !== undefined) data.reasons = body.reasons || [];
  if (body.projectStartDate !== undefined)
    data.projectStartDate = body.projectStartDate
      ? new Date(body.projectStartDate)
      : null;
  // Web Development Department specific fields
  if (body.domainName !== undefined) data.domainName = body.domainName || null;
  if (body.domainPassword !== undefined) data.domainPassword = body.domainPassword || null;
  if (body.clientEmail !== undefined) data.clientEmail = body.clientEmail || null;
  if (body.clientEmailPassword !== undefined) data.clientEmailPassword = body.clientEmailPassword || null;
  if (body.requirements !== undefined) data.requirements = body.requirements || null;
  // SEO Department specific fields
  if (body.seoEmail !== undefined) data.seoEmail = body.seoEmail || null;
  if (body.seoPassword !== undefined) data.seoPassword = body.seoPassword || null;
  if (body.seoName !== undefined) data.seoName = body.seoName || null;
  if (body.seoContact !== undefined) data.seoContact = body.seoContact || null;
  if (body.status !== undefined) data.status = body.status;

  if (!isFrequencyDepartment) {
    data.frequency = null;
    data.renewalDate = null;
  }

  if (!isSocialMediaDepartment && !isMarketingDepartment) {
    if (!isWebDevDepartment && !isSeoDepartment) {
      data.clientName = null;
      data.phone = null;
    }
    data.location = null;
    data.fbEmail = null;
    data.fbPassword = null;
    data.instaEmail = null;
    data.instaPassword = null;
    data.reference = [];
    data.taste = [];
    data.instaUsername = null;
    data.facebookUsername = null;
    data.linkedinEmail = null;
    data.linkedinPassword = null;
    data.youtubeEmail = null;
    data.youtubePassword = null;
    data.twitterEmail = null;
    data.twitterPassword = null;
    data.logo = null;
    data.reasons = [];
    data.projectStartDate = null;
  }

  if (!isWebDevDepartment) {
    data.domainName = null;
    data.domainPassword = null;
    data.clientEmail = null;
    data.clientEmailPassword = null;
    data.requirements = null;
  }

  // Clear SEO fields if not an SEO department
  if (!isSeoDepartment) {
    data.seoEmail = null;
    data.seoPassword = null;
    data.seoName = null;
    data.seoContact = null;
  }

  if (body.assignTo) {
    const uniqueAssignments = new Set(body.assignTo);

    if (uniqueAssignments.size !== body.assignTo.length) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Duplicate manager IDs are not allowed in assignTo.",
      });
    }

    const managers = await prisma.user.findMany({
      where: {
        employeeId: {
          in: body.assignTo,
        },
      },
    });

    if (managers.length !== body.assignTo.length) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "One or more assigned managers were not found.",
      });
    }

    const invalidAssigned = managers.find(
      (manager) => manager.role !== "MANAGER"
    );

    if (invalidAssigned) {
      throw new ApiError(400, {
        code: ERRORS.VALIDATION.INVALID_INPUT.code,
        message: "Assigned users must be managers.",
      });
    }

    data.assignments = {
      deleteMany: {},
      create: managers.map((manager) => ({
        managerId: manager.id,
      })),
    };
  }

  const updatedProject = await prisma.project.update({
    where: { id: projectId },
    data,
    include: {
      department: true,
      createdBy: true,
      assignments: {
        include: {
          manager: true,
        },
      },
    },
  });

  const formatted = formatProject(updatedProject);

  // 🔥 Send email notifications when managers are reassigned (fire-and-forget)
  if (body.assignTo) {
    const startDateStr = updatedProject.startDate
      ? new Date(updatedProject.startDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
      : null;
    const endDateStr = updatedProject.endDate
      ? new Date(updatedProject.endDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
      : null;

    for (const assignment of updatedProject.assignments) {
      if (assignment.manager && assignment.manager.email) {
        sendProjectAssignedToManagerMail({
          email: assignment.manager.email,
          managerName: assignment.manager.name,
          projectName: updatedProject.projectName,
          departmentName: updatedProject.department?.name || null,
          startDate: startDateStr,
          endDate: endDateStr,
          hrName: user.name || null,
          description: updatedProject.description || null,
        }).catch((err) =>
          console.error(`[Mail] Failed to send project assignment email to ${assignment.manager.email}:`, err.message)
        );

        // 🔔 Increment sidebar unread badge for reassigned manager
        incrementUnread(assignment.manager.id, "projects").catch(() => {});
      }
    }
  }

  return formatted;
};

exports.updateMonthlyBudget = async (user, projectId, { month, year, amount }) => {
  if (user.role !== "MANAGER") {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      department: { select: { name: true } },
      assignments: {
        where: { managerId: user.id },
        select: { managerId: true },
      },
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  if (!project.assignments.length) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  if (!/marketing|meta|ads/i.test(project.department.name)) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Monthly budgets can only be updated for Marketing projects.",
    });
  }

  return prisma.projectMonthlyBudget.upsert({
    where: {
      projectId_year_month: { projectId, year, month },
    },
    create: { projectId, year, month, amount },
    update: { amount },
  });
};

const assertCanUpdateProjectEndScreen = async (user, projectId) => {
  if (user.role !== "MANAGER") {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      department: { select: { name: true } },
      assignments: {
        where: { managerId: user.id },
        select: { managerId: true },
      },
    },
  });
  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }
  if (!project.assignments.length) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }
  if (!project.department.name.toLowerCase().includes("social media")) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "End-screen videos can only be uploaded to Social Media projects.",
    });
  }

  return project;
};

exports.assertCanUpdateProjectEndScreen = assertCanUpdateProjectEndScreen;

exports.updateProjectEndScreen = async (user, projectId, endScreenVideoUrl) => {
  await assertCanUpdateProjectEndScreen(user, projectId);

  const updatedProject = await prisma.project.update({
    where: { id: projectId },
    data: { endScreenVideoUrl },
    select: { id: true, endScreenVideoUrl: true },
  });
  return updatedProject;
};

exports.deleteProject = async (user, projectId) => {
  if (!["ADMIN", "HR", "EA", "COORDINATOR"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      assignments: true,
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  if (user.role === "MANAGER") {
    const assigned = project.assignments.some(
      (assignment) => assignment.managerId === user.id
    );

    if (!assigned) {
      throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
    }
  }

  await prisma.project.delete({
    where: { id: projectId },
  });

  return {
    id: projectId,
    deleted: true,
  };
};

exports.renewProject = async (user, projectId, body) => {
  if (!["ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      department: true,
      assignments: true,
    },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  if (user.role === "MANAGER") {
    const assigned = project.assignments.some(
      (assignment) => assignment.managerId === user.id
    );

    if (!assigned) {
      throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
    }
  }

  if (!isFrequencyDepartmentName(project.department.name)) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Only SEO and Social Media projects can be renewed.",
    });
  }

  const renewalDate = new Date(body.renewalDate);

  if (renewalDate <= project.endDate) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Renewal date must be after the current end date.",
    });
  }

  const updatedProject = await prisma.project.update({
    where: { id: projectId },
    data: {
      endDate: renewalDate,
      renewalDate: renewalDate,
    },
    include: {
      department: true,
      createdBy: true,
      assignments: {
        include: {
          manager: true,
        },
      },
    },
  });

  return formatProject(updatedProject);
};

// ── Allowed enum values ──────────────────────────────────────────────────────
exports.updateClientPriority = async (user, projectId, body) => {
  if (!["ADMIN", "HR", "EA"].includes(user.role)) {
    throw new ApiError(403, ERRORS.AUTH.ACCESS_DENIED);
  }

  const { clientPriority } = body;

  if (clientPriority && !VALID_PRIORITIES.includes(clientPriority)) {
    throw new ApiError(400, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: `Invalid clientPriority. Must be one of: ${VALID_PRIORITIES.join(", ")}.`,
    });
  }

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Project not found.",
    });
  }

  const data = {};
  if (clientPriority !== undefined) data.clientPriority = clientPriority || null;

  const updated = await prisma.project.update({
    where: { id: projectId },
    data,
    include: {
      department: true,
      createdBy: true,
      assignments: { include: { manager: true } },
    },
  });

  return formatProject(updated);
};
