'use strict';

/**
 * Перенесення нерозглянутих чернеток і доповнень з одного акаунта на інший —
 * частина злиття акаунтів (`accountMerge.js`).
 *
 * Саме перенесення, не копія: одна картка мала б двох авторів. Кожна картка —
 * один атомарний запис, тож проміжного стану не буває, а повтор після збою
 * продовжує з того, що лишилось.
 *
 * Не переносимо й рахуємо в `skipped`: публікацію чи розгляд, що саме тривають;
 * картку, на яку головний уже має свій запис; запис, змінений після читання;
 * доповнення до власної анкети одного з двох акаунтів.
 *
 * У журналі правок `editorUserId` переходить на головний, бо за ним рішення
 * знаходить розсуджені правки. Хто правив насправді, каже `actorUid`.
 */
const {
  PROFILE_DRAFT_CARDS,
  PROFILE_PROPOSAL_CONTROL,
  UNIFIED_PROFILE_PROPOSAL_PATHS: PATHS,
  proposalWriter,
} = require('./profileProposalStorage');

const isMap = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const entries = value => (isMap(value) ? Object.entries(value) : []);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const MOVABLE_STATUSES = new Set(['private', 'pendingReview']);

// Той самий вигляд, що `legacyId` у `src/utils/profileProposals.js`: старий
// запис без `proposalId` впізнають за автором. Автор міняється, тож ID
// закріплюємо — на нього посилаються чужі доповнення до цієї чернетки.
const legacyCreateId = (author, cardId) => `legacy:create:${encodeURIComponent(author)}:${encodeURIComponent(cardId)}`;

const historyUpdates = (root, history, from, to) => Object.fromEntries(entries(history)
  .filter(([, entry]) => isMap(entry) && entry.editorUserId === from)
  .map(([id, entry]) => [`${root}/${id}`, { ...entry, editorUserId: to, actorUid: entry.actorUid || from }]));

const buildDraftMove = ({ cardId, record, target, owner, card, history, from, to, now }) => {
  if (!isMap(record) || !MOVABLE_STATUSES.has(record.status) || record.deleting) return null;
  if (target != null || (owner != null && owner !== from)) return null;
  const proposalId = record.proposalId || legacyCreateId(from, cardId);
  return {
    [`${PATHS.create}/${from}/${cardId}`]: null,
    [`${PATHS.create}/${to}/${cardId}`]: { ...record, createdBy: to, proposalId, transferredAt: now },
    [`${PATHS.owners}/${cardId}`]: to,
    ...(isMap(card) && card.createdBy === from && {
      [`${PROFILE_DRAFT_CARDS}/${cardId}`]: { ...card, createdBy: to, proposalId },
    }),
    ...historyUpdates(`${PATHS.createHistory}/${cardId}`, history, from, to),
  };
};

const buildUpdateMove = ({ cardId, record, target, history, from, to, now }) => {
  if (!isMap(record) || record.reviewClaim || target != null || cardId === from || cardId === to) return null;
  const stamp = Number(record.updatedAt) || now;
  return {
    [`${PATHS.update}/${cardId}/${from}`]: null,
    [`${PATHS.update}/${cardId}/${to}`]: {
      ...record,
      editorUserId: to,
      ...(isMap(record.proposal) && record.proposal.createdBy && { proposal: { ...record.proposal, createdBy: to } }),
      transferredAt: now,
    },
    [`${PATHS.byEditor}/${from}/${cardId}`]: null,
    [`${PATHS.byEditor}/${to}/${cardId}`]: stamp,
    [`${PATHS.contributors}/${cardId}/${from}`]: null,
    [`${PATHS.contributors}/${cardId}/${to}`]: stamp,
    ...historyUpdates(`${PATHS.updateHistory}/${cardId}`, history, from, to),
  };
};

/**
 * @param {{ read: (path: string) => Promise<any>, update: (updates: object) => Promise<void> }} deps
 * @returns {Promise<{ moved: number, skipped: number }>}
 */
const transferProposals = async (deps, { from, to, now }) => {
  const outcome = { moved: 0, skipped: 0 };
  if (proposalWriter(await deps.read(PROFILE_PROPOSAL_CONTROL)) !== 'unified') return outcome;

  const move = async (sourcePath, targetPath, record, build) => {
    const updates = await build();
    // RTDB не має умовного запису на кілька шляхів, тож джерело й
    // порожнє місце призначення звіряємо безпосередньо перед ним.
    const [source, target] = updates ? await Promise.all([deps.read(sourcePath), deps.read(targetPath)]) : [];
    if (!updates || !same(source, record) || target != null) {
      outcome.skipped += 1;
      return;
    }
    await deps.update(updates);
    outcome.moved += 1;
  };

  const [drafts, overlays] = await Promise.all([deps.read(`${PATHS.create}/${from}`), deps.read(PATHS.update)]);
  for (const [cardId, record] of entries(drafts)) {
    // Опублікована чернетка — уже анкета, черги в неї немає.
    if (record?.status === 'accepted') continue;
    // eslint-disable-next-line no-await-in-loop
    await move(`${PATHS.create}/${from}/${cardId}`, `${PATHS.create}/${to}/${cardId}`, record, async () => {
      const [target, owner, card, history] = await Promise.all([
        deps.read(`${PATHS.create}/${to}/${cardId}`),
        deps.read(`${PATHS.owners}/${cardId}`),
        deps.read(`${PROFILE_DRAFT_CARDS}/${cardId}`),
        deps.read(`${PATHS.createHistory}/${cardId}`),
      ]);
      return buildDraftMove({ cardId, record, target, owner, card, history, from, to, now });
    });
  }
  for (const [cardId, editors] of entries(overlays)) {
    if (editors?.[from] == null) continue;
    // eslint-disable-next-line no-await-in-loop
    await move(`${PATHS.update}/${cardId}/${from}`, `${PATHS.update}/${cardId}/${to}`, editors[from], async () => buildUpdateMove({
      cardId, record: editors[from], target: editors[to], from, to, now,
      history: await deps.read(`${PATHS.updateHistory}/${cardId}`),
    }));
  }
  return outcome;
};

module.exports = { transferProposals };
