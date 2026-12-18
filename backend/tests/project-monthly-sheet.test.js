const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const service = require("../src/modules/project-monthly-sheet/project-monthly-sheet.service");
const { updateProjectMonthlySheetSchema } = require("../src/modules/project-monthly-sheet/project-monthly-sheet.validation");

const sheetId = "sheet-1";
const projectId = "project-1";
const manager = { id: "manager-1", role: "MANAGER" };
const dayDate = new Date("2026-11-01T00:00:00.000Z");

const makeDay = (id) => ({
  id,
  date: dayDate,
  reelType: null,
  postType: null,
  videoType: null,
  title: null,
  referenceLinks: [],
  submissionLinks: [],
  contentUploadLinks: [],
  videoUploadLinks: [],
  script: null,
  description: null,
  uploadStatus: "PENDING",
  uploadRejectReason: null,
  uploadRetryDate: null,
  uploadedAt: null,
  createdAt: dayDate,
});

const mockUpdate = (remainingDays) => {
  const originals = {
    projectFindUnique: prisma.project.findUnique,
    sheetFindFirst: prisma.projectMonthlySheet.findFirst,
    sheetFindUnique: prisma.projectMonthlySheet.findUnique,
    sheetUpdate: prisma.projectMonthlySheet.update,
    dayUpdate: prisma.projectMonthlySheetDay.update,
    dayCreate: prisma.projectMonthlySheetDay.create,
    dayDeleteMany: prisma.projectMonthlySheetDay.deleteMany,
  };
  let deleteManyArgs;
  let dayCreateArgs;
  let sheetUpdateCalls = 0;

  prisma.project.findUnique = async () => ({
    department: { name: "Social Media" },
    assignments: [{ managerId: manager.id }],
  });
  prisma.projectMonthlySheet.findFirst = async () => ({
    id: sheetId,
    projectId,
    days: [makeDay("keep-day"), makeDay("removed-day")],
  });
  prisma.projectMonthlySheetDay.update = async () => ({});
  prisma.projectMonthlySheetDay.create = async (args) => {
    dayCreateArgs = args;
    return { id: "new-day" };
  };
  prisma.projectMonthlySheetDay.deleteMany = async (args) => {
    deleteManyArgs = args;
    return { count: 1 };
  };
  prisma.projectMonthlySheet.findUnique = async () => ({
    id: sheetId,
    days: remainingDays,
  });
  prisma.projectMonthlySheet.update = async () => {
    sheetUpdateCalls += 1;
    if (sheetUpdateCalls === 1) return {};
    return {
      id: sheetId,
      projectId,
      month: 11,
      year: 2026,
      totalReels: 0,
      totalPosts: 0,
      moodBoardLink: "",
      createdBy: { id: manager.id, employeeId: "M001", name: "Manager", role: "MANAGER" },
      days: remainingDays,
      createdAt: dayDate,
      updatedAt: dayDate,
    };
  };

  return {
    getDeleteManyArgs: () => deleteManyArgs,
    getDayCreateArgs: () => dayCreateArgs,
    restore: () => {
      prisma.project.findUnique = originals.projectFindUnique;
      prisma.projectMonthlySheet.findFirst = originals.sheetFindFirst;
      prisma.projectMonthlySheet.findUnique = originals.sheetFindUnique;
      prisma.projectMonthlySheet.update = originals.sheetUpdate;
      prisma.projectMonthlySheetDay.update = originals.dayUpdate;
      prisma.projectMonthlySheetDay.create = originals.dayCreate;
      prisma.projectMonthlySheetDay.deleteMany = originals.dayDeleteMany;
    },
  };
};

test("updating a monthly sheet deletes rows omitted from the submitted calendar", async () => {
  const mocks = mockUpdate([makeDay("keep-day")]);

  try {
    const updated = await service.updateProjectMonthlySheet(manager, projectId, sheetId, {
      days: [{ id: "keep-day", date: dayDate.toISOString() }],
    });

    assert.deepEqual(mocks.getDeleteManyArgs(), {
      where: { sheetId, id: { notIn: ["keep-day"] } },
    });
    assert.deepEqual(updated.days.map((day) => day.id), ["keep-day"]);
  } finally {
    mocks.restore();
  }
});

test("monthly sheet updates retain newly added calendar rows", async () => {
  const mocks = mockUpdate([makeDay("keep-day"), makeDay("new-day")]);
  const newDate = new Date("2026-11-02T00:00:00.000Z");

  try {
    const updated = await service.updateProjectMonthlySheet(manager, projectId, sheetId, {
      days: [
        { id: "keep-day", date: dayDate.toISOString() },
        {
          date: newDate.toISOString(),
          reelType: null,
          postType: null,
          videoType: "HORIZONTAL",
          title: "",
          referenceLinks: [],
          contentUploadLinks: [],
          videoUploadLinks: [],
          script: "",
          description: "",
        },
      ],
    });

    assert.equal(mocks.getDayCreateArgs().data.date.toISOString(), newDate.toISOString());
    assert.deepEqual(mocks.getDeleteManyArgs(), {
      where: { sheetId, id: { notIn: ["keep-day", "new-day"] } },
    });
    assert.deepEqual(updated.days.map((day) => day.id), ["keep-day", "new-day"]);
  } finally {
    mocks.restore();
  }
});

test("monthly sheet updates allow removing every calendar row", async () => {
  const mocks = mockUpdate([]);

  try {
    const validation = updateProjectMonthlySheetSchema.validate({ days: [] });
    assert.equal(validation.error, undefined);

    const updated = await service.updateProjectMonthlySheet(manager, projectId, sheetId, {
      days: [],
    });

    assert.deepEqual(mocks.getDeleteManyArgs(), { where: { sheetId } });
    assert.deepEqual(updated.days, []);
  } finally {
    mocks.restore();
  }
});

test("monthly upload summary includes rejection reasons for dashboard calendar details", async () => {
  const originalSheetFindMany = prisma.projectMonthlySheet.findMany;
  let query;
  prisma.projectMonthlySheet.findMany = async (args) => {
    query = args;
    return [{
    id: sheetId,
    projectId,
    month: 11,
    year: 2026,
    totalReels: 0,
    totalPosts: 0,
    project: { projectName: "Project One", clientName: "Client One" },
    days: [{
      id: "rejected-day",
      date: dayDate,
      videoUploadLinks: [],
      contentUploadLinks: [],
      uploadStatus: "REJECTED",
      uploadRejectReason: "Link was missing.",
    }],
    }];
  };

  try {
    const sheets = await service.getAllUploadCalendarSheets(
      { id: "admin-1", role: "ADMIN" },
      { summary: "true" },
    );

    assert.equal(query.select.days.select.uploadRejectReason, true);
    assert.equal(sheets[0].days[0].uploadStatus, "REJECTED");
    assert.equal(sheets[0].days[0].uploadRejectReason, "Link was missing.");
  } finally {
    prisma.projectMonthlySheet.findMany = originalSheetFindMany;
  }
});
