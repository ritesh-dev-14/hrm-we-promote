const messageLoggingService = require('../../services/messageLoggingService');
const messageTemplateService = require('../../services/messageTemplateService');
const whatsappService = require('../../services/whatsappService');
const dailyMessagingJob = require('../../jobs/dailyClientMessagesJob');
const ApiError = require('../../utils/ApiError');
const ERRORS = require('../../utils/errors');
const prisma = require('../../config/prisma');
const dailyReportService = require('../daily-report/daily-report.service');

const clientMessagePreviewCache = new Map();
const CLIENT_MESSAGE_PREVIEW_CACHE_MS = 30 * 1000;

const normalizePhoneKey = (phone) => {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('91') && [12, 13].includes(digits.length)) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  return digits;
};
exports.normalizePhoneKey = normalizePhoneKey;

const getDateKeyInIST = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(date));
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
};

const shiftDateKey = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const formatDateKeyInIST = (dateKey) => new Date(`${dateKey}T12:00:00Z`).toLocaleDateString('en-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});
exports.formatDateKeyInIST = formatDateKeyInIST;

async function getSubmittedMarketingReports(dateKey, user) {
  const startOfDay = new Date(`${dateKey}T00:00:00+05:30`);
  const endOfDay = new Date(startOfDay.getTime() + 86400000 - 1);
  const reports = await prisma.marketingReport.findMany({
    where: {
      date: { gte: startOfDay, lte: endOfDay },
      ...(user.role === 'MANAGER'
        ? { project: { assignments: { some: { managerId: user.id } } } }
        : {}),
    },
    include: {
      manager: { select: { id: true, name: true } },
      project: {
        select: {
          id: true,
          projectName: true,
          clientName: true,
          phone: true,
          department: { select: { name: true } },
          assignments: { select: { manager: { select: { name: true } } } },
        },
      },
    },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  });

  const latestReportsByProject = new Map();
  for (const report of reports) {
    if (latestReportsByProject.has(report.projectId)) continue;
    latestReportsByProject.set(report.projectId, {
      projectId: report.project.id,
      projectName: report.project.projectName,
      clientName: report.clientName || report.project.clientName || null,
      clientContactNumber: report.clientContactNumber || report.project.phone || null,
      department: 'Marketing',
      managers: (report.project.assignments || []).map((assignment) => assignment.manager?.name).filter(Boolean),
      report: {
        hasReport: true,
        reportId: report.id,
        isAdRunning: report.isAdRunning,
        typeOfAds: report.typeOfAds,
        areaName: report.areaName,
        todayReachObtained: report.todayReachObtained,
        todayAmountSpend: report.todayAmountSpend,
        leadObtained: report.leadObtained,
        videoLink: report.videoLink,
        reasonNotRunning: report.reasonNotRunning,
        clientName: report.clientName,
        clientContactNumber: report.clientContactNumber,
        submittedBy: report.manager?.name || null,
      },
    });
  }
  return [...latestReportsByProject.values()];
}

function getCombinedReportTemplateParameters(group, date) {
  const marketingReports = group.marketing.filter((entry) => entry.report.hasReport);
  const totalSpend = marketingReports.reduce((sum, entry) => sum + Number(entry.report.todayAmountSpend || 0), 0);
  const totalReach = marketingReports.reduce((sum, entry) => sum + Number(entry.report.todayReachObtained || 0), 0);
  const totalLeads = marketingReports.reduce((sum, entry) => sum + Number(entry.report.leadObtained || 0), 0);
  const reportDate = new Date(date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const clientName = group.projects.find((project) => project.clientName)?.clientName ||
    group.projects[0]?.projectName || 'Client';
  const seoReports = group.seo;
  const seoProjects = seoReports.map((entry) => (
    entry.report.hasReport ? entry.projectName : `${entry.projectName} (no report submitted)`
  ));
  const seoKeywords = seoReports.map((entry) => (
    entry.report.hasReport && entry.report.keywords?.length
      ? entry.report.keywords.join(', ')
      : 'Not reported'
  ));
  const rankings = seoReports.map((entry) => (
    [
      entry.report.hasReport && entry.report.rankingNo != null
        ? String(entry.report.rankingNo)
        : 'N/A',
      `Sheet link: ${entry.report.hasReport && entry.report.sheetUrl
        ? entry.report.sheetUrl
        : 'Not available'}`,
    ].join('\n')
  ));
  const seoReportDates = seoReports.map((entry) => (
    entry.report.checkDate
      ? formatDateKeyInIST(getDateKeyInIST(entry.report.checkDate))
      : reportDate
  ));
  const pendingTasks = formatPendingItems(group.pendingItems);
  const socialMediaReport = group.socialMediaReports[0];

  return [
    clientName,
    totalSpend.toFixed(2),
    String(totalReach),
    String(totalLeads),
    seoReportDates.join('\n') || reportDate,
    seoProjects.join('\nProject: ') || 'Not available',
    seoKeywords.join('\nKeywords: ') || 'Not available',
    rankings.join('\n#') || 'N/A',
    socialMediaReport?.lastContentUploaded || 'No content uploaded yet',
    socialMediaReport?.nextExpectedUploadDate || 'Not scheduled',
    pendingTasks.length ? pendingTasks.join('\n') : '• None',
  ];
}

async function getLatestSeoReports(entries, dateKey) {
  const projectIds = [...new Set(entries.map((entry) => entry.projectId).filter(Boolean))];
  if (!projectIds.length) return entries;

  const endOfDate = new Date(`${dateKey}T23:59:59.999+05:30`);
  const reports = await prisma.seoReport.findMany({
    where: {
      projectId: { in: projectIds },
      checkDate: { lte: endOfDate },
    },
    select: {
      id: true,
      projectId: true,
      keywords: true,
      rankingNo: true,
      checkDate: true,
      sheetUrl: true,
      clientContactNumber: true,
      manager: { select: { name: true } },
    },
    orderBy: [{ checkDate: 'desc' }, { createdAt: 'desc' }],
  });

  const latestReportByProject = new Map();
  reports.forEach((report) => {
    if (!latestReportByProject.has(report.projectId)) {
      latestReportByProject.set(report.projectId, report);
    }
  });

  return entries.map((entry) => {
    const latestReport = latestReportByProject.get(entry.projectId);
    if (!latestReport) return entry;

    return {
      ...entry,
      clientContactNumber: latestReport.clientContactNumber || entry.clientContactNumber,
      report: {
        ...entry.report,
        hasReport: true,
        reportId: latestReport.id,
        keywords: latestReport.keywords || [],
        rankingNo: latestReport.rankingNo,
        sheetUrl: latestReport.sheetUrl,
        checkDate: latestReport.checkDate,
        clientContactNumber: latestReport.clientContactNumber || null,
        submittedBy: latestReport.manager?.name || null,
      },
    };
  });
}

function formatPendingItems(items) {
  return [...new Map(items.map((item) => [
    `${item.dueDate.toISOString().slice(0, 10)}:${item.note.trim()}`,
    `• ${new Date(item.dueDate).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    })} — ${item.note.trim()}`,
  ])).values()];
}

function groupPendingItemsByDepartment(projects, pendingItemsByProject, departmentByProject) {
  const groupedItems = {
    seo: [],
    marketing: [],
    socialMedia: [],
  };
  projects.forEach((project) => {
    const department = departmentByProject.get(project.id);
    if (department && groupedItems[department]) {
      groupedItems[department].push(...(pendingItemsByProject.get(project.id) || []));
    }
  });
  return groupedItems;
}
exports.groupPendingItemsByDepartment = groupPendingItemsByDepartment;

const getGroupClientName = (group) =>
  group.projects.find((project) => project.clientName)?.clientName ||
  group.projects[0]?.projectName || 'Client';

function paginateMessageGroups(groups, { page, limit, search = '' }) {
  const searchTerm = search.trim().toLowerCase();
  const filteredGroups = groups
    .filter((group) => {
      if (!searchTerm) return true;
      const searchableValues = [
        group.clientPhone,
        ...group.projects.flatMap((project) => [project.projectName, project.clientName]),
        ...group.managerNames,
        ...[...group.seo, ...group.marketing, ...group.socialMedia].map((entry) => entry.department),
      ];
      return searchableValues.some((value) =>
        String(value || '').toLowerCase().includes(searchTerm)
      );
    })
    .sort((left, right) =>
      getGroupClientName(left).localeCompare(getGroupClientName(right)) ||
      left.groupId.localeCompare(right.groupId)
    );
  const total = filteredGroups.length;
  const totalPages = Math.ceil(total / limit);
  const currentPage = totalPages ? Math.min(page, totalPages) : 1;
  const start = (currentPage - 1) * limit;

  return {
    groups: filteredGroups.slice(start, start + limit),
    pagination: { page: currentPage, limit, total, totalPages },
  };
}
exports.paginateMessageGroups = paginateMessageGroups;

function formatCombinedClientMessage(templateParameters) {
  const template = [
    'Hello {{1}},',
    '',
    'Here is your complete daily report from We Promote.',
    '',
    'Yesterday add spent: ₹{{2}}',
    'Reach: {{3}}',
    'Leads Obtained: {{4}}',
    '',
    '━━━━━━━━━━━━━━━━━━━━',
    '',
    '🌐 SEO REPORT : {{5}}',
    '',
    'Project: {{6}}',
    'Keywords: {{7}}',
    'Ranking: #{{8}}',
    '',
    '━━━━━━━━━━━━━━━━━━━━',
    '',
    '📱 SOCIAL MEDIA REPORT',
    '',
    'Last Content Uploaded: {{9}}',
    'Next Expected Upload Date: {{10}}',
    '━━━━━━━━━━━━━━━━━━━━',
    '',
    '📌 PENDING FROM YOUR SIDE',
    '{{11}}',
    '',
    '━━━━━━━━━━━━━━━━━━━━',
    '',
    'Thank you for choosing We Promote',
  ].join('\n');

  return template.replace(/\{\{(\d+)\}\}/g, (_, index) => templateParameters[Number(index) - 1]);
}

/**
 * GET /api/whatsapp-messages/previews
 * Generate one client-ready message per normalized client phone number.
 */
exports.getMessagePreviews = async (req, res, next) => {
  try {
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 12 : Number(req.query.limit);
    const search = String(req.query.search || '').trim();
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) {
      throw new ApiError(400, 'Page must be a positive whole number.');
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      throw new ApiError(400, 'Page size must be between 1 and 50.');
    }
    if (search.length > 100) {
      throw new ApiError(400, 'Search must be 100 characters or fewer.');
    }
    const result = await exports.buildClientMessagePreviews(req.user, {
      page,
      limit,
      search,
      refresh: String(req.query.refresh || '') === '1',
    });
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

exports.buildClientMessagePreviews = async (user, options = null) => {
    const cacheOptions = options || {};
    const cacheKey = [
      getDateKeyInIST(),
      cacheOptions.page || 1,
      cacheOptions.limit || 12,
      String(cacheOptions.search || '').trim().toLowerCase(),
    ].join(':');
    if (!cacheOptions.refresh) {
      const cached = clientMessagePreviewCache.get(cacheKey);
      if (cached && Date.now() - cached.createdAt < CLIENT_MESSAGE_PREVIEW_CACHE_MS) {
        return cached.result;
      }
    }

    const today = getDateKeyInIST();
    const yesterday = shiftDateKey(today, -1);
    const reportUser = { ...user, role: 'ADMIN' };
    const [report, yesterdayMarketingReport, submittedMarketingReports] = await Promise.all([
      dailyReportService.getDailyReport(reportUser, { date: today, department: 'all' }),
      dailyReportService.getDailyReport(reportUser, { date: yesterday, department: 'marketing' }),
      getSubmittedMarketingReports(yesterday, reportUser),
    ]);
    report.seo = await getLatestSeoReports(report.seo, today);
    const marketingByProjectId = new Map(
      yesterdayMarketingReport.marketing.map((entry) => [entry.projectId, entry])
    );
    submittedMarketingReports.forEach((entry) => marketingByProjectId.set(entry.projectId, entry));
    report.marketing = [...marketingByProjectId.values()];

    const groups = new Map();
    for (const [department, entries] of [
      ['seo', report.seo],
      ['marketing', report.marketing],
      ['socialMedia', report.socialMedia],
    ]) {
      for (const entry of entries) {
        const phone = entry.clientContactNumber || entry.report?.clientContactNumber || null;
        const phoneKey = normalizePhoneKey(phone);
        const groupId = phoneKey ? `phone:${phoneKey}` : `project:${entry.projectId}`;
        if (!groups.has(groupId)) {
          groups.set(groupId, {
            groupId,
            clientPhone: phone,
            isClientPhoneValid: Boolean(whatsappService.formatPhoneNumber(phone)),
            projects: [],
            pendingItems: [],
            managerNames: new Set(),
            seo: [],
            marketing: [],
            socialMedia: [],
            pendingItemDepartments: new Map(),
          });
        }
        const group = groups.get(groupId);
        const isPhoneValid = Boolean(whatsappService.formatPhoneNumber(phone));
        if (isPhoneValid && !group.isClientPhoneValid) {
          group.clientPhone = phone;
          group.isClientPhoneValid = true;
        } else if (!group.clientPhone && phone) {
          group.clientPhone = phone;
        }
        if (!group.projects.some((project) => project.id === entry.projectId)) {
          group.projects.push({
            id: entry.projectId,
            projectName: entry.projectName,
            clientName: entry.clientName || entry.report?.clientName || null,
          });
        }
        entry.managers.forEach((manager) => group.managerNames.add(manager));
        group[department].push(entry);
        group.pendingItemDepartments.set(entry.projectId, department);
      }
    }

    let grouped = [...groups.values()];
    let pagination = null;
    if (options) {
      const pagedGroups = paginateMessageGroups(grouped, options);
      grouped = pagedGroups.groups;
      pagination = pagedGroups.pagination;
    }

    const pageSocialProjects = [];
    const pageSocialProjectIds = new Set();
    grouped.forEach((group) => {
      group.socialMedia.forEach((entry) => {
        if (!pageSocialProjectIds.has(entry.projectId)) {
          pageSocialProjectIds.add(entry.projectId);
          pageSocialProjects.push({
            id: entry.projectId,
            projectName: entry.projectName,
          });
        }
      });
    });

    const shootStatusDate = new Date(`${today}T00:00:00.000Z`);
    const [pageShootStatusEntries, pageContentDates] = await Promise.all([
      pageSocialProjects.length
        ? prisma.projectShootStatus.findMany({
          where: {
            projectId: { in: pageSocialProjects.map((project) => project.id) },
            statusDate: shootStatusDate,
          },
        })
        : Promise.resolve([]),
      pageSocialProjects.length
        ? dailyReportService.getSocialMediaContentDates(pageSocialProjects, today)
        : Promise.resolve(new Map()),
    ]);
    const shootInfoByProjectId = new Map(
      pageShootStatusEntries.map((entry) => [entry.projectId, entry])
    );

    grouped.forEach((group) => {
      group.socialMediaReports = group.socialMedia.map((socialMediaEntry) => {
        const dates = pageContentDates.get(socialMediaEntry.projectId);
        const shootInfo = shootInfoByProjectId.get(socialMediaEntry.projectId);
        return {
          projectName: socialMediaEntry.projectName,
          lastContentUploaded: dates?.lastContentUploaded || 'No content uploaded yet',
          nextExpectedUploadDate: dates?.nextExpectedUploadDate || 'Not scheduled',
          shootStatus: shootInfo?.status || null,
          tentativeShootDate: shootInfo?.tentativeShootDate || null,
          shootStatusReason: shootInfo?.reason || null,
          contentCalendar: {
            ...socialMediaEntry.contentCalendar,
            lastContentUploaded: dates?.lastContentUploaded || 'No content uploaded yet',
            nextExpectedUploadDate: dates?.nextExpectedUploadDate || 'Not scheduled',
          },
          uploads: socialMediaEntry.uploads || { records: [] },
        };
      });
      group.socialMediaReports.sort((left, right) => {
        const leftDate = Date.parse(left.lastContentUploaded);
        const rightDate = Date.parse(right.lastContentUploaded);
        const leftTimestamp = Number.isNaN(leftDate) ? 0 : leftDate;
        const rightTimestamp = Number.isNaN(rightDate) ? 0 : rightDate;
        return rightTimestamp - leftTimestamp;
      });
    });
    const allProjectIds = [...new Set(grouped.flatMap((group) => group.projects.map((project) => project.id)))];
    const pendingItems = allProjectIds.length
      ? await prisma.projectPendingItem.findMany({
        where: { projectId: { in: allProjectIds } },
        select: { projectId: true, dueDate: true, note: true },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      })
      : [];
    const pendingItemsByProject = new Map();
    pendingItems.forEach((item) => {
      const items = pendingItemsByProject.get(item.projectId) || [];
      items.push(item);
      pendingItemsByProject.set(item.projectId, items);
    });
    const previews = grouped.map((group) => {
      group.pendingItemsByDepartment = groupPendingItemsByDepartment(
        group.projects,
        pendingItemsByProject,
        group.pendingItemDepartments,
      );
      group.pendingItems = Object.values(group.pendingItemsByDepartment).flat();
      const reportEntries = [...group.seo, ...group.marketing, ...group.socialMedia];
      const templateParameters = getCombinedReportTemplateParameters(group, today);
      return {
        groupId: group.groupId,
        projectIds: [...new Set(group.projects.map((project) => project.id))],
        projectNames: [...new Set(group.projects.map((project) => project.projectName))],
        clientName: getGroupClientName(group),
        clientPhone: group.clientPhone ? String(group.clientPhone).replace(/\s+/g, '') : null,
        isClientPhoneValid: group.isClientPhoneValid,
        departmentNames: [...new Set(reportEntries.map((entry) => entry.department))],
        managerNames: [...group.managerNames],
        projects: group.projects,
        seoReports: group.seo.map((entry) => ({
          projectName: entry.projectName,
          hasReport: entry.report.hasReport,
          keywords: entry.report.keywords || [],
          rankingNo: entry.report.rankingNo,
          checkDate: entry.report.checkDate,
          sheetUrl: entry.report.sheetUrl,
        })),
        socialMediaReports: group.socialMediaReports.map(({
          projectName,
          lastContentUploaded,
          nextExpectedUploadDate,
          shootStatus,
          tentativeShootDate,
          shootStatusReason,
        }) => ({
          projectName,
          lastContentUploaded,
          nextExpectedUploadDate,
          shootStatus,
          tentativeShootDate,
          shootStatusReason,
        })),
        pendingItemsByDepartment: Object.fromEntries(
          Object.entries(group.pendingItemsByDepartment).map(([department, items]) => [
            department,
            formatPendingItems(items),
          ]),
        ),
        metaAdsReportDate: formatDateKeyInIST(yesterday),
        templateParameters,
        messageBody: formatCombinedClientMessage(templateParameters),
      };
    });
    const result = pagination ? { data: previews, pagination } : previews;
    if (!cacheOptions.refresh) {
      clientMessagePreviewCache.set(cacheKey, { createdAt: Date.now(), result });
    }
    if (clientMessagePreviewCache.size > 200) {
      const oldestKey = clientMessagePreviewCache.keys().next().value;
      clientMessagePreviewCache.delete(oldestKey);
    }
    return result;
};

/**
 * GET /api/whatsapp-messages
 * Fetch messages with filters and pagination
 */
exports.getMessages = async (req, res, next) => {
  try {
    const { projectId, dateFrom, dateTo, status, managerId, limit = 50, offset = 0 } = req.query;
    const user = req.user;

    // Validate pagination
    const pageLimit = Math.min(parseInt(limit) || 50, 200); // Max 200 per page
    const pageOffset = Math.max(parseInt(offset) || 0, 0);

    // Validate date range
    if (dateFrom && dateTo) {
      const from = new Date(dateFrom);
      const to = new Date(dateTo);
      if (from > to) {
        throw new ApiError(400, {
          code: 'INVALID_DATE_RANGE',
          message: 'dateFrom must be before or equal to dateTo',
        });
      }
    }

    // Build filters
    const filters = {
      projectId,
      dateFrom,
      dateTo,
      status,
      managerId,
      userId: user.id,
      userRole: user.role,
    };

    // Fetch messages
    const result = await messageLoggingService.getMessages(
      filters,
      pageLimit,
      pageOffset
    );

    // Format response
    const messages = result.messages.map(msg => ({
      id: msg.id,
      projectId: msg.projectId,
      projectName: msg.project.projectName,
      clientName: msg.project.clientName || msg.project.projectName,
      clientPhone: msg.clientPhoneNumber,
      managerName: msg.manager.name,
      messagePreview: msg.messageContent.substring(0, 100) + '...',
      status: msg.status,
      sentAt: msg.sentAt,
      deliveredAt: msg.deliveredAt,
      createdAt: msg.createdAt,
    }));

    res.status(200).json({
      success: true,
      data: messages,
      pagination: {
        total: result.total,
        limit: pageLimit,
        offset: pageOffset,
        pages: Math.ceil(result.total / pageLimit),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/whatsapp-messages/:id
 * Fetch full message details
 */
exports.getMessageById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const user = req.user;

    // Fetch message with access control
    const message = await messageLoggingService.getMessageById(
      id,
      user.id,
      user.role
    );

    // Format response with full content
    const formattedMessage = {
      id: message.id,
      projectId: message.project.id,
      projectName: message.project.projectName,
      clientName: message.project.clientName || message.project.projectName,
      clientPhone: message.clientPhoneNumber,
      managerName: message.manager.name,
      managerEmail: message.manager.email,
      fullContent: message.messageContent,
      status: message.status,
      messageId: message.messageId,
      failureReason: message.failureReason,
      sentAt: message.sentAt,
      deliveredAt: message.deliveredAt,
      createdAt: message.createdAt,
      updatedAt: message.updatedAt,
      template: message.template ? {
        id: message.template.id,
        name: message.template.name,
      } : null,
    };

    res.status(200).json({
      success: true,
      data: formattedMessage,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/whatsapp-messages/stats/summary
 * Get message statistics
 */
exports.getMessageStats = async (req, res, next) => {
  try {
    const { projectId, dateFrom, dateTo, managerId } = req.query;
    const user = req.user;

    const filters = {
      projectId,
      dateFrom,
      dateTo,
      managerId,
      userId: user.id,
      userRole: user.role,
    };

    const stats = await messageLoggingService.getMessageStatistics(filters);

    res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/whatsapp-messages/send-manual
 * Manually send a message to a project client
 */
exports.sendManualMessage = async (req, res, next) => {
  try {
    const { projectId } = req.body;
    const user = req.user;

    // Validate projectId
    if (!projectId) {
      throw new ApiError(400, {
        code: 'INVALID_INPUT',
        message: 'projectId is required',
      });
    }

    // Verify project exists
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        assignments: true,
        department: {
          select: { name: true },
        },
      },
    });

    if (!project) {
      throw new ApiError(404, {
        code: 'PROJECT_NOT_FOUND',
        message: `Project with ID ${projectId} not found`,
      });
    }

    // Access control: Manager can only send for their assigned projects
    if (user.role === 'MANAGER') {
      const isAssigned = project.assignments.some(a => a.managerId === user.id);
      if (!isAssigned) {
        throw new ApiError(403, {
          code: 'ACCESS_DENIED',
          message: 'You are not assigned to this project',
        });
      }
    }

    // Verify department is Social Media or Marketing
    const deptName = (project.department?.name || '').toLowerCase();
    const isMessagingEnabled = deptName.includes('social media') || deptName.includes('marketing');

    if (!isMessagingEnabled) {
      throw new ApiError(400, {
        code: 'INVALID_DEPARTMENT',
        message: `WhatsApp messaging is not enabled for ${deptName} department`,
      });
    }

    // Verify project has client phone
    if (!project.phone) {
      throw new ApiError(400, {
        code: 'CLIENT_PHONE_MISSING',
        message: `Client phone number not configured for project: ${project.projectName}`,
      });
    }

    // Generate message
    const messageData = await messageTemplateService.generateDailyClientMessage(
      projectId,
      new Date()
    );

    // Send message
    const sendResult = await whatsappService.sendMessage(
      messageData.clientPhoneNumber,
      messageData.messageBody
    );

    // Log message
    const logData = {
      projectId,
      managerId: user.id,
      clientPhoneNumber: messageData.clientPhoneNumber,
      messageContent: messageData.messageBody,
      status: sendResult.success ? 'SENT' : 'FAILED',
      messageId: sendResult.messageId || null,
      failureReason: sendResult.error || null,
    };

    const savedMessage = await messageLoggingService.logMessage(logData);

    // Prepare response
    const responseData = {
      id: savedMessage.id,
      projectName: project.projectName,
      clientName: project.clientName || project.projectName,
      clientPhone: messageData.clientPhoneNumber,
      status: sendResult.success ? 'sent' : 'failed',
      message: sendResult.success
        ? 'Message sent successfully'
        : `Failed to send: ${sendResult.error}`,
      messageId: sendResult.messageId,
      sentAt: new Date(),
    };

    const statusCode = sendResult.success ? 200 : 400;
    res.status(statusCode).json({
      success: sendResult.success,
      data: responseData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/whatsapp-messages/trigger-job
 * Manually trigger the daily messaging job (admin only)
 */
exports.triggerJobManually = async (req, res, next) => {
  try {
    // Only HR and Admin can trigger the job
    if (!['ADMIN', 'HR'].includes(req.user.role)) {
      throw new ApiError(403, {
        code: 'ACCESS_DENIED',
        message: 'Only Admins and HR can trigger messaging jobs',
      });
    }



    // Trigger the job
    const stats = await dailyMessagingJob.triggerMessagingJobManually();

    res.status(200).json({
      success: true,
      message: 'Daily messaging job triggered successfully',
      data: stats,
    });
  } catch (error) {
    next(error);
  }
};
