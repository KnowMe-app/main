import { dropEntriesPresentInCard } from './listOverlayAdditions';
import { createProfileProposalAdapter } from './createProfileProposalAdapter';
import {
  applyOverlayToCard,
  buildOverlayFieldEntries,
  getOverlayReviewFields,
  getOverlaysForCard,
  settleOverlayValueForCard,
} from './multiAccountEdits';
import { normalizeArray } from './profileFieldChanges';
import { proposalEditorKey } from './profileProposalEditor';
import { profileProposalService } from './profileProposalRepository';
import { updateProfileProposalAdapter } from './updateProfileProposalAdapter';

/**
 * Нерозглянуті доповнення в таблиці порівняння ⇆ (`btnCompare`).
 *
 * Картка списку показує їх кольором поруч зі своїми полями, а таблиця не
 * показувала зовсім, і разом із видаленим дублем вони зникали. Переносяться
 * саме пропозиціями, під тим самим автором: рішення «ОК» / «×» лишається за
 * адміном, просто вже на картці, яку він зберігає.
 */

const label = value => String(value ?? '').trim();
const comparable = value => label(value).replace(/\s+/g, ' ').toLowerCase();
const findValue = (values, value) => values.find(item => comparable(item) === comparable(value));
const has = (values, value) => findValue(values, value) !== undefined;

/** Шари всіх авторів на картці — разом із сирим записом, поверх якого пише перенос. */
export const loadCardProposals = cardId => getOverlaysForCard(cardId, { includeRecords: true });

/** Рядки клітинки: «поле: значення». Те, що картка вже містить, не показуємо. */
export const describeCardProposals = (overlays, card) => (
  Object.entries(dropEntriesPresentInCard(buildOverlayFieldEntries(overlays || {}), card))
    .map(([field, entries]) => `${field}: ${entries.map(entry => {
      if (entry.isDeleted) return `прибрати ${entry.value}`;
      return entry.previousValue ? `${entry.previousValue} → ${entry.value}` : entry.value;
    }).join(', ')}`)
);

// Поле отримувача може чекати на заміну `from`/`to`. Щоб дописати до неї ще
// одне значення, її розкладено в ту саму форму списку, яку читає розгляд.
const toListChange = (change = {}) => {
  if (!('to' in change) && !('from' in change)) {
    return {
      added: [...normalizeArray(change.added)],
      removed: [...normalizeArray(change.removed)],
      replacements: [...normalizeArray(change.replacements)],
    };
  }
  const added = normalizeArray(change.to);
  const removed = normalizeArray(change.from);
  return {
    added,
    removed,
    replacements: added.length && removed.length ? [{ from: removed[0], to: added[0] }] : [],
  };
};

/**
 * Які зміни додати в шар того самого автора на картці-отримувачі.
 *
 * Значення, яке там уже є (в анкеті чи в пропозиції), вдруге не пропонується.
 * Заміна лишається заміною, лише коли старе значення є й тут; прибрати можна
 * теж тільки те, що на отримувачі справді стоїть.
 */
export const planCardProposalsTransfer = ({ sourceRecord, targetChanges = {}, targetCard = {} }) => {
  const sourceFields = getOverlayReviewFields(sourceRecord);
  const changes = { ...targetChanges };
  const touched = [];
  Object.entries(buildOverlayFieldEntries({ source: sourceRecord })).forEach(([field, entries]) => {
    const own = normalizeArray(targetCard[field]);
    const shown = normalizeArray(applyOverlayToCard(targetCard, targetChanges)[field]);
    const next = toListChange(targetChanges[field]);
    let changed = false;
    entries.forEach(entry => {
      if (entry.isDeleted) {
        const existing = findValue(own, entry.value);
        if (existing === undefined || has(next.removed, entry.value)) return;
        next.removed.push(existing);
        changed = true;
        return;
      }
      if (has(shown, entry.value) || has(next.added, entry.value)) return;
      next.added.push(entry.value);
      changed = true;
      const previous = findValue(own, entry.previousValue || sourceFields[field]?.from);
      if (previous !== undefined && label(previous) && !has(next.removed, previous)) {
        next.removed.push(previous);
        next.replacements.push({ from: previous, to: entry.value });
      }
    });
    if (!changed) return;
    touched.push(field);
    changes[field] = Object.fromEntries(Object.entries(next).filter(([, values]) => values.length));
  });
  return { changes, touched };
};

const savePlannedProposal = async ({ editorUserId, targetCard, sourceRecord, current, changes, touched, actorUid }) => {
  const cardId = targetCard.userId;
  const adminOnly = sourceRecord.adminOnly === true || current?.proposal.adminOnly === true;
  const originalValues = { ...(current?.proposal.originalValues || {}) };
  touched.filter(field => !current?.proposal.changes?.[field]).forEach(field => {
    originalValues[field] = targetCard[field] === undefined
      ? { present: false }
      : { present: true, value: targetCard[field] };
  });
  if (current) {
    return profileProposalService.saveDraft(
      { ...current.proposal, changes, originalValues, ...(adminOnly && { adminOnly }) },
      { expected: current.proposal },
    );
  }
  // `createDraft` заводить пропозицію лише від власного імені, а тут автор —
  // той, хто дописував дубля. Межа та сама: писати чужий шар правила бази
  // дають тільки повним адмінам.
  const createdBy = targetCard.__profileMutationCreatedBy;
  // Доповнення до чернетки називає її пропозицію; старі чернетки тримають
  // цей id не в записі, а у виведеному з адреси вигляді.
  const targetCreateProposalId = targetCard.__profileMutationOperation === 'create'
    ? targetCard.__profileMutationProposalId
      || (await createProfileProposalAdapter.get({ cardId, createdBy }))?.proposal.id
    : '';
  const at = Date.now();
  const proposal = {
    id: proposalEditorKey({ operation: 'update', createdBy: editorUserId, cardId }),
    operation: 'update',
    createdBy: editorUserId,
    createdAt: at,
    updatedAt: Number(sourceRecord.updatedAt) || at,
    revision: 1,
    status: 'pendingReview',
    targetCardId: cardId,
    baseCardRevision: targetCard.rev ?? null,
    changes,
    originalValues,
    ...(adminOnly && { adminOnly }),
    ...(targetCreateProposalId && { targetCreateProposalId }),
  };
  await updateProfileProposalAdapter.checkTarget(proposal, { current: null, actorUid });
  return updateProfileProposalAdapter.save(proposal, { current: null, actorUid });
};

// Знімаємо по одному значенню тим самим шляхом, що й «×»: він прибирає і шар,
// і ключ `searchId` дубля, і записи журналу. Інакше форма дубля показала б
// перенесене як «попередню версію», а пошук і далі вів би на нього.
const clearSourceProposals = async ({ sourceCardId, editorUserId, record }) => {
  let current = record;
  let cleared = 0;
  while (current) {
    const [next] = Object.entries(buildOverlayFieldEntries({ [editorUserId]: current }))
      .flatMap(([fieldName, entries]) => entries.map(entry => ({ ...entry, fieldName })));
    if (!next) break;
    // Кожен крок пише поверх результату попереднього.
    // eslint-disable-next-line no-await-in-loop
    const settled = await settleOverlayValueForCard({
      editorUserId,
      cardUserId: sourceCardId,
      fieldName: next.fieldName,
      value: next.value,
      replacement: next.replacement,
      action: 'discard',
      expectedCurrent: current,
    });
    if (!settled) throw new Error('доповнення змінились під час перенесення — відкрийте порівняння ще раз');
    current = settled.remainingOverlay;
    cleared += 1;
  }
  return cleared;
};

/**
 * Перенести всі доповнення з картки на картку й зняти їх із джерела.
 *
 * Спершу запис в отримувача, потім зняття: збій посередині лишає пропозицію на
 * обох картках, і повторний дотик лише дознімає її з дубля.
 */
export const transferProposalsBetweenCards = async ({ sourceCardId, targetCard, actorUid }) => {
  const targetCardId = targetCard?.userId;
  if (!sourceCardId || !targetCardId || sourceCardId === targetCardId) return { moved: 0, cleared: 0 };
  const overlays = await loadCardProposals(sourceCardId);
  let moved = 0;
  let cleared = 0;
  for (const [editorUserId, overlay] of Object.entries(overlays)) {
    const sourceRecord = overlay.expectedCurrent;
    if (sourceRecord.reviewClaim) throw new Error('одне з доповнень саме розглядають — завершіть розгляд і повторіть');
    // eslint-disable-next-line no-await-in-loop
    const current = await updateProfileProposalAdapter.get({ cardId: targetCardId, createdBy: editorUserId });
    const { changes, touched } = planCardProposalsTransfer({
      sourceRecord, targetChanges: current?.proposal.changes, targetCard,
    });
    if (touched.length) {
      // eslint-disable-next-line no-await-in-loop
      await savePlannedProposal({ editorUserId, targetCard, sourceRecord, current, changes, touched, actorUid });
      moved += touched.length;
    }
    // eslint-disable-next-line no-await-in-loop
    cleared += await clearSourceProposals({ sourceCardId, editorUserId, record: sourceRecord });
  }
  return { moved, cleared };
};
