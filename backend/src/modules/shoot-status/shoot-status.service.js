const prisma = require("../../config/prisma");
const ApiError = require("../../utils/ApiError");
const ERRORS = require("../../utils/errors");

const parseDateKey = (dateKey) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || "")) {
    throw new ApiError(400, "A valid date in YYYY-MM-DD format is required.");
  }
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) {
    throw new ApiError(400, "A valid date in YYYY-MM-DD format is required.");
  }
  return date;
};

exports.getShootStatuses = async (dateKey) => {
  const statusDate = parseDateKey(dateKey);
  const projects = await prisma.project.findMany({
    where: {
      department: { name: { contains: "social media", mode: "insensitive" } },
      status: { not: "PAUSED" },
    },
    select: {
      id: true,
      projectName: true,
      clientName: true,
      shootStatuses: {
        where: { statusDate },
        select: {
          id: true,
          status: true,
          statusDate: true,
          tentativeShootDate: true,
          reason: true,
        },
      },
    },
    orderBy: { projectName: "asc" },
  });

  return projects.map(({ shootStatuses, ...project }) => ({
    ...project,
    shootStatus: shootStatuses[0] || null,
  }));
};

exports.saveShootStatus = async (body) => {
  const statusDate = parseDateKey(body.statusDate);
  const project = await prisma.project.findFirst({
    where: {
      id: body.projectId,
      department: { name: { contains: "social media", mode: "insensitive" } },
    },
    select: { id: true },
  });

  if (!project) {
    throw new ApiError(404, {
      code: ERRORS.VALIDATION.INVALID_INPUT.code,
      message: "Social Media project not found.",
    });
  }

  const tentativeShootDate =
    body.status === "PLANNED" && body.tentativeShootDate
      ? parseDateKey(body.tentativeShootDate)
      : null;
  const reason = body.status === "NOT_PLANNED" ? body.reason?.trim() || null : null;

  if (body.status === "PLANNED" && !tentativeShootDate) {
    throw new ApiError(400, "A tentative shoot date is required when the status is Planned.");
  }
  if (body.status === "NOT_PLANNED" && !reason) {
    throw new ApiError(400, "A reason is required when the status is Not Planned.");
  }

  return prisma.projectShootStatus.upsert({
    where: {
      projectId_statusDate: {
        projectId: project.id,
        statusDate,
      },
    },
    create: {
      projectId: project.id,
      statusDate,
      status: body.status,
      tentativeShootDate,
      reason,
    },
    update: {
      status: body.status,
      tentativeShootDate,
      reason,
    },
  });
};
