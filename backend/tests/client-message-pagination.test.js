const test = require('node:test');
const assert = require('node:assert/strict');

const { paginateMessageGroups } = require('../src/modules/whatsapp-message/whatsapp-message.controller');

const makeGroup = (groupId, projectName, clientName = null) => ({
  groupId,
  clientPhone: null,
  projects: [{ id: groupId, projectName, clientName }],
  managerNames: new Set(),
  seo: [],
  marketing: [],
  socialMedia: [],
});

test('paginates client message groups in stable client-name order', () => {
  const groups = [
    makeGroup('c', 'Project C', 'Charlie'),
    makeGroup('a', 'Project A', 'Alpha'),
    makeGroup('b', 'Project B', 'Bravo'),
  ];

  const result = paginateMessageGroups(groups, { page: 2, limit: 1 });

  assert.deepEqual(result.groups.map((group) => group.groupId), ['b']);
  assert.deepEqual(result.pagination, { page: 2, limit: 1, total: 3, totalPages: 3 });
});

test('filters client message groups before calculating pagination', () => {
  const groups = [
    makeGroup('first', 'Altezza', 'Altezza'),
    makeGroup('second', 'Northstar', 'Northstar'),
  ];

  const result = paginateMessageGroups(groups, { page: 1, limit: 12, search: 'alte' });

  assert.deepEqual(result.groups.map((group) => group.groupId), ['first']);
  assert.deepEqual(result.pagination, { page: 1, limit: 12, total: 1, totalPages: 1 });
});

test('clamps a page beyond the result range to the last available page', () => {
  const groups = [makeGroup('only', 'Only Client', 'Only Client')];

  const result = paginateMessageGroups(groups, { page: 10, limit: 1 });

  assert.deepEqual(result.groups.map((group) => group.groupId), ['only']);
  assert.equal(result.pagination.page, 1);
});
