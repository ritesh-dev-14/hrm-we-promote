const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../src/config/prisma');
const {
  buildShootManagementSummary,
  buildProjectSummaries,
  buildWorkspaceSummaries,
  formatManagerShootSubmissions,
  formatWorkspaceUploadFeed,
  getShootManagementSummary,
  getShootWorkspaces,
  getWorkspaceUploadFeed,
  approveEditorItemByClient,
  markEditorItemUploaded,
} = require('../src/modules/shoot-workspace/shoot-workspace.service');

const createWorkspace = () => ({
  id: 'workspace-1',
  name: 'Shoot workspace',
  projectId: 'project-1',
  project: { id: 'project-1', projectName: 'Test Neww', clientName: 'Client' },
  createdById: 'manager-1',
  createdBy: { id: 'manager-1', employeeId: 'M-1', name: 'Manager', email: 'manager@example.com' },
  members: [],
  pendingUploadCount: 0,
  videosUploadedCount: 0,
  tasks: [{
    id: 'shoot-1',
    title: 'Shoot task',
    noOfPics: 0,
    noOfReels: 0,
    assignments: [],
    subtasks: [],
    extraContent: [],
  }],
});

const createVerifiedEditorItem = () => ({
  id: 'editor-item-1',
  title: 'Normal editor task',
  description: 'Editor task not linked to a shoot',
  status: 'VERIFIED',
  dueDate: new Date('2026-12-17T00:00:00.000Z'),
  priority: 'MEDIUM',
  mediaType: 'VIDEO',
  referenceLink: null,
  rawDataLink: null,
  clientApproved: false,
  clientApprovedAt: null,
  instagramUploaded: false,
  instagramUploadedAt: null,
  shootTaskId: null,
  shootTask: null,
  task: { projectId: null, projectName: 'test neww' },
  assignments: [{
    id: 'assignment-1',
    status: 'VERIFIED',
    employee: { id: 'employee-1', employeeId: 'E-1', name: 'Editor', email: 'editor@example.com' },
    submission: {
      id: 'submission-1',
      driveLink: 'https://drive.example/editor-task',
      submittedAt: new Date('2026-12-17T00:00:00.000Z'),
      verifiedByManager: true,
    },
  }],
});

test('upload feed includes verified normal editor tasks matched by the linked project name', async () => {
  const originalWorkspaceFindUnique = prisma.shootWorkspace.findUnique;
  const originalTaskItemFindMany = prisma.taskItem.findMany;
  const workspace = createWorkspace();
  const editorItem = createVerifiedEditorItem();
  let itemQuery;

  prisma.shootWorkspace.findUnique = async () => workspace;
  prisma.taskItem.findMany = async (query) => {
    itemQuery = query;
    return [editorItem];
  };

  try {
    const feed = await getWorkspaceUploadFeed({ id: 'manager-1', role: 'MANAGER' }, workspace.id);

    assert.ok(itemQuery.where.OR.some((filter) =>
      filter.task?.projectName?.equals === 'Test Neww'
      && filter.task.projectName.mode === 'insensitive',
    ));
    assert.equal(feed.editorItems.length, 1);
    assert.equal(feed.editorItems[0].id, editorItem.id);
    assert.equal(feed.editorItems[0].shoot.title, 'test neww');
  } finally {
    prisma.shootWorkspace.findUnique = originalWorkspaceFindUnique;
    prisma.taskItem.findMany = originalTaskItemFindMany;
  }
});

test('normal editor tasks matched by project name can be approved from shoot management', async () => {
  const originalWorkspaceFindUnique = prisma.shootWorkspace.findUnique;
  const originalTaskItemFindFirst = prisma.taskItem.findFirst;
  const originalTaskItemUpdate = prisma.taskItem.update;
  const originalTransaction = prisma.$transaction;
  const workspace = createWorkspace();
  let editorItem = createVerifiedEditorItem();
  const itemQueries = [];

  prisma.shootWorkspace.findUnique = async () => workspace;
  prisma.taskItem.findFirst = async (query) => {
    itemQueries.push(query);
    return editorItem;
  };
  prisma.taskItem.update = async ({ data }) => {
    editorItem = { ...editorItem, ...data };
    return editorItem;
  };
  prisma.$transaction = async (callback) => callback({
    taskItem: {
      update: async ({ data }) => {
        editorItem = { ...editorItem, ...data };
        return editorItem;
      },
    },
    shootWorkspace: {
      update: async ({ data }) => ({
        id: workspace.id,
        videosUploadedCount: workspace.videosUploadedCount + data.videosUploadedCount.increment,
      }),
    },
  });

  try {
    const result = await approveEditorItemByClient(
      { id: 'manager-1', role: 'MANAGER' },
      workspace.id,
      editorItem.id,
    );
    const uploadResult = await markEditorItemUploaded(
      { id: 'manager-1', role: 'MANAGER' },
      workspace.id,
      editorItem.id,
    );

    assert.ok(itemQueries.every((query) => query.where.OR.some((filter) =>
      filter.task?.projectName?.equals === 'Test Neww'
      && filter.task.projectName.mode === 'insensitive',
    )));
    assert.equal(result.alreadyApproved, false);
    assert.equal(result.item.clientApproved, true);
    assert.equal(uploadResult.item.instagramUploaded, true);
  } finally {
    prisma.shootWorkspace.findUnique = originalWorkspaceFindUnique;
    prisma.taskItem.findFirst = originalTaskItemFindFirst;
    prisma.taskItem.update = originalTaskItemUpdate;
    prisma.$transaction = originalTransaction;
  }
});

test('shoot management summary counts verified normal editor work by linked project name', async () => {
  const originalWorkspaceFindMany = prisma.shootWorkspace.findMany;
  const originalTaskItemFindMany = prisma.taskItem.findMany;
  const workspace = createWorkspace();
  const editorItem = createVerifiedEditorItem();
  let itemQuery;

  prisma.shootWorkspace.findMany = async () => [workspace];
  prisma.taskItem.findMany = async (query) => {
    itemQuery = query;
    return [editorItem];
  };

  try {
    const summary = await getShootManagementSummary({ id: 'manager-1', role: 'MANAGER' });

    assert.ok(itemQuery.where.task.OR.some((filter) =>
      filter.projectName?.equals === 'Test Neww'
      && filter.projectName.mode === 'insensitive',
    ));
    assert.equal(summary.videosEdited, 1);
  } finally {
    prisma.shootWorkspace.findMany = originalWorkspaceFindMany;
    prisma.taskItem.findMany = originalTaskItemFindMany;
  }
});

test('workspace submitted counts exclude reason-only shoot subtasks', async () => {
  const originalFindMany = prisma.shootWorkspace.findMany;
  prisma.shootWorkspace.findMany = async () => [{
    id: 'workspace-1',
    name: 'Shoot workspace',
    createdBy: { id: 'manager-1', employeeId: 'M-1', name: 'Manager', email: 'manager@example.com' },
    members: [],
    tasks: [{
      id: 'shoot-1',
      title: 'Product shoot',
      assignments: [],
      extraContent: [],
      subtasks: [
        { id: 'submitted-1', title: 'Submitted reel', type: 'REEL', status: 'SUBMITTED', submissionLinks: ['https://video.example'] },
        { id: 'unable-1', title: 'Unable reel', type: 'REEL', status: 'UNABLE_TO_SUBMIT', submissionLinks: [], unableToSubmitReason: 'Content not shot' },
      ],
    }],
  }];

  try {
    const [workspace] = await getShootWorkspaces({ id: 'manager-1', role: 'MANAGER' });

    assert.equal(workspace.pendingSubmissionsCount, 1);
    assert.equal(workspace.tasks[0].pendingSubmissionsCount, 1);
    assert.equal(workspace.tasks[0].subtasks[1].unableToSubmitReason, 'Content not shot');
  } finally {
    prisma.shootWorkspace.findMany = originalFindMany;
  }
});

test('buildShootManagementSummary aggregates reel/pic and approval metrics correctly', () => {
  const summary = buildShootManagementSummary([
    {
      id: 'workspace-1',
      name: 'Camp A',
      project: { id: 'project-1', projectName: 'Client A' },
      tasks: [
        {
          id: 'task-1',
          title: 'Shoot 1',
          noOfPics: 5,
          noOfReels: 3,
          extraContent: [
            { extraPics: 2, extraReels: 1, driveLink: 'https://drive.example/raw', submittedAt: '2026-09-01T00:00:00.000Z' },
            { extraPics: 3, extraReels: 2, driveLink: 'https://drive.example/raw2', submittedAt: '2026-09-02T00:00:00.000Z' },
          ],
          subtasks: [
            { type: 'REEL', status: 'APPROVED', submissionLinks: ['https://video/approved'] },
            { type: 'REEL', status: 'SUBMITTED', submissionLinks: ['https://video/pending'] },
            { type: 'PIC', status: 'APPROVED', submissionLinks: ['https://pic/approved'] },
            { type: 'PIC', status: 'REJECTED', submissionLinks: [] },
          ],
        },
      ],
    },
  ]);

  assert.equal(summary.totalReels, 3);
  assert.equal(summary.totalPics, 5);
  assert.equal(summary.extraReels, 3);
  assert.equal(summary.extraPics, 5);
  assert.equal(summary.reelsApprovedByManager, 1);
  assert.equal(summary.picsApprovedByManager, 1);
  assert.equal(summary.totalVideosAvailable, 4);
  assert.equal(summary.totalPicsAvailable, 6);
  assert.equal(summary.pendingForEdit, 10);
  assert.equal(summary.pendingForVideoEdit, 4);
  assert.equal(summary.pendingForPicEdit, 6);
  assert.equal(summary.pendingForUpload, 1);
  assert.equal(summary.videosUploaded, 0);
  assert.equal(summary.videosEdited, 0);
});

test('buildProjectSummaries keeps metrics separate for each project', () => {
  const projects = buildProjectSummaries([
    {
      id: 'workspace-test',
      name: 'Workspace test',
      project: { id: 'project-test', projectName: 'test' },
      tasks: [{ noOfReels: 10, noOfPics: 10, extraContent: [], subtasks: [] }],
    },
    {
      id: 'workspace-test1',
      name: 'Workspace test1',
      project: { id: 'project-test1', projectName: 'test1' },
      tasks: [{ noOfReels: 20, noOfPics: 20, extraContent: [], subtasks: [] }],
    },
  ]);

  assert.equal(projects.length, 2);
  assert.equal(projects.find((project) => project.name === 'test').totalReels, 10);
  assert.equal(projects.find((project) => project.name === 'test1').totalReels, 20);
});

test('buildWorkspaceSummaries groups all shoots under one workspace', () => {
  const workspaces = buildWorkspaceSummaries([
    {
      id: 'workspace-test',
      name: 'test',
      project: null,
      createdBy: { id: 'manager-test', name: 'Manager Test' },
      tasks: [
        { id: 'shoot-jest', title: 'jest', date: '2026-12-17', noOfReels: 10, noOfPics: 10, extraContent: [], subtasks: [] },
        { id: 'shoot-jask', title: 'jask', noOfReels: 20, noOfPics: 20, extraContent: [], subtasks: [] },
      ],
    },
  ]);

  assert.equal(workspaces.length, 1);
  assert.equal(workspaces[0].name, 'test');
  assert.equal(workspaces[0].createdBy.name, 'Manager Test');
  assert.equal(workspaces[0].shoots.length, 2);
  assert.equal(workspaces[0].shoots[0].date, '2026-12-17');
  assert.equal(workspaces[0].totalReels, 30);
  assert.equal(workspaces[0].totalPics, 30);
  assert.equal(workspaces[0].pendingForEdit, 0);
  assert.equal(workspaces[0].shoots[0].pendingForEdit, 0);
});

test('buildShootManagementSummary includes verified editor video count for the workspace project', () => {
  const summary = buildShootManagementSummary([
    {
      id: 'workspace-test',
      project: { id: 'project-test', projectName: 'test' },
      editorVideosEdited: 1,
      tasks: [{ noOfReels: 10, noOfPics: 10, extraContent: [], subtasks: [] }],
    },
  ]);

  assert.equal(summary.videosEdited, 1);
});

test('uses workspace name as legacy editor project fallback when shoot projectId is missing', () => {
  const summary = buildShootManagementSummary([
    {
      id: 'workspace-testt',
      name: 'testt',
      project: null,
      editorVideosEdited: 1,
      tasks: [{ noOfReels: 20, noOfPics: 10, extraContent: [], subtasks: [] }],
    },
  ]);

  assert.equal(summary.videosEdited, 1);
});

test('counts verified editor pics and deducts them from pending pic edit', () => {
  const summary = buildShootManagementSummary([
    {
      id: 'workspace-pics',
      name: 'test-pics',
      project: null,
      editorPicsEdited: 1,
      tasks: [{ noOfReels: 0, noOfPics: 5, extraContent: [], subtasks: [] }],
    },
  ]);

  assert.equal(summary.picsEdited, 1);
  assert.equal(summary.pendingForPicEdit, 0);
});

test('formats manager shoot submissions with brief, assignments, and submitted media only', () => {
  const result = formatManagerShootSubmissions([
    {
      id: 'workspace-1',
      name: 'Campaign shoots',
      description: 'Workspace brief',
      project: { id: 'project-1', projectName: 'Client campaign', clientName: 'Client' },
      tasks: [
        {
          id: 'shoot-1',
          title: 'Launch shoot',
          description: 'Shoot brief',
          assignments: [
            {
              assignedAt: '2026-09-10T00:00:00.000Z',
              user: { id: 'employee-1', employeeId: 'EMP-1', name: 'Shoot Member', email: 'shoot@example.com' },
            },
          ],
          subtasks: [
            {
              id: 'submission-1',
              title: 'Launch reel',
              description: 'Reel direction',
              type: 'REEL',
              referenceLinks: ['https://reference.example'],
              videoType: 'VERTICAL',
              setupType: 'PREMIUM',
              submissionLinks: ['https://video.example'],
              submittedBy: { id: 'employee-1', employeeId: 'EMP-1', name: 'Shoot Member', email: 'shoot@example.com' },
              submittedAt: '2026-09-11T00:00:00.000Z',
              status: 'APPROVED',
              reviewReason: null,
              reviewedBy: { id: 'manager-1', employeeId: 'M-1', name: 'Manager', email: 'manager@example.com' },
              reviewedAt: '2026-09-12T00:00:00.000Z',
            },
            { id: 'draft-1', submissionLinks: [], status: 'DRAFT' },
          ],
        },
        {
          id: 'shoot-without-submission',
          title: 'Not submitted',
          assignments: [],
          subtasks: [{ id: 'draft-2', submissionLinks: [], status: 'DRAFT' }],
        },
      ],
    },
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].project.projectName, 'Client campaign');
  assert.equal(result[0].shoots.length, 1);
  assert.equal(result[0].shoots[0].assignedEmployees[0].employeeId, 'EMP-1');
  assert.deepEqual(result[0].shoots[0].submissions[0].submissionLinks, ['https://video.example']);
  assert.equal(result[0].shoots[0].submissions[0].status, 'APPROVED');
});

test('formats workspace upload feed with shoot links and editor task links', () => {
  const result = formatWorkspaceUploadFeed(
    {
      id: 'workspace-1',
      name: 'expertttt',
      description: 'Shoot workspace',
      project: { id: 'project-1', projectName: 'Expert project', clientName: 'Client' },
      pendingUploadCount: 2,
      videosUploadedCount: 4,
      tasks: [
        {
          id: 'shoot-1',
          title: 'Opening shoot',
          description: 'Shoot details',
          assignments: [],
          uploadRecord: { uploadedAt: '2026-09-19T01:00:00.000Z' },
          editorItems: [],
        },
      ],
    },
    [{
      id: 'editor-item-1',
      shootTaskId: 'shoot-1',
      title: 'Opening edit',
      description: 'Edit submitted reel',
      status: 'SUBMITTED',
      referenceLink: 'https://editor-reference.example',
      rawDataLink: 'https://raw.example',
      clientApproved: true,
      clientApprovedAt: '2026-09-19T01:00:00.000Z',
      instagramUploaded: false,
      instagramUploadedAt: null,
      shootTask: { id: 'shoot-1', title: 'Opening shoot', date: '2026-09-19' },
      assignments: [{
        id: 'assignment-1',
        status: 'VERIFIED',
        employee: { id: 'employee-2', name: 'Editor' },
        submission: { driveLink: 'https://edited.example', verifiedByManager: true },
      }],
    }]
  );

  assert.equal(result.videosUploadedCount, 4);
  assert.equal(result.approvedByClientCount, 1);
  assert.equal(result.editorItems[0].rawDataLink, 'https://raw.example');
  assert.equal(result.editorItems[0].clientApproved, true);
  assert.equal(result.editorItems[0].assignments[0].submission.driveLink, 'https://edited.example');
});
