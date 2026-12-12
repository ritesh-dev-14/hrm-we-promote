const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const weeklyVoiceReportService = require("../src/modules/weekly-voice-report/weekly-voice-report.service");
const projectService = require("../src/modules/project/project.service");

test("admin report filtering includes reports stored with department suffixes", async () => {
  const originalFindMany = prisma.weeklyVoiceReport.findMany;
  let query;
  prisma.weeklyVoiceReport.findMany = async (args) => {
    query = args;
    return [];
  };

  try {
    await weeklyVoiceReportService.getAllReports({
      department: "Marketing",
      weekNumber: "49",
      year: "2026",
    });

    assert.deepEqual(query.where.AND[0].OR, [
      { department: { contains: "marketing", mode: "insensitive" } },
      { department: { contains: "meta", mode: "insensitive" } },
      { department: { contains: "ads", mode: "insensitive" } },
    ]);
    assert.deepEqual(query.where.AND[1].OR[0], {
      weekNumber: 49,
      year: 2026,
      scheduledDate: null,
    });
  } finally {
    prisma.weeklyVoiceReport.findMany = originalFindMany;
  }
});

test("project conversations include voice reports saved under full department names", async () => {
  const originalFindProject = prisma.project.findUnique;
  const originalFindReports = prisma.weeklyVoiceReport.findMany;
  let reportQuery;
  prisma.project.findUnique = async () => ({
    id: "project-1",
    projectName: "Project One",
    clientName: "Client One",
    department: { id: "department-1", name: "Marketing Department" },
    pendingItems: [],
  });
  prisma.weeklyVoiceReport.findMany = async (args) => {
    reportQuery = args;
    return [{
      id: "report-1",
      clients: [{ id: "project-1", name: "Project One" }],
      audioUrl: "https://example.test/recording.mp3",
      reportType: "VOICE",
      weekNumber: 49,
      year: 2026,
      manager: { id: "manager-1", name: "Manager One" },
    }];
  };

  try {
    const conversation = await projectService.getClientConversation(
      { role: "ADMIN", roles: ["ADMIN"] },
      "project-1",
    );

    assert.equal(reportQuery.where.OR.length, 3);
    assert.equal(conversation.voiceReports.length, 1);
    assert.equal(conversation.voiceReports[0].id, "report-1");
  } finally {
    prisma.project.findUnique = originalFindProject;
    prisma.weeklyVoiceReport.findMany = originalFindReports;
  }
});

test("admin client conversation includes a reason-only weekly report", async () => {
  const originalFindProject = prisma.project.findUnique;
  const originalFindReports = prisma.weeklyVoiceReport.findMany;
  let reportQuery;
  prisma.project.findUnique = async () => ({
    id: "project-1",
    projectName: "Project One",
    clientName: "Client One",
    department: { id: "department-1", name: "Marketing Department" },
    pendingItems: [],
  });
  prisma.weeklyVoiceReport.findMany = async (args) => {
    reportQuery = args;
    return [{
      id: "report-reason-1",
      clients: [{ id: "project-1", name: "Project One", reason: "Client could not be reached" }],
      reportType: "UNABLE_TO_SUBMIT",
      status: "Unable to Submit",
      qaStatus: "PENDING",
      weekNumber: 49,
      year: 2026,
      manager: { id: "manager-1", name: "Manager One" },
    }];
  };

  try {
    const conversation = await projectService.getClientConversation(
      { role: "ADMIN", roles: ["ADMIN"] },
      "project-1",
    );

    assert.equal(reportQuery.where.reportType, undefined);
    assert.equal(reportQuery.where.audioUrl, undefined);
    assert.equal(conversation.voiceReports.length, 1);
    assert.equal(conversation.voiceReports[0].reportType, "UNABLE_TO_SUBMIT");
    assert.equal(conversation.voiceReports[0].reason, "Client could not be reached");
  } finally {
    prisma.project.findUnique = originalFindProject;
    prisma.weeklyVoiceReport.findMany = originalFindReports;
  }
});

test("admin weekly report query includes reports with matching scheduled dates", async () => {
  const originalFindReports = prisma.weeklyVoiceReport.findMany;
  let reportQuery;
  prisma.weeklyVoiceReport.findMany = async (args) => {
    reportQuery = args;
    return [];
  };

  try {
    await weeklyVoiceReportService.getAllReports({
      department: "Marketing",
      weekNumber: "49",
      year: "2026",
    });

    assert.deepEqual(reportQuery.where.AND[1].OR[0], {
      weekNumber: 49,
      year: 2026,
      scheduledDate: null,
    });
    assert.equal(reportQuery.where.AND[1].OR[1].scheduledDate.gte.toISOString(), "2026-12-08T00:00:00.000Z");
    assert.equal(reportQuery.where.AND[1].OR[1].scheduledDate.lt.toISOString(), "2026-12-15T00:00:00.000Z");
  } finally {
    prisma.weeklyVoiceReport.findMany = originalFindReports;
  }
});
