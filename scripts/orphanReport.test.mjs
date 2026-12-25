import test from 'node:test';
import assert from 'node:assert/strict';
import { countLegacyEvidence, countPendingWork, fetchAuthIds, findOrphans, formatReport } from './orphanReport.mjs';

const base = () => ({
  authIds: ['acc'], matchingCards: { card: true }, profileDetails: null, profileContacts: null, profileWorkflow: { hidden: true },
  profileTechnical: null, live: null, profileMutations: null, edits: null, accountDeletions: null,
  inspectorNotes: null, pregnancyHistory: null, utilities: null, ownerMarksAt: null, likedAudienceAt: null, latencyProbes: null,
});
const orphansOf = (data, node) => findOrphans({ ...base(), ...data })[node].orphans;

test('картка чернетки — сирота лише без самої чернетки', () => {
  const live = { cards: { d1: { createdBy: 'acc' }, card: { createdBy: 'acc' }, gone: {} }, heads: { create: { acc: { d1: {} } } } };
  // `card` уже опублікована: копія чернетки поруч з анкетою теж зайва.
  assert.deepEqual(orphansOf({ live }, 'live/cards'), ['card', 'gone']);
  const queued = findOrphans({ ...base(), live: { cards: { d: { createdBy: 'leaving' } } }, accountDeletions: { leaving: {} } });
  assert.deepEqual(queued['live/cards'], { total: 1, orphans: [], queued: 1 });
});

test('нотатка й історія живі, доки є анкета, акаунт, чернетка або доповнення', () => {
  const notes = Object.fromEntries(['card', 'hidden', 'acc', 'd1', 'old', 'upd', 'oldEdit', 'gone'].map(id => [id, { text: 'x' }]));
  const data = {
    inspectorNotes: notes,
    pregnancyHistory: notes,
    live: { heads: { create: { acc: { d1: {} } }, update: { upd: { acc: {} } } } },
    profileMutations: { acc: { old: {} } },
    edits: { oldEdit: { acc: {} } },
  };
  assert.deepEqual(orphansOf(data, 'inspectorNotes'), ['gone']);
  assert.deepEqual(orphansOf(data, 'pregnancyHistory'), ['gone']);
});

test('власні вузли — сироти без акаунта й без анкети; черга рахується окремо', () => {
  const result = findOrphans({
    ...base(), utilities: { acc: 1, card: 1, gone: 1, waiting: 1 }, accountDeletions: { waiting: {} },
  });
  assert.deepEqual(result.utilities, { total: 4, orphans: ['gone'], queued: 1 });
});

test('порожній перелік акаунтів чи анкет зупиняє звіт, а не робить усе сиротами', () => {
  assert.throws(() => findOrphans({ ...base(), authIds: [] }));
  assert.throws(() => findOrphans({ ...base(), matchingCards: null, profileWorkflow: null }));
});

test('звіт не містить жодного id', () => {
  const report = formatReport(findOrphans({ ...base(), utilities: { SECRETID: 1 }, inspectorNotes: { SECRETCARD: { text: 'Імʼя' } } }));
  assert.match(report, /utilities.*\| 1 \| 1 \| 0 \|/);
  assert.doesNotMatch(report, /SECRET|Імʼя/);
});

test('акаунти читаються всіма сторінками, відмова — помилка', async () => {
  const pages = [{ users: [{ localId: 'a' }], nextPageToken: 'n' }, { users: [{ localId: 'b' }] }];
  const urls = [];
  const fetchImpl = async url => { urls.push(url); return { ok: true, json: async () => pages.shift() }; };
  assert.deepEqual(await fetchAuthIds({ projectId: 'p', token: 't', fetchImpl }), ['a', 'b']);
  assert.match(urls[1], /nextPageToken=n/);
  await assert.rejects(fetchAuthIds({ projectId: 'p', token: 't', fetchImpl: async () => ({ ok: false, status: 403 }) }), /403/);
});

test('цифри етапів 5 і 6: лише те, чого немає в новому сховищі, і лише за злитими акаунтами', () => {
  const rows = countPendingWork({
    ...base(),
    profileMutations: { a: {
      lost: { status: 'pendingReview' }, moved: { status: 'private' }, card: { status: 'pendingReview' }, done: { status: 'accepted' },
    } },
    edits: { card: { e1: {}, e2: {} }, gone: { e1: {} } },
    live: { heads: { create: { a: { moved: {} }, second: { d1: {}, d2: {} } }, update: { card: { e1: {}, second: {} } } } },
    accountAliases: { second: { primary: 'acc' }, broken: {} },
  });
  assert.deepEqual(rows.map(([, count]) => count), [4, 3, 1, 3, 1, 0, 0, 1, 2, 1]);
});

test('докази по старих пропозиціях: до переходу, слід у новому сховищі, автор', () => {
  const rows = countLegacyEvidence({
    ...base(),
    authIds: ['acc', 'a'],
    profileProposalControl: { activeWriter: 'unified', activatedAt: 100 },
    profileMutations: { a: { old: { status: 'pendingReview', updatedAt: 50 }, moved: { status: 'private' } }, gone: { late: { status: 'private', updatedAt: 150 } } },
    edits: { card: { e1: { updatedAt: 50 }, a: { updatedAt: 100 } } },
    accountDeletions: { gone: {} },
    live: {
      heads: { create: { a: { moved: {} } }, update: { card: { e1: {} } } },
      history: { create: { old: { x: {} } } },
      contributors: { card: { a: 1 } },
    },
  });
  assert.deepEqual(rows.map(([, count]) => count), [1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0]);
});
