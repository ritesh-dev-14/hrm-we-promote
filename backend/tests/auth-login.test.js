const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");

const prisma = require("../src/config/prisma");
const authService = require("../src/modules/auth/auth.service");

test("login matches registered email addresses without case or surrounding-space differences", async () => {
  const originalFindUnique = prisma.user.findUnique;
  const originalFindFirst = prisma.user.findFirst;
  const originalJwtSecret = process.env.JWT_SECRET;
  const password = "correct-password";
  const user = {
    id: "user-1",
    employeeId: "EMP-1",
    email: "Sanjeev.Example@example.com",
    password: await bcrypt.hash(password, 4),
    role: "EMPLOYEE",
    roles: ["EMPLOYEE"],
    department: null,
    userDepartments: [],
  };
  let lookup;
  prisma.user.findUnique = async () => null;
  prisma.user.findFirst = async (args) => {
    lookup = args;
    return user;
  };
  process.env.JWT_SECRET = "test-secret";

  try {
    const result = await authService.login({
      email: "  sanjeev.example@EXAMPLE.com ",
      password,
    });

    assert.equal(lookup.where.email.equals, "sanjeev.example@EXAMPLE.com");
    assert.equal(lookup.where.email.mode, "insensitive");
    assert.ok(result.token);
    await assert.rejects(
      authService.login({ email: user.email, password: "wrong-password" }),
      (error) => error.statusCode === 401
    );
  } finally {
    prisma.user.findUnique = originalFindUnique;
    prisma.user.findFirst = originalFindFirst;
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  }
});
