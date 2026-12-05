const service = require("./shoot-status.service");

exports.getShootStatuses = async (req, res, next) => {
  try {
    const data = await service.getShootStatuses(req.query.date);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

exports.saveShootStatus = async (req, res, next) => {
  try {
    const data = await service.saveShootStatus(req.body);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
