const express = require("express");
const router = express.Router();

const auth = require("../../middlewares/auth.middleware");
const role = require("../../middlewares/role.middleware");
const validate = require("../../middlewares/validate.middleware");
const controller = require("./project.controller");
const multer = require("multer");
const storage = multer.memoryStorage();
const upload = multer({ storage });
const pendingFollowUpUpload = multer({
  storage,
  limits: { fileSize: 30 * 1024 * 1024, files: 10 },
});
const {
  createProjectSchema,
  updateProjectSchema,
  updateProjectLogoSchema,
  updateMonthlyBudgetSchema,
  renewProjectSchema,
} = require("./project.validation");
const {
  createPendingItemSchema,
  createPendingItemFollowUpSchema,
} = require("./pending.validation");

router.post(
  "/",
  auth,
  role("ADMIN", "HR", "EA", "COORDINATOR"),
  upload.single("logo"),
  validate(createProjectSchema),
  controller.createProject
);

router.get("/", auth, controller.getProjects);

router.get("/assigned", auth, role("MANAGER"), controller.getAssignedProjects);

router.get("/client-pending", auth, role("MANAGER", "ADMIN", "HR", "EA", "COORDINATOR"), controller.getAssignedClientPendingOverview);

router.get("/:id/client-conversation", auth, role("ADMIN"), controller.getClientConversation);

router.get("/:id/pending-items", auth, controller.getPendingItems);

router.post(
  "/:id/pending-items",
  auth,
  role("MANAGER", "ADMIN"),
  pendingFollowUpUpload.fields([
    { name: "screenshots", maxCount: 10 },
  ]),
  validate(createPendingItemSchema),
  controller.createPendingItem
);

router.post(
  "/:id/pending-items/:pendingItemId/follow-ups",
  auth,
  role("MANAGER", "ADMIN"),
  pendingFollowUpUpload.fields([
    { name: "audio", maxCount: 1 },
    { name: "screenshots", maxCount: 10 },
  ]),
  validate(createPendingItemFollowUpSchema),
  controller.createPendingItemFollowUp
);

router.get("/:id", auth, controller.getProjectById);

router.patch(
  "/:id/monthly-budget",
  auth,
  role("MANAGER"),
  validate(updateMonthlyBudgetSchema),
  controller.updateMonthlyBudget
);

router.patch(
  "/:id",
  auth,
  role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"),
  upload.single("logo"),
  validate(updateProjectSchema),
  controller.updateProject
);

router.patch(
  "/:id/logo",
  auth,
  role("ADMIN", "HR", "EA", "COORDINATOR", "MANAGER"),
  upload.single("logo"),
  validate(updateProjectLogoSchema),
  controller.updateProject
);

router.patch(
  "/:id/end-screen",
  auth,
  role("MANAGER"),
  upload.single("endScreenVideo"),
  controller.uploadProjectEndScreen
);

router.patch(
  "/:id/renew",
  auth,
  role("ADMIN", "HR", "EA", "COORDINATOR"),
  validate(renewProjectSchema),
  controller.renewProject
);

router.patch(
  "/:id/tier",
  auth,
  role("ADMIN", "HR", "EA"),
  controller.updateClientPriority
);

router.delete(
  "/:id",
  auth,
  role("ADMIN", "HR", "EA", "COORDINATOR"),
  controller.deleteProject
);

module.exports = router;
