const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const managerService = require("../src/modules/manager/manager.service");

test("manager pending status loads date obligations and weekly report submissions", async () => {
  const methods = [
    [prisma.taskAssignment, "findMany"],
    [prisma.coordinatorAssignment, "findMany"],
    [prisma.weeklyVoiceCalendarEntry, "findMany"],
    [prisma.weeklyVoiceReport, "findMany"],
    [prisma.projectMonthlySheet, "findMany"],
  ];
  const originals = methods.map(([model, method]) => model[method]);
  const queries = [];

  methods.forEach(([model, method]) => {
    model[method] = async (query) => {
      queries.push(query);
      return [];
    };
  });

  try {
    const result = await managerService.getManagerLogoutStatus(
      { id: "manager-1" },
      "2026-06-17",
    );

    assert.equal(result.date, "2026-06-17");
    assert.equal(queries.length, 5);
    for (const query of queries.filter((entry) => entry.where?.workDate || entry.where?.completionDate)) {
      const bounds = query.where.workDate || query.where.completionDate;
      assert.equal(bounds.gte.getFullYear(), 2026);
      assert.equal(bounds.gte.getMonth(), 5);
      assert.equal(bounds.gte.getDate(), 17);
      assert.equal(bounds.lt.getDate(), 18);
    }

    const weeklyReportQuery = queries.find((entry) => entry.where?.OR?.some((filter) => filter.weekNumber));
    assert.deepEqual(weeklyReportQuery.where.OR[0], {
      weekNumber: 24,
      year: 2026,
      scheduledDate: null,
    });
    assert.equal(weeklyReportQuery.where.OR[1].scheduledDate.gte.toISOString(), "2026-06-15T00:00:00.000Z");
    assert.equal(weeklyReportQuery.where.OR[1].scheduledDate.lt.toISOString(), "2026-06-22T00:00:00.000Z");
  } finally {
    methods.forEach(([model, method], index) => {
      model[method] = originals[index];
    });
  }
});

test("manager pending status rejects malformed date filters", async () => {
  await assert.rejects(
    managerService.getManagerLogoutStatus({ id: "manager-1" }, "2026-02-30"),
    (error) => error.statusCode === 400,
  );
  await assert.rejects(
    managerService.getManagerLogoutStatus({ id: "manager-1" }, ["2026-06-17"]),
    (error) => error.statusCode === 400,
  );
});

test("manager pending status counts a legacy report in its scheduled week only", async () => {
  const methods = [
    [prisma.taskAssignment, "findMany"],
    [prisma.coordinatorAssignment, "findMany"],
    [prisma.weeklyVoiceCalendarEntry, "findMany"],
    [prisma.weeklyVoiceReport, "findMany"],
    [prisma.projectMonthlySheet, "findMany"],
  ];
  const originals = methods.map(([model, method]) => model[method]);
  const report = {
    year: 2026,
    weekNumber: 50,
    scheduledDate: new Date("2026-12-10T00:00:00.000Z"),
    clients: [{ id: "project-1", reason: "Client unavailable" }],
  };
  const projectEntry = {
    id: "entry-1",
    projectId: "project-1",
    date: new Date("2026-12-10T00:00:00.000Z"),
    project: {
      projectName: "Project One",
      clientName: "Client One",
      department: { name: "Marketing" },
    },
  };

  prisma.taskAssignment.findMany = async () => [];
  prisma.coordinatorAssignment.findMany = async () => [];
  prisma.weeklyVoiceCalendarEntry.findMany = async () => [projectEntry];
  prisma.weeklyVoiceReport.findMany = async ({ where }) => {
    const [periodFilter, scheduledFilter] = where.OR;
    const matchesStoredWeek = !report.scheduledDate
      && report.year === periodFilter.year
      && report.weekNumber === periodFilter.weekNumber;
    const matchesScheduledDate = report.scheduledDate >= scheduledFilter.scheduledDate.gte
      && report.scheduledDate < scheduledFilter.scheduledDate.lt;
    return matchesStoredWeek || matchesScheduledDate ? [report] : [];
  };
  prisma.projectMonthlySheet.findMany = async () => [];

  try {
    const sameWeek = await managerService.getManagerLogoutStatus(
      { id: "manager-1" },
      "2026-12-10",
    );
    const nextWeek = await managerService.getManagerLogoutStatus(
      { id: "manager-1" },
      "2026-12-15",
    );

    assert.equal(sameWeek.pendingWeeklyVoiceReports.length, 0);
    assert.equal(nextWeek.pendingWeeklyVoiceReports.length, 1);
    assert.equal(nextWeek.pendingWeeklyVoiceReports[0].weekNumber, 50);
  } finally {
    methods.forEach(([model, method], index) => {
      model[method] = originals[index];
    });
  }
});
