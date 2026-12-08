/*
 * «Нещодавні» на `AddNewProfile` — картки, з якими щойно працювали, від
 * найновіших: сьогоднішні, потім учорашні й далі.
 *
 * Запис, що змінився, живе в одному з двох місць (`utils/profileRecordSource`):
 * готова анкета ставить `profileWorkflow/{id}/lastAction` на кожне збереження
 * форми адміна, а чернетка — свій `updatedAt` (`createdAt`, поки її ще не
 * правили). «Остання дія» у «Усіх картках» бачить лише перше, і щойно
 * заведена чернетка чи анкета з імпорту там не стояла зовсім. Тут обидва
 * джерела зливаються в один перелік за часом зміни.
 */

import { readFieldTimestamp } from './cardListQuery';
import { INDEXABLE_DRAFT_STATUSES } from './profileDraftIndexing';
import { hasFilledProfileDraftData } from './profileDraftContent';

export const RECENT_CHANGES_FILTER = 'RECENT_CHANGES';

// Скільки готових анкет за останньою дією читати: одне вікно «що було
// нещодавно», а не вся база. Чернетки додаються всі активні.
export const RECENT_CHANGES_CARD_LIMIT = 100;

const draftChangeTime = proposal => readFieldTimestamp(proposal?.updatedAt)
  ?? readFieldTimestamp(proposal?.createdAt)
  ?? 0;

/**
 * Чернетка як картка списку — з тими самими позначками джерела, що й чернетка
 * з видачі пошуку (`expandProfileDraft` у `config.js`), щоб форма перечитувала
 * й писала її за адресою чернетки, а не у вузли готової анкети.
 */
export const draftProposalToRecentCard = proposal => {
  const cardId = String(proposal?.reservedCardId || proposal?.cardId || '').trim();
  if (!cardId || proposal?.operation !== 'create' || !INDEXABLE_DRAFT_STATUSES.has(proposal.status)) return null;
  if (!hasFilledProfileDraftData(proposal.data)) return null;
  const data = Object.fromEntries(Object.entries(proposal.data).filter(([key]) => !key.startsWith('__')));
  return {
    ...data,
    userId: cardId,
    __profileMutationOperation: 'create',
    __profileMutationStatus: proposal.status,
    __profileMutationCreatedBy: proposal.createdBy,
    __profileMutationRevision: Number(proposal.revision) || 0,
    ...(proposal.id ? { __profileMutationProposalId: proposal.id } : {}),
  };
};

/**
 * Один перелік від найновішої зміни: `[{ card, changedAt }]`. Час зміни
 * лежить поруч із карткою, а не в ній: картку з цього списку відкривають у
 * формі, і зайве поле поїхало б у збереження анкети.
 *
 * Якщо чернетку вже опублікували й анкета з тим самим id є серед готових,
 * показується анкета: вона й є чинний запис. Рівні часи — за id, щоб
 * порядок не стрибав між завантаженнями.
 */
export const buildRecentChanges = ({ cards = [], drafts = [] } = {}) => {
  const byId = new Map();
  drafts.forEach(proposal => {
    const card = draftProposalToRecentCard(proposal);
    if (!card) return;
    const changedAt = draftChangeTime(proposal);
    const previous = byId.get(card.userId);
    if (!previous || changedAt > previous.changedAt) byId.set(card.userId, { card, changedAt });
  });
  cards.forEach(card => {
    const userId = String(card?.userId || '').trim();
    if (!userId) return;
    byId.set(userId, { card: { ...card, userId }, changedAt: readFieldTimestamp(card.lastAction) ?? 0 });
  });
  return [...byId.values()].sort((a, b) => (
    b.changedAt - a.changedAt || String(a.card.userId).localeCompare(String(b.card.userId))
  ));
};

/** Порядок id для показу: від найновішої зміни (`getChangedAt(id)` — мс). */
export const sortIdsByRecentChange = (ids, getChangedAt) => {
  const time = id => {
    const value = Number(getChangedAt(id));
    return Number.isFinite(value) ? value : 0;
  };
  return [...ids].sort((a, b) => time(b) - time(a) || String(a).localeCompare(String(b)));
};
