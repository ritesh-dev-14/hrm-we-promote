const Joi = require("joi");

exports.saveShootStatusSchema = Joi.object({
  projectId: Joi.string().uuid().required(),
  statusDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  status: Joi.string().valid("PLANNED", "NOT_PLANNED").required(),
  tentativeShootDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null, ""),
  reason: Joi.string().trim().max(2000).allow(null, ""),
}).unknown(false);
