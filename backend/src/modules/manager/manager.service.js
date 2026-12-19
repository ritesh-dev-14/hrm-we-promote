const prisma = require("../../config/prisma");
const bcrypt = require("bcrypt");
const ApiError = require("../../utils/ApiError");
const ERRORS = require("../../utils/errors");
const {
  getWeeklyPeriod,
  getWeeklyPeriodBounds,
} = require("../weekly-voice-report/weekly-voice-report.utils");

exports.createEmployee = async (user, body) => {
  // Check if email already exists
  const existingUser = await prisma.user.findUnique({
    where: { email: body.email },
  });

  if (existingUser) {
    throw new ApiError(400, ERRORS.USER.DUPLICATE_EMAIL);
  }

  const hashed = await bcrypt.hash(body.password, 10);

  return prisma.user.create({
    data: {
      employeeId: body.employeeId || "EMP-" + Date.now(),
      name: body.name,
      email: body.email,
      password: hashed,
      role: "EMPLOYEE",
      ...(body.department && {
        department: {
          connectOrCreate: {
            where: { name: body.department },
            create: { name: body.department },
          },
        },
      }),
      position: body.position,
      managerId: user.id,
      createdById: user.id,
    },
  });
};

exports.getEmployees = async (user) => {
  return prisma.user.findMany({
    where: {
      role: "EMPLOYEE",
      OR: [
        { managerId: user.id },
        {
          employeeManagers: {
            some: { managerId: user.id },
          },
        },
      ],
    },
  });
};

exports.updateEmployee = async (id, body) => {
  const employee = await prisma.user.findUnique({ where: { id } });
  if (!employee) {
    throw new ApiError(404, ERRORS.USER.NOT_FOUND);
  }

  return prisma.user.update({
    where: { id },
    data: {
      ...body,
      ...(body.department && {
        department: {
          connectOrCreate: {
            where: { name: body.department },
            create: { name: body.department },
          },
        },
      }),
    },
  });
};

exports.deleteEmployee = async (id) => {
  const employee = await prisma.user.findUnique({ where: { id } });
  if (!employee) {
    throw new ApiError(404, ERRORS.USER.NOT_FOUND);
  }

  return prisma.user.delete({
    where: { id },
  });
};

exports.getMyEmployees =
  async (user) => {
    const employees =
      await prisma.user.findMany({
        where: {
          role: "EMPLOYEE",
          OR: [
            { managerId: user.id },
            {
              employeeManagers: {
                some: { managerId: user.id },
              },
            },
          ],
        },

        select: {
          id: true,
          employeeId: true,
          name: true,
          email: true,
          department: true,
          position: true,
        },

        orderBy: {
          name: "asc",
        },
      });

    return employees;
  };

exports.getShootAssignees = async () => {
  return prisma.user.findMany({
    where: { role: { in: ["EMPLOYEE", "MANAGER"] } },
    select: {
      id: true,
      employeeId: true,
      name: true,
      email: true,
      position: true,
      role: true,
    },
    orderBy: { name: "asc" },
  });
};

//
// 🔒 MANAGER LOGOUT STATUS
// Checks if the manager can log out:
//   1. No pending EA-assigned tasks for today
//
const getDayBounds = (date = new Date()) => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
};

const parseDateFilter = (dateKey) => {
  if (dateKey === undefined) return new Date();
  if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new ApiError(400, "A valid date in YYYY-MM-DD format is required.");
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new ApiError(400, "A valid date in YYYY-MM-DD format is required.");
  }
  return date;
};

exports.getManagerLogoutStatus = async (user, dateKey) => {
  const requestedDate = parseDateFilter(dateKey);
  const { start, end } = getDayBounds(requestedDate);
  const DONE_STATUSES = ["VERIFIED", "COMPLETED"];
  const reportDate = new Date(Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()));
  const { weekNumber, year } = getWeeklyPeriod(reportDate);
  const reportPeriodBounds = getWeeklyPeriodBounds(reportDate);

  const weeklyVoiceCalendarEntries = await prisma.weeklyVoiceCalendarEntry.findMany({
    where: {
      date: new Date(Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())),
      project: { assignments: { some: { managerId: user.id } } },
    },
    select: {
      id: true,
      projectId: true,
      date: true,
      project: {
        select: {
          projectName: true,
          clientName: true,
          department: { select: { name: true } },
          assignments: { select: { managerId: true } },
        },
      },
    },
  });

  // These checks do not depend on each other, so run their database reads together.
  const [
    eaAssignments,
    eaCoordinatorAssignments,
    submittedReports,
    uploadsSheets,
  ] = await Promise.all([
    prisma.taskAssignment.findMany({
      where: {
        userId: user.id,
        workDate: { gte: start, lt: end },
        status: { notIn: DONE_STATUSES },
        task: {
          createdBy: {
            role: { in: ["EA", "COORDINATOR"] },
          },
        },
      },
      select: {
        id: true,
        status: true,
        workDate: true,
        task: {
          select: {
            id: true,
            projectName: true,
            createdBy: {
              select: { id: true, name: true, role: true },
            },
          },
        },
      },
    }),
    prisma.coordinatorAssignment.findMany({
      where: {
        assignedToId: user.id,
        completionDate: { gte: start, lt: end },
        status: { notIn: DONE_STATUSES },
        createdBy: {
          role: { in: ["EA", "COORDINATOR"] },
        },
      },
      select: {
        id: true,
        status: true,
        completionDate: true,
        task: {
          select: { id: true, projectName: true },
        },
        createdBy: {
          select: { id: true, name: true, role: true },
        },
      },
    }),
    prisma.weeklyVoiceReport.findMany({
      where: {
        managerId: {
          in: [...new Set([
            user.id,
            ...weeklyVoiceCalendarEntries.flatMap((entry) =>
              (entry.project.assignments || []).map((assignment) => assignment.managerId),
            ),
          ])],
        },
        OR: [
          { weekNumber, year, scheduledDate: null },
          {
            scheduledDate: {
              gte: reportPeriodBounds.start,
              lt: reportPeriodBounds.end,
            },
          },
          {
            reportDate: {
              gte: reportPeriodBounds.start,
              lt: reportPeriodBounds.end,
            },
            scheduledDate: null,
          },
        ],
        qaStatus: { not: "REJECTED" },
      },
      select: {
        clients: true,
        scheduledDate: true,
        reportDate: true,
        weekNumber: true,
        year: true,
      },
    }),
    prisma.projectMonthlySheet.findMany({
      where: {
        project: {
          assignments: { some: { managerId: user.id } },
          department: {
            name: { in: ["SEO", "Social Media", "Social Media Department"] },
          },
        },
      },
      select: {
        id: true,
        projectId: true,
        days: {
          where: {
            date: { gte: start, lt: end },
            uploadStatus: "PENDING",
          },
          select: { id: true, title: true },
        },
        project: {
          select: { projectName: true, clientName: true },
        },
      },
    }),
  ]);

  const pendingEaTasks = [
    ...eaAssignments.map((assignment) => ({
      assignmentId: assignment.id,
      taskId: assignment.task.id,
      projectName: assignment.task.projectName,
      status: assignment.status,
      workDate: assignment.workDate,
      assignedBy: assignment.task.createdBy,
    })),
    ...eaCoordinatorAssignments.map((assignment) => ({
      assignmentId: assignment.id,
      taskId: assignment.task.id,
      projectName: assignment.task.projectName,
      status: assignment.status,
      workDate: assignment.completionDate,
      assignedBy: assignment.createdBy,
    })),
  ]
    .filter((a) => !DONE_STATUSES.includes(a.status))
    .sort((a, b) => new Date(a.workDate) - new Date(b.workDate));

  const submittedClientIds = new Set();
  submittedReports.forEach(r => {
    let reportPeriod = r.scheduledDate
      ? getWeeklyPeriod(r.scheduledDate)
      : { year: r.year, weekNumber: r.weekNumber };
    if (!r.scheduledDate && r.reportDate) {
      const reportDate = new Date(r.reportDate);
      const submittedPeriod = getWeeklyPeriod(reportDate);
      const reportDayOfYear = Math.floor(
        (Date.UTC(
          reportDate.getUTCFullYear(),
          reportDate.getUTCMonth(),
          reportDate.getUTCDate(),
        ) - Date.UTC(reportDate.getUTCFullYear(), 0, 1)) / (24 * 60 * 60 * 1000),
      ) + 1;
      const legacyDayOfYearWeek = Math.floor((reportDayOfYear - 1) / 7) + 1;
      if (
        r.year === submittedPeriod.year
        && r.weekNumber === legacyDayOfYearWeek
        && legacyDayOfYearWeek !== submittedPeriod.weekNumber
      ) {
        reportPeriod = submittedPeriod;
      }
    }
    if (reportPeriod.year !== year || reportPeriod.weekNumber !== weekNumber) return;
    // Depending on how JSON is returned by Prisma (string vs object)
    const clientsObj = typeof r.clients === 'string' ? JSON.parse(r.clients) : r.clients;
    if (Array.isArray(clientsObj)) {
      clientsObj.forEach(c => {
        if (c?.id) submittedClientIds.add(String(c.id));
      });
    } else if (clientsObj && clientsObj.id) {
      submittedClientIds.add(String(clientsObj.id));
    }
  });

  const normalizeDept = (deptName) => {
    const lower = String(deptName || "").toLowerCase().trim();
    if (lower.includes("seo")) return "SEO";
    if (lower.includes("social") || lower.includes("smm")) return "Social Media";
    return "Marketing";
  };

  const pendingWeeklyVoiceReports = weeklyVoiceCalendarEntries
    .filter((entry) => !submittedClientIds.has(String(entry.projectId)))
    .map((entry) => ({
      id: entry.id,
      calendarEntryId: entry.id,
      projectId: entry.projectId,
      projectName: entry.project.projectName || entry.project.clientName,
      clientName: entry.project.clientName,
      department: normalizeDept(entry.project.department?.name),
      departmentName: entry.project.department?.name || "Marketing",
      weekNumber,
      year,
      status: "PENDING",
      workDate: entry.date,
      date: entry.date.toISOString().slice(0, 10),
    }));

  // ─── 4. Content Calendar Uploads (Pending Uploads for Today) ─────────────
  const pendingUploads = [];
  for (const sheet of uploadsSheets) {
    if (sheet.days && sheet.days.length > 0) {
      for (const day of sheet.days) {
        pendingUploads.push({
          id: `${sheet.id}-${day.id}`,
          projectId: sheet.projectId,
          projectName: sheet.project?.projectName,
          clientName: sheet.project?.clientName,
          title: day.title,
        });
      }
    }
  }

  const canLogout =
    pendingEaTasks.length === 0 && 
    pendingWeeklyVoiceReports.length === 0 &&
    pendingUploads.length === 0;

  return {
    canLogout,
    date: dateKey || start.toISOString().slice(0, 10),
    pendingEaTasks,
    pendingMarketingReports: [],
    pendingWeeklyVoiceReports,
    pendingUploads,
  };
};

//
// 🔥 GET MANAGER DASHBOARD STATS
//
exports.getDashboardStats = async (user) => {
  const [tasks, employees] = await Promise.all([
    prisma.task.findMany({
      where: {
        OR: [
          { createdById: user.id },
          {
            assignments: {
              some: { userId: user.id },
            },
          },
        ],
      },
      select: {
        status: true,
      },
    }),
    prisma.user.findMany({
      where: {
        role: "EMPLOYEE",
        OR: [
          { managerId: user.id },
          {
            employeeManagers: {
              some: { managerId: user.id },
            },
          },
        ],
      },
      select: {
        id: true,
        employeeId: true,
        name: true,
        email: true,
      },
    }),
  ]);

  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((task) => task.status === "COMPLETED").length;
  const inProgressTasks = tasks.filter((task) => task.status === "IN_PROGRESS").length;
  const draftTasks = tasks.filter((task) => task.status === "DRAFT").length;

  const assignments = employees.length
    ? await prisma.taskItemAssignment.findMany({
        where: { userId: { in: employees.map((employee) => employee.id) } },
        include: {
          taskItem: {
            select: {
              title: true,
              dueDate: true,
              status: true,
            },
          },
        },
      })
    : [];

  const assignmentsByEmployee = new Map(employees.map((employee) => [employee.id, []]));
  assignments.forEach((assignment) => {
    assignmentsByEmployee.get(assignment.userId)?.push(assignment);
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const employeeStats = employees.map((employee) => {
    const employeeAssignments = assignmentsByEmployee.get(employee.id) || [];
    let overdueTasksCount = 0;
    let dueTodayTasksCount = 0;

    employeeAssignments.forEach((assignment) => {
      const isCompleted = ["COMPLETED", "VERIFIED"].includes(assignment.status)
        || ["COMPLETED", "VERIFIED"].includes(assignment.taskItem?.status);
      if (isCompleted || !assignment.taskItem?.dueDate) {
        return;
      }

      const dueDate = new Date(assignment.taskItem.dueDate);
      dueDate.setHours(0, 0, 0, 0);
      const diffDays = Math.round((dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

      if (diffDays < 0) overdueTasksCount += 1;
      if (diffDays === 0) dueTodayTasksCount += 1;
    });

    return {
      ...employee,
      totalTasksAssigned: employeeAssignments.length,
      completedTasksCount: employeeAssignments.filter(
        (assignment) => ["COMPLETED", "VERIFIED"].includes(assignment.status)
          || ["COMPLETED", "VERIFIED"].includes(assignment.taskItem?.status)
      ).length,
      inProgressTasksCount: employeeAssignments.filter(
        (assignment) => assignment.status === "IN_PROGRESS" || assignment.status === "SUBMITTED"
      ).length,
      draftTasksCount: employeeAssignments.filter(
        (assignment) => ["ASSIGNED", "PENDING", "REJECTED", "UNABLE_TO_SUBMIT"].includes(assignment.status)
      ).length,
      overdueTasksCount,
      dueTodayTasksCount,
      assignments: employeeAssignments.map((assignment) => ({
        ...assignment,
        employee: { id: employee.id, name: employee.name },
      })),
    };
  });

  return {
    totalTasks,
    completedTasks,
    inProgressTasks,
    draftTasks,
    totalEmployees: employees.length,
    employees: employeeStats,
  };
};