const service = require("./seo-report.service");

exports.createSeoReport = async (req, res, next) => {
  try {
    const data = await service.createSeoReport(req.user, req.body, req.file);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.createUnableSubmission = async (req, res, next) => {
  try {
    const data = await service.createUnableSubmission(req.user, req.body, req.file);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getUnableSubmissions = async (req, res, next) => {
  try {
    const data = await service.getUnableSubmissions(req.user, req.query.projectId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.updateSeoReport = async (req, res, next) => {
  try {
    const data = await service.updateSeoReport(req.user, req.params.id, req.body, req.file);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getSeoReports = async (req, res, next) => {
  try {
    const { projectId } = req.query;
    if (!projectId) {
      return res.status(400).json({
        success: false,
        message: "projectId query param is required.",
      });
    }
    const data = await service.getSeoReports(req.user, projectId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getSeoUploads = async (req, res, next) => {
  try {
    const data = await service.getSeoUploads(req.user);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getSubmittedProjectIds = async (req, res, next) => {
  try {
    const data = await service.getSubmittedProjectIds(req.user, req.query);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getSeoCalendar = async (req, res, next) => {
  try {
    const data = await service.getSeoCalendar(req.user, req.query);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.saveSeoCalendar = async (req, res, next) => {
  try {
    const data = await service.saveSeoCalendar(req.user, req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.deleteSeoCalendarEntry = async (req, res, next) => {
  try {
    const data = await service.deleteSeoCalendarEntry(req.user, req.params.entryId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getSeoReportById = async (req, res, next) => {
  try {
    const data = await service.getSeoReportById(req.user, req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.deleteSeoReport = async (req, res, next) => {
  try {
    const data = await service.deleteSeoReport(req.user, req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
