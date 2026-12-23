const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const hrService = require("../src/modules/hr/hr.service");

test("employee profile updates allow sufficient time for the interactive transaction", async () => {
  const originalFindUnique = prisma.user.findUnique;
  const originalTransaction = prisma.$transaction;
  let transactionOptions;
  let updateArgs;

  prisma.user.findUnique = async () => ({
    id: "user-1",
    employeeId: "EMP-1",
    role: "EMPLOYEE",
    roles: ["EMPLOYEE"],
  });
  prisma.$transaction = async (callback, options) => {
    transactionOptions = options;
    return callback({
      user: {
        update: async (args) => {
          updateArgs = args;
          return {
            id: "user-1",
            employeeId: "EMP-1",
            name: "Employee",
            email: "employee@example.com",
            role: "EMPLOYEE",
            roles: ["EMPLOYEE"],
            userDepartments: [],
            employeeManagers: [],
          };
        },
      },
    });
  };

  try {
    await hrService.updateEmployee("EMP-1", {
      email: " Employee@Example.com ",
    });

    assert.ok(transactionOptions.timeout > 5000);
    assert.ok(transactionOptions.maxWait > 5000);
    assert.equal(updateArgs.data.email, "employee@example.com");
  } finally {
    prisma.user.findUnique = originalFindUnique;
    prisma.$transaction = originalTransaction;
  }
});
