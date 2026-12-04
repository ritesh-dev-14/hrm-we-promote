const Joi = require("joi");

exports.saveMetaAdsMonthlyPlanSchema = Joi.object({
  year: Joi.number().integer().min(2000).max(9999).required(),
  month: Joi.number().integer().min(1).max(12).required(),
  amount: Joi.number().min(0).required(),
  area: Joi.string().trim().min(1).max(200).required(),
  objective: Joi.string().valid("LEAD", "AWARENESS", "BOTH").required(),
}).unknown(false);
