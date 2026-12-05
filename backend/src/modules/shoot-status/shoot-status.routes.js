const express = require("express");
const router = express.Router();
const auth = require("../../middlewares/auth.middleware");
const role = require("../../middlewares/role.middleware");
const validate = require("../../middlewares/validate.middleware");
const controller = require("./shoot-status.controller");
const { saveShootStatusSchema } = require("./shoot-status.validation");

const shootStatusRoles = ["ADMIN", "HR", "EA", "COORDINATOR"];

router.get("/", auth, role(...shootStatusRoles), controller.getShootStatuses);
router.put(
  "/",
  auth,
  role(...shootStatusRoles),
  validate(saveShootStatusSchema),
  controller.saveShootStatus,
);

module.exports = router;
