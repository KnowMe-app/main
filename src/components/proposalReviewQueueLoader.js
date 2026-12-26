// Читання черги пропозицій частинами.
//
// Доти кожне відкриття, рішення й повернення з картки качало обидва корені
// пропозицій цілком (~1 МБ на понад тисячу записів) заради двадцяти карток на
// екрані. Тепер черга — це перелік адрес із часом правки (самі ключі), а
// записи, анкети й імена читаються лише для відкритої сторінки й лежать у
// памʼяті вкладки. На пристрій нічого не пишеться: тут контакти анкет.
import { get, ref } from 'firebase/database';

import { ADMIN_UIDS, READONLY_ADMIN_UIDS } from 'utils/accessLevel';
import { listPendingCardSaves, subscribePendingCardSaves } from 'utils/adminCardPendingSaves';
import { listOverlayDecisions, subscribeOverlayDecisions } from 'utils/adminOverlayPendingDecisions';
import { readPendingOverlayCard } from 'utils/multiAccountEdits';
import { createPagedRecords } from 'utils/pagedRecords';
import { backfillProfileDraftCards, getProfileDraftCardPath } from 'utils/profileDraftCard';
import { hasFilledProfileDraftData } from 'utils/profileDraftContent';
import { INDEXABLE_DRAFT_STATUSES } from 'utils/profileDraftIndexing';
import { loadProfileMutation } from 'utils/profileMutations';
import { profileProposalService } from 'utils/profileProposalRepository';
import { profileProposalPaths } from 'utils/profileProposalStoragePaths';
import { draftProposalToRecentCard } from 'utils/recentChangesList';
import { auth, database, fetchMatchingCardsByIds, fetchUsersByIds } from './config';
import { listNodeKeys } from './flowOwnersRemote';

export const PROPOSAL_PAGE_SIZE = 10;
// Довше показане не тримаємо: рішення ухвалюють про чинні значення.
export const PROPOSAL_QUEUE_TTL_MS = 10 * 60 * 1000;

// Імʼя береться з картки стрічки: коштує на два порядки менше за анкету.
export const describeCard = card => {
  if (!card) return '';
  return [card.name, card.surname, card.surnameShort]
    .map(value => (Array.isArray(value) ? value[value.length - 1] : value))
    .map(value => String(value ?? '').trim())
    .filter(Boolean)
    .join(' ');
};

const readValue = async path => {
  const snapshot = await get(ref(database, path));
  return snapshot.exists() ? snapshot.val() : null;
};

const refKey = (operation, cardId, createdBy = '') => `${operation}:${cardId}:${createdBy}`;

const readCreateRefs = async () => {
  const creators = await listNodeKeys(profileProposalPaths.create);
  const lists = await Promise.all(creators.map(async createdBy => (
    (await listNodeKeys(`${profileProposalPaths.create}/${createdBy}`)).map(cardId => ({ cardId, createdBy }))
  )));
  const refs = await Promise.all(lists.flat().map(async ({ cardId, createdBy }) => {
    const item = { key: refKey('create', cardId, createdBy), operation: 'create', cardId, createdBy };
    // Час правки чернетки — у її публічній картці.
    const cardUpdatedAt = await readValue(`${getProfileDraftCardPath(cardId)}/updatedAt`).catch(() => null);
    if (cardUpdatedAt) return { ...item, updatedAt: Number(cardUpdatedAt) };
    // Без картки лишаються прийняті чернетки (їхній запис — архів, у черзі йому
    // не місце) й заведені до появи карток: питаємо сам запис.
    const recordPath = `${profileProposalPaths.create}/${createdBy}/${cardId}`;
    const [status, updatedAt] = await Promise.all([
      readValue(`${recordPath}/status`), readValue(`${recordPath}/updatedAt`),
    ]);
    if (status === 'accepted') return null;
    return { ...item, updatedAt: Number(updatedAt) || 0, withoutCard: true };
  }));
  return refs.filter(Boolean);
};

// Час доповнень знає перелік карток кожного дописувача (`byEditor`). Корінь
// того переліку не читається, тож питаємо відомих: авторів чернеток і адмінів.
const readUpdateRefs = async editorIds => {
  const [cardIds, ...targets] = await Promise.all([
    listNodeKeys(profileProposalPaths.update),
    ...editorIds.map(uid => readValue(`${profileProposalPaths.byEditor}/${uid}`).catch(() => null)),
  ]);
  return cardIds.map(cardId => ({
    key: refKey('update', cardId), operation: 'update', cardId,
    // Невідомий дописувач — теж догори: загубити чужу правку в кінці черги
    // гірше, ніж показати її зарано.
    updatedAt: Math.max(0, ...targets.map(target => Number(target?.[cardId]) || 0)) || Infinity,
  }));
};

const sortNewestFirst = refs => refs.sort((left, right) => {
  if (left.updatedAt === right.updatedAt) return left.key.localeCompare(right.key);
  return right.updatedAt > left.updatedAt ? 1 : -1;
});

const readQueueRefs = async () => {
  const creates = await readCreateRefs();
  const editorIds = [...new Set([
    ...creates.map(item => item.createdBy), ...ADMIN_UIDS, ...READONLY_ADMIN_UIDS,
  ])];
  return sortNewestFirst([...creates, ...await readUpdateRefs(editorIds)]);
};

const createQueue = refs => {
  let cards = {};
  const projections = {};
  const authorNames = {};
  const knownAuthors = new Set();
  const creatorByCard = new Map(refs
    .filter(item => item.operation === 'create').map(item => [item.cardId, item.createdBy]));

  const readCreate = async ({ cardId, createdBy, withoutCard }) => {
    const draft = await profileProposalService.getDraft({ operation: 'create', cardId, createdBy });
    if (draft && withoutCard && ADMIN_UIDS.includes(auth?.currentUser?.uid)) {
      loadProfileMutation(createdBy, cardId)
        .then(record => backfillProfileDraftCards(database, [record]))
        .catch(error => console.warn('[proposalReviewQueue] картку чернетки не дописано', error));
    }
    // Порожня чернетка (форму відкрили й покинули) — не пропозиція: адмінові в
    // ній нема чого вирішувати. Запис лишається в базі, у черзі його немає.
    if (draft?.status !== 'pendingReview' || !hasFilledProfileDraftData(draft.data)) return null;
    return { operation: 'create', key: draft.id, entry: draft, authors: [createdBy] };
  };

  // Доповнення групуються за карткою, щоб адмін бачив усіх авторів разом.
  const readUpdate = async ({ cardId }) => {
    const entry = await readPendingOverlayCard(cardId);
    return entry && { operation: 'update', key: cardId, entry, authors: entry.editorIds };
  };

  const linkDraft = async item => {
    const { cardUserId, recordsByEditor } = item.entry;
    const createdBy = creatorByCard.get(cardUserId);
    if (projections[cardUserId] || !createdBy) return item;
    const draft = await profileProposalService.getDraft({ operation: 'create', cardId: cardUserId, createdBy });
    if (!draft || !INDEXABLE_DRAFT_STATUSES.has(draft.status)) return item;
    const linkedIds = Object.values(recordsByEditor || {})
      .map(record => record?.proposal?.targetCreateProposalId).filter(Boolean);
    return linkedIds.length === 0 || linkedIds.includes(draft.id) ? { ...item, targetDraft: draft } : item;
  };

  const readEntries = async missing => {
    const items = await Promise.all(missing.map(item => (
      item.operation === 'create' ? readCreate(item) : readUpdate(item)
    )));
    const updateIds = items.filter(item => item?.operation === 'update').map(item => item.entry.cardUserId);
    const authorIds = [...new Set(items.flatMap(item => item?.authors || []))].filter(uid => !knownAuthors.has(uid));
    const [found, authors] = await Promise.all([
      updateIds.length ? fetchMatchingCardsByIds(updateIds) : { cards: {} },
      // Автор — людина, а не uid: імʼя з його картки, а без картки — сам uid.
      authorIds.length ? fetchMatchingCardsByIds(authorIds).catch(() => ({ cards: {} })) : { cards: {} },
    ]);
    updateIds.forEach(id => { projections[id] = found.cards?.[id]; });
    authorIds.forEach(uid => {
      knownAuthors.add(uid);
      const name = describeCard(authors.cards?.[uid]);
      if (name) authorNames[uid] = name;
    });
    const linked = await Promise.all(items.map(item => (item?.operation === 'update' ? linkDraft(item) : item)));

    // Анкети — повністю й повз спільний кеш: кешована картка могла відстати.
    const profileIds = [];
    const nextCards = {};
    linked.filter(Boolean).forEach(item => {
      const draft = item.operation === 'create' ? item.entry : item.targetDraft;
      const card = draft && draftProposalToRecentCard(draft);
      if (card) nextCards[card.userId] = card;
      else if (item.operation === 'update') profileIds.push(item.entry.cardUserId);
    });
    if (profileIds.length) {
      Object.assign(nextCards, await fetchUsersByIds(profileIds, { skipCache: true }).catch(error => {
        console.warn('[proposalReviewQueue] анкети не прочитано', error);
        return {};
      }));
    }
    cards = { ...cards, ...nextCards };
    return missing.map((item, index) => (
      linked[index] && { ...linked[index], projection: projections[item.cardId] }
    ));
  };

  const pages = createPagedRecords({ refs, pageSize: PROPOSAL_PAGE_SIZE, readRecords: readEntries });

  return {
    loadPage: async page => {
      const { records, ...totals } = await pages.loadPage(page);
      return { entries: records, cards, authorNames: { ...authorNames }, ...totals };
    },
    // Рішення по чернетці міняє й доповнення до неї, тож забуваються обидва.
    forget: ({ cardId }) => {
      pages.forget(item => item.cardId === cardId);
      const { [cardId]: stale, ...rest } = cards;
      cards = rest;
    },
    rememberCards: next => { cards = { ...cards, ...next }; },
  };
};

/**
 * Список чернеток на екрані створення анкет.
 *
 * На відміну від черги пропозицій, тут стоять і повернуті авторам, і порожні
 * чернетки: адмін відкриває їх звідси, зокрема щоб видалити.
 */
const createDraftList = refs => {
  const pages = createPagedRecords({
    refs,
    pageSize: PROPOSAL_PAGE_SIZE,
    readRecords: missing => Promise.all(missing.map(async ({ createdBy, cardId }) => {
      const record = await loadProfileMutation(createdBy, cardId);
      return record?.operation === 'create' && !['accepted', 'accepting'].includes(record.status) ? record : null;
    })),
  });
  return {
    loadPage: async page => {
      const { records, ...totals } = await pages.loadPage(page);
      return { drafts: records, ...totals };
    },
    forget: ({ cardId, createdBy }) => {
      const isDraft = item => item.cardId === cardId;
      pages.forget(isDraft);
      // Щойно заведеної чернетки перелік ще не знає.
      if (createdBy && !pages.has(isDraft)) {
        pages.addFirst({ key: refKey('create', cardId, createdBy), operation: 'create', cardId, createdBy });
      }
    },
  };
};

// Памʼять вкладки: одна на всі повернення з карток, поки не застаріла.
const keepInTab = open => {
  let current = null;
  return {
    open: ({ fresh = false } = {}) => {
      const uid = auth?.currentUser?.uid || '';
      if (fresh || !current || current.uid !== uid || Date.now() - current.at > PROPOSAL_QUEUE_TTL_MS) {
        const opened = { uid, at: Date.now() };
        opened.pages = open().then(list => {
          opened.list = list;
          return list;
        }, error => {
          if (current === opened) current = null;
          throw error;
        });
        current = opened;
      }
      return current.pages;
    },
    // Одразу, без черги промісів: екран, на який повертаються, читає список
    // тієї ж миті.
    forget: card => {
      if (current?.list) current.list.forget(card);
      else current?.pages.then(list => list.forget(card), () => {});
    },
    reset: () => { current = null; },
  };
};

const reviewQueue = keepInTab(async () => createQueue(await readQueueRefs()));
const draftList = keepInTab(async () => createDraftList(sortNewestFirst(await readCreateRefs())));

export const openProposalReviewQueue = reviewQueue.open;
export const openDraftReviewList = draftList.open;

/** Картку змінили чи вирішили: обидва списки прочитають її наново. */
export const forgetReviewedCard = card => {
  reviewQueue.forget(card);
  draftList.forget(card);
};

// Правки й рішення з форми доходять до бази у фоні кілька секунд. Повернення
// до списку могло прочитати картку раніше за запис, і старе лишалось у памʼяті
// вкладки. Тож щойно запис знято з пристрою, картка читається наново.
const settledListeners = new Set();
let waiting = new Map();

/** Що з форми ще не дійшло до бази: рішення «ОК» / «×» і правки полів. */
export const readUnsentReviewEdits = () => {
  const uid = auth?.currentUser?.uid || '';
  const decisions = listOverlayDecisions(uid);
  const saves = listPendingCardSaves(uid);
  waiting = new Map([
    ...decisions.map(({ key, at, decision }) => [`decision:${key}@${at}`, decision.cardUserId]),
    ...saves.map(({ cardId, at }) => [`save:${cardId}@${at}`, cardId]),
  ]);
  return { uid, decisions, savedCardIds: saves.map(({ cardId }) => cardId) };
};

const forgetSettledCards = () => {
  const before = waiting;
  readUnsentReviewEdits();
  const settled = [...before].filter(([key]) => !waiting.has(key)).map(([, cardId]) => cardId);
  if (!settled.length) return;
  [...new Set(settled)].forEach(cardId => forgetReviewedCard({ cardId }));
  settledListeners.forEach(listener => listener());
};
subscribeOverlayDecisions(forgetSettledCards);
subscribePendingCardSaves(forgetSettledCards);

export const subscribeSettledReviewEdits = listener => {
  settledListeners.add(listener);
  return () => settledListeners.delete(listener);
};

export const resetProposalReviewQueue = () => {
  reviewQueue.reset();
  draftList.reset();
};
