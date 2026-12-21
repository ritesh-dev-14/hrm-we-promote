const normalizeDepartmentName = (department) => {
  const normalized = String(department || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (normalized.includes("seo")) return "SEO Department";
  if (normalized.includes("social") || normalized.includes("smm")) return "Social Media Department";
  if (normalized.includes("marketing") || normalized.includes("meta") || normalized.includes("ads")) {
    return "Marketing Department";
  }
  return String(department || "").trim().replace(/\s+/g, " ");
};

const getDepartmentReportFilter = (department) => {
  const normalizedDepartment = String(department || "").toLowerCase();
  let terms = [];

  if (
    normalizedDepartment.includes("marketing")
    || normalizedDepartment.includes("meta")
    || normalizedDepartment.includes("ads")
  ) {
    terms = ["marketing", "meta", "ads"];
  } else if (
    normalizedDepartment.includes("social")
    || normalizedDepartment.includes("smm")
  ) {
    terms = ["social", "smm"];
  } else if (normalizedDepartment.includes("seo")) {
    terms = ["seo"];
  }

  if (terms.length === 0) return { department };

  return {
    OR: terms.map((term) => ({
      department: { contains: term, mode: "insensitive" },
    })),
  };
};

const getWeeklyPeriod = (date) => {
  const year = date.getUTCFullYear();
  const periodStartDay = Math.floor((date.getUTCDate() - 1) / 7) * 7 + 1;
  const periodStart = Date.UTC(year, date.getUTCMonth(), periodStartDay);
  const yearStart = Date.UTC(year, 0, 1);
  return {
    year,
    weekNumber: Math.floor((periodStart - yearStart) / (7 * 24 * 60 * 60 * 1000)) + 1,
  };
};

const getWeeklyPeriodBounds = (date) => {
  const startDay = Math.floor((date.getUTCDate() - 1) / 7) * 7 + 1;
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), startDay));
  const daysInMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    Math.min(startDay + 7, daysInMonth + 1),
  ));
  return { start, end };
};

const getMonthWeeks = (year, monthIndex) => {
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const weeks = [];
  for (let startDay = 1; startDay <= daysInMonth; startDay += 7) {
    const endDay = Math.min(startDay + 6, daysInMonth);
    const startDate = new Date(Date.UTC(year, monthIndex, startDay));
    const period = getWeeklyPeriod(startDate);
    weeks.push({
      ...period,
      startDate,
      endDate: new Date(Date.UTC(year, monthIndex, endDay)),
      startDay,
      endDay,
      label: `Week ${weeks.length + 1}`,
    });
  }

  return weeks;
};

module.exports = {
  normalizeDepartmentName,
  getDepartmentReportFilter,
  getWeeklyPeriod,
  getWeeklyPeriodBounds,
  getMonthWeeks,
};
