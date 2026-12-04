const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const service = require("../src/modules/project/project.service");

test("project listing filters by priority and department", async () => {
  const originalFindMany = prisma.project.findMany;
  const originalCount = prisma.project.count;
  let query;
  prisma.project.findMany = async (args) => {
    query = args;
    return [];
  };
  prisma.project.count = async () => 0;

  try {
    await service.getProjects(
      { role: "HR" },
      { department: "SEO", clientPriority: "P2" },
    );

    assert.equal(query.where.department.name.contains, "SEO");
    assert.equal(query.where.clientPriority, "P2");
  } finally {
    prisma.project.findMany = originalFindMany;
    prisma.project.count = originalCount;
  }
});

test("project listing supports filtering projects with no priority", async () => {
  const originalFindMany = prisma.project.findMany;
  const originalCount = prisma.project.count;
  let query;
  prisma.project.findMany = async (args) => {
    query = args;
    return [];
  };
  prisma.project.count = async () => 0;

  try {
    await service.getProjects({ role: "HR" }, { clientPriority: "unset" });
    assert.equal(query.where.clientPriority, null);
  } finally {
    prisma.project.findMany = originalFindMany;
    prisma.project.count = originalCount;
  }
});

test("project listing rejects unsupported priority filters", async () => {
  await assert.rejects(
    service.getProjects({ role: "HR" }, { clientPriority: "P5" }),
    /Invalid project priority filter/,
  );
});

test("manager summary project listings include priority for filtering", async () => {
  const originalFindMany = prisma.project.findMany;
  const originalCount = prisma.project.count;
  let query;
  prisma.project.findMany = async (args) => {
    query = args;
    return [];
  };
  prisma.project.count = async () => 0;

  try {
    await service.getProjects(
      { id: "manager-1", role: "MANAGER" },
      { summary: "true", clientPriority: "P1" },
    );

    assert.equal(query.where.clientPriority, "P1");
    assert.equal(query.select.clientPriority, true);
  } finally {
    prisma.project.findMany = originalFindMany;
    prisma.project.count = originalCount;
  }
});
