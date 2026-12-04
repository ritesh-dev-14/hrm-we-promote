const express = require("express");
const router = express.Router();
const multer = require("multer");
const auth = require("../../middlewares/auth.middleware");
const role = require("../../middlewares/role.middleware");
const controller = require("./marketing-report.controller");
const validate = require("../../middlewares/validate.middleware");
const { saveMetaAdsMonthlyPlanSchema } = require("./marketing-report.validation");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});


// Create marketing report (MANAGER only)
router.post("/", auth, role("MANAGER"), upload.single("screenshot"), controller.createMarketingReport);

// Get all marketing reports for a project (?projectId=...)
router.get("/submitted-projects", auth, role("ADMIN", "HR"), controller.getSubmittedProjectIds);
router.get("/submission-details", auth, role("ADMIN", "HR"), controller.getSubmissionDetails);
router.get("/pending-count", auth, role("ADMIN", "HR", "EA", "COORDINATOR"), controller.getPendingMarketingReportCount);
router.get("/monthly-plans", auth, role("ADMIN", "HR", "MANAGER"), controller.getMetaAdsMonthlyPlans);
router.put("/monthly-plans/:projectId", auth, role("ADMIN", "HR"), validate(saveMetaAdsMonthlyPlanSchema), controller.saveMetaAdsMonthlyPlan);
router.get("/uploads", auth, role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"), controller.getMetaAdsReportUploads);
router.get("/", auth, role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"), controller.getMarketingReports);

// Get single marketing report
router.get("/:id", auth, role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"), controller.getMarketingReportById);

// Update marketing report (MANAGER only — own reports)
router.patch("/:id", auth, role("MANAGER"), controller.updateMarketingReport);

// HR/Admin approve or reject today's marketing report
router.patch("/:id/review", auth, role("HR", "ADMIN", "EA", "COORDINATOR"), controller.reviewMarketingReport);

// Delete marketing report (ADMIN/HR/EA only)
router.delete("/:id", auth, role("ADMIN", "HR", "EA"), controller.deleteMarketingReport);

module.exports = router;
