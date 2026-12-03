const express = require("express");
const router = express.Router();
const multer = require("multer");
const auth = require("../../middlewares/auth.middleware");
const role = require("../../middlewares/role.middleware");
const controller = require("./seo-report.controller");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Create SEO report (MANAGER, with screenshot upload)
router.post(
  "/",
  auth,
  role("MANAGER"),
  upload.single("screenshot"),
  controller.createSeoReport
);

router.post(
  "/unable-to-submit",
  auth,
  role("MANAGER"),
  upload.single("screenshot"),
  controller.createUnableSubmission
);

router.patch(
  "/:id",
  auth,
  role("MANAGER"),
  upload.single("screenshot"),
  controller.updateSeoReport
);

router.get("/submitted-projects", auth, role("ADMIN", "HR"), controller.getSubmittedProjectIds);
router.get("/calendar", auth, role("ADMIN", "HR", "MANAGER"), controller.getSeoCalendar);
router.get("/uploads", auth, role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"), controller.getSeoUploads);
router.put("/calendar", auth, role("ADMIN", "HR"), controller.saveSeoCalendar);
router.get(
  "/unable-to-submit",
  auth,
  role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"),
  controller.getUnableSubmissions
);

// Get all SEO reports for a project (?projectId=...)
router.get("/", auth, role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"), controller.getSeoReports);

// Get single SEO report
router.get("/:id", auth, role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"), controller.getSeoReportById);

// Delete SEO report (admin/hr/ea only)
router.delete("/calendar/:entryId", auth, role("ADMIN", "HR"), controller.deleteSeoCalendarEntry);
router.delete("/:id", auth, role("ADMIN", "HR", "EA"), controller.deleteSeoReport);

module.exports = router;
