const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const attendanceService = require("../src/modules/attendance/attendance.service");
const employeeLogoutStatusService = require("../src/modules/employee/logout-status.service");
const managerService = require("../src/modules/manager/manager.service");

test("end work remains blocked for every role with pending work until appeal approval", async () => {
  const originalFindUnique = prisma.attendance.findUnique;
  const originalEmployeeStatus = employeeLogoutStatusService.getLogoutStatus;
  const originalManagerStatus = managerService.getManagerLogoutStatus;
  const originalAttendanceUpdate = prisma.attendance.update;
  let updateCalled = false;

  prisma.attendance.findUnique = async () => ({
    id: "attendance-1",
    startTime: new Date(Date.now() - 60_000),
    endTime: null,
    breaks: [],
    endWorkAppeal: { status: "PENDING" },
  });
  employeeLogoutStatusService.getLogoutStatus = async () => ({
    canLogout: false,
    pendingTasks: [{ title: "Incomplete task" }],
  });
  managerService.getManagerLogoutStatus = async () => ({
    canLogout: false,
    pendingEaTasks: [{ projectName: "Incomplete manager task" }],
  });
  prisma.attendance.update = async () => {
    updateCalled = true;
  };

  try {
    for (const role of ["EMPLOYEE", "HR", "COORDINATOR", "MANAGER"]) {
      await assert.rejects(
        attendanceService.stopWork({ id: "user-1", role }),
        (error) => error.statusCode === 400 &&
          error.details.workdayAppealStatus === "PENDING",
      );
    }
    assert.equal(updateCalled, false);
  } finally {
    prisma.attendance.findUnique = originalFindUnique;
    employeeLogoutStatusService.getLogoutStatus = originalEmployeeStatus;
    managerService.getManagerLogoutStatus = originalManagerStatus;
    prisma.attendance.update = originalAttendanceUpdate;
  }
});

test("approved workday appeal allows clock out despite pending work", async () => {
  const originalFindUnique = prisma.attendance.findUnique;
  const originalEmployeeStatus = employeeLogoutStatusService.getLogoutStatus;
  const originalAttendanceUpdate = prisma.attendance.update;
  let updateArgs;

  prisma.attendance.findUnique = async () => ({
    id: "attendance-1",
    startTime: new Date(Date.now() - 60_000),
    endTime: null,
    breaks: [],
    endWorkAppeal: { status: "APPROVED" },
  });
  employeeLogoutStatusService.getLogoutStatus = async () => ({
    canLogout: false,
    pendingTasks: [{ title: "Incomplete task" }],
  });
  prisma.attendance.update = async (args) => {
    updateArgs = args;
    return { id: "attendance-1", ...args.data };
  };

  try {
    const result = await attendanceService.stopWork({ id: "user-1", role: "HR" });
    assert.equal(updateArgs.where.id, "attendance-1");
    assert.ok(updateArgs.data.endTime instanceof Date);
    assert.ok(result.endTime instanceof Date);
  } finally {
    prisma.attendance.findUnique = originalFindUnique;
    employeeLogoutStatusService.getLogoutStatus = originalEmployeeStatus;
    prisma.attendance.update = originalAttendanceUpdate;
  }
});

test("workday appeal submission records pending work and notifies HR and coordinators", async () => {
  const originalAttendanceFindUnique = prisma.attendance.findUnique;
  const originalEmployeeStatus = employeeLogoutStatusService.getLogoutStatus;
  const originalTransaction = prisma.$transaction;
  const originalAppealUpsert = prisma.attendanceWorkdayAppeal.upsert;
  const originalUserFindMany = prisma.user.findMany;
  const originalNotificationCreateMany = prisma.notification.createMany;
  let upsertArgs;
  let notificationArgs;

  prisma.attendance.findUnique = async () => ({
    id: "attendance-1",
    startTime: new Date(Date.now() - 60_000),
    endTime: null,
    breaks: [],
    endWorkAppeal: null,
  });
  employeeLogoutStatusService.getLogoutStatus = async () => ({
    canLogout: false,
    pendingTasks: [{ title: "Incomplete task", status: "ASSIGNED" }],
  });
  prisma.$transaction = async (callback) => callback(prisma);
  prisma.attendanceWorkdayAppeal.upsert = async (args) => {
    upsertArgs = args;
    return { id: "appeal-1", ...args.create };
  };
  prisma.user.findMany = async () => [{ id: "hr-1" }, { id: "coordinator-1" }];
  prisma.notification.createMany = async (args) => {
    notificationArgs = args;
    return { count: args.data.length };
  };

  try {
    const appeal = await attendanceService.submitEndWorkAppeal(
      { id: "user-1", name: "Test User", role: "EMPLOYEE" },
      "I need to leave for an urgent reason.",
    );

    assert.equal(appeal.id, "appeal-1");
    assert.equal(upsertArgs.create.reason, "I need to leave for an urgent reason.");
    assert.deepEqual(upsertArgs.create.pendingWork.pendingTasks, [
      { title: "Incomplete task", status: "ASSIGNED" },
    ]);
    assert.equal(notificationArgs.data.length, 2);
    assert.ok(notificationArgs.data.every((notification) => notification.entityId === "appeal-1"));
  } finally {
    prisma.attendance.findUnique = originalAttendanceFindUnique;
    employeeLogoutStatusService.getLogoutStatus = originalEmployeeStatus;
    prisma.$transaction = originalTransaction;
    prisma.attendanceWorkdayAppeal.upsert = originalAppealUpsert;
    prisma.user.findMany = originalUserFindMany;
    prisma.notification.createMany = originalNotificationCreateMany;
  }
});
