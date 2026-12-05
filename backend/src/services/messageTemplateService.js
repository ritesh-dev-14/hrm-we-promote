const prisma = require('../config/prisma');
const ApiError = require('../utils/ApiError');
const ERRORS = require('../utils/errors');
const { formatPhoneNumber } = require('./whatsappService');
const dailyReportService = require('../modules/daily-report/daily-report.service');

const getDateKeyInIST = (date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(date));
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
};

/**
 * Generate daily client message with rich Social Media and/or Marketing data.
 *
 * Data sources:
 *  - ProjectMonthlySheet + ProjectMonthlySheetDay  → Social Media content calendar
 *  - Upload (global uploads module, matched by projectName) → upload items & platform
 *  - MarketingReport → ad stats for Marketing dept
 *
 * @param {string} projectId
 * @param {Date}   date
 */
exports.generateDailyClientMessage = async (projectId, date = new Date(), { requireValidPhone = true } = {}) => {
  try {
    // ── 1. Fetch project ───────────────────────────────────────────────────────
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        department: { select: { name: true } },
      },
    });

    if (!project) {
      throw new ApiError(404, {
        code: 'PROJECT_NOT_FOUND',
        message: `Project with ID ${projectId} not found`,
      });
    }

    // ── 2. Date helpers ────────────────────────────────────────────────────────
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    const deptName = (project.department?.name || '').toLowerCase();
    const isSocialMedia = deptName.includes('social media');
    const isMarketing   = deptName.includes('marketing');
    const isSeo = deptName.includes('seo');
    const seoReport = isSeo
      ? await prisma.seoReport.findFirst({
        where: { projectId, clientContactNumber: { not: null } },
        orderBy: { checkDate: 'desc' },
        select: { clientContactNumber: true, checkDate: true },
      })
      : null;
    const clientPhone = isSeo
      ? seoReport?.clientContactNumber || project.phone
      : project.phone;
    const clientPhoneNumber = formatPhoneNumber(clientPhone);
    if (requireValidPhone && !clientPhoneNumber) {
      throw new ApiError(400, {
        code: 'CLIENT_PHONE_MISSING',
        message: `Client phone number is invalid or not configured for project: ${project.projectName}. Received: "${clientPhone || ''}"`,
      });
    }

    // ── 3. Fetch Social Media data ─────────────────────────────────────────────
    let monthlySheetDay = null;
    let todayUploads    = [];
    let socialContentDates = null;
    let socialShootStatus = null;

    if (isSocialMedia) {
      const contentDates = await dailyReportService.getSocialMediaContentDates(
        [{ id: project.id, projectName: project.projectName }],
        date,
      );
      socialContentDates = contentDates.get(project.id);
      const shootStatusDate = new Date(`${getDateKeyInIST(date)}T00:00:00.000Z`);
      socialShootStatus = await prisma.projectShootStatus.findUnique({
        where: {
          projectId_statusDate: {
            projectId,
            statusDate: shootStatusDate,
          },
        },
      });

      // 3a. Today's entry from the Content Calendar (ProjectMonthlySheetDay)
      monthlySheetDay = await prisma.projectMonthlySheetDay.findFirst({
        where: {
          sheet: { projectId },
          date: { gte: startOfDay, lte: endOfDay },
        },
        include: { sheet: true },
      });

      // 3b. Today's Upload records (matched by project name — no FK exists)
      const rawUploads = await prisma.upload.findMany({
        where: {
          uploadDate: { gte: startOfDay, lte: endOfDay },
          projectName: {
            equals: project.projectName,
            mode: 'insensitive',
          },
        },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      });
      todayUploads = rawUploads;
    }

    // ── 4. Fetch Marketing data ────────────────────────────────────────────────
    let marketingReport = null;

    if (isMarketing) {
      marketingReport = await prisma.marketingReport.findFirst({
        where: {
          projectId,
          date: { gte: startOfDay, lte: endOfDay },
        },
      });
    }

    const pendingItems = await prisma.projectPendingItem.findMany({
      where: { projectId },
      select: { dueDate: true, note: true },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });

    // ── 5. Build message ───────────────────────────────────────────────────────
    const messageBody = buildMessage({
      projectName:    project.projectName,
      clientName:     project.clientName || 'Valued Client',
      isMarketing,
      marketingReport,
      isSocialMedia,
      socialContentDates,
      shootStatus: socialShootStatus?.status,
      tentativeShootDate: socialShootStatus?.tentativeShootDate,
      shootStatusReason: socialShootStatus?.reason,
      pendingItems,
      date: isSeo ? seoReport?.checkDate || date : date,
    });

    return {
      messageBody,
      projectId,
      clientPhoneNumber,
      clientPhone: clientPhone || null,
      clientName:     project.clientName || project.projectName,
      departmentType: project.department?.name || 'UNKNOWN',
      templateType:   'DAILY_CLIENT_REPORT',
      // Raw data for logging/debugging
      monthlySheetDay,
      todayUploads,
      marketingReport,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error('Error in generateDailyClientMessage:', error);
    throw new ApiError(500, {
      code: ERRORS.INTERNAL.DATABASE_ERROR.code,
      message: `Failed to generate message for project ${projectId}: ${error.message}`,
    });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Message builder
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the full WhatsApp message string.
 */
function buildMessage({
  clientName,
  isMarketing,
  marketingReport,
  isSocialMedia,
  socialContentDates,
  shootStatus,
  tentativeShootDate,
  shootStatusReason,
  pendingItems,
  date,
}) {
  const divider = '━━━━━━━━━━━━━━━━━━━━';

  const formatNumber = (num) => (num !== null && num !== undefined) ? num.toLocaleString('en-IN') : '0';
  const adSpent = marketingReport?.todayAmountSpend ? formatNumber(marketingReport.todayAmountSpend) : '0';
  const reach = marketingReport?.todayReachObtained ? formatNumber(marketingReport.todayReachObtained) : '0';
  const leads = marketingReport?.leadObtained ? formatNumber(marketingReport.leadObtained) : '0';
  const normalizedShootStatus = String(shootStatus || '').trim().toUpperCase();
  const formattedShootStatus =
    normalizedShootStatus === 'PLANNED'
      ? 'Planned'
      : normalizedShootStatus === 'NOT_PLANNED'
        ? 'Not Planned'
        : 'Not updated';
  const formattedShootDate =
    normalizedShootStatus === 'PLANNED' && tentativeShootDate
      ? new Date(tentativeShootDate).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
      : 'N/A';

  const lastUpdateDate = new Date(date);
  const dateStr = lastUpdateDate.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  let msg = `Hello ${clientName},

Here is your complete daily report from We Promote.

Yesterday add spent: ₹${adSpent}
Reach: ${reach}
Leads Obtained: ${leads}

${divider}

${isSocialMedia ? `📱 SOCIAL MEDIA REPORT

Last Content Uploaded: ${socialContentDates?.lastContentUploaded || 'No content uploaded yet'}
Next Expected Upload Date: ${socialContentDates?.nextExpectedUploadDate || 'Not scheduled'}

🎥 SHOOT STATUS
Status: ${formattedShootStatus}
Tentative Shoot Date: ${formattedShootDate}${normalizedShootStatus === 'NOT_PLANNED' ? `\nReason: ${shootStatusReason || 'Not provided'}` : ''}

${divider}

` : `🌐 SEO REPORT :${dateStr}

${divider}
`}

📌 PENDING FROM YOUR SIDE
${pendingItems.length
    ? pendingItems.map((item) => `• ${new Date(item.dueDate).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    })} — ${item.note}`).join('\n')
    : '• None'}

${divider}

Thank you for choosing We Promote`;

  return msg;
}

/**
 * Format date as "Wed, 19 Aug, 2026"
 */
function formatDate(date) {
  return new Date(date).toLocaleDateString('en-IN', {
    weekday: 'short',
    year:    'numeric',
    month:   'short',
    day:     'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Get messaging-enabled projects (Social Media & Marketing with phone numbers)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Get all projects with client contacts configured for messaging.
 * @returns {Promise<Array>}
 */
exports.getMessagingEnabledProjects = async (managerId = null) => {
  try {
    const projects = await prisma.project.findMany({
      where: {
        AND: [
          {
            OR: [
              { department: { name: { contains: 'social media', mode: 'insensitive' } } },
              { department: { name: { contains: 'marketing', mode: 'insensitive' } } },
              { department: { name: { contains: 'seo', mode: 'insensitive' } } },
            ],
          },
          {
            OR: [
              { phone: { not: null } },
              { seoReports: { some: { clientContactNumber: { not: null } } } },
            ],
          },
          ...(managerId ? [{ assignments: { some: { managerId } } }] : []),
        ],
      },
      include: {
        department: { select: { name: true } },
        assignments: {
          select: {
            managerId: true,
            manager: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    return projects;
  } catch (error) {
    console.error('Error fetching messaging-enabled projects:', error);
    throw error;
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Format message data for storing in database.
 * @param {object} messageData
 * @returns {object}
 */
exports.formatMessageForDatabase = (messageData) => {
  return {
    projectId:         messageData.projectId,
    managerId:         messageData.managerId,
    clientPhoneNumber: messageData.clientPhoneNumber,
    messageContent:    messageData.messageBody,
    templateId:        messageData.templateId || null,
    status:            'PENDING',
    createdAt:         new Date(),
  };
};


// ═══════════════════════════════════════════════════════════════════════════
// PER-DEPARTMENT MESSAGE BUILDERS (used by 11:15 AM daily job)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Build a nice WhatsApp message for an SEO report.
 */
exports.buildSeoReportMessage = ({ projectName, clientName, report, date }) => {
  const divider = '━━━━━━━━━━━━━━━━━━━━━━━━━━━';
  const dateStr = formatDate(date || new Date());

  let msg = '';
  msg += `🌐 *Daily SEO Update*\n`;
  msg += `📋 *Project:* ${projectName}\n`;
  if (clientName) msg += `👤 *Client:* ${clientName}\n`;
  msg += `📅 *Date:* ${dateStr}\n`;
  msg += `${divider}\n\n`;

  if (report && report.hasReport) {
    if (report.keywords && report.keywords.length > 0) {
      msg += `🔍 *Keywords Tracked:*\n`;
      report.keywords.forEach(kw => { msg += `   • ${kw}\n`; });
    }
    if (report.rankingNo !== null && report.rankingNo !== undefined) {
      const rankEmoji = report.rankingNo <= 3 ? '🥇' : report.rankingNo <= 10 ? '📈' : '📊';
      msg += `${rankEmoji} *Current Ranking:* #${report.rankingNo}\n`;
    }
    if (report.checkDate) {
      const checked = new Date(report.checkDate).toLocaleDateString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata'
      });
      msg += `🕐 *Last Checked:* ${checked}\n`;
    }
    if (report.remarks) {
      msg += `📝 *Remarks:* ${report.remarks}\n`;
    }
  } else {
    msg += `📭 No SEO report submitted for today.\n`;
  }

  msg += `\n${divider}\n`;
  msg += `✨ _Working hard to boost your online visibility!_\n`;
  msg += `_— We Promote HRM System_`;

  return msg.trim();
};

/**
 * Build a nice WhatsApp message for a Marketing report.
 */
exports.buildMarketingReportMessage = ({ projectName, clientName, report, date }) => {
  const divider = '━━━━━━━━━━━━━━━━━━━━━━━━━━━';
  const dateStr = formatDate(date || new Date());

  let msg = '';
  msg += `📣 *Daily Marketing Report*\n`;
  msg += `📋 *Project:* ${projectName}\n`;
  if (clientName) msg += `👤 *Client:* ${clientName}\n`;
  msg += `📅 *Date:* ${dateStr}\n`;
  msg += `${divider}\n\n`;

  if (report && report.hasReport) {
    // Ad Status
    if (report.isAdRunning !== null && report.isAdRunning !== undefined) {
      const adEmoji = report.isAdRunning ? '🟢' : '🔴';
      msg += `${adEmoji} *Ad Status:* ${report.isAdRunning ? 'Running' : 'Not Running'}\n`;
      if (!report.isAdRunning && report.reasonNotRunning) {
        msg += `   ↳ Reason: ${report.reasonNotRunning}\n`;
      }
    }
    if (report.typeOfAds) msg += `🎯 *Type of Ads:* ${report.typeOfAds}\n`;
    if (report.areaName)  msg += `📍 *Area:* ${report.areaName}\n`;

    msg += `\n📊 *Today's Performance*\n`;
    if (report.todayReachObtained !== null && report.todayReachObtained !== undefined) {
      msg += `👁️  *Reach:* ${Number(report.todayReachObtained).toLocaleString('en-IN')}\n`;
    }
    if (report.todayAmountSpend !== null && report.todayAmountSpend !== undefined) {
      msg += `💰 *Amount Spent:* ₹${Number(report.todayAmountSpend).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
    }
    if (report.leadObtained !== null && report.leadObtained !== undefined) {
      msg += `🎯 *Leads Obtained:* ${report.leadObtained}\n`;
    }
    const videoLinks = Array.isArray(report.videoLinks)
      ? report.videoLinks
      : report.videoLink
        ? [report.videoLink]
        : [];
    videoLinks.forEach((link, index) => {
      msg += `🔗 *Campaign Link${videoLinks.length > 1 ? ` ${index + 1}` : ''}:* ${link}\n`;
    });
    if (report.campaignStartDate || report.campaignEndDate) {
      const fmt = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' }) : '?';
      msg += `📆 *Campaign Period:* ${fmt(report.campaignStartDate)} – ${fmt(report.campaignEndDate)}\n`;
    }
  } else {
    msg += `📭 No marketing report submitted for today.\n`;
  }

  msg += `\n${divider}\n`;
  msg += `🚀 _Your brand is growing every day!_\n`;
  msg += `_— We Promote HRM System_`;

  return msg.trim();
};

/**
 * Build a nice WhatsApp message for a Social Media project.
 */
exports.buildSocialMediaReportMessage = ({ projectName, clientName, contentCalendar, uploads, date }) => {
  const divider = '━━━━━━━━━━━━━━━━━━━━━━━━━━━';
  const dateStr = formatDate(date || new Date());

  let msg = '';
  msg += `📱 *Daily Social Media Update*\n`;
  msg += `📋 *Project:* ${projectName}\n`;
  if (clientName) msg += `👤 *Client:* ${clientName}\n`;
  msg += `📅 *Date:* ${dateStr}\n`;
  msg += `${divider}\n\n`;

  // Content Calendar
  msg += `📆 *Content Calendar*\n`;
  if (contentCalendar && contentCalendar.hasEntry) {
    const statusEmoji = contentCalendar.uploadStatus === 'APPROVED' ? '✅' : contentCalendar.uploadStatus === 'REJECTED' ? '❌' : '⏳';
    msg += `${statusEmoji} Status: ${contentCalendar.uploadStatus || 'Pending'}\n`;
    if (contentCalendar.contentType) msg += `🎬 Type: ${contentCalendar.contentType}\n`;
    if (contentCalendar.title)       msg += `📝 Title: "${contentCalendar.title}"\n`;
    if (contentCalendar.contentUploadLinks && contentCalendar.contentUploadLinks.length > 0) {
      msg += `🔗 Content: ${contentCalendar.contentUploadLinks[0]}\n`;
    }
    if (contentCalendar.rejectReason) {
      msg += `⚠️ Reject Reason: ${contentCalendar.rejectReason}\n`;
    }
  } else {
    msg += `📭 No content scheduled for today.\n`;
  }

  // Uploads
  msg += `\n📤 *Uploads*\n`;
  if (uploads && uploads.hasUploads) {
    msg += `✅ ${uploads.totalUploads} upload(s) recorded today\n`;
    const allItems = (uploads.records || []).flatMap(r => r.items || []);
    allItems.forEach(item => {
      const platform = item.platform ? ` (${item.platform})` : '';
      msg += `   • ${item.dataType}${platform}\n`;
    });
  } else {
    msg += `⏳ No uploads recorded yet today.\n`;
  }

  msg += `\n${divider}\n`;
  msg += `🌟 _Creating content that connects!_\n`;
  msg += `_— We Promote HRM System_`;

  return msg.trim();
};
