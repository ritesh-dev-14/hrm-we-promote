const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const dailyReportService = require('../src/modules/daily-report/daily-report.service');
const { buildClientMessagePreviews } = require('../src/modules/whatsapp-message/whatsapp-message.controller');

test('carries forward the latest SEO report and sheet link when no report is submitted today', async () => {
  const originalGetDailyReport = dailyReportService.getDailyReport;
  const originalFindSubmittedMarketingReports = prisma.marketingReport.findMany;
  const originalFindSeoReports = prisma.seoReport.findMany;
  const originalFindShootStatuses = prisma.projectShootStatus.findMany;
  const originalFindPendingItems = prisma.projectPendingItem.findMany;
  const sheetUrl = 'https://docs.google.com/spreadsheets/d/example/edit';
  const olderSheetUrl = 'https://docs.google.com/spreadsheets/d/older/edit';
  let seoReportQuery;
  const seoEntry = {
    projectId: 'seo-project-1',
    projectName: 'Inne Lifts',
    clientName: 'Inne Lifts',
    clientContactNumber: '+911234567890',
    department: 'SEO',
    managers: ['Manager'],
    report: {
      hasReport: false,
      keywords: [],
      rankingNo: null,
      checkDate: null,
      sheetUrl: null,
    },
  };

  dailyReportService.getDailyReport = async (_user, filters) => (
    filters.department === 'all'
      ? { seo: [seoEntry], marketing: [], socialMedia: [] }
      : { marketing: [] }
  );
  prisma.marketingReport.findMany = async () => [];
  prisma.seoReport.findMany = async (query) => {
    seoReportQuery = query;
    return [{
      id: 'seo-report-1',
      projectId: 'seo-project-1',
      keywords: ['Elevator Company in Chandigarh'],
      rankingNo: 7,
      checkDate: new Date('2026-12-16T00:00:00.000Z'),
      sheetUrl,
      clientContactNumber: '+911234567890',
      manager: { name: 'Manager' },
    }, {
      id: 'seo-report-older',
      projectId: 'seo-project-1',
      keywords: ['Older keyword'],
      rankingNo: 9,
      checkDate: new Date('2026-12-15T00:00:00.000Z'),
      sheetUrl: olderSheetUrl,
      clientContactNumber: '+911234567890',
      manager: { name: 'Manager' },
    }];
  };
  prisma.projectShootStatus.findMany = async () => [];
  prisma.projectPendingItem.findMany = async () => [];

  try {
    const [preview] = await buildClientMessagePreviews({ id: 'admin-1', role: 'ADMIN' });

    assert.deepEqual(seoReportQuery.where.projectId.in, ['seo-project-1']);
    assert.ok(seoReportQuery.where.checkDate.lte instanceof Date);
    assert.deepEqual(seoReportQuery.orderBy, [{ checkDate: 'desc' }, { createdAt: 'desc' }]);
    assert.equal(preview.seoReports[0].hasReport, true);
    assert.equal(preview.seoReports[0].checkDate.toISOString(), '2026-12-16T00:00:00.000Z');
    assert.deepEqual(preview.seoReports[0].keywords, ['Elevator Company in Chandigarh']);
    assert.equal(preview.seoReports[0].rankingNo, 7);
    assert.equal(preview.seoReports[0].sheetUrl, sheetUrl);
    assert.ok(preview.messageBody.includes(`Sheet link: ${sheetUrl}`));
    assert.ok(!preview.messageBody.includes(olderSheetUrl));
    assert.ok(preview.templateParameters[7].includes(`Sheet link: ${sheetUrl}`));
    assert.ok(preview.messageBody.includes('SEO REPORT : 16 December 2026'));
  } finally {
    dailyReportService.getDailyReport = originalGetDailyReport;
    prisma.marketingReport.findMany = originalFindSubmittedMarketingReports;
    prisma.seoReport.findMany = originalFindSeoReports;
    prisma.projectShootStatus.findMany = originalFindShootStatuses;
    prisma.projectPendingItem.findMany = originalFindPendingItems;
  }
});
