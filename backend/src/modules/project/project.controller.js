const service = require("./project.service");
const cloudinary = require("../../utils/cloudinary");
const ApiError = require("../../utils/ApiError");
const ERRORS = require("../../utils/errors");

exports.createProject = async (req, res, next) => {
  try {
    req.body = req.body || {};

    if (req.file) {
      if (!req.file.buffer) {
        return next(
          new ApiError(400, {
            code: ERRORS.VALIDATION.INVALID_INPUT.code,
            message: "Uploaded logo file is invalid or empty.",
          })
        );
      }

      try {
        const result = await cloudinary.uploadBuffer(req.file.buffer, {
          folder: "projects",
          resource_type: "image",
        });

        req.body.logo = result.secure_url;
      } catch (uploadError) {
        return next(
          new ApiError(500, {
            code: ERRORS.SERVER.INTERNAL_ERROR.code,
            message: `Logo upload failed: ${uploadError.message}`,
          })
        );
      }
    }

    const data = await service.createProject(req.user, req.body);

    res.status(201).json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

exports.getProjects = async (req, res, next) => {
  try {
    const result = await service.getProjects(req.user, req.query);

    res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

exports.getAssignedProjects = async (req, res, next) => {
  try {
    const result = await service.getAssignedProjects(req.user, req.query);

    res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

exports.getProjectById = async (req, res, next) => {
  try {
    const data = await service.getProjectById(req.user, req.params.id);

    res.json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

exports.getPendingItems = async (req, res, next) => {
  try {
    const data = await service.getPendingItems(req.user, req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getAssignedClientPendingOverview = async (req, res, next) => {
  try {
    const data = await service.getAssignedClientPendingOverview(req.user, req.query.department);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getClientConversation = async (req, res, next) => {
  try {
    const data = await service.getClientConversation(req.user, req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.createPendingItem = async (req, res, next) => {
  try {
    const data = await service.createPendingItem(req.user, req.params.id, req.body, req.files);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.createPendingItemFollowUp = async (req, res, next) => {
  try {
    const data = await service.createPendingItemFollowUp(
      req.user,
      req.params.id,
      req.params.pendingItemId,
      req.body,
      req.files,
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.updateProject = async (req, res, next) => {
  try {
    req.body = req.body || {};

    if (req.file) {
      if (!req.file.buffer) {
        return next(
          new ApiError(400, {
            code: ERRORS.VALIDATION.INVALID_INPUT.code,
            message: "Uploaded logo file is invalid or empty.",
          })
        );
      }

      try {
        const result = await cloudinary.uploadBuffer(req.file.buffer, {
          folder: "projects",
          resource_type: "image",
        });

        req.body.logo = result.secure_url;
      } catch (uploadError) {
        return next(
          new ApiError(500, {
            code: ERRORS.SERVER.INTERNAL_ERROR.code,
            message: `Logo upload failed: ${uploadError.message}`,
          })
        );
      }
    }

    const data = await service.updateProject(
      req.user,
      req.params.id,
      req.body
    );

    res.json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

exports.updateMonthlyBudget = async (req, res, next) => {
  try {
    const data = await service.updateMonthlyBudget(
      req.user,
      req.params.id,
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.uploadProjectEndScreen = async (req, res, next) => {
  try {
    if (!req.file?.buffer) {
      return next(
        new ApiError(400, {
          code: ERRORS.VALIDATION.INVALID_INPUT.code,
          message: "Choose an end-screen video to upload.",
        })
      );
    }
    if (!req.file.mimetype?.startsWith("video/")) {
      return next(
        new ApiError(400, {
          code: ERRORS.VALIDATION.INVALID_INPUT.code,
          message: "The end-screen file must be a video.",
        })
      );
    }

    await service.assertCanUpdateProjectEndScreen(req.user, req.params.id);

    const result = await cloudinary.uploadBuffer(req.file.buffer, {
      folder: "projects/end-screens",
      resource_type: "video",
    });
    const data = await service.updateProjectEndScreen(
      req.user,
      req.params.id,
      result.secure_url
    );

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.renewProject = async (req, res, next) => {
  try {
    const data = await service.renewProject(
      req.user,
      req.params.id,
      req.body
    );

    res.json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

exports.deleteProject = async (req, res, next) => {
  try {
    const data = await service.deleteProject(req.user, req.params.id);

    res.json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

exports.updateClientPriority = async (req, res, next) => {
  try {
    const data = await service.updateClientPriority(
      req.user,
      req.params.id,
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
