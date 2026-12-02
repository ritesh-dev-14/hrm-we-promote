const Joi = require("joi");

const frequencyValues = [
  "weekly",
  "bi-weekly",
  "monthly",
  "quarterly",
  "yearly",
];

const reasonItemSchema = Joi.object({
  reason: Joi.string().allow("", null),
  date: Joi.date().allow(null),
}).unknown(true);

exports.createProjectSchema = Joi.object({
  projectName: Joi.string().min(3).max(200),
  description: Joi.string().allow("", null),
  departmentId: Joi.string().uuid().required(),
  startDate: Joi.date().required(),
  endDate: Joi.date().greater(Joi.ref("startDate")).required(),
  renewalDate: Joi.date(),
  frequency: Joi.string().valid(...frequencyValues),
  clientName: Joi.string().min(1).max(200),
  monthlyBudget: Joi.number().positive(),
  objective: Joi.string().trim().valid("LEAD", "AWARENESS", "BOTH"),
  area: Joi.string().trim().min(1).max(200),
  fundsAddedBy: Joi.string().trim().valid("CLIENT", "HARSH", "HARSH_SIR"),
  isRunning: Joi.boolean(),
  location: Joi.string().min(1).max(200),
  phone: Joi.string().min(1).max(50),
  fbEmail: Joi.string().email(),
  fbPassword: Joi.string().min(1).max(200),
  instaEmail: Joi.string().email(),
  instaPassword: Joi.string().min(1).max(200),
  projectStartDate: Joi.date(),
  reference: Joi.array().items(Joi.string()).allow(null),
  taste: Joi.array().items(Joi.string()).allow(null),
  instaUsername: Joi.string().allow(null, ""),
  facebookUsername: Joi.string().allow(null, ""),
  linkedinEmail: Joi.string().email(),
  linkedinPassword: Joi.string().min(1).max(200),
  youtubeEmail: Joi.string().email(),
  youtubePassword: Joi.string().min(1).max(200),
  twitterEmail: Joi.string().email(),
  twitterPassword: Joi.string().min(1).max(200),
  logo: Joi.string().uri(),
  reasons: Joi.array().items(reasonItemSchema).allow(null),
  assignTo: Joi.array().items(Joi.string().required()).min(1),
  assignedToId: Joi.string().uuid(),
  // Web Development Department specific fields
  domainName: Joi.string().min(1).max(500).allow(null, ""),
  domainPassword: Joi.string().min(1).max(500).allow(null, ""),
  clientEmail: Joi.string().email().allow(null, ""),
  clientEmailPassword: Joi.string().min(1).max(500).allow(null, ""),
  requirements: Joi.string().allow(null, ""),
  // SEO Department specific fields
  seoName: Joi.string().min(1).max(200).allow(null, ""),
  seoContact: Joi.string().min(1).max(100).allow(null, ""),
  seoEmail: Joi.string().email().allow(null, ""),
  seoPassword: Joi.string().min(1).max(200).allow(null, ""),
  // Client classification
  clientPriority: Joi.string().valid("P1", "P2", "P3", "P4").allow(null, ""),
}).unknown(false);

exports.updateProjectSchema = Joi.object({
  projectName: Joi.string().min(3).max(200),
  description: Joi.string().allow("", null),
  departmentId: Joi.string().uuid(),
  monthlyBudget: Joi.number().positive(),
  objective: Joi.string().trim().valid("LEAD", "AWARENESS", "BOTH"),
  area: Joi.string().trim().min(1).max(200),
  fundsAddedBy: Joi.string().trim().valid("CLIENT", "HARSH", "HARSH_SIR"),
  isRunning: Joi.boolean(),
  startDate: Joi.date(),
  endDate: Joi.date().when("startDate", {
    is: Joi.exist(),
    then: Joi.date().greater(Joi.ref("startDate")),
  }),
  renewalDate: Joi.date().allow(null),
  frequency: Joi.string().valid(...frequencyValues).allow(null),
  clientName: Joi.string().min(1).max(200).allow(null, ""),
  location: Joi.string().min(1).max(200).allow(null),
  phone: Joi.string().min(1).max(50).allow(null, ""),
  fbEmail: Joi.string().email().allow(null),
  fbPassword: Joi.string().min(1).max(200).allow(null),
  instaEmail: Joi.string().email().allow(null),
  instaPassword: Joi.string().min(1).max(200).allow(null),
  projectStartDate: Joi.date().allow(null),
  reference: Joi.array().items(Joi.string()).allow(null),
  taste: Joi.array().items(Joi.string()).allow(null),
  instaUsername: Joi.string().allow(null, ""),
  facebookUsername: Joi.string().allow(null, ""),
  linkedinEmail: Joi.string().email().allow(null),
  linkedinPassword: Joi.string().min(1).max(200).allow(null),
  youtubeEmail: Joi.string().email().allow(null),
  youtubePassword: Joi.string().min(1).max(200).allow(null),
  twitterEmail: Joi.string().email().allow(null),
  twitterPassword: Joi.string().min(1).max(200).allow(null),
  logo: Joi.string().uri().allow(null),
  reasons: Joi.array().items(reasonItemSchema).allow(null),
  assignTo: Joi.array().items(Joi.string().required()).min(1),
  assignedToId: Joi.string().uuid(),
  // Web Development Department specific fields
  domainName: Joi.string().min(1).max(500).allow(null, ""),
  domainPassword: Joi.string().min(1).max(500).allow(null, ""),
  clientEmail: Joi.string().email().allow(null, ""),
  clientEmailPassword: Joi.string().min(1).max(500).allow(null, ""),
  requirements: Joi.string().allow(null, ""),
  status: Joi.string().valid("ONGOING", "SUBMITTED", "VERIFIED", "PAUSED"),
  // SEO Department specific fields
  seoName: Joi.string().min(1).max(200).allow(null, ""),
  seoContact: Joi.string().min(1).max(100).allow(null, ""),
  seoEmail: Joi.string().email().allow(null, ""),
  seoPassword: Joi.string().min(1).max(200).allow(null, ""),
  // Client classification
  clientPriority: Joi.string().valid("P1", "P2", "P3", "P4").allow(null, ""),
}).unknown(false);

exports.updateProjectLogoSchema = Joi.object({
  logo: Joi.string().uri().allow(null),
}).unknown(false);

exports.updateMonthlyBudgetSchema = Joi.object({
  month: Joi.number().integer().min(1).max(12).required(),
  year: Joi.number().integer().min(2000).max(9999).required(),
  amount: Joi.number().min(0).required(),
}).unknown(false);

exports.renewProjectSchema = Joi.object({
  renewalDate: Joi.date().required(),
}).unknown(false);
