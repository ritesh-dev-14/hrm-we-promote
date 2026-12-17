const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const dailyReportService = require('../src/modules/daily-report/daily-report.service');
const { buildClientMessagePreviews } = require('../src/modules/whatsapp-message/whatsapp-message.controller');

test('includes the manager-entered SEO sheet link in client message previews and send parameters', async () => {
  const originalGetDailyReport = dailyReportService.getDailyReport;
  const originalFindSubmittedMarketingReports = prisma.marketingReport.findMany;
  const originalFindShootStatuses = prisma.projectShootStatus.findMany;
  const originalFindPendingItems = prisma.projectPendingItem.findMany;
  const sheetUrl = 'https://docs.google.com/spreadsheets/d/example/edit';
  const seoEntry = {
    projectId: 'seo-project-1',
    projectName: 'Inne Lifts',
    clientName: 'Inne Lifts',
    clientContactNumber: '+911234567890',
    department: 'SEO',
    managers: ['Manager'],
    report: {
      hasReport: true,
      keywords: ['Elevator Company in Chandigarh'],
      rankingNo: 7,
      checkDate: new Date('2026-12-17T00:00:00.000Z'),
      sheetUrl,
    },
  };

  dailyReportService.getDailyReport = async (_user, filters) => (
    filters.department === 'all'
      ? { seo: [seoEntry], marketing: [], socialMedia: [] }
      : { marketing: [] }
  );
  prisma.marketingReport.findMany = async () => [];
  prisma.projectShootStatus.findMany = async () => [];
  prisma.projectPendingItem.findMany = async () => [];

  try {
    const [preview] = await buildClientMessagePreviews({ id: 'admin-1', role: 'ADMIN' });

    assert.equal(preview.seoReports[0].sheetUrl, sheetUrl);
    assert.ok(preview.messageBody.includes(`Sheet link: ${sheetUrl}`));
    assert.ok(preview.templateParameters[7].includes(`Sheet link: ${sheetUrl}`));
  } finally {
    dailyReportService.getDailyReport = originalGetDailyReport;
    prisma.marketingReport.findMany = originalFindSubmittedMarketingReports;
    prisma.projectShootStatus.findMany = originalFindShootStatuses;
    prisma.projectPendingItem.findMany = originalFindPendingItems;
  }
});
