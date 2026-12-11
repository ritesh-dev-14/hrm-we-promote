const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const managerService = require("../src/modules/manager/manager.service");

test("manager pending status loads obligations for the requested date", async () => {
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

    const weeklyReportQuery = queries.find((entry) => entry.where?.scheduledDate);
    assert.equal(weeklyReportQuery.where.scheduledDate.toISOString(), "2026-06-17T00:00:00.000Z");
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
