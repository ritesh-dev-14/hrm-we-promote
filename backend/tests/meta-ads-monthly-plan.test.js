const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const service = require("../src/modules/marketing-report/marketing-report.service");

test("monthly plans are scoped to the requested month and assigned manager projects", async () => {
  const originalFindMany = prisma.project.findMany;
  let query;
  prisma.project.findMany = async (args) => {
    query = args;
    return [{
      id: "project-1",
      projectName: "Sample Campaign",
      clientName: "Sample Client",
      monthlyBudget: 500,
      area: "Legacy area",
      objective: "LEAD",
      department: { name: "Meta Ads" },
      assignments: [{ manager: { id: "manager-1", name: "Manager" } }],
      monthlyBudgets: [{
        id: "plan-1",
        amount: 1200,
        area: "North Delhi",
        objective: "AWARENESS",
      }],
    }];
  };

  try {
    const plans = await service.getMetaAdsMonthlyPlans(
      { id: "manager-1", role: "MANAGER" },
      { year: "2026", month: "12" },
    );

    assert.equal(query.select.monthlyBudgets.where.year, 2026);
    assert.equal(query.select.monthlyBudgets.where.month, 12);
    assert.deepEqual(query.where.assignments, {
      some: { managerId: "manager-1" },
    });
    assert.deepEqual(plans[0], {
      projectId: "project-1",
      projectName: "Sample Campaign",
      clientName: "Sample Client",
      departmentName: "Meta Ads",
      managers: [{ id: "manager-1", name: "Manager" }],
      planId: "plan-1",
      amount: 1200,
      area: "North Delhi",
      objective: "AWARENESS",
    });
  } finally {
    prisma.project.findMany = originalFindMany;
  }
});

test("monthly plan updates persist budget, area, and objective for HR", async () => {
  const originalFindUnique = prisma.project.findUnique;
  const originalUpsert = prisma.projectMonthlyBudget.upsert;
  let upsertArgs;
  prisma.project.findUnique = async () => ({
    id: "project-1",
    department: { name: "Marketing" },
  });
  prisma.projectMonthlyBudget.upsert = async (args) => {
    upsertArgs = args;
    return { id: "plan-1", ...args.create };
  };

  try {
    const saved = await service.saveMetaAdsMonthlyPlan(
      { id: "hr-1", role: "HR" },
      "project-1",
      { year: 2026, month: 12, amount: 1200, area: "North Delhi", objective: "BOTH" },
    );

    assert.deepEqual(upsertArgs.create, {
      projectId: "project-1",
      year: 2026,
      month: 12,
      amount: 1200,
      area: "North Delhi",
      objective: "BOTH",
    });
    assert.equal(upsertArgs.update.objective, "BOTH");
    assert.equal(saved.id, "plan-1");
  } finally {
    prisma.project.findUnique = originalFindUnique;
    prisma.projectMonthlyBudget.upsert = originalUpsert;
  }
});

test("monthly Meta Ads plans cannot be edited by managers", async () => {
  await assert.rejects(
    service.saveMetaAdsMonthlyPlan(
      { id: "manager-1", role: "MANAGER" },
      "project-1",
      { year: 2026, month: 12, amount: 1200, area: "North Delhi", objective: "BOTH" },
    ),
    /Access denied/,
  );
});
