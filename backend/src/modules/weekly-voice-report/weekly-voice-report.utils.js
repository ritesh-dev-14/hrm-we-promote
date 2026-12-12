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

module.exports = { getDepartmentReportFilter };
