const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const service = require("../src/modules/project/project.service");

test("project listing filters assignments by manager for admin users", async () => {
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
      { role: "ADMIN" },
      { department: "Social Media", managerId: "manager-1" },
    );

    assert.deepEqual(query.where.AND, [
      { assignments: { some: { managerId: "manager-1" } } },
    ]);
  } finally {
    prisma.project.findMany = originalFindMany;
    prisma.project.count = originalCount;
  }
});

test("manager project listing cannot be widened by a managerId query", async () => {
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
      { managerId: "manager-2" },
    );

    assert.deepEqual(query.where.assignments, {
      some: { managerId: "manager-1" },
    });
    assert.equal(query.where.AND, undefined);
  } finally {
    prisma.project.findMany = originalFindMany;
    prisma.project.count = originalCount;
  }
});
