const test = require("node:test");
const assert = require("node:assert/strict");

const prisma = require("../src/config/prisma");
const cloudinary = require("../src/utils/cloudinary");
const service = require("../src/modules/weekly-voice-report/weekly-voice-report.service");

test("3GP weekly voice recordings are accepted and delivered as MP4", async () => {
  const originalUploadBuffer = cloudinary.uploadBuffer;
  const originalGetVideoDeliveryUrl = cloudinary.getVideoDeliveryUrl;
  const originalCreate = prisma.weeklyVoiceReport.create;
  let uploadOptions;
  cloudinary.uploadBuffer = async (_buffer, options) => {
    uploadOptions = options;
    return {
      public_id: "weekly_voice_reports/nico",
      secure_url: "https://res.cloudinary.com/test/video/upload/nico.3gp",
    };
  };
  cloudinary.getVideoDeliveryUrl = (publicId, format) => {
    assert.equal(publicId, "weekly_voice_reports/nico");
    assert.equal(format, "mp4");
    return "https://res.cloudinary.com/test/video/upload/nico.mp4";
  };
  prisma.weeklyVoiceReport.create = async ({ data }) => data;

  try {
    const report = await service.submitReport(
      { id: "manager-1" },
      {
        department: "Marketing",
        clients: "[]",
        weekNumber: "51",
        year: "2026",
        reportType: "VOICE",
      },
      {
        audio: [{
          fieldname: "audio",
          mimetype: "application/octet-stream",
          originalname: "nico.3gp",
          buffer: Buffer.from("recording"),
        }],
      },
    );

    assert.equal(uploadOptions.resource_type, "video");
    assert.equal(report.audioUrl, "https://res.cloudinary.com/test/video/upload/nico.mp4");
    assert.deepEqual(report.audioUrls, [
      "https://res.cloudinary.com/test/video/upload/nico.mp4",
    ]);
  } finally {
    cloudinary.uploadBuffer = originalUploadBuffer;
    cloudinary.getVideoDeliveryUrl = originalGetVideoDeliveryUrl;
    prisma.weeklyVoiceReport.create = originalCreate;
  }
});
