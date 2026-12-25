import { initializeApp } from 'firebase/app';
import { RULES_DEPLOY_HINT } from '../utils/rulesDeployHint';
import { invalidatingLiveSearchMemo } from 'utils/liveSearchMemo';
import { getAuth } from 'firebase/auth';
import { getDownloadURL as firebaseGetDownloadURL, getStorage, uploadBytes, ref, deleteObject, listAll as firebaseListAll, getBytes, getMetadata, updateMetadata } from 'firebase/storage';
import {
  getDatabase,
  ref as ref2,
  get as firebaseGet,
  remove,
  set,
  update,
  push,
  orderByChild,
  query,
  orderByKey,
  orderByValue,
  startAfter,
  limitToFirst,
  limitToLast,
  startAt,
  endAt,
  endBefore,
  equalTo,
  serverTimestamp,
  runTransaction,
  increment,
  onValue,
} from 'firebase/database';
import { PAGE_SIZE, BATCH_SIZE, MEDICATION_SCHEDULE_CLEANUP_DAY_LIMIT } from './constants';
import { filterOutMedicationPhotos } from '../utils/photoFilters';
import { convertDriveLinkToImage } from '../utils/convertDriveLinkToImage';
import { formatDateToDisplay, formatDateToServer } from './inputValidations';
import { getCurrentValue } from './getCurrentValue';
import toast from 'react-hot-toast';
import { clearEmptySearchQueryCache, clearMatchingSearchResultCache, getCachedMatchingSummaryCards, getCachedProfileBody, getCompleteCachedProfile, hasCompleteCachedProfile, getCard, incrementMatchingLoadStat, readStoredProfileRevision, removeCard, setProjectionFreshnessCheck } from '../utils/cardIndex';
import { updateCard } from '../utils/cardsStorage';
import {
  SEARCH_QUERIES_ROOT_PATH,
  encodeSearchQueryKey,
  isTypingContinuation,
  normalizeSearchQuery,
  sanitizeSearchQueryAnalytics,
  shouldStoreSearchQuery,
  toSearchQueryRows,
  toSearchQueryOwnerRows,
} from '../utils/searchQueryStorage';
import { parseUkTriggerQuery } from '../utils/parseUkTrigger';
import { getReactionCategory, isGetInTouchDateOnOrBeforeToday } from 'utils/reactionCategory';
import { buildSearchIndexCandidates, encodeKey } from '../utils/searchIndexCandidates';
import { getExplicitlyDeletedKeys, getSubmittedSearchIndexKeys } from '../utils/searchIndexSync';
import {
  INDEXABLE_DRAFT_STATUSES,
  PROFILE_DRAFTS_INDEX_NODE,
  PROFILE_MUTATION_OWNERS_NODE,
  collectDraftProfilesForIndexing,
  getProfileMutationOwnerPath,
} from '../utils/profileDraftIndexing';
import { getProfileDraftCardPath, profileDraftCardToMutation } from '../utils/profileDraftCard';
import { usesUnifiedProposalStorage } from '../utils/profileProposalStoragePaths';
import {
  SEARCH_ID_INDEXED_FIELDS,
  SEARCH_ID_ROOT,
  appendSearchIdEntryId,
  buildSearchIdCandidateKeys,
  buildSearchIdEntryPath,
  buildSearchIdRecordKey,
  buildSearchIdValueKey,
  collectSearchIdDuplicatePairs,
  getEqualToCandidates,
  getSearchIdPrefixes,
  makeSearchKeyValue,
  normalizeSearchIdInput,
  normalizeSearchDateComparableValue,
  readSearchIdEntryIds,
  readSearchIdEntryMatches,
  removeSearchIdEntryId,
  shouldSkipBroadFallbackForExactSearchId,
  splitSearchIdCandidateKeys,
} from '../utils/searchKeyUtils';
import {
  isAdminUid,
  stripPrivilegedProfileFields,
} from '../utils/accessLevel';
import { hasFilledProfileDraftData } from '../utils/profileDraftContent';
import { isNameLikeQuery, listNameVariants } from '../utils/nameVariants';
import { getCardListField, normalizeCardListQuery, readFieldTimestamp } from '../utils/cardListQuery';
import { flattenOwnerValueToString } from '../utils/ownerValueString';
import {
  canReadProfileOutsideFeed,
  isCardInMatchingFeed,
  scopeProfileNodesToViewer,
} from '../utils/profileVisibilityScope';
import { resolveEqualToSearchKeys } from '../utils/searchKeyCheckboxFilters';
import { resolveProfileFieldCountBucket } from '../utils/fieldCountBuckets';
import { buildProfileNodePatch } from '../utils/profileNodeWriter';
import { mergeProfileNodes, hasAnyProfileNode } from '../utils/profileNodeMerge';
import { mergeProfileNodeCollections, PROFILE_NODE_NAMES } from '../utils/profileNodeCollections';
import {
  ACCESS_CONTROL_FIELDS, OWNER_MULTI_DATA_FIELD_NAMES, PROFILE_CONTACT_FIELDS, PROFILE_NODES,
  PROFILE_TECHNICAL_FIELDS, PROFILE_WORKFLOW_FIELDS, SECRET_FIELDS, resolveFieldOwnerNode, resolveCanonicalFieldName,
} from '../utils/profileNodeSchema';
import {
  MATCHING_CARDS_ROOT,
  MATCHING_CARD_FEED_FIELD,
  MATCHING_CARD_PROGRAMS_AT_FIELD,
  MATCHING_CARD_REVIEWS_AT_FIELD,
  MATCHING_CARD_REVISION_FIELD,
  MATCHING_CARD_ORDER_FIELD,
  MATCHING_CARD_REVIEW_FLAG_FIELD,
  areMatchingCardProjectionsEqual,
  buildMatchingCardProjection,
  expandMatchingCard,
  isCurrentMatchingCardSchema,
  isMatchingSummaryCard,
  listDroppedProjectionFields,
  parseHiddenRoles,
  resolveCardBlood,
  resolveMatchingCardAvatarFromProfile,
  withPublicationDate,
} from '../utils/matchingCardIndex';
import { normalizeFeedDateValue } from '../utils/profileFieldDerive';
import { PROGRAMS_OWNER_ROLES, isProgramsOwnerRoleHidden, listPrograms, resolveProgramsOwnerRole } from '../utils/donorPrograms';
import { detectProgramCountryQuery, programMentionsCountry } from '../utils/programPlaceSearch';
import { listProfileRoles } from '../utils/matchingPeerVisibility';
import {
  LIKED_AUDIENCE_EVENT,
  LIKED_AUDIENCE_ROOT,
  MATCHING_CARD_AUDIENCE_FIELD,
  LIKED_AUDIENCE,
  buildLikedAudiencePatch,
  isCardSharedWithLikedAudience,
  orderLikedAudienceOwnerIds,
} from '../utils/likedAudience';
import { normalizePublish } from '../utils/reactionPriority';
import { getCurrentDate } from './foramtDate';
import {
  AGE_BUCKET_FILTER_KEYS,
  SEARCH_KEY_EMPTY_BUCKET,
  resolveBmiBucket,
  resolveCountryBucket,
  isBucketSelectedByFilterGroup,
  planSearchKeyBucketRead,
  withoutEmptySearchKeyBucket,
} from '../utils/searchKeyBuckets';
import { withAdminDownloadToast } from '../utils/backendDownloadToast';
import { normalizeProfileRole } from '../utils/profileRole';
import { createSaveComparisonField } from '../utils/comparisonFieldAdapter';
import { mergeDuplicateProfileValues, normalizePhoneForStorage, sanitizeUploadedInfoPhones } from '../utils/profileValueNormalization';
import { forgetReactionSnapshot, patchCachedReactionValue } from '../utils/matchingReactionCache';
import {
  configureOwnerMarkVersions,
  ensureOwnerMarksChecked,
  registerOwnerMarkInvalidator,
} from '../utils/ownerMarkVersions';
import { forgetCachedComment, forgetOwnerComments, rememberCommentWrite } from '../utils/commentsStorage';
import { resolveMatchingMultiDataOwnerIds } from '../utils/multiDataAccess';
import {
  OWNER_MARK_KINDS,
  OWNER_REACTION_KINDS,
  ownerMarkPath,
  planOwnerMarksRemoval,
  planOwnerMarksTransfer,
} from '../utils/ownerMarksTransfer';
import { inspectorNotePath, inspectorNoteText, planInspectorNoteTransfer } from '../utils/inspectorNotes';
import { planPregnancyHistoryTransfer, pregnancyHistoryPath } from '../utils/pregnancyHistory';
import { cardKeyedAdminNodes } from '../utils/cardKeyedNodes';
import {
  configureWriteOutbox,
  enqueueOutboxWrite,
  isRetryableOutboxError,
  registerOutboxRejectionHandler,
  registerOutboxSuccessHandler,
  updatePendingOutboxMeta,
} from '../utils/writeOutbox';
import { clearFlowCache, flowRootPath, listFlowLeaves, readFlowSubtree } from '../utils/flowOfflineWrites';
import { forgetProfileContacts, readFreshProfileContacts, writeProfileContacts } from '../utils/matchingContactsCache';
import { MATCHING_DENIED_CARDS_STORE, createMatchingTimedStore } from '../utils/matchingTimedStore';
import { pickCardActivity } from '../utils/cardActivity';
import { noteRealtimeDemand } from '../utils/realtimeConnectionManager';
import { upsertStoredProjections } from '../utils/cardStore';
import {
  VERIFIED_PROJECTION_HASH_FIELD,
  distrustVerifiedFeedStates,
  hashProjection,
  isProjectionVerified,
  readVerifiedFeedState,
  rememberVerifiedFeedState,
  rememberVerifiedProjection,
} from '../utils/matchingCardChanges';
import {
  createFeedStateReader,
  filterFeedDeniedSearchResult as filterFeedDeniedResult,
  isFeedStateDeniedForSearch,
} from '../utils/searchFeedDenial';
import { readFreshMyProfileCache, readMyProfileCache, writeMyProfileCache } from '../utils/myProfileCache';
import { compareByFeedDate, configurePublishedFeedIndex, readPublishedFeedIndex, searchPublishedIndexByName, splitSearchHitsByFeed } from '../utils/publishedFeedIndex';
import { isShareableCardId } from '../utils/profileCardLink';
import {
  PHOTO_THUMB_MAX_DIMENSION,
  PHOTO_THUMB_MAX_KB,
  buildPhotoThumbKey,
  buildPhotoThumbPath,
  isPhotoThumbPath,
  isPhotoThumbUrl,
  readStoragePathFromUrl,
} from '../utils/photoThumbs';

const isDev = process.env.NODE_ENV === 'development';

const firebaseConfig = {
  apiKey: process.env.REACT_APP_API_KEY,
  authDomain: process.env.REACT_APP_AUTH_DOMAIN,
  databaseURL: process.env.REACT_APP_DATABASE_URL,
  projectId: process.env.REACT_APP_PROJECT_ID,
  storageBucket: process.env.REACT_APP_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_MESSAGING_SENDER_ID,
  appId: process.env.REACT_APP_APP_ID,
};

// Ініціалізація Firebase
const app = initializeApp(firebaseConfig);

// Ініціалізація сервісів. Firestore тут був дзеркалом анкети акаунта, і
// «Мій профіль» читав анкету саме з нього; вузли RTDB тримали все те саме, а
// кожне збереження коштувало ще й читання документа (режим `check`). Тепер
// анкету читають і пишуть лише вузли — Firestore застосунок не чіпає.
export const auth = getAuth(app);
export const storage = getStorage(app);
export const database = getDatabase(app);

const getCurrentAdminUid = () => auth.currentUser?.uid;

if (typeof window !== 'undefined') {
  window.__getBackendDownloadToastUid = getCurrentAdminUid;
}

// Кожне читання — це потреба в зʼєднанні: призупинене менеджером
// (`utils/realtimeConnectionManager`) відновлюється до запиту, інакше `get`
// чекав би, доки людина торкнеться екрана.
const get = (...args) => {
  incrementMatchingLoadStat('rtdbReads');
  noteRealtimeDemand();
  return withAdminDownloadToast(firebaseGet(...args), {
    getUid: getCurrentAdminUid,
    operation: 'get',
    source: 'config',
    path: args[0],
  });
};

const listAll = (...args) => {
  incrementMatchingLoadStat('storageListAllCalls');
  return withAdminDownloadToast(firebaseListAll(...args), {
    getUid: getCurrentAdminUid,
    operation: 'listAll',
    source: 'config',
    path: args[0],
  });
};

const getDownloadURL = (...args) => {
  incrementMatchingLoadStat('storageDownloadUrlCalls');
  return withAdminDownloadToast(firebaseGetDownloadURL(...args), {
    getUid: getCurrentAdminUid,
    operation: 'Storage URL metadata',
    source: 'config',
    path: args[0],
  });
};

export { PAGE_SIZE, BATCH_SIZE, MEDICATION_SCHEDULE_CLEANUP_DAY_LIMIT } from './constants';

const keysToCheck = [...SEARCH_ID_INDEXED_FIELDS];
const SEARCH_KEY_INDEX_ROOT = 'searchKey';
const SEARCH_KEY_USERS_INDEX_ROOT = `${SEARCH_KEY_INDEX_ROOT}/users`;
const BLOOD_SEARCH_KEY_INDEX = 'blood';
const MARITAL_STATUS_SEARCH_KEY_INDEX = 'maritalStatus';
const CONTACT_SEARCH_KEY_INDEX = 'contact';
const AGE_SEARCH_KEY_INDEX = 'age';
const IMT_SEARCH_KEY_INDEX = 'imt';
const HEIGHT_SEARCH_KEY_INDEX = 'height';
const WEIGHT_SEARCH_KEY_INDEX = 'weight';
const CSECTION_SEARCH_KEY_INDEX = 'csection';
const ROLE_SEARCH_KEY_INDEX = 'role';
const USER_ID_SEARCH_KEY_INDEX = 'userId';
const REACTION_SEARCH_KEY_INDEX = 'reaction';
const FIELD_COUNT_SEARCH_KEY_INDEX = 'fields';
const LAST_ACTION_SEARCH_KEY_INDEX = 'lastAction';
const GET_IN_TOUCH_SEARCH_KEY_INDEX = 'getInTouch';
const BMI_SEARCH_KEY_INDEX = 'bmi';
const COUNTRY_SEARCH_KEY_INDEX = 'country';
const SEARCH_KEY_BATCH_UPLOAD_SIZE = 100;
const SEARCH_INDEX_COLLECTION_CACHE_PREFIX = 'search-index:collection:v1:';
const SEARCH_INDEX_COLLECTION_CACHE_TTL_MS = 60 * 60 * 1000;
const SEARCH_KEY_INDEX_TYPES = {
  blood: BLOOD_SEARCH_KEY_INDEX,
  maritalStatus: MARITAL_STATUS_SEARCH_KEY_INDEX,
  csection: CSECTION_SEARCH_KEY_INDEX,
  contact: CONTACT_SEARCH_KEY_INDEX,
  role: ROLE_SEARCH_KEY_INDEX,
  userId: USER_ID_SEARCH_KEY_INDEX,
  age: AGE_SEARCH_KEY_INDEX,
  imtHeightWeight: IMT_SEARCH_KEY_INDEX,
  reaction: REACTION_SEARCH_KEY_INDEX,
  fieldCount: FIELD_COUNT_SEARCH_KEY_INDEX,
  lastAction: LAST_ACTION_SEARCH_KEY_INDEX,
  getInTouch: GET_IN_TOUCH_SEARCH_KEY_INDEX,
  bmi: BMI_SEARCH_KEY_INDEX,
  country: COUNTRY_SEARCH_KEY_INDEX,
};

const getSearchIndexCacheStorage = () => {
  if (typeof window === 'undefined') return null;
  if (!window.localStorage) return null;
  return window.localStorage;
};

const getSearchIndexCollectionCacheKey = collection =>
  `${SEARCH_INDEX_COLLECTION_CACHE_PREFIX}${String(collection || '').trim()}`;

const readCachedIndexCollection = (collection, maxAgeMs = SEARCH_INDEX_COLLECTION_CACHE_TTL_MS) => {
  const storage = getSearchIndexCacheStorage();
  const cacheKey = getSearchIndexCollectionCacheKey(collection);
  if (!storage || !cacheKey) return null;

  try {
    const raw = storage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Number.isFinite(parsed.cachedAtMs)) return null;
    if (Date.now() - parsed.cachedAtMs > maxAgeMs) return null;
    if (!parsed.data || typeof parsed.data !== 'object') return null;
    return parsed.data;
  } catch (error) {
    if (isDev) console.error(`Unable to read cached index collection "${collection}"`, error);
    return null;
  }
};

const writeCachedIndexCollection = (collection, data) => {
  const storage = getSearchIndexCacheStorage();
  const cacheKey = getSearchIndexCollectionCacheKey(collection);
  if (!storage || !cacheKey || !data || typeof data !== 'object') return;

  try {
    storage.setItem(
      cacheKey,
      JSON.stringify({
        cachedAtMs: Date.now(),
        data,
      })
    );
  } catch (error) {
    if (isDev) console.error(`Unable to write cached index collection "${collection}"`, error);
  }
};

const loadCollectionWithIndexCache = async (collection, options = {}) => {
  const { forceRefresh = false, maxAgeMs = SEARCH_INDEX_COLLECTION_CACHE_TTL_MS } = options;
  if (!collection) return null;

  if (!forceRefresh) {
    const cached = readCachedIndexCollection(collection, maxAgeMs);
    if (cached) return cached;
  }

  const snapshot = await get(ref2(database, collection));
  if (!snapshot.exists()) return null;

  const data = snapshot.val() || {};
  writeCachedIndexCollection(collection, data);
  return data;
};

/**
 * Уся анкетна база, зібрана з нових вузлів — під перебудову індексів.
 *
 * Індекси мусять будуватись із того ж джерела, з якого читає застосунок.
 * Інакше перебудова індексувала б значення, яких веб уже не показує, а пошук
 * віддавав би порожню видачу.
 *
 * `publish` окремого вузла не має — його приносить картка стрічки: `feedDate`
 * і є станом публікації, а `expandMatchingCard` розгортає його назад у
 * `publish`. Читати заради нього legacy більше не треба.
 *
 * Читання важке (пʼять вузлів цілком), але це разова адмінська операція, а не
 * шлях користувача — і саме тому воно йде через той самий кеш колекцій, що й
 * решта індексацій.
 */
export const loadProfilesFromNodesForIndexing = async (options = {}) => {
  // Тільки вузли. Legacy-колекція читалась тут заради одного `publish` — і це
  // було останнє місце, де індексація залежала від `/users`. Стан публікації
  // приносить сама картка: `expandMatchingCard` віддає `publish: true` на дату
  // у `feedDate` і `publish: false` на явне «сховано», а відсутність ключа
  // означає «не публікували» — рівно те, що казав legacy-прапорець.
  const nodeMaps = await Promise.all(
    PROFILE_NODE_NAMES.map(node => loadCollectionWithIndexCache(node, options)),
  );

  const sources = Object.fromEntries(PROFILE_NODE_NAMES.map((node, index) => [node, nodeMaps[index]]));
  // Колекція у вебі одна: сюди приходять усі анкети, а не «анкети деки».
  const { profiles } = mergeProfileNodeCollections(sources);

  return Object.keys(profiles).length ? profiles : null;
};

/**
 * Чернетки під індексацію — окремим читанням і тільки для `searchId`.
 *
 * У `searchKey` і `matchingCards` їм не місце: там живе стрічка, а чернетка в
 * стрічку не потрапляє нізвідки (див. правило про загальний список). У
 * `searchId` — навпаки: саме туди її кладе `saveCreateProfileMutation`, і саме
 * звідти перевіряється «чи такий контакт уже заведено».
 *
 * Читання кореня `multiData/profileMutations` має лише адмін — а перебудова
 * індексу і є адмінською операцією. Відмова не валить перебудову: краще індекс
 * без чернеток, ніж жодного, але мовчати про це не можна.
 */
export const loadProfileDraftsForIndexing = async () => {
  try {
    const snapshot = await get(ref2(database, PROFILE_DRAFTS_INDEX_NODE));
    if (!snapshot.exists()) return {};
    return collectDraftProfilesForIndexing(snapshot.val());
  } catch (error) {
    console.warn('[config] Чернетки не прочитано, індекс збереться без них', error);
    return {};
  }
};

/**
 * Дописати «хто автор» чернеткам, заведеним до появи цієї мапи.
 *
 * Сама чернетка пише свою пару на кожному збереженні (`indexDraftOwner`), тож
 * нові картки мапа дістає сама. Старі ж лежать без неї — і доти знайти їх може
 * лише автор та службовий читач, тобто рівно та поломка, заради якої мапа й
 * зʼявилась. Читання кореня `multiData/profileMutations` адмінське, тож запускає
 * це адмін — чекбоксом «Автори чернеток» у панелі індексації на
 * `AddNewProfile`.
 *
 * Стояло це спершу в `createSearchIds` — і не запускалось **ніколи**: ту
 * функцію не викликає ніхто, імпорт у `AddNewProfile` закоментований, а живої
 * перебудови `searchId` на бекенді в панелі немає взагалі. Перш ніж вішати
 * щось на «перебудову індексу», звірте, чи ту перебудову хтось запускає.
 *
 * Пишеться одним `update` і **лише те, чого в мапі ще немає**: автор чернетки
 * не міняється ніколи, тож переписувати наявні пари означало б платити за
 * нічого.
 */
export const backfillProfileDraftOwners = async () => {
  let mutationsByCreator = null;
  try {
    const snapshot = await get(ref2(database, PROFILE_DRAFTS_INDEX_NODE));
    mutationsByCreator = snapshot.exists() ? snapshot.val() : null;
  } catch (error) {
    console.warn('[config] чернетки не прочитано, авторів не дописано', error);
    return 0;
  }
  if (!mutationsByCreator) return 0;

  let known = {};
  try {
    const snapshot = await get(ref2(database, PROFILE_MUTATION_OWNERS_NODE));
    known = snapshot.exists() ? snapshot.val() || {} : {};
  } catch (error) {
    console.warn('[config] мапу авторів не прочитано, дописуємо наосліп', error);
  }

  const updates = {};
  Object.entries(mutationsByCreator).forEach(([creatorUid, creatorMutations]) => {
    if (!creatorUid || !creatorMutations || typeof creatorMutations !== 'object') return;
    Object.keys(creatorMutations).forEach(cardId => {
      if (cardId && known[cardId] !== creatorUid) updates[cardId] = creatorUid;
    });
  });

  const count = Object.keys(updates).length;
  if (!count) return 0;
  try {
    await update(ref2(database, PROFILE_MUTATION_OWNERS_NODE), updates);
  } catch (error) {
    console.warn('[config] авторів чернеток не дописано', error);
    return 0;
  }
  return count;
};

// Відмова в правах приходить то кодом, то текстом — залежно від виклику.
const isSearchIdPermissionDenied = error => {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || '').toLowerCase();
  return code.includes('permission-denied')
    || code.includes('permission_denied')
    || message.includes('permission_denied')
    || message.includes('permission denied');
};

// Пошук адміна за початком значення (`searchIdPrefixScan`): «elenazhukova1994»
// знаходить ключ `elenazhukova1994_at_gmail_dot_com`. Межі — див. сам скан.
const SEARCH_ID_PREFIX_MIN_LENGTH = 3;
const SEARCH_ID_PREFIX_SCAN_LIMIT = 50;

const collectUserIdsBySearchIdKeys = async (searchKeys, options = {}) => {
  const matchedFieldsById = new Map();
  const { includePrefixMatches = true, fields, exactSearchKey = '', nameVariantKeys = [] } = options;
  const addEntry = entryValue => {
    readSearchIdEntryMatches(entryValue, fields).forEach(({ id, field }) => {
      if (!id) return;
      const knownFields = matchedFieldsById.get(id) || new Set();
      if (field) knownFields.add(field);
      matchedFieldsById.set(id, knownFields);
    });
  };

  const readKeys = async keys => {
    if (!keys.length) return;
    incrementMatchingLoadStat('searchIdKeyReads', keys.length);
    await Promise.all(
      keys.map(async searchKey => {
        const searchEntrySnapshot = await get(ref2(database, `${SEARCH_ID_ROOT}/${searchKey}`));
        if (!searchEntrySnapshot.exists()) return;

        addEntry(searchEntrySnapshot.val());
      })
    );
  };

  // Перша черга — точне набране; друга потрібна лише тоді, коли перша не
  // знайшла нічого. Див. `splitSearchIdCandidateKeys`.
  const { primary, fallback } = splitSearchIdCandidateKeys(searchKeys, exactSearchKey);
  // Інші написання імені («Olga» → «ольга», «olha») читаються разом із точним
  // ключем, а не замість нього: «Ольга» й «Olga» — та сама відповідь, і
  // показати лише ту половину, що збіглась буквально, означало б сховати
  // решту (`utils/nameVariants`). Поле — лише імʼя чи прізвище: латинське
  // «olga» в ключі буває й чиїмось ніком, а нік на запит-імʼя не відповідає.
  const variantKeys = [...new Set(nameVariantKeys)].filter(key => key && !primary.includes(key));
  const variantFields = (Array.isArray(fields) && fields.length ? fields : ['name', 'surname'])
    .filter(field => field === 'name' || field === 'surname');
  const readVariantKeys = async () => {
    if (!variantKeys.length || !variantFields.length) return;
    incrementMatchingLoadStat('searchIdKeyReads', variantKeys.length);
    await Promise.all(variantKeys.map(async variantKey => {
      try {
        const snapshot = await get(ref2(database, `${SEARCH_ID_ROOT}/${variantKey}`));
        if (!snapshot.exists()) return;
        readSearchIdEntryMatches(snapshot.val(), variantFields).forEach(({ id, field }) => {
          if (!id) return;
          const knownFields = matchedFieldsById.get(id) || new Set();
          if (field) knownFields.add(field);
          matchedFieldsById.set(id, knownFields);
        });
      } catch (error) {
        // Варіант — необовʼязковий; його відмова не має губити точного.
        console.warn('[searchId] name variant not read', variantKey, error);
      }
    }));
  };
  await Promise.all([readKeys(primary), readVariantKeys()]);
  if (!matchedFieldsById.size) await readKeys(fallback);

  const uniqueSearchKeys = [...new Set(searchKeys)];

  // Точний ключ уже прочитаний — далі йде тільки розширення пошуку по префіксу,
  // а воно сканує вузол `searchId`, право на що є лише в адмінів. Тому для
  // решти читачів цей крок навіть не починається: раніше він щоразу давав по
  // запиту на кожен ключ, і кожен закономірно повертався з PERMISSION_DENIED —
  // трафік і затримка за відповідь, у якій нічого немає.
  //
  // `try/catch` нижче лишається: права можуть змінитись, і відмова в
  // необовʼязковому кроці не має губити те, що вже знайдено за точним ключем.
  //
  // Скан обмежений: ключів із коротким початком («ol») у `searchId` тисячі, і
  // без межі один запит вивантажував би пів індексу. Надто короткий початок не
  // сканується зовсім — точний ключ уже прочитано вище.
  if (includePrefixMatches && isAdminUid(auth.currentUser?.uid)) {
    await Promise.all(
      uniqueSearchKeys.filter(searchKey => searchKey.length >= SEARCH_ID_PREFIX_MIN_LENGTH).map(async searchKey => {
        try {
          const prefixMatchesSnapshot = await get(
            query(
              ref2(database, SEARCH_ID_ROOT),
              orderByKey(),
              startAt(searchKey),
              endAt(`${searchKey}\uf8ff`),
              limitToFirst(SEARCH_ID_PREFIX_SCAN_LIMIT),
            )
          );

          if (!prefixMatchesSnapshot.exists()) return;

          prefixMatchesSnapshot.forEach(matchSnapshot => {
            addEntry(matchSnapshot.val());
          });
        } catch (error) {
          // Будь-яка інша помилка — не про права, і ховати її не можна.
          if (!isSearchIdPermissionDenied(error)) throw error;
        }
      })
    );
  }

  // Поле збігу повертається разом з id: у новій формі індексу воно лежить у
  // значенні, і це єдине місце, де його ще видно. Далі з нього робиться підпис
  // видачі («знайдено за instagram»), який раніше давав сам ключ.
  return {
    userIds: [...matchedFieldsById.keys()],
    matchedFieldsById: new Map(
      [...matchedFieldsById].map(([id, fieldSet]) => [id, [...fieldSet]]),
    ),
  };
};

const PDF_SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];
const MAX_COMPRESSED_IMAGE_DIMENSION = 2400;
const MIN_JPEG_QUALITY = 0.1;
const JPEG_QUALITY_STEP = 0.07;
const DOWNSCALE_STEP = 0.85;

const shouldKeepOriginalUpload = (photo, disableCompression, maxSizeKB) => {
  if (!photo) return false;
  if (disableCompression) return true;
  const type = String(photo.type || '').toLowerCase();
  return photo.size <= maxSizeKB * 1024 && PDF_SUPPORTED_IMAGE_TYPES.includes(type);
};

const generateUploadFileId = () => {
  const randomSuffix = Math.random().toString(36).slice(2, 10);
  return `${Date.now()}-${randomSuffix}`;
};

const getUploadFileExtension = file => {
  const originalExtension = String(file?.name || '').split('.').pop();
  if (originalExtension && originalExtension !== file?.name) {
    return originalExtension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg';
  }

  const mimeExtension = String(file?.type || '').split('/').pop();
  return mimeExtension ? mimeExtension.replace(/[^a-z0-9]/gi, '').toLowerCase() : 'jpg';
};

export const uploadFileToStorageFolder = async (photo, folderPath, options = {}) => {
  const { disableCompression = false, maxSizeKB = 1024 } = options;
  const file = shouldKeepOriginalUpload(photo, disableCompression, maxSizeKB)
    ? photo
    : await getFileBlob(await compressPhoto(photo, maxSizeKB));

  const uniqueId = generateUploadFileId();
  const fileName = `${uniqueId}.${getUploadFileExtension(file)}`;
  const normalizedFolder = String(folderPath || '').split('/').filter(Boolean).join('/');
  const filePath = `${normalizedFolder}/${fileName}`;
  const linkToFile = ref(storage, filePath);
  await uploadBytes(linkToFile, file);
  return { fileName, filePath };
};

// File names (not URLs) directly under a Storage folder. Documents Builder clinic logos use
// the Storage folder itself as the source of truth instead of mirroring names into Realtime DB.
export const listStorageFolderFileNames = async folderPath => {
  const normalizedFolder = String(folderPath || '').split('/').filter(Boolean).join('/');
  if (!normalizedFolder) return [];
  const list = await listAll(ref(storage, normalizedFolder));
  return list.items.map(item => item.name).filter(Boolean);
};

export const deleteStorageFile = async filePath => {
  const normalizedPath = String(filePath || '').split('/').filter(Boolean).join('/');
  if (!normalizedPath) return;
  await deleteObject(ref(storage, normalizedPath));
};

export const getStorageFileDataUrl = async filePath => {
  const normalizedPath = String(filePath || '').split('/').filter(Boolean).join('/');
  if (!normalizedPath) return '';
  const fileRef = ref(storage, normalizedPath);
  try {
    const bytes = await getBytes(fileRef);
    const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const contentType = getStorageContentTypeFromBytes(byteArray) || getStorageContentTypeFromName({ name: normalizedPath }) || 'image/jpeg';
    return `data:${contentType};base64,${bytesToBase64(byteArray)}`;
  } catch (bytesError) {
    // getBytes() can fail even when the caller is allowed to read the file - e.g. a CORS
    // preflight rejection on some browsers/network setups. getDownloadURL() + fetch() takes a
    // different code path (a plain GET against a token-authenticated URL) that isn't subject to
    // the same restriction, so it recovers files that getBytes alone would report as unloadable.
    try {
      const url = await getDownloadURL(fileRef);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      const blob = await response.blob();
      return await blobToDataUrl(blob);
    } catch (fetchError) {
      console.error('Unable to load Storage file via getBytes or getDownloadURL/fetch', normalizedPath, bytesError, fetchError);
      throw bytesError;
    }
  }
};

export const getUrlofUploadedAvatar = async (photo, userId, options = {}) => {
  const { disableCompression = false, maxSizeKB = 1024, rootFolder = 'avatar' } = options;
  const file = shouldKeepOriginalUpload(photo, disableCompression, maxSizeKB)
    ? photo
    : await getFileBlob(await compressPhoto(photo, maxSizeKB));

  const uniqueId = generateUploadFileId(); // генеруємо унікальне ім"я для фото
  const fileName = `${uniqueId}.${getUploadFileExtension(file)}`; // Використовуємо унікальне ім'я для файлу
  const pathSegments = [rootFolder, userId];
  if (options?.subfolder) {
    pathSegments.push(options.subfolder);
  }
  pathSegments.push(fileName);
  const filePath = pathSegments.join('/');
  const linkToFile = ref(storage, filePath); // створюємо посилання на місце збереження фото в Firebase
  await uploadBytes(linkToFile, file, rootFolder === 'avatar' ? { cacheControl: AVATAR_CACHE_CONTROL } : undefined); // завантажуємо фото
  const url = await getDownloadURL(linkToFile); // отримуємо URL-адресу завантаженого фото
  return url;
};

// Мініатюра для стрічки (`utils/photoThumbs`) з уже завантаженого файлу.
// Збій не валить завантаження фото: без мініатюри стрічка покаже оригінал.
const uploadPhotoThumb = async (originalPath, source) => {
  const thumbPath = buildPhotoThumbPath(originalPath);
  if (!thumbPath || !source) return '';
  const thumbFile = await compressPhoto(source, PHOTO_THUMB_MAX_KB, { maxDimension: PHOTO_THUMB_MAX_DIMENSION });
  const thumbRef = ref(storage, thumbPath);
  await uploadBytes(thumbRef, await getFileBlob(thumbFile), {
    contentType: 'image/jpeg',
    cacheControl: AVATAR_CACHE_CONTROL,
  });
  return getDownloadURL(thumbRef);
};

/**
 * Фото анкети разом із мініатюрою для стрічки: `{ url, thumbUrl }`.
 *
 * Мініатюра лягає поруч з оригіналом (`avatar/{uid}/thumbs/`), а її адресу
 * викликач кладе в анкету (`photoThumbs`) тим самим записом, що й перелік
 * фото, — тоді й картка стрічки перебудовується вже з мініатюрою.
 */
export const uploadAvatarWithThumb = async (photo, userId) => {
  const url = await getUrlofUploadedAvatar(photo, userId);
  let thumbUrl = '';
  try {
    thumbUrl = await uploadPhotoThumb(readStoragePathFromUrl(url), photo);
  } catch (error) {
    console.warn('[photos] мініатюра для стрічки не створилась — стрічка покаже оригінал', error);
  }
  return { url, thumbUrl };
};

// Фото анкети браузер тримає в себе, а не перепитує на кожному відкритті.
// Без цього Storage віддає файл з `Cache-Control: private, max-age=0`, тобто
// кожна мініатюра «Мого профілю» й стрічки щоразу йшла в мережу заново — на
// телефоні це секунди порожніх кружків. Імʼя файлу унікальне й не
// перезаписується (заміна фото — це новий файл), тож рік кешу нічого не
// застарює: видалене фото просто більше ніде не згадано.
const AVATAR_CACHE_CONTROL = 'private, max-age=31536000, immutable';
const AVATAR_CACHE_CONTROL_MARK_PREFIX = 'km.avatarCacheControl.v1:';

// Фото, завантажені до цієї зміни, кешу не мають. Дописати його може лише
// власниця (правило `avatar/{userId}` пускає запис самій власниці й адмінам),
// тож робить це «Мій профіль» — раз на пристрій, бо метадані лежать у сховищі
// й однакові для всіх, хто дивиться.
export const ensureOwnAvatarCacheControl = async userId => {
  if (!userId || auth.currentUser?.uid !== userId) return;
  const markKey = `${AVATAR_CACHE_CONTROL_MARK_PREFIX}${userId}`;
  try {
    if (localStorage.getItem(markKey)) return;
  } catch {
    return;
  }
  try {
    const items = await collectUserStorageAvatarItems(userId);
    const results = await Promise.allSettled(
      items.map(item => updateMetadata(item, { cacheControl: AVATAR_CACHE_CONTROL })),
    );
    // Позначка — лише коли дописалось усе: інакше наступне відкриття спробує ще.
    if (results.every(result => result.status === 'fulfilled')) {
      localStorage.setItem(markKey, '1');
    }
  } catch (error) {
    console.warn('Failed to set cache metadata on profile photos.', error);
  }
};

const getFileBlob = file => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(new Blob([reader.result], { type: file.type }));
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
};

const compressPhoto = (file, maxSizeKB, { maxDimension = MAX_COMPRESSED_IMAGE_DIMENSION } = {}) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = event => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const maxSizeBytes = maxSizeKB * 1024;
        const maxSourceDimension = Math.max(img.width, img.height);
        let scale = maxSourceDimension > maxDimension
          ? maxDimension / maxSourceDimension
          : 1;

        const renderAtScale = nextScale => {
          const targetWidth = Math.max(1, Math.round(img.width * nextScale));
          const targetHeight = Math.max(1, Math.round(img.height * nextScale));
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          ctx.clearRect(0, 0, targetWidth, targetHeight);
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
        };

        const encodeAtCurrentScale = () => {
          let quality = 0.92;
          let compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
          let compressedFile = dataURLToFile(compressedDataUrl);

          while (compressedFile.size > maxSizeBytes && quality > MIN_JPEG_QUALITY) {
            quality = Math.max(quality - JPEG_QUALITY_STEP, MIN_JPEG_QUALITY);
            compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
            compressedFile = dataURLToFile(compressedDataUrl);
          }

          return compressedFile;
        };

        renderAtScale(scale);
        let compressedFile = encodeAtCurrentScale();

        while (compressedFile.size > maxSizeBytes && scale > 0.15) {
          scale *= DOWNSCALE_STEP;
          renderAtScale(scale);
          compressedFile = encodeAtCurrentScale();
        }

        if (compressedFile.size > maxSizeBytes) {
          reject(new Error('Не вдалося стиснути фото до дозволеного розміру'));
          return;
        }

        resolve(compressedFile);
      };
      img.onerror = reject;
      img.src = event.target.result; // Завантажуємо фото в об'єкт Image
    };
    reader.onerror = reject;
    reader.readAsDataURL(file); // Читаємо файл як Data URL для canvas
  });
};

// Функція для перетворення dataURL на файл
const dataURLToFile = dataUrl => {
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], 'compressed.jpg', { type: mime });
};

/*
 * Публікація «лише для вподобаних» (`utils/likedAudience`).
 *
 * Право читача дає сама реакція власниці — це перевіряють правила бази. Але
 * межа стоїть і **до запиту** (як і вся межа приватності, див.
 * `readProfileFromNodes`): приватні вузли такої картки питаються лише тоді,
 * коли читач — у колі. Звідки застосунок це знає: з оберненого переліку
 * `multiData/likedAudience/{читач}`, який власниця пише, поки режим увімкнено.
 * Успіх читання самої картки доказом не є — кореневе правило `matchingCards`
 * відкриває картки будь-якій ролі, крім `ed`, тож агенція, яку не вподобали,
 * картку прочитає й так, а деталей і контактів база їй не віддасть.
 *
 * Перелік читача читається раз на кілька хвилин на вкладку: він маленький
 * (кілька власниць), а питають його кожна картка в цьому режимі й стрічка.
 */
const LIKED_AUDIENCE_INBOX_TTL_MS = 2 * 60 * 1000;
let likedAudienceInboxMemo = null;

export const readOwnLikedAudienceInbox = ({ force = false } = {}) => {
  const viewerId = auth.currentUser?.uid || '';
  if (!viewerId) return Promise.resolve({});
  const memo = likedAudienceInboxMemo;
  if (!force && memo && memo.viewerId === viewerId && Date.now() - memo.at < LIKED_AUDIENCE_INBOX_TTL_MS) {
    return memo.promise;
  }
  const promise = get(ref2(database, `${LIKED_AUDIENCE_ROOT}/${viewerId}`))
    .then(snapshot => {
      const value = snapshot.exists() ? snapshot.val() : null;
      return value && typeof value === 'object' ? value : {};
    })
    .catch(error => {
      // Відмова — не «нікого немає»: правила під перелік викочуються руками.
      // Наступне питання спробує знову, а показ лишається закритим.
      if (likedAudienceInboxMemo?.promise === promise) likedAudienceInboxMemo = null;
      console.warn('[likedAudience] не вдалося прочитати перелік відкритих вам анкет', { viewerId, error });
      return {};
    });
  likedAudienceInboxMemo = { viewerId, at: Date.now(), promise };
  return promise;
};

export const isViewerInLikedAudienceOf = async ownerId => {
  const id = String(ownerId || '').trim();
  if (!id) return false;
  const inbox = await readOwnLikedAudienceInbox();
  return Boolean(inbox[id]);
};

/**
 * Чи можна цьому читачеві питати приватні вузли картки: картка в стрічці, або
 * вона відкрита колу вподобаних і читач у ньому. Для службового доступу й
 * власниці питання ставиться окремо (`canReadProfileOutsideFeed`).
 */
const mayViewerReadCardPrivateNodes = async (id, card) => (
  isCardInMatchingFeed(card)
  || (isCardSharedWithLikedAudience(card) && await isViewerInLikedAudienceOf(id))
);

/**
 * Картки, які власниці відкрили саме цьому читачеві, — для його стрічки.
 *
 * Знайти їх запитом стрічки не можна (дати в них немає), а чужі реакції читачеві
 * закриті, тож шлях один: обернений перелік, а тоді точкове читання кожної
 * картки. Запис, за яким нічого не стоїть (вподобання зняли, режим вимкнули,
 * анкету видалили), відпадає мовчки: доступу перелік не дає, його дає реакція.
 */
const LIKED_AUDIENCE_CARDS_LIMIT = 60;

// Перелік таких карток — шість годин на пристрої (`utils/matchingCachePolicy`):
// стрічка питала його на кожному відкритті, а відкривають анкету рідко.
// Доступу кеш не дає: приватні вузли однаково питають правила, а зняте
// вподобання закриває їх миттєво — довше живе лише сама картка в деці.
const likedAudienceCardsStore = createMatchingTimedStore('likedAudienceCards', { maxEntries: 10 });

export const fetchLikedAudienceCards = async ({ limit = LIKED_AUDIENCE_CARDS_LIMIT } = {}) => {
  const viewerId = auth.currentUser?.uid || '';
  if (!viewerId) return [];
  // Перелік пишуть інші власниці (лайком), тож про новий запис пристрій
  // дізнається лише з версії позначок (`utils/ownerMarkVersions`).
  await ensureOwnerMarksChecked(viewerId, [viewerId]);
  const stored = likedAudienceCardsStore.read(viewerId);
  if (Array.isArray(stored)) return stored.slice(0, limit);
  const cards = await readLikedAudienceCards(viewerId, limit);
  likedAudienceCardsStore.write(viewerId, cards);
  return cards;
};

const readLikedAudienceCards = async (viewerId, limit) => {
  const inbox = await readOwnLikedAudienceInbox({ force: true });
  const ownerIds = orderLikedAudienceOwnerIds(inbox)
    .filter(id => id !== viewerId)
    .slice(0, limit);
  const cards = await Promise.all(ownerIds.map(async id => {
    try {
      const raw = await readMatchingCardRaw(id);
      if (!isCardSharedWithLikedAudience(raw)) return null;
      const expanded = expandMatchingCard(id, raw);
      return expanded ? { ...expanded, __likedAudience: true } : null;
    } catch (error) {
      if (!isReactionPermissionDeniedError(error)) {
        console.warn('[likedAudience] не вдалося прочитати відкриту вам картку', { userId: id, error });
      }
      return null;
    }
  }));
  return cards.filter(Boolean);
};

/*
 * Бік власниці: обернений перелік живе рівно стільки, скільки режим.
 *
 * У звичайній публікації реакції — таємниця, і перелік про них мовчить. Тому
 * кожен писач вподобань питає, чи власна картка зараз у режимі «лише для
 * вподобаних», — один раз на вкладку (`rememberOwnLikedAudience` оновлює
 * відповідь, коли режим перемикає «Мій профіль»), — і лише тоді дописує або
 * знімає запис. Відмова не валить реакцію: вподобання — головне, а перелік —
 * лише адреса, за якою агенція знайде анкету в стрічці.
 */
const ownLikedAudienceMemo = new Map();

export const rememberOwnLikedAudience = (ownerId, enabled) => {
  const id = String(ownerId || '').trim();
  if (id) ownLikedAudienceMemo.set(id, Promise.resolve(Boolean(enabled)));
};

export const readOwnCardLikedAudience = async ownerId => {
  const id = String(ownerId || '').trim();
  if (!id) return false;
  const snapshot = await get(ref2(database, `${MATCHING_CARDS_ROOT}/${id}/${MATCHING_CARD_AUDIENCE_FIELD}`));
  return snapshot.exists() && snapshot.val() === LIKED_AUDIENCE;
};

const isOwnCardSharedWithLikedAudience = ownerId => {
  if (!ownLikedAudienceMemo.has(ownerId)) {
    const pending = readOwnCardLikedAudience(ownerId).catch(error => {
      ownLikedAudienceMemo.delete(ownerId);
      console.warn('[likedAudience] не вдалося прочитати режим власної картки', { ownerId, error });
      return false;
    });
    ownLikedAudienceMemo.set(ownerId, pending);
  }
  return ownLikedAudienceMemo.get(ownerId);
};

const announceLikedAudienceChange = detail => {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(LIKED_AUDIENCE_EVENT, { detail }));
  } catch (error) {
    // Подія — лише підказка на екрані; без неї вподобання все одно діє.
  }
};

const syncLikedAudienceAfterReaction = async (ownerId, viewerId, favoriteValue) => {
  const owner = auth.currentUser?.uid || '';
  const viewer = String(viewerId || '').trim();
  if (!owner || (ownerId && ownerId !== owner) || !viewer || viewer === owner) return;
  try {
    if (!(await isOwnCardSharedWithLikedAudience(owner))) return;
    const patch = buildLikedAudiencePatch({
      ownerId: owner,
      favorites: { [viewer]: favoriteValue },
      viewerIds: [viewer],
      enabled: Boolean(favoriteValue),
    });
    await update(ref2(database), patch);
    announceLikedAudienceChange({ viewerId: viewer, opened: Boolean(favoriteValue) });
  } catch (error) {
    console.warn(
      `[likedAudience] вподобання збережено, але перелік відкритих анкет не оновлено. ${RULES_DEPLOY_HINT}`,
      { ownerId: owner, viewerId: viewer, error },
    );
  }
};

/**
 * Увімкнути чи вимкнути обернений перелік для всіх поточних вподобань — коли
 * «Мій профіль» перемикає режим. Повертає, скільки читачів зачеплено і чи
 * запис пройшов: відмову екран показує, а не ковтає.
 */
export const setOwnLikedAudienceEntries = async (ownerId, enabled) => {
  const owner = auth.currentUser?.uid || '';
  if (!owner || owner !== String(ownerId || '').trim()) return { ok: false, count: 0 };
  rememberOwnLikedAudience(owner, enabled);
  try {
    const favorites = await fetchFavoriteUsers(owner, { rethrow: true });
    const patch = buildLikedAudiencePatch({ ownerId: owner, favorites, enabled });
    const count = Object.keys(patch).length;
    if (count) await update(ref2(database), patch);
    return { ok: true, count };
  } catch (error) {
    console.warn(
      `[likedAudience] не вдалося оновити перелік відкритих анкет. ${RULES_DEPLOY_HINT}`,
      { ownerId: owner, enabled, error },
    );
    return { ok: false, count: 0, error };
  }
};

/*
 * Кожен запис реакції спершу править кеш реакцій пристрою
 * (`utils/matchingReactionCache`), а на відмові бази відкочує правку. Стрічка,
 * яка взяла мапу з кеша, підписки на неї не тримає — і власна реакція мусить
 * дійти до неї так само, як дійшла б луною `onValue`.
 *
 * Сам запис іде через чергу пристрою (`utils/writeOutbox`): без звʼязку
 * реакція переживає перезавантаження й закриття вкладки й досилається на
 * наступному вході. Шляхи виводяться з самих змін —
 * `multiData/{вид}/{власник}/{картка}`, — тож писач не може записати одне, а
 * в кеші поправити інше. Відкат на відмові описаний даними (`meta`), бо після
 * перезавантаження функції з цієї вкладки вже немає
 * (`registerOutboxRejectionHandler('reactions', …)` нижче).
 */
const writeReactionsThroughCache = async changes => {
  const viewerId = auth.currentUser?.uid;
  const applied = changes.map(({ kind, ownerId, userId, value }) => ({
    kind,
    ownerId,
    userId,
    result: patchCachedReactionValue(viewerId, ownerId, kind, userId, value),
  }));
  const patch = Object.fromEntries(changes.map(({ kind, ownerId, userId, value }) => [
    `multiData/${kind}/${ownerId}/${userId}`,
    value ?? null,
  ]));
  return enqueueOutboxWrite({
    uid: viewerId,
    patch,
    meta: {
      type: 'reactions',
      viewerId,
      // `previous` — для відкату на відмові, лише там, де кеш справді правився;
      // `value` — для продовження після підтвердження (перелік «лише для
      // вподобаних»), для кожної зміни.
      changes: applied.map(({ kind, ownerId, userId, result }, index) => ({
        kind,
        ownerId,
        userId,
        value: changes[index].value ?? null,
        ...(result.patched ? { previous: result.previous ?? null } : { unpatched: true }),
      })),
    },
  });
};

configureWriteOutbox({
  send: patch => {
    // Призупинена база запис не відкидає, а тримає — кличемо зʼєднання, як
    // і для читання (`utils/realtimeConnectionManager`).
    noteRealtimeDemand();
    return update(ref2(database), patch);
  },
  // Квиток входу протухає без мережі, і перший запис після повернення
  // звʼязку база може відхилити як від невідомого — черга оновлює квиток
  // примусово й пробує ще раз, перш ніж вважати відмову остаточною.
  refreshAuth: () => (auth.currentUser
    ? auth.currentUser.getIdToken(true)
    : Promise.reject(new Error('no signed-in user'))),
});

// Шлях зміни реакції — той самий, що в `writeReactionsThroughCache`. Обробники
// діють лише на зміни, чий шлях лишився у відправленому записі: новіше
// значення того самого шляху витісняє його зі старого запису, а `meta`
// старого запису про це не знає.
const reactionChangePath = change => `multiData/${change.kind}/${change.ownerId}/${change.userId}`;
const reactionChangesStillSent = (meta, patch) => (meta?.changes || [])
  .filter(change => Object.prototype.hasOwnProperty.call(patch || {}, reactionChangePath(change)));

registerOutboxRejectionHandler('reactions', (meta, error, { patch } = {}) => {
  reactionChangesStillSent(meta, patch).filter(change => !change.unpatched).forEach(change => {
    patchCachedReactionValue(meta.viewerId, change.ownerId, change.kind, change.userId, change.previous);
  });
});

// Вподобання власниці «лише для вподобаних» відкриває її анкету через
// обернений перелік (`syncLikedAudienceAfterReaction`). У цій вкладці його
// пише сам писач реакції слідом за записом, а запис, досланий з минулої
// вкладки, свого писача вже не має — перелік дописує це продовження.
registerOutboxSuccessHandler('reactions', (meta, { replayed, patch } = {}) => {
  if (!replayed) return;
  reactionChangesStillSent(meta, patch).filter(change => change.kind === 'favorites').forEach(change => {
    // Значення — те, що справді записано, а не те, що лежить у `meta`.
    void syncLikedAudienceAfterReaction(change.ownerId, change.userId, patch[reactionChangePath(change)]);
  });
});

// Памʼятку, яку база не прийняла, пристрій забуває, а не тримає вигаданою:
// наступний показ перечитає справжню.
registerOutboxRejectionHandler('comment', meta => {
  forgetCachedComment(meta?.ownerId, meta?.cardId);
});

// Значення лайку — мітка часу, як у дизлайку (`addDislikeUser`): колекція
// «Обрані» стоїть за часом реакції (`orderReactionIdsByRecency`), і без мітки
// порядок довелось би брати з кожної картки окремим читанням. Старі `true`
// лишаються дійсними: читачі питають лише, чи значення truthy.
export const addFavoriteUser = async (userId, ownerId, likedAt) => {
  try {
    const owner = auth.currentUser;
    if (!owner) return;
    const timestamp = typeof likedAt === 'number' ? likedAt : Date.now();
    const resolvedOwnerId = ownerId || owner.uid;
    await writeReactionsThroughCache(
      [{ kind: 'favorites', ownerId: resolvedOwnerId, userId, value: timestamp }],
    );
    void syncLikedAudienceAfterReaction(resolvedOwnerId, userId, timestamp);
  } catch (error) {
    console.error('Error adding favorite user:', error);
  }
};

export const removeFavoriteUser = async (userId, ownerId) => {
  try {
    const owner = auth.currentUser;
    if (!owner) return;
    const resolvedOwnerId = ownerId || owner.uid;
    await writeReactionsThroughCache(
      [{ kind: 'favorites', ownerId: resolvedOwnerId, userId, value: null }],
    );
    void syncLikedAudienceAfterReaction(resolvedOwnerId, userId, null);
  } catch (error) {
    console.error('Error removing favorite user:', error);
  }
};

/*
 * Реакція з роллю анкети в значенні (`utils/anketaReactions`): `'ed'` — лише
 * донорська анкета картки з двома. `undefined` знімає ключ. Помилку не
 * ковтає — викликач вирішує, чи повертати стан на екрані.
 */
export const setReactionUserValue = async (kind, userId, ownerId, value) => {
  const owner = auth.currentUser;
  if (!owner) return;
  const reactionKind = kind === 'dislikes' ? 'dislikes' : 'favorites';
  const resolvedOwnerId = ownerId || owner.uid;
  const removes = value === undefined || value === null || value === false;
  await writeReactionsThroughCache(
    [{ kind: reactionKind, ownerId: resolvedOwnerId, userId, value: removes ? null : value }],
  );
  if (kind !== 'dislikes') void syncLikedAudienceAfterReaction(resolvedOwnerId, userId, value);
};

/**
 * Persist the reaction values changed by one action in a single update.
 *
 * Callers must name the changed sides explicitly. Omitting an unchanged side
 * is important: its local snapshot may be older than a reaction written in
 * another tab, and writing that snapshot would erase the newer decision.
 */
export const setReactionUserValues = async ({
  userId,
  ownerId,
  favoriteValue,
  dislikeValue,
  favoriteChanged = true,
  dislikeChanged = true,
}) => {
  const owner = auth.currentUser;
  if (!owner) return;
  const resolvedOwnerId = ownerId || owner.uid;
  const changes = [];
  if (favoriteChanged) {
    changes.push({ kind: 'favorites', ownerId: resolvedOwnerId, userId, value: favoriteValue ?? null });
  }
  if (dislikeChanged) {
    changes.push({ kind: 'dislikes', ownerId: resolvedOwnerId, userId, value: dislikeValue ?? null });
  }
  // Обидві сторони — один запис черги, тобто один атомарний `update`.
  if (changes.length) await writeReactionsThroughCache(changes);
  if (favoriteChanged) void syncLikedAudienceAfterReaction(resolvedOwnerId, userId, favoriteValue);
};

export const addDislikeUser = async (userId, ownerId, dislikedAt) => {
  try {
    const owner = auth.currentUser;
    if (!owner) return;
    const timestamp = typeof dislikedAt === 'number' ? dislikedAt : Date.now();
    const resolvedOwnerId = ownerId || owner.uid;
    await writeReactionsThroughCache(
      [{ kind: 'dislikes', ownerId: resolvedOwnerId, userId, value: timestamp }],
    );
  } catch (error) {
    console.error('Error adding dislike user:', error);
  }
};

export const addContactViewUser = async (userId, ownerId) => {
  try {
    const owner = auth.currentUser;
    if (!owner) return;
    await set(ref2(database, `multiData/contactViews/${ownerId || owner.uid}/${userId}`), true);
  } catch (error) {
    console.error('Error adding contact view user:', error);
  }
};

// Канал контакту як ключ RTDB: `phone`, `telegram`, `phone-viber`… Решта
// символів ключем бути не може, тож вони знімаються.
const normalizeContactChannel = channel => String(channel || 'other').replace(/[.#$/[\]]/g, '_') || 'other';

/**
 * Дотик до контакту — дія, і вона рахується.
 *
 * Це статистика «чи анкета справді цікава»: розгорнути блок контактів ще не
 * означає звʼязатись, а натиснути номер, Telegram чи пошту — означає. Тому
 * лічильник пишеться на кожен дотик до будь-якого каналу, а не на розгортання
 * блока, як писав `addContactViewUser` (`true` раз на картку). Запис лежить
 * там само — `multiData/contactViews/{читач}/{картка}`, — і правило на нього
 * значення не перевіряє, тож старе `true` просто стає обʼєктом:
 * `{ count, lastAt, channels: { phone: 2, telegram: 1 } }`.
 *
 * `increment()` рахує на сервері: читати вузол перед записом не треба, і
 * дотик коштує один запис без жодного читання.
 */
// Тип запису черги для дотику до контакту: його відмова (зокрема повтор,
// який правило відхилило як уже записаний) людині не показується.
export const CONTACT_ACTION_OUTBOX_TYPE = 'contactAction';
const createContactOpId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.replace(/[^A-Za-z0-9]/g, '').slice(0, 24);

export const recordContactAction = async (userId, ownerId, channel) => {
  try {
    const owner = auth.currentUser;
    if (!owner || !userId) return;
    const key = normalizeContactChannel(channel);
    // Через чергу записів пристрою, і додаванням (`additive`): без звʼязку
    // дотик інакше висів би в памʼяті вкладки й губився з нею, а витіснення
    // за шляхом склеїло б кілька дотиків в один.
    const base = `multiData/contactViews/${ownerId || owner.uid}/${userId}`;
    // Номер дотику (`ops/{id}`) іде тим самим атомарним записом: правило
    // приймає номер лише раз, тож той самий запис, досланий удруге (друга
    // вкладка, вкладку закрили до підтвердження), база відхиляє цілком — і
    // лічильник не росте двічі. Черга вважає це відмовою й запис знімає.
    const opId = createContactOpId();
    await enqueueOutboxWrite({
      uid: owner.uid,
      additive: true,
      meta: { type: CONTACT_ACTION_OUTBOX_TYPE },
      patch: {
        [`${base}/count`]: increment(1),
        [`${base}/lastAt`]: serverTimestamp(),
        [`${base}/channels/${key}`]: increment(1),
        [`${base}/ops/${opId}`]: true,
      },
    });
  } catch (error) {
    console.error('Error recording contact action:', error);
  }
};

// Історія пошуку — особисті дані, тож пише її лише сам власник, під власний UID
// (правило RTDB `auth.uid == $ownerId`). Ключ рядка рахується з тексту запиту:
// раніше кожен виконаний пошук ішов у `push()`, і база наповнювалась ланцюгами
// набору тексту ("Arma", "Arman", "Armand", "Armando") — по ряду на кожну паузу.
// Тепер повтор того самого запиту лише піднімає `count` і `updatedAt` у єдиному
// ряді, а щойно збережений початок ланцюга прибирає його ж продовження.
let lastRecordedSearchQuery = null;

/**
 * Власна історія пошуку, прочитана один раз на таб.
 *
 * Її читає підказник рядка пошуку. Ряд лежить під власним UID (правило RTDB
 * `auth.uid == $ownerId`), тож читання не залежить ні від ролі, ні від рівня
 * доступу — і саме тому підказки працюють у всіх, а не лише в адмінів.
 *
 * Памʼять таба тут не прикраса: підказки потрібні на кожен натиснутий символ,
 * а історія за сеанс міняється лише тим, що допише сам читач — і саме це
 * дописане кладеться в кеш поруч із записом у базу (`rememberSearchQueryLocally`).
 */
let ownSearchQueriesCache = { ownerId: '', rows: null, promise: null };

export const rememberSearchQueryLocally = (ownerId, query) => {
  const normalized = normalizeSearchQuery(query);
  if (!normalized || !ownerId || ownSearchQueriesCache.ownerId !== ownerId || !ownSearchQueriesCache.rows) return;
  const lowered = normalized.toLowerCase();
  const rows = ownSearchQueriesCache.rows.filter(row => row.query.toLowerCase() !== lowered);
  ownSearchQueriesCache = {
    ...ownSearchQueriesCache,
    rows: [...rows, { query: normalized, updatedAt: Date.now(), count: 1 }],
  };
};

export const fetchOwnSearchQueries = async (ownerId, { force = false } = {}) => {
  const owner = String(ownerId || auth.currentUser?.uid || '').trim();
  if (!owner) return [];
  if (!force && ownSearchQueriesCache.ownerId === owner && ownSearchQueriesCache.rows) {
    return ownSearchQueriesCache.rows;
  }
  if (!force && ownSearchQueriesCache.ownerId === owner && ownSearchQueriesCache.promise) {
    return ownSearchQueriesCache.promise;
  }

  const promise = get(ref2(database, `${SEARCH_QUERIES_ROOT_PATH}/${owner}`))
    .then(snapshot => {
      const rows = toSearchQueryRows(snapshot.exists() ? snapshot.val() : {});
      ownSearchQueriesCache = { ownerId: owner, rows, promise: null };
      return rows;
    })
    .catch(error => {
      // Відмова тут не варта ані тосту, ані порожнього екрана: підказки —
      // зручність, і без них рядок пошуку працює так само, як працював.
      console.warn('[searchQueries] history unavailable', error);
      ownSearchQueriesCache = { ownerId: owner, rows: [], promise: null };
      return [];
    });

  ownSearchQueriesCache = { ownerId: owner, rows: null, promise };
  return promise;
};

/**
 * Хто що шукав — весь вузол історії, і тільки адмінові.
 *
 * Запит людини — це слід її роботи: за ким вона ходила, чий номер набирала,
 * що не знайшла. Адмінка малює за цим списком картки самих читачів разом з
 * їхніми запитами, щоб повторити той самий пошук одним дотиком. Читання
 * службове й дороге (вузол цілком), тож воно за окремим правилом бази
 * (`multiData/searchQueries/.read` — адміни) і робиться лише на явне
 * натискання, а не при відкритті екрана.
 */
export const fetchAllSearchQueryOwners = async () => {
  if (!isAdminUid(auth.currentUser?.uid)) return [];

  const snapshot = await get(ref2(database, SEARCH_QUERIES_ROOT_PATH));
  if (!snapshot.exists()) return [];

  return toSearchQueryOwnerRows(snapshot.val());
};

export const removeMatchingSearchQuery = async ({ ownerId, queryId }) => {
  if (!isAdminUid(auth.currentUser?.uid) || !ownerId || !queryId) return false;

  await remove(ref2(database, `${SEARCH_QUERIES_ROOT_PATH}/${ownerId}/${queryId}`));
  return true;
};

/*
 * Аналітика запиту (`intent`, `intentChoice`, `resultsCount`) — необовʼязкові
 * поля того самого ряду історії. Кейс 14.11: у ряду лежало «Сурогатна мати»,
 * `count: 1` — і більше нічого, тож чому людина пішла, можна було лише
 * гадати. Тепер ряд каже, чи впізнав пошук категорію, що людина обрала на
 * картці наміру і скільки карток побачила.
 */
// Ряди, які ця вкладка вже записала: `ownerId|key` → обіцянка запису. Наслідок
// пошуку (`recordSearchQueryOutcome`) дописується лише в наявний ряд — інакше
// правила відхилили б ряд без тексту запиту, — і лише після того, як запис
// самого запиту доїхав.
const recordedSearchQueryWrites = new Map();

export const addMatchingSearchQuery = async (searchQuery, analytics = {}) => {
  let resolveWrite;
  const writeDone = new Promise(resolve => { resolveWrite = resolve; });
  let writeKey = '';
  try {
    const owner = auth.currentUser;
    if (!owner) return;

    const normalizedQuery = normalizeSearchQuery(searchQuery);
    if (!shouldStoreSearchQuery(normalizedQuery)) return;

    const queryKey = encodeSearchQueryKey(normalizedQuery);
    if (!queryKey) return;

    const ownerPath = `${SEARCH_QUERIES_ROOT_PATH}/${owner.uid}`;
    const now = Date.now();
    const previous = lastRecordedSearchQuery;

    // Дописані символи роблять із попереднього запису початок того самого
    // пошуку — він іде геть замість того, щоб лишитись окремим рядом.
    if (previous
      && previous.ownerId === owner.uid
      && previous.key !== queryKey
      && isTypingContinuation(previous.query, normalizedQuery, now - previous.at)) {
      lastRecordedSearchQuery = null;
      await remove(ref2(database, `${ownerPath}/${previous.key}`));
    }

    // Один запис замість транзакції. Транзакція на вузлі, якого ніхто не
    // слухає, — це підписка, перший запис «наосліп» поверх `null`, відмова
    // сервера, другий запис і відписка: на кожен завершений пошук (заміряно
    // наживо 13.11). Лічильник рахує сама база (`increment`), а дату першого
    // пошуку пишемо, лише коли історія читача вже прочитана й цього запиту в
    // ній немає, — інакше лишаємо ту, що лежить.
    const knownRows = ownSearchQueriesCache.ownerId === owner.uid ? ownSearchQueriesCache.rows : null;
    const isNewQuery = Array.isArray(knownRows) && !knownRows.some(row => row.queryId === queryKey);
    writeKey = `${owner.uid}|${queryKey}`;
    recordedSearchQueryWrites.set(writeKey, writeDone);
    await update(ref2(database, `${ownerPath}/${queryKey}`), {
      query: normalizedQuery,
      updatedAt: now,
      count: increment(1),
      ...(isNewQuery ? { createdAt: now } : {}),
    });
    resolveWrite(true);
    // Аналітика — окремим записом, а не в тому самому: правила викочує свій
    // workflow, і поки прод ще не знає нових полів, відмова забрала б разом із
    // ними й сам запит. Так запит лишається в історії за будь-яких правил.
    const analyticsFields = sanitizeSearchQueryAnalytics(analytics);
    if (Object.keys(analyticsFields).length) {
      update(ref2(database, `${ownerPath}/${queryKey}`), analyticsFields)
        .catch(error => console.warn('[searchQueries] analytics not recorded', error));
    }

    lastRecordedSearchQuery = { ownerId: owner.uid, query: normalizedQuery, key: queryKey, at: now };
    rememberSearchQueryLocally(owner.uid, normalizedQuery);
  } catch (error) {
    if (writeKey && recordedSearchQueryWrites.get(writeKey) === writeDone) recordedSearchQueryWrites.delete(writeKey);
    console.error('Error adding matching search query:', error);
  } finally {
    resolveWrite(false);
  }
};

/**
 * Дописати наслідок пошуку в ряд історії: скільки карток показано, що
 * обрано на картці наміру. Ряд, якого ця вкладка не записувала, — пропуск
 * (пауза в наборі запиту не пишеться в історію, і наслідок її теж ні), хіба
 * що `commitIfMissing`: вибір на картці наміру — це завершений запит, навіть
 * коли людина не натиснула Enter і не вийшла з поля.
 */
export const recordSearchQueryOutcome = async (searchQuery, analytics = {}, { commitIfMissing = false } = {}) => {
  try {
    const owner = auth.currentUser;
    if (!owner) return false;
    const fields = sanitizeSearchQueryAnalytics(analytics);
    if (!Object.keys(fields).length) return false;
    const normalizedQuery = normalizeSearchQuery(searchQuery);
    if (!shouldStoreSearchQuery(normalizedQuery)) return false;
    const queryKey = encodeSearchQueryKey(normalizedQuery);
    if (!queryKey) return false;
    const pending = recordedSearchQueryWrites.get(`${owner.uid}|${queryKey}`);
    const recorded = pending ? await pending : false;
    if (!recorded) {
      if (!commitIfMissing) return false;
      await addMatchingSearchQuery(normalizedQuery, fields);
      return true;
    }
    await update(ref2(database, `${SEARCH_QUERIES_ROOT_PATH}/${owner.uid}/${queryKey}`), fields);
    return true;
  } catch (error) {
    console.warn('[searchQueries] outcome not recorded', error);
    return false;
  }
};

export const removeDislikeUser = async (userId, ownerId) => {
  try {
    const owner = auth.currentUser;
    if (!owner) return;
    const resolvedOwnerId = ownerId || owner.uid;
    await writeReactionsThroughCache(
      [{ kind: 'dislikes', ownerId: resolvedOwnerId, userId, value: null }],
    );
  } catch (error) {
    console.error('Error removing dislike user:', error);
  }
};

// Reaction lists belong to their owner, so a read of someone else's node can
// legitimately be refused. Мовчазний `{}` на відмову зрівнює «прав немає» з
// «список порожній»: саме через це кнопка «Like/Dislike» на чужій картці
// показувала порожньо, поки правила бази не пускали адміна. Викликач, який
// уміє показати причину, просить `{ rethrow: true }`; решта поводиться як досі.
export const isReactionPermissionDeniedError = error => {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || '').toLowerCase();
  return code.includes('permission-denied')
    || code.includes('permission_denied')
    || message.includes('permission_denied')
    || message.includes('permission denied');
};

// Retrieve favorites for a specific owner
export const fetchFavoriteUsers = async (ownerId, { rethrow = false } = {}) => {
  try {
    const favRef = ref2(database, `multiData/favorites/${ownerId}`);
    const snap = await get(favRef);
    return snap.exists() ? snap.val() : {};
  } catch (error) {
    console.error('Error fetching favorite users:', error);
    if (rethrow) throw error;
    return {};
  }
};

// Load full user records for all favorites of the given owner
export const fetchFavoriteUsersData = async (ownerId, { rethrow = false } = {}) => {
  try {
    const favoriteIds = await fetchFavoriteUsers(ownerId, { rethrow });
    const ids = Object.keys(favoriteIds || {});
    const results = await Promise.all(ids.map(id => fetchUserById(id)));
    const data = {};
    results.forEach((user, idx) => {
      if (user) data[ids[idx]] = user;
    });
    return data;
  } catch (error) {
    console.error('Error fetching favorite users data:', error);
    if (rethrow) throw error;
    return {};
  }
};

export const getMedicationScheduleRef = (ownerId, userId) => {
  if (!ownerId || !userId) return null;
  return ref2(database, `multiData/stimulation/${ownerId}/${userId}`);
};

export const fetchMedicationSchedule = async (ownerId, userId) => {
  try {
    const scheduleRef = getMedicationScheduleRef(ownerId, userId);
    if (!scheduleRef) return null;
    const snapshot = await get(scheduleRef);
    return snapshot.exists() ? snapshot.val() : null;
  } catch (error) {
    console.error('Error fetching medication schedule:', error);
    return null;
  }
};

export const saveMedicationSchedule = async (ownerId, userId, data) => {
  try {
    const scheduleRef = getMedicationScheduleRef(ownerId, userId);
    if (!scheduleRef) return;
    await set(scheduleRef, data ?? null);
  } catch (error) {
    console.error('Error saving medication schedule:', error);
    throw error;
  }
};

export const deleteMedicationSchedule = async (ownerId, userId) => {
  const scheduleRef = getMedicationScheduleRef(ownerId, userId);
  if (!scheduleRef) {
    throw new Error('Missing ownerId or userId for medication schedule deletion');
  }

  try {
    await remove(scheduleRef);
  } catch (error) {
    console.error('Error deleting medication schedule:', error);
    throw error;
  }
};

export const clearMedicationScheduleAfterDay = async (
  ownerId,
  userId,
  dayLimit = MEDICATION_SCHEDULE_CLEANUP_DAY_LIMIT,
) => {
  const scheduleRef = getMedicationScheduleRef(ownerId, userId);
  if (!scheduleRef) {
    throw new Error('Missing ownerId or userId for medication schedule clearing');
  }

  const extractRows = rows => {
    if (Array.isArray(rows)) {
      return { list: rows, type: 'array' };
    }

    if (rows && typeof rows === 'object') {
      const keys = Object.keys(rows).sort((a, b) => {
        const numA = Number(a);
        const numB = Number(b);
        const hasNumA = Number.isFinite(numA);
        const hasNumB = Number.isFinite(numB);

        if (hasNumA && hasNumB) {
          return numA - numB;
        }

        if (hasNumA) return -1;
        if (hasNumB) return 1;

        return a.localeCompare(b);
      });

      return { list: keys.map(key => rows[key]), type: 'object', keys };
    }

    return { list: [], type: 'array' };
  };

  const cloneRow = row => {
    if (!row || typeof row !== 'object') {
      return row;
    }

    const base = { ...row };
    if (row.values && typeof row.values === 'object') {
      base.values = { ...row.values };
    }
    return base;
  };

  const parseRowDate = value => {
    if (typeof value !== 'string' || value.length < 10) {
      return null;
    }

    const isoCandidate = value.slice(0, 10);
    const [year, month, day] = isoCandidate.split('-').map(Number);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
      return null;
    }

    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== day
    ) {
      return null;
    }

    return parsed;
  };

  try {
    const snapshot = await get(scheduleRef);
    if (!snapshot.exists()) {
      return false;
    }

    const schedule = snapshot.val();
    if (!schedule || typeof schedule !== 'object') {
      return false;
    }

    const { list: rowsList, type, keys = [] } = extractRows(schedule.rows);
    if (rowsList.length <= dayLimit) {
      return false;
    }

    const today = new Date();
    const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const lastNonFutureRowIndex = rowsList.reduce((lastIndex, row, index) => {
      const rowDate = parseRowDate(row?.date);
      if (!rowDate) return lastIndex;
      return rowDate <= todayUtc ? index : lastIndex;
    }, -1);

    const keepCount = Math.max(dayLimit, lastNonFutureRowIndex + 1);
    if (rowsList.length <= keepCount) {
      return false;
    }

    const trimmedList = rowsList.slice(0, keepCount).map(cloneRow);

    let trimmedRows;
    if (type === 'array') {
      trimmedRows = trimmedList;
    } else {
      trimmedRows = {};
      trimmedList.forEach((row, index) => {
        const key = keys[index] ?? String(index);
        trimmedRows[key] = row;
      });
    }

    const updatedSchedule = {
      ...schedule,
      rows: trimmedRows,
      updatedAt: Date.now(),
    };

    await set(scheduleRef, updatedSchedule);
    return true;
  } catch (error) {
    console.error('Error clearing medication schedule after day limit:', error);
    throw error;
  }
};

export const fetchDislikeUsers = async (ownerId, { rethrow = false } = {}) => {
  try {
    const refPath = ref2(database, `multiData/dislikes/${ownerId}`);
    const snap = await get(refPath);
    return snap.exists() ? snap.val() : {};
  } catch (error) {
    console.error('Error fetching dislike users:', error);
    if (rethrow) throw error;
    return {};
  }
};

export const fetchDislikeUsersData = async (ownerId, { rethrow = false } = {}) => {
  try {
    const dislikeIds = await fetchDislikeUsers(ownerId, { rethrow });
    const ids = Object.keys(dislikeIds || {});
    const results = await Promise.all(ids.map(id => fetchUserById(id)));
    const data = {};
    results.forEach((user, idx) => {
      if (user) data[ids[idx]] = user;
    });
    return data;
  } catch (error) {
    console.error('Error fetching dislike users data:', error);
    if (rethrow) throw error;
    return {};
  }
};

const getStimulationShortcutsPath = ownerId =>
  `multiData/stimulationShortcuts/${ownerId}`;

export const fetchStimulationShortcutIds = async ownerId => {
  if (!ownerId) return [];
  try {
    const shortcutRef = ref2(database, getStimulationShortcutsPath(ownerId));
    const snapshot = await get(shortcutRef);
    if (!snapshot.exists()) return [];
    return Object.keys(snapshot.val()).filter(Boolean);
  } catch (error) {
    console.error('Error fetching stimulation shortcuts:', error);
    return [];
  }
};

export const addStimulationShortcutId = async (ownerId, userId) => {
  if (!ownerId || !userId) return;
  try {
    await set(
      ref2(database, `${getStimulationShortcutsPath(ownerId)}/${userId}`),
      true,
    );
  } catch (error) {
    console.error('Error adding stimulation shortcut:', error);
  }
};

export const removeStimulationShortcutId = async (ownerId, userId) => {
  if (!ownerId || !userId) return;
  try {
    await remove(
      ref2(database, `${getStimulationShortcutsPath(ownerId)}/${userId}`),
    );
  } catch (error) {
    console.error('Error removing stimulation shortcut:', error);
  }
};

export const replaceStimulationShortcutIds = async (ownerId, ids) => {
  if (!ownerId) return;
  const shortcutPath = getStimulationShortcutsPath(ownerId);
  const shortcutRef = ref2(database, shortcutPath);
  try {
    const normalizedIds = Array.isArray(ids)
      ? Array.from(new Set(ids.filter(Boolean).map(String)))
      : [];

    if (normalizedIds.length === 0) {
      await remove(shortcutRef);
      return;
    }

    const existingSnapshot = await get(shortcutRef);
    const existingIds = existingSnapshot.exists() ? existingSnapshot.val() : {};
    const normalizedSet = new Set(normalizedIds);

    const updates = {};

    Object.keys(existingIds).forEach(id => {
      if (!normalizedSet.has(id)) {
        updates[id] = null;
      }
    });

    normalizedIds.forEach(id => {
      updates[id] = true;
    });

    if (Object.keys(updates).length === 0) {
      // No changes required but ensure the structure matches the per-user writes
      return;
    }

    await update(ref2(database, shortcutPath), updates);
  } catch (error) {
    console.error('Error replacing stimulation shortcuts:', error);
    throw error;
  }
};

export const fetchCycleUsersData = async (
  statuses = ['stimulation', 'pregnant'],
) => {
  try {
    const list = Array.isArray(statuses) ? statuses : [statuses];
    const normalizedStatuses = Array.from(
      new Set(
        list
          .filter(status => typeof status === 'string')
          .map(status => status.trim())
          .filter(Boolean),
      ),
    );

    if (normalizedStatuses.length === 0) {
      return {};
    }

    const idSet = new Set();

    await Promise.all(
      normalizedStatuses.map(async status => {
        // `cycleStatus` живе у `profileWorkflow` — там і питаємо. Раніше
        // запит ішов у legacy `users`, тобто екран циклів показував те, що
        // лежало в дзеркалі, а не те, що веб зберіг.
        const q = query(
          ref2(database, PROFILE_NODES.profileWorkflow),
          orderByChild('cycleStatus'),
          equalTo(status),
        );
        const snap = await get(q);
        if (snap.exists()) {
          Object.keys(snap.val()).forEach(id => idSet.add(id));
        }
      }),
    );

    if (idSet.size === 0) {
      return {};
    }

    const ids = Array.from(idSet);
    const records = await Promise.all(ids.map(id => fetchUserById(id)));

    const data = {};
    records.forEach((user, index) => {
      if (!user) return;
      const key = user.userId || ids[index];
      data[key] = user;
    });

    return data;
  } catch (error) {
    console.error('Error fetching cycle users data:', error);
    return {};
  }
};

// ---------------------------------------------------------------------------
// Public profile comments (matching spec §8)
//
// A different thing from multiData/comments, which holds one *private* note per
// (owner, card). These are public records about a third party, written under the
// author's own name and readable by every signed-in user of the base, so they
// live in their own tree, keyed by a push id, and every write carries the
// author's uid for the security rules to check.
//
//   comments/{profileId}/{commentId} = {
//     text, authorId, authorName, createdAt, updatedAt | null, visibility
//   }
//
// `replies/{commentId}` is reserved for the subject's own answer to a record
// about them. It is not implemented here - the slot exists so adding it later
// doesn't reshape what is already stored.
export const PUBLIC_COMMENTS_ROOT_PATH = 'comments';
export const PUBLIC_COMMENT_REPLIES_ROOT_PATH = 'replies';
export const PUBLIC_COMMENT_MAX_LENGTH = 2000;

/**
 * Перенесеному відгуку межа в 2000 знаків не підходить, і послабити її можна
 * лише адміну.
 *
 * 2000 — це межа для того, хто пише коментар **зараз**: стільки вистачає на
 * відгук і не вистачає на зловживання. Але перенос з приватних нотаток
 * (`utils/legacyImportCommentMigration`) не пише новий текст, а рятує вже
 * написаний — довгий опис випадку, який агенція вела місяцями. Обрізати його
 * означає загубити частину відгуку, а розрізати на два записи — вдати, що
 * авторка писала двічі.
 *
 * Тому довший текст приймається тільки від адмінів — тих самих двох uid, яким
 * правило вже дозволяє назвати чужого автора. Для решти межа лишається
 * колишня, і тримає її не код, а `database.rules.json`.
 */
export const PUBLIC_COMMENT_ADMIN_MAX_LENGTH = 10000;

export const resolvePublicCommentMaxLength = uid => (
  isAdminUid(uid) ? PUBLIC_COMMENT_ADMIN_MAX_LENGTH : PUBLIC_COMMENT_MAX_LENGTH
);

/**
 * Шлях до прапорця «на цю картку є публічний відгук» — `matchingCards/{id}/hasPublicReview`.
 *
 * Кожен writer коментаря чіпає його тим самим атомарним записом, яким чіпає й
 * сам відгук: правило бази (`hasPublicReview.validate`) вимагає, щоб значення
 * збігалось із `comments/{id}.hasChildren()`, тож сплутати прапорець з реальним
 * станом дерева тут не можна — база просто відхилить неправильне значення.
 */
const matchingCardPublicReviewFlagPath = profileId =>
  `${MATCHING_CARDS_ROOT}/${profileId}/${MATCHING_CARD_REVIEW_FLAG_FIELD}`;

const normalizePublicComment = (id, value) => ({
  id,
  text: typeof value?.text === 'string' ? value.text : '',
  authorId: typeof value?.authorId === 'string' ? value.authorId : '',
  authorName: typeof value?.authorName === 'string' ? value.authorName : '',
  createdAt: typeof value?.createdAt === 'number' ? value.createdAt : 0,
  updatedAt: typeof value?.updatedAt === 'number' ? value.updatedAt : null,
  visibility: value?.visibility === 'public' ? 'public' : 'public',
});

const sortPublicComments = comments =>
  [...comments].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

const readPublicProfileComments = async profileIds => {
  const ids = Array.from(new Set((profileIds || []).filter(Boolean)));
  if (!ids.length) return {};

  const entries = await Promise.all(ids.map(async profileId => {
    const snap = await firebaseGet(ref2(database, `${PUBLIC_COMMENTS_ROOT_PATH}/${profileId}`));
    if (!snap.exists()) return [profileId, []];
    const value = snap.val() || {};
    return [profileId, sortPublicComments(
      Object.entries(value).map(([id, comment]) => normalizePublicComment(id, comment))
    )];
  }));

  return Object.fromEntries(entries);
};

/** Для запису/видалення: помилка читання не є порожнім списком. */
export const fetchPublicProfileCommentsStrict = profileIds => readPublicProfileComments(profileIds);

export const fetchPublicProfileComments = async (profileIds = []) => {
  try {
    return await readPublicProfileComments(profileIds);
  } catch (error) {
    console.error('Error fetching public comments:', error);
    return Object.fromEntries((profileIds || []).filter(Boolean).map(profileId => [profileId, []]));
  }
};

/*
 * Публічні відгуки для стрічки — за загальним правилом кеша матчингу
 * (`utils/matchingCachePolicy`): картка з прапорцем `hasPublicReview` читала
 * свої відгуки на кожному відкритті сторінки. Свій запис відгуку (додати,
 * правити, зняти) забуває кеш картки (`forgetCachedPublicReviews`), тож свіже
 * приїде наступним же читанням.
 *
 * **Чужі відгуки звіряються з версією, а не годинником** (13.11). Кеш пристрою
 * (шість годин) памʼятає й порожню відповідь, і поки його тримав сам TTL,
 * відгук, написаний з іншого пристрою, читач бачив аж за шість годин — навіть
 * після перезавантаження. Тепер запис кешу несе версію відгуків картки
 * (`reviewsAt`, її ставить тригер функцій на кожен запис відгуку) і
 * перечитується, коли картка принесла новішу (`versions`). Картка до появи
 * мітки версії не має — тоді хоча б порожній запис кешу при прапорці «є
 * відгуки» (`expected`) — не відповідь.
 * Збій читання в кеш не лягає: порожній список тоді не відповідь, а помилка.
 */
const publicReviewsStore = createMatchingTimedStore('publicReviews', { maxEntries: 600 });
const forgetCachedPublicReviews = profileId => publicReviewsStore.forget(String(profileId || ''));

const readStoredPublicReviews = (id, { version = 0, expected = false } = {}) => {
  const stored = publicReviewsStore.read(id);
  if (!stored) return null;
  // Записи до версій — сам масив.
  const comments = Array.isArray(stored) ? stored : (Array.isArray(stored.comments) ? stored.comments : null);
  if (!comments) return null;
  const storedVersion = Array.isArray(stored) ? 0 : Number(stored.version) || 0;
  if (version > storedVersion) return null;
  if (expected && !comments.length) return null;
  return comments;
};

export const fetchPublicProfileCommentsCached = async (profileIds = [], { versions = {}, expected = {} } = {}) => {
  const ids = Array.from(new Set((profileIds || []).filter(Boolean).map(String)));
  const result = {};
  const missing = [];
  ids.forEach(id => {
    const stored = readStoredPublicReviews(id, { version: Number(versions[id]) || 0, expected: expected[id] === true });
    if (stored) result[id] = stored;
    else missing.push(id);
  });
  if (!missing.length) return result;
  try {
    const fetched = await readPublicProfileComments(missing);
    Object.entries(fetched).forEach(([id, comments]) => {
      publicReviewsStore.write(id, { comments, version: Number(versions[id]) || 0 });
      result[id] = comments;
    });
  } catch (error) {
    console.error('Error fetching public comments:', error);
    missing.forEach(id => { result[id] = []; });
  }
  return result;
};

export const addPublicProfileComment = async ({ profileId, text, authorName = '' }) => {
  forgetCachedPublicReviews(profileId);
  const user = auth.currentUser;
  if (!user) throw new Error('User not authenticated');
  if (!profileId) throw new Error('profileId обовʼязковий');

  const trimmed = String(text || '').trim();
  if (!trimmed) throw new Error('Порожній коментар не зберігається');
  const maxLength = resolvePublicCommentMaxLength(user.uid);
  if (trimmed.length > maxLength) {
    throw new Error(`Коментар довший за ${maxLength} символів (${trimmed.length})`);
  }

  const listRef = ref2(database, `${PUBLIC_COMMENTS_ROOT_PATH}/${profileId}`);
  // Ключ push SDK складає на пристрої, без бази, — тож відгук має адресу й
  // без звʼязку.
  const commentRef = push(listRef);
  // Відгук іде через чергу записів пристрою (`utils/writeOutbox`), як
  // реакції й памʼятки: без звʼязку `update` SDK висить у памʼяті вкладки, і
  // закрита вкладка губила вже показаний людині відгук. Тут на запис не
  // чекаємо — відгук показується одразу, а `delivered` каже, коли база його
  // прийняла (відмова — помилка; той, хто писав, прибирає відгук з екрана).
  // Прапорець картки лягає в тому самому записі, яким лягає відгук: перший
  // відгук на картку без цього доїжджав би до бази, а рядок стрічки — ні, аж
  // до наступного, нічим не повʼязаного збереження анкети.
  const delivered = enqueueOutboxWrite({
    uid: user.uid,
    patch: {
      [`${PUBLIC_COMMENTS_ROOT_PATH}/${profileId}/${commentRef.key}`]: {
        text: trimmed,
        authorId: user.uid,
        authorName: String(authorName || '').slice(0, 200),
        createdAt: serverTimestamp(),
        updatedAt: null,
        visibility: 'public',
      },
      [matchingCardPublicReviewFlagPath(profileId)]: true,
    },
    meta: { type: 'publicReview', profileId: String(profileId) },
  });

  return {
    id: commentRef.key,
    text: trimmed,
    authorId: user.uid,
    authorName: String(authorName || '').slice(0, 200),
    createdAt: Date.now(),
    updatedAt: null,
    visibility: 'public',
    delivered,
  };
};

// Відмова бази відгуку, досланого з минулої вкладки: на пристрої його
// показувати не можна — забути кеш відгуків картки, наступне читання візьме
// правду з бази. Відмову з цієї вкладки прибирає з екрана той, хто писав.
registerOutboxRejectionHandler('publicReview', meta => {
  if (meta?.profileId) forgetCachedPublicReviews(meta.profileId);
});

// Публічний запис від імені того, хто акаунта не має.
//
// Звичайний `addPublicProfileComment` підписує запис тим, хто його пише, і
// правило бази вимагає рівно цього: на створенні `authorId` мусить дорівнювати
// `auth.uid`. Але відгуки, зібрані до появи застосунку (картки з коротким id
// на кшталт `TG0001`), написані людьми, які акаунта не заводили: підписати їх
// адміном, який запускає міграцію, означало б збрехати про автора, а викинути
// автора — втратити єдине, що про нього відомо: імʼя з позначки `writer`.
//
// Тому `authorId` тут — синтетичний (`makeLegacyCommentAuthorId`), і правило
// пускає такий запис лише адміну (`comments/$profileId/$commentId/authorId`).
// Наслідок свідомий: власником запису не стає ніхто — редагувати й знімати
// його може тільки адмін, як і будь-який інший чужий відгук.
//
// `createdAt` береться з переносу, а не з годинника: відгук написано тоді, коли
// його записали, і порядок у стрічці мусить це показувати.
export const addPublicProfileCommentAs = async ({
  profileId,
  text,
  authorId,
  authorName = '',
  createdAt,
}) => {
  forgetCachedPublicReviews(profileId);
  const user = auth.currentUser;
  if (!user) throw new Error('User not authenticated');
  if (!isAdminUid(user.uid)) throw new Error('Публічний запис від чужого імені створює лише адмін');
  if (!profileId) throw new Error('profileId обовʼязковий');

  const trimmed = String(text || '').trim();
  if (!trimmed) throw new Error('Порожній коментар не зберігається');
  const maxLength = resolvePublicCommentMaxLength(user.uid);
  if (trimmed.length > maxLength) {
    throw new Error(`Коментар довший за ${maxLength} символів (${trimmed.length})`);
  }

  const resolvedAuthorId = String(authorId || '').trim() || user.uid;
  const resolvedAuthorName = String(authorName || '').slice(0, 200);
  const resolvedCreatedAt = Number(createdAt) > 0 ? Number(createdAt) : Date.now();

  const commentRef = push(ref2(database, `${PUBLIC_COMMENTS_ROOT_PATH}/${profileId}`));
  await update(ref2(database), {
    [`${PUBLIC_COMMENTS_ROOT_PATH}/${profileId}/${commentRef.key}`]: {
      text: trimmed,
      authorId: resolvedAuthorId,
      authorName: resolvedAuthorName,
      createdAt: resolvedCreatedAt,
      updatedAt: null,
      visibility: 'public',
    },
    [matchingCardPublicReviewFlagPath(profileId)]: true,
  });

  return {
    id: commentRef.key,
    text: trimmed,
    authorId: resolvedAuthorId,
    authorName: resolvedAuthorName,
    createdAt: resolvedCreatedAt,
    updatedAt: null,
    visibility: 'public',
  };
};

// authorId and createdAt are immutable after creation, so an edit only ever
// touches the text and the updatedAt stamp - the rules reject anything else.
//
// Правка й видалення відгуку йдуть через чергу записів пристрою
// (`utils/writeOutbox`), як і новий відгук: на базу тут не чекаємо, а
// `delivered` у відповіді каже, коли вона прийняла. Прапорця
// `hasPublicReview` ні той, ні інший більше не чіпає — його перераховує
// тригер функцій (`syncPublicReviewFlag`). Доти видалення спершу читало, чи
// лишились інші відгуки, і без звʼязку це читання висіло: зняти чи поправити
// відгук без мережі було не можна.
export const updatePublicProfileComment = async ({ profileId, commentId, text }) => {
  forgetCachedPublicReviews(profileId);
  const user = auth.currentUser;
  if (!user) throw new Error('User not authenticated');
  if (!profileId || !commentId) throw new Error('profileId і commentId обовʼязкові');

  const trimmed = String(text || '').trim();
  // Стертий текст — це і є зняття відгуку.
  if (!trimmed) return deletePublicProfileComment({ profileId, commentId });
  const maxLength = resolvePublicCommentMaxLength(user.uid);
  if (trimmed.length > maxLength) {
    throw new Error(`Коментар довший за ${maxLength} символів (${trimmed.length})`);
  }

  const commentPath = `${PUBLIC_COMMENTS_ROOT_PATH}/${profileId}/${commentId}`;
  const delivered = enqueueOutboxWrite({
    uid: user.uid,
    patch: {
      [`${commentPath}/text`]: trimmed,
      [`${commentPath}/updatedAt`]: serverTimestamp(),
    },
    meta: { type: 'publicReview', profileId: String(profileId) },
  });
  return { id: commentId, text: trimmed, updatedAt: Date.now(), delivered };
};

// Автор прибирає власний запис, адмін — будь-який: публічний коментар про третю
// особу мусить мати кому зняти. Правило RTDB на comments/{profileId}/{commentId}
// пускає видалення тому самому колу (автор або адмін), тож обидві дороги —
// стерти текст і натиснути «видалити» — ведуть сюди.
export const deletePublicProfileComment = async ({ profileId, commentId }) => {
  forgetCachedPublicReviews(profileId);
  const user = auth.currentUser;
  if (!user) throw new Error('User not authenticated');
  if (!profileId || !commentId) throw new Error('profileId і commentId обовʼязкові');

  const delivered = enqueueOutboxWrite({
    uid: user.uid,
    patch: { [`${PUBLIC_COMMENTS_ROOT_PATH}/${profileId}/${commentId}`]: null },
    meta: { type: 'publicReview', profileId: String(profileId) },
  });
  return { deleted: true, delivered };
};

export const COMMENTS_ROOT_PATH = 'multiData/comments';
const getCommentPath = (ownerId, cardId) =>
  [COMMENTS_ROOT_PATH, ownerId, cardId].filter(Boolean).join('/');
const normalizeComment = value => ({
  text: typeof value?.text === 'string' ? value.text : '',
  lastAction: typeof value?.updatedAt === 'number' ? value.updatedAt : 0,
});

/*
 * Памʼятка йде через чергу пристрою (`utils/writeOutbox`), як і реакції:
 * без звʼязку вона переживає перезавантаження й досилається на наступному
 * вході. У кеш памʼяток вона лягає **до** запису, а не після: черга може
 * чекати звʼязку годинами, і екран мусить показувати набране весь цей час
 * (новіша за базу памʼятка перемагає — `shouldUseServerComment`). Відмова
 * бази забуває її з кеша (`registerOutboxRejectionHandler('comment', …)`).
 */
const writeCommentThroughOutbox = ({ uid, ownerId, cardId, value }) => {
  rememberCommentWrite(ownerId, cardId, value?.text || '', value?.updatedAt || Date.now());
  invalidateOwnerCommentsCache(ownerId);
  return enqueueOutboxWrite({
    uid,
    patch: { [getCommentPath(ownerId, cardId)]: value },
    meta: { type: 'comment', ownerId, cardId },
  });
};

// Особистий коментар адміна до картки — multiData/comments/{ownerId}/{cardId} = { text, updatedAt }.
// Рівно один запис на пару ownerId+cardId: повторне збереження оновлює його
// (set), а не створює новий запис із випадковим ключем (push() не використовується).
export const setUserComment = async (cardId, text, ownerId) => {
  try {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('User not authenticated');
    }
    if (!cardId || typeof text !== 'string') {
      throw new Error('cardId і text обовʼязкові');
    }
    const commentsOwnerId = ownerId || user.uid;
    const updatedAt = Date.now();
    await writeCommentThroughOutbox({ uid: user.uid, ownerId: commentsOwnerId, cardId, value: { text, updatedAt } });
    return { lastAction: updatedAt, text };
  } catch (error) {
    console.error('Error setting comment:', error);
    // A comment is saved outside the card payload, so callers cannot infer a
    // failed write from the regular profile save. Keep the Firebase error
    // intact (notably `PERMISSION_DENIED`) so the comment field can surface it.
    throw error;
  }
};

export const updateCommentByOwner = async ({ ownerId, cardId, text }) => {
  try {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('User not authenticated');
    }
    if (!ownerId || !cardId || typeof text !== 'string') {
      throw new Error('ownerId, cardId і text обовʼязкові');
    }
    const updatedAt = Date.now();
    await writeCommentThroughOutbox({ uid: user.uid, ownerId, cardId, value: { text, updatedAt } });
    return { lastAction: updatedAt, ownerId };
  } catch (error) {
    console.error('Error updating comment by owner:', error);
    return null;
  }
};

export const deleteCommentByOwner = async ({ ownerId, cardId }) => {
  try {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('User not authenticated');
    }
    if (!ownerId || !cardId) {
      throw new Error('ownerId і cardId обовʼязкові');
    }
    await writeCommentThroughOutbox({ uid: user.uid, ownerId, cardId, value: null });
    return true;
  } catch (error) {
    console.error('Error deleting comment by owner:', error);
    return false;
  }
};

// Памʼять вкладки для точкових читань нотатки. Ту саму нотатку картки питали
// одночасно кілька місць — стрічка (`loadCommentsFor`), поле нотатки й блок
// картки, — і кожне до того, як інше встигло її покласти в кеш: виходило по
// два-три однакові запити на картку. Тепер запит у дорозі ділиться, а
// відповідь живе хвилину; будь-який запис нотатки цю памʼять скидає
// (`invalidateOwnerCommentsCache`).
const commentPointCache = new Map();
const COMMENT_POINT_TTL_MS = 60 * 1000;

export const fetchUserComment = async (ownerId, cardId) => {
  try {
    if (!ownerId || !cardId) return null;
    const key = `${ownerId}::${cardId}`;
    const cached = commentPointCache.get(key);
    if (cached && Date.now() - cached.at < COMMENT_POINT_TTL_MS) return await cached.promise;
    const promise = get(ref2(database, getCommentPath(ownerId, cardId)))
      .then(snap => (snap.exists() ? normalizeComment(snap.val()) : null));
    commentPointCache.set(key, { promise, at: Date.now() });
    promise.catch(() => commentPointCache.delete(key));
    return await promise;
  } catch (error) {
    console.error('Error fetching comment:', error);
    return null;
  }
};

// Зберігає (або, для порожнього тексту, видаляє) особистий коментар поточного
// адміна до картки в multiData/comments/{ownerId}/{cardId} — замінює старий підхід "писати прямо
// в поле myComment на картці".
export const saveMyCardComment = async (cardId, text, ownerId) => {
  const trimmed = (text || '').trim();
  if (!trimmed) {
    const commentsOwnerId = ownerId || auth.currentUser?.uid;
    const deleted = await deleteCommentByOwner({ ownerId: commentsOwnerId, cardId });
    if (!deleted) {
      throw new Error('Не вдалося видалити коментар');
    }
    return null;
  }
  return setUserComment(cardId, text, ownerId);
};

// Moves an edited legacy card comment to the current admin's personal
// multiData record. The old copy lived in `users/{id}/myComment`; that node is
// closed now, so there is nothing left to clean up after the write.
export const migrateMyCardComment = async (cardId, text, ownerId) => {
  const user = auth.currentUser;
  if (!user) throw new Error('User not authenticated');
  if (!cardId) throw new Error('cardId обовʼязковий');

  const commentsOwnerId = ownerId || user.uid;
  const trimmed = String(text || '').trim();
  if (trimmed) {
    const updatedAt = Date.now();
    await set(ref2(database, getCommentPath(commentsOwnerId, cardId)), { text, updatedAt });
    invalidateOwnerCommentsCache(commentsOwnerId);
    return { lastAction: updatedAt };
  }

  await remove(ref2(database, getCommentPath(commentsOwnerId, cardId)));
  invalidateOwnerCommentsCache(commentsOwnerId);
  return null;
};

// Коментарі одного власника — це одне піддерево `multiData/comments/{ownerId}`,
// на яке правила дають читачеві право цілком.
//
// Списки його не читають (див. `fetchUserComments`): в активного адміна там
// тисячі записів. Цілком його бере лише міграція, і памʼять на короткий TTL
// тримає те саме читання від повторного запуску.
//
// Що лишається забороненим (і чого цей код не робить): корінь
// `multiData/comments` через усіх власників і будь-який легасі-корінь.
const ownerCommentsSubtreeCache = new Map();
const OWNER_COMMENTS_SUBTREE_TTL_MS = 2 * 60 * 1000;

const getCachedOwnerCommentsSubtree = ownerId => {
  const cached = ownerCommentsSubtreeCache.get(ownerId);
  if (!cached || Date.now() - cached.cachedAt > OWNER_COMMENTS_SUBTREE_TTL_MS) return null;
  return cached.promise;
};

const readOwnerCommentsSubtree = async ownerId => {
  const cached = getCachedOwnerCommentsSubtree(ownerId);
  if (cached) return cached;

  const promise = get(ref2(database, `${COMMENTS_ROOT_PATH}/${ownerId}`))
    .then(snapshot => (snapshot.exists() ? snapshot.val() || {} : {}))
    .catch(error => {
      // Не кешуємо провал: наступний виклик має спробувати ще раз.
      ownerCommentsSubtreeCache.delete(ownerId);
      throw error;
    });

  ownerCommentsSubtreeCache.set(ownerId, { promise, cachedAt: Date.now() });
  return promise;
};

/** Скидає кеш піддерева — після запису чи видалення коментаря. */
export const invalidateOwnerCommentsCache = ownerId => {
  [...commentPointCache.keys()]
    .filter(key => !ownerId || key.startsWith(`${ownerId}::`))
    .forEach(key => commentPointCache.delete(key));
  if (ownerId) ownerCommentsSubtreeCache.delete(ownerId);
  else ownerCommentsSubtreeCache.clear();
};

/**
 * Піддерево коментарів одного власника цілком — для міграції.
 *
 * Те саме читання, що й у пачки, але без кеша: міграція переносить записи
 * назовсім, і коментар, який вона не побачила через TTL, лишився б приватним
 * назавжди. Власник тут теж рівно один — корінь `multiData/comments` через усіх
 * власників не читається нізвідки, і звідси теж.
 */
export const fetchOwnerCommentsSubtree = async ownerId => {
  const owner = String(ownerId || '').trim();
  if (!owner) return {};
  invalidateOwnerCommentsCache(owner);
  incrementMatchingLoadStat('commentsSubtreeReads');
  return readOwnerCommentsSubtree(owner);
};

// Нотатки для списку — завжди поштучно, рівно за показаними картками.
//
// Тут був поріг: від восьми карток читалось піддерево власника цілком, «один
// запит замість N». У активного адміна те піддерево — тисячі нотаток і
// ~300 КБ, а питали його колекції «Обрані» / «Не цікаві», стрічка й
// список чернеток — на кожне відкриття, ще й по разу на кожного власника
// спільного доступу. Точковий запит важить сотню байтів і йде тим самим
// сокетом, тож двадцять карток коштують кілька кілобайт, а не весь архів
// нотаток. Піддерево цілком лишилось одній разовій міграції
// (`fetchOwnerCommentsSubtree`).
export const fetchUserComments = async (ownerId, cardIds = []) => {
  try {
    if (!ownerId || !Array.isArray(cardIds) || !cardIds.length) return {};

    const uniqueIds = [...new Set(cardIds.filter(Boolean))];
    incrementMatchingLoadStat('commentsReads', uniqueIds.length);
    const result = {};
    await Promise.all(uniqueIds.map(async cardId => {
      const comment = await fetchUserComment(ownerId, cardId);
      if (comment) result[cardId] = comment;
    }));
    return result;
  } catch (error) {
    console.error('Error fetching comments:', error);
    return {};
  }
};

export const fetchAllCommentsByCardId = async (cardId, ownerIds = []) => {
  try {
    if (!cardId) return [];
    const uniqueOwnerIds = [...new Set(ownerIds.filter(Boolean))];
    const comments = await Promise.all(uniqueOwnerIds.map(async ownerId => ({
      ownerId,
      comment: await fetchUserComment(ownerId, cardId),
    })));
    return comments.flatMap(({ ownerId, comment }) => {
      const text = String(comment?.text || '').trim();
      return text ? [{ ownerId, text, lastAction: comment.lastAction || 0 }] : [];
    });
  } catch (error) {
    console.error('Error fetching all comments by cardId:', error);
    return [];
  }
};

/*
 * Позначки власників про картку (`utils/ownerMarksTransfer`): нотатка,
 * обране / «не цікаво», дата дзвінка. Власники — ті самі, чиї нотатки блок
 * картки показує адмінові (`resolveMatchingMultiDataOwnerIds`: сам читач і
 * його `multiDataSourceUserIds`), тож перенести й прибрати можна рівно те,
 * що адмін бачить.
 */
export const resolveOwnerMarkOwnerIds = async () => {
  const viewerId = auth.currentUser?.uid;
  if (!viewerId) return [];
  const viewerProfile = getCard(viewerId) || await fetchUserById(viewerId);
  return resolveMatchingMultiDataOwnerIds({ viewerId, profile: viewerProfile });
};

/** `{ [ownerId]: { [cardId]: { comments, favorites, dislikes, getInTouch } } }` — точковими читаннями. */
export const readOwnerMarksForCards = async (cardIds = [], ownerIds = []) => {
  const cards = [...new Set(cardIds.filter(Boolean))];
  const owners = [...new Set(ownerIds.filter(Boolean))];
  noteRealtimeDemand();
  const reads = owners.flatMap(ownerId => cards.flatMap(cardId => OWNER_MARK_KINDS.map(kind => (
    get(ref2(database, ownerMarkPath(kind, ownerId, cardId)))
      .then(snap => ({ ownerId, cardId, kind, value: snap.exists() ? snap.val() : null }))
  ))));
  const result = {};
  (await Promise.all(reads)).forEach(({ ownerId, cardId, kind, value }) => {
    result[ownerId] = result[ownerId] || {};
    result[ownerId][cardId] = { ...(result[ownerId][cardId] || {}), [kind]: value };
  });
  return result;
};

// Після запису позначок чужим шляхом (не через чергу пристрою) кеші вкладки
// мусять дізнатись про зміну самі: нотатки — кеш памʼяток і точкова памʼять,
// реакції — кеш реакцій читача (для власника, чиї мапи він тримає).
const syncOwnerMarkCachesAfterPatch = patch => {
  const viewerId = auth.currentUser?.uid;
  Object.entries(patch).forEach(([path, value]) => {
    const [, kind, ownerId, cardId] = path.split('/');
    if (kind === 'comments') {
      if (value?.text) rememberCommentWrite(ownerId, cardId, value.text, value.updatedAt || Date.now());
      else forgetCachedComment(ownerId, cardId);
      invalidateOwnerCommentsCache(ownerId);
    } else if (OWNER_REACTION_KINDS.includes(kind) && viewerId) {
      patchCachedReactionValue(viewerId, ownerId, kind, cardId, value);
    }
  });
};

const applyOwnerMarksPatch = async patch => {
  if (!Object.keys(patch).length) return;
  noteRealtimeDemand();
  // Одним записом від кореня: перенос і зняття з дубля — атомарно, інакше
  // збій посередині лишав би позначку на обох картках або на жодній.
  await update(ref2(database), patch);
  syncOwnerMarkCachesAfterPatch(patch);
};

/**
 * Перенести позначки всіх видимих адмінові власників з дубля на картку.
 * Повертає `{ moved: [{ ownerId, kinds }], cleared }` — що переїхало і скільки
 * записів знято з дубля.
 */
export const transferOwnerMarksBetweenCards = async ({ sourceCardId, targetCardId, ownerIds } = {}) => {
  if (!sourceCardId || !targetCardId || sourceCardId === targetCardId) return { moved: [], cleared: 0 };
  const owners = ownerIds || await resolveOwnerMarkOwnerIds();
  const marks = await readOwnerMarksForCards([sourceCardId, targetCardId], owners);
  const patch = {};
  const moved = [];
  owners.forEach(ownerId => {
    const plan = planOwnerMarksTransfer({
      ownerId,
      sourceCardId,
      targetCardId,
      source: marks[ownerId]?.[sourceCardId],
      target: marks[ownerId]?.[targetCardId],
    });
    Object.assign(patch, plan.patch);
    if (plan.moved.length) moved.push({ ownerId, kinds: plan.moved });
  });
  await applyOwnerMarksPatch(patch);
  const cleared = Object.entries(patch).filter(([path, value]) => value === null && path.endsWith(`/${sourceCardId}`)).length;
  return { moved, cleared };
};

/** Прибрати позначки всіх видимих власників про картку (видалення картки). */
export const removeOwnerMarksOfCard = async (cardId, ownerIds) => {
  if (!cardId) return { cleared: 0 };
  const owners = ownerIds || await resolveOwnerMarkOwnerIds();
  const marks = await readOwnerMarksForCards([cardId], owners);
  const patch = {};
  owners.forEach(ownerId => {
    Object.assign(patch, planOwnerMarksRemoval({ ownerId, cardId, marks: marks[ownerId]?.[cardId] }).patch);
  });
  await applyOwnerMarksPatch(patch);
  return { cleared: Object.keys(patch).length };
};

/*
 * Нотатка інспектора — `multiData/inspectorNotes/{cardId}` (`utils/inspectorNotes`):
 * одна на картку, окремо від особистих нотаток адмінів. Блок картки показує її
 * кожному адмінові окремим рядком; порівняння дублікатів переносить, видалення
 * картки знімає. Відповідь точкового читання живе хвилину в памʼяті таба, як і
 * в особистих нотаток (`fetchUserComment`), а будь-який запис її скидає.
 */
const inspectorNoteCache = new Map();
const INSPECTOR_NOTE_TTL_MS = 60 * 1000;

export const forgetInspectorNote = cardId => { inspectorNoteCache.delete(cardId); };

export const fetchInspectorNote = async cardId => {
  if (!cardId) return null;
  const cached = inspectorNoteCache.get(cardId);
  if (cached && Date.now() - cached.at < INSPECTOR_NOTE_TTL_MS) return cached.promise;
  noteRealtimeDemand();
  const promise = get(ref2(database, inspectorNotePath(cardId))).then(snap => {
    const value = snap.exists() ? snap.val() : null;
    const text = inspectorNoteText(value);
    return text ? { text, updatedAt: Number(value.updatedAt) || 0 } : null;
  });
  inspectorNoteCache.set(cardId, { promise, at: Date.now() });
  promise.catch(() => inspectorNoteCache.delete(cardId));
  return promise;
};

/** Порожній текст знімає нотатку. Повертає `{ text, updatedAt }` або `null` (знято). */
export const saveInspectorNote = async (cardId, text) => {
  if (!cardId) throw new Error('cardId обовʼязковий');
  const trimmed = String(text || '').trim();
  noteRealtimeDemand();
  forgetInspectorNote(cardId);
  if (!trimmed) {
    await remove(ref2(database, inspectorNotePath(cardId)));
    return null;
  }
  const value = { text: trimmed, updatedAt: Date.now() };
  await set(ref2(database, inspectorNotePath(cardId)), value);
  return value;
};

/**
 * Історія вагітностей картки (`multiData/pregnancyHistory/{cardId}`) — сирий
 * обʼєкт або `null`. Читають лише адміни (правила), тож виклик — тільки з
 * адмінського блоку картки, на явне відкриття вкладки.
 */
export const fetchPregnancyHistory = async cardId => {
  if (!cardId) return null;
  noteRealtimeDemand();
  const snap = await get(ref2(database, pregnancyHistoryPath(cardId)));
  return snap.exists() ? snap.val() : null;
};

/**
 * Записує історію вагітностей цілим обʼєктом (замінює попередню). Перевірку
 * формату робить `validatePregnancyHistoryInput` до виклику; правила бази —
 * остання перевірка й доступ (лише адміни й інспектор).
 */
export const savePregnancyHistory = async (cardId, history) => {
  if (!cardId) throw new Error('cardId обовʼязковий');
  noteRealtimeDemand();
  await set(ref2(database, pregnancyHistoryPath(cardId)), history);
  return history;
};

export const transferInspectorNoteBetweenCards = async ({ sourceCardId, targetCardId } = {}) => {
  if (!sourceCardId || !targetCardId || sourceCardId === targetCardId) return { moved: false, cleared: false };
  noteRealtimeDemand();
  const [source, target] = await Promise.all([sourceCardId, targetCardId].map(cardId => (
    get(ref2(database, inspectorNotePath(cardId))).then(snap => (snap.exists() ? snap.val() : null))
  )));
  const { patch, moved } = planInspectorNoteTransfer({ sourceCardId, targetCardId, source, target });
  if (!Object.keys(patch).length) return { moved: false, cleared: false };
  // Одним записом від кореня: перенос і зняття з дубля — атомарно.
  await update(ref2(database), patch);
  forgetInspectorNote(sourceCardId);
  forgetInspectorNote(targetCardId);
  return { moved, cleared: patch[inspectorNotePath(sourceCardId)] === null };
};

/** Перенести історію вагітностей з дубля на картку й зняти з дубля. `moved` — скільки циклів і рядків додано. */
export const transferPregnancyHistoryBetweenCards = async ({ sourceCardId, targetCardId } = {}) => {
  if (!sourceCardId || !targetCardId || sourceCardId === targetCardId) return { moved: 0, cleared: false };
  const [source, target] = await Promise.all([sourceCardId, targetCardId].map(cardId => fetchPregnancyHistory(cardId)));
  const { patch, moved } = planPregnancyHistoryTransfer({ sourceCardId, targetCardId, source, target });
  if (!Object.keys(patch).length) return { moved: 0, cleared: false };
  // Одним записом від кореня: перенос і зняття з дубля — атомарно.
  await update(ref2(database), patch);
  return { moved, cleared: true };
};

/**
 * Зняти адмінські дані, що лежать цілком під карткою (`utils/cardKeyedNodes`):
 * нотатку інспектора й історію вагітностей. Правила відкривають ці вузли лише
 * адмінам, тож решті знімати нема чого. Кожен шлях — окремим записом: відмова
 * на одному не лишає решту, а помилка називає, що саме лишилось.
 */
export const removeAdminDataOfCard = async cardId => {
  if (!cardId || !isAdminUid(auth.currentUser?.uid)) return;
  noteRealtimeDemand();
  forgetInspectorNote(cardId);
  const nodes = cardKeyedAdminNodes(cardId);
  const results = await Promise.allSettled(nodes.map(({ path }) => remove(ref2(database, path))));
  const failed = nodes.filter((node, index) => results[index].status === 'rejected').map(({ label }) => label);
  if (failed.length) throw new Error(`не знято: ${failed.join(', ')}`);
};

const buildFlowRef = ownerId => ref2(database, `multiData/flow/${ownerId}`);
const sanitizeFlowPathPart = value =>
  String(value || '')
    .trim()
    .replace(/[.#$[\]/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const buildFlowEntryPath = ({ groupPath, date, amount, description = '' }) => {
  const sanitizedSegments = String(groupPath)
    .split('/')
    .map(sanitizeFlowPathPart)
    .filter(Boolean);

  if (sanitizedSegments.length === 0) return '';

  const safeAmount = sanitizeFlowPathPart(amount);
  const safeDescription = sanitizeFlowPathPart(description);
  const entryKey = `${safeAmount}_${safeDescription}`.trim();
  return [...sanitizedSegments, date, entryKey].join('/');
};

const buildFlowDatePath = ({ groupPath, date }) => {
  const sanitizedSegments = String(groupPath)
    .split('/')
    .map(sanitizeFlowPathPart)
    .filter(Boolean);

  if (sanitizedSegments.length === 0 || !date) return '';
  return [...sanitizedSegments, date].join('/');
};

const buildFlowGroupPath = groupPath => {
  const sanitizedSegments = String(groupPath)
    .split('/')
    .map(sanitizeFlowPathPart)
    .filter(Boolean);

  if (sanitizedSegments.length === 0) return '';
  return sanitizedSegments.join('/');
};

const isFlowFormulaAmount = value => String(value || '').trim().startsWith('=');

const sanitizeFlowValuePart = (value, { preserveSlash = false } = {}) =>
  String(value || '')
    .trim()
    .replace(preserveSlash ? /[#$[\]]/g : /[#$[\]/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeFlowStoredAmount = value => {
  const normalized = String(value || '').replace(/,/g, '.').replace(/\$/g, 'USD');
  return sanitizeFlowValuePart(normalized, { preserveSlash: isFlowFormulaAmount(normalized) });
};

const buildFlowEntryValue = ({ amount, description = '' }) => {
  const safeAmount = normalizeFlowStoredAmount(amount);
  const safeDescription = sanitizeFlowValuePart(description);
  return `${safeAmount}_${safeDescription}`;
};

// Id запису — мілісекунди й три цифри, тобто строго зростаюче число того самого
// вигляду, що й раніше. Доти три цифри були випадкові: багаторядковий ввід чи
// імпорт файлу пишуть сотні записів за ту саму мілісекунду, id збігались, і
// запис у тій самій даті мовчки перезаписував сусіда (імпорт 200 витрат
// лишав 192). Лічильник вкладки гарантує різні id; між вкладками рознести
// їх допомагає випадковий старт.
let lastFlowEntryId = 0;
export const generateFlowEntryId = () => {
  const base = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  lastFlowEntryId = Math.max(base, lastFlowEntryId + 1);
  return String(lastFlowEntryId);
};

export const fetchFlowData = async ownerId => {
  if (!ownerId) return {};
  const snapshot = await get(buildFlowRef(ownerId));
  return snapshot.exists() ? snapshot.val() : {};
};

const MONOBANK_API_URL = 'https://api.monobank.ua/bank/currency';
const NBU_ARCHIVE_API_URL = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange';
const UAH_CURRENCY_CODE = 980;
const USD_CURRENCY_CODE = 840;
const EUR_CURRENCY_CODE = 978;
const FLOW_MONOBANK_CACHE_KEY = 'flow:monobank-uah-rates:v2';
const FLOW_NBU_DAILY_CACHE_PREFIX = 'flow:nbu-uah-rates:';
const FLOW_MONOBANK_CACHE_TTL_MS = 60 * 60 * 1000;

const getFlowRatesCacheStorage = () => {
  if (typeof window === 'undefined') return null;
  if (!window.localStorage) return null;
  return window.localStorage;
};

const readFlowRatesCache = () => {
  const storage = getFlowRatesCacheStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(FLOW_MONOBANK_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch (error) {
    console.error('Unable to read Flow Monobank cache', error);
    return null;
  }
};

const writeFlowRatesCache = payload => {
  const storage = getFlowRatesCacheStorage();
  if (!storage) return;

  try {
    storage.setItem(FLOW_MONOBANK_CACHE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.error('Unable to write Flow Monobank cache', error);
  }
};

const isValidFlowDateYmd = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const toNbuDateParam = dateYmd => String(dateYmd || '').replace(/-/g, '');
const getFlowDailyRatesCacheKey = dateYmd => `${FLOW_NBU_DAILY_CACHE_PREFIX}${dateYmd}`;

const parseMonobankPairRates = pair => {
  if (!pair || typeof pair !== 'object') return null;
  const cross = Number(pair.rateCross);
  const buy = Number(pair.rateBuy);
  const sell = Number(pair.rateSell);
  const result = {};

  if (Number.isFinite(cross) && cross > 0) {
    result.cross = cross;
  }
  if (Number.isFinite(buy) && buy > 0) {
    result.buy = buy;
  }
  if (Number.isFinite(sell) && sell > 0) {
    result.sell = sell;
  }
  if (Number.isFinite(result.buy) && Number.isFinite(result.sell)) {
    result.mid = (result.buy + result.sell) / 2;
  } else if (Number.isFinite(result.cross)) {
    result.mid = result.cross;
  } else if (Number.isFinite(result.sell)) {
    result.mid = result.sell;
  } else if (Number.isFinite(result.buy)) {
    result.mid = result.buy;
  }

  if (!Number.isFinite(result.mid)) return null;
  return result;
};

const resolvePreferredMonobankRate = rates => {
  if (!rates) return null;
  if (Number.isFinite(rates.cross) && rates.cross > 0) return { value: rates.cross, source: 'cross' };
  if (Number.isFinite(rates.mid) && rates.mid > 0) return { value: rates.mid, source: 'mid' };
  if (Number.isFinite(rates.sell) && rates.sell > 0) return { value: rates.sell, source: 'sell' };
  if (Number.isFinite(rates.buy) && rates.buy > 0) return { value: rates.buy, source: 'buy' };
  return null;
};

const invertMonobankRates = rates => {
  if (!rates) return null;
  return Object.entries(rates).reduce((acc, [key, value]) => {
    if (Number.isFinite(value) && value > 0) {
      acc[key] = 1 / value;
    }
    return acc;
  }, {});
};

const parseMonobankPairDate = pair => {
  const unixSeconds = Number(pair?.date);
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return null;
  return new Date(unixSeconds * 1000).toISOString();
};

const findMonobankRateToUah = (pairs, sourceCode) => {
  const directPair = pairs.find(
    pair => Number(pair?.currencyCodeA) === sourceCode && Number(pair?.currencyCodeB) === UAH_CURRENCY_CODE
  );
  const directRates = parseMonobankPairRates(directPair);
  const directRate = resolvePreferredMonobankRate(directRates);
  if (Number.isFinite(directRate?.value) && directRate.value > 0) {
    return {
      value: directRate.value,
      source: directRate.source,
      pairDate: parseMonobankPairDate(directPair),
      rates: directRates,
    };
  }

  const reversePair = pairs.find(
    pair => Number(pair?.currencyCodeA) === UAH_CURRENCY_CODE && Number(pair?.currencyCodeB) === sourceCode
  );
  const reverseRates = invertMonobankRates(parseMonobankPairRates(reversePair));
  const reverseRate = resolvePreferredMonobankRate(reverseRates);
  if (Number.isFinite(reverseRate?.value) && reverseRate.value > 0) {
    return {
      value: reverseRate.value,
      source: reverseRate.source === 'mid' ? 'mid-inverted' : `${reverseRate.source}-inverted`,
      pairDate: parseMonobankPairDate(reversePair),
      rates: reverseRates,
    };
  }

  return null;
};

export const fetchMonobankUahExchangeRates = async () => {
  const now = Date.now();
  const cached = readFlowRatesCache();
  if (
    cached &&
    Number.isFinite(cached?.usd) &&
    Number.isFinite(cached?.eur) &&
    Number.isFinite(cached?.cachedAtMs) &&
    now - cached.cachedAtMs < FLOW_MONOBANK_CACHE_TTL_MS
  ) {
    return {
      usd: cached.usd,
      eur: cached.eur,
      fetchedAt: cached.fetchedAt || new Date(cached.cachedAtMs).toISOString(),
      rateDate: cached.rateDate || cached.fetchedAt || new Date(cached.cachedAtMs).toISOString(),
      provider: 'monobank',
      rateType: cached.rateType || 'mid',
      usdRates: cached.usdRates || null,
      eurRates: cached.eurRates || null,
      cache: 'localStorage',
    };
  }

  const response = await fetch(MONOBANK_API_URL);
  if (!response.ok) {
    throw new Error(`Monobank currency request failed with status ${response.status}`);
  }

  const rates = await response.json();
  if (!Array.isArray(rates)) {
    throw new Error('Monobank currency response is not an array');
  }

  const usdRate = findMonobankRateToUah(rates, USD_CURRENCY_CODE);
  const eurRate = findMonobankRateToUah(rates, EUR_CURRENCY_CODE);

  if (!Number.isFinite(usdRate?.value) || !Number.isFinite(eurRate?.value)) {
    throw new Error('Monobank currency response does not contain USD/UAH or EUR/UAH rates');
  }

  const fetchedAt = new Date().toISOString();
  const rateDate = [usdRate.pairDate, eurRate.pairDate].filter(Boolean).sort()[0] || fetchedAt;
  const result = {
    usd: usdRate.value,
    eur: eurRate.value,
    fetchedAt,
    rateDate,
    provider: 'monobank',
    rateType: `${usdRate.source}/${eurRate.source}`,
    usdRates: usdRate.rates,
    eurRates: eurRate.rates,
    cache: 'network',
  };

  writeFlowRatesCache({
    ...result,
    cachedAtMs: now,
  });

  return result;
};

const fetchNbuRateToUahByDate = async (currencyCode, dateYmd) => {
  if (!currencyCode || !isValidFlowDateYmd(dateYmd)) return null;
  const dateParam = toNbuDateParam(dateYmd);
  const url = `${NBU_ARCHIVE_API_URL}?valcode=${encodeURIComponent(currencyCode)}&date=${dateParam}&json`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`NBU currency request failed with status ${response.status}`);
  }

  const payload = await response.json();
  const row = Array.isArray(payload) ? payload[0] : null;
  const rate = Number(row?.rate);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(`NBU response does not contain ${currencyCode}/UAH rate for ${dateYmd}`);
  }

  return {
    value: rate,
    rateDate: row?.exchangedate || dateYmd,
  };
};

export const fetchNbuUahExchangeRatesByDate = async dateYmd => {
  if (!isValidFlowDateYmd(dateYmd)) return null;
  const storage = getFlowRatesCacheStorage();
  const cacheKey = getFlowDailyRatesCacheKey(dateYmd);

  if (storage) {
    try {
      const cachedRaw = storage.getItem(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (Number.isFinite(cached?.usd) && Number.isFinite(cached?.eur)) {
          return {
            ...cached,
            cache: 'localStorage',
          };
        }
      }
    } catch (error) {
      console.error('Unable to read Flow NBU cache', error);
    }
  }

  const [usdRate, eurRate] = await Promise.all([
    fetchNbuRateToUahByDate('USD', dateYmd),
    fetchNbuRateToUahByDate('EUR', dateYmd),
  ]);

  const result = {
    usd: usdRate?.value,
    eur: eurRate?.value,
    fetchedAt: new Date().toISOString(),
    rateDate: dateYmd,
    provider: 'nbu',
    rateType: 'official',
    cache: 'network',
  };

  if (storage) {
    try {
      storage.setItem(cacheKey, JSON.stringify(result));
    } catch (error) {
      console.error('Unable to write Flow NBU cache', error);
    }
  }

  return result;
};


const isUsableFlowRate = value => Number.isFinite(value) && value > 0;

const normalizeFlowCustomUsdRate = value => {
  const parsed = Number(String(value || '').trim().replace(',', '.'));
  return isUsableFlowRate(parsed) ? parsed : null;
};

// Курс рядка задають у доларах або в євро («курс 50.75 EUR»); кожен перебиває
// лише свою валюту, інша лишається за курсом джерела.
const applyFlowCustomUsdRate = (rates, customUsdRate, customEurRate) => {
  const normalizedCustomUsdRate = normalizeFlowCustomUsdRate(customUsdRate);
  const normalizedCustomEurRate = normalizeFlowCustomUsdRate(customEurRate);
  if (!normalizedCustomUsdRate && !normalizedCustomEurRate) return rates || null;
  return {
    ...(rates || {}),
    ...(normalizedCustomUsdRate ? { usd: normalizedCustomUsdRate, customUsdRate: normalizedCustomUsdRate } : {}),
    ...(normalizedCustomEurRate ? { eur: normalizedCustomEurRate, customEurRate: normalizedCustomEurRate } : {}),
  };
};

const getRateVariantsForCurrency = (rates, currencyKey) => {
  if (!rates || typeof rates !== 'object') return [];
  const variants = [];
  const direct = Number(rates[currencyKey]);
  if (isUsableFlowRate(direct)) variants.push({ value: direct, source: 'default' });

  const detailedRates = rates[`${currencyKey}Rates`];
  if (detailedRates && typeof detailedRates === 'object') {
    ['buy', 'sell', 'mid', 'cross'].forEach(source => {
      const value = Number(detailedRates[source]);
      if (isUsableFlowRate(value)) variants.push({ value, source });
    });
  }

  return variants;
};

const selectRateVariant = (rates, currencyKey, exchangeRateMode = 'current') => {
  const variants = getRateVariantsForCurrency(rates, currencyKey);
  if (variants.length === 0) return null;
  const mode = String(exchangeRateMode || 'current');
  const bySource = source => variants.find(item => item.source === source)?.value;

  if (mode === 'buy') return bySource('buy') || bySource('mid') || variants[0].value;
  if (mode === 'sell') return bySource('sell') || bySource('mid') || variants[0].value;
  if (mode === 'average' || mode === 'interbank') {
    return bySource('cross') || bySource('mid') || variants[0].value;
  }
  if (mode === 'highest') return Math.max(...variants.map(item => item.value));
  if (mode === 'lowest') return Math.min(...variants.map(item => item.value));

  return variants[0].value;
};

export const resolveFlowExchangeRatesForMode = (rates, exchangeRateMode = 'current') => {
  if (!rates || typeof rates !== 'object') return null;
  const usd = selectRateVariant(rates, 'usd', exchangeRateMode);
  const eur = selectRateVariant(rates, 'eur', exchangeRateMode);
  if (!isUsableFlowRate(usd) && !isUsableFlowRate(eur)) return null;
  return {
    ...rates,
    usd,
    eur,
    selectedRateMode: exchangeRateMode || 'current',
  };
};

export const fetchFlowExchangeRatesForMode = async ({
  date,
  exchangeRateMode = 'current',
  exchangeRates,
  customUsdRate,
  customEurRate,
} = {}) => {
  const fallbackRates = resolveFlowExchangeRatesForMode(exchangeRates, exchangeRateMode) || exchangeRates || null;
  if (exchangeRateMode === 'nbu' && isValidFlowDateYmd(date)) {
    return applyFlowCustomUsdRate(await fetchNbuUahExchangeRatesByDate(date), customUsdRate, customEurRate);
  }
  return applyFlowCustomUsdRate(fallbackRates, customUsdRate, customEurRate);
};

const formatFlowStoredCurrencyAmount = value => {
  const normalized = normalizeFlowStoredAmount(value);
  const asNumber = Number(normalized);
  if (!Number.isFinite(asNumber)) return normalized;
  return asNumber.toFixed(2);
};

// Записи Flow — через чергу пристрою (`utils/writeOutbox`,
// `utils/flowOfflineWrites`): без звʼязку прямий `set` висів у памʼяті
// вкладки, і закрита вкладка губила внесений платіж. Кожен писач повертає
// `{ patch, delivered }`: `patch` екран одразу накладає на свої дані, а
// `delivered` — обіцянка доставки (відмова правил — помилка). Чекати на
// `delivered` перед показом не можна: без звʼязку він не скінчиться, доки
// звʼязок не повернеться.
const FLOW_OUTBOX_TYPE = 'flow';

const enqueueFlowPatch = (ownerId, patch) => {
  if (!ownerId || !patch || !Object.keys(patch).length) {
    return { patch: {}, delivered: Promise.resolve() };
  }
  // Черга належить тому, хто увійшов, а не власникові Flow: адмін правує
  // Flow учасника, і запис під uid учасника лягав би в чужу чергу, яку після
  // перезавантаження ніхто не запускає (`App` стартує чергу читача) —
  // внесене без звʼязку так і не доїхало б до бази. Шляхи й `meta.ownerId`
  // лишаються учасника.
  const delivered = enqueueOutboxWrite({
    uid: auth.currentUser?.uid || ownerId,
    patch,
    meta: { type: FLOW_OUTBOX_TYPE, ownerId: String(ownerId) },
  });
  return { patch, delivered };
};

// Готова латка Flow (шляхи від кореня бази) — для перенесення старих записів
// імпорту без дати на 1 січня (`buildLegacyUndatedFlowPatch`): значення
// лишаються ті самі, тож курс і суми не перераховуються.
export const applyFlowRawPatch = (ownerId, patch) => enqueueFlowPatch(ownerId, patch);

// Відмова бази для запису, досланого з минулої вкладки: памʼять пристрою
// несе його як збережений — забуваємо її, наступне відкриття візьме правду
// з бази.
registerOutboxRejectionHandler(FLOW_OUTBOX_TYPE, meta => {
  if (meta?.ownerId) clearFlowCache(meta.ownerId);
});

const buildFlowEntryWrite = async ({
  ownerId,
  groupPath,
  date,
  amount,
  description = '',
  exchangeRates,
  exchangeRateMode = 'current',
  customUsdRate,
  rowCustomUsdRate,
  customEurRate,
}) => {
  if (!ownerId || !groupPath || !date || !amount) return null;
  const datePath = buildFlowDatePath({ groupPath, date });
  if (!datePath) return null;
  const normalizedAmountUah = normalizeFlowStoredAmount(amount);
  const amountUahNumber = Number(normalizedAmountUah);
  let effectiveRates = applyFlowCustomUsdRate(
    resolveFlowExchangeRatesForMode(exchangeRates, exchangeRateMode) || exchangeRates,
    customUsdRate,
    customEurRate
  );
  // Без звʼязку курс НБУ за датою не прочитати, а чекати на нього — значить
  // не записати платіж зовсім: беремо курс, що вже є на екрані.
  const deviceOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (Number.isFinite(amountUahNumber) && !deviceOffline) {
    try {
      effectiveRates =
        (await fetchFlowExchangeRatesForMode({
          date,
          exchangeRateMode,
          exchangeRates,
          customUsdRate,
          customEurRate,
        })) || effectiveRates;
    } catch (error) {
      console.error(`Unable to load FX rates for ${date}`, error);
    }
  }
  const amountUsd =
    Number.isFinite(amountUahNumber) && Number.isFinite(effectiveRates?.usd) && effectiveRates.usd > 0
      ? formatFlowStoredCurrencyAmount(amountUahNumber / effectiveRates.usd)
      : '';
  const amountEur =
    Number.isFinite(amountUahNumber) && Number.isFinite(effectiveRates?.eur) && effectiveRates.eur > 0
      ? formatFlowStoredCurrencyAmount(amountUahNumber / effectiveRates.eur)
      : '';
  const normalizedRowCustomUsdRate = normalizeFlowCustomUsdRate(rowCustomUsdRate);
  const normalizedRowCustomEurRate = normalizeFlowCustomUsdRate(customEurRate);
  // Євровий курс несе позначку в самому значенні («50.75EUR»), тож позиції
  // частин суми ті самі, що й у старих записах.
  const normalizedCustomUsdRateAmount = normalizedRowCustomUsdRate
    ? formatFlowStoredCurrencyAmount(normalizedRowCustomUsdRate)
    : normalizedRowCustomEurRate
      ? `${formatFlowStoredCurrencyAmount(normalizedRowCustomEurRate)}EUR`
      : '';
  const value = isFlowFormulaAmount(normalizedAmountUah)
    ? {
        amount: normalizedAmountUah,
        amountUsd,
        amountEur,
        customUsdRate: normalizedRowCustomUsdRate ? normalizedCustomUsdRateAmount : '',
        customEurRate: normalizedRowCustomEurRate ? formatFlowStoredCurrencyAmount(normalizedRowCustomEurRate) : '',
        description: sanitizeFlowValuePart(description),
      }
    : buildFlowEntryValue({
        amount: [normalizedAmountUah, amountUsd, amountEur, normalizedCustomUsdRateAmount].join('/'),
        description,
      });
  const entryId = generateFlowEntryId();
  return { [`${flowRootPath(ownerId)}/${datePath}/${entryId}`]: value };
};

export const saveFlowEntry = async params => {
  const write = await buildFlowEntryWrite(params);
  if (!write) return { patch: {}, delivered: Promise.resolve() };
  return enqueueFlowPatch(params.ownerId, write);
};

const buildFlowEntryRemoval = ({ ownerId, groupPath, date, amount, description = '', entryId }) => {
  if (!ownerId || !groupPath || !date || !amount) return null;
  const datePath = buildFlowDatePath({ groupPath, date });
  if (!datePath) return null;
  if (entryId) return { [`${flowRootPath(ownerId)}/${datePath}/${entryId}`]: null };
  const legacyPath = buildFlowEntryPath({ groupPath, date, amount, description });
  if (!legacyPath) return null;
  return { [`${flowRootPath(ownerId)}/${legacyPath}`]: null };
};

export const deleteFlowEntry = async params => {
  const removal = buildFlowEntryRemoval(params);
  if (!removal) return { patch: {}, delivered: Promise.resolve() };
  return enqueueFlowPatch(params.ownerId, removal);
};

// Видалення старого рядка й запис нового — один запис черги, тобто один
// атомарний `update`: без звʼязку вони не можуть розійтись (старий знято,
// новий загубився).
export const updateFlowEntry = async ({
  ownerId,
  groupPath,
  nextGroupPath,
  prevEntry,
  nextEntry,
  exchangeRates,
  exchangeRateMode = 'current',
  customUsdRate,
  rowCustomUsdRate,
}) => {
  if (!ownerId || !groupPath || !prevEntry || !nextEntry) return { patch: {}, delivered: Promise.resolve() };
  const targetGroupPath = nextGroupPath || groupPath;
  const removal = buildFlowEntryRemoval({
    ownerId,
    groupPath,
    entryId: prevEntry.entryId,
    date: prevEntry.date,
    amount: prevEntry.amount,
    description: prevEntry.description,
  });
  const write = await buildFlowEntryWrite({
    ownerId,
    groupPath: targetGroupPath,
    date: nextEntry.date,
    amount: nextEntry.amount,
    description: nextEntry.description,
    exchangeRates,
    exchangeRateMode,
    customUsdRate,
    rowCustomUsdRate: rowCustomUsdRate ?? nextEntry.customUsdRate,
    customEurRate: nextEntry.customEurRate,
  });
  return enqueueFlowPatch(ownerId, { ...(removal || {}), ...(write || {}) });
};

// Очищення знімає кожну групу окремим шляхом: правила пускають запис лише на
// рівні групи (`multiData/flow/{власник}/{група}`), а не на весь вузол
// власника. Перелік груп — з того, що показано на екрані (`groups`); без
// нього — з бази.
export const clearFlowData = async (ownerId, { groups } = {}) => {
  if (!ownerId) return { patch: {}, delivered: Promise.resolve() };
  let keys = Array.isArray(groups) ? groups : null;
  if (!keys) {
    const snapshot = await get(buildFlowRef(ownerId));
    keys = snapshot.exists() ? Object.keys(snapshot.val() || {}) : [];
  }
  const patch = Object.fromEntries(
    keys.filter(Boolean).map(key => [`${flowRootPath(ownerId)}/${key}`, null])
  );
  return enqueueFlowPatch(ownerId, patch);
};

export const deleteFlowCategory = async ({ ownerId, groupPath }) => {
  if (!ownerId || !groupPath) return { patch: {}, delivered: Promise.resolve() };
  const safeGroupPath = buildFlowGroupPath(groupPath);
  if (!safeGroupPath) return { patch: {}, delivered: Promise.resolve() };
  return enqueueFlowPatch(ownerId, { [`${flowRootPath(ownerId)}/${safeGroupPath}`]: null });
};

// Перейменування переносить кожен запис окремим шляхом — злиттям у цільову
// групу без читання бази: записи групи екран уже має (`sourceData` — дані
// Flow на екрані, разом із недосланим). Один `update` не може містити шлях і
// його предка, тож перенесення групи в її ж підгрупу (і навпаки) лишається
// на старому шляху з читанням — воно потребує звʼязку.
export const renameFlowCategory = async ({ ownerId, fromGroupPath, toGroupPath, sourceData }) => {
  const none = { patch: {}, delivered: Promise.resolve() };
  if (!ownerId || !fromGroupPath || !toGroupPath) return none;

  const safeFromGroupPath = buildFlowGroupPath(fromGroupPath);
  const safeToGroupPath = buildFlowGroupPath(toGroupPath);
  if (!safeFromGroupPath || !safeToGroupPath || safeFromGroupPath === safeToGroupPath) return none;

  // Група в її ж підгрупу: перенесене лягло б усередину того, що знімається.
  if (safeToGroupPath.startsWith(`${safeFromGroupPath}/`)) {
    throw new Error('Не можна перенести групу в її ж підгрупу');
  }
  const nested = safeFromGroupPath.startsWith(`${safeToGroupPath}/`);
  let source = sourceData ? readFlowSubtree(sourceData, safeFromGroupPath) : undefined;
  if (source === undefined || nested) {
    const fromSnapshot = await get(ref2(database, `${flowRootPath(ownerId)}/${safeFromGroupPath}`));
    if (!fromSnapshot.exists()) return none;
    source = fromSnapshot.val();
  }

  if (nested) {
    const toRef = ref2(database, `${flowRootPath(ownerId)}/${safeToGroupPath}`);
    const toSnapshot = await get(toRef);
    const merged = { ...(toSnapshot.exists() ? toSnapshot.val() || {} : {}), ...(source || {}) };
    await set(toRef, merged);
    await remove(ref2(database, `${flowRootPath(ownerId)}/${safeFromGroupPath}`));
    return { patch: {}, delivered: Promise.resolve(), reload: true };
  }

  const patch = { [`${flowRootPath(ownerId)}/${safeFromGroupPath}`]: null };
  listFlowLeaves(source).forEach(([relative, value]) => {
    patch[`${flowRootPath(ownerId)}/${safeToGroupPath}/${relative}`] = value;
  });
  return enqueueFlowPatch(ownerId, patch);
};

/**
 * Читає анкету з нових вузлів.
 *
 * Це єдиний шлях: джерело істини — саме ці пʼять вузлів. З колекцією `users`
 * застосунок не працює взагалі.
 *
 * Читання паралельне і поштучне: контакти, робочі позначки і технічне беруться
 * лише тоді, коли їх справді показують. Для списку вистачає картки і деталей —
 * решта не їде по мережі взагалі.
 *
 * Відмова в правах — не помилка анкети. `profileContacts` може бути закритий
 * для цього читача, і картка має відкритись без контактів, а не впасти.
 */
const readProfileNodePart = async (node, id, { required = false } = {}) => {
  try {
    const snapshot = await get(ref2(database, `${node}/${id}`));
    return snapshot.exists() ? snapshot.val() : null;
  } catch (error) {
    if (required) throw error;
    console.warn('[profileNodes] вузол не прочитано', { node, userId: id, error });
    return null;
  }
};

export const readProfileFromNodes = async (userId, options = {}) => {
  const id = String(userId || '').trim();
  if (!id) return null;

  const {
    includeContacts = true,
    includeWorkflow = true,
    includeTechnical = false,
    requireLikedAudienceAccess = false,
  } = options;

  // Картка читається першою — саме від неї залежить, які вузли взагалі можна
  // питати.
  const card = await readProfileNodePart(PROFILE_NODES.matchingCards, id);

  // Приватні вузли не питають доти, доки право на них не доведене: або читач
  // має його поза стрічкою (власниця, адмін), або в картці
  // лежить дата `feedDate` — сама лише наявність ключа не рахується, бо `false`
  // означає «сховали», а формат, який не є датою, межу не відкриває.
  //
  // Раніше всі пʼять вузлів їхали одним `Promise.all`, а межу застосовували вже
  // до відповіді. Тобто контакти прихованої анкети встигали приїхати в браузер,
  // і єдиним, хто не пускав їх далі, лишалися правила бази. А правила тут
  // викочуються руками (`npx firebase deploy --only database`, див. CLAUDE.md),
  // тож «не показали» і «не віддали» — різні речі, і різниця між ними коштує
  // рівно телефона людини. Тепер запиту просто немає: поза стрічкою звичайний
  // читач бере з бази саму картку, як і сказано в межі приватності.
  //
  // Ціна — один круг мережі на анкету, яку читачеві таки видно. Прихована ж
  // коштує тепер одне читання замість пʼяти, з яких чотири однаково
  // поверталися відмовою.
  //
  // Картку, відкриту лише вподобаним, — так само, але право доводить
  // обернений перелік читача (`mayViewerReadCardPrivateNodes`): прочитана
  // картка ще не означає, що читач у колі.
  const privileged = canReadProfileOutsideFeed({
    profileId: id,
    viewerId: auth.currentUser?.uid || '',
  });
  const limitedToLikedAudience = !privileged && isCardSharedWithLikedAudience(card);
  const verifyAudience = limitedToLikedAudience && requireLikedAudienceAccess;
  // Форма доповнення мусить довести доступ до цілі: проєкція картки й
  // обернений індекс можуть лишатися доступними після зняття вподобання.
  const verifiedDetails = verifyAudience
    ? await readProfileNodePart(PROFILE_NODES.profileDetails, id, { required: true })
    : null;
  const sharedWithViewer = verifyAudience || (limitedToLikedAudience && !isCardInMatchingFeed(card)
    && await isViewerInLikedAudienceOf(id));
  const mayReadPrivateNodes = privileged || isCardInMatchingFeed(card) || sharedWithViewer;
  // Робочі дані (`profileWorkflow`) і позначки ведення картки (`writer`,
  // `stimulationSchedule`) — службові. Правила відкривають `profileWorkflow`
  // власниці й адмінам, а
  // позначки пише лише той, хто картку веде. Звичайний читач чужої анкети тут
  // щоразу отримував відмову й дві порожні відповіді — три з семи запитів на
  // кожне відкриття картки, що нічого не показували.
  const handlesCardWork = privileged;

  const [details, contacts, workflow, technical] = mayReadPrivateNodes
    ? await Promise.all([
      verifyAudience ? verifiedDetails : readProfileNodePart(PROFILE_NODES.profileDetails, id),
      includeContacts ? readProfileNodePart(PROFILE_NODES.profileContacts, id) : null,
      includeWorkflow && handlesCardWork ? readProfileNodePart(PROFILE_NODES.profileWorkflow, id) : null,
      includeTechnical ? readProfileNodePart(PROFILE_NODES.profileTechnical, id) : null,
    ])
    : [null, null, null, null];

  // Показана анкета без деталей — це не порожня анкета, це відмова, яку ніхто
  // не почув.
  //
  // `readProfileNodePart` ковтає відмову навмисно — контакти можуть бути
  // закриті, і анкета мусить відкритись без них. Тому будь-яка розбіжність між
  // цим кодом і правилами бази виглядає назовні не як відмова, а як анкета, у
  // якої просто немає ані прізвища, ані контактів. Саме так і виглядала умова
  // «роль читача, відмінна від `ed`», яку правила колись вимагали додатково до
  // `feedDate`: донорка відкривала показану анкету агенції й бачила порожню
  // картку. Умову знято, обидві межі тепер питають одне й те саме — але
  // правила викочуються руками, тож розбіжність можлива знову (нерозгорнутий
  // `database.rules.json`), і причина має бути названа в консолі там, де її
  // видно.
  if (mayReadPrivateNodes && isCardInMatchingFeed(card) && !details) {
    console.warn(
      '[profileNodes] картка в стрічці, а profileDetails порожній — найімовірніше відмова правил',
      { userId: id, viewerId: auth.currentUser?.uid || '' },
    );
  }

  // Та сама межа вдруге — уже на зведенні. Вище вона вирішує, чого не питати, а
  // тут — чого не показувати: у `parts` може приїхати вузол, якого ніхто не
  // просив, і зводити анкету з нього не можна.
  // Правила бази кажуть те саме й по-справжньому: `profileDetails/$uid` і
  // `profileContacts/$uid` відкриті звичайному користувачеві лише доти, доки в
  // картці є дата `feedDate`.
  const scoped = scopeProfileNodesToViewer({
    profileId: id,
    viewerId: auth.currentUser?.uid || '',
    sharedWithViewer,
    parts: { card, details, contacts, workflow, technical },
  });
  const parts = scoped.parts;
  if (!hasAnyProfileNode(parts)) return null;

  const merged = mergeProfileNodes({ userId: id, ...parts });
  if (!merged) return null;

  // `getInTouch` і `writer` підмішуються з `multiData` — це персональні
  // позначки того, хто зараз дивиться, а не поля анкети. Стара логіка бачить
  // рівно ті самі `card.getInTouch` і `card.writer`, просто значення приходять
  // з іншого місця. Мапи власника читаються раз на сесію, тож ця гілка не
  // коштує запиту.
  const ownerId = auth.currentUser?.uid;
  if (ownerId) {
    // Позначка саме цієї картки, а не мапа власника цілком
    // (`readOwnerValueForProfile`): мапа важила до 160 КБ і приїжджала на
    // кожному вході разом із власною анкетою.
    // Графік стимуляції — третя така позначка. Після переїзду в `multiData`
    // його не читав ніхто, крім чернеток: у готовій анкеті ключа не було, тож
    // форма адміна не малювала для графіка навіть поля, а список «графік
    // стимуляції» на `AddNewProfile` не знаходив жодного.
    // `getInTouch` читає кожен: це й «Відкласти» звичайного читача.
    const notMarked = { found: false };
    const [getInTouchMark, writerMark, stimulationScheduleMark] = await Promise.all([
      readOwnerValueForProfile(OWNER_GET_IN_TOUCH_PATH, ownerId, id, { hasLegacyGroups: ownerGetInTouchHasLegacyGroups }),
      handlesCardWork ? readOwnerValueForProfile(OWNER_WRITER_PATH, ownerId, id) : notMarked,
      handlesCardWork ? readOwnerValueForProfile(OWNER_STIMULATION_SCHEDULE_PATH, ownerId, id) : notMarked,
    ]);
    if (getInTouchMark.found) merged.getInTouch = getInTouchMark.value;
    else delete merged.getInTouch;
    // Позначки немає — немає й поля: інакше стара, ще не дочищена з анкети,
    // пережила б своє зняття.
    if (writerMark.found) merged.writer = writerMark.value;
    else delete merged.writer;
    if (stimulationScheduleMark.found) merged.stimulationSchedule = stimulationScheduleMark.value;
    else delete merged.stimulationSchedule;
  }

  return merged;
};

// Памʼять таба про прочитані контакти: картку, яку відкривали щойно, вдруге
// не питають. Живе недовго — контакти правлять, і правка з іншого пристрою
// має доїхати без перезавантаження.
const PROFILE_CONTACTS_MEMO_TTL_MS = 10 * 60 * 1000;
const profileContactsMemo = new Map();
// Анкети, які `fetchUsersByIds` склав із кешованого тіла: класти їх у кеш
// удруге нема чого. Позначка живе тут, а не полем в анкеті, — анкету далі
// пишуть у базу інші екрани, і зайвий ключ поїхав би туди разом із нею.
const profilesBuiltFromCache = new WeakSet();
export const isProfileBuiltFromCache = profile => Boolean(profile && typeof profile === 'object' && profilesBuiltFromCache.has(profile));

/**
 * Давність останньої дії по картці для адміна (`utils/cardActivity`):
 * останній вхід, а без нього — реєстрація.
 *
 * Картка стрічки цих дат не несе (і не мусить: її бачить кожен авторизований),
 * а повна анкета приїжджає лише на дотик, тож дата питається окремо — одним
 * читанням `profileTechnical/{id}` на картку, і лише адміном (вузол інакше
 * закритий). Узяти три поля трьома точковими запитами дешевше не виходить:
 * у карток імпорту вузла немає зовсім, і вони платили б три порожні круги.
 * Відповідь — і «немає дати» теж — лягає на пристрій на ті самі шість годин
 * (`matchingTimedStore`), а запит, що вже летить, ділиться.
 */
const cardActivityStore = createMatchingTimedStore('cardActivity', { maxEntries: 1500 });
const cardActivityInFlight = new Map();
export const readCardActivity = userId => {
  const id = String(userId || '').trim();
  if (!id) return Promise.resolve(null);
  const stored = cardActivityStore.read(id);
  if (stored) return Promise.resolve(stored.activity || null);
  if (cardActivityInFlight.has(id)) return cardActivityInFlight.get(id);
  const pending = get(ref2(database, `${PROFILE_NODES.profileTechnical}/${id}`))
    .then(snapshot => {
      const activity = pickCardActivity(snapshot.exists() ? snapshot.val() : null);
      cardActivityStore.write(id, { activity });
      return activity;
    })
    .finally(() => { cardActivityInFlight.delete(id); });
  cardActivityInFlight.set(id, pending);
  return pending;
};

/**
 * Контакти однієї анкети — одним точковим читанням `profileContacts/{id}`.
 *
 * Для показаної картки анкета вже здебільшого лежить у кеші, а бракує в ній
 * самих контактів: читачеві, чиє право на них тримається на `feedDate`, у кеш
 * їх не кладуть, а службовому доступу — коли анкета лягла туди раніше, ніж
 * приїхав рівень доступу. Читати заради них пʼять вузлів анкети заново — це
 * рівно той трафік, якого стрічка уникає.
 *
 * Межа стоїть до запиту, як і в `readProfileFromNodes`: читач без права поза
 * стрічкою спершу питає свіжу картку (кешований `feedDate` міг уже протухнути),
 * і лише картці в стрічці питає контакти. Відповідь —
 * `{ allowed, contacts }`; `allowed: false` означає «картка поза стрічкою».
 */
export const readProfileContacts = userId => {
  const id = String(userId || '').trim();
  if (!id) return Promise.resolve({ allowed: false, contacts: null });
  const memo = profileContactsMemo.get(id);
  if (memo && Date.now() - memo.at < PROFILE_CONTACTS_MEMO_TTL_MS) return memo.promise;
  // Шість годин на пристрої — і контакти, і «закрито» (`utils/matchingContactsCache`).
  const viewerId = String(auth.currentUser?.uid || '');
  const stored = viewerId ? readFreshProfileContacts(viewerId, id) : null;
  if (stored) return Promise.resolve(stored);

  // У кеш лягає лише справжня відповідь бази. `readProfileNodePart` ковтає
  // збій і віддає «порожньо», тож без цієї позначки збій мережі памʼятався б
  // шість годин як «контактів немає».
  let cacheable = Boolean(viewerId);
  const promise = (async () => {
    const privileged = canReadProfileOutsideFeed({
      profileId: id,
      viewerId: auth.currentUser?.uid || '',
    });
    if (!privileged) {
      // Картку рядка стрічка щойно прочитала, і її стан (`feedDate`,
      // `audience`) уже лежить у памʼяті вкладки чи перевірений журналом
      // змін (`matchingFeedStateReader`). Перепитувати картку цілком заради
      // того самого рішення — друге читання тієї ж картки на кожен рядок з
      // контактами (заміряно наживо 13.11: холодна стрічка донорки читала
      // перші чотири картки двічі). Межа від цього не слабшає: рішення лише
      // вирішує, чи питати контакти, а відкриває їх правило бази.
      // Береться лише стан, що відкриває (дата або «лише для вподобаних»):
      // «сховано» й «картки немає» читаються, як раніше, — від них залежить,
      // чи памʼятати відмову шість годин.
      const peeked = matchingFeedStateReader.peek(id);
      const knownState = peeked && (normalizeFeedDateValue(peeked.feedDate) || peeked.audience === 'liked')
        ? peeked
        : null;
      const card = knownState
        ? { [MATCHING_CARD_FEED_FIELD]: knownState.feedDate ?? null, audience: knownState.audience ?? null }
        : await readProfileNodePart(PROFILE_NODES.matchingCards, id);
      if (!card) cacheable = false;
      if (!(await mayViewerReadCardPrivateNodes(id, card))) return { allowed: false, contacts: null };
    }
    let contacts = null;
    try {
      const snapshot = await get(ref2(database, `${PROFILE_NODES.profileContacts}/${id}`));
      contacts = snapshot.exists() ? snapshot.val() : null;
    } catch (error) {
      cacheable = false;
      console.warn('[profileNodes] вузол не прочитано', { node: PROFILE_NODES.profileContacts, userId: id, error });
    }
    return { allowed: true, contacts: contacts && typeof contacts === 'object' ? contacts : {} };
  })().then(result => {
    if (cacheable) writeProfileContacts(viewerId, id, result);
    return result;
  });
  profileContactsMemo.set(id, { at: Date.now(), promise });
  promise.catch(() => profileContactsMemo.delete(id));
  return promise;
};

/**
 * Прочитати анкети за id.
 *
 * Читаються лише нові вузли, і картка стрічки серед них — саме вона і є тим
 * мінімумом, який завжди є в показаної анкети. Legacy-колекцію `users` звідси
 * прибрано ще тоді, коли веб писав у неї дзеркало; тепер її закрито, і веб з
 * нею не працює взагалі. Читання з неї було ще й крихким —
 * `users/{чужий id}` відкритий лише адмінам, тож на першій же відмові гинула
 * вся відповідь.
 */
export const fetchUsersByIds = async (ids, { skipCache = false, revisions = null } = {}) => {
  // `revisions` — версії анкет (`rev`) з карток стрічки, які показують: для
  // такого id кеш віддає лише анкету тієї самої версії, зате й старшу за TTL.
  // Без версії — годинник, як раніше.
  const cacheOptionsFor = id => {
    const revision = Number(revisions?.[id]);
    return Number.isFinite(revision) && revision > 0 ? { revision } : undefined;
  };
  try {
    const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
    const result = {};
    const missingIds = [];

    // `skipCache` — для того, хто просить саме свіжу анкету (галочка «Кеш
    // браузера» знята в «Списку» на `AddNewProfile`): прочитане так само
    // лягає в кеш, просто кеш не відповідає замість бази.
    if (skipCache) missingIds.push(...uniqueIds);
    else uniqueIds.forEach(id => {
      // Кеш віддається лише там, де він мав право бути повним.
      //
      // Читачеві, чиє право на контакти тримається на `feedDate`, їх у кеш не
      // кладуть узагалі (`sanitizeMatchingCardForCache`), тож збережена картка
      // в нього **неповна**. `getCard` цієї різниці не знає, і анкета, у якої
      // з першого відкриття були і телефон, і повне прізвище, з другого
      // приїжджала обрізаною — з кеша, без жодного запиту, отже й без шансу
      // це помітити. Умову рахує та сама функція, якою кеш наповнюється.
      const cached = getCompleteCachedProfile(id, cacheOptionsFor(id));
      if (!cached) {
        missingIds.push(id);
        return;
      }
      result[id] = cached;
    });

    // Спершу кеш і для анкет, у яких у кеші бракує самих контактів: тіло
    // береться звідти, а з бекенду — лише вузол контактів
    // (`readProfileContacts`). Картка поза стрічкою (для читача без права
    // поза нею) йде звичайним читанням: його межа віддасть саму картку.
    const bodyOnly = skipCache ? [] : await Promise.all(missingIds.map(async id => {
      const body = getCachedProfileBody(id, cacheOptionsFor(id));
      if (!body) return [id, null];
      try {
        const { allowed, contacts } = await readProfileContacts(id);
        if (!allowed) return [id, null];
        incrementMatchingLoadStat('fullProfileCacheHits');
        // У `localStorage` контакти тут не дописуються: `updateCard` оновив би
        // `cachedAt`, і старе тіло анкети прожило б ще один повний TTL. Повтор
        // у цій вкладці бере памʼять `readProfileContacts`, а після
        // перезавантаження коштує одне точкове читання.
        const profile = { ...body, ...contacts };
        profilesBuiltFromCache.add(profile);
        return [id, profile];
      } catch (error) {
        console.warn('[profileNodes] контакти не прочитано, читаємо анкету цілком', { userId: id, error });
        return [id, null];
      }
    }));
    bodyOnly.forEach(([id, profile]) => {
      if (!profile) return;
      result[id] = profile;
      missingIds.splice(missingIds.indexOf(id), 1);
    });

    const snaps = await Promise.all(
      missingIds.map(async id => {
        try {
          // Вузли — єдине джерело показу. Немає жодного (навіть картки) —
          // показувати нема чого, і це не привід іти в legacy.
          const fromNodes = await readProfileFromNodes(id);
          if (!fromNodes) return null;
          const profile = { ...fromNodes, photos: fromNodes.photos || [] };
          // Кеш вирішує, що зберегти, а не що показати.
          //
          // `updateCard` повертає те, що поклав у сховище, а кладе він не все:
          // контакти читачеві, чиє право на них тримається на `feedDate`, у
          // кеш не потрапляють узагалі (`sanitizeMatchingCardForCache`) — право
          // знімається в базі, і браузер про це не дізнається. Поки цей
          // результат ішов далі як анкета, разом із кешем контакти зникали й з
          // екрана: донорка відкривала показану картку агенції, бачила About —
          // і не бачила, як з агенцією звʼязатись, хоча `profileContacts`
          // прочитались без жодної відмови. Тож у кеш іде своє, а викликачеві
          // повертається прочитане: збережене з кеша (воно повніше за одне
          // читання — там і позначки, і те, що приїхало раніше) з прочитаним
          // зверху.
          const cachedCard = updateCard(id, profile);
          return [id, { ...cachedCard, ...profile }];
        } catch (error) {
          console.error(`Error fetching user ${id}:`, error);
          return null;
        }
      })
    );
    snaps.forEach(entry => {
      if (entry) {
        const [id, data] = entry;
        result[id] = data;
      }
    });
    return result;
  } catch (error) {
    console.error('Error fetching users by ids:', error);
    return {};
  }
};

export const lazyLoadProfilePhotos = async (userId, options = {}) => getAllUserPhotos(userId, options);

// Проєкція, яку отримує читач без повного доступу до матчингу: прізвище, імʼя,
// вік, регіон, місто — і публічний коментар, що живе у власному дереві й
// читається кожним авторизованим. Правила відкривають рівно ці дочірні шляхи
// `users/$uid`, тож перелік і правила мусять іти в ногу: запит на щось інше
// буде відхилено, а не відфільтровано.
export const LIMITED_PROFILE_FIELDS = ['name', 'surname', 'birth', 'region', 'city'];

/**
 * Та сама проєкція, але з картки стрічки.
 *
 * Анкета, заведена у вебі, тіла в legacy-колекції не має взагалі — і пошук за
 * `searchId` знаходив її id, а показати за ним було нічого. Картка ж
 * `matchingCards/{id}` відкрита кожному авторизованому: це і є та
 * «загальнодоступна картка», на яку можна подивитись і під якою можна лишити
 * публічний відгук.
 *
 * `feedDate` тут більше не умова читання, а поле проєкції. Умовою він був, і
 * коштувало це рівно того, за чим приходять у пошук: `searchId` знає всі
 * анкети, а картку неопублікованої база віддавати відмовлялась — знайдений id
 * мовчки випадав з видачі, і читач бачив лише те, що й так є в стрічці. Межа
 * приватності від цього не зрушила: вона стоїть на `profileDetails` і
 * `profileContacts`, і саме там `feedDate` і далі вирішує.
 *
 * Повне прізвище в картці не зберігається — тільки `surnameShort`. Для урізаної
 * проєкції це не втрата, а рівно та форма, яку вона й має показувати.
 */
const readLimitedProfileFromMatchingCard = async (userId, preloadedCard) => {
  let card = preloadedCard === undefined ? null : preloadedCard;
  if (preloadedCard === undefined) try {
    const snapshot = await get(ref2(database, `${MATCHING_CARDS_ROOT}/${userId}`));
    card = snapshot.exists() ? snapshot.val() : null;
  } catch {
    // Картки може не бути або права можуть змінитись — це не помилка пошуку, а
    // відсутність проєкції.
    return null;
  }
  if (!card || typeof card !== 'object') return null;

  const projection = {};
  LIMITED_PROFILE_FIELDS.forEach(field => {
    if (field === 'surname') return;
    if (card[field] !== undefined && card[field] !== null) projection[field] = card[field];
  });
  if (card.surnameShort) projection.surname = card.surnameShort;
  // Роль їде й в урізаній проєкції: без неї видача не мала плашки, а агенцію
  // називала іменем контактної особи («Surrohelp M.»).
  if (card.role !== undefined && card.role !== null) projection.role = card.role;
  if (card.country) projection.country = card.country;
  if (card.avatar) projection.avatar = card.avatar;
  // Ключ стрічки їде разом з проєкцією: за ним видача пошуку відрізняє
  // опубліковану картку від решти — і тільки цим він тут і є. `false` (сховану)
  // копіювати обовʼязково: саме за ним пошук її й прибирає, і «якщо значення
  // істинне» тут викидало б рівно ту позначку, заради якої ключ і читається.
  if (card[MATCHING_CARD_FEED_FIELD] !== undefined && card[MATCHING_CARD_FEED_FIELD] !== null) {
    projection[MATCHING_CARD_FEED_FIELD] = card[MATCHING_CARD_FEED_FIELD];
  }

  return Object.keys(projection).length ? projection : null;
};

// Reads a search hit through the limited projection. Unlike the full read this
// never touches the record's node, only the paths the rules open, so there is
// nothing for the caller to strip afterwards.
export const fetchLimitedProfileById = async (userId, preloadedCard) => {
  if (!userId) return null;
  // Джерело одне — картка стрічки: один запит замість пʼяти, і вона є в
  // кожної анкети.
  const projection = await readLimitedProfileFromMatchingCard(userId, preloadedCard);
  if (!projection) return null;
  const feedDate = String(projection[MATCHING_CARD_FEED_FIELD] || '').trim();
  return {
    userId,
    ...projection,
    __limitedProfile: true,
    // Стан публікації називається так само, як у повній картці
    // (`expandMatchingCard`): ключ є — `publish` і дата під старим іменем;
    // ключа немає — немає й `publish`. Ставити його завжди означало б сказати
    // «показана» про картку, якої в стрічці немає, — і саме за цим прапорцем
    // потім вирішують і сортування, і фільтри.
    ...(feedDate ? { publish: true, lastLogin2: feedDate } : {}),
  };
};

/**
 * Знайдене читачем без службового доступу.
 *
 * Опублікована картка — та сама, що в стрічці: її й так бачить кожен, хто
 * увійшов, тож урізати її у видачі означало показати агенцію без назви, ролі,
 * програм, контактів і без серця, тобто саме без того, заради чого її шукали.
 * Урізана проєкція лишається для неопублікованого — того, що видно лише
 * пошуком. Картка читається один раз на обидва випадки.
 */
const addLimitedUser = async (userId, users) => {
  let raw;
  try {
    raw = await readMatchingCardRaw(userId);
  } catch {
    raw = null;
  }
  if (raw && isCurrentMatchingCardSchema(raw) && normalizeFeedDateValue(raw[MATCHING_CARD_FEED_FIELD])) {
    users[userId] = expandVerifiedMatchingCard(userId, raw);
    return;
  }
  const profile = await fetchLimitedProfileById(userId, raw);
  if (profile) {
    users[userId] = profile;
    return;
  }
  // Картки стрічки в чернетки немає, тож урізаній проєкції тут нема з чого
  // взятись — і читач без службового доступу на номер із власної (чи чужої)
  // чернетки бачив «Немає доступних профілів», хоч `searchId` той номер знав.
  // Повна видача (`addSearchHit`) цей крок робила давно; тут його не було.
  const draft = await readProfileDraftForSearchHit(userId);
  if (draft) users[userId] = draft;
};

/**
 * Чим показати знайдене.
 *
 * Пошук шукає в `searchId` — там лежать id, а не анкети, — тож знайдене треба
 * ще й прочитати. Читаються нові вузли, і перший серед них `matchingCards`:
 * проєкція є в кожної показаної анкети, відкрита кожному авторизованому і має
 * рівно ті поля, якими малюють рядок. Тобто картка, якої немає в стрічці,
 * показується з проєкції — і більше нізвідки.
 *
 * Legacy-колекції тут немає навмисно. `users/$uid` відкритий лише самому
 * власнику й адмінам, тож звичайному читачеві це читання не давало нічого,
 * крім `PERMISSION_DENIED` — а той летів з `Promise.all` у `catch` усього
 * пошуку і перетворював знайдене на «Не знайшов». Вузли ж на відмову в правах
 * не падають: `readProfileNodePart` віддає порожній вузол.
 */
const readProfileForSearchHit = async userId => readProfileFromNodes(userId);

/**
 * Чернетка, знайдена в `searchId`, показується з самої чернетки.
 *
 * Анкети в неї ще немає: картки стрічки немає зовсім, а `profileDetails` і
 * `profileContacts` під неопублікованою карткою закриті правилами. Тож
 * `readProfileFromNodes` віддає про такий id `null` — і пошук, який щойно
 * знайшов id за набраним номером, відповідав «Не знайшов», та ще й клав у кеш
 * **негативне** влучання, тобто мовчав і на наступний той самий запит. Видно
 * чернетку було рівно її авторові й рівно на `/matching`, де її доливає
 * окремий шлях (`personalDraftSearchMatches`); адмінка ж на той самий номер
 * відповідала порожнечею.
 *
 * Читається власна чернетка або точкова адреса з мапи авторів. Адмін та
 * інспектор можуть відновити відсутню адресу зі старого загального списку.
 * У памʼяті від того списку лишаються тільки адреси, а дані й актуальний
 * статус завжди приходять із точкового читання.
 *
 * Показане звідси несе ту саму позначку, що й власні чернетки в стрічці
 * (`__profileMutationOperation`), — за нею рядок і вирішує, що це чернетка, а
 * не анкета.
 */
let draftOwnerLookup = null;
const readLegacyDraftOwners = viewerId => {
  if (draftOwnerLookup?.viewerId === viewerId) return draftOwnerLookup.owners;
  const owners = get(ref2(database, PROFILE_DRAFTS_INDEX_NODE))
    .then(snapshot => collectDraftOwnersByCardId(snapshot.val()))
    .catch(error => {
      if (draftOwnerLookup?.owners === owners) draftOwnerLookup = null;
      if (!isSearchIdPermissionDenied(error)) console.warn('[config] перелік чернеток не прочитано', error);
      return {};
    });
  draftOwnerLookup = { viewerId, owners };
  return owners;
};

const isActiveCreateDraft = (mutation, creatorUid, cardId) => Boolean(
  mutation?.operation === 'create'
  && mutation.cardId === cardId && mutation.createdBy === creatorUid
  && INDEXABLE_DRAFT_STATUSES.has(mutation.status)
  && mutation.data && typeof mutation.data === 'object' && !Array.isArray(mutation.data),
);

const collectDraftOwnersByCardId = (mutationsByCreator = {}) => {
  const owners = Object.create(null);
  for (const [creatorUid, mutations] of Object.entries(mutationsByCreator || {})) {
    for (const [cardId, mutation] of Object.entries(mutations || {})) {
      if (isActiveCreateDraft(mutation, creatorUid, cardId)) owners[cardId] = creatorUid;
    }
  }
  return owners;
};

// Розгорнута чернетка несе з собою адресу свого джерела: хто автор
// (`multiData/profileMutations/{автор}/{картка}`) і яка ревізія прочитана.
// Без них екран, що отримав чернетку з видачі, не мав як ні перечитати її, ні
// записати назад — і писав у вузли готової анкети, яких у чернетки немає
// (див. `utils/profileRecordSource.js`).
const privateDraftPreviewFields = new Set([
  ...ACCESS_CONTROL_FIELDS, ...OWNER_MULTI_DATA_FIELD_NAMES, ...PROFILE_TECHNICAL_FIELDS,
  ...PROFILE_WORKFLOW_FIELDS, ...SECRET_FIELDS, 'myComment',
]);

const expandProfileDraft = (cardId, mutation, viewerId) => {
  const privileged = viewerId === mutation.createdBy || isAdminUid(viewerId);
  const data = Object.fromEntries(Object.entries(mutation.data).filter(([key]) => (
    !key.startsWith('__') && (privileged || !privateDraftPreviewFields.has(resolveCanonicalFieldName(key)))
  )));
  return {
    ...(privileged ? data : stripPrivilegedProfileFields(data, viewerId)),
    userId: cardId,
    __profileMutationOperation: 'create',
    __profileMutationStatus: mutation.status,
    __profileMutationCreatedBy: mutation.createdBy,
    __profileMutationRevision: Number(mutation.revision) || 0,
    ...(mutation.proposalId ? { __profileMutationProposalId: mutation.proposalId } : {}),
    ...(mutation.projectionOnly ? { __profileDraftProjectionOnly: true } : {}),
  };
};

/**
 * Чужа чернетка читається точково — через «хто її завів».
 *
 * Шлях до чернетки починається з автора, а пошук дає самий лише id картки,
 * тож доти прочитати знайдену **чужу** чернетку можна було єдиним способом:
 * узяти `multiData/profileMutations` цілим вузлом. Право на це має лише адмін
 * — тобто той, кому відкрито «хто що завів по всій базі». Звичайний читач на той самий точний номер бачив «Не знайшов» і
 * заготовку «Створити нову», а натиснувши її, діставав `DUPLICATE_PROFILE`:
 * номер тримає заявка на унікальність. Пошук казав «такої немає» рівно там, де
 * вона є.
 *
 * Для доступної чернетки автора називає `multiData/profileMutationOwners/{картка}`.
 * Читання коштує два точкові запити замість вузла на всю базу.
 * Для адміна й інспектора старий
 * вузол лишився запасним джерелом адреси до появи мапи авторів. Після цього
 * сам запис однаково читається точково.
 */
const readProfileDraftOwnerId = async cardId => {
  try {
    const snapshot = await get(ref2(database, getProfileMutationOwnerPath(cardId)));
    const ownerId = snapshot.exists() ? snapshot.val() : null;
    return typeof ownerId === 'string' && ownerId ? ownerId : null;
  } catch (error) {
    if (!isSearchIdPermissionDenied(error)) {
      console.warn('[config] автора чернетки не прочитано', { cardId, error });
    }
    return null;
  }
};

const readProfileDraftAt = async (creatorUid, cardId, viewerId) => {
  try {
    const snapshot = await get(ref2(database, `${PROFILE_DRAFTS_INDEX_NODE}/${creatorUid}/${cardId}`));
    const mutation = snapshot.val();
    if (auth.currentUser?.uid !== viewerId || !isActiveCreateDraft(mutation, creatorUid, cardId)) return null;
    const mayReadPrivate = creatorUid === viewerId || isAdminUid(viewerId);
    return mutation.status !== 'private' || mayReadPrivate ? mutation : null;
  } catch (error) {
    if (!isSearchIdPermissionDenied(error)) {
      console.warn('[config] чернетку не прочитано', { cardId, creatorUid, error });
    }
    return null;
  }
};

// Очищена чернетка («Очистити все») лишається в `searchId` і приводить сюди
// за старим номером, але показувати нікому, крім адміна, їй нічого: авторка
// сказала, що тут нікого немає. Адмін бачить її, щоб читати історію правок.
const showProfileDraftHit = async (cardId, mutation, viewerId) => {
  if (auth.currentUser?.uid !== viewerId) return null;
  const draft = expandProfileDraft(cardId, mutation, viewerId);
  if (!isAdminUid(viewerId) && !hasFilledProfileDraftData(draft)) return null;
  const [getInTouchMark, writerMark, stimulationScheduleMark] = await Promise.all([
    readOwnerValueForProfile(OWNER_GET_IN_TOUCH_PATH, viewerId, cardId, { hasLegacyGroups: ownerGetInTouchHasLegacyGroups }),
    readOwnerValueForProfile(OWNER_WRITER_PATH, viewerId, cardId),
    readOwnerValueForProfile(OWNER_STIMULATION_SCHEDULE_PATH, viewerId, cardId),
  ]);
  if (auth.currentUser?.uid !== viewerId) return null;
  if (getInTouchMark.found) draft.getInTouch = getInTouchMark.value;
  if (writerMark.found) draft.writer = writerMark.value;
  if (stimulationScheduleMark.found) draft.stimulationSchedule = stimulationScheduleMark.value;
  return draft;
};

/**
 * Чужа чернетка для стороннього читача — її картка, а не запис.
 *
 * Повний запис чернетки (з контактами) читають автор, адміни й інспектор.
 * Решта бачить картку (`utils/profileDraftCard`): ту саму проєкцію, що й у
 * рядка стрічки, за будь-якого стану чернетки — і на розгляді, і повернутої
 * автору. Система не чекає адміна: знайдене видно одразу, але обмежено.
 */
const readProfileDraftCardAt = async (cardId, viewerId) => {
  if (!usesUnifiedProposalStorage) return null;
  try {
    const snapshot = await get(ref2(database, getProfileDraftCardPath(cardId)));
    if (auth.currentUser?.uid !== viewerId) return null;
    return profileDraftCardToMutation(cardId, snapshot.val());
  } catch (error) {
    if (!isSearchIdPermissionDenied(error)) {
      console.warn('[config] картку чернетки не прочитано', { cardId, error });
    }
    return null;
  }
};

const findProfileDraft = async (cardId, viewerId) => {
  const own = await readProfileDraftAt(viewerId, cardId, viewerId);
  if (own) return own;
  if (usesUnifiedProposalStorage && !isAdminUid(viewerId)) return readProfileDraftCardAt(cardId, viewerId);

  const ownerId = await readProfileDraftOwnerId(cardId);
  if (ownerId && ownerId !== viewerId) {
    if (auth.currentUser?.uid !== viewerId) return null;
    const foreign = await readProfileDraftAt(ownerId, cardId, viewerId);
    if (foreign) return foreign;
  }

  if (!isAdminUid(viewerId) || auth.currentUser?.uid !== viewerId) return null;
  const owners = await readLegacyDraftOwners(viewerId);
  const legacyOwner = owners[cardId];
  if (!legacyOwner || legacyOwner === ownerId || legacyOwner === viewerId || auth.currentUser?.uid !== viewerId) return null;
  return readProfileDraftAt(legacyOwner, cardId, viewerId);
};

const readProfileDraftForSearchHit = cardId => fetchProfileDraftById(cardId);

export const fetchProfileDraftMutationById = async (cardId, { creatorUid = '' } = {}) => {
  const id = String(cardId || '').trim();
  const viewerId = auth.currentUser?.uid;
  if (!id || !viewerId) return null;
  const creator = String(creatorUid || '').trim();
  const mutation = creator
    ? (await readProfileDraftAt(creator, id, viewerId)
      || (creator !== viewerId && !isAdminUid(viewerId) ? await readProfileDraftCardAt(id, viewerId) : null))
    : await findProfileDraft(id, viewerId);
  if (auth.currentUser?.uid !== viewerId || !mutation) return null;
  if (!isAdminUid(viewerId) && mutation.createdBy !== viewerId && !hasFilledProfileDraftData(mutation.data)) return null;
  return mutation;
};

/**
 * Чернетка за id — те саме читання, що й для влучання пошуку, і та сама межа
 * показу (`showProfileDraftHit`). Коли автор відомий (екран уже тримає
 * чернетку), це один точковий запит саме за її адресою; інакше — шлях через
 * мапу авторів, як у пошуку.
 */
export const fetchProfileDraftById = async (cardId, options) => {
  const id = String(cardId || '').trim();
  const viewerId = auth.currentUser?.uid;
  if (!viewerId) return null;
  const mutation = await fetchProfileDraftMutationById(id, options);
  return mutation ? showProfileDraftHit(id, mutation, viewerId) : null;
};

const addSearchHit = async (userId, users) => {
  const profile = await readProfileForSearchHit(userId);
  if (profile) {
    users[userId] = profile;
    return;
  }
  const draft = await readProfileDraftForSearchHit(userId);
  if (draft) users[userId] = draft;
};

/**
 * Знайдене, показане карткою, а не анкетою.
 *
 * Видача пошуку — це рядок стрічки, і малює його рівно те, що лежить у
 * проєкції. Читати заради нього повну анкету означає на кожен знайдений id
 * витратити чотири вузли плюс рівень доступу плюс дві мапи `multiData` — і
 * зробити це на всі знайдені одразу. На запиті, що дає сотні влучань, саме це
 * й перетворювало пошук на кілька мегабайтів однією хвилею.
 *
 * Тому сторінка matching просить `cardsOnly`, а анкету читає окремо й пізніше —
 * рівно для тієї картки, яку читач відкрив (`ensureFullProfile`). Це той самий
 * порядок, яким уже живе стрічка: «одна картка на дотик читача замість сорока
 * наперед».
 *
 * Межа приватності від цього не зрушує, а звужується: картка і є той публічний
 * мінімум, який видно поза стрічкою, а `profileDetails` і `profileContacts`
 * так і лишаються за `readProfileFromNodes`.
 *
 * Проєкції може не бути взагалі — анкета старша за вузол `matchingCards` або
 * картку зняли. Тоді читається анкета: мовчки викинути знайдене гірше, ніж
 * заплатити за нього повну ціну.
 */
const addCardHit = async (userId, users) => {
  // Свіжа проєкція з кеша пристрою відповідає без бази — за загальним
  // правилом кеша матчингу, — але лише коли й стан стрічки цієї картки
  // перевірений (памʼять вкладки чи журнал змін): інакше
  // `filterFeedDeniedSearchResult` однаково прочитав би картку цілком, і
  // кеш нічого не заощадив би. Доти кожне влучання читало картку з бази
  // навіть тоді, коли вона щойно лежала в стрічці.
  const cachedProjection = matchingFeedStateReader.peek(userId)
    ? getCachedMatchingSummaryCards([userId]).cards[userId]
    : null;
  if (cachedProjection && isCurrentMatchingCardSchema(cachedProjection)) {
    users[userId] = cachedProjection;
    return;
  }
  let expanded = null;
  try {
    const raw = await readMatchingCardRaw(userId);
    expanded = isCurrentMatchingCardSchema(raw) ? expandVerifiedMatchingCard(userId, raw) : null;
  } catch {
    expanded = null;
  }
  if (expanded) {
    users[userId] = expanded;
    return;
  }
  await addSearchHit(userId, users);
};

// Ключі `searchId` для інших написань імені (`utils/nameVariants`). Лише
// для запиту-слова, який шукається як імʼя: розпізнаний телефон, нік чи
// пошта варіантів не мають.
const NAME_VARIANT_SEARCH_KEYS = new Set(['name', 'surname']);
const buildNameVariantSearchKeys = (searchKey, searchValue, detectedField) => {
  const asName = NAME_VARIANT_SEARCH_KEYS.has(searchKey)
    || (searchKey === 'searchId' && (!detectedField || NAME_VARIANT_SEARCH_KEYS.has(detectedField)));
  if (!asName) return [];
  return listNameVariants(searchValue)
    .map(variant => buildSearchIdValueKey('name', variant))
    .filter(Boolean);
};

/*
 * Опубліковані власники програм (агенції, клініки, батьки), чия програма —
 * у названій країні (`utils/programPlaceSearch`). Програми лежать окремо від
 * картки (`multiData/programs/{uid}`), тож це по читанню на власника — лише
 * на запит-країну, раз на 10 хв на вкладку.
 */
const PROGRAM_OWNERS_READ_LIMIT = 120;
const PROGRAMS_BY_OWNER_TTL_MS = 10 * 60 * 1000;
const programsByOwnerMemo = new Map();
const readOwnerProgramsMemo = async ownerId => {
  const cached = programsByOwnerMemo.get(ownerId);
  if (cached && Date.now() - cached.at < PROGRAMS_BY_OWNER_TTL_MS) return cached.items;
  try {
    noteRealtimeDemand();
    const snapshot = await get(ref2(database, `multiData/programs/${ownerId}`));
    const items = snapshot.exists() ? snapshot.val()?.items || null : null;
    programsByOwnerMemo.set(ownerId, { at: Date.now(), items });
    return items;
  } catch {
    // Чужі закриті програми («лише для вподобаних») чи збій — просто не збіг.
    return null;
  }
};
const programsAdvertisedMemo = new Map();
const readOwnerProgramsAdvertised = async ownerId => {
  const cached = programsAdvertisedMemo.get(ownerId);
  if (cached && Date.now() - cached.at < PROGRAMS_BY_OWNER_TTL_MS) return cached.value;
  try {
    noteRealtimeDemand();
    const snapshot = await get(ref2(database, `${MATCHING_CARDS_ROOT}/${ownerId}/${MATCHING_CARD_PROGRAMS_AT_FIELD}`));
    const value = Number(snapshot.val()) > 0;
    programsAdvertisedMemo.set(ownerId, { at: Date.now(), value });
    return value;
  } catch {
    return false;
  }
};
const findPublishedProgramOwnersInCountry = async countryCode => {
  const index = await readPublishedFeedIndex().catch(() => null);
  if (!index?.entries) return [];
  const owners = [];
  index.entries.forEach((entry, id) => {
    if ((entry.roles || []).some(role => PROGRAMS_OWNER_ROLES.includes(role))) owners.push(id);
  });
  owners.sort((a, b) => compareByFeedDate(index, a, b));
  const checked = await Promise.all(owners.slice(0, PROGRAM_OWNERS_READ_LIMIT).map(async ownerId => {
    // Програми рахуються лише тоді, коли картка їх показує (`programsAt`):
    // агенція, що сховала агентську анкету, програм не рекламує
    // (`isProgramsOwnerRoleHidden`), хоч вузол програм лишився (ревʼю #3423).
    if (!(await readOwnerProgramsAdvertised(ownerId))) return null;
    const programs = listPrograms(await readOwnerProgramsMemo(ownerId));
    return programs.some(program => programMentionsCountry(program, countryCode)) ? ownerId : null;
  }));
  return checked.filter(Boolean);
};

const resolveSearchHitAdder = ({ limitedFields = false, cardsOnly = false } = {}) => {
  if (limitedFields) return addLimitedUser;
  return cardsOnly ? addCardHit : addSearchHit;
};

const searchBySearchIdUsers = async (
  modifiedSearchValue,
  rawSearchValue,
  uniqueUserIds,
  users,
  searchIdPrefixes,
  options = {},
  { limitedFields = false, cardsOnly = false, lazyPageSize = 0, lazyKey = '' } = {},
) => {
  const searchKeys = buildSearchIdCandidateKeys(modifiedSearchValue, rawSearchValue, options);
  // Звуження до поля більше не вирішує, скільки буде читань: ключ один на
  // значення, а перелік полів лише відсіює прочитане.
  const { userIds, matchedFieldsById } = await collectUserIdsBySearchIdKeys(searchKeys, {
    ...options,
    fields: getSearchIdPrefixes(searchIdPrefixes),
    exactSearchKey: String(modifiedSearchValue || '').toLowerCase(),
  });
  // Видача стрічки на запит-імʼя бере ще й опубліковані картки, чиє імʼя
  // починається з набраного (`searchPublishedIndexByName`): точний ключ
  // `searchId` частини імені не знає, а префіксний скан — лише адмінам.
  // Опубліковані — ті, кого стрічка й так показує всім, тож ні межі, ні
  // читань це не додає, крім самих карток видачі.
  let publishedNameIds = [];
  // Перелік знає лише імʼя й назву агенції, тож збіг за ним — це збіг за
  // імʼям: пошук, звужений до прізвища (поле запиту чи `searchIdPrefixes`),
  // його не бере — інакше «Koval» віддав би «Коваленко» на імʼя (ревʼю #3419).
  const allowedFields = getSearchIdPrefixes(searchIdPrefixes);
  const namesAllowed = options.publishedNameHits !== false
    && (!allowedFields.length || allowedFields.includes('name'));
  if (cardsOnly && namesAllowed && options.nameVariantKeys?.length && isNameLikeQuery(rawSearchValue)) {
    const publishedIndex = await readPublishedFeedIndex().catch(() => null);
    publishedNameIds = searchPublishedIndexByName(publishedIndex, [rawSearchValue, ...listNameVariants(rawSearchValue)])
      .filter(id => !userIds.includes(id));
  }
  // Запит-країна («Грузія», «програми в Польщі») додає опубліковані картки,
  // у яких є програма в цій країні (`findPublishedProgramOwnersInCountry`):
  // донорка шукає умови, а не людину. Першими — вони: точний ключ `searchId`
  // на «грузія» знаходить хіба когось із таким словом в імені.
  let programCountryIds = [];
  // Лише текстовий пошук без поля: «Georgia» як прізвище чи нік Telegram —
  // питання про людину, а не про програми (ревʼю #3423).
  const programCountry = cardsOnly && namesAllowed && options.programCountryHits
    ? detectProgramCountryQuery(rawSearchValue)
    : null;
  if (programCountry) {
    programCountryIds = (await findPublishedProgramOwnersInCountry(programCountry.code))
      .filter(id => !userIds.includes(id) && !publishedNameIds.includes(id));
  }
  const addHit = resolveSearchHitAdder({ limitedFields, cardsOnly });
  const freshIds = [...programCountryIds, ...userIds, ...publishedNameIds].filter(id => !uniqueUserIds.has(id));
  freshIds.forEach(id => uniqueUserIds.add(id));

  // Видача стрічки (`lazyPageSize`) читає не все знайдене, а порцію: спершу
  // опубліковані (перелік опублікованих каже, хто вони, без читання карток,
  // новіші першими), далі решта — і решту дочитує сама стрічка, коли людина
  // догортала до кінця показаного (`takeLazySearchRemainder`). Доти «Ольга»
  // читала всі 487 знайдених карток, щоб поставити першими 5 опублікованих.
  let idsToRead = freshIds;
  if (lazyPageSize > 0 && freshIds.length > lazyPageSize) {
    const publishedIndex = await readPublishedFeedIndex().catch(() => null);
    const { published, others } = publishedIndex
      ? splitSearchHitsByFeed(publishedIndex, freshIds)
      : { published: [], others: freshIds };
    const queue = [...published, ...others];
    idsToRead = queue.slice(0, lazyPageSize);
    if (lazyKey) {
      lazySearchRemainders.set(lazyKey, {
        ids: queue.slice(lazyPageSize),
        matchedFieldsById: Object.fromEntries(queue.slice(lazyPageSize)
          .map(id => [id, matchedFieldsById.get(id) || []])),
        limitedFields,
      });
    }
  }

  await Promise.all(
    idsToRead.map(async id => {
      await addHit(id, users);
      // Поле збігу доносить сам індекс — з картки його не видно: у проєкції
      // немає ані пошти, ані телефона, а прізвище скорочене до ініціала.
      const matchedFields = matchedFieldsById.get(id);
      if (users[id] && matchedFields?.length) users[id].__searchIdFields = matchedFields;
    })
  );
};

// Недочитаний хвіст видачі пошуку стрічки, за ключем запиту. Бере його рівно
// той, хто запит робив (`takeLazySearchRemainder`), і рівно раз.
const lazySearchRemainders = new Map();
const buildLazySearchKey = searchedValue => {
  try {
    return JSON.stringify(searchedValue);
  } catch {
    return '';
  }
};

/** Хвіст видачі `searchUsersOnly(params, { lazyPageSize })`, або `null`. */
export const takeLazySearchRemainder = searchedValue => {
  const key = buildLazySearchKey(searchedValue);
  const remainder = key ? lazySearchRemainders.get(key) : null;
  if (key) lazySearchRemainders.delete(key);
  return remainder && remainder.ids.length ? remainder : null;
};

/**
 * Наступна порція хвоста видачі: проєкції з кешу чи бази, тим самим шляхом,
 * що й перша порція (`addCardHit`), з полем збігу з індексу.
 */
export const readLazySearchPortion = async (ids, matchedFieldsById = {}, { limitedFields = false } = {}) => {
  const users = {};
  // Читач без повного доступу — тим самим урізаним шляхом, що й перша порція.
  const addHit = resolveSearchHitAdder({ limitedFields, cardsOnly: true });
  await Promise.all((ids || []).map(async id => {
    await addHit(id, users);
    const matchedFields = matchedFieldsById?.[id];
    if (users[id] && matchedFields?.length) users[id].__searchIdFields = matchedFields;
  }));
  return users;
};

/**
 * Пошук за частиною id ходить по `matchingCards`.
 *
 * Ключ картки — це userId, і картка є в кожної анкети, хай де лежить її тіло.
 * Legacy-колекція таким каталогом більше не є: анкета, заведена у вебі, тіла в
 * ній не має взагалі, і скан по `users` знаходив би лише акаунти.
 */
const collectIdsByPartialUserId = async userId => {
  const cardsQuery = query(
    ref2(database, MATCHING_CARDS_ROOT),
    orderByKey(),
    startAt(userId),
    endAt(`${userId}\uf8ff`),
  );
  const snapshot = await get(cardsQuery);
  if (!snapshot.exists()) return [];

  const ids = [];
  snapshot.forEach(cardSnapshot => {
    const currentUserId = cardSnapshot.key;
    if (currentUserId.includes(userId)) ids.push(currentUserId);
  });
  return ids;
};

export const searchUserByPartialUserIdUsers = async (userId, users) => {
  try {
    const ids = await collectIdsByPartialUserId(userId);
    await Promise.all(ids.map(async currentUserId => {
      const profile = await readProfileForSearchHit(currentUserId);
      if (profile) users[currentUserId] = profile;
    }));
    return Object.keys(users).length > 0 ? users : null;
  } catch (error) {
    console.error('Error fetching data by partial userId:', error);
    return null;
  }
};

// Сховану анкету не показують ні пошук, ні стрічка: рішення — свіжий стан
// картки з бази, а не картка з кеша (`utils/searchFeedDenial`). Читається
// картка цілком, одним запитом (10.11): `feedDate` і `audience` приїжджають
// разом, а решта картки — заодно свіжа проєкція для кешованого рядка. Доти
// тут був точковий `feedDate` (і другим запитом `audience` схованої), а рядок
// з кешу пристрою ніс до шести годин стару версію анкети (`rev`), програм
// (`programsAt`) і фото — і за старою версією `ensureFullProfile` вирішував,
// чи годиться кешована повна анкета. Запитів стільки ж (10 на деку теплого
// перезавантаження), байтів — кілька сотень на картку. Право читання те саме:
// окремих `.read` на полях картки правила не мають, тож цілу картку бачить
// рівно той, хто бачив її `feedDate`. Памʼять вкладки — пʼять хвилин.
const FEED_STATE_TTL_MS = 5 * 60 * 1000;
//
// Відмова правил тут — не збій, а відповідь. `matchingCards/$uid` закритий
// лише тоді, коли `feedDate` — `false` і читач не в колі «лише для
// вподобаних», а донорці (`ed`) й акаунту без ролі кореневого доступу правила
// не дають. Тож донорка не може прочитати навіть `feedDate` схованої картки,
// і поки відмова йшла в «збій — картку лишаємо», сховану чи видалену анкету
// агенції вона й далі бачила з кешу. Мережевий збій лишається збоєм.
/*
 * Без мережі `get` SDK не падає, а висить, доки звʼязок не повернеться. Для
 * перевірок, які стрічка чекає перед показом (стан картки, журнал змін), це
 * означало порожній екран без кінця: застосунок відкривався з пристрою
 * (`src/service-worker.js`), а картки з кешу так і не показувались. Тому без
 * мережі такі читання відмовляють одразу, а з поганою — за
 * `FEED_CHECK_TIMEOUT_MS`. Відмова тут — «збій», а збій перевірки картку не
 * ховає (`createFeedStateReader`): як і раніше, без звʼязку видно збережене.
 */
const FEED_CHECK_TIMEOUT_MS = 5000;
const isDeviceOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
const offlineError = () => Object.assign(new Error('Client is offline'), { code: 'offline' });
const getFeedCheck = target => {
  if (isDeviceOffline()) return Promise.reject(offlineError());
  let timer = null;
  return Promise.race([
    get(target),
    new Promise((_, reject) => { timer = setTimeout(() => reject(offlineError()), FEED_CHECK_TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(timer));
};

const readCardFeedState = async userId => {
  try {
    const snapshot = await getFeedCheck(ref2(database, `${MATCHING_CARDS_ROOT}/${userId}`));
    const card = snapshot.exists() ? snapshot.val() : null;
    if (!card || typeof card !== 'object') return { feedDate: null, audience: null };
    return {
      feedDate: card[MATCHING_CARD_FEED_FIELD] ?? null,
      audience: card.audience ?? null,
      card,
    };
  } catch (error) {
    if (isSearchIdPermissionDenied(error)) return { feedDate: false, audience: null };
    throw error;
  }
};

/**
 * Журнал змін карток (`utils/matchingCardChanges`): що змінилось від мітки
 * `startAt` (час сервера). Правила пускають лише такий запит — за значенням,
 * з початком і стелею рядків.
 */
/**
 * Оцінка часу сервера: годинник пристрою плюс `.info/serverTimeOffset`
 * (його SDK знає з самого зʼєднання, читання бази це не коштує). `null` —
 * зсуву не дочекались.
 */
export const readServerNow = () => new Promise(resolve => {
  let settled = false;
  let unsubscribe = null;
  const finish = value => {
    if (settled) return;
    settled = true;
    if (typeof unsubscribe === 'function') unsubscribe();
    resolve(value);
  };
  try {
    unsubscribe = onValue(ref2(database, '.info/serverTimeOffset'), snapshot => {
      const offset = Number(snapshot.val());
      finish(Number.isFinite(offset) ? Date.now() + offset : null);
    }, () => finish(null));
    if (settled && typeof unsubscribe === 'function') unsubscribe();
  } catch {
    finish(null);
  }
  setTimeout(() => finish(null), 2000);
});

/**
 * Версія позначок власника (`functions/ownerMarks.js`) — один точковий запит.
 * Без мережі й на повільній мережі відмовляє одразу (`getFeedCheck`), а
 * відмова означає «нічого не забувати»: лишається TTL.
 */
export const readOwnerMarkVersions = async (ownerId, viewerId) => {
  // Версія «лише для вподобаних» лежить окремо (`functions/ownerMarks.js`):
  // її читає сама читачка, а не спільні власники.
  const [shared, likedAudience] = await Promise.all([
    getFeedCheck(ref2(database, `multiData/ownerMarksAt/${ownerId}`)),
    ownerId === viewerId ? getFeedCheck(ref2(database, `multiData/likedAudienceAt/${ownerId}`)) : null,
  ]);
  const versions = shared.exists() && typeof shared.val() === 'object' ? { ...shared.val() } : {};
  if (likedAudience?.exists()) versions.likedAudience = likedAudience.val();
  return versions;
};

configureOwnerMarkVersions({ read: readOwnerMarkVersions });
// Перелік опублікованих карток (`utils/publishedFeedIndex`) — вузол цілком,
// одним запитом. Без мережі й на повільній мережі відмовляє одразу
// (`getFeedCheck`), і читачі повертаються на шлях, яким ішли доти.
configurePublishedFeedIndex({
  read: async () => {
    const snapshot = await getFeedCheck(ref2(database, 'matchingFeedIndex'));
    return snapshot.exists() ? snapshot.val() : null;
  },
});
registerOwnerMarkInvalidator('comments', (viewerId, ownerId) => {
  forgetOwnerComments(ownerId);
  invalidateOwnerCommentsCache(ownerId);
});
registerOwnerMarkInvalidator('favorites', (viewerId, ownerId) => forgetReactionSnapshot(viewerId, ownerId, 'favorites'));
registerOwnerMarkInvalidator('dislikes', (viewerId, ownerId) => forgetReactionSnapshot(viewerId, ownerId, 'dislikes'));
registerOwnerMarkInvalidator('getInTouch', (viewerId, ownerId) => postponeDatesStore.forget(ownerId));
registerOwnerMarkInvalidator('likedAudience', (viewerId, ownerId) => likedAudienceCardsStore.forget(ownerId));

export const readMatchingCardChangesSince = async (startAtValue, limit) => {
  const snapshot = await getFeedCheck(query(
    ref2(database, 'matchingCardChanges'),
    orderByValue(),
    startAt(startAtValue),
    limitToFirst(limit),
  ));
  const rows = [];
  snapshot.forEach(child => {
    rows.push({ id: child.key, at: Number(child.val()) });
  });
  return rows;
};

const currentFeedStateViewer = () => auth.currentUser?.uid || localStorage.getItem('ownerId') || '';
export const matchingFeedStateReader = createFeedStateReader(readCardFeedState, {
  ttlMs: FEED_STATE_TTL_MS,
  persist: {
    load: id => readVerifiedFeedState(currentFeedStateViewer(), id),
    save: (id, state) => rememberVerifiedFeedState(currentFeedStateViewer(), id, state),
    clear: () => distrustVerifiedFeedStates(currentFeedStateViewer()),
  },
});

// Проєкція з кешу живе понад TTL, коли журнал змін підтвердив її відбиток.
setProjectionFreshnessCheck((id, card) => isProjectionVerified(currentFeedStateViewer(), id, card));

/**
 * Картка стрічки, щойно прочитана з бази, — розгорнута й з відбитком вмісту
 * (`hashProjection`), який заразом лягає в перевірені проєкції читача. Кожен
 * шлях, що розгортає сиру картку з бази для стрічки чи пошуку, іде сюди:
 * лише така проєкція може пережити в кеші шість годин, коли журнал каже, що
 * картку не міняли (`isProjectionVerified`).
 */
export const expandVerifiedMatchingCard = (id, raw) => {
  const expanded = expandMatchingCard(id, raw);
  if (!expanded) return expanded;
  const hash = hashProjection(raw);
  const viewerId = currentFeedStateViewer();
  rememberVerifiedProjection(viewerId, id, hash);
  const verified = { ...expanded, [VERIFIED_PROJECTION_HASH_FIELD]: hash };
  // Одне сховище проєкцій вкладки (`utils/cardStore`): рядок будь-якого
  // джерела стрічки бере звідси найсвіжішу з прочитаних.
  upsertStoredProjections(viewerId, { [id]: verified });
  return verified;
};

/** Стан, який уже приїхав разом із сирою карткою, — у памʼять, без другого кругу. */
export const primeMatchingFeedState = (userId, rawCard) => {
  if (!userId || !rawCard || typeof rawCard !== 'object') return;
  matchingFeedStateReader.prime(userId, {
    feedDate: rawCard[MATCHING_CARD_FEED_FIELD] ?? null,
    audience: rawCard.audience ?? null,
  });
};

const readFreshFeedDenial = async userId => isFeedStateDeniedForSearch(await matchingFeedStateReader.read(userId));

export const filterFeedDeniedSearchResult = result => filterFeedDeniedResult(result, { readDenied: readFreshFeedDenial });

/*
 * Картка за посиланням (`/matching?card={id}`, `utils/profileCardLink`).
 * Той самий шлях, що й одне влучання пошуку: картка стрічки, а без неї —
 * урізана проєкція чи чернетка, і та сама перевірка схованості. Посилання —
 * лише адреса: хто картку не побачив би пошуком, той не побачить і тут.
 */
export const readSharedMatchingCard = async (cardId, { keepHidden = false } = {}) => {
  if (!isShareableCardId(cardId)) return {};
  const users = {};
  try {
    await addCardHit(cardId, users);
  } catch (error) {
    console.warn('[readSharedMatchingCard] failed', error);
    return {};
  }
  if (keepHidden) return users;
  // Фільтр повертає одне знайдене самим обʼєктом картки — тут завжди мапа.
  const kept = await filterFeedDeniedSearchResult(users);
  if (kept && typeof kept.userId === 'string') return { [kept.userId]: kept };
  return kept || {};
};

// `keepHidden` — пошук адміна на /matching: стрічка адміна навмисно показує
// сховані анкети, і пошук йому їх не замовчує (`orderMatchingSearchResults`
// ставить їх останніми). Решті читачів сховане не показується ніде.
export const searchUsersOnly = async (searchedValue, options = {}) => {
  const viewerId = auth.currentUser?.uid;
  const result = await searchUsersOnlyUnfiltered(searchedValue, options);
  const visible = options?.keepHidden && isAdminUid(viewerId) ? result : await filterFeedDeniedSearchResult(result);
  return auth.currentUser?.uid === viewerId ? visible : {};
};

const searchUsersOnlyUnfiltered = async (searchedValue, options = {}) => {
  // `cardsOnly` — опція сторінки matching, а не нова поведінка пошуку.
  // Дефолт лишається тим самим: знайдене гідратується з вузлів анкети. Див.
  // `addCardHit` — чому видача matching просить саме проєкцію.
  const {
    searchIdPrefixes,
    // Поле, яке `SearchBar` розпізнав у набраному: воно вирішує, якою
    // нормалізацією шукати значення (телефон — цифрами, посилання — хендлом).
    searchIdDetectedField,
    allowTelegramPrefixMatches = false,
    enabledSearchKeys,
    limitedFields = false,
    cardsOnly = false,
    // Видача стрічки: скільки знайденого читати одразу (див.
    // `searchBySearchIdUsers`). Лише для `cardsOnly` — решта шляхів пошуку
    // віддає все, як і доти.
    lazyPageSize = 0,
  } = options;
  const lazyKey = cardsOnly && lazyPageSize > 0 ? buildLazySearchKey(searchedValue) : '';
  if (lazyKey) lazySearchRemainders.delete(lazyKey);
  const isBroadTextSearchEnabled = Boolean(enabledSearchKeys?.broadTextSearch) && !limitedFields;
  const { searchKey, searchValue, modifiedSearchValue } = makeSearchKeyValue(searchedValue, {
    searchIdPrefixes,
    searchIdDetectedField,
  });
  const shouldSkipBroadFallback = shouldSkipBroadFallbackForExactSearchId(searchKey, options);
  // «УК СМ» у значенні — робоча приставка адміна: тільки він заводить анкети,
  // підписані нею, і тільки йому має сенс шукати те саме без неї (і навпаки).
  // Для решти набране — звичайний текст, і додумувати до нього приставку
  // означало подвоїти кількість читань індексу на кожен пошук заради ключів,
  // яких у цього читача не буває.
  const includeUkSmVariant = isAdminUid(auth.currentUser?.uid);
  const nameVariantKeys = buildNameVariantSearchKeys(searchKey, searchValue, searchIdDetectedField);
  const baseSearchIdOptions = shouldSkipBroadFallback
    ? {
      includeVariants: false,
      includePrefixMatches: allowTelegramPrefixMatches,
      includeAdaptedPhoneVariant: true,
      includeUkSmVariant,
    }
    : {
      includeVariants: searchKey !== 'telegram',
      includePrefixMatches: searchKey !== 'telegram',
      includeUkSmVariant,
    };
  // A limited viewer may read a searchId entry by its exact key but not scan the
  // index, and may not read either collection's root either. Both the prefix scan
  // and the broad fallback do exactly that, so neither runs for them - the index
  // stays a lookup, never an enumeration.
  const publishedNameHits = searchKey !== 'surname';
  const programCountryHits = searchKey === 'name'
    || (searchKey === 'searchId' && (!searchIdDetectedField || searchIdDetectedField === 'name'));
  const searchIdOptions = limitedFields
    ? { ...baseSearchIdOptions, includePrefixMatches: false, nameVariantKeys, publishedNameHits, programCountryHits }
    : { ...baseSearchIdOptions, nameVariantKeys, publishedNameHits, programCountryHits };
  const addHit = resolveSearchHitAdder({ limitedFields, cardsOnly });
  const users = {};
  const uniqueUserIds = new Set();
  try {
    if (searchKey === 'userId') {
      await addHit(searchValue, users);
      if (users[searchValue]) {
        uniqueUserIds.add(searchValue);
      }
    }

    await searchBySearchIdUsers(
      modifiedSearchValue,
      searchValue,
      uniqueUserIds,
      users,
      searchIdPrefixes,
      searchIdOptions,
      { limitedFields, cardsOnly, lazyPageSize: lazyKey ? lazyPageSize : 0, lazyKey },
    );
    // Є недочитаний хвіст — відповідь лишається мапою: одна картка з хвостом
    // це не «знайдено одну».
    const hasLazyRemainder = Boolean(lazyKey && lazySearchRemainders.get(lazyKey)?.ids?.length);

    if (shouldSkipBroadFallback) {
      if (Object.keys(users).length === 1 && !hasLazyRemainder) {
        const id = Object.keys(users)[0];
        return users[id];
      }
      return users;
    }

    // Широкий fallback більше не ходить по всіх полях legacy-колекції: веб з
    // неї не читає. Текст, якого немає в `searchId`, шукається там, де він у
    // вебі й лежить, — в імені картки стрічки; id — по ключах того ж вузла.
    if (isBroadTextSearchEnabled) {
      await searchMatchingCardsByText(searchValue, uniqueUserIds, users, { cardsOnly });
      await searchUserByPartialUserId(searchValue, users, { cardsOnly });
    }

    if (Object.keys(users).length === 1 && !hasLazyRemainder) {
      const id = Object.keys(users)[0];
      return users[id];
    }
    if (Object.keys(users).length > 1) return users;
    return {};
  } catch (error) {
    console.error('Error searching users only:', error);
    return null;
  }
};

/**
 * Завести нову анкету у вебі.
 *
 * Анкета лягає у вузли з власними правилами на кожне поле. `push` на
 * `matchingCards` тут — лише генератор ключа (локальний, без запису): legacy
 * `users` закрито й видалено з правил, і з ним веб більше не працює.
 */
export const makeNewUser = async (searchedValue, rawQuery = '') => {
  const db = getDatabase();
  const keyRef = ref2(db, PROFILE_NODES.matchingCards);
  const searchIdRef = ref2(db, 'searchId');

  const parsedQuery = parseUkTriggerQuery(rawQuery);
  const trimmedRawQuery = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  const fallbackSearchPair =
    !parsedQuery && !searchedValue && trimmedRawQuery
      ? { name: trimmedRawQuery }
      : null;
  const effectiveSearchValue =
    parsedQuery?.searchPair || searchedValue || fallbackSearchPair;
  const hasSearchPair =
    effectiveSearchValue && Object.keys(effectiveSearchValue).length > 0;

  const searchMeta = hasSearchPair
    ? makeSearchKeyValue(effectiveSearchValue)
    : null;

  const newUserId = push(keyRef).key; // `push` лише генерує ключ, тіла ще не пише

  const now = new Date();
  const createdAt = now.toLocaleDateString('uk-UA');
  const createdAt2 = now.toISOString().split('T')[0];

  const newUser = {
    userId: newUserId,
    createdAt,
    createdAt2,
  };

  if (parsedQuery) {
    const { contactType, contactValues, name, surname } = parsedQuery;
    newUser[contactType] = contactValues;
    if (name !== undefined) {
      newUser.name = name;
    }
    if (surname !== undefined) {
      newUser.surname = surname;
    }
  }

  if (searchMeta) {
    const { searchKey, searchValue } = searchMeta;

    if (searchKey === 'userId') {
      newUser.searchedUserId = searchValue;
    } else if (!parsedQuery || searchKey !== parsedQuery.contactType) {
      newUser[searchKey] = searchValue;
    }
  }

  // Анкета одразу розкладається по вузлах — так само, як це робить кожне
  // збереження: вузли і є записом анкети.
  const nodesWritten = await fanOutProfileNodes(newUserId, newUser);
  if (!nodesWritten) throwProfileWriteFailure(newUserId, 'вузли анкети');
  await syncUserSearchKeyIndex(newUserId, {}, newUser);
  // І одразу отримує урізану картку, інакше вона зʼявиться в стрічці тільки
  // після наступної індексації.
  await syncMatchingCardIndex(newUserId, newUser, { existingCard: null, includeStorageAvatar: false, bumpRevision: true });
  // І повний `searchId` по всіх полях, а не лише по тому, з якого її створили.
  // Запит на кшталт «УК СМ …» кладе в анкету і імʼя, і прізвище, і контакт —
  // але нижче в індекс іде тільки ключ самого запиту, тож за рештою полів нова
  // анкета не знаходилась, доки хтось її не відредагує.
  await syncUserSearchIdIndex(newUserId, {}, newUser);

  if (searchMeta?.searchIdKey && searchMeta?.searchIdField) {
    const { searchIdKey, searchIdField } = searchMeta;
    // Шлях у новій формі — `{значення}/{поле}`, тож глибокий `update` дописує
    // саме своє поле й не зносить сусідніх, які вже лежать під цим значенням.
    const searchIdUpdates = { [`${searchIdKey}/${searchIdField}`]: newUserId };

    if (parsedQuery?.handle) {
      const handleKey = buildSearchIdValueKey('telegram', parsedQuery.handle);
      if (handleKey) searchIdUpdates[`${handleKey}/telegram`] = newUserId;
    }

    await update(searchIdRef, searchIdUpdates);
  }

  clearEmptySearchQueryCache();
  clearMatchingSearchResultCache();

  return {
    userId: newUserId,
    ...newUser,
  };
};




export const searchUserByPartialUserId = async (userId, users, { cardsOnly = false } = {}) => {
  try {
    const ids = await collectIdsByPartialUserId(userId);
    await Promise.all(ids.map(currentUserId => addUserToResults(currentUserId, users, { cardsOnly })));

    // Користувача не знайдено
    return Object.keys(users).length > 0 ? users : null;
  } catch (error) {
    console.error('Error fetching data by partial userId:', error);
    return null;
  }
};

const addUserToResults = async (userId, users, { cardsOnly = false } = {}) => {
  // Додаємо користувача у форматі userId -> userData
  await resolveSearchHitAdder({ cardsOnly })(userId, users);
};

const getDateFormats = input => {
  const trimmed = (input || '').trim();
  const isoMatch = /^(\d{4})[-./\\](\d{1,2})[-./\\](\d{1,2})$/;
  const dmyMatch = /^(\d{1,2})[-./\\](\d{1,2})[-./\\](\d{4})$/;
  let yyyy, mm, dd;

  if (isoMatch.test(trimmed)) {
    [, yyyy, mm, dd] = trimmed.match(isoMatch);
  } else if (dmyMatch.test(trimmed)) {
    [, dd, mm, yyyy] = trimmed.match(dmyMatch);
  } else {
    return [];
  }

  const paddedMonth = String(mm).padStart(2, '0');
  const paddedDay = String(dd).padStart(2, '0');

  return [`${yyyy}-${paddedMonth}-${paddedDay}`, `${paddedDay}.${paddedMonth}.${yyyy}`];
};

const getIsoDateVariants = dateFormats => {
  const isoRegex = /^\d{4}-\d{2}-\d{2}$/;
  const dmyRegex = /^\d{2}\.\d{2}\.\d{4}$/;

  return dateFormats
    .map(dateValue => {
      if (isoRegex.test(dateValue)) return dateValue;
      if (dmyRegex.test(dateValue)) {
        const [dd, mm, yyyy] = dateValue.split('.');
        return `${yyyy}-${mm}-${dd}`;
      }
      return null;
    })
    .filter(Boolean);
};


const getIsoDateVariantsForSearch = rawValue => getIsoDateVariants(getDateFormats(rawValue));

const getDayTimestampRange = isoDate => {
  const dayStart = new Date(`${isoDate}T00:00:00`);
  const dayEnd = new Date(`${isoDate}T23:59:59.999`);

  if (Number.isNaN(dayStart.getTime()) || Number.isNaN(dayEnd.getTime())) {
    return null;
  }

  return {
    startMs: dayStart.getTime(),
    endMs: dayEnd.getTime(),
    startSec: Math.floor(dayStart.getTime() / 1000),
    endSec: Math.floor(dayEnd.getTime() / 1000),
  };
};

const searchByDate = async (searchValue, uniqueUserIds, users) => {
  if (isDev) console.log('searchByDate → input:', searchValue);
  const dateFormats = getDateFormats(searchValue);
  const isoDateVariants = getIsoDateVariants(dateFormats);
  if (isDev) console.log('searchByDate → formats:', dateFormats);
  if (dateFormats.length === 0) return false;

  // Дата, за якою можна шукати у вебі, лишилась одна — ключ стрічки в картці.
  // Решта дат анкети (`createdAt`, `lastCycle`, `lastAction`, `getInTouch`)
  // жили в legacy-колекції, а веб із неї не читає; ті, що переїхали, лежать у
  // `profileWorkflow` і `multiData`, кожна зі своїм індексом.
  for (const isoDate of isoDateVariants) {
    try {
      const snapshot = await get(query(
        ref2(database, MATCHING_CARDS_ROOT),
        orderByChild(MATCHING_CARD_ORDER_FIELD),
        equalTo(isoDate),
      ));
      if (!snapshot.exists()) continue;
      const promises = [];
      snapshot.forEach(cardSnapshot => {
        const userId = cardSnapshot.key;
        if (uniqueUserIds.has(userId)) return;
        uniqueUserIds.add(userId);
        promises.push(addUserToResults(userId, users));
      });
      await Promise.all(promises);
    } catch (error) {
      if (isDev) console.error('Error searching matchingCards by feedDate:', error);
    }
  }

  return true;
};

/**
 * Імʼя — єдине текстове поле анкети, що лежить у самій картці стрічки цілком.
 *
 * `surnameShort` тут навмисно немає: це одна літера, і префіксний запит по ній
 * віддає всіх, у кого прізвище починається з тієї літери, — тобто відсотки
 * колекції на кожен пошук. Прізвище шукається через `searchId`, де лежить
 * повне значення.
 *
 * Решту широкий пошук бере з `searchId` і префікса id картки: legacy `users`,
 * з якої він колись брав решту, закрито, а анкету, заведену у вебі, інакше
 * знайти нема де.
 */
const MATCHING_CARD_TEXT_SEARCH_FIELDS = ['name'];

const searchMatchingCardsByText = async (searchValue, uniqueUserIds, users, { cardsOnly = false } = {}) => {
  const trimmed = String(searchValue || '').trim();
  if (!trimmed) return;

  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  const prefixes = [...new Set([capitalized, trimmed, trimmed.toLowerCase()])];

  for (const field of MATCHING_CARD_TEXT_SEARCH_FIELDS) {
    for (const prefix of prefixes) {
      try {
        const snapshot = await get(query(
          ref2(database, MATCHING_CARDS_ROOT),
          orderByChild(field),
          startAt(prefix),
          endAt(`${prefix}\uf8ff`),
        ));
        if (!snapshot.exists()) continue;
        const promises = [];
        snapshot.forEach(cardSnapshot => {
          const userId = cardSnapshot.key;
          if (uniqueUserIds.has(userId)) return;
          uniqueUserIds.add(userId);
          promises.push(addUserToResults(userId, users, { cardsOnly }));
        });
        // eslint-disable-next-line no-await-in-loop
        await Promise.all(promises);
      } catch (error) {
        if (isDev) console.error(`Error searching matchingCards by ${field}:`, error);
      }
    }
  }
};

const executeSearchBySearchIdIndex = async (
  modifiedSearchValue,
  rawSearchValue,
  uniqueUserIds,
  users,
  searchIdPrefixes,
  options = {},
) => {
  const searchKeys = buildSearchIdCandidateKeys(modifiedSearchValue, rawSearchValue, options);
  const { userIds } = await collectUserIdsBySearchIdKeys(searchKeys, {
    ...options,
    fields: getSearchIdPrefixes(searchIdPrefixes),
    exactSearchKey: String(modifiedSearchValue || '').toLowerCase(),
  });

  await Promise.all(
    userIds.map(async userId => {
      if (uniqueUserIds.has(userId)) return;
      uniqueUserIds.add(userId);
      await addUserToResults(userId, users);
    })
  );
};

const SEARCH_KEY_DATE_FIELDS = new Set([LAST_ACTION_SEARCH_KEY_INDEX, GET_IN_TOUCH_SEARCH_KEY_INDEX]);

const normalizeDateSearchBucketFromQuery = rawSearchValue => {
  const parsed = parseLastActionDate(rawSearchValue);
  if (parsed.status !== 'valid') return null;
  return `${AGE_DATE_PREFIX}${toIsoDate(parsed.date)}`;
};

const collectUserIdsBySearchKeyBucket = async (field, rawSearchValue) => {
  if (!SEARCH_KEY_DATE_FIELDS.has(field)) return [];
  const bucket = normalizeDateSearchBucketFromQuery(rawSearchValue);
  if (!bucket) return [];

  const snapshot = await get(ref2(database, `${SEARCH_KEY_INDEX_ROOT}/${field}/${bucket}`));
  if (!snapshot.exists()) return [];

  return Object.entries(snapshot.val() || {})
    .filter(([userId, enabled]) => Boolean(userId) && enabled)
    .map(([userId]) => userId);
};

const executeSearchBySearchKeyBucket = async (searchKeys, rawSearchValue, uniqueUserIds, users) => {
  if (!Array.isArray(searchKeys) || searchKeys.length === 0) return;

  for (const key of searchKeys) {
    // eslint-disable-next-line no-await-in-loop
    const userIds = await collectUserIdsBySearchKeyBucket(key, rawSearchValue);
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(
      userIds.map(async userId => {
        if (uniqueUserIds.has(userId)) return;
        uniqueUserIds.add(userId);
        await addUserToResults(userId, users);
      })
    );
  }
};


const DATE_LIKE_EQUAL_TO_FIELDS = new Set([
  'getInTouch',
  'lastAction',
  'lastLogin2',
  'createdAt',
  'lastCycle',
  'lastLogin',
]);

const isEqualToFieldMatch = (userData, key, expectedValue) => {
  if (!userData || !key) return false;
  const fieldValue = key === 'userId' ? userData.userId : userData[key];
  const values = Array.isArray(fieldValue) ? fieldValue : [fieldValue];

  if (DATE_LIKE_EQUAL_TO_FIELDS.has(key)) {
    const expectedDate = normalizeSearchDateComparableValue(expectedValue);
    return Boolean(expectedDate && values.some(value =>
      normalizeSearchDateComparableValue(value) === expectedDate
    ));
  }

  const expected = String(expectedValue ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!expected) return false;
  return values.some(value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === expected);
};

const buildEqualToQueriesForField = (collectionRef, key, candidate) => {
  if (key === 'lastAction') {
    const ranges = getIsoDateVariantsForSearch(candidate)
      .map(getDayTimestampRange)
      .filter(Boolean);

    if (ranges.length > 0) {
      return ranges.flatMap(({ startMs, endMs, startSec, endSec }) => [
        query(collectionRef, orderByChild(key), startAt(startMs), endAt(endMs)),
        query(collectionRef, orderByChild(key), startAt(startSec), endAt(endSec)),
      ]);
    }
  }

  return [query(collectionRef, orderByChild(key), equalTo(candidate))];
};

/**
 * Де шукати кожен ключ точного пошуку.
 *
 * Перелік ключів (`EQUAL_TO_INDEX_KEYS`) — це один в один `.indexOn` legacy
 * `users`: колись усі поля анкети лежали в одному вузлі, тож і запит був один.
 * Тепер поле живе там, де його власник за схемою, і запит іде туди ж. Кожен
 * такий шлях мусить мати свій `.indexOn` у правилах — інакше база віддасть усе
 * і відсортує в браузері.
 *
 * Ключі, яких у вузлах немає (`getInTouch`, `myComment` — це персональні
 * позначки з `multiData`, а не поля анкети), сюди не входять: пошук за ними в
 * legacy працював випадково, бо все лежало разом.
 */
const EQUAL_TO_SEARCH_TARGETS = {
  ...Object.fromEntries(
    PROFILE_CONTACT_FIELDS.map(field => [field, { node: PROFILE_NODES.profileContacts, field }]),
  ),
  name: { node: PROFILE_NODES.matchingCards, field: 'name' },
  surname: { node: PROFILE_NODES.profileDetails, field: 'surname' },
  // Дата в стрічці — це і є `lastLogin2` під новим іменем.
  lastLogin2: { node: PROFILE_NODES.matchingCards, field: MATCHING_CARD_FEED_FIELD },
  lastAction: { node: PROFILE_NODES.profileWorkflow, field: 'lastAction' },
  cycleStatus: { node: PROFILE_NODES.profileWorkflow, field: 'cycleStatus' },
  lastCycle: { node: PROFILE_NODES.profileWorkflow, field: 'lastCycle' },
  lastLogin: { node: PROFILE_NODES.profileTechnical, field: 'lastLogin' },
  createdAt: { node: PROFILE_NODES.profileTechnical, field: 'createdAt' },
};

const executeSearchByEqualToFields = async (searchKeys, rawSearchValue, uniqueUserIds, users) => {
  if (!Array.isArray(searchKeys) || searchKeys.length === 0) return;

  for (const key of searchKeys) {
    const candidates = getEqualToCandidates(key, rawSearchValue);
    if (candidates.length === 0) continue;

    for (const candidate of candidates) {
      try {
        const promises = [];

        if (key === 'userId') {
          const directId = String(candidate || '').trim();
          if (directId && !uniqueUserIds.has(directId)) {
            // userId часто є ключем вузла, а не полем усередині картки.
            // Для таких записів equalTo(orderByChild('userId')) нічого не повертає,
            // тому перевіряємо direct lookup за ключем.
            // eslint-disable-next-line no-await-in-loop
            await addUserToResults(directId, users);
            if (users[directId]) {
              uniqueUserIds.add(directId);
            }
          }
        }

        const target = EQUAL_TO_SEARCH_TARGETS[key];
        if (!target) continue;
        const collection = target.node;
        const collectionRef = ref2(database, collection);
        const equalToQueries = buildEqualToQueriesForField(collectionRef, target.field, candidate);

        for (const currentQuery of equalToQueries) {
          // eslint-disable-next-line no-await-in-loop
          const snapshot = await get(currentQuery);

          if (snapshot.exists()) {
            snapshot.forEach(userSnapshot => {
              const userId = userSnapshot.key;
              const userData = userSnapshot.val();
              if (uniqueUserIds.has(userId)) return;
              if (!isEqualToFieldMatch({ userId, ...userData }, target.field, candidate)) return;

              uniqueUserIds.add(userId);
              promises.push(addUserToResults(userId, users));
            });
          }
        }

        // eslint-disable-next-line no-await-in-loop
        await Promise.all(promises);
      } catch (error) {
        if (isDev) {
          console.error(`executeSearchByEqualToFields → error querying ${key}:`, error);
        }
      }
  }
  }
};



export const searchUsersCollectionInRTDB = async (searchedValue, options = {}) => {
  const {
    searchIdPrefixes,
    searchIdDetectedField,
    equalToKeys,
    forceEqualToAllCards = false,
    forceSearchKeyBucket = false,
    searchKeyFields,
    forcePartialUserIdSearch = false,
    allowTelegramPrefixMatches = false,
    enabledSearchKeys,
    searchIdPrefixScan = false,
  } = options;
  const isBroadTextSearchEnabled = Boolean(enabledSearchKeys?.broadTextSearch);
  if (isDev) console.log('searchUsersCollectionInRTDB → searchedValue:', searchedValue);
  const { searchKey, searchValue, modifiedSearchValue } = makeSearchKeyValue(searchedValue, {
    searchIdPrefixes,
    searchIdDetectedField,
  });
  const shouldSkipBroadFallback = shouldSkipBroadFallbackForExactSearchId(searchKey, options);
  // Приставка «УК СМ» — адмінська; для решти набране є звичайним текстом.
  const includeUkSmVariant = isAdminUid(auth.currentUser?.uid);
  const searchIdOptions = shouldSkipBroadFallback
    ? {
      includeVariants: false,
      // Пошук `AddNewProfile` (`searchIdPrefixScan`) шукає й за початком
      // значення: ключ індексу — значення цілком, тож без цього пошту
      // «elenazhukova1994@gmail.com» знаходив лише повний набір адреси.
      // Сам скан — лише адмінам (`collectUserIdsBySearchIdKeys`).
      includePrefixMatches: allowTelegramPrefixMatches || Boolean(searchIdPrefixScan),
      includeAdaptedPhoneVariant: true,
      includeUkSmVariant,
    }
    : {
      includeVariants: searchKey !== 'telegram',
      includePrefixMatches: searchKey !== 'telegram' || allowTelegramPrefixMatches,
      includeUkSmVariant,
    };
  if (isDev)
    console.log('searchUsersCollectionInRTDB → params:', {
      searchValue,
      modifiedSearchValue,
    });
  const users = {};
  const uniqueUserIds = new Set();

  try {
    if (searchKey === 'userId') {
      await addUserToResults(searchValue, users);
      if (users[searchValue]) {
        uniqueUserIds.add(searchValue);
      }
    }

    // Broad date search intentionally checks several date fields. Do not run it for
    // explicit EqualTo/searchKey/partialUserId requests: selected checkboxes must limit
    // backend queries to only those selected keys.
    const shouldRunBroadDateSearch =
      searchKey !== 'searchId' && !forceSearchKeyBucket && !forceEqualToAllCards && !forcePartialUserIdSearch;
    const isDateSearch = shouldRunBroadDateSearch
      ? await searchByDate(searchValue, uniqueUserIds, users)
      : false;
    if (isDev) console.log('searchUsersCollectionInRTDB → isDateSearch:', isDateSearch);
    if (!isDateSearch) {
      if (forcePartialUserIdSearch) {
        await searchUserByPartialUserId(searchValue, users);
      } else if (forceSearchKeyBucket) {
        const selectedSearchKeyFields = Array.isArray(searchKeyFields)
          ? searchKeyFields.filter(key => SEARCH_KEY_DATE_FIELDS.has(key))
          : [...SEARCH_KEY_DATE_FIELDS];
        await executeSearchBySearchKeyBucket(selectedSearchKeyFields, searchValue, uniqueUserIds, users);
      } else if (forceEqualToAllCards) {
        const selectedEqualToKeys = resolveEqualToSearchKeys(equalToKeys);
        await executeSearchByEqualToFields(selectedEqualToKeys, searchValue, uniqueUserIds, users);
      } else {
        await executeSearchBySearchIdIndex(
          modifiedSearchValue,
          searchValue,
          uniqueUserIds,
          users,
          searchIdPrefixes,
          searchIdOptions,
        );

        // Широкий fallback шукає там, де текст у вебі й лежить, — в імені
        // картки стрічки. Два інші проходи, які тут стояли, ганяли до 16 полів
        // × 2 регістри по legacy-колекції: і дорого по трафіку, і читання тієї
        // самої колекції, з якої веб більше не читає. Контакти, за якими
        // шукають насправді, лежать у `searchId` — і саме його питає гілка
        // вище.
        if (!shouldSkipBroadFallback && isBroadTextSearchEnabled) {
          await searchMatchingCardsByText(searchValue, uniqueUserIds, users);
        }
      }
    }

    if (Object.keys(users).length === 1) {
      const singleUserId = Object.keys(users)[0];
      if (isDev) console.log('Знайдено одного користувача:', users[singleUserId]);
      return users[singleUserId];
    }

    if (Object.keys(users).length > 1) {
      if (isDev) console.log('Знайдено кілька користувачів:', users);
      return users;
    }

    if (isDev) console.log('Користувача не знайдено.');
    return {};
  } catch (error) {
    console.error('Error fetching data:', error);
    return null;
  }
};

const removeUndefined = obj => {
  if (Array.isArray(obj)) {
    return obj.filter(item => item !== undefined).map(removeUndefined);
  } else if (typeof obj === 'object' && obj !== null) {
    return Object.fromEntries(
      Object.entries(obj)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, removeUndefined(value)])
    );
  }
  return obj;
};

// Ключі, які ніколи не мають лишатись записаними на самій картці `users`:
// клієнтські кеш-мітки (транзитні за природою) та 'myComment', яке мігрувало в
// окреме сховище multiData/comments/{ownerId}/{cardId} (per-адмін коментарі, config.js: setUserComment
// / fetchUserComment). Останнє тут не тому, що воно транзитне, а тому, що для
// нього тепер є власне джерело правди — картка більше не повинна його дублювати.
const transientUserDataKeys = [
  '__sourceCollection',
  '__photosHydrated',
  'cachedAt',
  'cacheVersion',
  'cashVersion',
  'cash version',
  'localVersion',
  'localUpdatedAt',
  'source',
  '__profileSnapshotVersion',
  '__profileSnapshotSource',
  '__profileSnapshotUpdatedAt',
  'myComment',
  'publicComments',
];

/**
 * Поля, які тримають дату і тільки дату.
 *
 * Перелік явний, а не «усе, що схоже на дату»: `csection`, наприклад, буває і
 * датою, і текстом («2 кесарі»), і чіпати його не можна.
 */
const STORAGE_DATE_FIELDS = [
  'birth',
  'birthWife',
  'birthHusband',
  'lastDelivery',
  'opuDate',
  'lastCycle',
  'getInTouch',
  'lastLogin',
  'lastLogin2',
  'registrationDate',
];

/**
 * Дата в базі лежить у `РРРР-ММ-ДД` — незалежно від того, звідки прийшов запис.
 *
 * Людині дата і далі показується крапками: поле введення форматує ввід у
 * `ДД.ММ.РРРР`, а `formatDateToDisplay` повертає її в такому ж вигляді при
 * читанні. Перетворення на формат бази робиться в одному місці — тут, на
 * виході з застосунку, — бо шляхів збереження кілька (форма анкети, поля
 * картки, імпорт), і кожен інакше домовлявся б із базою окремо.
 *
 * Навіщо саме `РРРР-ММ-ДД`: у ньому рядкове порівняння збігається з
 * хронологічним, тож база вміє і сортувати, і брати діапазон; у крапковому
 * першим стоїть день, і `01.09.2026` виявляється «меншим» за `02.01.2020`.
 */
export const normalizeStoredDates = payload => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;

  const toStorage = value => {
    if (Array.isArray(value)) return value.map(toStorage);
    if (typeof value !== 'string') return value;
    return formatDateToServer(value);
  };

  const next = { ...payload };
  STORAGE_DATE_FIELDS.forEach(field => {
    if (!Object.prototype.hasOwnProperty.call(next, field)) return;
    if (next[field] === null || next[field] === undefined) return;
    next[field] = toStorage(next[field]);
  });
  return next;
};

const stripTransientUserDataFields = (payload, options = {}) => {
  const { markForRealtimeDeletion = false } = options;
  const cleaned = removeUndefined(payload);
  if (typeof cleaned !== 'object' || cleaned === null || Array.isArray(cleaned)) {
    return cleaned;
  }

  const nextPayload = { ...cleaned };
  transientUserDataKeys.forEach(key => {
    delete nextPayload[key];
    if (markForRealtimeDeletion) {
      nextPayload[key] = null;
    }
  });

  return nextPayload;
};

const normalizeIndexedValues = value => Array.isArray(value)
  ? value.filter(Boolean)
  : value && typeof value === 'object'
    ? Object.values(value).filter(Boolean)
    : typeof value === 'string'
      ? [value].filter(Boolean)
      : [];


/**
 * Оновлює урізану картку після запису анкети.
 *
 * Стоїть у самих писачах (`updateDataInRealtimeDB`, `updateProfileNodesInRTDB`),
 * а не у викликачів: правити анкету можна з кількох екранів, і хук на кожному з
 * них рано чи пізно десь забули б поставити. Часткове оновлення (`update`) не
 * містить усієї анкети, тож запис перечитується — одне читання на збереження,
 * тоді як виграш це дає на кожному показі стрічки.
 *
 * Ніколи не кидає: проєкція — це прискорення читання, а не частина збереження.
 */
/**
 * Перечитати анкету, щоб зібрати з неї картку стрічки.
 *
 * Часткове збереження (`update`) не несе всієї анкети, а картка збирається з
 * усієї: без перечитування вона згубила б поля, яких у цьому записі не було.
 * Читаються нові вузли — джерело істини; в legacy веб не ходить навіть тут:
 * той запис уже пішов туди дзеркалом, і перечитувати з нього означало б
 * складати картку з копії, а не з оригіналу.
 */
const readProfileForMatchingCard = async id => readProfileFromNodes(id, { includeTechnical: true });

/**
 * Чи міняє запис те, що бачить читач повної анкети, — тобто чи ставити нову
 * версію (`rev`). Службові позначки цього не роблять: дата входу пишеться
 * щодня, `lastAction` — на кожну дію адміна, а позначки власника (`getInTouch`,
 * `writer`, графік стимуляції) живуть у `multiData` й анкетою не є. Нова
 * версія на них скидала б кеш анкети в усіх читачів без жодної зміни в ній.
 */
const PROFILE_REVISION_NEUTRAL_FIELDS = new Set([
  'userId', 'lastLogin', 'lastLogin2', 'lastAction', 'areTermsConfirmed',
  'getInTouch', 'writer', 'stimulationSchedule', 'cachedAt', 'cacheVersion',
]);
export const changesProfileRevision = payload => Boolean(payload) && typeof payload === 'object'
  && Object.keys(payload).some(key => !key.startsWith('__') && !PROFILE_REVISION_NEUTRAL_FIELDS.has(key));

const runMatchingCardRefresh = async (id, payload, condition, bumpRevision = changesProfileRevision(payload)) => {
  try {
    // Перечитане знизу, збережене зверху. `publish` власного вузла не має —
    // у нових вузлах він виражений наявністю `feedDate` у самій картці, тобто
    // перечитування дає його *попередній* стан. Без цього накладання зняття
    // публікації не спрацювало б жодного разу: картка перебудувалась би зі
    // старою датою і лишилась у стрічці.
    //
    // Читається саме тут, після запису, а не береться з читання, яке викликач
    // зробив раніше. Так уже було (28.10, запис дати входу брав анкету зі
    // старту сторінки — п'ять читань на день економії), і відкотили: картка
    // збирається з анкети цілком, тож копія, старша за чуже збереження між
    // нею й цим місцем (інша вкладка, той самий старт), переписала б його —
    // а `name` живе лише в картці, тобто правка зникала б назовсім.
    const stored = condition === 'update' ? await readProfileForMatchingCard(id) : null;
    const merged = condition === 'update' ? { ...(stored || {}), ...payload } : payload;
    // Публікація без жодної дати в анкеті стає датою сама (`withPublicationDate`):
    // інакше `publish: true` лягав в анкету, а картка лишалась поза стрічкою.
    const nextData = withPublicationDate(merged, {
      publishRequested: normalizePublish(payload?.publish),
      today: getCurrentDate().todayDash,
    });
    if (!nextData || typeof nextData !== 'object') return;
    await syncMatchingCardIndex(id, nextData, { bumpRevision });
  } catch (error) {
    console.warn('[matchingCards] не вдалося оновити картку після збереження анкети', { userId: id, error });
  }
};

// Проєкція стрічки — рівно один прогін на картку за раз.
//
// Кожен запис в анкету тягне за собою перечитування анкети, читання самої
// проєкції і (коли в анкеті немає фото) рекурсивний лістинг Storage. Поки ці
// прогони йшли паралельно, N записів поспіль давали N незалежних `set` в один
// і той самий вузол, зібраних з N різних читань анкети. Вигравав не найсвіжіший
// стан, а той прогін, що завершився останнім, — і проєкція лишалась зі старим
// імʼям, хоча в `users` уже лежало нове. Стрічка читає саме проєкцію, тож для
// ока це виглядало як «зміна не збереглась».
//
// Тепер на картку є щонайбільше один активний прогін і один відкладений.
// Відкладені не копичаться: той, що чекає, однаково перечитає анкету, коли
// дійде до нього черга, тож усі, хто прийшов за час очікування, отримують
// рівно його. Звідси й друга властивість: сплеск із десятка записів коштує
// дві пари читання-запис, а не десять.
const matchingCardRefreshes = new Map();

/**
 * Розкладає збережені поля по їхніх вузлах.
 *
 * Це друга половина запису анкети: перша поклала все в legacy `/users` (її
 * читає мобільний застосунок і ще не перенесена веб-логіка), а ця кладе кожне
 * поле туди, де воно живе після розділення — контакти в `profileContacts`,
 * робочі позначки в `profileWorkflow` і так далі.
 *
 * Один мультилокаційний `update` від кореня: RTDB застосовує його атомарно, тож
 * анкета не розʼїжджається по вузлах наполовину.
 *
 * Ніколи не кидає — але каже, чи щось доїхало. Відмова на одному вузлі не
 * скасовує решту (права на них різні), а виклик нагорі вирішує сам, чи вважати
 * збереження провальним: анкета втрачена лише тоді, коли не прийняв ані
 * жоден вузол, ані legacy. Тиші тут теж немає — відмова йде в консоль із
 * переліком шляхів, які не доїхали.
 *
 * @returns {Promise<boolean>} чи прийняв запис хоч один вузол.
 */
const fanOutProfileNodes = async (userId, payload) => {
  // `getInTouch` і `writer` — не поля анкети, а персональні позначки того, хто
  // їх поставив, тож вони їдуть не у вузол профілю, а під власника в
  // `multiData`. Значення там сидить у назві ключа, і зміна значення — це
  // переїзд, а не запис; цим займаються `setOwnerGetInTouch` і `setOwnerWriter`.
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'getInTouch')) {
    const ownerId = auth.currentUser?.uid;
    if (ownerId) await setOwnerGetInTouch(ownerId, userId, payload.getInTouch);
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, 'writer')) {
    const ownerId = auth.currentUser?.uid;
    if (ownerId) await setOwnerWriter(ownerId, userId, payload.writer);
  }

  // Графік стимуляції — третя така позначка, і читається він уже звідти
  // (`readProfileFromNodes`). Писача тут не було: роутер вузлів поле відкидає,
  // тож графік у базі лишався тим, що поклала міграція. Екран стимуляції
  // показував свіжу версію з памʼяті й кеша, а сторінка ліків, яка перечитує
  // анкету, малювала події попереднього циклу («Оновити ліки» на місяць
  // раніше). `null` знімає позначку — так зберігається стандартний графік.
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'stimulationSchedule')) {
    const ownerId = auth.currentUser?.uid;
    if (ownerId) await setOwnerStimulationSchedule(ownerId, userId, payload.stimulationSchedule);
  }

  const patch = buildProfileNodePatch(userId, payload);
  const paths = Object.keys(patch);
  // Порожній патч — це не відмова: писати не було чого.
  if (!paths.length) return true;
  // Контакти картки змінились — пристрій мусить забути збережені
  // (`utils/matchingContactsCache`), інакше показував би старі до кінця TTL.
  if (paths.some(path => path.startsWith(`${PROFILE_NODES.profileContacts}/`))) {
    profileContactsMemo.delete(String(userId || ''));
    forgetProfileContacts(String(userId || ''));
  }

  // Запис іде вузол за вузлом, а не одним патчем від кореня, і саме тому, що
  // мультилокаційний `update` атомарний. Права на нові вузли різні: редактор
  // матчингу без токена контактів має право на `profileDetails`, але не на
  // `profileContacts`. В одному патчі відмова на одному шляху скасувала б
  // запис і в решту вузлів — тобто одне закрите право тихо знеструмило б усе
  // розділення. Окремими записами відмова лишається там, де вона є.
  const byNode = paths.reduce((acc, path) => {
    const node = path.split('/')[0];
    (acc[node] = acc[node] || {})[path] = patch[path];
    return acc;
  }, {});

  const writeNode = async ([node, nodePatch]) => {
    try {
      await update(ref2(database, '/'), nodePatch);
      return true;
    } catch (error) {
      console.warn('[profileNodes] вузол не оновлено', {
        userId,
        node,
        paths: Object.keys(nodePatch),
        error,
      });
      return false;
    }
  };
  // Картка стрічки — останньою: правило `matchingCards/$uid/.validate` пускає
  // її лише тоді, коли анкета вже лежить в одному з вузлів. Поки поруч був
  // legacy `users/{uid}`, нова анкета акаунта мала таке тіло з реєстрації; тепер
  // його немає, і паралельний запис картки міг випередити власні вузли.
  const entries = Object.entries(byNode);
  const results = await Promise.all(entries.filter(([node]) => node !== PROFILE_NODES.matchingCards).map(writeNode));
  const cardEntry = entries.find(([node]) => node === PROFILE_NODES.matchingCards);
  if (cardEntry) results.push(await writeNode(cardEntry));

  return results.some(Boolean);
};

// ---------------------------------------------------------------------------
// Позначки власника в `multiData`
//
// `getInTouch` («коли звʼязатись») і `writer` («хто і чим уже спілкувався») —
// це не поля анкети, а позначки того, хто їх поставив. В анкеті вони опинились
// лише тому, що іншого місця не було. Обидві живуть однаково, і значення в них
// сидить у назві ключа:
//
//   multiData/{поле}/{ownerId}/{значення}/{profileId}: true
//
// Так однакове значення не плодить тисячі однакових підструктур: «2099-99-99»
// на пів тисячі карток — це один вузол із пів тисячею прапорців, а не пів
// тисячі вузлів з однаковим рядком усередині.
//
// Ціна цієї форми — відповідь на питання «яке значення в цієї картки» більше не
// лежить поруч із карткою. Тому мапа власника читається цілком, один раз на
// сесію, і тримається в памʼяті: вона потрібна на кожен список, а важить
// стільки ж, скільки важили б ті самі значення в анкетах.
//
// Реалізація одна на обидва поля навмисно: дві копії того самого коду
// розійшлись би на першій же правці, і одне з полів тихо лишилось би зі старою
// поведінкою.
// ---------------------------------------------------------------------------

const OWNER_GET_IN_TOUCH_PATH = 'multiData/getInTouch';
const OWNER_WRITER_PATH = 'multiData/writer';
const OWNER_STIMULATION_SCHEDULE_PATH = 'multiData/stimulationSchedule';

/** `шлях::owner -> Promise<{ profileId: значення }>`. */
const ownerValueMapCache = new Map();

/**
 * Стара форма запису: `{owner}/{значення}/{profileId}: true`.
 *
 * Впізнається однозначно — обʼєкт, у якому кожне значення дорівнює `true`.
 * Ані дата, ані нотатка, ані графік стимуляції так не виглядають: у графіка
 * під ключами лежать рядки й таблиці, а не самі лише прапорці.
 */
const isLegacyOwnerValueGroup = value => (
  value !== null
  && typeof value === 'object'
  && !Array.isArray(value)
  && Object.keys(value).length > 0
  && Object.values(value).every(flag => flag === true)
);

/**
 * `profileId -> значення` для одного власника і одного поля.
 *
 * Читається так, як лежить: під власником — анкети, під анкетою — значення.
 * Перевертати структуру більше не треба, і саме тому база вміє її сортувати
 * (`orderByValue` по `.indexOn: ".value"`), а не тільки віддати цілком.
 */
const readOwnerValueMap = async (path, ownerId) => {
  const owner = String(ownerId || '').trim();
  if (!owner) return {};

  const cacheKey = `${path}::${owner}`;
  const cached = ownerValueMapCache.get(cacheKey);
  if (cached) return cached;

  const pending = (async () => {
    try {
      const snapshot = await get(ref2(database, `${path}/${owner}`));
      if (!snapshot.exists()) return {};
      const map = {};
      Object.entries(snapshot.val() || {}).forEach(([key, value]) => {
        if (value === null || value === undefined) return;
        // Позначки, записані до переїзду, лежать навпаки: під значенням —
        // набір карток прапорцями. Читач розуміє обидві форми, бо інакше все,
        // поставлене до цього релізу, зникло б з карток мовчки. Розрізняє їх
        // сама форма: під анкетою лежить значення, під значенням — `true`.
        if (isLegacyOwnerValueGroup(value)) {
          Object.keys(value).forEach(profileId => {
            map[profileId] = key;
          });
          return;
        }
        map[key] = value;
      });
      return map;
    } catch (error) {
      console.warn('[multiData] не вдалося прочитати мапу власника', { path, ownerId: owner, error });
      return {};
    }
  })();

  ownerValueMapCache.set(cacheKey, pending);
  return pending;
};

/**
 * Позначка власника для однієї картки — без читання всієї мапи.
 *
 * `readProfileFromNodes` підмішує `getInTouch` і `writer` у кожну прочитану
 * анкету, і робив це мапою власника цілком — «раз на сесію». Тільки раз на
 * сесію означав **на кожному вході**: `App.jsx` читає власну анкету, щоб
 * дізнатись права, і разом з нею приїжджала вся мапа позначок. В адміна,
 * який розставив їх на сотні карток, це 160 КБ при кожному відкритті
 * застосунку — заради поля, якого на екрані входу й «Мого профілю» немає
 * взагалі. Тепер одна картка — одне точкове читання в десятки байтів.
 *
 * Мапа цілком лишається там, де вона вже є: якщо її завантажив екран, якому
 * потрібні позначки всіх карток (адмінська картотека, список «кому
 * дзвонити»), відповідь береться з неї, без запиту. І там, де без неї не
 * обійтись: стару, перевернуту форму запису (`{власник}/{значення}/{картка}`)
 * точкове читання за id картки не знаходить, тож для `getInTouch` спершу
 * питається однорядкова проба (`ownerGetInTouchHasLegacyGroups`), і лише
 * тоді, коли вона каже «стара форма є», читається мапа.
 */
const ownerValuePointCache = new Map();

const ownerValuePointKey = (path, owner, id) => `${path}::${owner}::${id}`;

const readOwnerValueForProfile = async (path, ownerId, profileId, { hasLegacyGroups } = {}) => {
  const owner = String(ownerId || '').trim();
  const id = String(profileId || '').trim();
  if (!owner || !id) return { found: false };

  const loadedMap = ownerValueMapCache.get(`${path}::${owner}`);
  if (loadedMap) {
    const map = await loadedMap;
    return Object.prototype.hasOwnProperty.call(map, id) ? { found: true, value: map[id] } : { found: false };
  }

  const pointKey = ownerValuePointKey(path, owner, id);
  let pending = ownerValuePointCache.get(pointKey);
  if (!pending) {
    pending = (async () => {
      try {
        const snapshot = await get(ref2(database, `${path}/${owner}/${id}`));
        if (snapshot.exists() && !isLegacyOwnerValueGroup(snapshot.val())) {
          return { found: true, value: snapshot.val() };
        }
      } catch (error) {
        console.warn('[multiData] не вдалося прочитати позначку картки', { path, ownerId: owner, profileId: id, error });
      }
      if (typeof hasLegacyGroups === 'function' && await hasLegacyGroups(owner)) {
        const map = await readOwnerValueMap(path, owner);
        return Object.prototype.hasOwnProperty.call(map, id) ? { found: true, value: map[id] } : { found: false };
      }
      return { found: false };
    })();
    ownerValuePointCache.set(pointKey, pending);
  }
  return pending;
};

/**
 * Кладе в памʼять точкових читань позначки, які вже приїхали іншим запитом
 * (сторінкою впорядкованого вузла власника). Лише туди, де відповіді ще
 * немає: те, що поставив власний запис (`setOwnerValue`), свіже за визначенням.
 */
const primeOwnerValuePoints = (path, ownerId, entries = []) => {
  const owner = String(ownerId || '').trim();
  if (!owner) return;
  entries.forEach(([profileId, value]) => {
    const id = String(profileId || '').trim();
    if (!id || value === undefined || value === null || isLegacyOwnerValueGroup(value)) return;
    const pointKey = ownerValuePointKey(path, owner, id);
    if (!ownerValuePointCache.has(pointKey)) {
      ownerValuePointCache.set(pointKey, Promise.resolve({ found: true, value }));
    }
  });
};

/** Скидає памʼять — після власного запису або зміни власника. */
const invalidateOwnerValueMap = (path, ownerId) => {
  const prefix = ownerId ? `${path}::${String(ownerId).trim()}` : `${path}::`;
  if (ownerId) ownerValueMapCache.delete(prefix);
  else {
    [...ownerValueMapCache.keys()]
      .filter(key => key.startsWith(prefix))
      .forEach(key => ownerValueMapCache.delete(key));
  }
  [...ownerValuePointCache.keys()]
    .filter(key => key.startsWith(ownerId ? `${prefix}::` : prefix))
    .forEach(key => ownerValuePointCache.delete(key));
};

/**
 * Ставить (або знімає) позначку власника для однієї картки.
 *
 * Один запис в одну адресу: значення лежить значенням, тож зміна позначки —
 * це запис, а не переїзд між ключами. Зняття — `null` у тій самій адресі.
 */
// Позначка власника (`writer`, `getInTouch`, графік) теж міняє те, що віддає
// пошук за контактом, — памʼять такого пошуку (`utils/liveSearchMemo`)
// скидається й на неї, зокрема на перенесення з таблиці порівняння.
const setOwnerValue = async (path, ownerId, profileId, value, options = {}) => (
  invalidatingLiveSearchMemo(writeOwnerValue)(path, ownerId, profileId, value, options)
);

const writeOwnerValue = async (path, ownerId, profileId, value, { stringOnly = false } = {}) => {
  const owner = String(ownerId || '').trim();
  const id = String(profileId || '').trim();
  if (!owner || !id) return false;

  // Скаляр мусить доїхати скаляром.
  //
  // На `multiData/getInTouch/$ownerId/$userId` і `multiData/writer/...` у
  // правилах стоїть `.validate: newData.isString()`, а значення сюди приходить
  // і масивом: `writer` у старих анкетах лежить списком кодів, та й таблиця
  // порівняння дублікатів розбиває значення з комою («Т, Ik») на масив ще до
  // запису. База таку заливку відхиляє — провалена `.validate` повертається
  // PERMISSION_DENIED, — а відмову нижче ковтає `catch`, тож позначка тихо
  // не переносилась: на екрані її скопійовано, у базі немає. Зводимо до того
  // самого рядка, який дала б форма картки (`join(', ')`) — `flattenOwnerValueToString`.
  const scalarValue = stringOnly && value !== null && value !== undefined && typeof value !== 'string'
    ? flattenOwnerValueToString(value)
    : value;

  const hasValue = scalarValue !== null && scalarValue !== undefined
    && (typeof scalarValue !== 'string' || scalarValue.trim() !== '');
  const nextValue = hasValue && typeof scalarValue === 'string' ? scalarValue.trim() : scalarValue;

  // Попереднє значення — точковим читанням: заради однієї позначки вся мапа
  // власника не потрібна (`readOwnerValueForProfile`).
  const current = await readOwnerValueForProfile(path, owner, id);
  const previous = current.found ? current.value : undefined;
  if (!hasValue && previous === undefined) return true;
  if (hasValue && previous === nextValue) return true;

  try {
    await set(ref2(database, `${path}/${owner}/${id}`), hasValue ? nextValue : null);
    // Памʼять оновлюється на місці — перечитувати цілий вузол заради однієї
    // зміни означало б платити за кожну позначку читанням усього списку
    // власника. Мапа оновлюється лише тоді, коли її вже хтось завантажив.
    const loadedMap = ownerValueMapCache.get(`${path}::${owner}`);
    if (loadedMap) {
      const nextMap = { ...(await loadedMap) };
      if (hasValue) nextMap[id] = nextValue;
      else delete nextMap[id];
      ownerValueMapCache.set(`${path}::${owner}`, Promise.resolve(nextMap));
    }
    ownerValuePointCache.set(
      ownerValuePointKey(path, owner, id),
      Promise.resolve(hasValue ? { found: true, value: nextValue } : { found: false }),
    );
    return true;
  } catch (error) {
    console.warn('[multiData] позначку не збережено', { path, ownerId: owner, profileId: id, error });
    return false;
  }
};

export const readOwnerGetInTouchMap = ownerId => readOwnerValueMap(OWNER_GET_IN_TOUCH_PATH, ownerId);

export const invalidateOwnerGetInTouchMap = ownerId => (
  invalidateOwnerValueMap(OWNER_GET_IN_TOUCH_PATH, ownerId)
);

/*
 * Дати «Відкласти» читача (`utils/matchingPostpone`) — шість годин на
 * пристрої: стрічка питала їх на кожному відкритті. Це власні позначки
 * читача, тож кожен запис лягає в кеш одразу (`setOwnerGetInTouch`), а з
 * чужого пристрою доїде щонайпізніше через TTL.
 */
const postponeDatesStore = createMatchingTimedStore('postponeDates', { maxEntries: 20 });

/*
 * «Відкласти» зі стрічки — через чергу записів пристрою (`utils/writeOutbox`),
 * як реакції й памʼятки. `setOwnerGetInTouch` спершу читає попереднє значення
 * з бази, а без звʼязку те читання висить: людина бачила плашку «Звернутись
 * після …», а закрита вкладка губила запис. Тут попереднє значення дає той,
 * хто пише (стрічка тримає дати в стані), дата одразу лягає в кеш дат і в
 * памʼять позначок власника, а відмова бази повертає попереднє — і в
 * цій вкладці (`delivered` відмовляє), і досланому з минулої
 * (`registerOutboxRejectionHandler('postpone', …)`).
 */
const rememberOwnerGetInTouchLocally = (owner, id, value) => {
  const hasValue = typeof value === 'string' && value.trim() !== '';
  postponeDatesStore.patch(owner, dates => {
    const next = { ...(dates || {}) };
    if (hasValue) next[id] = value.trim();
    else delete next[id];
    return next;
  });
  ownerValuePointCache.set(
    ownerValuePointKey(OWNER_GET_IN_TOUCH_PATH, owner, id),
    Promise.resolve(hasValue ? { found: true, value: value.trim() } : { found: false }),
  );
  // Мапа власника цілком лише перечитається: правити її на місці тут нема
  // заради чого, а стара копія з переліку «кому дзвонити» брехала б.
  invalidateOwnerValueMap(OWNER_GET_IN_TOUCH_PATH, owner);
};

/*
 * Підтверджена дата й записи, що ще летять, — по картці, у памʼяті вкладки.
 * Без цього два відкладення тієї самої картки без звʼязку (грудень → січень
 * → лютий) і дві відмови відкочували друге до першого, теж відхиленого:
 * обидва записи стоять у польоті одразу, тож новіший старішого не витісняє,
 * і кожен відкат повертав «попереднє з екрана». Відкат тепер показує
 * найновіший запис, що ще летить, а коли таких немає — підтверджене базою.
 * У `meta.previous` лягає підтверджене на мить запису, а не значення з
 * екрана: досланий з минулої вкладки запис відкочується без цієї памʼяті.
 */
const POSTPONE_TAB_ID = Math.random().toString(36).slice(2, 10);
let postponeWriteSeq = 0;
const postponeWrites = new Map();
const settledPostponeRejections = new Map();
const postponeWriteKey = (owner, id) => `${owner}::${id}`;

const trackPostponeWrite = (owner, id, value, previous) => {
  const key = postponeWriteKey(owner, id);
  let tracked = postponeWrites.get(key);
  if (!tracked) {
    tracked = { confirmed: previous, outstanding: [] };
    postponeWrites.set(key, tracked);
  }
  postponeWriteSeq += 1;
  const seq = `${POSTPONE_TAB_ID}:${postponeWriteSeq}`;
  tracked.outstanding.push({ seq, value });
  return { seq, baseline: tracked.confirmed };
};

// Що показувати після того, як запис `seq` прийнято чи відхилено; `null` —
// цей запис уже не відстежується (повторний виклик).
const settlePostponeWrite = (owner, id, seq, accepted) => {
  const key = postponeWriteKey(owner, id);
  const tracked = postponeWrites.get(key);
  if (!tracked) return null;
  const index = tracked.outstanding.findIndex(write => write.seq === seq);
  if (index < 0) return null;
  const [write] = tracked.outstanding.splice(index, 1);
  if (accepted) tracked.confirmed = write.value;
  const shown = tracked.outstanding.length
    ? tracked.outstanding[tracked.outstanding.length - 1].value
    : tracked.confirmed;
  if (!tracked.outstanding.length) postponeWrites.delete(key);
  return shown;
};

export const postponeCardForOwner = ({ ownerId, profileId, value, previous = '' }) => {
  const user = auth.currentUser;
  const owner = String(ownerId || '').trim();
  const id = String(profileId || '').trim();
  if (!user || !owner || !id) return Promise.reject(new Error('Не вдалося відкласти картку'));
  const nextValue = typeof value === 'string' && value.trim() ? value.trim() : null;
  const { seq, baseline } = trackPostponeWrite(owner, id, nextValue || '', typeof previous === 'string' ? previous : '');
  rememberOwnerGetInTouchLocally(owner, id, nextValue || '');
  return enqueueOutboxWrite({
    uid: user.uid,
    patch: { [`${OWNER_GET_IN_TOUCH_PATH}/${owner}/${id}`]: nextValue },
    meta: { type: 'postpone', ownerId: owner, cardId: id, previous: baseline, seq },
  }).then(() => {
    settlePostponeWrite(owner, id, seq, true);
  }, error => {
    // Обробник відмови (нижче) спрацьовує раніше за цю відмову й уже
    // вирішив, що показати; запис, витіснений новішим, сюди приходить сам.
    let shown = settledPostponeRejections.get(seq);
    settledPostponeRejections.delete(seq);
    if (shown === undefined) {
      shown = settlePostponeWrite(owner, id, seq, false);
      if (shown !== null && !isRetryableOutboxError(error)) rememberOwnerGetInTouchLocally(owner, id, shown);
    }
    if (error && typeof error === 'object') error.postponeShown = shown === null ? baseline : shown;
    throw error;
  });
};

registerOutboxRejectionHandler('postpone', (meta, _error, { patch } = {}) => {
  const owner = String(meta?.ownerId || '');
  const id = String(meta?.cardId || '');
  if (!owner || !id) return;
  // Новіше значення шляху могло витіснити цей запис — тоді відкочувати нічого.
  if (patch && !Object.prototype.hasOwnProperty.call(patch, `${OWNER_GET_IN_TOUCH_PATH}/${owner}/${id}`)) return;
  const shown = meta?.seq ? settlePostponeWrite(owner, id, meta.seq, false) : null;
  if (shown !== null) {
    settledPostponeRejections.set(meta.seq, shown);
    rememberOwnerGetInTouchLocally(owner, id, shown);
    return;
  }
  // Досланий з минулої вкладки: памʼяті записів немає, а `previous` —
  // підтверджене на мить запису.
  rememberOwnerGetInTouchLocally(owner, id, meta?.previous || '');
});

// Підтверджене стає новою точкою відкату для записів тієї самої картки, що
// ще чекають, — і на диску: досланий з минулої вкладки запис відкочується
// за `meta.previous`, а памʼяті записів (`postponeWrites`) там уже немає.
registerOutboxSuccessHandler('postpone', (meta, { patch } = {}) => {
  const owner = String(meta?.ownerId || '');
  const id = String(meta?.cardId || '');
  const path = `${OWNER_GET_IN_TOUCH_PATH}/${owner}/${id}`;
  if (!owner || !id || !patch || !Object.prototype.hasOwnProperty.call(patch, path)) return;
  const confirmed = typeof patch[path] === 'string' ? patch[path] : '';
  updatePendingOutboxMeta(
    entry => entry.meta?.type === 'postpone'
      && String(entry.meta.ownerId || '') === owner
      && String(entry.meta.cardId || '') === id,
    entryMeta => ({ ...entryMeta, previous: confirmed }),
  );
});

export const setOwnerGetInTouch = async (ownerId, profileId, value) => {
  const saved = await setOwnerValue(OWNER_GET_IN_TOUCH_PATH, ownerId, profileId, value, { stringOnly: true });
  if (saved) {
    const id = String(profileId || '').trim();
    postponeDatesStore.patch(String(ownerId || '').trim(), dates => {
      const next = { ...(dates || {}) };
      if (typeof value === 'string' && value.trim()) next[id] = value.trim();
      else delete next[id];
      return next;
    });
  }
  return saved;
};

// Майбутні дати «Відкласти» (`from` — завтра) у формі рядків
// `readOwnerGetInTouchSorted`: свіжа мапа — з пристрою, інакше один запит.
export const readOwnerPostponeDates = async (ownerId, { from } = {}) => {
  const owner = String(ownerId || '').trim();
  if (!owner) return [];
  const isUpcoming = date => typeof date === 'string' && (!from || date >= from);
  // Дату могли поставити з іншого пристрою: версія позначок
  // (`utils/ownerMarkVersions`) забуває кеш, і тоді — один запит.
  await ensureOwnerMarksChecked(auth.currentUser?.uid || owner, [owner]);
  const stored = postponeDatesStore.read(owner);
  if (stored && typeof stored === 'object') {
    return Object.entries(stored)
      .filter(([, date]) => isUpcoming(date))
      .map(([userId, getInTouch]) => ({ userId, getInTouch }));
  }
  const rows = await readOwnerGetInTouchSorted(owner, { from });
  postponeDatesStore.write(owner, Object.fromEntries(rows
    .filter(row => isUpcoming(row.getInTouch))
    .map(row => [row.userId, row.getInTouch])));
  return rows;
};

export const readOwnerWriterMap = ownerId => readOwnerValueMap(OWNER_WRITER_PATH, ownerId);

/** Міграція не має права підміняти непрочитаний writer порожнім значенням. */
export const readOwnerWriterMapStrict = async ownerId => {
  const owner = String(ownerId || '').trim();
  if (!owner) return {};
  invalidateOwnerValueMap(OWNER_WRITER_PATH, owner);
  const snapshot = await get(ref2(database, `${OWNER_WRITER_PATH}/${owner}`));
  if (!snapshot.exists()) return {};
  const map = {};
  Object.entries(snapshot.val() || {}).forEach(([key, value]) => {
    if (value === null || value === undefined) return;
    if (isLegacyOwnerValueGroup(value)) {
      Object.keys(value).forEach(profileId => { map[profileId] = key; });
    } else map[key] = value;
  });
  return map;
};

export const invalidateOwnerWriterMap = ownerId => invalidateOwnerValueMap(OWNER_WRITER_PATH, ownerId);

export const setOwnerWriter = (ownerId, profileId, value) => (
  setOwnerValue(OWNER_WRITER_PATH, ownerId, profileId, value, { stringOnly: true })
);

export const readOwnerStimulationScheduleMap = ownerId => (
  readOwnerValueMap(OWNER_STIMULATION_SCHEDULE_PATH, ownerId)
);

export const invalidateOwnerStimulationScheduleMap = ownerId => (
  invalidateOwnerValueMap(OWNER_STIMULATION_SCHEDULE_PATH, ownerId)
);

export const setOwnerStimulationSchedule = (ownerId, profileId, value) => (
  setOwnerValue(OWNER_STIMULATION_SCHEDULE_PATH, ownerId, profileId, value)
);

/**
 * Позначки власника, впорядковані базою.
 *
 * Ось заради чого значення лежить значенням: `orderByValue()` по індексу
 * `.value` віддає картки вже в потрібному порядку — і, за потреби, лише
 * потрібний діапазон дат. Раніше для цього довелось би прочитати весь вузол
 * власника і сортувати його в памʼяті браузера.
 *
 * Напрямків два, і другий — це і є список «кому дзвонити». `latestFirst`
 * бере не початок словника, а **хвіст** (`limitToLast`), тобто найбільші
 * значення, які ще влізли в межу: з `to: сьогодні` це сьогоднішня дата і далі
 * назад у часі. Гортання назад просить не зсув, а курсор `before` — пару
 * (значення, ключ) останнього відданого рядка: `endBefore` відсікає по ній
 * саме там, де сторінка скінчилась, тож однакові дати не задвоюються між
 * сторінками і не гублять хвіст.
 */
export const readOwnerGetInTouchSorted = async (
  ownerId,
  { from, to, limit, before = null, after = null, latestFirst = false } = {},
) => {
  const owner = String(ownerId || '').trim();
  if (!owner) return [];

  const constraints = [orderByValue()];
  // Курсор знизу — дзеркало `before`: гортання вперед (заплановані дзвінки,
  // від найближчого) продовжує строго після пари (значення, ключ), на якій
  // скінчилась попередня сторінка.
  if (after && after.value !== undefined && after.value !== null) {
    constraints.push(startAfter(after.value, String(after.key || '')));
  } else if (from !== undefined && from !== null) {
    // `''` теж межа, а не «без межі»: `startAt('')` відсікає все не-рядкове
    // (`true`, числа), що лягло в позначки повз дату.
    constraints.push(startAt(from));
  }
  // Курсор сильніший за верхню межу: він уже стоїть усередині неї, а два
  // обмеження зверху в одному запиті база не приймає.
  if (before && before.value !== undefined && before.value !== null) {
    constraints.push(endBefore(before.value, String(before.key || '')));
  } else if (to) {
    constraints.push(endAt(to));
  }
  if (limit) constraints.push(latestFirst ? limitToLast(limit) : limitToFirst(limit));

  try {
    const snapshot = await get(query(ref2(database, `${OWNER_GET_IN_TOUCH_PATH}/${owner}`), ...constraints));
    const rows = [];
    // `forEach` знімка — єдиний спосіб не втратити порядок: звичайний обʼєкт
    // його не тримає. Тіло в колбека **блокове** навмисно: `forEach` знімка
    // перериває обхід, щойно колбек вернув truthy, а `rows.push(...)` вертає
    // нову довжину, тобто `1`. Стислий колбек (`child => rows.push(…)`) тут
    // прочитав би рівно перший рядок і виглядало б це як порожня база.
    snapshot.forEach(child => {
      rows.push({ userId: child.key, getInTouch: child.val() });
    });
    // База завжди віддає за зростанням — навіть `limitToLast`, який лише
    // вибирає, *які* рядки взяти. Перевертаємо тут, а не у викликача: інакше
    // кожен читач домовлявся б із цим окремо.
    return latestFirst ? rows.reverse() : rows;
  } catch (error) {
    console.warn('[multiData] не вдалося прочитати впорядковані позначки', { ownerId: owner, error });
    return [];
  }
};

/**
 * Чи лежить під власником ще стара, перевернута форма запису.
 *
 * `readOwnerValueMap` розуміє обидві (`{owner}/{значення}/{картка}: true`), бо
 * інакше все, поставлене до переїзду, зникло б з карток мовчки. Але
 * **впорядкований** запит її не бачить взагалі: у RTDB обʼєкт при
 * `orderByValue()` сортується після всіх скалярів, тож `endAt('2026-09-18')`
 * відсікає такий вузол разом з усіма позначками, які в ньому лежать.
 *
 * Тому перед першою сторінкою питаємо рівно один рядок — найбільший. Якщо він
 * обʼєкт, значить обʼєкти тут є (нічого іншого після них бути не може), і
 * сторінки треба збирати з мапи, а не запитом. Один рядок на сесію — і
 * мовчазної втрати немає.
 */
const ownerGetInTouchLegacyProbes = new Map();

const ownerGetInTouchHasLegacyGroups = ownerId => {
  const owner = String(ownerId || '').trim();
  if (!owner) return Promise.resolve(false);

  const cached = ownerGetInTouchLegacyProbes.get(owner);
  if (cached) return cached;

  const pending = (async () => {
    try {
      const snapshot = await get(query(
        ref2(database, `${OWNER_GET_IN_TOUCH_PATH}/${owner}`),
        orderByValue(),
        limitToLast(1),
      ));
      let hasLegacy = false;
      snapshot.forEach(child => {
        hasLegacy = isLegacyOwnerValueGroup(child.val());
      });
      if (hasLegacy) {
        console.warn(
          '[multiData] під власником лишилась стара форма позначок — список збирається з мапи, а не запитом;'
          + ' перезалийте multiData-getInTouch з екрана міграції',
          { ownerId: owner },
        );
      }
      return hasLegacy;
    } catch (error) {
      // Відмова — не доказ відсутності, але й не привід качати весь вузол на
      // кожному завантаженні: працюємо швидким шляхом і кажемо про це.
      console.warn('[multiData] не вдалося перевірити форму позначок', { ownerId: owner, error });
      return false;
    }
  })();

  ownerGetInTouchLegacyProbes.set(owner, pending);
  return pending;
};

const refreshMatchingCardAfterProfileWrite = async (userId, payload, condition, { revisionNeutral = false } = {}) => {
  const writeBumpsRevision = !revisionNeutral && changesProfileRevision(payload);
  const id = String(userId || '').trim();
  if (!id) return;

  const active = matchingCardRefreshes.get(id);
  if (active) {
    // Відкладений прогін один на всіх, хто прийшов за час очікування, і бере
    // останній запис. Рішення про нову версію (`rev`) при цьому не
    // перезаписується, а складається: правка анкети, за якою в черзі стала дата
    // входу, інакше лишилась би без версії, і читачі тримали б стару анкету.
    const bumpRevision = Boolean(active.pending?.bumpRevision) || writeBumpsRevision;
    active.pending = { payload, condition, bumpRevision };
    return active.done;
  }

  const entry = { pending: null, done: null };
  matchingCardRefreshes.set(id, entry);
  entry.done = (async () => {
    try {
      let next = { payload, condition, bumpRevision: writeBumpsRevision };
      while (next) {
        entry.pending = null;
        await runMatchingCardRefresh(id, next.payload, next.condition, next.bumpRevision);
        next = entry.pending;
      }
    } finally {
      matchingCardRefreshes.delete(id);
    }
  })();

  return entry.done;
};

/**
 * Анкета не збереглась нікуди.
 *
 * Окремий текст, бо це єдиний випадок, коли користувач мусить побачити помилку:
 * коли адресатів двоє, відмова одного — це знижена надлишковість, і мовчати про
 * неї можна; відмова всіх — це втрачені дані, і мовчати про неї не можна.
 */
const throwProfileWriteFailure = (userId, targets) => {
  const error = new Error(`Анкету ${userId} не збережено: запис не прийняли ${targets}.`);
  error.code = 'PROFILE_WRITE_FAILED';
  throw error;
};

/**
 * Змінити роль анкети — і зробити це так, щоб її побачили всі три читачі.
 *
 * Роль лежить у картці стрічки (`matchingCards/{id}/role`), а не у власному
 * полі анкети, і збирає її `deriveRole`, який **обʼєднує** `userRole` і `role`:
 * два різні написання — це два записи про ту саму людину, а не суперечність.
 * Для зміни ролі це означає рівно одне: писати треба обидва ключі. Інакше нове
 * значення не замінює старе, а стає поруч із ним, і картка отримує `['ag','ed']`
 * замість `'ag'` — тобто анкета лишається і в старій ролі теж.
 *
 * Друге, що мусить поїхати слідом, — бакет `searchKey/users/role`: за ним
 * фільтрує стрічка, і без нього анкета фільтрувалась би за роллю, з якої її
 * щойно перевели.
 */
// Comparison transfers one field, not an outdated snapshot of the whole card.
// Read its canonical path after an acknowledged write; a partial profile write
// or a swallowed projection error must never produce a success toast.
export const saveComparisonField = async (userId, field, value) => createSaveComparisonField({
  auth, database, resolveCanonicalFieldName, resolveFieldOwnerNode, PROFILE_NODES,
  buildMatchingCardProjection, normalizeStoredDates, sanitizeUploadedInfoPhones, ref2, set, get,
  readProfileFromNodes, syncUserSearchIdIndex, syncUserSearchKeyIndex,
  refreshMatchingCardAfterProfileWrite, bumpProfileRevision,
  clearMatchingSearchResultCache, setOwnerWriter, setOwnerGetInTouch,
})(userId, field, value);

/**
 * `nextRole` — роль або перелік ролей (донорка, яка ще й агентка). Перелік
 * пишеться масивом, і поточна роль у ньому **остання**: картка читає масив
 * як набір, а читач — як історію, де поточне значення останнє
 * (`resolveViewerCurrentRole`), тож основна роль, під якою людина гортає
 * стрічку, стоїть у кінці.
 */
export const updateProfileRole = async (userId, nextRole) => {
  const id = String(userId || '').trim();
  const roles = [...new Set((Array.isArray(nextRole) ? nextRole : [nextRole])
    .map(item => String(item || '').trim().toLowerCase())
    .filter(Boolean))];
  if (!id || !roles.length) return;
  const role = roles.length === 1 ? roles[0] : roles;

  const previous = (await readProfileFromNodes(id, { includeTechnical: true })) || {};
  await updateDataInRealtimeDB(id, { userRole: role, role }, 'update');
  await syncUserSearchKeyIndex(
    id,
    { userRole: previous.userRole, role: previous.role },
    { userRole: role, role },
  ).catch(error => {
    console.warn('[role] не вдалося оновити бакет ролі в searchKey', { userId: id, error });
  });
};

export const updateDataInRealtimeDB = invalidatingLiveSearchMemo(async (userId, uploadedInfo, condition, { revisionNeutral = false } = {}) => {
  try {
    // Права (`multiDataSourceUserIds`, `screenAccess`) видають лише адміни, і
    // правила бази відкидають їх від будь-кого іншого — разом з усім вузлом.
    // Тож із запису не-адміна вони знімаються ще тут, а застарілі
    // `accessLevel` і `canCreateProfiles` — з будь-якого запису.
    const cleanedUploadedInfo = stripPrivilegedProfileFields(normalizeStoredDates(stripTransientUserDataFields(uploadedInfo, {
      markForRealtimeDeletion: condition === 'update',
    })), auth.currentUser?.uid);

    // Вузли — єдине місце анкети. Дзеркала в legacy `users` більше немає:
    // вузол закрито й видалено з правил, і веб із ним не працює взагалі.
    const nodesWritten = await fanOutProfileNodes(userId, cleanedUploadedInfo);
    if (!nodesWritten) throwProfileWriteFailure(userId, 'вузли анкети');

    await refreshMatchingCardAfterProfileWrite(userId, cleanedUploadedInfo, condition, { revisionNeutral });
  } catch (error) {
    console.error(
      'Сталася помилка під час збереження даних в Realtime Database2:',
      error
    );
    throw error;
  }
});

/**
 * Зберегти анкету, яка живе тільки в нових вузлах.
 *
 * На відміну від `updateDataInRealtimeDB`, тіла в legacy-колекції в такої
 * анкети немає — її не читає ані мобільний застосунок, ані стара веб-логіка,
 * тож і дзеркалити нема куди. Натомість цей писач сам тримає в актуальному
 * стані `searchId`: анкету, заведену у вебі, шукають саме за контактами.
 */
export const updateProfileNodesInRTDB = invalidatingLiveSearchMemo(async (userId, uploadedInfo, condition, skipIndexing = false) => {
  try {
    uploadedInfo = sanitizeUploadedInfoPhones(uploadedInfo);
    // Попередній стан потрібен лише для звірки пошукових індексів. Коли анкету
    // прочитати не вдалось, звірка йде від порожнього — нові значення все одно
    // проіндексуються, а зняти старі однаково нема з чого.
    const currentUserDataRaw = (await readProfileFromNodes(userId, { includeTechnical: true })) || {};
    const currentUserData = sanitizeUploadedInfoPhones(currentUserDataRaw) || {};

    if (!skipIndexing) {
      // Перебір ключів та їх обробка
      for (const key of keysToCheck) {
        const currentValues = normalizeIndexedValues(currentUserData?.[key]);
        const shouldRemoveKey = uploadedInfo[key] === ''
          || uploadedInfo[key] === null
          || (condition !== 'update' && uploadedInfo[key] === undefined);

        if (shouldRemoveKey) {
          console.log(`${key} має пусте або null значення. Видаляємо.`);
          for (const value of currentValues) {
            const cleanedValue = key === 'phone' ? normalizePhoneForStorage(value) : value;
            await updateSearchId(key, String(cleanedValue).toLowerCase(), userId, 'remove');
          }
          uploadedInfo[key] = null;
          continue;
        }

        if (uploadedInfo[key] !== undefined) {
          // console.log(`${key} uploadedInfo[key] :>> `, uploadedInfo[key]);

          // Формуємо currentValues
          // Формуємо newValues
          const newValues = normalizeIndexedValues(uploadedInfo[key]);

          // console.log(`${key} currentValues :>> `, currentValues);
          // console.log(`${key} newValues :>> `, newValues);

          // Значення, яких більше немає в новому масиві, лишаються в індексі.
          // Змінена пошта — не зникла пошта: анкету шукають ще й ті, хто знає
          // лише старий контакт. Юзер бачить у себе тільки нову адресу, а
          // адмін бачить обидві й сам вирішує, чи стару зносити. Ключ
          // знімається вище — коли поле стерли навмисно.

          // Індексуємо всі подані значення, а не лише нові для анкети.
          for (const value of newValues) {
            let cleanedValue = value;

            // Якщо ключ — це 'phone', прибираємо пробіли у значенні
            if (key === 'phone') {
              cleanedValue = normalizePhoneForStorage(value);
            }

            // console.log('cleanedValue :>> ', cleanedValue);

            // Так само, як у `syncUserSearchIdIndex`: наявність значення в
            // анкеті нічого не каже про наявність ключа в індексі, тож
            // порівняння з `currentValues` тут більше не вирішує, писати чи ні.
            // Повтори не коштують читань — їх знімає `confirmedSearchIdEntries`.
            await updateSearchId(key, cleanedValue.toLowerCase(), userId, 'add');
          }
        }
      }
    }

    // Оновлення користувача в базі

    console.log('uploadedInfo :>> ', uploadedInfo);
    console.log('currentUserData :>> ', currentUserData);

    // if (condition === 'update' && !(Object.keys(uploadedInfo).length < Object.keys(currentUserData).length)) {
    // Права (`multiDataSourceUserIds`, `screenAccess`) видають лише адміни, і
    // правила бази відкидають їх від будь-кого іншого — разом з усім вузлом.
    // Тож із запису не-адміна вони знімаються ще тут, а застарілі
    // `accessLevel` і `canCreateProfiles` — з будь-якого запису.
    const cleanedUploadedInfo = stripPrivilegedProfileFields(normalizeStoredDates(stripTransientUserDataFields(uploadedInfo, {
      markForRealtimeDeletion: condition === 'update',
    })), auth.currentUser?.uid);

    const nodesWritten = await fanOutProfileNodes(userId, cleanedUploadedInfo);
    if (!nodesWritten) throwProfileWriteFailure(userId, 'вузли анкети');

    await refreshMatchingCardAfterProfileWrite(userId, cleanedUploadedInfo, condition);

    clearEmptySearchQueryCache();
    clearMatchingSearchResultCache();
  } catch (error) {
    console.error('Сталася помилка під час збереження даних в Realtime Database3:', error);
    throw error;
  }
});
// export const auth = getAuth(app);

export const deletePhotos = async (userId, photoUrls = []) => {
  const validUrls = (photoUrls || []).filter(Boolean);
  await Promise.all(
    validUrls.map(async photoUrl => {
      try {
        const afterObjectSegment = photoUrl.split('/o/')[1];
        if (!afterObjectSegment) {
          return;
        }
        const [encodedPath] = afterObjectSegment.split('?');
        const filePath = decodeURIComponent(encodedPath);
        if (!filePath.startsWith(`avatar/${userId}`)) {
          return;
        }
        const fileRef = ref(storage, filePath);
        await deleteObject(fileRef);
        // Мініатюра живе й помирає разом з оригіналом: інакше вона лишилась би
        // в Storage файлом, на який ніщо не посилається.
        const thumbPath = buildPhotoThumbPath(filePath);
        if (thumbPath) {
          await deleteObject(ref(storage, thumbPath)).catch(thumbError => {
            if (thumbError?.code !== 'storage/object-not-found') console.warn('Photo thumb delete error:', thumbError);
          });
        }
      } catch (error) {
        if (error?.code !== 'storage/object-not-found') {
          console.error('Photo delete error:', error);
        }
      }
    })
  );
};

const FIREBASE_STORAGE_HOST = 'firebasestorage.googleapis.com';

/**
 * Запасний GET байтів файлу Storage за адресою `getDownloadURL`.
 *
 * Сам файл (`alt=media`) віддає не API Firebase, а бакет GCS, і заголовок
 * `Access-Control-Allow-Origin` на ньому ставить лише CORS бакета
 * (`storage.cors.json`, викочується руками через `gsutil cors set`). Коли домен
 * сайту там не названий, браузер ріже відповідь, і `fetch` кидає голе
 * «Failed to fetch» — так 03.11 падало перенесення фото дублікатів на
 * `knowme.pp.ua`: бакет пускав лише старий `knowme-app.github.io`. Тож
 * мережеву відмову перекладаємо на причину й команду, а не показуємо як є.
 */
const fetchStorageFileBytes = async (url, fallbackError) => {
  let response;
  try {
    response = await fetch(url);
  } catch (networkError) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const bucket = storage?.app?.options?.storageBucket || '<бакет>';
    const error = new Error(
      `Storage не віддає файл фото сайту ${origin} (CORS бакета не дозволяє цей домен). `
      + `Перелік доменів — storage.cors.json; його викочує CI ("Test and deploy Storage rules"), бакет gs://${bucket}`,
    );
    error.code = 'storage/cors-blocked';
    error.cause = networkError;
    throw error;
  }
  if (!response.ok) throw fallbackError;
  return response.arrayBuffer();
};

/**
 * Шлях файлу в Storage з адреси `getDownloadURL` (або `''`, якщо це не файл
 * нашого бакета).
 *
 * Адреса береться з поля `photos` анкети, тобто з даних, які пише й сама
 * власниця, — тож розбір суворий: хост Firebase Storage, бакет цього проєкту,
 * і жодних порожніх сегментів чи `..`. Шлях, що пройшов перевірку, далі
 * стає адресою запису в Storage (`copyProfilePhotosBetweenCards`).
 */
export const storagePathFromDownloadUrl = url => {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== FIREBASE_STORAGE_HOST) return '';
  const bucket = storage?.app?.options?.storageBucket;
  const prefix = `/v0/b/${bucket}/o/`;
  if (!bucket || !parsed.pathname.startsWith(prefix)) return '';
  let path;
  try {
    path = decodeURIComponent(parsed.pathname.slice(prefix.length));
  } catch {
    return '';
  }
  const segments = path.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) return '';
  return path;
};

/**
 * Ключ фото для порівняння дублікатів: імʼя файлу для власного фото картки,
 * сама адреса — для решти.
 *
 * Перенесене фото — це копія файлу під тим самим імʼям у теці іншої картки
 * (`copyProfilePhotosBetweenCards`), і адреса в неї вже інша. Звіряй порівняння
 * адреси, перенесене фото й далі значилось би «тільки в одній картці», а
 * повторний дотик копіював би його вдруге.
 */
export const photoComparisonKey = (url, userId) => {
  const path = storagePathFromDownloadUrl(url);
  const prefix = `avatar/${userId}/`;
  if (userId && path.startsWith(prefix)) return `file:${path.slice(prefix.length)}`;
  return String(url || '').trim();
};

/**
 * Переносить фото однієї картки в іншу під час злиття дублікатів.
 *
 * Файл **копіюється** в `avatar/{target}/`, а не лише адреса: картку-джерело
 * злиття потім закриває, а видалення анкети забирає з Storage її теку
 * (`deletePhotos`), тож чужа адреса в отримувачці зламалась би разом з нею.
 * Фото не зі Storage картки-джерела (зовнішнє посилання) переноситься адресою.
 * Повертає нові адреси в отримувачці — їх викликач дописує в поле `photos`.
 */
export const copyProfilePhotosBetweenCards = async ({ sourceUserId, targetUserId, photoUrls = [] }) => {
  if (!sourceUserId || !targetUserId) throw new Error('Картку не визначено');
  const sourcePrefix = `avatar/${sourceUserId}/`;
  // Фото копіюються паралельно, а не по одному: кожне — це завантаження
  // оригіналу й вивантаження копії, і п'ять фото поспіль на телефоні йшли
  // десятками секунд. Порядок лишається порядком переліку (`Promise.all`).
  const copyOne = async url => {
    const sourcePath = storagePathFromDownloadUrl(url);
    // Фото препаратів — не фото анкети, хай чия це тека.
    if (sourcePath.split('/').includes('medication')) return null;
    if (!sourcePath.startsWith(sourcePrefix)) {
      // Чужий файл нашого бакета чи зовнішнє посилання: переноситься лише
      // адреса, і тільки https — байти звідти не тягнемо.
      if (!sourcePath && !/^https:\/\//i.test(String(url))) return null;
      return url;
    }
    const relativePath = sourcePath.slice(sourcePrefix.length);
    const sourceRef = ref(storage, sourcePath);
    let bytes;
    try {
      bytes = await getBytes(sourceRef);
    } catch (bytesError) {
      // Той самий запасний шлях, що й у `getStorageFileDataUrl`: getBytes
      // падає на CORS там, де звичайний GET за адресою проходить.
      bytes = await fetchStorageFileBytes(url, bytesError);
    }
    const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const contentType = getStorageContentTypeFromBytes(byteArray)
      || getStorageContentTypeFromName({ name: relativePath })
      || 'image/jpeg';
    const targetRef = ref(storage, `avatar/${targetUserId}/${relativePath}`);
    await uploadBytes(targetRef, byteArray, { contentType, cacheControl: AVATAR_CACHE_CONTROL });
    return getDownloadURL(targetRef);
  };
  const copied = await Promise.all(photoUrls.filter(Boolean).map(copyOne));
  return copied.filter(Boolean);
};

const normalizePhotoValues = value => {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(normalizePhotoValues);
  if (typeof value === 'object') return Object.values(value).flatMap(normalizePhotoValues);
  if (typeof value !== 'string') return [];
  const photo = value.trim();
  return photo ? [photo] : [];
};

const storageAvatarItemsInFlight = new Map();

const collectUserStorageAvatarItems = (userId, { retry = false } = {}) => {
  const pending = storageAvatarItemsInFlight.get(userId);
  if (pending && !retry) return pending;

  const folderRef = ref(storage, `avatar/${userId}`);
  const collectStorageItems = async currentFolderRef => {
    const list = await listAll(currentFolderRef);
    const nestedItems = await Promise.all(list.prefixes.map(prefix => collectStorageItems(prefix)));
    return [...list.items, ...nestedItems.flat()];
  };

  const request = collectStorageItems(folderRef).finally(() => {
    if (storageAvatarItemsInFlight.get(userId) === request) storageAvatarItemsInFlight.delete(userId);
  });
  storageAvatarItemsInFlight.set(userId, request);
  return request;
};

const getStorageContentTypeFromName = item => {
  const extension = String(item?.name || '').split('.').pop()?.toLowerCase();
  if (extension === 'png') return 'image/png';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  return null;
};

const getStorageContentTypeFromBytes = bytes => {
  const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (byteArray[0] === 0xff && byteArray[1] === 0xd8 && byteArray[2] === 0xff) return 'image/jpeg';
  if (byteArray[0] === 0x89 && byteArray[1] === 0x50 && byteArray[2] === 0x4e && byteArray[3] === 0x47) return 'image/png';
  if (byteArray[0] === 0x47 && byteArray[1] === 0x49 && byteArray[2] === 0x46) return 'image/gif';
  if (byteArray[0] === 0x42 && byteArray[1] === 0x4d) return 'image/bmp';
  if (
    byteArray[0] === 0x52 && byteArray[1] === 0x49 && byteArray[2] === 0x46 && byteArray[3] === 0x46
    && byteArray[8] === 0x57 && byteArray[9] === 0x45 && byteArray[10] === 0x42 && byteArray[11] === 0x50
  ) return 'image/webp';
  return null;
};

const bytesToBase64 = bytes => {
  const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < byteArray.length; index += chunkSize) {
    binary += String.fromCharCode(...byteArray.subarray(index, index + chunkSize));
  }

  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(binary, 'binary').toString('base64');
};

const isMedicationStorageItem = (item, userId) => String(item?.fullPath || '').startsWith(`avatar/${userId}/medication/`);
// Мініатюри стрічки (`utils/photoThumbs`) — не окремі фото анкети: у переліку
// фото вони стали б другою копією кожного знімка.
const isServiceStorageItem = (item, userId) => isMedicationStorageItem(item, userId) || isPhotoThumbPath(item?.fullPath);

const readStorageAvatarPhotos = async (userId, options) => {
  if (!userId) return { photos: [], unavailable: false };

  try {
    const items = await collectUserStorageAvatarItems(userId, options);
    const settledUrls = await Promise.allSettled(
      items
        .filter(item => !isServiceStorageItem(item, userId))
        .map(item => getDownloadURL(item))
    );
    const photos = settledUrls
      .flatMap(result => {
        if (result.status === 'fulfilled') return [result.value];
        console.error('Error loading user photo from Storage:', result.reason);
        return [];
      })
      .filter(Boolean);
    return { photos, unavailable: settledUrls.some(result => result.status === 'rejected') };
  } catch (error) {
    console.error('Error listing user photos from Storage:', error);
    return { photos: [], unavailable: true };
  }
};

export const getUserStorageAvatarPhotos = async userId => (await readStorageAvatarPhotos(userId)).photos;

const blobToDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

// Loads every photo from Storage avatar/{userId} (except medication/) as a data URL.
// Never throws: each file carries its own error text, and a listing failure is
// returned in `error` — callers surface these in the PDF debug output.
export const getUserStorageAvatarPhotoFiles = async userId => {
  if (!userId) return { items: [], error: 'no userId provided' };

  let items;
  try {
    items = await collectUserStorageAvatarItems(userId);
  } catch (error) {
    console.error('Error listing user photo bytes from Storage:', error);
    return { items: [], error: `listAll(avatar/${userId}) failed: ${error?.code || ''} ${error?.message || String(error)}`.trim() };
  }

  const photoItems = items.filter(item => !isServiceStorageItem(item, userId));
  const files = await Promise.all(
    photoItems.map(async item => {
      const file = {
        path: String(item?.fullPath || ''),
        name: String(item?.name || ''),
        size: 0,
        contentType: '',
        dataUrl: '',
        source: '',
        error: '',
      };

      try {
        const bytes = await getBytes(item);
        const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        file.size = byteArray.length;
        file.contentType = getStorageContentTypeFromBytes(byteArray) || getStorageContentTypeFromName(item) || 'image/jpeg';
        file.dataUrl = `data:${file.contentType};base64,${bytesToBase64(byteArray)}`;
        file.source = 'getBytes';
        return file;
      } catch (bytesError) {
        const bytesMessage = `getBytes failed: ${bytesError?.code || ''} ${bytesError?.message || String(bytesError)}`.trim();
        try {
          const url = await getDownloadURL(item);
          const response = await fetch(url);
          if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
          const blob = await response.blob();
          file.size = blob.size;
          file.contentType = blob.type || getStorageContentTypeFromName(item) || 'image/jpeg';
          file.dataUrl = await blobToDataUrl(blob);
          file.source = 'downloadUrl-fetch';
          file.error = bytesMessage;
          return file;
        } catch (fetchError) {
          file.error = `${bytesMessage}; downloadUrl/fetch failed: ${fetchError?.code || ''} ${fetchError?.message || String(fetchError)}`.trim();
          console.error('Error loading user photo bytes from Storage:', item?.fullPath, bytesError, fetchError);
          return file;
        }
      }
    })
  );

  return { items: files, error: '' };
};

// Читає рівно `${collection}/${userId}/photos`, а не весь вузол анкети.
/**
 * Фото живуть у `profileDetails` — там їхнє місце після переїзду.
 *
 * Питати їх тут, а не в legacy, — це не оптимізація, а умова того, що галерея
 * працює далі, коли `users` не стане. Читання цілого вузла заради одного поля
 * означало б другу копію тієї самої анкети в трафіку на кожну картку, тож
 * береться саме поле.
 */
const storagePhotoIdentity = url => {
  const match = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?#]+)/.exec(String(url || ''));
  return match ? `storage:${match[1]}` : String(url || '');
};

const readPhotosFromProfileNode = async userId => {
  try {
    const snapshot = await get(ref2(database, `${PROFILE_NODES.profileDetails}/${userId}/photos`));
    return snapshot.exists() ? normalizePhotoValues(snapshot.val()) : null;
  } catch (error) {
    // Відмова правил — звичайна відповідь для чернетки й схованої анкети:
    // `profileDetails` під ними закритий, фото там немає й бути не може.
    if (!isSearchIdPermissionDenied(error)) console.error('Error loading user photos from profileDetails:', error);
    return null;
  }
};

// Ті самі фото питають одночасно кілька місць — картка списку
// (`renderTopBlock`), сам список (`AddNewProfile`) і її повторні рендери, поки
// приходять наступні порції. Поки читання триває, наступні виклики чекають
// його, а не відкривають ще один лістинг Storage: на двадцяти картках списку
// це було по п'ять читань фото на кожну. Довше за саме читання результат не
// памʼятається (як і в `fetchUserById`): після нього фото могли змінити.
const userPhotosInFlight = new Map();

export const getAllUserPhotos = (userId, options = {}) => {
  if (!userId) return Promise.resolve([]);
  if (Array.isArray(options?.knownPhotos)) return readAllUserPhotos(userId, options);
  const key = `${userId}|${options?.includeStorage === false ? 'db' : 'all'}`;
  if (!userPhotosInFlight.has(key)) {
    const pending = readAllUserPhotos(userId, options);
    const clear = () => userPhotosInFlight.delete(key);
    pending.then(clear, clear);
    userPhotosInFlight.set(key, pending);
  }
  return userPhotosInFlight.get(key).then(urls => (Array.isArray(urls) ? [...urls] : urls));
};

const readAllUserPhotos = async (userId, { includeStorage = true, knownPhotos = null } = {}) => {
  if (!userId) return [];

  const storageUrls = includeStorage ? await getUserStorageAvatarPhotos(userId) : [];

  let databaseUrls;
  const fromProfileNode = Array.isArray(knownPhotos) ? null : await readPhotosFromProfileNode(userId);

  if (Array.isArray(knownPhotos)) {
    // Викликач уже тримає анкету в руках (щойно гідратував картку) — ходити за
    // тим самим полем у базу вдруге нема за чим.
    databaseUrls = normalizePhotoValues(knownPhotos);
  } else {
    // `null` означає «у вузлі цього немає» — і на цьому все: у legacy по фото
    // веб більше не ходить. Аватар картки і файли Storage лишаються, тож
    // галерея не порожня навіть в анкети, яка ще не має `profileDetails`.
    databaseUrls = fromProfileNode || [];
  }

  return mergeProfilePhotoUrls(userId, databaseUrls, storageUrls);
};

const mergeProfilePhotoUrls = (userId, databaseUrls, storageUrls) => {
  // Порядок задає анкета: перше фото — головне, і «Зробити головним» пише
  // саме цей перелік. Storage віддає файли за абеткою імен, і поки його
  // половина стояла першою, головним після кожного відкриття ставав
  // найстаріший файл: людина бачила спершу своє фото, а за мить — інше на
  // тому самому місці. Файли Storage, яких анкета не знає, йдуть у кінець.
  const urls = [...databaseUrls, ...storageUrls]
    .map(convertDriveLinkToImage)
    .filter(Boolean);

  // Той самий файл буває під двома адресами (інший токен доступу), тож
  // повтор упізнається за шляхом у сховищі, а не за рядком адреси.
  const seen = new Set();
  return filterOutMedicationPhotos(urls, userId).filter(url => {
    const key = storagePhotoIdentity(url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// «Мій профіль» уже має фото з вузлів анкети. Окрема перевірка Storage
// доповнює їх і повідомляє про відмову, яка не означає порожню галерею.
export const loadOwnProfilePhotos = async (userId, knownPhotos, { fallbackPhotos = [], retry = false } = {}) => {
  const { photos: storageUrls, unavailable } = await readStorageAvatarPhotos(userId, { retry });
  const profileUrls = normalizePhotoValues(knownPhotos);
  const availableUrls = unavailable ? [...profileUrls, ...normalizePhotoValues(fallbackPhotos)] : profileUrls;
  return { photos: mergeProfilePhotoUrls(userId, availableUrls, storageUrls), unavailable };
};

// ---------------------------------------------------------------------------
// matchingCards — урізана картка під стрічку матчингу
//
// Читач стрічки більше не тягне повні анкети: він бере цей вузол. Писач тримає
// його в актуальному стані на кожному збереженні анкети адміном, а разова
// індексація з AddNewProfile добудовує його для анкет, які ще жодного разу не
// зберігали після появи цієї проєкції.
// ---------------------------------------------------------------------------

// Стеля вікна пагінації урізаних карток. Вище її не піднімають: якщо стільки
// карток ділять одну дату `lastLogin2`, проблема в даних, а не в розмірі вікна.
const MATCHING_CARDS_PAGE_WINDOW_CAP = 512;

// У скільки разів перше вікно ширше за порцію.
//
// Запас потрібен через збіг дат: `lastLogin2` — це день, тож курсор регулярно
// стоїть усередині групи карток з тією самою датою, і вікно рівно на
// `limit + 1` після відсікання за парою (дата, id) лишало менше, ніж треба.
// Без запасу кожна зі 120 сторінок поспіль ішла на друге коло.
//
// Четверний запас закладався тоді, коли вікно наполовину складалося з карток,
// які однаково не показуються. Тепер в індексі стрічки лежать лише показані,
// і запас можна міряти самим збігом дат: на живих даних 277 показаних карток
// розкидані по 219 датах, найбільша група однією датою — 4, найгірший випадок
// «група + порція» — 10 карток. Подвійний запас це покриває, а подвоєння вікна
// лишається запасним ходом на випадок, якого замір не бачив.
//
// Подвійний запас змінено на сталий: найбільша група однією датою — 4, тож
// вісім карток понад порцію покривають курсор усередині групи з запасом, а
// подвоєння вікна лишається запасним ходом.
const MATCHING_CARDS_CURSOR_DATE_SLACK = 8;

const buildMatchingCardRef = userId => ref2(database, `${MATCHING_CARDS_ROOT}/${userId}`);

const readMatchingCardRaw = async userId => {
  const snapshot = await get(buildMatchingCardRef(userId));
  const raw = snapshot.exists() ? snapshot.val() : null;
  // Картку щойно прочитано з бази — її стан стрічці перепитувати нема чого.
  if (raw) primeMatchingFeedState(userId, raw);
  return raw;
};

/**
 * Аватар для проєкції.
 *
 * Дешевий шлях — поле `photos` анкети. Дорогий — рекурсивний лістинг
 * `avatar/{userId}` у Storage, і саме його стрічка робила на кожній картці при
 * кожному відкритті сторінки. Тут він робиться щонайбільше раз на збереження
 * анкети, а результат лягає в базу, тож переглядач не платить за нього ніколи.
 */
const resolveMatchingCardAvatar = async (userId, data, { includeStorage = true } = {}) => {
  const fromProfile = resolveMatchingCardAvatarFromProfile(data);
  if (fromProfile) return fromProfile;
  if (!includeStorage) return '';
  try {
    const storageUrls = await getUserStorageAvatarPhotos(userId);
    const usable = filterOutMedicationPhotos(storageUrls, userId).map(convertDriveLinkToImage).filter(Boolean);
    return usable[0] || '';
  } catch (error) {
    // Аватар — не привід завалити збереження анкети.
    console.warn('[matchingCards] не вдалося зчитати аватар зі Storage', { userId, error });
    return '';
  }
};

/**
 * Версія програм у картці (`programsAt`), коли її треба змінити разом з
 * анкетою: `null` — зняти, число — повернути, `undefined` — не чіпати.
 *
 * Пише версію свій писач (`saveCardPrograms`), і збереження анкети її не
 * чіпає — окрім схованої ролі. Програми належать ролі (організації, а без неї
 * — батькам, `resolveProgramsOwnerRole`), і сховану анкету картка не несе
 * разом з її програмами (`isProgramsOwnerRoleHidden`): агенція, яка сховала
 * агентську анкету й лишила анкету батьків, далі показувала б свої програми,
 * тільки вже під батьками. Тож збереження, яке роль ховає, версію знімає, а
 * збереження, після якого роль знову в картці, повертає її з вузла програм.
 *
 * Вузол програм читається, лише коли версії в картці немає: щойно роль
 * повернулась у картку — завжди, а інакше щонайбільше раз на вкладку для
 * картки (на випадок, коли повернути не вдалось), бо програм у більшості
 * карток немає зовсім.
 *
 * Запис, що в цей час пише сам писач програм, тут не відкочується: під
 * схованою роллю він версії й не ставить (`advertise: false`), а повертається
 * версія транзакцією й лише туди, де її немає (`syncMatchingCardIndex`): між
 * читанням вузла програм і записом писач міг поставити новішу, і перебита
 * старішою вона тримала б читачів на застарілій копії до наступної правки.
 */
const programsVersionCheckedIds = new Set();

const readProgramsVersion = async id => {
  const snapshot = await get(ref2(database, `multiData/programs/${id}/updatedAt`));
  const at = Number(snapshot.exists() ? snapshot.val() : 0);
  return Number.isFinite(at) && at > 0 ? at : 0;
};

const resolveProgramsVersionPatch = async (id, data, existing) => {
  const roles = listProfileRoles(data);
  const owner = resolveProgramsOwnerRole(roles);
  if (!owner || !existing) return undefined;
  const hasVersion = Number(existing[MATCHING_CARD_PROGRAMS_AT_FIELD]) > 0;
  if (isProgramsOwnerRoleHidden(roles, parseHiddenRoles(data?.hiddenRoles))) {
    programsVersionCheckedIds.delete(id);
    return hasVersion ? null : undefined;
  }
  if (hasVersion) return undefined;
  const ownerReturned = !listProfileRoles(existing).includes(owner);
  if (!ownerReturned && programsVersionCheckedIds.has(id)) return undefined;
  try {
    const at = await readProgramsVersion(id);
    programsVersionCheckedIds.add(id);
    return at || undefined;
  } catch (error) {
    console.warn('[matchingCards] не вдалося прочитати версію програм картки', { userId: id, error });
    return undefined;
  }
};

/**
 * Приводить `matchingCards/{userId}` у відповідність до анкети.
 *
 * Викликається поруч із `syncUserSearchKeyIndex` — там, де анкету вже зберегли,
 * і там, де вже відомі і попередні, і нові дані. Коли жодне поле стрічки не
 * змінилось, запис не робиться взагалі: правка коментаря чи контакту не має
 * коштувати ще одного запису в базу.
 */
export const syncMatchingCardIndex = async (userId, nextData = {}, options = {}) => {
  const id = String(userId || '').trim();
  if (!id) return null;

  const hasProfileData = Boolean(nextData) && typeof nextData === 'object' && Object.keys(nextData).length > 0;
  if (!hasProfileData) return null;

  try {
    const existing = options.existingCard !== undefined ? options.existingCard : await readMatchingCardRaw(id);
    if (options.onlyIfMissing && existing) return existing;
    const knownAvatar = typeof options.avatar === 'string'
      ? options.avatar
      : await resolveMatchingCardAvatar(id, nextData, { includeStorage: options.includeStorageAvatar !== false });

    // Попередня картка тут не лише для порівняння: за нею проєкція відрізняє
    // зняття публікації (ключ у картці був) від анкети, якої ніколи не
    // публікували (ключа не було). Різниця видима в пошуку: сховану він не
    // показує, неопубліковану показує.
    const projection = buildMatchingCardProjection(id, nextData, {
      avatar: knownAvatar,
      existingCard: existing,
    });
    if (!projection) return null;

    // Поле, значення якого проєкція не змогла прочитати, зникає без сліду:
    // ключа в картці просто немає, а помилки не було. Для `name` це означало
    // «зберіг — і не зберіглось», бо іншого вузла в нього немає. Тепер таке
    // видно хоча б у консолі — мовчазна втрата поля коштувала днів пошуку.
    const droppedFields = listDroppedProjectionFields(nextData, projection);
    if (droppedFields.length) {
      console.warn('[matchingCards] поля анкети не потрапили в картку', { userId: id, fields: droppedFields });
    }

    const programsVersionPatch = await resolveProgramsVersionPatch(id, nextData, existing);
    const restoreProgramsVersion = async () => {
      if (!(programsVersionPatch > 0)) return;
      try {
        const result = await runTransaction(
          ref2(database, `${MATCHING_CARDS_ROOT}/${id}/${MATCHING_CARD_PROGRAMS_AT_FIELD}`),
          current => (Number(current) > 0 ? undefined : programsVersionPatch),
        );
        const at = Number(result?.snapshot?.val?.());
        if (Number.isFinite(at) && at > 0) projection[MATCHING_CARD_PROGRAMS_AT_FIELD] = at;
      } catch (error) {
        console.warn('[matchingCards] не вдалося повернути версію програм картки', { userId: id, error });
      }
    };

    // Версія анкети (`rev`) — після запису вузлів: прочитана раніше за
    // вузли, вона дала б читачеві покласти в кеш старе тіло з новою версією.
    // Ставить її сервер (`serverTimestamp`), а не годинник браузера.
    const bumpRevision = options.bumpRevision === true;
    if (existing && areMatchingCardProjectionsEqual(existing, projection)) {
      if (bumpRevision) await update(buildMatchingCardRef(id), { [MATCHING_CARD_REVISION_FIELD]: serverTimestamp() });
      await restoreProgramsVersion();
      return projection;
    }

    // Programs are owned by saveCardPrograms and may change after the read
    // above. A field-level patch never writes programsAt on its own, so a
    // concurrent program save cannot be rolled back by this profile save;
    // the one exception is a hidden owner role (`resolveProgramsVersionPatch`).
    // `hasPublicReview` — так само: ним володіють відгуки й тригер функцій
    // `syncPublicReviewFlag`, а правило вимагає, щоб він збігався з
    // `comments/{id}`. Поки тригер не перерахував прапорець після видалення
    // відгуку (секунди, а коли функція впала — довше), перенесене звідси
    // `true` відкидало б усю перебудову картки.
    const independentlyOwnedFields = new Set([
      MATCHING_CARD_PROGRAMS_AT_FIELD,
      MATCHING_CARD_REVISION_FIELD,
      MATCHING_CARD_REVIEW_FLAG_FIELD,
      // Мітку зміни відгуків пише лише тригер функцій.
      MATCHING_CARD_REVIEWS_AT_FIELD,
    ]);
    const projectionPatch = { ...projection };
    independentlyOwnedFields.forEach(field => { delete projectionPatch[field]; });
    Object.keys(existing || {}).forEach(field => {
      if (!(field in projection) && !independentlyOwnedFields.has(field)) projectionPatch[field] = null;
    });
    if (programsVersionPatch === null) projectionPatch[MATCHING_CARD_PROGRAMS_AT_FIELD] = null;
    if (bumpRevision) projectionPatch[MATCHING_CARD_REVISION_FIELD] = serverTimestamp();

    // Правила `matchingCards` закриті переліком полів (`$other: false`). Тут
    // стояв повтор запису без нових полів (`programsAt`, `seekingRole` з
    // агенцією, `blood`, `audience`…), поки правила викочувались руками й
    // відкидали картку з ними цілком. З 09.11 правила викочує CI разом з
    // кодом, тож відмова — справжня помилка, і картку без полів, які людина
    // щойно заповнила, тихо не пишемо: її ловить `catch` нижче.
    if (options.onlyIfMissing) {
      const insertion = await runTransaction(
        buildMatchingCardRef(id),
        current => (current ? undefined : projectionPatch),
        { applyLocally: false },
      );
      return insertion.committed ? projection : insertion.snapshot.val();
    }

    await update(buildMatchingCardRef(id), projectionPatch);
    await restoreProgramsVersion();
    return projection;
  } catch (error) {
    console.error('[matchingCards] не вдалося оновити урізану картку', { userId: id, error });
    return null;
  }
};

/**
 * Щоденний запис дати входу — точково, без перебудови картки з анкети.
 *
 * Дата входу — це й ключ стрічки: опублікована анкета бере `feedDate` з
 * `lastLogin2` (`resolveFeedDate`), тож вхід піднімає її вгору. Запис ішов
 * загальним писачем (`updateDataInRealtimeDB`), а той після кожного запису
 * перечитує анкету з усіх вузлів і картку, щоб зібрати проєкцію заново, —
 * ~9 читань на кожного активного читача щодня заради одного поля. Тепер:
 * дата лягає в `profileTechnical`, картка читається одна, і коли вона в
 * стрічці — переставляється сам `feedDate`. Сховану, «лише для вподобаних» чи
 * неопубліковану вхід не міняє, як не міняла й перебудова. Картки немає
 * зовсім — тоді, як і раніше, повний писач: він її й заведе.
 */
// `extraFields` — те, що разом із датою пише вхід поштою (`persistAccountProfile`):
// згода з умовами й та сама пошта. Жодне з них картку стрічки не міняє, тож і
// перебудовувати її з пʼяти вузлів заради них нема чого.
export const recordDailyLogin = async (userId, todayDash, extraFields = {}) => {
  const id = String(userId || '').trim();
  const date = normalizeFeedDateValue(todayDash);
  if (!id || !date) return;
  const extra = extraFields && typeof extraFields === 'object' ? extraFields : {};
  const card = await readMatchingCardRaw(id);
  if (!card) {
    await updateDataInRealtimeDB(id, { ...extra, lastLogin2: date }, 'update', { revisionNeutral: true });
    return;
  }
  const written = await fanOutProfileNodes(id, { ...extra, lastLogin2: date });
  if (!written) throwProfileWriteFailure(id, 'дата входу');
  if (!normalizeFeedDateValue(card[MATCHING_CARD_FEED_FIELD])) return;
  // Дата переставляється транзакцією й лише поверх дати. Між читанням картки
  // вище й цим записом людина могла сховати анкету (`feedDate: false`) чи
  // ввімкнути «лише для вподобаних»: безумовний запис повернув би її в
  // стрічку, а з нею — деталі й контакти під правилами бази. Черги
  // `refreshMatchingCardAfterProfileWrite`, яка впорядковувала цей запис зі
  // збереженням анкети, тут немає — тож рішення бере значення на сервері.
  //
  // `null` у першому виклику — це ще не сервер, а локальна копія вузла, якого
  // ніхто не слухає. Перерваний на ньому, запис до сервера не дійшов би
  // зовсім. Тому на `null` повертається `null`: на справді порожньому вузлі
  // це нічого не міняє, а на заповненому сервер відхилить запис і покличе
  // транзакцію ще раз — уже зі справжнім значенням.
  const result = await runTransaction(
    ref2(database, `${MATCHING_CARDS_ROOT}/${id}/${MATCHING_CARD_FEED_FIELD}`),
    current => {
      if (current === null || current === undefined) return null;
      const currentDate = normalizeFeedDateValue(current);
      return currentDate && currentDate < date ? date : undefined;
    },
  );
  if (result?.committed && result.snapshot?.val?.() === date) {
    primeMatchingFeedState(id, { ...card, [MATCHING_CARD_FEED_FIELD]: date });
  }
};

/**
 * Нова версія анкети (`rev`, час сервера) для запису, що пише картку стрічки
 * напряму, повз `syncMatchingCardIndex` (порівняння дублікатів). Кличеться
 * після запису поля в картку — отже картка вже є.
 */
export const bumpProfileRevision = async userId => {
  const id = String(userId || '').trim();
  if (!id) return;
  try {
    await update(buildMatchingCardRef(id), { [MATCHING_CARD_REVISION_FIELD]: serverTimestamp() });
  } catch (error) {
    console.warn('[matchingCards] не вдалося поставити версію анкети', { userId: id, error });
  }
};

/** Знімає картку зі стрічки разом з видаленням анкети. */
export const removeMatchingCardIndex = async userId => {
  const id = String(userId || '').trim();
  if (!id) return;
  try {
    await remove(buildMatchingCardRef(id));
  } catch (error) {
    console.error('[matchingCards] не вдалося видалити урізану картку', { userId: id, error });
  }
};

/**
 * Одноразовий дозапис `hasPublicReview` карткам, чиї відгуки вже лежать у базі.
 *
 * Прапорець виставляють самі писачі коментарів — `addPublicProfileComment` і
 * сусіди, — але лише на **нове** створення чи зняття. Відгук, який уже лежав у
 * `comments/{id}` до появи цього поля, ніхто не писав заново, тож картка про
 * нього мовчить: рядок стрічки не показує вже написаний відгук, доки хтось не
 * торкнеться цього коментаря знову. Ця функція наздоганяє різницю один раз —
 * той самий прийом, що й у `backfillProfileDraftOwners`.
 *
 * Повертає **звіт**, а не число. Число тут уже збрехало: будь-яка відмова
 * читання давала `0`, а тост читав нуль як «усі картки вже мають прапорець» —
 * тобто прогін, який не записав нічого, звітував про повний успіх, і в
 * `matchingCards` не лежало жодного прапорця на двісті карток з відгуками.
 * Звіт розводить «нема чого писати» і «не вдалося» і називає причину та
 * картки — його показує `describePublicReviewFlagBackfill`.
 */
const describeBackfillError = (error, node) => ({
  ...(node ? { node } : {}),
  message: error?.message || String(error),
  permissionDenied: isSearchIdPermissionDenied(error),
});

// Вузли, будь-який з яких каже «анкета ще жива» — навіть без картки стрічки.
// Чернетка картки не має зовсім, а тримає свій id через мапу авторів.
const ORPHAN_COMMENT_LIVENESS_PATHS = [
  PROFILE_NODES.profileDetails,
  PROFILE_NODES.profileContacts,
  PROFILE_NODES.profileWorkflow,
  PROFILE_NODES.profileTechnical,
  PROFILE_MUTATION_OWNERS_NODE,
];

const normalizeOrphanCommentText = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Частка тексту сироти, яку мусить покрити спільний початок з копією. Правка
// після злиття чіпає хвіст (обрізаний рядок, сміття розпізнавання), а схожі
// відгуки одного автора сходяться лише першими словами («отказалась после
// обследования…» — 30 знаків із сотні).
const ORPHAN_COPY_MIN_PREFIX_SHARE = 0.8;

export const isEditedCopyOfOrphanComment = (orphan, candidate) => {
  if (!orphan || !candidate) return false;
  if (!orphan.authorId || orphan.authorId !== candidate.authorId) return false;
  if (typeof orphan.createdAt !== 'number' || orphan.createdAt !== candidate.createdAt) return false;
  const a = normalizeOrphanCommentText(orphan.text);
  const b = normalizeOrphanCommentText(candidate.text);
  if (!a || !b) return false;
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  return prefix / a.length >= ORPHAN_COPY_MIN_PREFIX_SHARE;
};

// Відмова Storage має свій код (`storage/unauthorized`), відмова бази — свій;
// звіт разових робіт називає обидві однаково: правил чи прав бракує.
const isStorageOrDatabaseDenied = error => String(error?.code || '') === 'storage/unauthorized'
  || isSearchIdPermissionDenied(error);
const describePhotoBackfillError = (error, path) => ({
  ...(path ? { path } : {}),
  message: error?.message || String(error),
  permissionDenied: isStorageOrDatabaseDenied(error),
});

/**
 * Разова дописка річного кешу браузера всім фото анкет у Storage.
 *
 * Нові фото кладуться з `AVATAR_CACHE_CONTROL`, а старим його дописує лише сама
 * власниця, відкривши «Мій профіль» (`ensureOwnAvatarCacheControl`). Решта
 * файлів віддавалась з `private, max-age=0`, і стрічка після кожного
 * перезавантаження качала ті самі фото заново — 5,7 МБ на 33 знімки на
 * тестовому акаунті. Писати метадані чужих файлів правила Storage дають лише
 * повним адмінам, тож це робота панелі індексації, а не стрічки. Імена файлів
 * унікальні й не перезаписуються, тож рік кешу нічого не застарює.
 */
export const backfillAvatarCacheControl = async ({ onProgress } = {}) => {
  const report = { folders: 0, files: 0, updated: 0, failed: [], listError: null, aborted: false };
  let folders;
  try {
    folders = (await listAll(ref(storage, 'avatar'))).prefixes;
  } catch (error) {
    report.listError = describePhotoBackfillError(error, 'avatar');
    return report;
  }
  report.folders = folders.length;
  let done = 0;
  await mapWithConcurrency(folders, 4, async folder => {
    if (report.aborted) return;
    try {
      const items = await collectUserStorageAvatarItems(folder.name);
      report.files += items.length;
      await mapWithConcurrency(items, 4, async item => {
        if (report.aborted) return;
        try {
          await updateMetadata(item, { cacheControl: AVATAR_CACHE_CONTROL });
          report.updated += 1;
        } catch (error) {
          const failure = describePhotoBackfillError(error, item.fullPath);
          report.failed.push(failure);
          // Без права запису впаде кожен файл — тисяча однакових відмов
          // нічого не додасть до першої.
          if (failure.permissionDenied) report.aborted = true;
        }
      });
    } catch (error) {
      report.failed.push(describePhotoBackfillError(error, folder.fullPath));
    }
    done += 1;
    if (onProgress) onProgress({ done, total: folders.length });
  });
  return report;
};

// Байти фото: `getBytes`, а де він падає на CORS — звичайний GET за адресою
// (той самий запасний шлях, що й у `getStorageFileDataUrl`). GET — лише за
// адресою файлу нашого бакета: адресу пише власниця картки, і браузер адміна
// не мусить ходити туди, куди вона скаже.
const readStoragePhotoBlob = async (path, url) => {
  let bytes;
  try {
    bytes = await getBytes(ref(storage, path));
  } catch (bytesError) {
    if (storagePathFromDownloadUrl(url) !== path) throw bytesError;
    bytes = await fetchStorageFileBytes(url, bytesError);
  }
  const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return new Blob([byteArray], { type: getStorageContentTypeFromBytes(byteArray) || 'image/jpeg' });
};

/**
 * Разова побудова мініатюр головних фото карток стрічки (`utils/photoThumbs`).
 *
 * Нове фото отримує мініатюру на завантаженні (`uploadAvatarWithThumb`), а
 * картки, чиє головне фото лежить давно, — тут: оригінал читається один раз,
 * зменшується в браузері адміна, кладеться поруч і стає `avatar` картки. Мапа
 * `photoThumbs` в анкеті пишеться тим самим записом, інакше перша ж
 * перебудова картки з анкети повернула б їй оригінал.
 */
// Адреса в `avatar` — дані власниці картки, а робота пише правами адміна.
// Поки шлях брався з адреси як є, картка з адресою чужого фото
// (`avatar/{інший uid}/…`) отримувала б мініатюру того фото в чужій теці й
// свіжу адресу на неї у свій `avatar` — тобто адмін видав би їй чуже фото.
// Тож кандидат — лише фото з власної теки картки й лише з бакета проєкту.
const resolveOwnFeedAvatarPath = (id, avatar) => {
  const path = storagePathFromDownloadUrl(avatar);
  return path && path.startsWith(`avatar/${id}/`) && buildPhotoThumbPath(path) ? path : '';
};

// Адреса поза Storage проєкту (Google Drive у карток імпорту `AB…`) — це не
// «чужа тека»: перший звіт клав обидва випадки в одне число, і 310 фото з
// Drive читались як 310 спроб видати картці чуже фото.
const describeExternalAvatarHost = avatar => {
  try {
    return new URL(String(avatar || '')).hostname || 'не адреса';
  } catch {
    return 'не адреса';
  }
};

// Анкета, що посилається на файл, якого в Storage вже немає, — не збій роботи,
// а биті дані: такій картці стрічка показує порожнє фото. Тому вона йде в звіт
// окремим переліком з id. `getBytes` на зниклий файл відповідає
// `object-not-found` не завжди: де він падає на CORS, запасний GET отримує 403
// (токен адреси без файлу не перевіряється), тож питаємо метадані.
const isStoragePhotoMissing = async (path, error) => {
  if (error?.code === 'storage/object-not-found') return true;
  try {
    await getMetadata(ref(storage, path));
    return false;
  } catch (metadataError) {
    return metadataError?.code === 'storage/object-not-found';
  }
};

export const backfillFeedPhotoThumbs = async ({ onProgress } = {}) => {
  const report = {
    cards: 0,
    candidates: 0,
    written: [],
    already: 0,
    external: 0,
    externalHosts: {},
    foreign: 0,
    missing: [],
    failed: [],
    readError: null,
    aborted: false,
  };
  let cards;
  try {
    const snapshot = await get(ref2(database, MATCHING_CARDS_ROOT));
    cards = snapshot.exists() ? snapshot.val() || {} : {};
  } catch (error) {
    report.readError = describePhotoBackfillError(error, MATCHING_CARDS_ROOT);
    return report;
  }
  const entries = Object.entries(cards);
  report.cards = entries.length;
  const candidates = entries.filter(([id, card]) => {
    const avatar = typeof card?.avatar === 'string' ? card.avatar : '';
    if (!avatar) return false;
    if (isPhotoThumbUrl(avatar)) {
      report.already += 1;
      return false;
    }
    if (resolveOwnFeedAvatarPath(id, avatar)) return true;
    if (storagePathFromDownloadUrl(avatar)) {
      report.foreign += 1;
    } else {
      const host = describeExternalAvatarHost(avatar);
      report.external += 1;
      report.externalHosts[host] = (report.externalHosts[host] || 0) + 1;
    }
    return false;
  });
  report.candidates = candidates.length;
  let done = 0;
  await mapWithConcurrency(candidates, 3, async ([id, card]) => {
    if (report.aborted) return;
    const path = resolveOwnFeedAvatarPath(id, card.avatar);
    try {
      const thumbUrl = await uploadPhotoThumb(path, await readStoragePhotoBlob(path, card.avatar));
      await update(ref2(database), {
        [`${PROFILE_NODES.profileDetails}/${id}/photoThumbs/${buildPhotoThumbKey(card.avatar)}`]: thumbUrl,
        [`${MATCHING_CARDS_ROOT}/${id}/avatar`]: thumbUrl,
      });
      report.written.push(id);
    } catch (error) {
      if (await isStoragePhotoMissing(path, error)) {
        report.missing.push({ id, path });
      } else {
        const failure = { id, ...describePhotoBackfillError(error, path) };
        report.failed.push(failure);
        if (failure.permissionDenied) report.aborted = true;
      }
    }
    done += 1;
    if (onProgress) onProgress({ done, total: candidates.length });
  });
  return report;
};

/**
 * Разова дописка повної групи крові опублікованим карткам.
 *
 * `blood` у картці зʼявляється сам на кожному збереженні анкети
 * (`buildMatchingCardProjection`), але картки, опубліковані раніше, лишились з
 * самим резусом — і рядок стрічки казав їм «Rh+». Ця робота наздоганяє різницю
 * один раз. Бере лише опубліковані: неопублікованій картці повної групи не
 * належить (межа приватності), і правило бази таку відхиляє. Опублікованих
 * сотні, а не десятки тисяч, тож анкета читається точково — `profileDetails/{id}/blood`.
 *
 * Пише поштучно: одна відмова (картка без вузлів анкети, `$uid.validate`) не
 * валить решту. Повертає звіт; відмову в правах він називає окремо, бо до
 * ручного викочування правил кожен запис упаде саме на ній.
 */
export const backfillMatchingCardBlood = async () => {
  const report = { readError: null, published: 0, written: [], unchanged: 0, noBlood: 0, failed: [] };

  let cards = {};
  try {
    const snapshot = await get(query(
      ref2(database, MATCHING_CARDS_ROOT),
      orderByChild(MATCHING_CARD_ORDER_FIELD),
      startAt(''),
    ));
    cards = snapshot.exists() ? snapshot.val() || {} : {};
  } catch (error) {
    report.readError = describeBackfillError(error, MATCHING_CARDS_ROOT);
    return report;
  }

  const published = Object.entries(cards).filter(([, card]) => typeof card?.[MATCHING_CARD_ORDER_FIELD] === 'string');
  report.published = published.length;

  await mapWithConcurrency(published, MATCHING_CARDS_AVATAR_CONCURRENCY, async ([id, card]) => {
    try {
      const snapshot = await get(ref2(database, `${PROFILE_NODES.profileDetails}/${id}/blood`));
      const blood = resolveCardBlood(snapshot.exists() ? snapshot.val() : undefined, card[MATCHING_CARD_ORDER_FIELD]);
      if (blood === undefined) {
        report.noBlood += 1;
        return;
      }
      if (JSON.stringify(card.blood ?? null) === JSON.stringify(blood)) {
        report.unchanged += 1;
        return;
      }
      await set(ref2(database, `${MATCHING_CARDS_ROOT}/${id}/blood`), blood);
      report.written.push(id);
    } catch (error) {
      report.failed.push({ id, ...describeBackfillError(error) });
    }
  });

  return report;
};

/**
 * Крок прогону «Публічні коментарі»: відгуки під картками, яких уже немає.
 *
 * Видалення картки довго не чіпало `comments/{id}`, а порівняння дублікатів
 * **копіює** відгук на картку, яку лишають, — тож після злиття оригінал висів
 * під id видаленого дубля. Знімається лише той відгук, чий текст лежить під
 * **живою** карткою (є в `matchingCards`): тоді він не пропадає, а лишається
 * там, куди його перенесли. Відгук без копії лишається на місці й іде у звіт —
 * інакше прибирання загубило б єдиний запис.
 *
 * Копію впізнає або той самий текст, або **виправлений** текст
 * (`isEditedCopyOfOrphanComment`): після злиття копію правлять — так сміття
 * розпізнавання «До ЛИШ о» у відгуку `TG0067` стало «долго», — і звірка за
 * текстом вважала б оригінал єдиним записом назавжди. Самих лише автора й
 * `createdAt` для цього мало: перенос TG-нотаток ставив одну мітку цілій партії,
 * і в одного автора вона стоїть на вісьмох різних відгуках про різних людей.
 * Тож до них додано спільний початок тексту, що покриває більшу частину
 * оригіналу. Так само лишається все під id,
 * у якого є хоч один вузол анкети чи чернетка: відсутня картка стрічки ще не
 * означає видалену анкету, а перевірку, яка впала, за «немає» не вважаємо.
 */
const purgeOrphanedPublicComments = async (commentsByProfile, cards, orphanIds, report) => {
  if (!orphanIds.length) return;
  const liveProfilesByText = new Map();
  const liveComments = [];
  Object.entries(commentsByProfile).forEach(([profileId, comments]) => {
    if (!cards[profileId] || !comments || typeof comments !== 'object') return;
    Object.values(comments).forEach(comment => {
      const key = normalizeOrphanCommentText(comment?.text);
      if (key) liveProfilesByText.set(key, profileId);
      liveComments.push({ profileId, comment });
    });
  });
  const findLivingCopy = comment => liveProfilesByText.get(normalizeOrphanCommentText(comment?.text))
    || liveComments.find(entry => isEditedCopyOfOrphanComment(comment, entry.comment))?.profileId;

  for (const profileId of orphanIds) {
    // eslint-disable-next-line no-await-in-loop
    const liveness = await Promise.allSettled(ORPHAN_COMMENT_LIVENESS_PATHS.map(path => (
      get(ref2(database, `${path}/${profileId}`))
    )));
    if (liveness.some(result => result.status === 'rejected')) {
      report.orphansKept.push({ profileId, reason: 'checkFailed' });
      continue;
    }
    if (liveness.some(result => result.value.exists())) {
      report.orphansKept.push({ profileId, reason: 'profileExists' });
      continue;
    }

    const updates = {};
    const movedTo = new Set();
    let withoutCopy = 0;
    Object.entries(commentsByProfile[profileId] || {}).forEach(([commentId, comment]) => {
      const livingProfileId = findLivingCopy(comment);
      if (!livingProfileId) {
        withoutCopy += 1;
        return;
      }
      updates[`${profileId}/${commentId}`] = null;
      movedTo.add(livingProfileId);
    });
    if (withoutCopy) report.orphansKept.push({ profileId, reason: 'noCopy', count: withoutCopy });
    const count = Object.keys(updates).length;
    if (!count) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      await update(ref2(database, PUBLIC_COMMENTS_ROOT_PATH), updates);
      report.orphansRemoved.push({ profileId, count, movedTo: [...movedTo] });
    } catch (error) {
      report.orphansFailed.push({ profileId, ...describeBackfillError(error) });
    }
  }
};

export const backfillMatchingCardPublicReviewFlags = async () => {
  const report = {
    readError: null,
    profilesWithComments: 0,
    alreadyFlagged: 0,
    missingCardIds: [],
    written: [],
    failed: [],
    batchError: null,
    orphansRemoved: [],
    orphansKept: [],
    orphansFailed: [],
  };

  let commentsByProfile = null;
  try {
    const snapshot = await get(ref2(database, PUBLIC_COMMENTS_ROOT_PATH));
    commentsByProfile = snapshot.exists() ? snapshot.val() : null;
  } catch (error) {
    console.warn('[matchingCards] відгуки не прочитано, прапорець не дописано', error);
    report.readError = describeBackfillError(error, PUBLIC_COMMENTS_ROOT_PATH);
    return report;
  }
  if (!commentsByProfile) return report;

  // Без карток прогін не пише нічого: «навмання» тут означало б мовчки
  // пропустити всі картки (`!cards[profileId]`) і відзвітувати нулем.
  let cards = {};
  try {
    const snapshot = await get(ref2(database, MATCHING_CARDS_ROOT));
    cards = snapshot.exists() ? snapshot.val() || {} : {};
  } catch (error) {
    console.warn('[matchingCards] картки стрічки не прочитано, прапорець не дописано', error);
    report.readError = describeBackfillError(error, MATCHING_CARDS_ROOT);
    return report;
  }

  const candidates = [];
  Object.entries(commentsByProfile).forEach(([profileId, comments]) => {
    if (!profileId || !comments || typeof comments !== 'object' || !Object.keys(comments).length) return;
    report.profilesWithComments += 1;
    // Картки без проєкції нема куди дописувати: писач коментаря створить її
    // сам, тим самим атомарним записом, щойно про неї напишуть знову.
    if (!cards[profileId]) {
      report.missingCardIds.push(profileId);
      return;
    }
    if (cards[profileId][MATCHING_CARD_REVIEW_FLAG_FIELD] === true) {
      report.alreadyFlagged += 1;
      return;
    }
    candidates.push(profileId);
  });

  await purgeOrphanedPublicComments(commentsByProfile, cards, report.missingCardIds, report);

  if (!candidates.length) return report;
  const updates = candidates.reduce((acc, profileId) => {
    acc[`${profileId}/${MATCHING_CARD_REVIEW_FLAG_FIELD}`] = true;
    return acc;
  }, {});
  try {
    await update(ref2(database, MATCHING_CARDS_ROOT), updates);
    report.written = candidates;
    return report;
  } catch (error) {
    // Багатошляховий запис атомарний: одна картка, яку правило відхилило
    // (`$uid.validate` — картка без жодного вузла анкети), валила весь прогін.
    // Дописуємо поштучно, щоб решта карток таки отримала прапорець.
    console.warn('[matchingCards] пакетний запис прапорця відхилено, пишемо поштучно', error);
    report.batchError = describeBackfillError(error);
  }
  const results = await Promise.allSettled(
    candidates.map(profileId => set(
      ref2(database, `${MATCHING_CARDS_ROOT}/${profileId}/${MATCHING_CARD_REVIEW_FLAG_FIELD}`),
      true,
    )),
  );
  results.forEach((result, index) => {
    const profileId = candidates[index];
    if (result.status === 'fulfilled') {
      report.written.push(profileId);
      return;
    }
    report.failed.push({ profileId, ...describeBackfillError(result.reason) });
  });
  if (report.failed.length) {
    console.warn('[matchingCards] прапорець відгуків не дописано карткам', report.failed);
  }
  return report;
};

/**
 * Сторінка стрічки — один запит.
 *
 * Замість `limitToLast` по колекції `users` з повними анкетами (і циклу
 * подвоєння ліміту, який перечитував той самий зріз з нуля) тут звичайна
 * пагінація по курсору: `endAt(курсор)` + `limitToLast(limit + 1)` по вузлу,
 * де одна картка важить сотні байтів, а не кілобайти.
 */
const fetchMatchingCardsPageUncoalesced = async ({ limit = 10, cursor = null } = {}) => {
  const safeLimit = Math.max(1, Number(limit) || 1);
  const cardsRef = ref2(database, MATCHING_CARDS_ROOT);
  // Індекс стрічки містить лише показані картки колекції `users`, тож сторінка
  // приходить щільною і вже своєю: і фільтр показу, і розділення колекцій
  // відпрацювали в базі, а не в браузері.
  const orderField = MATCHING_CARD_ORDER_FIELD;
  const today = new Date().toISOString().split('T')[0];
  const upperBound = today;
  const normalizedCursor = cursor && typeof cursor === 'object'
    ? { date: String(cursor.date || ''), userId: String(cursor.userId || '') }
    : { date: String(cursor || ''), userId: '' };

  // +1 щоб дізнатись про наявність наступної сторінки, не роблячи другий запит.
  const fetchLimit = safeLimit + 1;

  // Перше вікно береться із запасом на збіг дат.
  //
  // `lastLogin2` — це день, тож курсор майже завжди стоїть усередині групи
  // карток з тією самою датою. Вікно рівно на `limit + 1` після відсікання за
  // парою (дата, id) лишало менше, ніж треба, вікно подвоювалось — і кожна
  // сторінка коштувала два запити замість одного. Запас дешевший за зайвий
  // круг: картка важить сотні байтів, а круг — це ще й затримка.
  //
  // Без курсора збігу дат немає взагалі — перша сторінка стрічки починається
  // з найсвіжішої картки, і вікно рівно на порцію. З курсором запас — не
  // «вдвічі», а на одну групу однієї дати (`MATCHING_CARDS_CURSOR_DATE_SLACK`):
  // подвоєння на першій сторінці коштувало 154 картки замість 77.
  const firstWindow = Math.min(
    MATCHING_CARDS_PAGE_WINDOW_CAP,
    normalizedCursor.date ? fetchLimit + MATCHING_CARDS_CURSOR_DATE_SLACK : fetchLimit,
  );

  // `lastLogin2` — це дата з точністю до дня, тож курсор регулярно потрапляє в
  // групу карток з однаковою датою: `endAt` віддає їх усі, а відсікання за
  // парою (дата, id) лишає нуль нових. Тоді вікно розширюється — але, на
  // відміну від пагінації повних анкет, тут це дешево: картка важить сотні
  // байтів, і стеля стоїть на порядок нижче.
  let entries = [];
  let windowSize = firstWindow;

  while (windowSize <= MATCHING_CARDS_PAGE_WINDOW_CAP) {
    // Ключ стрічки і `lastLogin2` — обидва чисті дати, тож межа однакова для
    // будь-якого з них.
    const cursorBound = normalizedCursor.date || upperBound;
    // `startAt('')` excludes projections without `feedDate` and is part of the
    // database-rule contract: every signed-in viewer may scan published cards,
    // while unpublished projections remain unreadable as a collection.
    const cardsQuery = query(
      cardsRef,
      orderByChild(orderField),
      startAt(''),
      endAt(cursorBound),
      limitToLast(windowSize)
    );

    // eslint-disable-next-line no-await-in-loop
    const snapshot = await get(cardsQuery);
    if (!snapshot.exists()) return { users: [], lastKey: null, hasMore: false };

    const raw = snapshot.val() || {};
    const snapshotSize = Object.keys(raw).length;

    entries = Object.entries(raw).sort((a, b) => {
      const byDate = String(b[1]?.[MATCHING_CARD_ORDER_FIELD] || '').localeCompare(String(a[1]?.[MATCHING_CARD_ORDER_FIELD] || ''));
      return byDate !== 0 ? byDate : b[0].localeCompare(a[0]);
    });

    if (normalizedCursor.date) {
      entries = entries.filter(([id, card]) => {
        const date = String(card?.[MATCHING_CARD_ORDER_FIELD] || '');
        if (date < normalizedCursor.date) return true;
        if (date > normalizedCursor.date) return false;
        return normalizedCursor.userId ? id.localeCompare(normalizedCursor.userId) < 0 : false;
      });
    }

    // Досить карток, або вузол вичерпано — розширювати вікно нема сенсу.
    if (entries.length >= fetchLimit || snapshotSize < windowSize) break;
    windowSize *= 2;
  }

  const hasMore = entries.length > safeLimit;
  if (hasMore) entries = entries.slice(0, safeLimit);

  // Сторінка щойно з бази несе свіжий `feedDate` — перевірка стрічки перед
  // показом (`useFreshFeedStateGate`) за ці картки вдруге не платить.
  entries.forEach(([id, card]) => primeMatchingFeedState(id, card));
  const users = entries
    .map(([id, card]) => expandVerifiedMatchingCard(id, card))
    .filter(Boolean);
  const cursorOf = ([id, card]) => ({ date: String(card?.[MATCHING_CARD_ORDER_FIELD] || ''), userId: id });
  const lastEntry = entries[entries.length - 1];

  return {
    users,
    lastKey: lastEntry ? cursorOf(lastEntry) : null,
    hasMore,
    // Позиція кожної картки сторінки. Той, хто бере зі сторінки не все,
    // продовжує від останньої взятої, а не від кінця сторінки — інакше
    // невзяте губиться (`collectFilteredMatchingSourceCards`).
    cursorsByUserId: Object.fromEntries(entries.map(entry => [entry[0], cursorOf(entry)])),
  };
};

/**
 * Сторінки в польоті — щоб та сама сторінка не читалась двічі.
 *
 * `loadInitial` і `loadMore` стартують незалежно один від одного, і другий
 * встигає піти в базу раніше, ніж перший поклав курсор у стан. Тобто обидва
 * читають ту саму першу сторінку. Замір на прод-збірці: два запити по 33 КБ,
 * обидва з `cursor: null`, з різницею 62 мс — тобто другий стартував усередині
 * першого, який іде ~190 мс. Половина трафіку стрічки була цим дублем.
 *
 * Однаковий запит — це однакова відповідь, тож другий викликач чекає на
 * перший замість власного круга. Тримається лише політ: щойно запит
 * завершився, ключ прибирається, і наступне читання тієї самої сторінки знову
 * піде в базу. Кешу тут немає — застарілої сторічки теж.
 *
 * Сторінка віддається кожному викликачу власною копією масиву: картки в ній
 * і так не мутують (`decorateUser` розкладає кожну в новий обʼєкт), але
 * спільний масив — це запрошення до помилки, яку потім не знайти.
 */
const matchingCardsPageInFlight = new Map();
let matchingCardsPageInFlightEpoch = 0;

export const clearMatchingCardsPageInFlight = () => {
  matchingCardsPageInFlightEpoch += 1;
  matchingCardsPageInFlight.clear();
};

const buildMatchingCardsPageKey = ({ limit, cursor }) => {
  const normalized = cursor && typeof cursor === 'object'
    ? `${cursor.date || ''}|${cursor.userId || ''}`
    : `${cursor || ''}|`;
  return `${matchingCardsPageInFlightEpoch}|${limit}|${normalized}`;
};

export const fetchMatchingCardsPage = (options = {}) => {
  const key = buildMatchingCardsPageKey({
    limit: Math.max(1, Number(options.limit) || 1),
    cursor: options.cursor,
  });

  let pending = matchingCardsPageInFlight.get(key);
  if (!pending) {
    pending = fetchMatchingCardsPageUncoalesced(options).finally(() => {
      matchingCardsPageInFlight.delete(key);
    });
    matchingCardsPageInFlight.set(key, pending);
  }

  return pending.then(page => (
    page && Array.isArray(page.users) ? { ...page, users: [...page.users] } : page
  ));
};

/**
 * Сторінка адмінської стрічки за канонічним `profileTechnical/lastLogin`.
 *
 * Реєстрація одразу записує `lastLogin`, а кожний наступний вхід оновлює його.
 * Поле вже індексоване правилами RTDB, тому окремий `adminRecent` не потрібен.
 */
const fetchAdminLastLoginCardsPageUncoalesced = async ({ limit = 10, cursor = null } = {}) => {
  const safeLimit = Math.max(1, Number(limit) || 1);
  const normalizedCursor = cursor && typeof cursor === 'object' && cursor.date
    ? { date: String(cursor.date), userId: String(cursor.userId || '') }
    : null;
  const snapshot = await get(query(
    ref2(database, PROFILE_NODES.profileTechnical),
    orderByChild('lastLogin'),
    startAt(''),
    ...(normalizedCursor
      ? [normalizedCursor.userId ? endBefore(normalizedCursor.date, normalizedCursor.userId) : endBefore(normalizedCursor.date)]
      : []),
    // З курсором «не включно» сервер віддає на рядок менше за ліміт
    // (`readLimitForCursorPage`): без поправки друга повна сторінка адмінської
    // стрічки виглядала останньою.
    limitToLast(readLimitForCursorPage(safeLimit, Boolean(normalizedCursor))),
  ));
  const rows = [];
  snapshot.forEach(child => {
    const date = String(child.val()?.lastLogin || '');
    if (date) rows.push({ userId: child.key, date });
  });
  rows.reverse();
  const hasMore = rows.length > safeLimit;
  const pageRows = rows.slice(0, safeLimit);
  const ids = pageRows.map(row => row.userId);
  const { cards, missingIds } = ids.length ? await fetchMatchingCardsByIds(ids) : { cards: {}, missingIds: [] };
  const full = missingIds.length ? (await fetchUsersByIds(missingIds)) || {} : {};
  const cursorsByUserId = {};
  const users = [];
  pageRows.forEach(({ userId, date }) => {
    cursorsByUserId[userId] = { date, userId };
    const card = cards[userId] || full[userId];
    if (card) users.push({ ...card, userId, __recentAt: date, __adminLastLogin: true });
  });
  const lastRow = pageRows[pageRows.length - 1];
  return { users, lastKey: lastRow ? { date: lastRow.date, userId: lastRow.userId } : null, hasMore, cursorsByUserId };
};

const adminLastLoginPageInFlight = new Map();
export const fetchAdminLastLoginCardsPage = (options = {}) => {
  const key = buildMatchingCardsPageKey({ limit: Math.max(1, Number(options.limit) || 1), cursor: options.cursor });
  let pending = adminLastLoginPageInFlight.get(key);
  if (!pending) {
    pending = fetchAdminLastLoginCardsPageUncoalesced(options).finally(() => adminLastLoginPageInFlight.delete(key));
    adminLastLoginPageInFlight.set(key, pending);
  }
  return pending.then(page => (page && Array.isArray(page.users) ? { ...page, users: [...page.users] } : page));
};

/**
 * Урізані картки за списком id — шлях, яким ходить пошук по індексу
 * `searchKey`: індекс називає id, а показати треба картку.
 *
 * Це так само один запит на id, але картка на два порядки менша за анкету і не
 * тягне за собою ні другого читання заради `photos`, ні лістингу Storage.
 * Id, для якого проєкції ще немає (або вона старої версії), повертається в
 * `missingIds` — викликач догідратує його повною анкетою.
 */
/*
 * Картки, які правила цьому читачеві закрили. Відмова на `matchingCards/{id}`
 * — не збій, а відповідь «сховано» (`feedDate: false` поза колом «лише для
 * вподобаних»; так само її читає `readCardFeedState`). Індекс фільтра знає й
 * сховані анкети, тож донорка щовідкриття читала ту саму закриту картку двічі:
 * тут, а потім ще раз повною анкетою (`fetchUsersByIds`) — і обидва рази
 * отримувала відмову. Відповідь памʼятається за загальним правилом кеша
 * (шість годин, `utils/matchingCachePolicy`) окремо для кожного читача.
 */
const deniedCardsStore = createMatchingTimedStore(MATCHING_DENIED_CARDS_STORE, { maxEntries: 1000 });
const deniedCardKey = (viewerId, cardId) => `${viewerId}|${cardId}`;

export const fetchMatchingCardsByIds = async (ids = []) => {
  const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!uniqueIds.length) return { cards: {}, missingIds: [], deniedIds: [] };

  const viewerId = String(auth.currentUser?.uid || '').trim();
  const cards = {};
  const missingIds = [];
  const deniedIds = [];
  await Promise.all(uniqueIds.map(async id => {
    if (viewerId && deniedCardsStore.read(deniedCardKey(viewerId, id)) === true) {
      deniedIds.push(id);
      return;
    }
    try {
      const raw = await readMatchingCardRaw(id);
      const expanded = isCurrentMatchingCardSchema(raw) ? expandVerifiedMatchingCard(id, raw) : null;
      if (expanded) cards[id] = expanded;
      else missingIds.push(id);
    } catch (error) {
      if (viewerId && isSearchIdPermissionDenied(error)) {
        deniedCardsStore.write(deniedCardKey(viewerId, id), true);
        primeMatchingFeedState(id, { [MATCHING_CARD_FEED_FIELD]: false });
        deniedIds.push(id);
        return;
      }
      console.warn('[matchingCards] не вдалося прочитати урізану картку', { userId: id, error });
      missingIds.push(id);
    }
  }));

  return { cards, missingIds, deniedIds };
};

const MATCHING_CARDS_BACKFILL_BATCH_SIZE = 200;
const MATCHING_CARDS_AVATAR_CONCURRENCY = 8;

const mapWithConcurrency = async (items, limit, worker) => {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(null).map(async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      // eslint-disable-next-line no-await-in-loop
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
};

const buildBackfillProjection = async (rawProfile, userId, includeStorageAvatars) => {
  const data = { ...(rawProfile || {}) };
  let avatar = resolveMatchingCardAvatarFromProfile(data);
  let avatarFromStorage = false;
  if (!avatar && includeStorageAvatars) {
    avatar = await resolveMatchingCardAvatar(userId, data, { includeStorage: true });
    avatarFromStorage = Boolean(avatar);
  }
  return { userId, projection: buildMatchingCardProjection(userId, data, { avatar }), avatarFromStorage };
};

/**
 * Разова побудова проєкцій для всієї колекції.
 *
 * Колекція читається один раз (через той самий кеш, що й решта індексацій), а
 * записи йдуть пачками через мультилокаційний `update` — тобто ~1 запит на 200
 * карток замість запиту на картку.
 *
 * `includeStorageAvatars` вмикає найдорожчу частину: для анкет без поля `photos`
 * доводиться лістити Storage. Це саме та робота, яку раніше робив кожен
 * переглядач при кожному завантаженні стрічки; тут вона робиться один раз.
 */
// PERMISSION_DENIED тут — або червоний прогін правил (вони не доїхали), або
// справжня межа доступу. Сира відповідь Firebase цього не каже й не підказує,
// що робити, тож перекладаємо її в текст, з якого видно і причину, і вихід.
const MATCHING_CARDS_FAILURE_STAGES = {
  read: 'читання анкет',
  cleanup: 'прибирання застарілих карток у matchingCards',
  write: 'запис карток у matchingCards',
};

const describeMatchingCardsFailure = (error, { stage }) => {
  if (!/permission[_ ]denied/i.test(String(error?.message || error || ''))) return error;

  const where = MATCHING_CARDS_FAILURE_STAGES[stage] || stage;
  const explained = new Error(
    `Немає доступу: ${where}. ${RULES_DEPLOY_HINT}. Або зберіть `
      + 'matchingCards.json локально і залийте його вручну: ручний імпорт іде повз правила.',
  );
  explained.cause = error;
  explained.code = 'MATCHING_CARDS_PERMISSION_DENIED';
  return explained;
};

export const createMatchingCardsIndex = async (onProgress, options = {}) => {
  const includeStorageAvatars = options.includeStorageAvatars !== false;
  let usersData;
  try {
    usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  } catch (error) {
    throw describeMatchingCardsFailure(error, { stage: 'read' });
  }
  if (!usersData) return { total: 0, written: 0, skipped: 0, withStorageAvatar: 0 };

  // Перебудова авторитетна: картка, за якою вже немає анкети, зникає. Прогін
  // один на всю колекцію — тож жодного «а чи ця картка з моєї деки»: деки
  // одна, і все, чому немає анкети, тут зайве.
  try {
    const cardsSnapshot = await get(ref2(database, MATCHING_CARDS_ROOT));
    const stalePayload = {};
    Object.entries(cardsSnapshot.val() || {}).forEach(([id]) => {
      if (!usersData[id]) stalePayload[`${MATCHING_CARDS_ROOT}/${id}`] = null;
    });
    await update(ref2(database), stalePayload);
  } catch (error) {
    throw describeMatchingCardsFailure(error, { stage: 'cleanup' });
  }

  const userIds = Object.keys(usersData).filter(Boolean);
  const total = userIds.length;
  if (!total) {
    return { total: 0, written: 0, skipped: 0, withStorageAvatar: 0 };
  }

  let written = 0;
  let skipped = 0;
  let withStorageAvatar = 0;
  let processed = 0;

  for (let start = 0; start < userIds.length; start += MATCHING_CARDS_BACKFILL_BATCH_SIZE) {
    const batchIds = userIds.slice(start, start + MATCHING_CARDS_BACKFILL_BATCH_SIZE);

    // eslint-disable-next-line no-await-in-loop
    const projections = await mapWithConcurrency(batchIds, MATCHING_CARDS_AVATAR_CONCURRENCY, id =>
      buildBackfillProjection(usersData[id], id, includeStorageAvatars));

    const usable = projections.filter(entry => entry?.userId && entry.projection);
    withStorageAvatar += projections.filter(entry => entry?.avatarFromStorage).length;
    skipped += projections.filter(entry => entry?.userId && !entry.projection).length;
    written += usable.length;

    const chunkPayload = Object.fromEntries(
      usable.map(entry => [`${MATCHING_CARDS_ROOT}/${entry.userId}`, entry.projection]),
    );

    if (Object.keys(chunkPayload).length) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await update(ref2(database), chunkPayload);
      } catch (error) {
        throw describeMatchingCardsFailure(error, { stage: 'write' });
      }
    }

    processed += batchIds.length;
    if (typeof onProgress === 'function') {
      onProgress(Math.floor((processed / total) * 100), { processed, total });
    }
  }

  return { total, written, skipped, withStorageAvatar };
};

export const getMedicationPhotos = async userId => {
  if (!userId) {
    return [];
  }

  try {
    const folderRef = ref(storage, `avatar/${userId}/medication`);
    const list = await listAll(folderRef);
    const urls = await Promise.all(list.items.map(item => getDownloadURL(item)));
    return urls;
  } catch (error) {
    if (error?.code !== 'storage/object-not-found') {
      console.error('Error listing medication photos:', error);
    }
    return [];
  }
};

/**
 * Пара «ключ індексу → анкета», яку вже підтвердив цей таб.
 *
 * Писачі індексу питають `searchId` про кожне значення анкети, а не лише про
 * щойно змінене (див. `syncUserSearchIdIndex`), і автозбереження форми бʼє по
 * них щоразу, коли людина виходить із поля. Підтверджений ключ вдруге не
 * перечитується: перший прохід коштує одне читання на значення, решта — нуль.
 * Памʼять живе в табі й нічого не стверджує про базу наперед: `remove` свій
 * запис знімає, а після перезавантаження перевірка починається спочатку.
 */
const confirmedSearchIdEntries = new Set();
// Адмінська сесія живе годинами й проходить тисячі карток, тож памʼять має
// стелю. Переповнення просто скидає її: далі буде зайве читання, а не помилка.
const CONFIRMED_SEARCH_ID_ENTRIES_LIMIT = 20000;
const searchIdEntryToken = (searchIdKey, userId) => `${searchIdKey}\u0000${userId}`;
const rememberConfirmedSearchIdEntry = entryToken => {
  if (confirmedSearchIdEntries.size >= CONFIRMED_SEARCH_ID_ENTRIES_LIMIT) {
    confirmedSearchIdEntries.clear();
  }
  confirmedSearchIdEntries.add(entryToken);
};

/**
 * Відмова індексації мусить бути видимою.
 *
 * `updateSearchId` навмисно не валить збереження анкети: індекс — прискорення
 * пошуку, а не частина запису, і `PERMISSION_DENIED` на одному ключі не має
 * коштувати людині набраної анкети. Але поки відмова жила самим лише
 * `console.error`, ненаписаний ключ помічали вже по дірці в пошуку — через
 * тижні, стрілкою до бекенду й питанням «чому анкета з прізвищем не
 * знаходиться за прізвищем».
 *
 * Тост бачить той, хто заводить дані руками: адмінка — те місце, де на відмову
 * можна зреагувати (перечитати правила, перезберегти картку). На реєстрації
 * донорки цей текст не означає нічого, тож там відмову й далі ловить
 * `console.warn` в `authProfilePersistence`.
 *
 * Ідентифікатор у тоста стабільний: кандидатів в одному збереженні буває
 * десяток, і react-hot-toast замінює попереднє повідомлення замість того, щоб
 * скласти вежу з однакових.
 */
const SEARCH_ID_INDEX_FAILURE_TOAST_ID = 'searchId-index-failure';
export const reportSearchIdIndexFailure = ({ searchIdKey, action, error }) => {
  if (!isAdminUid(auth.currentUser?.uid)) return;

  const details = error?.message || String(error);
  const verb = action === 'remove' ? 'Не знято' : 'Не записано';
  toast.error(`${verb} ключ пошуку ${searchIdKey || 'searchId'}\n${details}`, {
    id: SEARCH_ID_INDEX_FAILURE_TOAST_ID,
  });
};

// Функція для оновлення або видалення пар у searchId
export const updateSearchId = invalidatingLiveSearchMemo(async (searchKey, searchValue, userId, action, { verify = false, throwOnError = false } = {}) => {
  // Ключ потрібен і в `catch`: без нього тост каже «щось не записалось», а це
  // та сама мовчанка, тільки гучніша.
  let failedSearchIdKey = '';
  try {
    if (!searchValue || !searchKey || !userId) {
      console.error('Invalid parameters provided:', { searchKey, searchValue, userId });
      return;
    }

    if (!SEARCH_ID_INDEXED_FIELDS.has(searchKey)) {
      if (isDev) console.log('Пропускаємо не-searchId ключ :>> ', searchKey);
      return;
    }

    // Запис іде в `searchId/{значення}/{поле}`: ключ — саме значення, а поле
    // лежить усередині нього. Дописування одного поля не чіпає сусідніх, тож
    // два писачі, у яких збіглось значення (чиєсь імʼя і чийсь нікнейм), одне
    // одного не перетирають.
    const valueKey = buildSearchIdValueKey(searchKey, searchValue);
    if (!valueKey) {
      if (isDev) console.log('Порожнє значення після нормалізації :>> ', { searchKey, searchValue });
      return;
    }

    const searchIdPath = buildSearchIdEntryPath(valueKey, searchKey);
    const searchIdRef = ref2(database, searchIdPath);
    const entryToken = searchIdEntryToken(searchIdPath, userId);
    failedSearchIdKey = `${valueKey}/${searchKey}`;
    if (isDev) console.log('searchIdPath in updateSearchId :>> ', searchIdPath);

    if (action !== 'add' && action !== 'remove') {
      console.error('Unknown action provided:', action);
      return;
    }
    if (action === 'add' && !verify && confirmedSearchIdEntries.has(entryToken)) return;
    confirmedSearchIdEntries.delete(entryToken);

    // Автор може знову запропонувати значення після рішення адміністратора
    // в іншій вкладці. Для цього запису підтвердження вкладки вже недостатньо.
    if (verify || action === 'remove') {
      const snapshot = await get(searchIdRef);
      const present = readSearchIdEntryIds(snapshot.val()).includes(userId);
      if (action === 'remove' && !present) return;
      if (action === 'add' && present) {
        rememberConfirmedSearchIdEntry(entryToken);
        return;
      }
    }

    // Спільне значення може одночасно змінювати й інша анкета. Транзакція
    // повторює дію з поточним списком, зберігаючи решту ID.
    await runTransaction(searchIdRef, current => {
      const present = readSearchIdEntryIds(current).includes(userId);
      if (action === 'add') return present ? undefined : appendSearchIdEntryId(current, userId);
      if (current == null) return null; // SDK може спочатку викликати нас без кешу.
      return present ? removeSearchIdEntryId(current, userId) : undefined;
    }, { applyLocally: false });
    if (action === 'add') rememberConfirmedSearchIdEntry(entryToken);
  } catch (error) {
    console.error('Error in updateSearchId:', error);
    reportSearchIdIndexFailure({ searchIdKey: failedSearchIdKey, action, error });
    if (throwOnError) throw error;
  }
});

const extractIndexableFieldValues = rawValue => {
  if (rawValue === undefined || rawValue === null) return [];

  if (typeof rawValue === 'string' || typeof rawValue === 'number') {
    return [rawValue];
  }

  if (Array.isArray(rawValue)) {
    return rawValue.flatMap(item => extractIndexableFieldValues(item));
  }

  if (typeof rawValue === 'object') {
    return Object.values(rawValue).flatMap(item => extractIndexableFieldValues(item));
  }

  return [];
};

/**
 * Індекс `searchId` доповнюється, а не переписується.
 *
 * Змінена пошта — не зникла пошта. Анкету шукають ще й ті, хто знає лише
 * старий контакт, тож заміна значення додає новий ключ і лишає старий: юзер
 * бачить у себе тільки нову адресу, адмін бачить обидві й сам вирішує, чи
 * стару зносити. Знімається ключ лише тоді, коли поле стерли навмисно —
 * тобто воно прийшло в `deletedKeys`.
 */
export const syncUserSearchIdIndex = async (userId, prevData = {}, nextData = {}, deletedKeys = []) => {
  if (!userId) return;

  const explicitlyDeletedKeys = new Set(getExplicitlyDeletedKeys(deletedKeys));

  for (const key of getSubmittedSearchIndexKeys(keysToCheck, nextData, deletedKeys)) {

    const prevCandidates = new Set(
      extractIndexableFieldValues(prevData[key]).flatMap(value => buildSearchIndexCandidates(key, value))
    );
    const nextCandidates = new Set(
      extractIndexableFieldValues(nextData[key]).flatMap(value => buildSearchIndexCandidates(key, value))
    );

    for (const candidate of explicitlyDeletedKeys.has(key) ? prevCandidates : []) {
      if (!nextCandidates.has(candidate)) {
        // eslint-disable-next-line no-await-in-loop
        await updateSearchId(key, candidate, userId, 'remove');
      }
    }

    // Питання «чи це значення вже в індексі» ставиться індексу, а не анкеті.
    // Поки тут стояло `!prevCandidates.has(candidate)`, писач вважав ключ
    // наявним просто тому, що значення вже лежало в анкеті, — і прізвище, яке
    // потрапило в анкету повз індексатор (імпорт, міграція, збережений
    // овнерлей, відмова бази на попередній спробі), не індексувалось уже
    // ніколи: повторне збереження тієї ж анкети щоразу бачило «не змінилось».
    // Ціну одного читання на значення тримає `confirmedSearchIdEntries`
    // всередині `updateSearchId`.
    for (const candidate of nextCandidates) {
      // eslint-disable-next-line no-await-in-loop
      await updateSearchId(key, candidate, userId, 'add');
    }
  }
};

/**
 * Зняти з індексу значення, яке прибрали з поля, лишивши саме поле.
 *
 * Хрестик біля однієї версії масиву — це теж «цього номера в анкети більше
 * немає», і пошук за ним не має приводити сюди. Але занулити поле, як це
 * робить `deletedKeys`, тут не можна: решта версій чинні, — тож знімаються
 * рівно ті значення, які прибрали, і лише ті, яких у новій анкеті вже немає.
 * Поки цього шляху не було, ✕ на одній версії правив анкету й мовчки лишав
 * старий ключ у `searchId`: пошук за прибраним номером і далі приводив на цю
 * картку, а знімалось значення тільки тоді, коли воно було в полі останнім.
 *
 * Значення береться те, яке прибрали, а не різниця «було/стало»: локальна
 * картка може бути старішою за базу, і зводити індекс до неї означало б
 * зносити ключі, яких адміністраторка на екрані не бачила.
 *
 * Порожній рядок сюди не доходить ніколи, і це навмисно: `['Оксана', '']` —
 * це позначка стирання, тобто те, як «стирає» не-адмін, а не-адмін пише
 * овнерлей і до індексу не дістається взагалі. Кандидатів у порожнього рядка
 * немає, тож навіть ✕ на самій позначці нічого з індексу не знімає.
 */
export const pruneSearchIdValues = async (userId, removedValuesByKey = {}, nextData = {}) => {
  if (!userId) return;

  for (const [key, removedValues] of Object.entries(removedValuesByKey || {})) {
    if (!keysToCheck.includes(key)) continue;

    const survivingCandidates = new Set(
      extractIndexableFieldValues(nextData?.[key]).flatMap(value => buildSearchIndexCandidates(key, value))
    );
    const staleCandidates = new Set(
      extractIndexableFieldValues(removedValues)
        .flatMap(value => buildSearchIndexCandidates(key, value))
        .filter(candidate => !survivingCandidates.has(candidate))
    );

    for (const candidate of staleCandidates) {
      // eslint-disable-next-line no-await-in-loop
      await updateSearchId(key, candidate, userId, 'remove');
    }
  }
};

const normalizeBloodIndexValue = rawValue => {
  const normalized = String(rawValue || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');

  if (!normalized) return 'no';

  if (/^[1-4][+-]$/.test(normalized)) {
    return normalized;
  }

  if (/^[1-4]$/.test(normalized)) {
    return normalized;
  }

  if (normalized === '+') {
    return '+';
  }

  if (normalized === '-') {
    return '-';
  }

  return '?';
};

const collectSearchKeyRawValues = rawValue => {
  if (Array.isArray(rawValue)) {
    return rawValue.flatMap(item => collectSearchKeyRawValues(item));
  }

  if (rawValue && typeof rawValue === 'object') {
    const entries = Object.entries(rawValue);
    const isIndexedObject = entries.every(([key]) => /^\d+$/.test(key));
    const values = isIndexedObject
      ? entries
          .sort((a, b) => Number.parseInt(a[0], 10) - Number.parseInt(b[0], 10))
          .map(([, value]) => value)
      : Object.values(rawValue);
    return values.flatMap(item => collectSearchKeyRawValues(item));
  }

  return [rawValue];
};

const normalizeSearchKeyIndexValues = (rawValue, normalizeSingleValue) => {
  const rawValues = collectSearchKeyRawValues(rawValue);
  const nonEmptyValues = rawValues.filter(value => String(value ?? '').trim() !== '');

  if (nonEmptyValues.length === 0) {
    return new Set([normalizeSingleValue('')]);
  }

  return new Set(nonEmptyValues.map(value => normalizeSingleValue(value)));
};

const getBloodIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return normalizeSearchKeyIndexValues(data.blood, normalizeBloodIndexValue);
};

const normalizeMaritalStatusIndexValue = rawValue => {
  const normalized = String(rawValue || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  if (!normalized) return 'no';

  const compact = normalized.replace(/[.,;:!]/g, '');

  if (compact === '+' || compact === 'plus') return '+';
  if (compact === '-' || compact === 'minus') return '-';
  if (compact === '?') return '?';

  const normalizedNoSpace = compact.replace(/\s+/g, '');

  const positiveValues = new Set([
    'yes',
    'так',
    'заміжня',
    'замужем',
    'одружена',
    'одружений',
    'married',
  ]);

  if (positiveValues.has(compact) || positiveValues.has(normalizedNoSpace)) {
    return '+';
  }

  // `No` / `Ні` — це відповідь на питання форми «Чи перебуваєте в
  // офіційному шлюбі» (`yesNoOptions`), тобто «не заміжня», а не «даних
  // немає». Тут `no` колись стояло серед порожніх значень: «Мій профіль»
  // пише саме `No`, і кожна донорка, що відповіла «Ні», лягала в бакет
  // «Не вказано» (або, з `withoutEmptySearchKeyBucket`, не лягала нікуди) —
  // фільтр «Не заміжня» відсіював їх індексом ще до анкети. Так само цю
  // відповідь читають `filterMain`, стрічка (`matchingDataProvider`),
  // програми й правила доступу.
  const negativeValues = new Set([
    'no',
    'ні',
    'незаміжня',
    'не заміжня',
    'незамужем',
    'неодружена',
    'неодружений',
    'не одружена',
    'single',
    'unmarried',
    'not married',
  ]);

  if (negativeValues.has(compact) || negativeValues.has(normalizedNoSpace)) {
    return '-';
  }

  const noDataValues = new Set(['none', 'нема', 'немає', 'відсутньо', 'unknown', 'null']);
  if (noDataValues.has(compact) || noDataValues.has(normalizedNoSpace)) {
    return 'no';
  }

  return '?';
};

const getMaritalStatusIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return normalizeSearchKeyIndexValues(data.maritalStatus, normalizeMaritalStatusIndexValue);
};

const normalizeAgeBirthDateIndexValue = rawValue => {
  const normalized = String(rawValue || '').trim();
  if (!normalized) return 'no';

  // Обидва написання: у базі дата лежить у `РРРР-ММ-ДД`, у legacy-анкетах —
  // крапками. Приймати лише одне означало б, що половина анкет індексується
  // як «вік невідомий».
  const dotted = normalized.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  const iso = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const match = dotted || iso;
  if (!match) return '?';

  const day = Number.parseInt(dotted ? match[1] : match[3], 10);
  const month = Number.parseInt(match[2], 10);
  const year = Number.parseInt(dotted ? match[3] : match[1], 10);

  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) {
    return '?';
  }

  const parsedDate = new Date(year, month - 1, day);
  if (
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return '?';
  }

  const isoDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return `d_${isoDate}`;
};

const getAgeIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return normalizeSearchKeyIndexValues(data.birth, normalizeAgeBirthDateIndexValue);
};

const normalizeMetricIndexValues = rawValue => {
  const rawValues = collectSearchKeyRawValues(rawValue);
  const normalizedValues = new Set();
  let hasNonEmptyValue = false;

  rawValues.forEach(value => {
    const normalized = String(value ?? '').trim();
    if (!normalized) return;
    hasNonEmptyValue = true;
    const parsedValue = Number.parseFloat(normalized.replace(',', '.'));
    if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      normalizedValues.add('?');
      return;
    }
    normalizedValues.add(String(parsedValue).replace('.', ','));
  });

  if (normalizedValues.size > 0) return normalizedValues;
  return new Set([hasNonEmptyValue ? '?' : 'no']);
};

const normalizeImtBucketValue = value => {
  const normalized = String(value ?? '').trim();
  if (!normalized) return 'no';

  const parsedValue = Number.parseFloat(normalized.replace(',', '.'));
  if (!Number.isFinite(parsedValue) || parsedValue <= 0) return '?';

  const roundedImt = Math.round(parsedValue);
  if (roundedImt <= 28) return 'le28';
  if (roundedImt <= 31) return '29_31';
  if (roundedImt <= 35) return '32_35';
  return '36_plus';
};

const normalizeImtSearchKeyIndexValue = data => {
  if (!data || typeof data !== 'object') return 'no';

  let imtValue = null;

  if (!Number.isFinite(imtValue)) {
    const weight = Number.parseFloat(
      String(data.weight ?? '')
        .trim()
        .replace(',', '.')
    );
    const height = Number.parseFloat(
      String(data.height ?? '')
        .trim()
        .replace(',', '.')
    );
    if (Number.isFinite(weight) && weight > 0 && Number.isFinite(height) && height > 0) {
      const heightInMeters = height / 100;
      imtValue = weight / heightInMeters ** 2;
    }
  }

  if (!Number.isFinite(imtValue) || imtValue <= 0) {
    const hasAnyAnthropometry = String(data.weight ?? '').trim() || String(data.height ?? '').trim();
    return hasAnyAnthropometry ? '?' : 'no';
  }

  return normalizeImtBucketValue(imtValue);
};

const getImtIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return new Set([normalizeImtSearchKeyIndexValue(data)]);
};

const getHeightIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return normalizeMetricIndexValues(data.height);
};

const getWeightIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return normalizeMetricIndexValues(data.weight);
};

// Stored as one of four range buckets rather than the raw count: a filter then reads
// the ranges it asked for instead of the whole node, and the index stops producing
// numeric keys that RTDB hands back as a sparse array.
const normalizeFieldCountSearchKeyIndexValue = data => resolveProfileFieldCountBucket(data);

const getFieldCountIndexSet = data => {
  return new Set([normalizeFieldCountSearchKeyIndexValue(data)]);
};

// BMI and country are derived, not stored, so both sides use the shared resolver.
const getBmiIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return new Set([resolveBmiBucket(data)]);
};

const getCountryIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return new Set([resolveCountryBucket(data)]);
};

export const normalizeRoleSearchKeyIndexValue = (roleValue, userRoleValue) => {
  const normalizeSingleRole = value => {
    if (!String(value || '').trim()) return '';
    return normalizeProfileRole(value) || '?';
  };

  const normalizedRole = normalizeSingleRole(roleValue);
  if (normalizedRole && normalizedRole !== '?') return normalizedRole;

  const normalizedUserRole = normalizeSingleRole(userRoleValue);
  if (normalizedUserRole && normalizedUserRole !== '?') return normalizedUserRole;

  if (normalizedRole === '?' || normalizedUserRole === '?') return '?';
  return 'no';
};

const getRoleIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  const roleValues = normalizeSearchKeyIndexValues(data.role, value => normalizeRoleSearchKeyIndexValue(value, null));
  const normalizedRoleValues = new Set([...roleValues].filter(value => value !== 'no'));
  if (normalizedRoleValues.size > 0) return normalizedRoleValues;

  const userRoleValues = normalizeSearchKeyIndexValues(
    data.userRole,
    value => normalizeRoleSearchKeyIndexValue(null, value)
  );
  const normalizedUserRoleValues = new Set([...userRoleValues].filter(value => value !== 'no'));
  if (normalizedUserRoleValues.size > 0) return normalizedUserRoleValues;

  if (roleValues.has('?') || userRoleValues.has('?')) return new Set(['?']);
  return new Set(['no']);
};

const getUserIdIndexSet = userId => {
  const normalizedId = String(userId || '').trim().toLowerCase();
  if (!normalizedId) {
    return new Set(['other']);
  }

  const userIdVariants = new Set();
  if (normalizedId.startsWith('vk')) userIdVariants.add('vk');
  if (normalizedId.startsWith('aa')) userIdVariants.add('aa');
  if (normalizedId.startsWith('ab')) userIdVariants.add('ab');
  if (normalizedId.startsWith('id')) userIdVariants.add('id');
  if (normalizedId.length > 20) userIdVariants.add('long');
  if (normalizedId.length > 8 && normalizedId.length <= 20) userIdVariants.add('mid');
  if (userIdVariants.size === 0) userIdVariants.add('other');

  return userIdVariants;
};

const CSECTION_DATE_PATTERN = /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/;
const CSECTION_INTEGER_PATTERN = /^[+-]?\d+$/;
const CSECTION_MINUS_VALUES = new Set(['-', 'no', 'ні', 'minus']);

const normalizeSingleCsectionIndexValue = value => {
  if (value === null || value === undefined) return 'no';

  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return 'no';
  const normalizedToken = normalized.replace(/[.,;:!?]+$/g, '');

  if (CSECTION_DATE_PATTERN.test(normalizedToken)) return 'cs1';

  if (normalizedToken === '+' || normalizedToken === 'plus') return 'cs1';
  if (normalizedToken === '++' || normalizedToken === '+++') return 'cs2plus';

  if (CSECTION_INTEGER_PATTERN.test(normalizedToken)) {
    const parsedInt = Number.parseInt(normalizedToken, 10);
    if (parsedInt === 1) return 'cs1';
    if (parsedInt === 2 || parsedInt === 3) return 'cs2plus';
  }

  if (CSECTION_MINUS_VALUES.has(normalizedToken)) return 'cs0';

  return 'other';
};

export const normalizeCsectionIndexValue = value => {
  if (Array.isArray(value)) {
    const normalizedItems = value
      .filter(item => item !== null && item !== undefined && String(item).trim() !== '')
      .map(item => normalizeSingleCsectionIndexValue(item));

    if (normalizedItems.length === 0) return 'no';
    if (normalizedItems.includes('cs2plus')) return 'cs2plus';
    if (normalizedItems.includes('cs1')) return 'cs1';
    if (normalizedItems.includes('cs0')) return 'cs0';
    if (normalizedItems.includes('no')) return 'no';
    return 'other';
  }

  return normalizeSingleCsectionIndexValue(value);
};

const getCsectionIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return normalizeSearchKeyIndexValues(data.csection, normalizeSingleCsectionIndexValue);
};

/* eslint-disable no-unused-vars -- legacy searchKey bucket collectors are kept for existing index code paths. */
const BLOOD_SEARCH_KEY_BUCKETS = ['1+', '1-', '1', '2+', '2-', '2', '3+', '3-', '3', '4+', '4-', '4', '+', '-', '?', 'no'];

const getBloodBucketMeta = bucket => {
  const normalizedBucket = String(bucket || '').trim().toLowerCase();

  if (/^[1-4][+-]$/.test(normalizedBucket)) {
    return {
      bloodGroup: normalizedBucket[0],
      rh: normalizedBucket[1],
    };
  }

  if (/^[1-4]$/.test(normalizedBucket)) {
    return {
      bloodGroup: normalizedBucket,
      rh: 'empty',
    };
  }

  if (normalizedBucket === '+') {
    return { bloodGroup: 'other', rh: '+' };
  }

  if (normalizedBucket === '-') {
    return { bloodGroup: 'other', rh: '-' };
  }

  if (normalizedBucket === 'no') {
    return { bloodGroup: 'empty', rh: 'empty' };
  }

  if (normalizedBucket === '?') {
    return { bloodGroup: 'other', rh: 'other' };
  }

  return { bloodGroup: 'other', rh: 'other' };
};

const hasExplicitFilterSelection = filterMap =>
  Boolean(filterMap && typeof filterMap === 'object' && Object.values(filterMap).some(value => value === false));

const isBucketAllowedByFilters = (bucket, filterSettings = {}) => {
  const { bloodGroup, rh } = getBloodBucketMeta(bucket);
  const bloodGroupFilters = filterSettings?.bloodGroup;
  const rhFilters = filterSettings?.rh;

  const shouldApplyBloodGroup = hasExplicitFilterSelection(bloodGroupFilters);
  const shouldApplyRh = hasExplicitFilterSelection(rhFilters);
  const allKnownBloodGroupsAllowed = ['1', '2', '3', '4'].every(group => Boolean(bloodGroupFilters?.[group]));
  const isRhOnlyBucket = bucket === '+' || bucket === '-';

  // Окремий bucket "+"/"-" означає відомий резус без вказаної групи крові.
  // Дозволяємо його для повного набору груп, але не розширюємо ним вибір однієї конкретної групи.
  const bloodGroupAllowed = shouldApplyBloodGroup
    ? Boolean(bloodGroupFilters?.[bloodGroup]) || (isRhOnlyBucket && allKnownBloodGroupsAllowed)
    : true;
  const rhAllowed = shouldApplyRh ? Boolean(rhFilters?.[rh]) : true;

  return bloodGroupAllowed && rhAllowed;
};

const MARITAL_STATUS_SEARCH_KEY_BUCKETS = ['+', '-', '?', 'no'];
const CONTACT_SEARCH_KEY_BUCKETS = ['vk', 'instagram', 'ameblo', 'facebook', 'phone', 'telegram', 'telegram2', 'tiktok', 'linkedin', 'youtube', 'email', 'twitter', 'line', 'otherLink'];
const ROLE_SEARCH_KEY_BUCKETS = ['ed', 'sm', 'ag', 'ip', 'pp', 'cl', '?', 'no'];
const USER_ID_SEARCH_KEY_BUCKETS = ['vk', 'aa', 'ab', 'id', 'long', 'mid', 'other'];
const IMT_SEARCH_KEY_BUCKETS = ['le28', '29_31', '32_35', '36_plus', '?', 'no'];

const getMaritalStatusFilterKey = bucket => {
  const normalizedBucket = String(bucket || '').trim().toLowerCase();
  if (normalizedBucket === '+') return 'married';
  if (normalizedBucket === '-') return 'unmarried';
  if (normalizedBucket === 'no') return 'empty';
  return 'other';
};

const isMaritalStatusBucketAllowedByFilters = (bucket, filterSettings = {}) => {
  const maritalStatusFilters = filterSettings?.maritalStatus;
  const shouldApplyMaritalStatus = hasExplicitFilterSelection(maritalStatusFilters);
  if (!shouldApplyMaritalStatus) return true;

  const filterKey = getMaritalStatusFilterKey(bucket);
  return Boolean(maritalStatusFilters?.[filterKey]);
};

const isContactBucketAllowedByFilters = (bucket, filterSettings = {}) => {
  const contactFilters = filterSettings?.contact;
  const shouldApplyContact = hasExplicitFilterSelection(contactFilters);
  if (!shouldApplyContact) return true;
  return Boolean(contactFilters?.[bucket]);
};

const getRoleFilterKey = bucket => {
  const normalizedBucket = String(bucket || '').trim().toLowerCase();
  if (['ed', 'sm', 'ag', 'ip', 'pp', 'cl'].includes(normalizedBucket)) return normalizedBucket;
  if (normalizedBucket === 'no') return 'empty';
  return 'other';
};

const isRoleBucketAllowedByFilters = (bucket, filterSettings = {}) => {
  const roleFilters = filterSettings?.role;
  const shouldApplyRole = hasExplicitFilterSelection(roleFilters);
  if (!shouldApplyRole) return true;

  const filterKey = getRoleFilterKey(bucket);
  return Boolean(roleFilters?.[filterKey]);
};

const isUserIdBucketAllowedByFilters = (bucket, filterSettings = {}) => {
  const userIdFilters = filterSettings?.userId;
  const shouldApplyUserId = hasExplicitFilterSelection(userIdFilters);
  if (!shouldApplyUserId) return true;
  return Boolean(userIdFilters?.[bucket]);
};

const collectFieldCountIdsByFilters = async (fieldsFilters, rootPaths = [SEARCH_KEY_INDEX_ROOT]) => {
  const shouldApplyFields = hasExplicitFilterSelection(fieldsFilters);
  if (!shouldApplyFields) return null;

  const selected = {
    le5: Boolean(fieldsFilters?.le5),
    f6_10: Boolean(fieldsFilters?.f6_10),
    f11_20: Boolean(fieldsFilters?.f11_20),
    f20_plus: Boolean(fieldsFilters?.f20_plus),
  };

  const fieldIds = new Set();
  const snapshots = await Promise.all(
    rootPaths.map(rootPath => get(ref2(database, `${rootPath}/${FIELD_COUNT_SEARCH_KEY_INDEX}`)))
  );

  snapshots.forEach(snapshot => {
    if (!snapshot.exists()) return;

    Object.entries(snapshot.val() || {}).forEach(([countKey, usersMap]) => {
      const parsedCount = Number.parseInt(String(countKey), 10);
      if (!Number.isInteger(parsedCount) || parsedCount < 0) return;

      const inSelectedRange =
        (selected.le5 && parsedCount <= 5) ||
        (selected.f6_10 && parsedCount >= 6 && parsedCount <= 10) ||
        (selected.f11_20 && parsedCount >= 11 && parsedCount <= 20) ||
        (selected.f20_plus && parsedCount > 20);

      if (!inSelectedRange) return;
      Object.keys(usersMap || {}).forEach(userId => {
        if (userId) fieldIds.add(userId);
      });
    });
  });

  return fieldIds;
};

const AGE_DATE_PREFIX = 'd_';

const parseLastActionDate = rawValue => {
  if (rawValue === undefined || rawValue === null) return { status: 'empty', date: null };

  const normalized = String(rawValue).trim();
  if (!normalized) return { status: 'empty', date: null };

  let parsedDate = null;
  const isoMatch = normalized.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dotMatch = normalized.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);

  if (isoMatch) {
    const [, yearRaw, monthRaw, dayRaw] = isoMatch;
    const year = Number.parseInt(yearRaw, 10);
    const month = Number.parseInt(monthRaw, 10);
    const day = Number.parseInt(dayRaw, 10);
    const dateOnly = new Date(year, month - 1, day);
    if (
      dateOnly.getFullYear() !== year ||
      dateOnly.getMonth() !== month - 1 ||
      dateOnly.getDate() !== day
    ) {
      return { status: 'invalid', date: null };
    }

    const includesTime = normalized.length > isoMatch[0].length;
    if (includesTime) {
      const timestamp = Date.parse(normalized);
      if (Number.isNaN(timestamp)) return { status: 'invalid', date: null };
      parsedDate = new Date(timestamp);
    } else {
      parsedDate = dateOnly;
    }
  } else if (dotMatch) {
    const [, dayRaw, monthRaw, yearRaw] = dotMatch;
    const year = Number.parseInt(yearRaw, 10);
    const month = Number.parseInt(monthRaw, 10);
    const day = Number.parseInt(dayRaw, 10);
    parsedDate = new Date(year, month - 1, day);
    if (
      parsedDate.getFullYear() !== year ||
      parsedDate.getMonth() !== month - 1 ||
      parsedDate.getDate() !== day
    ) {
      return { status: 'invalid', date: null };
    }
  } else if (typeof rawValue === 'number' || /^\d+$/.test(normalized)) {
    const timestamp = Number(rawValue);
    if (!Number.isFinite(timestamp)) return { status: 'invalid', date: null };
    parsedDate = new Date(timestamp);
    if (Number.isNaN(parsedDate.getTime())) return { status: 'invalid', date: null };
  } else {
    const timestamp = Date.parse(normalized);
    if (Number.isNaN(timestamp)) return { status: 'invalid', date: null };
    parsedDate = new Date(timestamp);
  }

  return { status: 'valid', date: parsedDate };
};

export const normalizeLastActionSearchKeyBucket = rawValue => {
  const parsed = parseLastActionDate(rawValue);
  if (parsed.status === 'empty') return 'no';
  if (parsed.status === 'invalid') return '?';

  return `${AGE_DATE_PREFIX}${toIsoDate(parsed.date)}`;
};

export const normalizeLastActionSearchKeyValue = rawValue => {
  const parsed = parseLastActionDate(rawValue);
  if (parsed.status !== 'valid') return true;

  return parsed.date.getTime();
};

const getLastActionIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set(['no']);
  return new Set([normalizeLastActionSearchKeyBucket(data.lastAction)]);
};


const normalizeDateSearchKeyBucket = rawValue => {
  const parsed = parseLastActionDate(rawValue);
  if (parsed.status === 'empty') return 'no';
  if (parsed.status === 'invalid') return '?';

  return `${AGE_DATE_PREFIX}${toIsoDate(parsed.date)}`;
};

const getGetInTouchIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set(['no']);
  return new Set([normalizeDateSearchKeyBucket(data.getInTouch)]);
};

const GET_IN_TOUCH_SPECIAL_VALUES = new Set([
  '2099-99-99',
  '9999-99-99',
  '99.99.2099',
  '99.99.9999',
]);

const toIsoDate = date => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const subtractYears = (date, years) => {
  const shifted = new Date(date);
  shifted.setFullYear(shifted.getFullYear() - years);
  return shifted;
};

const shiftDays = (date, days) => {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + days);
  return shifted;
};

const getBirthDateRangeByAge = ({ minAge, maxAge, today = new Date() }) => {
  let startDate = null;
  let endDate = null;

  if (Number.isFinite(maxAge)) {
    startDate = shiftDays(subtractYears(today, maxAge + 1), 1);
  }

  if (Number.isFinite(minAge)) {
    endDate = subtractYears(today, minAge);
  }

  if (!startDate) startDate = new Date(1900, 0, 1);
  if (!endDate) endDate = today;
  if (startDate > endDate) return null;

  return {
    startKey: `${AGE_DATE_PREFIX}${toIsoDate(startDate)}`,
    endKey: `${AGE_DATE_PREFIX}${toIsoDate(endDate)}`,
  };
};

const collectIdsFromAgeSnapshot = (snapshot, idSet) => {
  if (!snapshot.exists()) return;
  snapshot.forEach(bucketSnapshot => {
    const usersMap = bucketSnapshot.val() || {};
    Object.keys(usersMap).forEach(userId => {
      if (userId) idSet.add(userId);
    });
  });
};

// `includeUnofferedBuckets` reconciles the index with the drawer: Matching has no
// "no" checkbox for age, and its post-filter counts a profile without a birth date
// as "?", so the `no` bucket has to follow the "?" option instead of being dropped.
export const collectAgeIdsByFilters = async (
  ageFilters,
  rootPaths = [SEARCH_KEY_INDEX_ROOT],
  { includeUnofferedBuckets = false, emptyBucketStored = false } = {},
) => {
  const shouldApplyAge = hasExplicitFilterSelection(ageFilters);
  if (!shouldApplyAge) return null;

  const selected = key => Boolean(ageFilters?.[key]);

  const specialBucketSelected = bucket => {
    if (includeUnofferedBuckets) {
      return isBucketSelectedByFilterGroup(ageFilters, bucket, { bucketMap: AGE_BUCKET_FILTER_KEYS });
    }
    return bucket === '?' ? selected('other') || selected('?') : selected('empty') || selected('no');
  };

  // Profiles without a birth date are not in the searchKey index at all, so a
  // selection that keeps them cannot be answered by reading buckets. Say so instead
  // of returning a set that quietly omits them - the caller falls back to its own
  // filtering. searchKeySets are the exception: they do materialise `no`, because an
  // access rule naming it has to be answered positively, never widened.
  const wantsEmptyBucket = specialBucketSelected(SEARCH_KEY_EMPTY_BUCKET);
  if (wantsEmptyBucket && !emptyBucketStored) return null;

  const ageIds = new Set();
  const requests = [];

  const addRangeRequest = (range, rootPath) => {
    if (!range) return;
    requests.push(
      get(
        query(
          ref2(database, `${rootPath}/${AGE_SEARCH_KEY_INDEX}`),
          orderByKey(),
          startAt(range.startKey),
          endAt(range.endKey)
        )
      )
    );
  };

  const ageRangeFilters = [
    { keys: ['le21'], range: { maxAge: 21 } },
    { keys: ['22_25'], range: { minAge: 22, maxAge: 25 } },
    { keys: ['26_30'], range: { minAge: 26, maxAge: 30 } },
    { keys: ['31_35'], range: { minAge: 31, maxAge: 35 } },
    { keys: ['36_38'], range: { minAge: 36, maxAge: 38 } },
    { keys: ['39_41'], range: { minAge: 39, maxAge: 41 } },
    { keys: ['42_plus'], range: { minAge: 42 } },
    // Backward compatibility with old buckets
    { keys: ['le25'], range: { maxAge: 25 } },
    { keys: ['31_33'], range: { minAge: 31, maxAge: 33 } },
    { keys: ['34_36'], range: { minAge: 34, maxAge: 36 } },
    { keys: ['37_42'], range: { minAge: 37, maxAge: 42 } },
    { keys: ['37_plus'], range: { minAge: 37 } },
    { keys: ['43_plus'], range: { minAge: 43 } },
  ];

  const dynamicRanges = Object.entries(ageFilters || {}).reduce((acc, [key, enabled]) => {
    if (!enabled) return acc;
    const rangeMatch = String(key).trim().match(/^(\d{1,3})\s*[_-]\s*(\d{1,3})$/);
    if (!rangeMatch) return acc;
    const a = Number.parseInt(rangeMatch[1], 10);
    const b = Number.parseInt(rangeMatch[2], 10);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return acc;
    acc.push({ minAge: Math.min(a, b), maxAge: Math.max(a, b) });
    return acc;
  }, []);

  rootPaths.forEach(rootPath => {
    ageRangeFilters.forEach(({ keys, range }) => {
      if (keys.some(key => selected(key))) {
        addRangeRequest(getBirthDateRangeByAge(range), rootPath);
      }
    });

    dynamicRanges.forEach(range => {
      addRangeRequest(getBirthDateRangeByAge(range), rootPath);
    });

    Object.entries(ageFilters || {}).forEach(([key, enabled]) => {
      if (!enabled) return;
      const normalizedKey = String(key).trim();
      if (!/^\d{1,3}$/.test(normalizedKey)) return;
      const ageValue = Number.parseInt(normalizedKey, 10);
      if (!Number.isFinite(ageValue)) return;
      addRangeRequest(getBirthDateRangeByAge({ minAge: ageValue, maxAge: ageValue }), rootPath);
    });

    if (specialBucketSelected('?')) requests.push(get(ref2(database, `${rootPath}/${AGE_SEARCH_KEY_INDEX}/?`)));
    if (wantsEmptyBucket) {
      requests.push(get(ref2(database, `${rootPath}/${AGE_SEARCH_KEY_INDEX}/${SEARCH_KEY_EMPTY_BUCKET}`)));
    }
  });

  const snapshots = await Promise.all(requests);
  snapshots.forEach(snapshot => {
    if (!snapshot.exists()) return;
    const isRangeResult = snapshot.key === AGE_SEARCH_KEY_INDEX;
    if (isRangeResult) {
      collectIdsFromAgeSnapshot(snapshot, ageIds);
      return;
    }
    Object.keys(snapshot.val() || {}).forEach(userId => {
      if (userId) ageIds.add(userId);
    });
  });

  return ageIds;
};

const collectImtIdsByFilters = async (imtFilters, rootPaths = [SEARCH_KEY_INDEX_ROOT]) => {
  const shouldApplyImt = hasExplicitFilterSelection(imtFilters);
  if (!shouldApplyImt) return null;

  const selected = key => Boolean(imtFilters?.[key]);
  // Cards with no anthropometry are absent from the index, not in a `no` bucket.
  if (selected('no') || selected('empty')) return null;
  const imtIds = new Set();
  const requests = [];

  rootPaths.forEach(rootPath => {
    if (selected('le28')) requests.push(get(ref2(database, `${rootPath}/${IMT_SEARCH_KEY_INDEX}/le28`)));
    if (selected('29_31')) requests.push(get(ref2(database, `${rootPath}/${IMT_SEARCH_KEY_INDEX}/29_31`)));
    if (selected('32_35')) requests.push(get(ref2(database, `${rootPath}/${IMT_SEARCH_KEY_INDEX}/32_35`)));
    if (selected('36_plus')) requests.push(get(ref2(database, `${rootPath}/${IMT_SEARCH_KEY_INDEX}/36_plus`)));
    if (selected('other')) requests.push(get(ref2(database, `${rootPath}/${IMT_SEARCH_KEY_INDEX}/?`)));
  });

  const snapshots = await Promise.all(requests);
  snapshots.forEach(snapshot => {
    if (!snapshot.exists()) return;
    Object.keys(snapshot.val() || {}).forEach(userId => {
      if (userId) imtIds.add(userId);
    });
  });

  return imtIds;
};

const getHeightFilterBucket = heightValue => {
  if (!Number.isFinite(heightValue) || heightValue <= 0) return null;
  if (heightValue < 163) return 'lt163';
  if (heightValue <= 176) return '163_176';
  if (heightValue <= 180) return '177_180';
  return '181_plus';
};

const collectHeightIdsByFilters = async (heightFilters, rootPaths = [SEARCH_KEY_INDEX_ROOT]) => {
  const shouldApplyHeight = hasExplicitFilterSelection(heightFilters);
  if (!shouldApplyHeight) return null;

  const selectedBuckets = Object.entries(heightFilters || {})
    .filter(([, enabled]) => enabled)
    .map(([bucket]) => bucket);

  if (selectedBuckets.length === 0) return new Set();
  if (selectedBuckets.includes('no') || selectedBuckets.includes('empty')) return null;

  const selectedSet = new Set(selectedBuckets);
  const heightIds = new Set();
  const snapshots = await Promise.all(
    rootPaths.map(rootPath => get(ref2(database, `${rootPath}/${HEIGHT_SEARCH_KEY_INDEX}`)))
  );

  snapshots.forEach(snapshot => {
    if (!snapshot.exists()) return;

    Object.entries(snapshot.val() || {}).forEach(([storedHeight, usersMap]) => {
      const parsedHeight = Number.parseFloat(String(storedHeight || '').replace(',', '.'));
      let bucket = getHeightFilterBucket(parsedHeight);
      if (!bucket && storedHeight === '?') bucket = 'other';
      if (!bucket && storedHeight === 'no') bucket = 'no';
      if (!bucket || !selectedSet.has(bucket)) return;
      Object.keys(usersMap || {}).forEach(userId => {
        if (userId) heightIds.add(userId);
      });
    });
  });

  return heightIds;
};

const parseIsoDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const parsedDate = new Date(year, month - 1, day);
  if (
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return null;
  }
  return parsedDate;
};

const normalizeReactionSearchKeyIndexValue = rawGetInTouch => {
  const normalized = String(rawGetInTouch || '').trim();
  if (!normalized) return 'no';

  if (
    GET_IN_TOUCH_SPECIAL_VALUES.has(normalized) ||
    GET_IN_TOUCH_SPECIAL_VALUES.has(normalized.replace(/\./g, '-'))
  ) {
    return '99';
  }

  const parsedDate = parseIsoDate(normalized);
  if (!parsedDate) return '?';
  return `${AGE_DATE_PREFIX}${toIsoDate(parsedDate)}`;
};

const getReactionIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();
  return normalizeSearchKeyIndexValues(data.getInTouch, normalizeReactionSearchKeyIndexValue);
};

const collectReactionIdsByFilters = async (
  reactionFilters,
  { favoritesMap = {}, dislikedMap = {} } = {},
  rootPaths = [SEARCH_KEY_INDEX_ROOT],
) => {
  const shouldApplyReaction = hasExplicitFilterSelection(reactionFilters);
  if (!shouldApplyReaction) return null;
  // `none` means no getInTouch on record, which the index expresses by absence.
  if (reactionFilters?.none) return null;

  const selected = key => Boolean(reactionFilters?.[key]);
  const reactionIds = new Set();
  const requests = [];

  const today = new Date();
  const todayAtMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayKey = `${AGE_DATE_PREFIX}${toIsoDate(todayAtMidnight)}`;

  const addRangeRequest = ({ startKey, endKey }, rootPath) => {
    requests.push(
      get(
        query(
          ref2(database, `${rootPath}/${REACTION_SEARCH_KEY_INDEX}`),
          orderByKey(),
          startAt(startKey),
          endAt(endKey)
        )
      )
    );
  };

  const addBucketRequest = (bucket, rootPath) => {
    requests.push(get(ref2(database, `${rootPath}/${REACTION_SEARCH_KEY_INDEX}/${bucket}`)));
  };

  rootPaths.forEach(rootPath => {
    if (selected('special99')) addBucketRequest('99', rootPath);
    if (selected('pastGetInTouch')) {
      addRangeRequest({ startKey: `${AGE_DATE_PREFIX}1900-01-01`, endKey: todayKey }, rootPath);
    }
    if (selected('futureGetInTouch')) {
      addRangeRequest({ startKey: todayKey, endKey: `${AGE_DATE_PREFIX}9999-12-31` }, rootPath);
    }
    if (selected('question')) addBucketRequest('?', rootPath);
  });

  const snapshots = await Promise.all(requests);
  snapshots.forEach(snapshot => {
    if (!snapshot.exists()) return;
    const isRangeResult = snapshot.key === REACTION_SEARCH_KEY_INDEX;

    if (isRangeResult) {
      snapshot.forEach(bucketSnapshot => {
        const bucketKey = String(bucketSnapshot.key || '');
        if (!bucketKey.startsWith(AGE_DATE_PREFIX)) return;

        if (selected('pastGetInTouch') && bucketKey < todayKey) {
          Object.keys(bucketSnapshot.val() || {}).forEach(userId => {
            if (userId) reactionIds.add(userId);
          });
        }

        if (selected('futureGetInTouch') && bucketKey >= todayKey) {
          Object.keys(bucketSnapshot.val() || {}).forEach(userId => {
            if (userId) reactionIds.add(userId);
          });
        }
      });
      return;
    }

    Object.keys(snapshot.val() || {}).forEach(userId => {
      if (userId) reactionIds.add(userId);
    });
  });

  if (selected('like')) {
    Object.entries(favoritesMap).forEach(([userId, enabled]) => {
      if (userId && enabled) reactionIds.add(userId);
    });
  }

  if (selected('dislike')) {
    Object.entries(dislikedMap).forEach(([userId, enabled]) => {
      if (userId && enabled) reactionIds.add(userId);
    });
  }

  return reactionIds;
};
/* eslint-enable no-unused-vars */

// An account key is a Firebase-Auth uid - always 28 characters. A card created
// in the web carries either a short editorial id or a Firebase push key, and a
// push key is exactly 20, so the boundary is "longer than 20", not "20 or more".
// The old `>= 20` counted every push key as an account key and indexed it into
// the wrong searchKey root.
export const isUsersCollectionUserId = userId => String(userId || '').trim().length > 20;

export const resolveSearchKeyRootForUserId = userId =>
  (isUsersCollectionUserId(userId) ? SEARCH_KEY_USERS_INDEX_ROOT : SEARCH_KEY_INDEX_ROOT);

const resolveSearchKeyLeafPath = (rootPath, indexName, value, userId) => {
  const safeRootPath = rootPath || resolveSearchKeyRootForUserId(userId);
  return `${safeRootPath}/${indexName}/${value}/${userId}`;
};

// A rebuild replaces an index, it does not merge into it: without this the `no`
// buckets and the legacy numeric `fields` nodes would survive every reindex.
/**
 * Два корені `searchKey` — це не дві колекції, а одна, розкладена за форматом
 * id: `searchKey/users` тримає довгі id, `searchKey` — короткі. Читання завжди
 * питає обидва (див. `SEARCH_KEY_INDEXED_ROOT_PATHS`), тож перебудова мусить
 * охопити обидва теж — інакше половина колекції зникає з пошуку.
 */
const SEARCH_KEY_INDEX_ROOT_PATHS = [SEARCH_KEY_INDEX_ROOT, SEARCH_KEY_USERS_INDEX_ROOT];

/** Куди пишеться запис конкретної анкети. Вирішує формат її id. */
const resolveSearchKeyWriteRoot = (options, userId) => (
  options?.rootPath || resolveSearchKeyRootForUserId(userId)
);

/** Скинути індекс перед перебудовою — в обох коренях, якщо не вказано один. */
const resetSearchKeyIndexRoots = async (options, indexNames = []) => {
  const roots = options?.rootPath ? [options.rootPath] : SEARCH_KEY_INDEX_ROOT_PATHS;
  await Promise.all(roots.map(root => resetSearchKeyIndexNodes(root, indexNames)));
};

const resetSearchKeyIndexNodes = async (searchKeyRoot, indexNames = []) => {
  await Promise.all(
    [...new Set(indexNames.filter(Boolean))].map(indexName =>
      remove(ref2(database, `${searchKeyRoot}/${indexName}`)),
    ),
  );
};

const updateSearchKeyLeaf = async (indexName, value, userId, action, options = {}) => {
  if (!indexName || !value || !userId) return;
  const indexRef = ref2(database, resolveSearchKeyLeafPath(options?.rootPath, indexName, value, userId));

  if (action === 'add') {
    await set(indexRef, options?.leafValue ?? true);
    return;
  }

  if (action === 'remove') {
    await remove(indexRef);
  }
};

// The `no` bucket is not written any more - "поле не заповнене" is the absence of
// the id from the index. Only the *next* values are stripped, so the prev/next diff
// below still removes a legacy `no` leaf the first time an old profile is saved.
export const syncUserSearchKeyIndex = async (userId, prevData = {}, nextData = {}, options = {}) => {
  if (!userId) return;
  const updateLeaf = (indexName, value, action) =>
    updateSearchKeyLeaf(indexName, value, userId, action, options);

  const prevValues = getBloodIndexSet(prevData);
  const nextValues = withoutEmptySearchKeyBucket(getBloodIndexSet(nextData), BLOOD_SEARCH_KEY_INDEX);
  const prevMaritalStatusValues = getMaritalStatusIndexSet(prevData);
  const nextMaritalStatusValues = withoutEmptySearchKeyBucket(getMaritalStatusIndexSet(nextData), MARITAL_STATUS_SEARCH_KEY_INDEX);
  const prevCsectionValues = getCsectionIndexSet(prevData);
  const nextCsectionValues = withoutEmptySearchKeyBucket(getCsectionIndexSet(nextData), CSECTION_SEARCH_KEY_INDEX);
  const prevContactValues = getContactIndexSet(prevData);
  const nextContactValues = getContactIndexSet(nextData);
  const prevRoleValues = getRoleIndexSet(prevData);
  const nextRoleValues = withoutEmptySearchKeyBucket(getRoleIndexSet(nextData), ROLE_SEARCH_KEY_INDEX);
  const prevUserIdValues = getUserIdIndexSet(userId);
  const nextUserIdValues = getUserIdIndexSet(nextData?.userId || userId);
  const prevAgeValues = getAgeIndexSet(prevData);
  const nextAgeValues = withoutEmptySearchKeyBucket(getAgeIndexSet(nextData), AGE_SEARCH_KEY_INDEX);
  const prevImtValues = getImtIndexSet(prevData);
  const nextImtValues = withoutEmptySearchKeyBucket(getImtIndexSet(nextData), IMT_SEARCH_KEY_INDEX);
  const prevHeightValues = getHeightIndexSet(prevData);
  const nextHeightValues = withoutEmptySearchKeyBucket(getHeightIndexSet(nextData), HEIGHT_SEARCH_KEY_INDEX);
  const prevWeightValues = getWeightIndexSet(prevData);
  const nextWeightValues = withoutEmptySearchKeyBucket(getWeightIndexSet(nextData), WEIGHT_SEARCH_KEY_INDEX);

  for (const value of prevValues) {
    if (!nextValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(BLOOD_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextValues) {
    if (!prevValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(BLOOD_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevMaritalStatusValues) {
    if (!nextMaritalStatusValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(MARITAL_STATUS_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextMaritalStatusValues) {
    if (!prevMaritalStatusValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(MARITAL_STATUS_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevCsectionValues) {
    if (!nextCsectionValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(CSECTION_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextCsectionValues) {
    if (!prevCsectionValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(CSECTION_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevContactValues) {
    if (!nextContactValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(CONTACT_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextContactValues) {
    if (!prevContactValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(CONTACT_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevRoleValues) {
    if (!nextRoleValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(ROLE_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextRoleValues) {
    if (!prevRoleValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(ROLE_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  // Profiles saved before role aliases were introduced may still have a leaf in
  // the unknown bucket. Reassert recognized next values and clear that legacy
  // leaf even when normalized prev/next values are identical.
  const recognizedNextRoleValues = new Set([...nextRoleValues].filter(value => value !== '?'));
  if (recognizedNextRoleValues.size > 0 && !nextRoleValues.has('?')) {
    await updateLeaf(ROLE_SEARCH_KEY_INDEX, '?', 'remove');
    for (const value of recognizedNextRoleValues) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(ROLE_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevUserIdValues) {
    if (!nextUserIdValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(USER_ID_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextUserIdValues) {
    if (!prevUserIdValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(USER_ID_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevAgeValues) {
    if (!nextAgeValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(AGE_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextAgeValues) {
    if (!prevAgeValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(AGE_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevImtValues) {
    if (!nextImtValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(IMT_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextImtValues) {
    if (!prevImtValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(IMT_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevHeightValues) {
    if (!nextHeightValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(HEIGHT_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextHeightValues) {
    if (!prevHeightValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(HEIGHT_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevWeightValues) {
    if (!nextWeightValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(WEIGHT_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextWeightValues) {
    if (!prevWeightValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(WEIGHT_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  const prevReactionValues = getReactionIndexSet(prevData);
  const nextReactionValues = withoutEmptySearchKeyBucket(getReactionIndexSet(nextData), REACTION_SEARCH_KEY_INDEX);

  for (const value of prevReactionValues) {
    if (!nextReactionValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(REACTION_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextReactionValues) {
    if (!prevReactionValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(REACTION_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  // `fields` used to be keyed by the raw count; the prev/next diff below only knows
  // range buckets, so the legacy numeric leaf is named explicitly and removed here.
  const legacyFieldCountKey = prevData && typeof prevData === 'object'
    ? String(Object.keys(prevData).length)
    : null;
  const prevFieldCountValues = new Set([
    ...getFieldCountIndexSet(prevData),
    ...(legacyFieldCountKey ? [legacyFieldCountKey] : []),
  ]);
  const nextFieldCountValues = getFieldCountIndexSet(nextData);
  const prevLastActionValues = getLastActionIndexSet(prevData);
  const nextLastActionValues = withoutEmptySearchKeyBucket(getLastActionIndexSet(nextData), LAST_ACTION_SEARCH_KEY_INDEX);
  const prevGetInTouchValues = getGetInTouchIndexSet(prevData);
  const nextGetInTouchValues = withoutEmptySearchKeyBucket(getGetInTouchIndexSet(nextData), GET_IN_TOUCH_SEARCH_KEY_INDEX);
  const prevBmiValues = getBmiIndexSet(prevData);
  const nextBmiValues = withoutEmptySearchKeyBucket(getBmiIndexSet(nextData), BMI_SEARCH_KEY_INDEX);
  const prevCountryValues = getCountryIndexSet(prevData);
  const nextCountryValues = withoutEmptySearchKeyBucket(getCountryIndexSet(nextData), COUNTRY_SEARCH_KEY_INDEX);

  for (const value of prevFieldCountValues) {
    if (!nextFieldCountValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(FIELD_COUNT_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextFieldCountValues) {
    if (!prevFieldCountValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(FIELD_COUNT_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevLastActionValues) {
    if (!nextLastActionValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(LAST_ACTION_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextLastActionValues) {
    if (!prevLastActionValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(LAST_ACTION_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevGetInTouchValues) {
    if (!nextGetInTouchValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(GET_IN_TOUCH_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextGetInTouchValues) {
    if (!prevGetInTouchValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(GET_IN_TOUCH_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevBmiValues) {
    if (!nextBmiValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(BMI_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextBmiValues) {
    if (!prevBmiValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(BMI_SEARCH_KEY_INDEX, value, 'add');
    }
  }

  for (const value of prevCountryValues) {
    if (!nextCountryValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(COUNTRY_SEARCH_KEY_INDEX, value, 'remove');
    }
  }

  for (const value of nextCountryValues) {
    if (!prevCountryValues.has(value)) {
      // eslint-disable-next-line no-await-in-loop
      await updateLeaf(COUNTRY_SEARCH_KEY_INDEX, value, 'add');
    }
  }
};

export const createSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [BLOOD_SEARCH_KEY_INDEX]);

  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const batchIds = userIds.slice(i, i + BATCH_SIZE);

    // eslint-disable-next-line no-await-in-loop
    await Promise.all(
      batchIds.map(async userId => {
        const user = usersData[userId] || {};
        const bloodValues = withoutEmptySearchKeyBucket(getBloodIndexSet(user), BLOOD_SEARCH_KEY_INDEX);
        await Promise.all(
          [...bloodValues].map(value =>
            updateSearchKeyLeaf(BLOOD_SEARCH_KEY_INDEX, value, userId, 'add', { ...options, rootPath: resolveSearchKeyWriteRoot(options, userId) })
          )
        );
      })
    );

    const progress = Math.floor(((i + batchIds.length) / totalUsers) * 100);
    if (onProgress) onProgress(progress);
  }
};

const uploadChunkedSearchKeyIndexUpdates = async (userIds, totalUsers, buildUpdates, onProgress) => {
  if (!totalUsers) return;

  for (let i = 0; i < userIds.length; i += SEARCH_KEY_BATCH_UPLOAD_SIZE) {
    const batchIds = userIds.slice(i, i + SEARCH_KEY_BATCH_UPLOAD_SIZE);
    const chunkPayload = buildUpdates(batchIds);

    if (Object.keys(chunkPayload).length > 0) {
      // eslint-disable-next-line no-await-in-loop
      await update(ref2(database), chunkPayload);
    }

    const progress = Math.floor((Math.min(i + batchIds.length, totalUsers) / totalUsers) * 100);
    if (onProgress) onProgress(progress);
  }
};

export const createMaritalStatusSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [MARITAL_STATUS_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const maritalStatusValues = withoutEmptySearchKeyBucket(getMaritalStatusIndexSet(user), MARITAL_STATUS_SEARCH_KEY_INDEX);
        maritalStatusValues.forEach(maritalStatusValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${MARITAL_STATUS_SEARCH_KEY_INDEX}/${maritalStatusValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createCsectionSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [CSECTION_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const csectionValues = withoutEmptySearchKeyBucket(getCsectionIndexSet(user), CSECTION_SEARCH_KEY_INDEX);
        csectionValues.forEach(csectionValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${CSECTION_SEARCH_KEY_INDEX}/${csectionValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createContactSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [CONTACT_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const contactValues = getContactIndexSet(user);
        contactValues.forEach(contactValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${CONTACT_SEARCH_KEY_INDEX}/${contactValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createRoleSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [ROLE_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const roleValues = withoutEmptySearchKeyBucket(getRoleIndexSet(user), ROLE_SEARCH_KEY_INDEX);
        roleValues.forEach(roleValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${ROLE_SEARCH_KEY_INDEX}/${roleValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createUserIdSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [USER_ID_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const userIdValues = getUserIdIndexSet(user.userId || userId);
        userIdValues.forEach(userIdValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${USER_ID_SEARCH_KEY_INDEX}/${userIdValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createAgeSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [AGE_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const ageValues = withoutEmptySearchKeyBucket(getAgeIndexSet(user), AGE_SEARCH_KEY_INDEX);
        ageValues.forEach(ageValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${AGE_SEARCH_KEY_INDEX}/${ageValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createImtHeightWeightSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [IMT_SEARCH_KEY_INDEX, HEIGHT_SEARCH_KEY_INDEX, WEIGHT_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const imtValues = withoutEmptySearchKeyBucket(getImtIndexSet(user), IMT_SEARCH_KEY_INDEX);
        const heightValues = withoutEmptySearchKeyBucket(normalizeMetricIndexValues(user.height), HEIGHT_SEARCH_KEY_INDEX);
        const weightValues = withoutEmptySearchKeyBucket(normalizeMetricIndexValues(user.weight), WEIGHT_SEARCH_KEY_INDEX);
        imtValues.forEach(imtValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${IMT_SEARCH_KEY_INDEX}/${imtValue}/${userId}`] = true;
        });
        heightValues.forEach(heightValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${HEIGHT_SEARCH_KEY_INDEX}/${heightValue}/${userId}`] = true;
        });
        weightValues.forEach(weightValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${WEIGHT_SEARCH_KEY_INDEX}/${weightValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createReactionSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [REACTION_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const reactionValues = withoutEmptySearchKeyBucket(getReactionIndexSet(user), REACTION_SEARCH_KEY_INDEX);
        reactionValues.forEach(reactionValue => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${REACTION_SEARCH_KEY_INDEX}/${reactionValue}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createFieldCountSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [FIELD_COUNT_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const fieldCountValue = normalizeFieldCountSearchKeyIndexValue(user);
        acc[`${resolveSearchKeyWriteRoot(options, userId)}/${FIELD_COUNT_SEARCH_KEY_INDEX}/${fieldCountValue}/${userId}`] = true;
        return acc;
      }, {}),
    onProgress
  );
};


const createDerivedSearchKeyIndex = async (indexName, getIndexSet, onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [indexName]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        withoutEmptySearchKeyBucket(getIndexSet(user), indexName).forEach(value => {
          acc[`${resolveSearchKeyWriteRoot(options, userId)}/${indexName}/${value}/${userId}`] = true;
        });
        return acc;
      }, {}),
    onProgress
  );
};

export const createBmiSearchKeyIndex = (onProgress, options = {}) =>
  createDerivedSearchKeyIndex(BMI_SEARCH_KEY_INDEX, getBmiIndexSet, onProgress, options);

export const createCountrySearchKeyIndex = (onProgress, options = {}) =>
  createDerivedSearchKeyIndex(COUNTRY_SEARCH_KEY_INDEX, getCountryIndexSet, onProgress, options);

export const createLastActionSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [LAST_ACTION_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const bucket = normalizeLastActionSearchKeyBucket(user.lastAction);
        if (bucket === SEARCH_KEY_EMPTY_BUCKET) return acc;
        acc[`${resolveSearchKeyWriteRoot(options, userId)}/${LAST_ACTION_SEARCH_KEY_INDEX}/${bucket}/${userId}`] = true;
        return acc;
      }, {}),
    onProgress
  );
};


export const createGetInTouchSearchKeyIndex = async (onProgress, options = {}) => {
  const usersData = options?.usersData || (await loadProfilesFromNodesForIndexing());
  if (!usersData) return;

  const userIds = Object.keys(usersData);
  const totalUsers = userIds.length;
  if (totalUsers === 0) return;

  await resetSearchKeyIndexRoots(options, [GET_IN_TOUCH_SEARCH_KEY_INDEX]);

  await uploadChunkedSearchKeyIndexUpdates(
    userIds,
    totalUsers,
    batchIds =>
      batchIds.reduce((acc, userId) => {
        const user = usersData[userId] || {};
        const bucket = normalizeDateSearchKeyBucket(user.getInTouch);
        if (bucket === SEARCH_KEY_EMPTY_BUCKET) return acc;
        acc[`${resolveSearchKeyWriteRoot(options, userId)}/${GET_IN_TOUCH_SEARCH_KEY_INDEX}/${bucket}/${userId}`] = true;
        return acc;
      }, {}),
    onProgress
  );
};

const SEARCH_KEY_INDEX_TYPE_ALIASES = {
  imtHeightWeight: SEARCH_KEY_INDEX_TYPES.imtHeightWeight,
  fieldCount: SEARCH_KEY_INDEX_TYPES.fieldCount,
};

const normalizeSearchKeyIndexType = indexType =>
  SEARCH_KEY_INDEX_TYPE_ALIASES[indexType] || indexType;

const normalizeSearchKeyIndexTypes = indexTypes =>
  [...new Set((indexTypes || []).map(normalizeSearchKeyIndexType))];

const SEARCH_KEY_INDEX_BUILDERS = {
  [SEARCH_KEY_INDEX_TYPES.blood]: createSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.maritalStatus]: createMaritalStatusSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.csection]: createCsectionSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.contact]: createContactSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.role]: createRoleSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.userId]: createUserIdSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.age]: createAgeSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.imtHeightWeight]: createImtHeightWeightSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.reaction]: createReactionSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.fieldCount]: createFieldCountSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.lastAction]: createLastActionSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.getInTouch]: createGetInTouchSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.bmi]: createBmiSearchKeyIndex,
  [SEARCH_KEY_INDEX_TYPES.country]: createCountrySearchKeyIndex,
};

/**
 * Перебудувати обрані індекси `searchKey`.
 *
 * Прогін один на всю колекцію, і це не оптимізація: колекція у вебі одна, а
 * два корені `searchKey` — лише розкладка за форматом id. Два прогони (по
 * одному «на колекцію») читали б ті самі вузли двічі й писали б у той самий
 * індекс двічі.
 */
export const createSelectedSearchKeyIndexes = async (indexTypes = [], onProgress, options = {}) => {
  if (!Array.isArray(indexTypes) || indexTypes.length === 0) return;

  const uniqueIndexTypes = normalizeSearchKeyIndexTypes(indexTypes).filter(indexType => SEARCH_KEY_INDEX_BUILDERS[indexType]);
  if (!uniqueIndexTypes.length) return;

  // Індекс будується з того ж джерела, з якого читає застосунок. Читати тут
  // legacy-колекцію означало б індексувати те, чого веб уже не показує.
  const usersData = await loadProfilesFromNodesForIndexing({
    maxAgeMs: SEARCH_INDEX_COLLECTION_CACHE_TTL_MS,
  });

  if (!usersData) return;

  for (let index = 0; index < uniqueIndexTypes.length; index += 1) {
    const indexType = uniqueIndexTypes[index];
    const progressReporter =
      typeof onProgress === 'function'
        ? progress => {
            const overallProgress = Math.floor(((index + progress / 100) / uniqueIndexTypes.length) * 100);
            onProgress(overallProgress, {
              indexType,
              indexNumber: index + 1,
              totalIndexes: uniqueIndexTypes.length,
              indexProgress: progress,
            });
          }
        : undefined;

    // eslint-disable-next-line no-await-in-loop
    await SEARCH_KEY_INDEX_BUILDERS[indexType](progressReporter, { usersData, ...options });
  }
};

const toPlainObjectFromSetMap = indexMap =>
  Object.entries(indexMap).reduce((acc, [key, value]) => {
    if (value instanceof Set) {
      const ids = [...value].filter(Boolean);
      if (ids.length === 1) {
        acc[key] = ids[0];
      } else if (ids.length > 1) {
        acc[key] = ids;
      }
      return acc;
    }

    if (value && typeof value === 'object') {
      const nested = toPlainObjectFromSetMap(value);
      if (nested && Object.keys(nested).length > 0) {
        acc[key] = nested;
      }
    }

    return acc;
  }, {});

/**
 * Індекс `searchId` у новій формі: `{значення}: { поле: id | [id, ...] }`.
 *
 * `toPlainObjectFromSetMap` спускається вглиб сам, тож вкладеність тут коштує
 * рівно один додатковий рівень мапи — і нічого більше.
 */
export const buildSearchIdIndexPayloadFromCollections = collectionsMap => {
  const searchIdMap = {};

  Object.entries(collectionsMap || {}).forEach(([, usersMap]) => {
    Object.entries(usersMap || {}).forEach(([userId, userData]) => {
      if (!userId || !userData || typeof userData !== 'object') return;

      keysToCheck.forEach(key => {
        const candidates = extractIndexableFieldValues(userData[key]).flatMap(value =>
          buildSearchIndexCandidates(key, normalizeSearchIdInput(key, value))
        );
        candidates.forEach(candidate => {
          if (!candidate) return;
          const valueKey = encodeKey(String(candidate)).toLowerCase();
          if (!valueKey) return;
          if (!searchIdMap[valueKey]) {
            searchIdMap[valueKey] = {};
          }
          if (!searchIdMap[valueKey][key]) {
            searchIdMap[valueKey][key] = new Set();
          }
          searchIdMap[valueKey][key].add(userId);
        });
      });
    });
  });

  return toPlainObjectFromSetMap(searchIdMap);
};

const resolveSearchKeyValuesByIndexType = (indexType, userId, userData) => {
  if (indexType === SEARCH_KEY_INDEX_TYPES.blood) {
    return [{ indexName: BLOOD_SEARCH_KEY_INDEX, values: [...getBloodIndexSet(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.maritalStatus) {
    return [{ indexName: MARITAL_STATUS_SEARCH_KEY_INDEX, values: [...getMaritalStatusIndexSet(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.csection) {
    return [{ indexName: CSECTION_SEARCH_KEY_INDEX, values: [...getCsectionIndexSet(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.contact) {
    return [{ indexName: CONTACT_SEARCH_KEY_INDEX, values: [...getContactIndexSet(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.role) {
    return [{ indexName: ROLE_SEARCH_KEY_INDEX, values: [...getRoleIndexSet(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.userId) {
    return [{ indexName: USER_ID_SEARCH_KEY_INDEX, values: [...getUserIdIndexSet(userData?.userId || userId)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.age) {
    return [{ indexName: AGE_SEARCH_KEY_INDEX, values: [...getAgeIndexSet(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.imtHeightWeight) {
    return [
      { indexName: IMT_SEARCH_KEY_INDEX, values: [...getImtIndexSet(userData)] },
      { indexName: HEIGHT_SEARCH_KEY_INDEX, values: [...normalizeMetricIndexValues(userData?.height)] },
      { indexName: WEIGHT_SEARCH_KEY_INDEX, values: [...normalizeMetricIndexValues(userData?.weight)] },
    ];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.reaction) {
    return [{ indexName: REACTION_SEARCH_KEY_INDEX, values: [...getReactionIndexSet(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.fieldCount) {
    return [{ indexName: FIELD_COUNT_SEARCH_KEY_INDEX, values: [normalizeFieldCountSearchKeyIndexValue(userData)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.lastAction) {
    return [{ indexName: LAST_ACTION_SEARCH_KEY_INDEX, values: [normalizeLastActionSearchKeyBucket(userData?.lastAction)] }];
  }
  if (indexType === SEARCH_KEY_INDEX_TYPES.getInTouch) {
    return [{ indexName: GET_IN_TOUCH_SEARCH_KEY_INDEX, values: [normalizeDateSearchKeyBucket(userData?.getInTouch)] }];
  }
  return [];
};

export const buildSearchKeyIndexPayloadFromCollections = (collectionsMap, indexTypes = []) => {
  const uniqueIndexTypes = normalizeSearchKeyIndexTypes(indexTypes).filter(indexType => Boolean(SEARCH_KEY_INDEX_BUILDERS[indexType]));
  if (!uniqueIndexTypes.length) return {};

  const payload = {};
  const assignNestedLeaf = (target, pathSegments, leafValue) => {
    if (!target || !Array.isArray(pathSegments) || pathSegments.length === 0) return;
    let node = target;
    pathSegments.forEach((segment, index) => {
      if (!segment) return;
      const isLeaf = index === pathSegments.length - 1;
      if (isLeaf) {
        node[segment] = leafValue;
        return;
      }
      if (!node[segment] || typeof node[segment] !== 'object') {
        node[segment] = {};
      }
      node = node[segment];
    });
  };

  // Окремого кореня для мапи з назвою `users` тут більше немає: її приносив
  // локальний `users.json`, а з колекцією `users` застосунок не працює. Мапи
  // приходять зі зведених вузлів (`{ profiles }`), і всі лягають в один корінь.
  Object.entries(collectionsMap || {}).forEach(([, usersMap]) => {
    Object.entries(usersMap || {}).forEach(([userId, userData]) => {
      if (!userId || !userData || typeof userData !== 'object') return;

      uniqueIndexTypes.forEach(indexType => {
        const entries = resolveSearchKeyValuesByIndexType(indexType, userId, userData);
        entries.forEach(({ indexName, values }) => {
          values.filter(Boolean).forEach(value => {
            assignNestedLeaf(payload, [indexName, value, userId], true);
          });
        });
      });
    });
  });

  return payload;
};

const SEARCH_KEY_POINT_MEMBERSHIP_CONCURRENCY = 12;

/*
 * Читач «Списку» на `AddNewProfile` (`utils/cardListEngine`): сторінка
 * карток, упорядкованих за полем запиту (`utils/cardListQuery`).
 *
 * Поле читається тим способом, яким база вміє його впорядкувати сама:
 *
 * - `ownerValue` — позначка читача (`multiData/getInTouch/{власник}`,
 *   `.indexOn: ".value"`): `orderByValue()` у межах діапазону;
 * - `child` — поле вузла анкети з `.indexOn` у правилах
 *   (`profileWorkflow/lastAction`, `profileTechnical/lastLogin`,
 *   `matchingCards/feedDate`…): `orderByChild()`;
 * - `ownerMap` — мапа читача без індексу (обрані, «не цікаві»): вона і є
 *   перелік, у памʼяті екрана вона вже лежить, тож сторінка ріжеться тут;
 * - `key` — ключ картки `matchingCards`.
 *
 * Сторінка будь-якого поля — один запит, і нічого понад неї. Курсор — пара
 * (значення, ключ) останнього відданого рядка: між сторінками адмін ставить і
 * знімає позначки, і зсув з'їхав би. Рядки, що в діапазон бази потрапили
 * рядковим порівнянням, але значенням поля не є (нотатка в даті дзвінка),
 * відсіює двигун; курсор їх однаково проходить, інакше сторінка застрягла б.
 */

/*
 * Скільки рядків питати, щоб і сторінку віддати, і чесно відповісти на «чи
 * є далі». Без курсора — сторінка плюс один рядок-розвідник. З курсором
 * «не включно» (`startAfter`/`endBefore`) — ще на один більше: SDK шле межу
 * як невключну (`sin`/`ein: false`), а сервер усе одно рахує ліміт разом із
 * рядком на межі й віддає на один рядок менше. Без цієї поправки друга
 * сторінка з повним лімітом виглядала останньою — колишній GITnew зупинявся
 * на сороковій картці, хоч позначок було більше. З `+ 2` відповідь точна за
 * обох поведінок сервера: зайвий рядок у видачу не йде.
 */
const readLimitForCursorPage = (safeLimit, hasCursor) => safeLimit + (hasCursor ? 2 : 1);

// Порівняння в тому порядку, в якому рядки впорядковує RTDB, — за кодами
// символів, а не за абеткою мови: `localeCompare` ставив би `a` перед `B`.
const compareCodeUnits = (left, right) => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

/*
 * Межі типу, коли діапазон запиту межі не ставить. Дата — рядок, і
 * `startAt('')` відсікає все не-рядкове (`false` у `feedDate`, `null`), а
 * верхня межа — обʼєкти й нотатки літерами; рівно `''` знизу — ще й умова
 * кореневого правила `matchingCards` для читача без адмінських прав. Мітка
 * часу — число, і межі чисел відсікають рядки та обʼєкти.
 */
const CARD_LIST_TYPE_EDGES = {
  date: { from: '', to: '2100-01-01' },
  timestamp: { from: 0, to: Number.MAX_SAFE_INTEGER },
  key: {},
};

const parseCardListCursor = cursor => {
  if (!cursor) return null;
  try {
    const parsed = typeof cursor === 'string' ? JSON.parse(cursor) : cursor;
    if (parsed && parsed.value !== undefined && parsed.value !== null) {
      return { value: parsed.value, key: String(parsed.key || '') };
    }
  } catch {
    // Не наш курсор — попередні версії екрана гортали зсувом.
  }
  return null;
};

const serializeCardListCursor = row => (row ? JSON.stringify({ value: row.value, key: row.userId }) : null);

const finishCardListPage = (rows, safeLimit) => {
  const page = rows.slice(0, safeLimit);
  return {
    rows: page,
    nextCursor: serializeCardListCursor(page[page.length - 1]),
    hasMore: rows.length > safeLimit,
  };
};

/**
 * Та сама сторінка, але з мапи власника — шлях для вузла, у якому ще лежить
 * стара, перевернута форма запису (див. `ownerGetInTouchHasLegacyGroups`).
 * Нарізка повторює те, що в швидкому шляху робить база: діапазон, сортування
 * за парою (значення, ключ) і відсікання строго за курсором.
 */
const sliceOwnerGetInTouchMapRange = (map, { from, to, latestFirst, cursor, readLimit }) => {
  const rows = Object.entries(map || {})
    .filter(([, value]) => typeof value === 'string' && (!from || value >= from) && (!to || value <= to))
    .map(([userId, getInTouch]) => ({ userId, getInTouch }))
    .sort((a, b) => compareCodeUnits(a.getInTouch, b.getInTouch) || compareCodeUnits(a.userId, b.userId));
  const ordered = latestFirst ? rows.reverse() : rows;
  const afterCursor = cursor
    ? ordered.filter(row => (latestFirst
      ? row.getInTouch < cursor.value || (row.getInTouch === cursor.value && row.userId < cursor.key)
      : row.getInTouch > cursor.value || (row.getInTouch === cursor.value && row.userId > cursor.key)))
    : ordered;
  return afterCursor.slice(0, readLimit);
};

const readOwnerValuePage = async ({ direction, bounds, cursor, limit }) => {
  const ownerId = auth.currentUser?.uid || '';
  if (!ownerId) return { rows: [], nextCursor: null, hasMore: false };
  const safeLimit = Math.max(1, Number(limit) || PAGE_SIZE);
  const position = parseCardListCursor(cursor);
  const readLimit = readLimitForCursorPage(safeLimit, Boolean(position));
  const latestFirst = direction === 'desc';
  const from = bounds.from ?? CARD_LIST_TYPE_EDGES.date.from;
  const to = bounds.to ?? CARD_LIST_TYPE_EDGES.date.to;

  // Проба форми запису йде **разом** зі сторінкою, а не перед нею: поставлена
  // попереду, вона додавала б послідовний круг на перше малювання — кожній
  // сесії, заради випадку, якого в більшості власників немає. На старій формі
  // впорядкований запит однаково вертає порожньо (обʼєкти лежать за межею).
  const [hasLegacyGroups, sortedRows] = await Promise.all([
    ownerGetInTouchHasLegacyGroups(ownerId),
    readOwnerGetInTouchSorted(ownerId, {
      from,
      to,
      limit: readLimit,
      latestFirst,
      before: latestFirst ? position : null,
      after: latestFirst ? null : position,
    }),
  ]);
  const rows = hasLegacyGroups
    ? sliceOwnerGetInTouchMapRange(await readOwnerGetInTouchMap(ownerId), { from, to, latestFirst, cursor: position, readLimit })
    : sortedRows;

  // Позначку цих карток база щойно віддала — анкета (`readProfileFromNodes`)
  // не питає її вдруге точковим читанням.
  primeOwnerValuePoints(OWNER_GET_IN_TOUCH_PATH, ownerId, rows.map(row => [row.userId, row.getInTouch]));
  return finishCardListPage(rows.map(row => ({ userId: row.userId, value: row.getInTouch })), safeLimit);
};

const readChildValuePage = async ({ field, direction, bounds, cursor, limit }) => {
  const { path, child } = field.source;
  const edges = CARD_LIST_TYPE_EDGES[field.type] || {};
  const safeLimit = Math.max(1, Number(limit) || PAGE_SIZE);
  const position = parseCardListCursor(cursor);
  const readLimit = readLimitForCursorPage(safeLimit, Boolean(position));
  const from = bounds.from ?? edges.from;
  const to = bounds.to ?? edges.to;

  const constraints = [orderByChild(child)];
  if (direction === 'desc') {
    constraints.push(startAt(from));
    // Курсор сильніший за верхню межу: він уже стоїть усередині неї, а два
    // обмеження зверху в одному запиті база не приймає.
    constraints.push(position ? endBefore(position.value, position.key) : endAt(to));
    constraints.push(limitToLast(readLimit));
  } else {
    constraints.push(position ? startAfter(position.value, position.key) : startAt(from));
    constraints.push(endAt(to));
    constraints.push(limitToFirst(readLimit));
  }

  const snapshot = await get(query(ref2(database, path), ...constraints));
  const rows = [];
  // Блокове тіло навмисно: `forEach` знімка перериває обхід, щойно колбек
  // вернув truthy, а `push` вертає нову довжину масиву.
  snapshot.forEach(item => {
    rows.push({ userId: item.key, value: item.val()?.[child] });
  });
  // База віддає за зростанням навіть на `limitToLast`.
  if (direction === 'desc') rows.reverse();
  return finishCardListPage(rows, safeLimit);
};

/**
 * Сторінка мапи читача (обрані, «не цікаві»). Мапа без індексу, тож база
 * однаково віддала б її цілком; у памʼяті екрана вона вже є
 * (`favoriteUsersData`), і сторінка ріжеться тут — нуль запитів. Порядок —
 * за часом реакції; старі записи без часу (`true`, код анкети) стоять після
 * датованих. Курсор — та сама пара, що й у бази, а не зсув: зняте серце на
 * першій сторінці інакше з'їдало б картку на другій.
 */
const readOwnerMapPage = ({ map, direction, bounds, cursor, limit }) => {
  const safeLimit = Math.max(1, Number(limit) || PAGE_SIZE);
  const latestFirst = direction === 'desc';
  // Ключ сортування: датовані (0) перед недатованими (1), далі час у
  // напрямку списку, далі id — повний порядок, тож курсор однозначний.
  const sortKey = row => [row.at === null ? 1 : 0, row.at === null ? 0 : (latestFirst ? -row.at : row.at), row.userId];
  const compare = (left, right) => {
    const a = sortKey(left);
    const b = sortKey(right);
    return (a[0] - b[0]) || (a[1] - b[1]) || compareCodeUnits(a[2], b[2]);
  };
  const rows = Object.entries(map || {})
    .filter(([, value]) => Boolean(value))
    .map(([userId, value]) => ({ userId, value, at: readFieldTimestamp(value) }))
    .filter(row => (bounds.from === undefined || (row.at !== null && row.at >= bounds.from))
      && (bounds.to === undefined || (row.at !== null && row.at <= bounds.to)))
    .sort(compare);

  const position = parseCardListCursor(cursor);
  const afterCursor = position
    ? rows.filter(row => compare(row, { userId: position.key, at: readFieldTimestamp(position.value) }) > 0)
    : rows;
  return {
    ...finishCardListPage(afterCursor.slice(0, safeLimit + 1).map(({ userId, value }) => ({ userId, value })), safeLimit),
    local: true,
  };
};

/**
 * Сторінка ключів `matchingCards` — і поле «Ключ картки», і потік «без
 * значення»: `matchingCards` є в кожної анкети, тож це повний перелік.
 *
 * Картку база однаково віддає цілком (лише ключів RTDB не віддає), тож поле,
 * яке лежить у самій картці (`feedDate`), їде з рядком (`known`) — потоку
 * «без значення» не треба питати його вдруге. Решту полів двигун питає
 * точково (`readCardListFieldValues`).
 */
export const readCardListKeyPage = async ({ direction = 'asc', cursor = null, limit = PAGE_SIZE, fieldKey = null } = {}) => {
  const safeLimit = Math.max(1, Number(limit) || PAGE_SIZE);
  const position = cursor ? String(cursor) : '';
  const readLimit = readLimitForCursorPage(safeLimit, Boolean(position));
  const field = fieldKey ? getCardListField(fieldKey) : null;
  const carriedChild = field?.source.kind === 'child' && field.source.path === PROFILE_NODES.matchingCards
    ? field.source.child
    : null;
  const constraints = [orderByKey()];
  if (direction === 'desc') {
    if (position) constraints.push(endBefore(position));
    constraints.push(limitToLast(readLimit));
  } else {
    if (position) constraints.push(startAfter(position));
    constraints.push(limitToFirst(readLimit));
  }

  const snapshot = await get(query(ref2(database, PROFILE_NODES.matchingCards), ...constraints));
  const rows = [];
  snapshot.forEach(item => {
    rows.push(carriedChild
      ? { userId: item.key, value: item.val()?.[carriedChild], known: true }
      : { userId: item.key, value: item.key });
  });
  if (direction === 'desc') rows.reverse();
  const page = rows.slice(0, safeLimit);
  return {
    rows: page,
    nextCursor: page.length ? page[page.length - 1].userId : null,
    hasMore: rows.length > safeLimit,
  };
};

/** Сторінка значень поля запиту — одна точка входу для будь-якого поля. */
export const readCardListValuePage = async ({ query: rawQuery, bounds = {}, cursor = null, limit = PAGE_SIZE, maps = {} } = {}) => {
  const cardQuery = normalizeCardListQuery(rawQuery);
  const field = getCardListField(cardQuery.field);
  const options = { field, direction: cardQuery.direction, bounds, cursor, limit };
  switch (field.source.kind) {
    case 'ownerValue': return readOwnerValuePage(options);
    case 'child': return readChildValuePage(options);
    case 'ownerMap': return readOwnerMapPage({ ...options, map: maps[field.source.map] });
    default: return readCardListKeyPage({ direction: cardQuery.direction, cursor, limit });
  }
};

// Від скількох карток за раз значення поля вузла дешевше взяти відрізком
// ключів, ніж точковими читаннями.
const CARD_LIST_RANGE_PROBE_MIN = 8;

// Від скількох карток за раз мапа власника дешевша за точкові читання.
// Вузький фільтр змушує потік «без значення» перебирати сотні карток заради
// сторінки, і по читанню позначки на кожну це було більшістю ціни сторінки;
// мапа — одне читання на вкладку, і далі з неї ж бере позначку анкета.
const CARD_LIST_MARKS_MAP_THRESHOLD = 40;

/**
 * Свіжі значення поля для кількох карток — потік «без значення» питає їх,
 * щоб відкинути картку зі значенням ще до анкети. Позначка власника —
 * точково (`readOwnerValueForProfile`, памʼять та сама, з якої анкета бере
 * позначку) або мапою, коли карток багато; поле вузла — точковим читанням
 * самого поля, а не анкети.
 */
export const readCardListFieldValues = async (fieldKey, ids, { maps = {} } = {}) => {
  const field = getCardListField(fieldKey);
  const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!uniqueIds.length) return {};

  if (field.source.kind === 'ownerMap') {
    const map = maps[field.source.map] || {};
    return Object.fromEntries(uniqueIds.map(id => [id, map[id]]));
  }

  if (field.source.kind === 'ownerValue') {
    const ownerId = auth.currentUser?.uid || '';
    if (!ownerId) return {};
    if (uniqueIds.length >= CARD_LIST_MARKS_MAP_THRESHOLD) {
      const map = await readOwnerGetInTouchMap(ownerId);
      return Object.fromEntries(uniqueIds.map(id => [id, map?.[id]]));
    }
    const entries = await Promise.all(uniqueIds.map(async id => {
      const mark = await readOwnerValueForProfile(OWNER_GET_IN_TOUCH_PATH, ownerId, id, {
        hasLegacyGroups: ownerGetInTouchHasLegacyGroups,
      });
      return [id, mark.found ? mark.value : undefined];
    }));
    return Object.fromEntries(entries);
  }

  if (field.source.kind === 'child') {
    const { path, child } = field.source;
    // Порція карток потоку «без значення» — сусіди за ключем, тож їхні вузли
    // лежать одним відрізком і читаються одним запитом за ключами, а не
    // запитом на кожну картку: поле, яке є майже в усіх (остання дія),
    // інакше коштувало тисячу точкових читань на сторінку. Ключ, схожий на
    // ціле число, RTDB ставить в інший порядок, ніж рядкове порівняння, — для
    // такої порції відрізок не рахується, і значення питаються поштучно.
    const sortedIds = [...uniqueIds].sort(compareCodeUnits);
    const canReadRange = sortedIds.length >= CARD_LIST_RANGE_PROBE_MIN && !sortedIds.some(id => /^-?\d{1,10}$/.test(id));
    if (canReadRange) {
      const snapshot = await get(query(
        ref2(database, path),
        orderByKey(),
        startAt(sortedIds[0]),
        endAt(sortedIds[sortedIds.length - 1]),
      ));
      const nodes = {};
      snapshot.forEach(item => {
        nodes[item.key] = item.val();
      });
      return Object.fromEntries(uniqueIds.map(id => [id, nodes[id]?.[child]]));
    }
    const entries = await Promise.all(uniqueIds.map(async id => {
      const snapshot = await get(ref2(database, `${path}/${id}/${child}`));
      return [id, snapshot.exists() ? snapshot.val() : undefined];
    }));
    return Object.fromEntries(entries);
  }

  return {};
};

// The getInTouch deck pages both collections at once, so its bulk reads span both
// roots. Per-card checks must not: they resolve the one root that can hold the id
// (see resolveSearchKeyRootForUserId) instead of asking both and paying twice.
const SEARCH_KEY_INDEXED_ROOT_PATHS = SEARCH_KEY_INDEX_ROOT_PATHS;

const collectIdsFromSearchKeyBucketSnapshot = (snapshot, idSet) => {
  if (!snapshot.exists()) return;
  Object.keys(snapshot.val() || {}).forEach(userId => {
    if (userId) idSet.add(userId);
  });
};

const readSearchKeyBucketsForGroup = async ({ indexName, buckets = [], rootPaths = SEARCH_KEY_INDEXED_ROOT_PATHS, debugLog = null }) => {
  const uniqueBuckets = [...new Set((buckets || []).filter(bucket => bucket !== undefined && bucket !== null && String(bucket).trim()).map(String))];
  const ids = new Set();

  if (!indexName || uniqueBuckets.length === 0) {
    return ids;
  }

  const reads = [];
  rootPaths.forEach(rootPath => {
    uniqueBuckets.forEach(bucket => {
      reads.push({
        rootPath,
        bucket,
        promise: get(ref2(database, `${rootPath}/${indexName}/${bucket}`)),
      });
    });
  });

  const snapshots = await Promise.all(reads.map(read => read.promise));
  snapshots.forEach((snapshot, index) => {
    const beforeCount = ids.size;
    collectIdsFromSearchKeyBucketSnapshot(snapshot, ids);
    if (typeof debugLog === 'function') {
      debugLog('groupBucketRead', {
        group: indexName,
        rootPath: reads[index].rootPath,
        bucket: reads[index].bucket,
        exists: snapshot.exists(),
        addedCount: ids.size - beforeCount,
        totalGroupIdsCount: ids.size,
      });
    }
  });

  return ids;
};

const getSelectedFilterKeys = filterMap => {
  if (!hasExplicitFilterSelection(filterMap)) return null;
  return Object.entries(filterMap || {})
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => key);
};

const getSelectedImtSearchKeyBuckets = imtFilters => {
  const selectedBuckets = getSelectedFilterKeys(imtFilters);
  if (!selectedBuckets) return null;

  return selectedBuckets.map(bucket => (bucket === 'other' ? '?' : bucket));
};

// A group carries the plan that says how to reach the index for it, so the point
// check and the bulk read agree on which buckets to touch and what a hit means.
const withSearchKeyReadPlan = group => {
  if (!group?.indexName) return group;
  const plan = planSearchKeyBucketRead({
    indexName: group.indexName,
    allBuckets: group.allBuckets || group.buckets,
    selectedBuckets: group.buckets,
  });
  return { ...group, readMode: plan.mode, readBuckets: plan.buckets };
};

const createPointCheckSearchKeyGroup = ({
  filterSettings,
  filterName,
  indexName,
  buckets,
  isAllowedByFilters,
}) => {
  if (!hasExplicitFilterSelection(filterSettings?.[filterName])) return null;
  const selectedBuckets = (buckets || [])
    .filter(bucket => isAllowedByFilters(bucket, filterSettings))
    .map(String);

  return withSearchKeyReadPlan({
    key: filterName,
    indexName,
    buckets: selectedBuckets,
    allBuckets: (buckets || []).map(String),
    supportsPointCheck: true,
    readIds: ({ debugLog }) => readSearchKeyBucketsForGroup({ indexName, buckets: selectedBuckets, debugLog }),
  });
};

const getWeightFilterBucket = weightValue => {
  if (!Number.isFinite(weightValue) || weightValue <= 0) return null;
  if (weightValue < 55) return 'lt55';
  if (weightValue <= 69) return '55_69';
  if (weightValue <= 84) return '70_84';
  return '85_plus';
};

const collectWeightIdsByFilters = async (weightFilters, rootPaths = SEARCH_KEY_INDEXED_ROOT_PATHS) => {
  const shouldApplyWeight = hasExplicitFilterSelection(weightFilters);
  if (!shouldApplyWeight) return null;

  const selectedBuckets = Object.entries(weightFilters || {})
    .filter(([, enabled]) => enabled)
    .map(([bucket]) => bucket);

  if (selectedBuckets.length === 0) return new Set();
  if (selectedBuckets.includes('no') || selectedBuckets.includes('empty')) return null;

  const selectedSet = new Set(selectedBuckets);
  const weightIds = new Set();
  const snapshots = await Promise.all(
    rootPaths.map(rootPath => get(ref2(database, `${rootPath}/${WEIGHT_SEARCH_KEY_INDEX}`)))
  );

  snapshots.forEach(snapshot => {
    if (!snapshot.exists()) return;

    Object.entries(snapshot.val() || {}).forEach(([storedWeight, usersMap]) => {
      const parsedWeight = Number.parseFloat(String(storedWeight || '').replace(',', '.'));
      let bucket = getWeightFilterBucket(parsedWeight);
      if (!bucket && storedWeight === '?') bucket = 'other';
      if (!bucket && storedWeight === 'no') bucket = 'no';
      if (!bucket || !selectedSet.has(bucket)) return;
      Object.keys(usersMap || {}).forEach(userId => {
        if (userId) weightIds.add(userId);
      });
    });
  });

  return weightIds;
};

const collectLastActionIdsByFilters = async (lastActionFilters, rootPaths = SEARCH_KEY_INDEXED_ROOT_PATHS) => {
  const shouldApplyLastAction = hasExplicitFilterSelection(lastActionFilters);
  if (!shouldApplyLastAction) return null;
  // Cards that never acted are absent from the index, not in a `no` bucket.
  if (lastActionFilters?.no || lastActionFilters?.empty) return null;

  const selected = key => Boolean(lastActionFilters?.[key]);
  const lastActionIds = new Set();
  const requests = [];
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  const addRangeRequest = (daysBack, rootPath) => {
    const startDate = new Date(todayStart);
    startDate.setDate(todayStart.getDate() - daysBack);
    requests.push(
      get(
        query(
          ref2(database, `${rootPath}/${LAST_ACTION_SEARCH_KEY_INDEX}`),
          orderByKey(),
          startAt(`${AGE_DATE_PREFIX}${toIsoDate(startDate)}`),
          endAt(`${AGE_DATE_PREFIX}${toIsoDate(todayStart)}`)
        )
      )
    );
  };

  rootPaths.forEach(rootPath => {
    if (selected('today')) addRangeRequest(0, rootPath);
    if (selected('yesterday')) {
      const yesterday = new Date(todayStart);
      yesterday.setDate(todayStart.getDate() - 1);
      requests.push(
        get(
          query(
            ref2(database, `${rootPath}/${LAST_ACTION_SEARCH_KEY_INDEX}`),
            orderByKey(),
            startAt(`${AGE_DATE_PREFIX}${toIsoDate(yesterday)}`),
            endAt(`${AGE_DATE_PREFIX}${toIsoDate(yesterday)}`)
          )
        )
      );
    }
    if (selected('last3days')) addRangeRequest(3, rootPath);
    if (selected('last7days')) addRangeRequest(7, rootPath);
    if (selected('last14days')) addRangeRequest(14, rootPath);
    if (selected('last30days')) addRangeRequest(30, rootPath);
    if (selected('?')) requests.push(get(ref2(database, `${rootPath}/${LAST_ACTION_SEARCH_KEY_INDEX}/?`)));
  });

  const snapshots = await Promise.all(requests);
  snapshots.forEach(snapshot => {
    if (!snapshot.exists()) return;
    if (snapshot.key === LAST_ACTION_SEARCH_KEY_INDEX) {
      snapshot.forEach(bucketSnapshot => collectIdsFromSearchKeyBucketSnapshot(bucketSnapshot, lastActionIds));
      return;
    }
    collectIdsFromSearchKeyBucketSnapshot(snapshot, lastActionIds);
  });

  return lastActionIds;
};

export const buildActiveSearchKeyFilterGroups = (filterSettings = {}, { favoritesMap = {}, dislikedMap = {} } = {}) => {
  const groups = [];
  const addGroup = group => {
    if (group) groups.push(group);
  };

  addGroup(createPointCheckSearchKeyGroup({
    filterSettings,
    filterName: 'maritalStatus',
    indexName: MARITAL_STATUS_SEARCH_KEY_INDEX,
    buckets: MARITAL_STATUS_SEARCH_KEY_BUCKETS,
    isAllowedByFilters: isMaritalStatusBucketAllowedByFilters,
  }));

  addGroup(createPointCheckSearchKeyGroup({
    filterSettings,
    filterName: 'csection',
    indexName: CSECTION_SEARCH_KEY_INDEX,
    buckets: ['cs2plus', 'cs1', 'cs0', 'no', 'other'],
    isAllowedByFilters: (bucket, settings) => Boolean(settings?.csection?.[bucket]),
  }));

  if (hasExplicitFilterSelection(filterSettings?.age)) {
    groups.push({
      key: 'age',
      indexName: AGE_SEARCH_KEY_INDEX,
      buckets: getSelectedFilterKeys(filterSettings.age) || [],
      readIds: () => collectAgeIdsByFilters(filterSettings.age, SEARCH_KEY_INDEXED_ROOT_PATHS),
    });
  }

  if (hasExplicitFilterSelection(filterSettings?.bloodGroup) || hasExplicitFilterSelection(filterSettings?.rh)) {
    const bloodBuckets = BLOOD_SEARCH_KEY_BUCKETS.filter(bucket => isBucketAllowedByFilters(bucket, filterSettings));
    groups.push(withSearchKeyReadPlan({
      key: 'blood',
      indexName: BLOOD_SEARCH_KEY_INDEX,
      buckets: bloodBuckets,
      allBuckets: BLOOD_SEARCH_KEY_BUCKETS,
      supportsPointCheck: true,
      readIds: ({ debugLog }) => readSearchKeyBucketsForGroup({ indexName: BLOOD_SEARCH_KEY_INDEX, buckets: bloodBuckets, debugLog }),
    }));
  }

  addGroup(createPointCheckSearchKeyGroup({
    filterSettings,
    filterName: 'userId',
    indexName: USER_ID_SEARCH_KEY_INDEX,
    buckets: USER_ID_SEARCH_KEY_BUCKETS,
    isAllowedByFilters: isUserIdBucketAllowedByFilters,
  }));

  addGroup(createPointCheckSearchKeyGroup({
    filterSettings,
    filterName: 'role',
    indexName: ROLE_SEARCH_KEY_INDEX,
    buckets: ROLE_SEARCH_KEY_BUCKETS,
    isAllowedByFilters: isRoleBucketAllowedByFilters,
  }));

  if (hasExplicitFilterSelection(filterSettings?.weight)) {
    groups.push({
      key: 'weight',
      indexName: WEIGHT_SEARCH_KEY_INDEX,
      buckets: getSelectedFilterKeys(filterSettings.weight) || [],
      readIds: () => collectWeightIdsByFilters(filterSettings.weight, SEARCH_KEY_INDEXED_ROOT_PATHS),
    });
  }

  if (hasExplicitFilterSelection(filterSettings?.height)) {
    groups.push({
      key: 'height',
      indexName: HEIGHT_SEARCH_KEY_INDEX,
      buckets: getSelectedFilterKeys(filterSettings.height) || [],
      readIds: () => collectHeightIdsByFilters(filterSettings.height, SEARCH_KEY_INDEXED_ROOT_PATHS),
    });
  }

  if (hasExplicitFilterSelection(filterSettings?.imt)) {
    groups.push(withSearchKeyReadPlan({
      key: 'imt',
      indexName: IMT_SEARCH_KEY_INDEX,
      buckets: getSelectedImtSearchKeyBuckets(filterSettings.imt) || [],
      allBuckets: IMT_SEARCH_KEY_BUCKETS,
      supportsPointCheck: true,
      readIds: () => collectImtIdsByFilters(filterSettings.imt, SEARCH_KEY_INDEXED_ROOT_PATHS),
    }));
  }

  addGroup(createPointCheckSearchKeyGroup({
    filterSettings,
    filterName: 'contact',
    indexName: CONTACT_SEARCH_KEY_INDEX,
    buckets: CONTACT_SEARCH_KEY_BUCKETS,
    isAllowedByFilters: isContactBucketAllowedByFilters,
  }));

  if (hasExplicitFilterSelection(filterSettings?.fields)) {
    groups.push({
      key: 'fields',
      indexName: FIELD_COUNT_SEARCH_KEY_INDEX,
      buckets: getSelectedFilterKeys(filterSettings.fields) || [],
      readIds: () => collectFieldCountIdsByFilters(filterSettings.fields, SEARCH_KEY_INDEXED_ROOT_PATHS),
    });
  }

  if (hasExplicitFilterSelection(filterSettings?.lastAction)) {
    groups.push({
      key: 'lastAction',
      indexName: LAST_ACTION_SEARCH_KEY_INDEX,
      buckets: getSelectedFilterKeys(filterSettings.lastAction) || [],
      readIds: () => collectLastActionIdsByFilters(filterSettings.lastAction, SEARCH_KEY_INDEXED_ROOT_PATHS),
    });
  }

  if (hasExplicitFilterSelection(filterSettings?.reaction)) {
    groups.push({
      key: 'reaction',
      indexName: REACTION_SEARCH_KEY_INDEX,
      buckets: getSelectedFilterKeys(filterSettings.reaction) || [],
      readIds: () => collectReactionIdsByFilters(
        filterSettings.reaction,
        { favoritesMap, dislikedMap },
        SEARCH_KEY_INDEXED_ROOT_PATHS,
      ),
    });
  }

  return groups;
};

// A group used to be pushed out of the point-check path once its selection covered
// most of the vocabulary, because checking it meant reading the bulk buckets. The
// read plan removes that cost - a wide selection is answered by checking the few
// buckets it rejects - so the only group left for the post-filter is one the index
// genuinely cannot express.
const isBroadSearchKeyPointGroup = group => group?.readMode === 'defer' || group?.readMode === 'range';

const readSearchKeyPointMembershipBuckets = async ({
  userId,
  group,
  buckets,
  rootPaths,
}) => {
  const normalizedUserId = String(userId || '').trim();
  const normalizedBuckets = [...new Set((buckets || []).map(String).filter(Boolean))];
  if (!normalizedUserId || !group?.indexName || normalizedBuckets.length === 0) return [];

  const resolvedRootPaths = rootPaths || [resolveSearchKeyRootForUserId(normalizedUserId)];
  const checks = [];
  resolvedRootPaths.forEach(rootPath => {
    normalizedBuckets.forEach(bucket => {
      checks.push({
        bucket,
        promise: get(ref2(database, `${rootPath}/${group.indexName}/${bucket}/${normalizedUserId}`)),
      });
    });
  });

  const snapshots = await Promise.all(checks.map(check => check.promise));
  return [...new Set(checks
    .filter((check, index) => snapshots[index].exists() && snapshots[index].val() !== false)
    .map(check => check.bucket))];
};

/**
 * Does this card pass the group?
 *
 * Under an 'include' plan the card has to sit in one of the buckets the plan names.
 * Under 'exclude' it has to sit in none of them: the selection keeps the cards with
 * nothing on record, and those are exactly the ones no bucket holds. Reading the
 * probe buckets is the same cost either way - what differs is what a hit means.
 */
const hasSearchKeyPointMembership = async ({
  userId,
  group,
  rootPaths,
  collectDiagnostics = false,
}) => {
  const readMode = group?.readMode || 'include';
  if (readMode === 'none') return { passed: true, matchedBuckets: [], userBuckets: [] };

  const probeBuckets = [...new Set((group?.readBuckets || group?.buckets || []).map(String).filter(Boolean))];
  const passesOnHit = readMode !== 'exclude';

  if (collectDiagnostics) {
    const diagnosticBuckets = [...new Set([...(group?.allBuckets || []), ...probeBuckets])];
    const userBuckets = await readSearchKeyPointMembershipBuckets({ userId, group, buckets: diagnosticBuckets, rootPaths });
    const probeBucketSet = new Set(probeBuckets);
    const matchedBuckets = userBuckets.filter(bucket => probeBucketSet.has(bucket));
    return { passed: passesOnHit ? matchedBuckets.length > 0 : matchedBuckets.length === 0, matchedBuckets, userBuckets };
  }

  const matchedBuckets = await readSearchKeyPointMembershipBuckets({ userId, group, buckets: probeBuckets, rootPaths });
  return {
    passed: passesOnHit ? matchedBuckets.length > 0 : matchedBuckets.length === 0,
    matchedBuckets,
    userBuckets: matchedBuckets,
  };
};

const getProfileBloodDebug = profile => {
  const profileBlood = profile?.blood ?? `${profile?.bloodGroup || ''}${profile?.rh || ''}`;
  const expectedBucketFromProfile = normalizeBloodIndexValue(profileBlood);
  const { bloodGroup: profileBloodGroup, rh: profileRh } = getBloodBucketMeta(expectedBucketFromProfile);
  return { profileBloodGroup, profileRh, expectedBucketFromProfile };
};

const toSingleBucketOrList = buckets => buckets.length === 1 ? buckets[0] : buckets;

export const filterIdsBySearchKeyPointGroups = async ({ ids = [], groups = [], debugLog = null, collectDiagnostics = false, collectBloodDiagnostics = true }) => {
  const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
  const pointGroups = (groups || [])
    .filter(group => group?.supportsPointCheck)
    // Для старого режиму blood перевіряємо першим, щоб diagnostics охоплював усю вхідну сторінку.
    // Нові режими можуть вимкнути blood diagnostics і перевіряти групи від найвужчої.
    .sort((a, b) => {
      if (collectBloodDiagnostics && a?.key === 'blood') return -1;
      if (collectBloodDiagnostics && b?.key === 'blood') return 1;
      return (a?.readBuckets || a?.buckets || []).length - (b?.readBuckets || b?.buckets || []).length;
    });
  if (!pointGroups.length || uniqueIds.length === 0) return uniqueIds;

  if (pointGroups.some(group => !(group?.buckets || []).length)) {
    if (typeof debugLog === 'function') {
      debugLog('pointMembership:emptySelectedBuckets', {
        groups: pointGroups
          .filter(group => !(group?.buckets || []).length)
          .map(group => ({ key: group.key, indexName: group.indexName })),
      });
    }
    return [];
  }

  const matchedIds = [];
  const bloodGroup = collectBloodDiagnostics ? pointGroups.find(group => group?.key === 'blood') : null;
  const bloodSummary = bloodGroup
    ? {
        inputIdsCount: uniqueIds.length,
        acceptedCount: 0,
        rejectedCount: 0,
        rejectedByBucketNotFoundCount: 0,
        rejectedByDisallowedBucketCount: 0,
        allowedBuckets: bloodGroup.buckets || [],
        sampleAccepted: [],
        sampleRejected: [],
      }
    : null;

  // Різні userId перевіряємо паралельно малими порціями, але фільтри однієї картки — послідовно.
  // Після першого false не запускаємо зайві Firebase-запити для решти груп цієї картки.
  for (let start = 0; start < uniqueIds.length; start += SEARCH_KEY_POINT_MEMBERSHIP_CONCURRENCY) {
    const idBatch = uniqueIds.slice(start, start + SEARCH_KEY_POINT_MEMBERSHIP_CONCURRENCY);
    // Профілі потрібні для consistency-перевірки blood index; читаємо їх один раз на batch.
    // eslint-disable-next-line no-await-in-loop
    const profilesById = bloodGroup ? await fetchUsersByIds(idBatch) : {};
    // eslint-disable-next-line no-await-in-loop
    const batchMatches = await Promise.all(
      idBatch.map(async userId => {
        const checks = [];
        for (const group of pointGroups) {
          const shouldCollectDiagnostics = collectDiagnostics || (collectBloodDiagnostics && group.key === 'blood');
          // eslint-disable-next-line no-await-in-loop
          const result = await hasSearchKeyPointMembership({ userId, group, collectDiagnostics: shouldCollectDiagnostics });
          checks.push({ group, result });

          // Зведення крові є лише з діагностикою: двигун «Списку» її вимикає
          // (`createCardListIndexPrefilter`), і без цієї умови кожен фільтр
          // крові чи резусу падав на `bloodSummary.acceptedCount` — «Список
          // не завантажився: Cannot read properties of null».
          if (bloodSummary && group.key === 'blood') {
            const profileDebug = getProfileBloodDebug(profilesById[userId]);
            const actualBucket = toSingleBucketOrList(result.userBuckets);
            const hasConsistentSingleBucket = result.userBuckets.length === 1
              && result.userBuckets[0] === profileDebug.expectedBucketFromProfile;

            if (!hasConsistentSingleBucket && typeof debugLog === 'function') {
              debugLog('blood:profileIndexMismatch', {
                userId,
                ...profileDebug,
                actualBucket,
                foundBuckets: result.userBuckets,
              });
            }

            if (result.passed) {
              bloodSummary.acceptedCount += 1;
              if (bloodSummary.sampleAccepted.length < 10) {
                bloodSummary.sampleAccepted.push({ userId, actualBucket, ...profileDebug });
              }
            } else {
              const reason = result.userBuckets.length > 0
                ? 'disallowed bucket'
                : 'user bucket not found in searchKey index';
              bloodSummary.rejectedCount += 1;
              if (result.userBuckets.length > 0) bloodSummary.rejectedByDisallowedBucketCount += 1;
              else bloodSummary.rejectedByBucketNotFoundCount += 1;
              if (bloodSummary.sampleRejected.length < 10) {
                bloodSummary.sampleRejected.push({
                  userId,
                  group: 'blood',
                  expectedAllowedBuckets: bloodGroup.buckets || [],
                  foundBuckets: result.userBuckets,
                  ...profileDebug,
                  reason,
                });
              }
            }
          }

          if (!result.passed) {
            if (typeof debugLog === 'function') {
              const profileDebug = group.key === 'blood' ? getProfileBloodDebug(profilesById[userId]) : {};
              debugLog('pointMembership:reject', {
                userId,
                group: group.key,
                indexName: group.indexName,
                userBucket: toSingleBucketOrList(result.userBuckets),
                allowedBuckets: group.buckets || [],
                ...(group.key === 'blood'
                  ? {
                      expectedAllowedBuckets: group.buckets || [],
                      foundBuckets: result.userBuckets,
                      ...profileDebug,
                    }
                  : {}),
                reason: result.userBuckets.length > 0 ? 'bucket mismatch' : 'user bucket not found in searchKey index',
              });
            }
            return null;
          }
        }

        if (typeof debugLog === 'function') {
          debugLog('pointMembership:accept', {
            userId,
            matchedGroups: checks.map(({ group, result }) => ({
              group: group.key,
              indexName: group.indexName,
              userBucket: toSingleBucketOrList(result.matchedBuckets),
            })),
          });
        }
        return userId;
      })
    );
    matchedIds.push(...batchMatches.filter(Boolean));
  }

  if (typeof debugLog === 'function') {
    if (bloodSummary) debugLog('blood:filterSummary', bloodSummary);
    debugLog('pointMembership:filteredCandidateIds', {
      inputIdsCount: uniqueIds.length,
      outputIdsCount: matchedIds.length,
      groups: pointGroups.map(group => ({
        key: group.key,
        indexName: group.indexName,
        bucketsCount: (group.buckets || []).length,
        bucketsSample: (group.buckets || []).slice(0, 20),
      })),
      inputIdsSample: uniqueIds.slice(0, 10),
      outputIdsSample: matchedIds.slice(0, 10),
    });
  }

  return matchedIds;
};

/**
 * Відсів індексом для двигуна «Списку» (`utils/cardListEngine`): групи
 * фільтрів, на які вміє відповісти `searchKey`, — поточковими перевірками,
 * до читання анкети.
 *
 * Широка група (майже вся база в одному бакеті, `defer`/`range`) поточковою
 * перевіркою нічого не економить і лишається `filterMain` на анкеті. Група без
 * жодного обраного бакета теж не перевіряється: `filterMain` таку групу не
 * вважає активною (`isPartialFilterActive`), і індекс мусить казати те саме,
 * інакше кешована анкета й некешована відповідали б на один фільтр по-різному.
 *
 * Діагностика групи крові тут вимкнена навмисно. Із нею перевірка спершу
 * читала **всі** анкети порції (`fetchUsersByIds`) і всі бакети крові кожної —
 * тобто «відсів до анкети» коштував анкети для кожного кандидата, і з
 * фільтром крові список «кому дзвонити» платив за свій відсів більше, ніж
 * заощаджував.
 */
/*
 * Відсів індексом — лише заощадження: після нього анкету однаково перевіряє
 * `filterMain`, тож індекс може пропустити зайве, але не має права відкинути
 * те, що фільтр прийняв би. Індекс сімейного стану записаний до виправлення
 * словника: відповідь `No` («не в шлюбі») лежить у ньому в `no` (а `Ні` — у
 * `?`), поки адмін не перебудує індекс `maritalStatus`. Тож «Не заміжня» тут
 * пропускає й ці два бакети — відкидає лише заміжніх, а точну відповідь дає
 * анкета.
 */
const widenStaleMaritalStatusGroup = (group, filterSettings) => {
  if (group?.key !== 'maritalStatus' || !filterSettings?.maritalStatus?.unmarried) return group;
  const buckets = [...new Set([...(group.buckets || []), 'no', '?'])];
  return withSearchKeyReadPlan({ ...group, buckets });
};

export const createCardListIndexPrefilter = (filterSettings = {}, { favoritesMap = {}, dislikedMap = {} } = {}) => {
  const groups = buildActiveSearchKeyFilterGroups(filterSettings, { favoritesMap, dislikedMap })
    .map(group => widenStaleMaritalStatusGroup(group, filterSettings))
    .filter(group => group.supportsPointCheck && !isBroadSearchKeyPointGroup(group))
    .filter(group => (group.buckets || []).length > 0);
  if (!groups.length) return null;
  return ids => filterIdsBySearchKeyPointGroups({
    ids,
    groups,
    collectDiagnostics: false,
    collectBloodDiagnostics: false,
  });
};

/**
 * Версії анкет, які лежать у кеші з версією, але протухли за годинником.
 *
 * Сторінка «Списку» після шести годин читала кожну анкету цілком — сім вузлів
 * на картку, ~140 читань на двадцять карток, — хоч здебільшого жодна з них не
 * мінялась. Тепер для такої анкети спершу питається сама версія
 * (`matchingCards/{id}/rev`, одне точкове читання): та сама — анкета з кешу
 * (`fetchUsersByIds` з `revisions`), інша чи невідома — читається цілком, як
 * раніше. Свіжі за годинником і зовсім не кешовані анкети не питаються.
 */
const readRevisionsForStaleCachedProfiles = async ids => {
  const staleIds = (ids || []).filter(id => id && !hasCompleteCachedProfile(id) && readStoredProfileRevision(id) > 0);
  if (!staleIds.length) return null;
  const entries = await Promise.all(staleIds.map(async id => {
    try {
      const snapshot = await get(ref2(database, `${MATCHING_CARDS_ROOT}/${id}/${MATCHING_CARD_REVISION_FIELD}`));
      const revision = Number(snapshot.exists() ? snapshot.val() : 0);
      return Number.isFinite(revision) && revision > 0 ? [id, revision] : null;
    } catch {
      return null;
    }
  }));
  const revisions = Object.fromEntries(entries.filter(Boolean));
  return Object.keys(revisions).length ? revisions : null;
};

/**
 * Адаптери двигуна «Списку» над справжньою базою.
 *
 * Тут лише «звідки взяти»: що показати й у якому порядку, вирішує двигун за
 * запитом (`utils/cardListQuery`). Мапи реакцій (`favoritesMap`,
 * `dislikedMap`) — ті самі, що вже лежать у памʼяті екрана: вони і фільтр
 * реакцій, і перелік «Обраних» та «Не цікавих».
 */
export const createCardListBackendAdapters = ({
  filters = {},
  favoritesMap = {},
  dislikedMap = {},
} = {}) => {
  const maps = { favorites: favoritesMap, dislikes: dislikedMap };
  return {
    readValuePage: options => readCardListValuePage({ ...options, maps }),
    readKeyPage: options => readCardListKeyPage({ ...options, direction: 'asc' }),
    readValues: (fieldKey, ids) => readCardListFieldValues(fieldKey, ids, { maps }),
    isCached: hasCompleteCachedProfile,
    prefilter: createCardListIndexPrefilter(filters, { favoritesMap, dislikedMap }),
    hydrate: async (ids, { cacheFirst = true } = {}) => {
      if (!cacheFirst) return fetchUsersByIds(ids, { skipCache: true });
      return fetchUsersByIds(ids, { revisions: await readRevisionsForStaleCachedProfiles(ids) });
    },
    accept: entries => filterMain(entries, 'CARD_LIST', filters, favoritesMap, dislikedMap),
  };
};


// Тут довго лежала закоментована транзакційна версія `updateSearchId`. Її
// прибрано разом зі старою формою ключа (`{поле}_{значення}`): вона писала
// id просто в ключ, тобто описувала індекс, якого більше немає. Актуальна
// форма — `searchId/{значення}/{поле}`, див. `docs/searchId-index.md`.

export const createSearchIds = async onProgress => {
  // Те саме джерело, що й у решти індексацій: контакти, за якими будується
  // `searchId`, живуть у `profileContacts`, а не в legacy-анкеті.
  const profilesData = await loadProfilesFromNodesForIndexing();
  const draftsData = await loadProfileDraftsForIndexing();
  if (!profilesData && !Object.keys(draftsData).length) return;

  // Анкета перекриває чернетку: після публікації id той самий, і значення
  // треба брати з того, що вже лежить у вузлах.
  const usersData = { ...draftsData, ...(profilesData || {}) };

  const userIds = Object.keys(usersData);
  if (isDev) console.log('userIds :>> ', userIds);

  const totalUsers = userIds.length;
  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const batchIds = userIds.slice(i, i + BATCH_SIZE);
    const updatePromises = [];
    for (const userId of batchIds) {
      const user = usersData[userId];
      for (const key of keysToCheck) {
        if (user.hasOwnProperty(key)) {
          let value = user[key];

          if (Array.isArray(value)) {
            if (isDev) console.log('Array.isArray(value) :>> ', value);
            value.forEach(item => {
              if (item && typeof item === 'string') {
                let cleanedValue = item.toString().trim();

                if (key === 'phone' || key === 'name' || key === 'surname') {
                  cleanedValue = cleanedValue.replace(/\s+/g, '');
                }

                if (key === 'telegram') {
                  cleanedValue = encodeKey(cleanedValue);
                }

                updatePromises.push(updateSearchId(key, cleanedValue.toLowerCase(), userId, 'add'));
              }
            });
          } else if (value && (typeof value === 'string' || typeof value === 'number')) {
            let cleanedValue = value.toString();

            if (key === 'phone' || key === 'name' || key === 'surname') {
              cleanedValue = cleanedValue.replace(/\s+/g, '');
            }
            if (key === 'telegram') {
              cleanedValue = encodeKey(value);
            }

            updatePromises.push(updateSearchId(key, cleanedValue.toLowerCase(), userId, 'add'));
          }
        }
      }
    }

    // eslint-disable-next-line no-await-in-loop
    await Promise.all(updatePromises);
    const progress = Math.floor(((i + batchIds.length) / totalUsers) * 100);
    if (onProgress && progress % 10 === 0) onProgress(progress);
  }
};

// Функція для видалення пар у searchId
export const removeSearchId = invalidatingLiveSearchMemo(async userId => {
  const db = getDatabase();

  // Отримуємо всі пари в searchId
  const searchIdSnapshot = await get(ref2(db, SEARCH_ID_ROOT));

  if (searchIdSnapshot.exists()) {
    const searchIdData = searchIdSnapshot.val() || {};

    // Ключ — це значення, а id лежать у полях під ним, тож знімається поле, а
    // не ключ: за тим самим значенням може стояти ще чиясь анкета.
    const updates = {};
    Object.entries(searchIdData).forEach(([valueKey, entryValue]) => {
      if (!entryValue || typeof entryValue !== 'object' || Array.isArray(entryValue)) {
        // Запис у старій формі (ключ із префіксом) — знімається цілком.
        if (readSearchIdEntryMatches(entryValue).some(match => match.id === userId)) {
          updates[valueKey] = null;
        }
        return;
      }

      Object.entries(entryValue).forEach(([field, fieldValue]) => {
        const nextValue = removeSearchIdEntryId(fieldValue, userId);
        if (JSON.stringify(nextValue ?? null) !== JSON.stringify(fieldValue ?? null)) {
          updates[`${valueKey}/${field}`] = nextValue;
        }
      });
    });

    if (Object.keys(updates).length) {
      await update(ref2(db, SEARCH_ID_ROOT), updates);
      console.log(`Знято з searchId записів: ${Object.keys(updates).length}`);
    }
  }
});

// Функція для видалення пар у searchId
export const removeSpecificSearchId = invalidatingLiveSearchMemo(async (userId, searchedValue) => {
  const db = getDatabase();

  const [searchKey, searchValue] = Object.entries(searchedValue)[0];
  const searchIdKey = buildSearchIdRecordKey({ [searchKey]: searchValue }); // Формуємо ключ для пошуку у searchId
  if (!searchIdKey) return;
  console.log(`searchIdKey`, searchIdKey);
  // Отримуємо всі пари в searchId
  const searchIdSnapshot = await get(ref2(db, `searchId`));
  console.log(`5555555555`);
  if (searchIdSnapshot.exists()) {
    const searchIdData = searchIdSnapshot.val();
    console.log(`searchIdData`, searchIdData);

    // Перебираємо всі ключі у searchId
    const keysToRemove = Object.keys(searchIdData).filter(key => key === searchIdKey && searchIdData[key] === userId);
    console.log(`keysToRemove`, keysToRemove);
    // Видаляємо пари, що відповідають userId
    for (const key of keysToRemove) {
      await remove(ref2(db, `searchId/${key}`));
      console.log(`Видалено пару в searchId: ${key}`);
    }
  }
});

// Фільтр за роллю користувача
const filterByUserRole = value => {
  const excludedRoles = ['ag', 'ip', 'Конкурент', 'Агент']; // Ролі, які потрібно виключити
  return !excludedRoles.includes(value.userRole) && !excludedRoles.includes(value.role);
  // return !excludedRoles.includes(value.userRole);
};

// Фільтр за довжиною userId
const filterByUserIdLength = userId => {
  // Перевіряємо, що userId є рядком та його довжина не перевищує 25 символів
  return typeof userId === 'string' && userId.length <= 25;
};

const categorizeCsection = val => normalizeCsectionIndexValue(val);

const normalizeSingleFilterValue = value => String(value ?? '').trim().toLowerCase();

const getRoleCategory = value => {
  const rawRole = value.role || value.userRole;
  if (!normalizeSingleFilterValue(rawRole)) return 'empty';
  const role = normalizeProfileRole(rawRole);
  if (role) return role;
  return 'other';
};

const getUserRoleCategory = value => {
  const role = normalizeSingleFilterValue(value.userRole);
  if (!role) return 'other';
  if (role === 'ed') return 'ed';
  if (role === 'ag') return 'ag';
  if (role === 'ip') return 'ip';
  return 'other';
};

// Той самий словник, що й у записувача індексу: поки їх було два, відсів
// індексом і `filterMain` відповідали на один фільтр по-різному. Масив — це
// історія версій, і фільтр питає поточну.
const getMaritalStatusCategory = value => {
  const current = getCurrentValue(value?.maritalStatus);
  if (!normalizeSingleFilterValue(current)) return 'empty';
  return getMaritalStatusFilterKey(normalizeMaritalStatusIndexValue(current));
};

const getBloodGroupCategory = value => {
  const b = normalizeSingleFilterValue(value.blood).replace(/\s+/g, '');
  if (!b) return 'empty';
  if (/^[1234]/.test(b)) return b[0];
  return 'other';
};

const getRhCategory = value => {
  const b = normalizeSingleFilterValue(value.blood).replace(/\s+/g, '');
  if (b.endsWith('+') || b === '+') return '+';
  if (b.endsWith('-') || b === '-') return '-';
  if (/^[1-4]$/.test(b)) return 'empty';
  if (!b) return 'empty';
  return 'other';
};

// Повний вік на сьогодні — так само, як його рахує індекс
// (`getBirthDateRangeByAge`), а не різниця років.
const getAgeFromBirth = (rawBirth, today = new Date()) => {
  const display = formatDateToDisplay(String(rawBirth).trim());
  const match = display.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const year = Number.parseInt(match[3], 10);
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null;
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age;
};

// Дата народження лежить у базі як `РРРР-ММ-ДД`, а тут її різали крапками:
// `'1998-04-12'.split('.')[2]` — `undefined`, тож кожна така анкета падала в
// «Інше значення», і фільтр віку відсіював майже всю базу (індекс при цьому
// вік рахував правильно — він знає обидва написання). Масив — історія версій.
const getAgeCategory = value => {
  const birth = getCurrentValue(value?.birth);
  if (birth === undefined || birth === null || !String(birth).trim()) return 'empty';
  const age = getAgeFromBirth(birth);
  if (!Number.isFinite(age)) return 'other';
  if (age <= 25) return 'le25';
  if (age >= 26 && age <= 30) return '26_30';
  if (age >= 31 && age <= 33) return '31_33';
  if (age >= 34 && age <= 36) return '34_36';
  if (age >= 37 && age <= 42) return '37_42';
  if (age >= 43) return '43_plus';
  return 'other';
};

const hasContactValue = value => {
  if (Array.isArray(value)) {
    return value.some(item => String(item || '').trim());
  }
  return String(value || '').trim().length > 0;
};

const getTelegramValues = value => {
  const values = Array.isArray(value) ? value : [value];
  return values.map(item => String(item || '').trim()).filter(Boolean);
};
const hasTelegramNonUk = value => {
  const values = getTelegramValues(value);
  return values.some(item => !item.toLowerCase().startsWith('ук'));
};

const isTelegramUkOnly = value => {
  const values = getTelegramValues(value);
  return values.length > 0 && values.every(item => item.toLowerCase().startsWith('ук'));
};

const getContactIndexSet = data => {
  if (!data || typeof data !== 'object') return new Set();

  const contactSet = new Set();
  if (hasContactValue(data.vk)) contactSet.add('vk');
  if (hasContactValue(data.instagram)) contactSet.add('instagram');
  if (hasContactValue(data.ameblo)) contactSet.add('ameblo');
  if (hasContactValue(data.facebook)) contactSet.add('facebook');
  if (hasContactValue(data.phone)) contactSet.add('phone');
  if (hasTelegramNonUk(data.telegram)) contactSet.add('telegram');
  if (getTelegramValues(data.telegram).some(item => item.toLowerCase().startsWith('ук'))) {
    contactSet.add('telegram2');
  }
  if (hasContactValue(data.tiktok)) contactSet.add('tiktok');
  if (hasContactValue(data.linkedin)) contactSet.add('linkedin');
  if (hasContactValue(data.youtube)) contactSet.add('youtube');
  if (hasContactValue(data.email)) contactSet.add('email');
  if (hasContactValue(data.twitter)) contactSet.add('twitter');
  if (hasContactValue(data.line)) contactSet.add('line');
  if (hasContactValue(data.otherLink)) contactSet.add('otherLink');

  return contactSet;
};

// Shared with the index writer and the Matching post-filter - see searchKeyBuckets.
const getBmiCategory = value => resolveBmiBucket(value);

const getImtCategory = value => {
  return normalizeImtSearchKeyIndexValue(value);
};

const getHeightCategory = value => {
  const rawHeight = String(value?.height ?? '').trim();
  if (!rawHeight) return 'no';
  const parsedHeight = Number.parseFloat(rawHeight.replace(',', '.'));
  return getHeightFilterBucket(parsedHeight) || 'other';
};

const getCountryCategory = value => resolveCountryBucket(value);

const getUserIdCategory = userId => {
  if (!userId) return 'other';
  const id = userId.toString().toLowerCase();
  if (id.startsWith('vk')) return 'vk';
  if (id.startsWith('aa')) return 'aa';
  if (id.startsWith('ab')) return 'ab';
  if (id.startsWith('id')) return 'id';
  if (id.length > 20) return 'long';
  if (id.length > 8 && id.length <= 20) return 'mid';
  return 'other';
};

// Same rule as the index writer, so a `fields` filter agrees with the index it read.
const getFieldCountCategory = value => resolveProfileFieldCountBucket(value);

const getCommentLengthCategory = comment => {
  if (!comment || typeof comment !== 'string') return 'other';
  const wordCount = comment.trim().split(/\s+/).length;
  if (wordCount < 10) return 'w0_9';
  if (wordCount < 30) return 'w10_29';
  if (wordCount < 50) return 'w30_49';
  if (wordCount < 100) return 'w50_99';
  if (wordCount < 200) return 'w100_199';
  return 'w200_plus';
};

const isFavoriteUser = (userId, favorites) => {
  return !!favorites[userId];
};

const isLastActionAllowedByFilters = (rawLastAction, lastActionFilters = {}) => {
  const selectedKeys = Object.entries(lastActionFilters)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => key);
  if (selectedKeys.length === 0) return true;

  const parsed = parseLastActionDate(rawLastAction);
  if (parsed.status === 'empty') return Boolean(lastActionFilters.no);
  if (parsed.status === 'invalid') return Boolean(lastActionFilters['?']);

  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const actionStart = new Date(parsed.date.getFullYear(), parsed.date.getMonth(), parsed.date.getDate());
  const diffDays = Math.floor((todayStart.getTime() - actionStart.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) return false;

  return (
    (lastActionFilters.today && diffDays === 0) ||
    (lastActionFilters.yesterday && diffDays === 1) ||
    (lastActionFilters.last3days && diffDays <= 3) ||
    (lastActionFilters.last7days && diffDays <= 7) ||
    (lastActionFilters.last14days && diffDays <= 14) ||
    (lastActionFilters.last30days && diffDays <= 30)
  );
};

// Фільтр за віком
const filterByAge = (value, ageLimit = 30) => {
  // Якщо дата народження відсутня або не є рядком, пропускаємо користувача
  if (!value.birth || typeof value.birth !== 'string') return true;

  // Рік беремо з форми, у якій дату показують людині, — `formatDateToDisplay`
  // зводить до неї і `РРРР-ММ-ДД` з бази, і крапкову з legacy-анкети. Без
  // цього ISO-дата давала б `NaN`, а `NaN <= 30` — false, тобто анкета
  // мовчки випадала б із фільтра.
  const birthParts = formatDateToDisplay(value.birth).split('.');
  const birthYear = parseInt(birthParts[2], 10);
  if (!Number.isFinite(birthYear)) return true;
  const currentYear = new Date().getFullYear();
  const age = currentYear - birthYear;

  // Пропускаємо користувача, якщо вік не перевищує ageLimit
  return age <= ageLimit;
};

// Основна функція фільтрації
export const filterMain = (
  usersData,
  filterForload,
  filterSettings = {},
  favoriteUsers = {},
  dislikedUsers = {},
  options = {},
) => {
  const debugLog = typeof options?.debugLog === 'function' ? options.debugLog : null;
  const requireCurrentOrPastGetInTouch = Boolean(options?.requireCurrentOrPastGetInTouch);
  const isPartialFilterActive = group => {
    if (!group || typeof group !== 'object') return false;
    const values = Object.values(group);
    return values.some(value => value === false) && values.some(value => value === true);
  };
  const getExpectedFilterKeys = group => Object.entries(group || {})
    .filter(([, isAllowed]) => Boolean(isAllowed))
    .map(([key]) => key);
  const hasCsectionFilter = isPartialFilterActive(filterSettings.csection);
  const hasUserRoleFilter = isPartialFilterActive(filterSettings.userRole);
  const hasRoleFilter = !hasUserRoleFilter && isPartialFilterActive(filterSettings.role);
  const hasMaritalStatusFilter = isPartialFilterActive(filterSettings.maritalStatus);
  const hasBloodGroupFilter = isPartialFilterActive(filterSettings.bloodGroup);
  const hasRhFilter = isPartialFilterActive(filterSettings.rh);
  const hasAgeFilter = isPartialFilterActive(filterSettings.age);
  const hasContactFilter = isPartialFilterActive(filterSettings.contact);
  const hasBmiFilter = isPartialFilterActive(filterSettings.bmi);
  const hasImtFilter = isPartialFilterActive(filterSettings.imt);
  const hasHeightFilter = isPartialFilterActive(filterSettings.height);
  const hasCountryFilter = isPartialFilterActive(filterSettings.country);
  const hasUserIdFilter = isPartialFilterActive(filterSettings.userId);
  const hasFieldsFilter = isPartialFilterActive(filterSettings.fields);
  const hasCommentLengthFilter = isPartialFilterActive(filterSettings.commentLength);
  const hasLastActionFilter = isPartialFilterActive(filterSettings.lastAction);
  const hasReactionFilter = isPartialFilterActive(filterSettings.reaction);
  const isFavoriteOnlyFilter = Boolean(filterSettings.favorite?.favOnly);
  const allowedContacts = hasContactFilter ? getExpectedFilterKeys(filterSettings.contact) : [];

  const filteredUsers = usersData.filter(([key, value]) => {
    const userId = value.userId || key;
    const shouldDebugUser = Boolean(debugLog && (!options?.debugUserId || options.debugUserId === userId));
    const reasons = {};
    const addCheck = (name, passed, userValue, expected) => {
      const p = Boolean(passed);
      reasons[name] = {
        passed: p,
        ...(userValue !== undefined ? { userValue } : {}),
        ...(expected !== undefined ? { expected } : {}),
      };
      return p;
    };

    if (filterForload === 'ED') {
      if (!addCheck('edUserRole', filterByUserRole(value), value.userRole || value.role || null, 'not ag/ip/Конкурент/Агент') && !shouldDebugUser) return false;
      if (!addCheck('edUserIdLength', filterByUserIdLength(userId), userId, '<= 25') && !shouldDebugUser) return false;
      if (!addCheck('edAge', filterByAge(value, 30), value.birth || null, '<= 30') && !shouldDebugUser) return false;
    }

    if (hasCsectionFilter) {
      const cat = categorizeCsection(value.csection);
      if (!addCheck('csection', filterSettings.csection[cat], cat, getExpectedFilterKeys(filterSettings.csection)) && !shouldDebugUser) return false;
    }

    if (hasUserRoleFilter) {
      const cat = getUserRoleCategory(value);
      if (!addCheck('userRole', filterSettings.userRole[cat], cat, getExpectedFilterKeys(filterSettings.userRole)) && !shouldDebugUser) return false;
    } else if (hasRoleFilter) {
      const cat = getRoleCategory(value);
      if (!addCheck('role', filterSettings.role[cat], cat, getExpectedFilterKeys(filterSettings.role)) && !shouldDebugUser) return false;
    }

    if (hasMaritalStatusFilter) {
      const cat = getMaritalStatusCategory(value);
      if (!addCheck('maritalStatus', filterSettings.maritalStatus[cat], value.maritalStatus ?? null, getExpectedFilterKeys(filterSettings.maritalStatus)) && !shouldDebugUser) return false;
    }

    if (hasBloodGroupFilter) {
      const cat = getBloodGroupCategory(value);
      if (!addCheck('blood', filterSettings.bloodGroup[cat], value.blood ?? null, getExpectedFilterKeys(filterSettings.bloodGroup)) && !shouldDebugUser) return false;
    }

    if (hasRhFilter) {
      const cat = getRhCategory(value);
      if (!addCheck('rh', filterSettings.rh[cat], cat, getExpectedFilterKeys(filterSettings.rh)) && !shouldDebugUser) return false;
    }

    if (hasAgeFilter) {
      const cat = getAgeCategory(value);
      const filterCat = Object.prototype.hasOwnProperty.call(filterSettings.age, '37_plus') && (cat === '37_42' || cat === '43_plus')
        ? '37_plus'
        : cat;
      if (!addCheck('age', filterSettings.age[filterCat], cat, getExpectedFilterKeys(filterSettings.age)) && !shouldDebugUser) return false;
    }

    // Картка стрічки про контакти не знає нічого: вони живуть у
    // `profileContacts` з власними правами, і в проєкцію не потрапляє навіть
    // перелік їхніх ключів. Тож фільтр «є контакт» до неї не застосовується —
    // не «нічого не знайшлось», а «питання не до цієї картки». Мовчазне
    // застосування відсіяло б усю стрічку до нуля.
    if (hasContactFilter && !isMatchingSummaryCard(value)) {
      const contactMap = {
        vk: hasContactValue(value.vk),
        instagram: hasContactValue(value.instagram),
        ameblo: hasContactValue(value.ameblo),
        facebook: hasContactValue(value.facebook),
        phone: hasContactValue(value.phone),
        telegram: hasTelegramNonUk(value.telegram),
        telegram2: isTelegramUkOnly(value.telegram),
        tiktok: hasContactValue(value.tiktok),
        linkedin: hasContactValue(value.linkedin),
        youtube: hasContactValue(value.youtube),
        email: hasContactValue(value.email),
        twitter: hasContactValue(value.twitter),
        line: hasContactValue(value.line),
        otherLink: hasContactValue(value.otherLink),
      };
      if (!addCheck('contact', allowedContacts.some(contactKey => contactMap[contactKey]), contactMap, allowedContacts) && !shouldDebugUser) return false;
    }

    if (hasBmiFilter) {
      const cat = getBmiCategory(value);
      if (!addCheck('bmi', filterSettings.bmi[cat], cat, getExpectedFilterKeys(filterSettings.bmi)) && !shouldDebugUser) return false;
    }

    if (hasImtFilter) {
      const cat = getImtCategory(value);
      if (!addCheck('imt', filterSettings.imt[cat], cat, getExpectedFilterKeys(filterSettings.imt)) && !shouldDebugUser) return false;
    }

    if (hasHeightFilter) {
      const cat = getHeightCategory(value);
      if (!addCheck('height', filterSettings.height[cat], cat, getExpectedFilterKeys(filterSettings.height)) && !shouldDebugUser) return false;
    }

    if (hasCountryFilter) {
      const cat = getCountryCategory(value);
      if (!addCheck('country', filterSettings.country[cat], value.country ?? null, getExpectedFilterKeys(filterSettings.country)) && !shouldDebugUser) return false;
    }

    if (hasUserIdFilter) {
      const cat = getUserIdCategory(userId);
      if (!addCheck('userId', filterSettings.userId[cat], cat, getExpectedFilterKeys(filterSettings.userId)) && !shouldDebugUser) return false;
    }

    if (hasFieldsFilter) {
      const cat = getFieldCountCategory(value);
      if (!addCheck('fields', filterSettings.fields[cat], cat, getExpectedFilterKeys(filterSettings.fields)) && !shouldDebugUser) return false;
    }

    if (hasCommentLengthFilter) {
      const cat = getCommentLengthCategory(value.myComment);
      if (!addCheck('commentLength', filterSettings.commentLength[cat], cat, getExpectedFilterKeys(filterSettings.commentLength)) && !shouldDebugUser) return false;
    }

    if (hasLastActionFilter) {
      if (!addCheck('lastAction', isLastActionAllowedByFilters(value.lastAction, filterSettings.lastAction), value.lastAction ?? null, getExpectedFilterKeys(filterSettings.lastAction)) && !shouldDebugUser) return false;
    }

    if (isFavoriteOnlyFilter) {
      if (!addCheck('favorite', isFavoriteUser(userId, favoriteUsers), isFavoriteUser(userId, favoriteUsers), true) && !shouldDebugUser) return false;
    }

    if (requireCurrentOrPastGetInTouch) {
      if (!addCheck('getInTouch', isGetInTouchDateOnOrBeforeToday(value.getInTouch), value.getInTouch ?? null, '<= today') && !shouldDebugUser) return false;
    }

    if (hasReactionFilter) {
      const reactionCategory = getReactionCategory(value, favoriteUsers, dislikedUsers);
      if (!addCheck('reaction', filterSettings.reaction[reactionCategory], reactionCategory, getExpectedFilterKeys(filterSettings.reaction)) && !shouldDebugUser) return false;
    }

    const passed = Object.values(reasons).every(reason => reason.passed);
    if (shouldDebugUser) {
      debugLog(passed ? 'filterMain:accept' : 'filterMain:reject', {
        userId,
        role: value.role ?? null,
        userRole: value.userRole ?? null,
        reasons,
      });
    }
    return passed;
  });

  return filteredUsers;
};

/**
 * Чи акаунт уже має анкету — тобто чи дійшла реєстрація до запису. Дату
 * реєстрації пише лише вона (`registrationDate` у `profileTechnical`), тож
 * одне точкове читання відповідає на це без зведення анкети.
 *
 * Потрібно входу через Telegram: акаунт Firebase бот заводить ще до того, як
 * браузер забрав вхід, і спроба, що зірвалась після цього (код не введено,
 * вкладку закрито), лишала акаунт без анкети. Наступний вхід бачив «старий»
 * акаунт і анкети не писав — людина опинялась у порожньому «Моєму профілі»
 * без номера, яким щойно поділилась.
 */
export const hasAccountRegistration = async userId => {
  if (!userId) return false;
  const snapshot = await get(ref2(database, `profileTechnical/${userId}/registrationDate`));
  return snapshot.exists();
};

// Ті самі анкети на старті сторінки питають кілька незалежних місць одночасно
// (профіль доступу, додаткові правила, шапка) — і кожне платило за п'ять вузлів
// окремо. Поки читання триває, наступні запити тієї самої анкети чекають його,
// а не відкривають своє. Результат не памʼятається довше за саме читання: після
// нього анкету могли змінити, і наступний виклик мусить побачити зміну.
const fetchUserByIdInFlight = new Map();
const profileFieldsInFlight = new Map();
const cloneFetchedProfile = profile => {
  if (!profile || typeof profile !== 'object') return profile;
  try {
    return structuredClone(profile);
  } catch {
    return { ...profile };
  }
};

export const fetchUserById = (userId, { includePhotos = true } = {}) => {
  const key = String(userId || '');
  if (!includePhotos) return fetchUserProfileFields(key).then(cloneFetchedProfile);
  if (!fetchUserByIdInFlight.has(key)) {
    const pending = fetchUserByIdOnce(userId).finally(() => {
      fetchUserByIdInFlight.delete(key);
    });
    fetchUserByIdInFlight.set(key, pending);
  }
  return fetchUserByIdInFlight.get(key).then(cloneFetchedProfile);
};

const fetchUserProfileFields = userId => {
  const pending = profileFieldsInFlight.get(userId);
  if (pending) return pending;
  const request = readProfileFromNodes(userId, { includeTechnical: true })
    .catch(error => {
      console.error('Помилка під час пошуку користувача: ', error);
      return null;
    })
    .finally(() => profileFieldsInFlight.delete(userId));
  profileFieldsInFlight.set(userId, request);
  return request;
};

const fetchUserByIdOnce = async userId => {
  try {
    // Анкету складають нові вузли, і тільки вони. Legacy-колекція у вебі —
    // адресат дзеркального запису для мобільного застосунку, а не джерело:
    // читати її означало показувати те, що веб уже переніс і, бува, навмисно
    // стер, та ще й впиратись у права, яких у звичайного читача на чужий
    // `users/$uid` немає.
    const fromNodes = await fetchUserProfileFields(String(userId || ''));
    if (fromNodes) {
      const photos = fromNodes.__photosHydrated ? fromNodes.photos : await getAllUserPhotos(userId);
      return { ...fromNodes, photos: photos || [], __photosHydrated: true };
    }

    // Жодного вузла — анкети немає.
    console.log('Користувача не знайдено в жодній колекції.1.');
    return null;
  } catch (error) {
    console.error('Помилка під час пошуку користувача: ', error);
    return null;
  }
};

/**
 * Власна анкета читача на старті сторінки — за загальним правилом кеша
 * матчингу (`utils/matchingCachePolicy`).
 *
 * Вхід (`App`) і стрічка питали її на кожному перезавантаженні — одинадцять
 * читань вузлів і лістинг фото в Storage, — лише заради ролі, прав і спільних
 * власників реакцій. Тепер свіжа (до шести годин) анкета з памʼяті пристрою
 * (`readFreshMyProfileCache`, той самий запис, з якого малюється «Мій
 * профіль») відповідає без бази, а прочитана з бази лягає туди ж. Свіжою її
 * тримає й сама правка: «Мій профіль» пише в цей кеш кожне збереження.
 */
/**
 * Після злиття акаунтів (`functions/accountMerge.js`) сервер долив у вузли
 * головної анкети поля другорядної, але картки стрічки й індексу `searchId`
 * він не перебудовує: це робить застосунок своїми писачами. Тож тут анкета
 * перечитується з бази, кладеться в памʼять пристрою, а картка (з новою
 * версією — читачі мусять перечитати) і ключі `searchId` складаються заново:
 * інакше номер, долитий з Telegram, не знаходився б пошуком.
 */
export const refreshOwnProfileAfterMerge = async userId => {
  const uid = String(userId || '');
  if (!uid) return null;
  const profile = await fetchUserByIdOnce(uid);
  if (!profile) return null;
  writeMyProfileCache(uid, profile);
  await syncMatchingCardIndex(uid, profile, { bumpRevision: true });
  await syncUserSearchIdIndex(uid, {}, profile);
  return profile;
};

export const loadViewerProfile = async userId => {
  const uid = String(userId || '');
  if (!uid) return null;
  const cached = readFreshMyProfileCache(uid);
  if (cached) return { ...cached, userId: cached.userId || uid };
  const profile = await fetchUserById(uid, { includePhotos: false });
  if (profile) {
    const cachedPhotos = readMyProfileCache(uid)?.photos;
    const photosFromCache = !profile.__photosHydrated && cachedPhotos?.length
      && (!profile.photos?.length || profile.photos[0] === cachedPhotos[0]);
    writeMyProfileCache(uid, photosFromCache ? { ...profile, photos: cachedPhotos } : profile);
  }
  return profile;
};

export const loadDuplicateUsers = async () => {
  try {
    const searchIdData = await loadCollectionWithIndexCache('searchId');

    if (!searchIdData) {
      console.log('No duplicates found in searchId.');
      return {};
    }

    // Форму індексу знає одне місце (`collectSearchIdDuplicatePairs`), і саме
    // тому кнопка знову щось повертає: тут стояв розбір старої форми
    // (`{поле}_{значення}` зі списком id одразу під ключем), а в базі вже років
    // як `searchId/{значення}/{поле}` — список лежить на рівень глибше, і
    // жодна пара не впізнавалась.
    const pairs = collectSearchIdDuplicatePairs(searchIdData);

    console.log('All pairs of duplicates:', pairs);

    // Отримаємо перші 10 пар
    const first10Pairs = pairs.slice(0, 300);
    const totalDuplicates = pairs.length;
    // console.log('totalDuplicates :>> ', totalDuplicates);

    const mergedUsers = {};
    for (const pair of first10Pairs) {
      if (pair.length < 2) continue; // Якщо чомусь пара не повна, пропускаємо

      const [firstUserId, secondUserId] = pair;

      // Анкета збирається з вузлів — тих самих, з яких її показує застосунок.
      // Раніше пара дублікатів читалась із legacy `users`, і порівнювались не
      // ті анкети, які веб показує, а їхні копії в дзеркалі.
      const getUserData = async userId => ({
        userId,
        ...((await readProfileFromNodes(userId, { includeTechnical: true })) || {}),
      });

      // Отримуємо дані для обох користувачів
      const mergedDataFirst = await getUserData(firstUserId);
      const mergedDataSecond = await getUserData(secondUserId);

      // Перевіряємо першого користувача
      const keysFirst = Object.keys(mergedDataFirst);
      if (keysFirst.length <= 1) {
        console.log(`Ignoring pair [${firstUserId}, ${secondUserId}] because first user is empty`);
        continue;
      }

      // Перевіряємо другого користувача - чи є у нього інші ключі крім userId
      const keysSecond = Object.keys(mergedDataSecond);
      if (keysSecond.length <= 1) {
        // Другий користувач не має даних окрім userId, ігноруємо цю пару
        console.log(`Ignoring pair [${firstUserId}, ${secondUserId}] because second user is empty`);
        continue;
      }

      // Якщо у другого користувача є дані, додаємо обох в mergedUsers
      mergedUsers[firstUserId] = mergedDataFirst;
      mergedUsers[secondUserId] = mergedDataSecond;
    }

    console.log('Duplicate users after filtering empty second user:', mergedUsers);

    return { mergedUsers, totalDuplicates };
  } catch (error) {
    console.error('Error loading duplicate users:', error);
    return {};
  }
};

export const mergeDuplicateUsers = async () => {
  try {
    const searchIdData = await loadCollectionWithIndexCache('searchId');

    if (!searchIdData) {
      console.log('No duplicates found in searchId.');
      return {};
    }

    // Той самий збирач, що й у `loadDuplicateUsers`: злиття мусить бачити рівно
    // ті пари, які показав перегляд, інакше кнопка «Merg» працювала б з іншим
    // списком, ніж кнопка «Дублікати».
    const pairs = collectSearchIdDuplicatePairs(searchIdData);

    console.log('All pairs of duplicates:', pairs);

    const first10Pairs = pairs;
    // .slice(0, 300);
    const totalDuplicates = pairs.length;

    const mergedUsers = {};

    // Те саме джерело, що й у `loadDuplicateUsers`: вузли, а не дзеркало.
    const getUserData = async userId => ({
      userId,
      ...((await readProfileFromNodes(userId, { includeTechnical: true })) || {}),
    });

    const mergeValues = mergeDuplicateProfileValues;

    const delKeys = [
      'photos',
      'areTermsConfirmed',
      'attitude',
      'breastSize',
      'chin',
      'bodyType',
      'lastAction',
      'clothingSize',
      'education',
      'experience',
      'eyeColor',
      'faceShape',
      'glasses',
      'hairColor',
      'hairStructure',
      'language',
      'lastLogin',
      'lipsShape',
      'noseShape',
      'profession',
      'publish',
      'race',
      'registrationDate',
      'reward',
      'shoeSize',
      'street',
      'whiteList',
      'blackList',
    ];

    for (const pair of first10Pairs) {
      if (pair.length < 2) continue;

      const [firstUserId, secondUserId] = pair;
      const user1 = await getUserData(firstUserId);
      const user2 = await getUserData(secondUserId);

      if (Object.keys(user1).length <= 1 || Object.keys(user2).length <= 1) {
        console.log(`Ignoring pair [${firstUserId}, ${secondUserId}] because one user is empty`);
        continue;
      }

      // Перевіряємо чи userId містить тільки `VK` або `AA`
      if (!/^VK|AA\d+$/.test(user1.userId) || !/^VK|AA\d+$/.test(user2.userId)) {
        console.log(`Skipping pair [${firstUserId}, ${secondUserId}] because userId is not VK or AA`);
        continue;
      }

      let primaryUser, donorUser;
      if (!user1.userId.startsWith('VK')) {
        primaryUser = firstUserId;
        donorUser = secondUserId;
      } else if (!user2.userId.startsWith('VK')) {
        primaryUser = secondUserId;
        donorUser = firstUserId;
      } else {
        donorUser = firstUserId;
        primaryUser = secondUserId;
      }

      console.log(`Primary user: ${primaryUser}, Donor user: ${donorUser}`);

      for (const key of Object.keys(user2)) {
        if (!delKeys.includes(key) && key !== 'userId') {
          user1[key] = mergeValues(key, user1[key], user2[key]);
        }
      }

      // ГАРАНТУЄМО, що `userId` не зміниться!
      user1.userId = primaryUser;

      mergedUsers[primaryUser] = user1; // Використовуємо `primaryUser`, бо він завжди правильний

      console.log(`Merged user saved as ${primaryUser}:`, mergedUsers[primaryUser]);

      await updateProfileNodesInRTDB(mergedUsers[primaryUser].userId, mergedUsers[primaryUser], 'update');

    }

    console.log('Final merged users:', mergedUsers);

    return { mergedUsers, totalDuplicates };
  } catch (error) {
    console.error('Error loading duplicate users:', error);
    return {};
  }
};

const removePublicCommentsOfDeletedCard = async userId => {
  if (!isAdminUid(auth.currentUser?.uid)) return;
  try {
    await remove(ref2(database, `${PUBLIC_COMMENTS_ROOT_PATH}/${userId}`));
  } catch (error) {
    console.warn('[comments] відгуки видаленої картки не знято', { userId, error });
  }
};

export const removeCardAndSearchId = invalidatingLiveSearchMemo(async (userId, { purgeProposals = false, notify = true, strict = false } = {}) => {
  const db = getDatabase();

  try {
    // Значення, за якими анкету знаходили, беруться з вузлів — і тільки з них.
    // Legacy-копія читалась тут «про всяк випадок», але вона ж і відставала:
    // поле, стерте у вебі, лишалось у дзеркалі й поверталось у перелік на
    // видалення. Джерело істини одне.
    const nodeProfile = await readProfileFromNodes(userId, { includeTechnical: true });
    const userData = { ...(nodeProfile || {}) };
    console.log(`Дані користувача:`, userData);

    // Зберігаємо видалені значення для відображення в toast
    const deletedFields = [];

    // Перебір ключів для перевірки
    for (const key of keysToCheck) {
      const valueToCheck = userData[key];

      if (!valueToCheck) continue; // Пропускаємо, якщо значення відсутнє

      // Якщо значення — рядок
      if (typeof valueToCheck === 'string' || typeof valueToCheck === 'number') {
        console.log(`Видалення рядкового значення: ${key} -> ${valueToCheck}`);
        const candidates = buildSearchIndexCandidates(key, valueToCheck);
        for (const candidate of candidates) {
          // eslint-disable-next-line no-await-in-loop
          await updateSearchId(key, candidate, userId, 'remove');
        }
        deletedFields.push(`${key} -> ${valueToCheck}`);
      }

      // Якщо значення — масив
      if (Array.isArray(valueToCheck)) {
        console.log(`Видалення масиву значень для ключа: ${key} -> ${valueToCheck}`);
        for (const item of valueToCheck) {
          if (typeof item === 'string' || typeof item === 'number') {
            const candidates = buildSearchIndexCandidates(key, item);
            for (const candidate of candidates) {
              // eslint-disable-next-line no-await-in-loop
              await updateSearchId(key, candidate, userId, 'remove');
            }
          } else {
            console.warn(`Пропущено непідтримуване значення в масиві для ключа: ${key}`, item);
          }
        }
      }
    }

    await syncUserSearchKeyIndex(userId, userData, {});
    // Картка йде зі стрічки разом з анкетою, інакше проєкція лишилась би
    // висіти як привид, на який нічого не вказує.
    await removeMatchingCardIndex(userId);

    // Кожен шлях видаляється окремо: правила вузлів відрізняються, тож одна
    // відмова не має залишити всі інші копії персональних даних недоторканими.
    const profilePaths = [
      PROFILE_NODES.matchingCards,
      PROFILE_NODES.profileDetails,
      PROFILE_NODES.profileContacts,
      PROFILE_NODES.profileWorkflow,
      PROFILE_NODES.profileTechnical,
    ];
    const deletionResults = await Promise.allSettled(
      profilePaths.map(path => remove(ref2(db, `${path}/${userId}`))),
    );
    const failedPaths = profilePaths.filter((path, index) => deletionResults[index].status === 'rejected');
    if (failedPaths.length) {
      throw new Error(`Не вдалося видалити вузли анкети: ${failedPaths.join(', ')}`);
    }
    if (purgeProposals) {
      const { purgeCardOverlays } = await import('../utils/multiAccountEdits');
      await purgeCardOverlays(userId, { throwOnError: true, removeSearchAliases: true });
    }
    console.log(`Картка користувача та її профільні вузли видалені: ${userId}`);

    // Відгуки йдуть разом з карткою: інакше вони лишаються сиротами під id,
    // якого вже немає, і прогін «Публічні коментарі» щоразу звітує про них як
    // про пропуски. Копія, яку порівняння дублікатів переклало на іншу картку
    // (`copyPublicCommentsBetweenCards`), лежить під **її** id окремим записом,
    // тож видалення цього вузла її не зачіпає. Окремо від `profilePaths`,
    // бо видаляє картку й авторка чернетки, а чужі відгуки знімає лише адмін:
    // відмова тут не мусить валити видалення анкети.
    await removePublicCommentsOfDeletedCard(userId);

    // Нотатки, реакції й дати дзвінка про цю картку теж ідуть разом з нею:
    // вони лежать під власниками, а не під карткою, і лишались сиротами.
    // Переносити їх на справжню картку треба **до** видалення — порівнянням
    // (⇆ → «Позначки власників»). Відмова тут видалення не валить.
    try {
      const { cleared } = await removeOwnerMarksOfCard(userId);
      if (cleared) console.log(`Знято позначок власників: ${cleared}`);
    } catch (error) {
      console.warn(`Не вдалося зняти позначки власників картки ${userId}`, error);
      toast.error(`Позначки власників картки ${userId} не знято: ${error?.message || error}`);
    }
    // Нотатка інспектора й історія вагітностей лежать під карткою і йдуть
    // разом з нею; переносити їх теж треба порівнянням до видалення.
    try {
      await removeAdminDataOfCard(userId);
    } catch (error) {
      console.warn(`Не вдалося зняти адмінські дані картки ${userId}`, error);
      toast.error(`Дані картки ${userId} ${error?.message || error}`);
      if (strict) throw error;
    }

    removeCard(userId);
    clearEmptySearchQueryCache();
    clearMatchingSearchResultCache();

    if (!notify) return;
    if (deletedFields.length) {
      toast.success(`Видалені дані:\n${deletedFields.join('\n')}`, {
        style: { whiteSpace: 'pre-line' },
      });
    } else {
      toast.success(`Картку видалено: ${userId}`);
    }
  } catch (error) {
    console.error(`Помилка під час видалення searchId для userId: ${userId}`, error);
    if (purgeProposals || strict) throw error;
  }
});
/**
 * Усі анкети одним читанням — з вузлів, а не з legacy-колекції.
 *
 * Це вхід експорту контактів: він свідомо читає бекенд цілком і не бере
 * нічого з localStorage. Раніше читав `/users`, тобто експортував дзеркало:
 * анкети, заведеної у вебі, у ньому немає, а поле, стерте у вебі, у ньому ще
 * лежить. Збірка та сама, що й для індексації, — і рівно тому експорт і
 * пошуковий індекс тепер не можуть розійтись.
 */
export const fetchAllUsersFromRTDB = async () => {
  try {
    const usersData = (await loadProfilesFromNodesForIndexing()) || {};

    // Формуємо масив пар [userId, userObject]
    const mergedUsersArray = Object.keys(usersData).map(userId => [
      userId,
      { userId, ...(usersData[userId] || {}) },
    ]);

    // Обмежуємо результати першими 3
    const limitedUsersArray = mergedUsersArray;
    // .slice(0, 40);

    // Перетворюємо назад в об’єкт
    const limitedUsers = Object.fromEntries(limitedUsersArray);

    console.log('Отримано перших 3 користувачів:', limitedUsers);
    return limitedUsers;
  } catch (error) {
    console.error('Помилка при отриманні даних:', error);
    return null;
  }
};

