const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const service = require("../src/modules/weekly-voice-report/weekly-voice-report.service");

test("calendar includes an undated reason report when the project has one entry that week", async () => {
  const originalFindEntries = prisma.weeklyVoiceCalendarEntry.findMany;
  const originalFindReports = prisma.weeklyVoiceReport.findMany;
  prisma.weeklyVoiceCalendarEntry.findMany = async () => [{
    id: "calendar-entry-1",
    projectId: "project-1",
    date: new Date("2026-12-12T00:00:00.000Z"),
    project: {
      id: "project-1",
      projectName: "Project One",
      clientName: "Client One",
      status: "ONGOING",
      isRunning: true,
      department: { id: "department-1", name: "Marketing" },
      assignments: [{ manager: { id: "manager-1", name: "Manager One" } }],
    },
  }];
  prisma.weeklyVoiceReport.findMany = async () => [{
    id: "report-1",
    managerId: "manager-1",
    year: 2026,
    weekNumber: 49,
    scheduledDate: null,
    clients: [{ id: "project-1", name: "Project One", reason: "Client unavailable" }],
    reportType: "UNABLE_TO_SUBMIT",
    status: "Unable to Submit",
    qaStatus: "PENDING",
    manager: { id: "manager-1", name: "Manager One" },
  }];

  try {
    const entries = await service.getCalendar(
      { id: "admin-1", role: "ADMIN", roles: ["ADMIN"] },
      { from: "2026-12-12", to: "2026-12-12" },
    );

    assert.equal(entries.length, 1);
    assert.equal(entries[0].reports.length, 1);
    assert.equal(entries[0].reports[0].reportType, "UNABLE_TO_SUBMIT");
    assert.equal(entries[0].reports[0].reason, "Client unavailable");
  } finally {
    prisma.weeklyVoiceCalendarEntry.findMany = originalFindEntries;
    prisma.weeklyVoiceReport.findMany = originalFindReports;
  }
});

test("manager calendar includes a co-manager's report for a shared project", async () => {
  const originalFindEntries = prisma.weeklyVoiceCalendarEntry.findMany;
  const originalFindReports = prisma.weeklyVoiceReport.findMany;
  const project = {
    id: "project-1",
    projectName: "Project One",
    clientName: "Client One",
    status: "ONGOING",
    isRunning: true,
    department: { id: "department-1", name: "Marketing" },
    assignments: [
      { manager: { id: "manager-1", name: "Manager One" } },
      { manager: { id: "manager-2", name: "Manager Two" } },
    ],
  };
  let reportQuery;
  prisma.weeklyVoiceCalendarEntry.findMany = async () => [{
    id: "calendar-entry-1",
    projectId: "project-1",
    date: new Date("2026-12-12T00:00:00.000Z"),
    project,
  }];
  prisma.weeklyVoiceReport.findMany = async (query) => {
    reportQuery = query;
    return [{
      id: "report-1",
      managerId: "manager-2",
      year: 2026,
      weekNumber: 49,
      scheduledDate: null,
      clients: [{ id: "project-1" }],
      reportType: "VOICE",
      status: "Submitted",
      qaStatus: "PENDING",
      manager: { id: "manager-2", name: "Manager Two" },
    }];
  };

  try {
    const entries = await service.getCalendar(
      { id: "manager-1", role: "MANAGER", roles: ["MANAGER"] },
      { from: "2026-12-12", to: "2026-12-12" },
    );

    assert.deepEqual(reportQuery.where.managerId.in, ["manager-1", "manager-2"]);
    assert.equal(entries[0].reports.length, 1);
    assert.equal(entries[0].reports[0].manager.id, "manager-2");
  } finally {
    prisma.weeklyVoiceCalendarEntry.findMany = originalFindEntries;
    prisma.weeklyVoiceReport.findMany = originalFindReports;
  }
});

test("calendar corrects a legacy report's week using its scheduled date", async () => {
  const originalFindEntries = prisma.weeklyVoiceCalendarEntry.findMany;
  const originalFindReports = prisma.weeklyVoiceReport.findMany;
  const project = {
    id: "project-1",
    projectName: "Project One",
    clientName: "Client One",
    status: "ONGOING",
    isRunning: true,
    department: { id: "department-1", name: "Marketing" },
    assignments: [{ manager: { id: "manager-1", name: "Manager One" } }],
  };
  prisma.weeklyVoiceCalendarEntry.findMany = async () => [
    { id: "calendar-entry-1", projectId: "project-1", date: new Date("2026-12-12T00:00:00.000Z"), project },
    { id: "calendar-entry-2", projectId: "project-1", date: new Date("2026-12-13T00:00:00.000Z"), project },
  ];
  prisma.weeklyVoiceReport.findMany = async () => [{
    id: "report-1",
    managerId: "manager-1",
    year: 2026,
    weekNumber: 50,
    scheduledDate: new Date("2026-12-12T00:00:00.000Z"),
    clients: [{ id: "project-1", reason: "Client unavailable" }],
    reportType: "UNABLE_TO_SUBMIT",
    status: "Unable to Submit",
    qaStatus: "PENDING",
    manager: { id: "manager-1", name: "Manager One" },
  }];

  try {
    const entries = await service.getCalendar(
      { id: "admin-1", role: "ADMIN", roles: ["ADMIN"] },
      { from: "2026-12-12", to: "2026-12-13" },
    );

    assert.equal(entries.length, 2);
    assert.deepEqual(entries.map((entry) => entry.reports.length), [1, 1]);
    assert.deepEqual(entries.map((entry) => entry.reports[0].reason), [
      "Client unavailable",
      "Client unavailable",
    ]);
  } finally {
    prisma.weeklyVoiceCalendarEntry.findMany = originalFindEntries;
    prisma.weeklyVoiceReport.findMany = originalFindReports;
  }
});
