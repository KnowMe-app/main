'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { changesOwnerMark, stampOwnerMarkChange, OWNER_MARK_KINDS } = require('../ownerMarks');

const memoryVersion = () => {
  const data = {};
  return {
    data,
    updateVersion: async (path, updater) => { data[path] = updater(data[path] ?? null); },
  };
};

test('однаковий запис версії не міняє', () => {
  assert.equal(changesOwnerMark({ text: 'a', updatedAt: 1 }, { text: 'a', updatedAt: 1 }), false);
  assert.equal(changesOwnerMark(null, { text: 'a', updatedAt: 1 }), true);
  assert.equal(changesOwnerMark('2026-12-01', null), true);
});

test('версія — час сервера й строго зростає', async () => {
  const db = memoryVersion();
  await stampOwnerMarkChange('owner', 'comments', { ...db, now: () => 1000 });
  assert.equal(db.data['multiData/ownerMarksAt/owner/comments'], 1000);
  await stampOwnerMarkChange('owner', 'comments', { ...db, now: () => 1000 });
  assert.equal(db.data['multiData/ownerMarksAt/owner/comments'], 1001);
  await stampOwnerMarkChange('owner', 'comments', { ...db, now: () => 900 });
  assert.equal(db.data['multiData/ownerMarksAt/owner/comments'], 1002);
});

test('невідомий вид не пишеться', async () => {
  const db = memoryVersion();
  await stampOwnerMarkChange('owner', 'edits', { ...db, now: () => 1000 });
  assert.deepEqual(db.data, {});
  assert.ok(OWNER_MARK_KINDS.includes('likedAudience'));
});

test('версія «лише для вподобаних» — в окремому вузлі', async () => {
  const db = memoryVersion();
  await stampOwnerMarkChange('viewer', 'likedAudience', { ...db, now: () => 5 });
  assert.deepEqual(db.data, { 'multiData/likedAudienceAt/viewer': 5 });
});

test('зняття позначки видаленого акаунта прибирає версію, а не заводить її знову', async () => {
  const db = memoryVersion();
  const gone = { ...db, removed: true, ownerExists: async () => false, now: () => 5 };
  await stampOwnerMarkChange('owner', 'favorites', gone);
  await stampOwnerMarkChange('owner', 'likedAudience', gone);
  assert.deepEqual(db.data, { 'multiData/ownerMarksAt/owner/favorites': null, 'multiData/likedAudienceAt/owner': null });
  // Живий власник, що зняв останній лайк, версію отримує.
  await stampOwnerMarkChange('owner', 'favorites', { ...gone, ownerExists: async () => true });
  assert.equal(db.data['multiData/ownerMarksAt/owner/favorites'], 5);
  // Збій перевірки — повтор тригера, а не втрачена версія.
  await assert.rejects(stampOwnerMarkChange('owner', 'favorites', { ...gone, ownerExists: async () => { throw new Error('auth down'); } }));
});
