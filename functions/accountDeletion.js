'use strict';

const {
  PROFILE_PROPOSAL_ARCHIVE,
  LEGACY_PROFILE_PROPOSAL_PATHS: legacyProposalPaths,
  UNIFIED_PROFILE_PROPOSAL_PATHS: unifiedProposalPaths,
} = require('./profileProposalStorage');
const {
  archivedDraftOwners,
  buildArchiveProposalCleanup,
  buildContributorUpdates,
  buildDraftOwnerUpdates,
  buildLiveProposalCleanup,
  isHistoryActor,
} = require('./profileProposalCleanup');

/**
 * Видалення акаунта у два кроки: людина видаляє свій акаунт входу й ховає
 * анкету (`requestAccountDeletion`), а адмін потім очищає базу цілком
 * (`purgeAccountData`). Нижче — що саме стирає очищення.
 *
 * Чому на сервері, а не в браузері: анкета акаунта лежить у пʼяти вузлах, а її
 * сліди — ще в двох десятках місць (`searchId`, `searchKey`, реакції, памʼятки,
 * посилання, фото, заявки на унікальність) і, головне, **у чужих даних**: лайк
 * агенції на цю картку лежить під агенцією, відгук цієї людини — під чужою
 * карткою. Правила бази власникові чуже не відкривають, а адмін-SDK правил не
 * питає, тож тут видалення повне й одним викликом, а правил під нього
 * викочувати не треба.
 *
 * Чистимо обидва боки:
 * - **своє** — анкета, власні `multiData/*\/{uid}`, фото, посилання;
 * - **чуже про цю людину** — реакції, позначки, нотатки, лічильники контактів,
 *   «лише для вподобаних», графіки інших власників, які називають її картку;
 * - **її сліди на чужих картках** — шари доповнень, записи журналу правок,
 *   публічні відгуки, які вона писала (разом з прапорцем `hasPublicReview`,
 *   якщо під карткою більше нічого не лишилось), права спільного доступу;
 * - **чернетки, які вона завела**: картка-чернетка без авторки нікому не
 *   належить, тож іде так само, як анкета, — з індексів, заявок і чужих
 *   реакцій теж. Але лише доведені сервером (`verifyDraftCardIds`): перелік
 *   чернеток пише клієнт, і повірити йому означало б дати стерти чужу анкету.
 *
 * Модуль чистий (без Firebase): `index.js` дає йому базу, сховище й Auth, а
 * `test/accountDeletion.test.js` перевіряє склад і порядок без мережі.
 */

// Ті самі, що в `src/utils/accessLevel.js`. Адмінів і спільний акаунт
// інспектора самовидалення не стосується: один дотик знищив би доступ до
// адмінки або тестовий акаунт усієї команди.
const ADMIN_UIDS = Object.freeze(['3LiD7JGCJTSJoVMU7fdR1ZrcIZH2', '0ghb1LphfASV0Y3b6J010v4CDyD2']);
const READONLY_ADMIN_UIDS = Object.freeze(['vtDxkDMjCwYuTDqTUnZsO29bpQr1']);
const PROTECTED_UIDS = Object.freeze([...ADMIN_UIDS, ...READONLY_ADMIN_UIDS]);

// Чергу бачить і інспектор (лише читання), а очищення запускає повний адмін:
// воно пише в базу від імені всіх, чиї реакції й позначки знімає.
const canViewDeletionQueue = uid => PROTECTED_UIDS.includes(uid);
const canPurgeAccounts = uid => ADMIN_UIDS.includes(uid);

const PROFILE_NODE_ROOTS = Object.freeze([
  'matchingCards',
  'profileDetails',
  'profileContacts',
  'profileWorkflow',
  'profileTechnical',
]);

// `multiData/{вузол}/{власник}/{картка}`: що вела сама людина — знімається
// цілком (`{власник}` = uid), а що інші вели про видалені картки — точково
// (`{картка}` ∈ видалених). Обидва боки читаються одним обходом вузла.
const OWNER_CARD_NODES = Object.freeze([
  'favorites',
  'dislikes',
  // Сховані програми (`/matching` → «Програми»): `{власник}/{картка}/{програма}`.
  'programDislikes',
  'getInTouch',
  'writer',
  'comments',
  'contactViews',
  'stimulation',
  'stimulationSchedule',
  'stimulationShortcuts',
  'flow',
]);

// Решта вузлів, що лежать під самою людиною або під її карткою.
const OWNED_MULTIDATA_NODES = Object.freeze([
  ...OWNER_CARD_NODES,
  'likedAudience',
  'searchQueries',
  'programs',
  'profileShareSlots',
  'profileMutations',
  'profileMutationOwners',
  'profileMutationHistory',
  'edits',
  'editsByEditor',
  'editsHistory',
]);

// Пакет одного `update`: тисячі шляхів одним записом RTDB приймає, але
// відмова тоді забирає все разом. Порціями — і збій видно по кроку.
const UPDATE_CHUNK = 400;

const isValidUid = uid => typeof uid === 'string' && /^[A-Za-z0-9]{20,128}$/.test(uid);

const isProtectedUid = uid => PROTECTED_UIDS.includes(uid);

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const toIdSet = ids => (ids instanceof Set ? ids : new Set(ids));

/** Кандидати в чернетки людини (`multiData/profileMutations/{uid}/{картка}`) — ще не перевірені. */
const listDraftCardIds = drafts => Object.keys(isPlainObject(drafts) ? drafts : {})
  .filter(id => /^[A-Za-z0-9_-]{1,128}$/.test(id));

/**
 * Які з кандидатів справді чернетки цієї людини — і лише її.
 *
 * Запис `profileMutations/{uid}/{картка}` пише сам клієнт, і правила не
 * питають, чия це картка: будь-хто може завести «чернетку» під id чужої
 * анкети, а `profileMutationOwners` — перебити. Повіривши цьому переліку,
 * видалення стерло б чужу анкету, фото й чужі реакції на неї. Тому id
 * чернеткою вважається лише тоді, коли сервер сам це довів:
 * - запис має форму чернетки (`operation: 'create'`, `createdBy` і `cardId`
 *   збігаються);
 * - це не акаунт, не службовий uid і не сама людина;
 * - під id немає жодного вузла готової анкети — у чернетки їх немає, а в
 *   прийнятої чи заведеної адміном картки є;
 * - немає Auth-акаунта з таким id;
 * - ніхто інший не має чернетки або покажчика з тим самим id у старому,
 *   новому чи архівному сховищі. Чуже доповнення до нашої чернетки саме
 *   собою не є іншою чернеткою.
 * Не пройшов — знімається лише власний запис людини (`profileMutations/{uid}`
 * іде в `buildOwnedPaths` цілком), а картка й усе навколо лишаються.
 */
const verifyDraftCardIds = async (deps, uid, drafts, archive) => {
  const live = archive?.live;
  const liveDrafts = live?.heads?.create?.[uid];
  const candidates = [...new Set([...listDraftCardIds(drafts), ...listDraftCardIds(liveDrafts)])];
  if (!candidates.length) return [];
  const [allMutations, owners] = await Promise.all([
    deps.read(legacyProposalPaths.create), deps.read(legacyProposalPaths.owners),
  ]);
  const draftRoots = [allMutations, live?.heads?.create].filter(isPlainObject);
  const recordedOwners = archivedDraftOwners(archive);
  const verified = [];
  for (const id of candidates) {
    if (id === uid || isProtectedUid(id)) continue;
    const copies = [drafts?.[id], liveDrafts?.[id]].filter(record => record !== null && record !== undefined);
    if (!copies.length || copies.some(record => (
      !isPlainObject(record) || record.operation !== 'create' || record.createdBy !== uid || record.cardId !== id
    ))) continue;
    const sharedWithOthers = draftRoots.some(root => Object.entries(root)
      .some(([creator, cards]) => creator !== uid && isPlainObject(cards) && Object.prototype.hasOwnProperty.call(cards, id)));
    if (sharedWithOthers) continue;
    const foreignPointer = [owners?.[id], live?.owners?.[id], archive?.legacyRelationships?.profileMutationOwners?.[id]]
      .some(owner => owner != null && owner !== uid);
    if (foreignPointer || [...(recordedOwners.get(id) || [])].some(owner => owner !== uid)) continue;
    // eslint-disable-next-line no-await-in-loop
    const nodes = await Promise.all(PROFILE_NODE_ROOTS.map(root => deps.read(`${root}/${id}`)));
    if (nodes.some(value => value !== null && value !== undefined)) continue;
    let isAccount = true;
    try {
      // eslint-disable-next-line no-await-in-loop
      await deps.getAuthUser(id);
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') throw error;
      isAccount = false;
    }
    if (isAccount) continue;
    verified.push(id);
  }
  return verified;
};

/** Шляхи, які видаляються цілком. */
const buildOwnedPaths = (uid, cardIds = [uid]) => {
  const cards = [...toIdSet([uid, ...cardIds])];
  return [
    ...cards.flatMap(id => PROFILE_NODE_ROOTS.map(root => `${root}/${id}`)),
    ...OWNED_MULTIDATA_NODES.map(node => `multiData/${node}/${uid}`),
    ...cards.flatMap(id => [
      `multiData/profileMutationOwners/${id}`,
      `multiData/profileMutationHistory/${id}`,
      `multiData/edits/${id}`,
      `multiData/editsHistory/${id}`,
      `multiData/programs/${id}`,
      // Лічильник колишніх сповіщень донорці «вашу анкету вподобали» (14.11,
      // прибрано 15.11): записи, що встигли лягти, теж належать людині.
      `likeNotifications/${id}`,
      // Публічні відгуки про людину: картки, до якої вони, більше немає.
      `comments/${id}`,
    ]),
    // Legacy-копія анкети: застосунок її не читає, але дані там ще лежать, і
    // «профіль видалено» мусить означати й її.
    `users/${uid}`,
    `usersIndex/${uid}`,
    // Межі відправок листів підтвердження цього акаунта.
    `emailVerificationSends/byUid/${uid}`,
    // Токени push-сповіщень пристроїв цього акаунта.
    `pushTokens/${uid}`,
    // Позначка другорядного акаунта (`accountMerge.js`).
    `accountAliases/${uid}`,
  ];
};

/**
 * Знімає видалені id з одного значення поля `searchId` (`id | [id, ...]`).
 * `undefined` — значення не змінилось.
 */
const stripIdsFromSearchIdValue = (value, ids) => {
  if (typeof value === 'string') return ids.has(value) ? null : undefined;
  if (Array.isArray(value)) {
    if (!value.some(item => ids.has(item))) return undefined;
    const rest = value.filter(item => item != null && !ids.has(item));
    if (!rest.length) return null;
    return rest.length === 1 ? rest[0] : rest;
  }
  return undefined;
};

/**
 * `searchId`: ключ — саме значення, поле лежить у ньому, і за тим самим
 * значенням може стояти чужа анкета, тож знімається id, а не ключ. Записи
 * старої форми (рядок чи масив прямо під ключем) — так само.
 */
const buildSearchIdUpdates = (searchIdRoot, cardIds) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  Object.entries(searchIdRoot || {}).forEach(([valueKey, entry]) => {
    if (isPlainObject(entry)) {
      Object.entries(entry).forEach(([field, value]) => {
        const next = stripIdsFromSearchIdValue(value, ids);
        if (next !== undefined) updates[`searchId/${valueKey}/${field}`] = next;
      });
      return;
    }
    const next = stripIdsFromSearchIdValue(entry, ids);
    if (next !== undefined) updates[`searchId/${valueKey}`] = next;
  });
  return updates;
};

/**
 * Бакети `{корінь}/{індекс}/{бакет}/{id}` — і `searchKey/users`, і зрізи
 * доступу `searchKeySets/{набір}/{індекс}/{бакет}/{id}` (там на рівень
 * глибше). Обходимо будь-яку глибину до трьох рівнів над id.
 */
const buildBucketUpdates = (root, prefix, cardIds, depth) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  const walk = (node, path, level) => {
    if (!isPlainObject(node)) return;
    if (level === depth) {
      Object.keys(node).forEach(key => {
        if (ids.has(key)) updates[`${path}/${key}`] = null;
      });
      return;
    }
    Object.entries(node).forEach(([key, child]) => walk(child, `${path}/${key}`, level + 1));
  };
  walk(root, prefix, 0);
  return updates;
};

const buildSearchKeyUpdates = (usersRoot, cardIds) => buildBucketUpdates(usersRoot, 'searchKey/users', cardIds, 2);

const buildSearchKeySetUpdates = (setsRoot, cardIds) => buildBucketUpdates(setsRoot, 'searchKeySets', cardIds, 3);

/** Заявки на унікальність, які тримають видалені картки (`profileIdentityClaims/{ключ}` = id). */
const buildIdentityClaimUpdates = (claimsRoot, cardIds) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  Object.entries(claimsRoot || {}).forEach(([key, owner]) => {
    if (ids.has(owner)) updates[`multiData/profileIdentityClaims/${key}`] = null;
  });
  return updates;
};

/**
 * Позначки інших власників про видалені картки: `{вузол}/{власник}/{картка}`.
 * Стара, перевернута форма `getInTouch` (`{власник}/{значення}/{картка}: true`)
 * лежить на рівень глибше — її теж знімаємо, інакше дата дзвінка на картку,
 * якої немає, висіла б у списку «кому дзвонити».
 */
const buildOwnerCardUpdates = (node, nodeRoot, uid, cardIds) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  Object.entries(nodeRoot || {}).forEach(([ownerId, cards]) => {
    if (ownerId === uid || !isPlainObject(cards)) return;
    Object.entries(cards).forEach(([key, value]) => {
      if (ids.has(key)) {
        updates[`multiData/${node}/${ownerId}/${key}`] = null;
        return;
      }
      if (node === 'getInTouch' && isPlainObject(value)) {
        Object.keys(value).forEach(nested => {
          if (ids.has(nested)) updates[`multiData/${node}/${ownerId}/${key}/${nested}`] = null;
        });
      }
    });
  });
  return updates;
};

/**
 * `likedAudience/{читач}/{власниця}`: свій перелік як читача знімає
 * `buildOwnedPaths`, а тут — записи, якими видалена власниця відкривала себе
 * іншим.
 */
const buildLikedAudienceUpdates = (likedRoot, uid, cardIds) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  Object.entries(likedRoot || {}).forEach(([viewerId, owners]) => {
    if (viewerId === uid || !isPlainObject(owners)) return;
    Object.keys(owners).forEach(ownerId => {
      if (ids.has(ownerId)) updates[`multiData/likedAudience/${viewerId}/${ownerId}`] = null;
    });
  });
  return updates;
};

/** Шари доповнень людини на чужих картках (`edits/{картка}/{редактор}`). */
const buildEditsUpdates = (editsRoot, uid, cardIds) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  Object.entries(editsRoot || {}).forEach(([cardId, editors]) => {
    if (ids.has(cardId) || !isPlainObject(editors)) return;
    if (Object.prototype.hasOwnProperty.call(editors, uid)) updates[`multiData/edits/${cardId}/${uid}`] = null;
  });
  return updates;
};

/** Чужі переліки доповнень, що називають видалені картки (`editsByEditor/{редактор}/{картка}`). */
const buildEditsByEditorUpdates = (root, uid, cardIds) => buildOwnerCardUpdates('editsByEditor', root, uid, cardIds);

/** Записи журналу правок, які людина лишила на чужих картках. */
const buildEditsHistoryUpdates = (historyRoot, uid, cardIds, path = legacyProposalPaths.updateHistory) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  Object.entries(historyRoot || {}).forEach(([cardId, entries]) => {
    if (ids.has(cardId) || !isPlainObject(entries)) return;
    Object.entries(entries).forEach(([entryId, entry]) => {
      if (isPlainObject(entry) && isHistoryActor(entry, uid)) {
        updates[`${path}/${cardId}/${entryId}`] = null;
      }
    });
  });
  return updates;
};

/**
 * Публічні відгуки, які людина писала під чужими картками, і відповіді на
 * них. Прапорець `hasPublicReview` картки правило бази тримає рівним
 * `comments/{id}.hasChildren()`, тож коли під карткою не лишилось нічого,
 * знімаємо й його — інакше картка обіцяла б відгук, якого немає.
 */
const buildPublicCommentUpdates = (commentsRoot, uid, cardIds) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  // `replies/{commentId}` не називає картки, а ключ відгуку пише клієнт, тож
  // той самий id може стояти й під чужим відгуком іншої картки. Відповідь
  // знімаємо лише тоді, коли **кожен** відгук із цим id — цієї людини.
  const foreignCommentIds = new Set();
  Object.values(commentsRoot || {}).forEach(comments => {
    if (!isPlainObject(comments)) return;
    Object.entries(comments).forEach(([commentId, comment]) => {
      if (!isPlainObject(comment) || comment.authorId !== uid) foreignCommentIds.add(commentId);
    });
  });
  Object.entries(commentsRoot || {}).forEach(([profileId, comments]) => {
    if (ids.has(profileId) || !isPlainObject(comments)) return;
    const ownIds = Object.keys(comments).filter(commentId => isPlainObject(comments[commentId]) && comments[commentId].authorId === uid);
    if (!ownIds.length) return;
    ownIds.forEach(commentId => {
      updates[`comments/${profileId}/${commentId}`] = null;
      if (!foreignCommentIds.has(commentId)) updates[`replies/${commentId}`] = null;
    });
    if (ownIds.length === Object.keys(comments).length) {
      updates[`matchingCards/${profileId}/hasPublicReview`] = null;
    }
  });
  return updates;
};

/** Чужий спільний доступ до реакцій людини (`profileTechnical/{хто}/multiDataSourceUserIds/{uid}`). */
const buildSharedAccessUpdates = (technicalRoot, uid, cardIds) => {
  const ids = toIdSet(cardIds);
  const updates = {};
  Object.entries(technicalRoot || {}).forEach(([ownerId, technical]) => {
    if (ids.has(ownerId) || !isPlainObject(technical)) return;
    const sources = technical.multiDataSourceUserIds;
    if (!isPlainObject(sources)) return;
    Object.keys(sources).forEach(sourceId => {
      if (sourceId === uid) updates[`profileTechnical/${ownerId}/multiDataSourceUserIds/${sourceId}`] = null;
    });
  });
  return updates;
};

/** Привʼязки Telegram до цього акаунта (`telegramAccounts/{tgId}`). */
/**
 * Журнал адміна (`adminActivity/events`, `functions/adminActivity.js`): події,
 * де людина — автор або картка, і ключі склейки з її id. Журнал зберігає імена
 * з картки (`actorInfo`/`cardInfo`), тож «профіль видалено» мусить означати й
 * їх, а не лише 30-денну ротацію.
 */
const buildAdminActivityUpdates = (eventsRoot, ids) => {
  const updates = {};
  Object.entries(isPlainObject(eventsRoot) ? eventsRoot : {}).forEach(([key, event]) => {
    if (isPlainObject(event) && (ids.has(event.actor) || ids.has(event.card))) updates[`adminActivity/events/${key}`] = null;
  });
  return updates;
};

const buildAdminActivityDedupUpdates = (dedupRoot, ids) => {
  const updates = {};
  Object.keys(isPlainObject(dedupRoot) ? dedupRoot : {}).forEach(key => {
    const [, actor, card] = key.split('~');
    if (ids.has(actor) || ids.has(card)) updates[`adminActivity/dedup/${key}`] = null;
  });
  return updates;
};

const buildTelegramUpdates = (accountsRoot, uid) => {
  const updates = {};
  Object.entries(accountsRoot || {}).forEach(([tgId, account]) => {
    if (!isPlainObject(account)) return;
    if (account.uid === uid) updates[`telegramAccounts/${tgId}`] = null;
    else if (account.previousUid === uid) updates[`telegramAccounts/${tgId}/previousUid`] = null;
  });
  return updates;
};

/** Токени посилань із слотів власниці (`multiData/profileShareSlots/{uid}/{0–4}`). */
const listShareTokens = slots => {
  const values = Array.isArray(slots) ? slots : Object.values(slots || {});
  return values
    .map(slot => (typeof slot === 'string' ? slot : slot && slot.token))
    .filter(token => typeof token === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(token));
};

const chunkUpdates = updates => {
  const entries = Object.entries(updates);
  const chunks = [];
  for (let index = 0; index < entries.length; index += UPDATE_CHUNK) {
    chunks.push(Object.fromEntries(entries.slice(index, index + UPDATE_CHUNK)));
  }
  return chunks;
};

const AUTH_NOT_FOUND = 'auth/user-not-found';

// Скільки шляхів одного кроку віддає аналіз: решту адмін бачить числом.
// Звичайна анкета дає десятки шляхів, а без стелі одна картка з тисячами
// реакцій роздула б відповідь функції.
const PLAN_PATHS_LIMIT = 200;

// Черга видалених акаунтів, які ще чекають на повне очищення адміном.
// Вузла в `database.rules.json` немає навмисно: корінь закритий, тож клієнт
// його не читає й не пише — лише функції (`requestAccountDeletion` ставить
// запис, `purgeAccountData` знімає, а адмін бачить чергу через
// `listPendingAccountDeletions`). Правил під це викочувати не треба.
const ACCOUNT_DELETIONS_ROOT = 'accountDeletions';

const readAuthUserOrNull = async (deps, uid) => {
  try {
    return await deps.getAuthUser(uid);
  } catch (error) {
    if (error && error.code === AUTH_NOT_FOUND) return null;
    throw error;
  }
};

/** Видаляє Auth-акаунт і перевіряє читанням, що його справді немає. */
const deleteAuthAndVerify = async (deps, uid) => {
  try {
    await deps.deleteAuthUser(uid);
  } catch (error) {
    // Повтор: акаунта вже немає — це й потрібно.
    if (!error || error.code !== AUTH_NOT_FOUND) throw error;
  }
  if (await readAuthUserOrNull(deps, uid)) throw new Error('auth user still exists after deleteUser');
};

/**
 * Причина видалення — необовʼязкове питання в модалці «Мого профілю».
 *
 * Кейс 14.11: людина шукала сурогатну маму, отримала порожню видачу й
 * видалила акаунт — а черга знала лише час запиту. Тепер у записі черги лежить
 * причина (код) і, за бажання, кілька слів людини. Відомі лише перелічені
 * коди; невідомий код — як відсутній (видалення важливіше за анкету про
 * нього, тож відмови через причину не буває), текст обрізається до 300
 * знаків і без керівних символів. Текст без коду — це «Інше». «Не хочу
 * вказувати» тексту не несе ніколи: людина відмовилась пояснювати, тож
 * написане до цього вибору не зберігаємо (22.12).
 */
const ACCOUNT_DELETION_REASONS = Object.freeze(['not_found', 'confusing', 'not_for_me', 'privacy', 'wanted_contact', 'other', 'prefer_not']);
const ACCOUNT_DELETION_REASON_TEXT_MAX = 300;

const normalizeAccountDeletionReason = ({ reason, reasonText } = {}) => {
  const code = typeof reason === 'string' && ACCOUNT_DELETION_REASONS.includes(reason) ? reason : '';
  if (code === 'prefer_not') return { reason: code };
  const text = typeof reasonText === 'string'
    // eslint-disable-next-line no-control-regex
    ? reasonText.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_DELETION_REASON_TEXT_MAX).trim()
    : '';
  if (!code && !text) return {};
  return { reason: code || 'other', ...(text ? { reasonText: text } : {}) };
};

/**
 * Останні запити пошуку людини (`multiData/searchQueries/{uid}`) — для
 * адмінського списку видалених: разом із причиною вони одразу показують кейс
 * на кшталт «Сурогатна мати → 0 карток → видалила акаунт».
 */
const pickRecentSearchQueries = (root, limit = 3) => (Array.isArray(root) ? root : Object.values(isPlainObject(root) ? root : {}))
  .map(entry => (typeof entry === 'string'
    ? { query: entry, updatedAt: 0 }
    : (isPlainObject(entry) ? entry : null)))
  .filter(entry => entry && typeof entry.query === 'string' && entry.query.trim())
  .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
  .slice(0, limit)
  .map(entry => ({
    query: entry.query,
    updatedAt: Number(entry.updatedAt) || 0,
    ...(Number.isFinite(entry.resultsCount) ? { resultsCount: entry.resultsCount } : {}),
    ...(typeof entry.intent === 'string' ? { intent: entry.intent } : {}),
    ...(typeof entry.intentChoice === 'string' ? { intentChoice: entry.intentChoice } : {}),
  }));

/**
 * Скільки секунд прожив акаунт входу до запиту на видалення.
 *
 * Кейс 20.12: сурогатна мати зареєструвалась о 16:14 і видалила акаунт о
 * 16:15 без причини — сповіщення не відрізняло «пішла за хвилину» від «пішла
 * через місяць». Час створення бере Auth (`metadata.creationTime`); немає
 * його або він у майбутньому — поля немає.
 */
const accountAgeSeconds = (authUser, now) => {
  const created = Date.parse(authUser && authUser.metadata ? authUser.metadata.creationTime : '');
  if (!Number.isFinite(created) || created > now) return null;
  return Math.floor((now - created) / 1000);
};

// Службові поля картки — не те, що людина заповнила сама. Версії й часи змін
// (`rev`, `reviewsAt`, `programsAt` — `src/utils/profileNodeSchema.js`) ставлять
// тригери, тож заповненості вони не означають; так само будь-яке `*At`.
const CARD_SERVICE_FIELDS = new Set([
  'feedDate', 'audience', 'role', 'userId', 'id', 'createdAt', 'createdAt2', 'updatedAt',
  'lastAction', 'lastLogin', 'hasPublicReview', 'reviewsAt', 'programsAt', 'rev', 'sortAt', 'cachedAt',
]);
const isCardServiceField = key => CARD_SERVICE_FIELDS.has(key) || /At$/.test(key);

/** Скільки полів анкети (картки стрічки) людина встигла заповнити. */
const countFilledCardFields = card => (isPlainObject(card)
  ? Object.entries(card).filter(([key, value]) => !isCardServiceField(key)
    && value !== null && value !== undefined && value !== '' && value !== false
    && !(Array.isArray(value) && value.length === 0)).length
  : 0);

const PUBLICATION_HISTORY_MS = 30 * 24 * 60 * 60 * 1000;
const PUBLICATION_STATES = Object.freeze(['feed', 'liked', 'hidden', 'never', 'none30d', 'unknown']);

/**
 * Що було з публікацією анкети до запиту на видалення (22.12, на прохання
 * власниці продукту: «максимум інформації»).
 *
 * Сама картка знає лише стан на зараз: «ніколи не публікувала» і «сховала
 * вчора» в ній однакові. Різницю бачить журнал `adminActivity/events`, але
 * лише за 30 днів, тож «ніколи» кажемо тільки про акаунт, молодший за журнал.
 * `events` — `null`, коли журнал не прочитався.
 */
const describePublicationHistory = ({ card, events, uid, accountAgeSec }) => {
  const own = (Array.isArray(events) ? events : []).filter(event => isPlainObject(event) && event.card === uid);
  const lastAt = type => own.filter(event => event.type === type).reduce((max, event) => Math.max(max, Number(event.t) || 0), 0);
  const publishedAt = lastAt('profile_published');
  const hiddenAt = lastAt('profile_hidden');
  const inFeed = isPlainObject(card) && typeof card.feedDate === 'string' && card.feedDate !== '';
  let publication = 'none30d';
  if (inFeed) publication = 'feed';
  else if (isPlainObject(card) && card.audience === 'liked') publication = 'liked';
  else if (publishedAt || hiddenAt) publication = 'hidden';
  else if (!Array.isArray(events)) publication = 'unknown';
  else if (Number.isFinite(accountAgeSec) && accountAgeSec * 1000 < PUBLICATION_HISTORY_MS) publication = 'never';
  return { publication, ...(publishedAt ? { publishedAt } : {}), ...(hiddenAt && !inFeed ? { hiddenAt } : {}) };
};

/** Знімок аналітики з наявного запису черги (для повтору). */
const pickDeletionSnapshot = entry => ({
  ...(typeof entry.wasPublished === 'boolean' ? { wasPublished: entry.wasPublished } : {}),
  ...(PUBLICATION_STATES.includes(entry.publication) ? { publication: entry.publication } : {}),
  ...(Number(entry.publishedAt) > 0 ? { publishedAt: Number(entry.publishedAt) } : {}),
  ...(Number(entry.hiddenAt) > 0 ? { hiddenAt: Number(entry.hiddenAt) } : {}),
  ...(Number.isFinite(entry.accountAgeSec) ? { accountAgeSec: entry.accountAgeSec } : {}),
  ...(Number.isFinite(entry.filledFields) ? { filledFields: entry.filledFields } : {}),
  ...(typeof entry.role === 'string' && entry.role ? { role: entry.role } : {}),
  ...(Array.isArray(entry.recentSearchQueries) && entry.recentSearchQueries.length
    ? { recentSearchQueries: pickRecentSearchQueries(entry.recentSearchQueries, 3) }
    : {}),
});

/**
 * Крок людини: «Видалити анкету» в «Моєму профілі».
 *
 * Людина видаляє **лише свій акаунт входу** й ховає анкету — повне
 * очищення бази (сама картка, індекси, чужі реакції й позначки, фото) робить
 * адмін окремим кроком (`purgeAccountData`), бо воно зачіпає дані багатьох
 * людей і має йти під наглядом. Тут:
 * - картка зникає зі стрічки (`feedDate: false`) і з кола «лише для
 *   вподобаних» (`audience` знімається): правила одразу закривають
 *   `profileDetails` і `profileContacts`, лишається сама картка, яку адмін
 *   прибере;
 * - знімки посилань без входу (`profileShares/{token}`) видаляються одразу:
 *   гість читає їх без входу, і посилання на видалений акаунт не мусить
 *   показувати анкету, поки адмін дійде до черги. Слоти й копії фото
 *   прибирає вже очищення;
 * - у чергу `accountDeletions/{uid}` лягає запис — його бачить адмін;
 * - Auth-акаунт видаляється, і функція перевіряє читанням, що його немає.
 *
 * Акаунт, уже вимкнений (зокрема адміном), не чіпаємо: callable пускає ще
 * живий токен вимкненого акаунта.
 *
 * @returns {Promise<{ status: 'requested'|'disabled', authDeleted: boolean }>}
 */
const requestAccountDeletion = async (deps, uid, { now = Date.now(), reason, reasonText } = {}) => {
  const authUser = await readAuthUserOrNull(deps, uid);
  if (authUser && authUser.disabled) return { status: 'disabled', authDeleted: false };

  const card = await deps.read(`matchingCards/${uid}`);
  const slots = await deps.read(`multiData/profileShareSlots/${uid}`).catch(() => null);
  const previous = await deps.read(`${ACCOUNT_DELETIONS_ROOT}/${uid}`).catch(() => null);
  // Аналітика для адміна — у самому записі черги: тригер сповіщень
  // (`classifyAccountDeletion`) бачить лише його, а очищення бази пізніше
  // зітре й історію пошуку. Збій читання видалення не зупиняє.
  const searchQueries = previous ? null : await deps.read(`multiData/searchQueries/${uid}`).catch(() => null);
  const recentSearchQueries = pickRecentSearchQueries(searchQueries, 3);
  const cardRoles = isPlainObject(card) ? card.role : null;
  const role = Array.isArray(cardRoles) ? cardRoles.filter(item => typeof item === 'string').join(',') : (typeof cardRoles === 'string' ? cardRoles : '');
  const accountAgeSec = accountAgeSeconds(authUser, now);
  const publicationEvents = previous || !deps.listActivityEvents
    ? null
    : await deps.listActivityEvents(now - PUBLICATION_HISTORY_MS, now).catch(() => null);
  // Повтор без причини не стирає ту, що людина дала першого разу, а нова
  // відповідь замінює попередню цілком: злиті по полях, вони лишали б старий
  // текст під новою причиною — і навіть під «Не хочу вказувати».
  const answer = normalizeAccountDeletionReason({ reason, reasonText });
  const answerToStore = answer.reason || !isPlainObject(previous) ? answer : normalizeAccountDeletionReason(previous);

  const updates = {
    [`${ACCOUNT_DELETIONS_ROOT}/${uid}`]: {
      // Повтор після збою не переписує час першого запиту: черга впорядкована
      // саме за ним.
      requestedAt: isPlainObject(previous) && Number.isFinite(previous.requestedAt) ? previous.requestedAt : now,
      via: 'self',
      ...answerToStore,
      // Повтор після збою знімка не переписує: перший запит уже прибрав
      // анкету зі стрічки, і «була опублікована» читалось би як «ні».
      ...(previous ? pickDeletionSnapshot(previous) : {
        wasPublished: isPlainObject(card) && typeof card.feedDate === 'string' && card.feedDate !== '',
        ...describePublicationHistory({ card, events: publicationEvents, uid, accountAgeSec }),
        filledFields: countFilledCardFields(card),
        ...(accountAgeSec !== null ? { accountAgeSec } : {}),
        ...(role ? { role } : {}),
        ...(recentSearchQueries.length ? { recentSearchQueries } : {}),
      }),
    },
  };
  // Порожньої картки не заводимо: `feedDate` у неіснуючому вузлі створив би
  // картку-привид з одним полем.
  if (isPlainObject(card)) {
    updates[`matchingCards/${uid}/feedDate`] = false;
    updates[`matchingCards/${uid}/audience`] = null;
  }
  listShareTokens(slots).forEach(token => { updates[`profileShares/${token}`] = null; });
  // Токени push — одразу: видалений акаунт не мусить отримувати сповіщень,
  // поки адмін дійде до черги.
  updates[`pushTokens/${uid}`] = null;
  await deps.update(updates);

  if (authUser) await deleteAuthAndVerify(deps, uid);
  await deps.update({ [`${ACCOUNT_DELETIONS_ROOT}/${uid}/authDeletedAt`]: now });
  return { status: 'requested', authDeleted: true };
};

/** Записи черги в порядку запиту — найстаріший першим. */
const listAccountDeletionQueue = queueRoot => Object.entries(isPlainObject(queueRoot) ? queueRoot : {})
  .filter(([uid, entry]) => isValidUid(uid) && isPlainObject(entry))
  .map(([uid, entry]) => ({
    uid,
    requestedAt: Number(entry.requestedAt) || 0,
    authDeletedAt: Number(entry.authDeletedAt) || 0,
    lastPurge: isPlainObject(entry.lastPurge) ? entry.lastPurge : null,
    ...normalizeAccountDeletionReason(entry),
    ...pickDeletionSnapshot(entry),
  }))
  .sort((a, b) => a.requestedAt - b.requestedAt || a.uid.localeCompare(b.uid));

/**
 * Крок адміна: повне очищення бази від видаленого акаунта.
 *
 * Помилка одного кроку не зупиняє решту — краще стерти все, що можна, ніж
 * лишити половину; про кожен збій кроку повертаємо назву. Запис у черзі
 * знімається лише після чистого прогону: інакше сповіщення в адмінці гасло б
 * над недочищеною базою. Збій лишає запис із `lastPurge`, і повтор безпечний —
 * кожен крок ідемпотентний.
 *
 * Auth-акаунт тут лише підстраховка: людина видалила його сама, але якщо той
 * крок упав посередині, очищення доводить справу до кінця.
 *
 * **Аналіз (`dryRun`)** — той самий прохід тими самими будівниками, але без
 * жодного запису: замість `update` кожен крок кладе свої шляхи в план, фото
 * лише рахуються (`deps.countFiles`), акаунт входу й Firestore-копії лише
 * перевіряються. Адмін бачить план очима й лише тоді запускає видалення.
 * Будівник один на обидва режими навмисно: окремий «аналізатор» розійшовся б
 * зі справжнім видаленням з першою ж правкою, і план показував би не те, що
 * стреться. Власні вузли в плані — лише ті, що справді лежать у базі
 * (`read` кожного шляху): порожній шлях адмінові нічого не каже.
 * Видалення після аналізу рахує все заново — між ними база могла змінитись.
 *
 * @param {object} deps
 * @param {(path: string) => Promise<any>} deps.read
 * @param {(updates: object) => Promise<void>} deps.update
 * @param {(prefix: string) => Promise<void>} deps.deleteFiles
 * @param {(uid: string) => Promise<void>} deps.deleteAuthUser
 * @param {(uid: string) => Promise<any>} deps.getAuthUser
 * @param {(uid: string) => Promise<void>} [deps.deleteLegacyDocs]
 * @param {(prefix: string) => Promise<number>} [deps.countFiles] — для аналізу
 * @param {(uid: string) => Promise<string[]>} [deps.listLegacyDocs] — для аналізу
 * @param {string} uid
 */
const purgeAccountData = async (deps, uid, { now = Date.now(), dryRun = false } = {}) => {
  const { read, deleteFiles } = deps;
  const failed = [];
  const counts = {};
  const plan = { steps: [], storage: [], authExists: false, legacyDocs: [] };
  // У режимі аналізу запис не йде нікуди — навіть випадковий.
  const update = dryRun
    ? async () => { throw new Error('dry run must not write'); }
    : deps.update;
  const step = async (name, run) => {
    try {
      await run();
    } catch (error) {
      failed.push(name);
      if (deps.log) deps.log(name, error);
    }
  };
  const apply = async (name, updates) => {
    const paths = Object.keys(updates);
    counts[name] = paths.length;
    if (dryRun) {
      if (paths.length) {
        plan.steps.push({
          step: name,
          count: paths.length,
          paths: paths.slice(0, PLAN_PATHS_LIMIT),
          // Що буде записано замість видаленого (`searchId` з кількома
          // анкетами під ключем лишає решту id), — щоб адмін бачив, що чужі
          // анкети не постраждають.
          kept: Object.fromEntries(paths
            .filter(path => updates[path] !== null)
            .slice(0, PLAN_PATHS_LIMIT)
            .map(path => [path, updates[path]])),
        });
      }
      return;
    }
    const chunks = chunkUpdates(updates);
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop
      await update(chunk);
    }
  };
  const sweep = (name, path, build) => step(name, async () => apply(name, build(await read(path))));

  // Спершу те, що треба прочитати, поки воно ще лежить.
  const slots = await read(`multiData/profileShareSlots/${uid}`).catch(() => null);
  const shareTokens = listShareTokens(slots);
  let archive;
  let drafts;
  let owners;
  let draftIds = [];
  await step('drafts', async () => {
    [drafts, owners, archive] = await Promise.all([
      read(`${legacyProposalPaths.create}/${uid}`),
      read(legacyProposalPaths.owners),
      read(PROFILE_PROPOSAL_ARCHIVE),
    ]);
    draftIds = await verifyDraftCardIds(deps, uid, drafts, archive);
  });
  // Без обох наборів чернеток видалення могло б стерти доказ, потрібний
  // для очищення посилань та фото після повторного запуску.
  if (failed.length) {
    return dryRun
      ? { dryRun: true, failed, plan, draftIds }
      : { failed, counts, complete: false, draftIds };
  }
  const cardIds = new Set([uid, ...draftIds]);

  // Лишаємо голови та покажчики власника, доки чистяться залежні дані.
  // Після збою повтор ще може довести, яким чернеткам належать файли та індекси.
  const live = archive?.live;
  const liveUpdates = buildLiveProposalCleanup(live, uid, cardIds);
  const sources = {
    [`${legacyProposalPaths.create}/${uid}`]: null,
    ...Object.fromEntries([...cardIds].map(id => [`${legacyProposalPaths.owners}/${id}`, null])),
    ...buildDraftOwnerUpdates(owners, legacyProposalPaths.owners, uid, cardIds),
  };
  const liveSources = Object.fromEntries(Object.entries(liveUpdates).filter(([path]) => (
    path === `${unifiedProposalPaths.create}/${uid}` || path.startsWith(`${unifiedProposalPaths.owners}/`)
  )));

  await step('auth', async () => {
    if (dryRun) {
      plan.authExists = Boolean(await readAuthUserOrNull(deps, uid));
      return;
    }
    await deleteAuthAndVerify(deps, uid);
  });
  await sweep('searchId', 'searchId', root => buildSearchIdUpdates(root, cardIds));
  await sweep('searchKey', 'searchKey/users', root => buildSearchKeyUpdates(root, cardIds));
  await sweep('searchKeySets', 'searchKeySets', root => buildSearchKeySetUpdates(root, cardIds));
  await sweep('identityClaims', 'multiData/profileIdentityClaims', root => buildIdentityClaimUpdates(root, cardIds));
  for (const node of OWNER_CARD_NODES) {
    // eslint-disable-next-line no-await-in-loop
    await sweep(node, `multiData/${node}`, root => buildOwnerCardUpdates(node, root, uid, cardIds));
  }
  await sweep('likedAudience', 'multiData/likedAudience', root => buildLikedAudienceUpdates(root, uid, cardIds));
  await sweep('adminActivity', 'adminActivity/events', root => buildAdminActivityUpdates(root, cardIds));
  await sweep('adminActivityDedup', 'adminActivity/dedup', root => buildAdminActivityDedupUpdates(root, cardIds));
  await sweep('edits', 'multiData/edits', root => buildEditsUpdates(root, uid, cardIds));
  await sweep('editsByEditor', 'multiData/editsByEditor', root => buildEditsByEditorUpdates(root, uid, cardIds));
  await sweep('editsHistory', 'multiData/editsHistory', root => buildEditsHistoryUpdates(root, uid, cardIds));
  await sweep('proposalHistory', legacyProposalPaths.createHistory, root => (
    buildEditsHistoryUpdates(root, uid, cardIds, legacyProposalPaths.createHistory)
  ));
  await sweep('proposalContributors', legacyProposalPaths.contributors, root => (
    buildContributorUpdates(root, legacyProposalPaths.contributors, uid, cardIds)
  ));
  await step('unifiedProposals', async () => apply('unifiedProposals', Object.fromEntries(
    Object.entries(liveUpdates).filter(([path]) => !Object.hasOwn(liveSources, path)),
  )));
  await step('proposalArchive', async () => apply('proposalArchive', buildArchiveProposalCleanup(archive, uid, cardIds)));
  await sweep('publicComments', 'comments', root => buildPublicCommentUpdates(root, uid, cardIds));
  await sweep('sharedAccess', 'profileTechnical', root => buildSharedAccessUpdates(root, uid, cardIds));
  await sweep('telegram', 'telegramAccounts', root => buildTelegramUpdates(root, uid));
  await step('profileShares', async () => {
    const updates = {};
    shareTokens.forEach(token => { updates[`profileShares/${token}`] = null; });
    await apply('profileShares', updates);
  });
  await step('nodes', async () => {
    let paths = [...new Set(buildOwnedPaths(uid, [...cardIds]))].filter(path => !Object.hasOwn(sources, path));
    if (dryRun) {
      const present = await Promise.all(paths.map(async path => {
        const value = await read(path);
        return value !== null && value !== undefined;
      }));
      paths = paths.filter((path, index) => present[index]);
    }
    const updates = {};
    paths.forEach(path => { updates[path] = null; });
    await apply('nodes', updates);
  });
  const storagePrefixes = [
    ...[...cardIds].map(id => `avatar/${id}/`),
    ...shareTokens.map(token => `profileShares/${token}/`),
  ];
  await step('storage', async () => {
    for (const prefix of storagePrefixes) {
      if (dryRun) {
        // eslint-disable-next-line no-await-in-loop
        const files = deps.countFiles ? await deps.countFiles(prefix) : null;
        if (files !== 0) plan.storage.push({ prefix, files });
      } else {
        // eslint-disable-next-line no-await-in-loop
        await deleteFiles(prefix);
      }
    }
  });
  if (dryRun) {
    if (deps.listLegacyDocs) await step('legacyDocs', async () => { plan.legacyDocs = await deps.listLegacyDocs(uid); });
    const presentSources = {
      ...(drafts != null && { [`${legacyProposalPaths.create}/${uid}`]: null }),
      ...buildDraftOwnerUpdates(owners, legacyProposalPaths.owners, uid, cardIds),
      ...liveSources,
    };
    await step('proposalSources', async () => apply('proposalSources', presentSources));
    return { dryRun: true, failed, plan, draftIds };
  }
  if (deps.deleteLegacyDocs) await step('legacyDocs', () => deps.deleteLegacyDocs(uid));
  if (failed.length === 0) {
    await step('proposalSources', async () => apply('proposalSources', { ...sources, ...liveSources }));
  }

  const queuePath = `${ACCOUNT_DELETIONS_ROOT}/${uid}`;
  await step('queue', () => (failed.length
    ? update({ [`${queuePath}/lastPurge`]: { at: now, failed: [...failed] } })
    : update({ [queuePath]: null })));

  return { failed, counts, complete: failed.length === 0, draftIds };
};

module.exports = {
  ACCOUNT_DELETION_REASONS,
  normalizeAccountDeletionReason,
  describePublicationHistory,
  pickRecentSearchQueries,
  buildAdminActivityUpdates,
  buildAdminActivityDedupUpdates,
  ACCOUNT_DELETIONS_ROOT,
  ADMIN_UIDS,
  canPurgeAccounts,
  canViewDeletionQueue,
  OWNED_MULTIDATA_NODES,
  OWNER_CARD_NODES,
  PROFILE_NODE_ROOTS,
  PROTECTED_UIDS,
  buildEditsHistoryUpdates,
  buildEditsUpdates,
  buildIdentityClaimUpdates,
  buildLikedAudienceUpdates,
  buildOwnedPaths,
  buildOwnerCardUpdates,
  buildPublicCommentUpdates,
  buildSearchIdUpdates,
  buildSearchKeySetUpdates,
  buildSearchKeyUpdates,
  buildSharedAccessUpdates,
  buildTelegramUpdates,
  isProtectedUid,
  isValidUid,
  listAccountDeletionQueue,
  listDraftCardIds,
  listShareTokens,
  purgeAccountData,
  requestAccountDeletion,
  verifyDraftCardIds,
};
