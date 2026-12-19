const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const service = require("../src/modules/weekly-voice-report/weekly-voice-report.service");

test("deactivated projects are excluded from manager active voice projects", async () => {
  const originalFindMany = prisma.projectAssignment.findMany;
  prisma.projectAssignment.findMany = async () => [
    { project: { id: "active", status: "ONGOING", isRunning: false } },
    { project: { id: "paused-running", status: "PAUSED", isRunning: true } },
  ];

  try {
    const activeClients = await service.getActiveClients({ id: "manager-1" });
    assert.deepEqual(activeClients.map((project) => project.id), ["active"]);
  } finally {
    prisma.projectAssignment.findMany = originalFindMany;
  }
});

test("a manager sees weekly reports submitted by co-managers for shared projects", async () => {
  const originalAssignmentsFindMany = prisma.projectAssignment.findMany;
  const originalReportsFindMany = prisma.weeklyVoiceReport.findMany;
  const originalProjectsFindMany = prisma.project.findMany;
  prisma.projectAssignment.findMany = async () => [
    {
      projectId: "shared-project",
      project: {
        assignments: [
          { managerId: "manager-1" },
          { managerId: "manager-2" },
        ],
      },
    },
  ];
  prisma.weeklyVoiceReport.findMany = async ({ where }) => {
    assert.deepEqual(where.managerId.in, ["manager-1", "manager-2"]);
    return [{
      id: "report-1",
      managerId: "manager-2",
      clients: [
        { id: "shared-project", name: "Shared Project" },
        { id: "other-project", name: "Other Project" },
      ],
      manager: { id: "manager-2", name: "Manager Two" },
    }];
  };
  prisma.project.findMany = async () => [{ id: "shared-project" }];

  try {
    const reports = await service.getMyReports({ id: "manager-1" }, { year: "2026" });

    assert.equal(reports.length, 1);
    assert.equal(reports[0].isOwnReport, false);
    assert.deepEqual(reports[0].clients.map((client) => client.id), ["shared-project"]);
  } finally {
    prisma.projectAssignment.findMany = originalAssignmentsFindMany;
    prisma.weeklyVoiceReport.findMany = originalReportsFindMany;
    prisma.project.findMany = originalProjectsFindMany;
  }
});

test("QA places a report in the month week matching the manager's week-start number", async () => {
  const originalFindProjects = prisma.project.findMany;
  const originalFindReports = prisma.weeklyVoiceReport.findMany;
  prisma.project.findMany = async () => [{
    id: "project-1",
    projectName: "Project One",
    status: "ONGOING",
    assignments: [{ manager: { id: "manager-1", name: "Manager One" } }],
  }];
  prisma.weeklyVoiceReport.findMany = async () => [{
    id: "report-1",
    year: 2026,
    weekNumber: 49,
    clients: [{ id: "project-1", name: "Project One" }],
    reportType: "VOICE",
    status: "Submitted",
    qaStatus: "PENDING",
    manager: { id: "manager-1", name: "Manager One" },
  }];

  try {
    const tracking = await service.getQAMetaAdsTracking({ year: "2026", month: "12" });

    assert.equal(tracking.weeks[0].weekNumber, 48);
    assert.equal(tracking.weeks[0].stats.submittedCount, 0);
    assert.equal(tracking.weeks[1].weekNumber, 49);
    assert.equal(tracking.weeks[1].stats.submittedCount, 1);
    assert.equal(tracking.weeks[1].submittedProjects[0].reportId, "report-1");
  } finally {
    prisma.project.findMany = originalFindProjects;
    prisma.weeklyVoiceReport.findMany = originalFindReports;
  }
});

test("weekly period maps dates in the 8–14 block to the same report week", () => {
  const { getWeeklyPeriod, getMonthWeeks } = require("../src/modules/weekly-voice-report/weekly-voice-report.utils");

  assert.deepEqual(getWeeklyPeriod(new Date("2026-12-10T00:00:00.000Z")), {
    year: 2026,
    weekNumber: 49,
  });
  assert.equal(getWeeklyPeriod(new Date("2026-12-14T00:00:00.000Z")).weekNumber, 49);
  assert.equal(getWeeklyPeriod(new Date("2026-12-15T00:00:00.000Z")).weekNumber, 50);
  const decemberWeeks = getMonthWeeks(2026, 11);
  assert.equal(decemberWeeks[1].weekNumber, 49);
  assert.equal(decemberWeeks[2].weekNumber, 50);
});
