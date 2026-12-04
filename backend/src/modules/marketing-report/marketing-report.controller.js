const service = require("./marketing-report.service");

exports.createMarketingReport = async (req, res, next) => {
  try {
    const data = await service.createMarketingReport(req.user, req.body, req.file);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getMarketingReports = async (req, res, next) => {
  try {
    const { projectId } = req.query;
    if (!projectId) {
      return res.status(400).json({
        success: false,
        message: "projectId query param is required.",
      });
    }
    const data = await service.getMarketingReports(req.user, projectId);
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

exports.getSubmissionDetails = async (req, res, next) => {
  try {
    const data = await service.getSubmissionDetails(req.user, req.query);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getPendingMarketingReportCount = async (req, res, next) => {
  try {
    const count = await service.getPendingMarketingReportCount(req.user, req.query);
    res.json({ success: true, data: { count } });
  } catch (err) {
    next(err);
  }
};

exports.getMetaAdsMonthlyPlans = async (req, res, next) => {
  try {
    const data = await service.getMetaAdsMonthlyPlans(req.user, req.query);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.saveMetaAdsMonthlyPlan = async (req, res, next) => {
  try {
    const data = await service.saveMetaAdsMonthlyPlan(
      req.user,
      req.params.projectId,
      req.body,
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getMetaAdsReportUploads = async (req, res, next) => {
  try {
    const data = await service.getMetaAdsReportUploads(req.user);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.createCampaignReport = async (req, res, next) => {
  try {
    const data = await service.createMarketingReport(req.user, {
      ...req.body,
      campaignId: req.params.campaignId,
    }, req.file);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getCampaignReports = async (req, res, next) => {
  try {
    const data = await service.getCampaignReports(req.user, req.params.campaignId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getMarketingReportById = async (req, res, next) => {
  try {
    const data = await service.getMarketingReportById(req.user, req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.updateMarketingReport = async (req, res, next) => {
  try {
    const data = await service.updateMarketingReport(req.user, req.params.id, req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.reviewMarketingReport = async (req, res, next) => {
  try {
    const data = await service.reviewMarketingReport(req.user, req.params.id, req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.deleteMarketingReport = async (req, res, next) => {
  try {
    const data = await service.deleteMarketingReport(req.user, req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
