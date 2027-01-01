import React from 'react';
import toast from 'react-hot-toast';
import {
  auth,
  copyProfilePhotosBetweenCards,
  fetchPublicProfileComments,
  fetchPublicProfileCommentsStrict,
  fetchInspectorNote,
  fetchPregnancyHistory,
  fetchUserComment,
  getAllUserPhotos,
  photoComparisonKey,
  readOwnerMarksForCards,
  resolveOwnerMarkOwnerIds,
  saveMyCardComment,
  saveComparisonField,
  transferInspectorNoteBetweenCards,
  transferOwnerMarksBetweenCards,
  transferPregnancyHistoryBetweenCards,
  updateProfileRole,
} from '../config';
import { setLocalComment } from '../../utils/commentsStorage';
import { copyPublicCommentsBetweenCards } from '../../utils/legacyImportCommentMigration';
import { ADMIN_UIDS, isAdminUid } from '../../utils/accessLevel';
import { describeOwnerMarks } from '../../utils/ownerMarksTransfer';
import { describePregnancyHistory } from '../../utils/pregnancyHistory';
import { OWNER_MULTI_DATA_STRING_FIELDS, resolveFieldOwnerNode } from '../../utils/profileNodeSchema';
import {
  fetchProfileRecordById,
  getDraftRecordCreator,
  isDraftProfileRecord,
  saveDraftProfileFields,
} from '../../utils/profileRecordSource';
import {
  describeCardProposals,
  loadCardProposals,
  transferProposalsBetweenCards,
} from '../../utils/cardProposalsTransfer';
import { notifyCardSideDataChanged } from '../../utils/cardSideDataEvents';
import { clearListOverlayAdditionsCache } from '../../utils/listOverlayAdditions';
import { updateCachedUser } from '../../utils/cache';
import { isJsonStateCard } from '../../utils/jsonProfileImport';
import {
  appendComparisonText,
  appendComparisonValues,
  comparisonValuesForKey,
  currentPersonalComment,
  isFreeTextComparisonKey,
  mergeComparisonText,
  mergeComparisonValues,
} from '../../utils/comparisonValues';
import { isProgramsOwnerRoleHidden, resolveProgramsOwnerRole } from '../../utils/donorPrograms';
import { parseHiddenRoles } from '../../utils/matchingCardIndex';
import {
  describeComparisonProgram,
  listComparisonPrograms,
  programSignature,
} from '../../utils/programsTransfer';
import { readProgramsFromDb, transferProgramsBetweenCards } from '../programs/programsRemote';

let latestCompareRequest = 0;
const pendingCardSaves = new Map();

const queueCardSave = (userId, save) => {
  const previous = pendingCardSaves.get(userId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(save).finally(() => {
    if (pendingCardSaves.get(userId) === next) pendingCardSaves.delete(userId);
  });
  pendingCardSaves.set(userId, next);
  return next;
};

const compareIcon = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7 7h11M7 7l3-3M7 7l3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17 17H6M17 17l-3-3M17 17l-3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// Публічні відгуки — не поле картки, а окреме дерево `comments/{profileId}`,
// тож у таблиці порівняння вони стоять під власним ключем. Раніше їх тут не
// було взагалі: злиття дублікатів переносило поля й особисту нотатку, а
// відгуки лишались на картці, яку закривають, — тобто зникали з очей разом з
// нею. Значення в рядку — самі тексти; переносить їх окремий шлях, який
// зберігає автора й дату (`copyPublicCommentsBetweenCards`).
const PUBLIC_COMMENTS_KEY = 'publicComments';

// Фото теж стоять у таблиці окремим рядком, а не сирим полем `photos`: поле
// тут було виключене (`delKeys`), бо адреси Storage в комірці нічого не кажуть,
// — і разом з ним зникла сама можливість перенести фото з дубліката. Частина
// фото лежить лише в Storage, повз поле, тож рядок бере повний перелік
// (`getAllUserPhotos`), показує мініатюри, а переносить файли
// `copyProfilePhotosBetweenCards`.
const PHOTOS_KEY = 'photos';

const normalizePhotoList = value => (Array.isArray(value) ? value : [value])
  .map(item => (typeof item === 'string' ? item.trim() : ''))
  .filter(Boolean);

/**
 * Позначки власника, які база тримає рядком.
 *
 * Перелік не здогад, а копія схеми: `OWNER_MULTI_DATA_STRING_FIELDS` у
 * `profileNodeSchema` перелічує ті самі поля, і саме на них у
 * `database.rules.json` стоїть `.validate: newData.isString()`.
 */
const OWNER_STRING_KEYS = new Set(OWNER_MULTI_DATA_STRING_FIELDS);

const formatValue = (key, value) => new Set(comparisonValuesForKey(key, value));

// Технічні ключі стану й кешу — не дані людини: показувати їх як «різницю»
// означало б шум (`cachedAt`, `cacheVersion` приходять з кеша пристрою).
// Фото мають власний рядок (`PHOTOS_KEY`).
// Програми (`multiData/programs`) теж мають власний рядок; `programs` в
// анкеті — лише старі записи до переїзду, а `programsAt` — версія кеша.
const HIDDEN_KEYS = new Set([
  'photos', 'programs', 'programsAt', 'duplicate', 'lastAction', 'lastLogin', 'cachedAt', 'cacheVersion', 'cycleStatus', 'rev',
]);

// Решту полів таблиця показує **всі**: доти третина анкети (освіта, професія,
// зовнішність, адреса, винагорода, списки…) стояла у виключеннях, і при
// злитті дубля її просто не було видно — вона йшла на видалення разом з ним.
// Переносити ж уміє не кожне: права доступу з дубля не переносяться ніколи
// (розширили б видимість), а для полів поза схемою вузлів писача немає.
// Такі рядки видно, але дотик їх не переносить.
const ACCESS_KEYS = new Set([
  'accessLevel', 'canCreateProfiles', 'screenAccess', 'additionalAccessRules', 'multiDataSourceUserIds',
]);
// Дата реєстрації — одна, злиття зробило б з неї список.
const READ_ONLY_KEYS = new Set([...ACCESS_KEYS, 'registrationDate']);
const ROLE_KEYS = new Set(['userRole', 'role']);
const SPECIAL_COPY_KEYS = new Set(['myComment', PUBLIC_COMMENTS_KEY, 'writer', 'getInTouch', ...ROLE_KEYS]);

export const canTransferComparisonKey = key => !READ_ONLY_KEYS.has(key)
  && (SPECIAL_COPY_KEYS.has(key) || !!resolveFieldOwnerNode(key));

// Ці ключі лежать під id картки поза анкетою, тож на чернетку переносяться так
// само, як на готову анкету. Поля анкети пишуться в саму чернетку
// (`saveDraftField`): запис у вузли за її id заводив би поруч другу,
// напівготову картку.
const OUTSIDE_PROFILE_KEYS = new Set(['myComment', PUBLIC_COMMENTS_KEY, PHOTOS_KEY, ...OWNER_MULTI_DATA_STRING_FIELDS]);

const mergeFieldValue = (key, sourceValue, targetValue) => {
  if (key === 'getInTouch' || key === 'lastCycle') return sourceValue;
  const merged = isFreeTextComparisonKey(key)
    ? mergeComparisonText(sourceValue, targetValue)
    : mergeComparisonValues(sourceValue, targetValue);
  return OWNER_STRING_KEYS.has(key) ? merged.join(', ') : merged;
};

// Автор чернетки читає її цілком, а готову анкету — ні. Тож поле, перенесене в
// чернетку звичайного користувача, він побачить, і адмін має це знати.
const confirmDraftAuthorAccess = draft => {
  const creator = getDraftRecordCreator(draft);
  return isAdminUid(creator) || window.confirm(
    `Чернетку створив користувач ${creator}. Він побачить перенесене. Перенести?`,
  );
};

const rolesOf = value => [...new Set((Array.isArray(value) ? value : [value])
  .map(item => String(item ?? '').trim().toLowerCase())
  .filter(Boolean))];

export const btnCompare = (
  index,
  users,
  setUsers,
  setShowInfoModal,
  setCompare,
  usersRef,
  style = {},
  content = compareIcon,
  onOpenCard,
  onReactionsMoved,
) => {
  let pairIds = [];
  let requestId;
  // Перемалювання не стоїть у черзі запису (див. `copyValue`), тож два
  // «перенести» поспіль дають два перемалювання, що летять одночасно. Кожне
  // знімає анкети **до** своїх читань, і старше, що повернулось останнім,
  // клало б у таблицю значення до другого запису. Показує лише найновіше.
  let refreshGeneration = 0;

  // Поле готової анкети (чи іншої чернетки) — у саму чернетку, її ревізією й
  // журналом. Зливається зі щойно прочитаними даними чернетки, не зі знімком.
  const saveDraftField = async (key, sourceValue, targetUserId) => {
    const record = (usersRef?.current || users)[targetUserId];
    const saved = await saveDraftProfileFields({
      record,
      fields: draftData => {
        if (ROLE_KEYS.has(key)) {
          const roles = rolesOf(sourceValue);
          if (!roles.length) throw new Error('Порожня роль');
          const role = roles.length === 1 ? roles[0] : roles;
          return { userRole: role, role };
        }
        const value = mergeFieldValue(key, sourceValue, draftData[key]);
        // Одне значення чернетка тримає рядком, як його пише форма автора.
        const isList = Array.isArray(sourceValue) || Array.isArray(draftData[key]);
        return { [key]: Array.isArray(value) && value.length === 1 && !isList ? value[0] : value };
      },
      actorUid: auth.currentUser?.uid,
    });
    const changes = {
      __profileMutationRevision: saved.revision,
      ...(ROLE_KEYS.has(key) && { userRole: saved.data.userRole, role: saved.data.role }),
    };
    const updateRecord = previous => ({ ...previous, [targetUserId]: { ...previous[targetUserId], ...changes } });
    if (usersRef) usersRef.current = updateRecord(usersRef.current);
    setUsers(updateRecord);
    return saved.data[key];
  };

  const copyValue = async (key, sourceValue, targetUserId, sourceUserId, targetValue) => {
    if (!targetUserId) return;
    const latestTarget = (usersRef?.current || users)[targetUserId];
    if (isJsonStateCard(latestTarget)) {
      // Анкета з файлу живе лише в стейті: значення з бази туди переносимо,
      // нічого не записуючи. У базу пише лише протилежний напрямок.
      const updateTarget = previous => ({
        ...previous,
        [targetUserId]: { ...previous[targetUserId], [key]: sourceValue },
      });
      if (usersRef) usersRef.current = updateTarget(usersRef.current);
      setUsers(updateTarget);
      await refreshComparison();
      return;
    }
    const isDraftField = isDraftProfileRecord(latestTarget) && !OUTSIDE_PROFILE_KEYS.has(key);
    if (isDraftField && !confirmDraftAuthorAccess(latestTarget)) return;
    try {
      await queueCardSave(targetUserId, async () => {
        let savedValue;
        if (isDraftField) {
          savedValue = await saveDraftField(key, sourceValue, targetUserId);
        } else if (key === PHOTOS_KEY) {
          const targetPhotos = new Set((targetValue || []).map(url => photoComparisonKey(url, targetUserId)));
          const missing = (sourceValue || []).filter(url => !targetPhotos.has(photoComparisonKey(url, sourceUserId)));
          const copied = await copyProfilePhotosBetweenCards({ sourceUserId, targetUserId, photoUrls: missing });
          const target = (usersRef?.current || users)[targetUserId] || {};
          if (isDraftProfileRecord(target)) {
            // Фото чернетки — файли в її теці; поля `photos` у даних чернетки
            // адмінський запис не веде (`FORM_ONLY_KEYS`). Таблиця нижче
            // перечитає теку й покаже, чи щось лишилось (зовнішнє посилання).
            toast.success(`Фото: скопійовано ${copied.length} в ${targetUserId}`, { duration: 2500 });
            return;
          }
          // Власні фото лишаються першими: перше — головне (`appendComparisonValues`).
          const merged = appendComparisonValues(copied, normalizePhotoList(target.photos));
          savedValue = await saveComparisonField(targetUserId, PHOTOS_KEY, merged);
          updateCachedUser({ userId: targetUserId, [PHOTOS_KEY]: savedValue });
        } else if (key === PUBLIC_COMMENTS_KEY) {
          await copyPublicCommentsBetweenCards({ sourceProfileId: sourceUserId, targetProfileId: targetUserId });
          const comments = await fetchPublicProfileCommentsStrict([targetUserId]);
          savedValue = (comments?.[targetUserId] || []).map(comment => comment.text);
          notifyCardSideDataChanged(targetUserId);
        } else if (key === 'myComment') {
          const ownerId = auth.currentUser?.uid;
          if (!ownerId) throw new Error('Користувач не визначений');
          // Перенесення не має стирати те, що адмін уже написав на картці-
          // отримувачі: це особиста нотатка, іншого запису цього тексту
          // ніде немає.
          const merged = appendComparisonText(targetValue, sourceValue);
          const result = await saveMyCardComment(targetUserId, merged, ownerId);
          if (!result || typeof result.text !== 'string') throw new Error('Не підтверджено збереження коментаря');
          savedValue = result.text;
          setLocalComment(ownerId, targetUserId, savedValue, result.lastAction);
        } else if (ROLE_KEYS.has(key)) {
          // Роль — не поле вузла, а проєкція картки стрічки й бакет пошуку:
          // пише її лише `updateProfileRole` (обидва ключі разом). Роль з
          // дубля замінює роль отримувача, а не дописується до неї — інакше
          // анкета лишилась би і в старій ролі.
          const roles = rolesOf(sourceValue);
          if (!roles.length) throw new Error('Порожня роль');
          await updateProfileRole(targetUserId, roles);
          savedValue = roles.length === 1 ? roles[0] : roles;
          updateCachedUser({ userId: targetUserId, userRole: savedValue, role: savedValue });
          const updateRole = previous => ({
            ...previous,
            [targetUserId]: { ...previous[targetUserId], userRole: savedValue, role: savedValue },
          });
          if (usersRef) usersRef.current = updateRole(usersRef.current);
          setUsers(updateRole);
        } else {
          const target = (usersRef?.current || users)[targetUserId];
          if (!target) throw new Error('Картку не знайдено');
          savedValue = await saveComparisonField(targetUserId, key, mergeFieldValue(key, sourceValue, target[key]));
          // Чернетка в спільний кеш карток не лягає.
          if (!isDraftProfileRecord(target)) updateCachedUser({ userId: targetUserId, [key]: savedValue });
        }
        const updateTarget = previous => ({
          ...previous,
          [targetUserId]: { ...previous[targetUserId], [key]: savedValue },
        });
        if (usersRef) usersRef.current = updateTarget(usersRef.current);
        setUsers(updateTarget);
        toast.success(`${key} → ${Array.isArray(savedValue) ? savedValue.join(', ') : savedValue}`, { duration: 2500 });
      });
      // Перемалювання таблиці — поза чергою запису картки: воно читає нотатки,
      // відгуки й два лістинги Storage, і поки стояло в черзі, кожне наступне
      // «перенести» чекало ще й на нього.
      await refreshComparison();
    } catch (error) {
      toast.error(`Не вдалося зберегти ${key}: ${error?.message || error}`);
      // Чернетку змінили деінде: показуємо свіжу, щоб наступний дотик пройшов.
      if (isDraftField) await refreshComparison(true).catch(() => undefined);
    }
  };

  // Нерозглянуті доповнення (кольорові значення картки) переїжджають
  // пропозиціями під тим самим автором і знімаються з дубля.
  const moveProposals = async (sourceUserId, targetUserId) => {
    const target = (usersRef?.current || users)[targetUserId];
    if (!target || (isDraftProfileRecord(target) && !confirmDraftAuthorAccess(target))) return;
    try {
      const { moved, cleared } = await queueCardSave(targetUserId, () => transferProposalsBetweenCards({
        sourceCardId: sourceUserId, targetCard: target, actorUid: auth.currentUser?.uid,
      }));
      toast.success(`Доповнення: ${moved ? `перенесено полів ${moved} в ${targetUserId}` : 'вже є на отримувачі'}, знято з ${sourceUserId} — ${cleared}`, { duration: 3500 });
    } catch (error) {
      toast.error(`Не вдалося перенести доповнення: ${error?.message || error}`);
    }
    [sourceUserId, targetUserId].forEach(id => clearListOverlayAdditionsCache(id));
    notifyCardSideDataChanged(sourceUserId, targetUserId);
    await refreshComparison();
  };

  // Обидві картки стоять під таблицею вже намальовані: показуємо на них те, що
  // справді лежить у базі після переносу. Запис уже пройшов, тож збій читання
  // тут — лише старий вигляд до перезавантаження.
  const showMovedOwnerMarks = async (cardIds, ownerIds) => {
    try {
      const marks = await readOwnerMarksForCards(cardIds, ownerIds);
      const viewerId = auth.currentUser?.uid;
      const own = cardId => marks[viewerId]?.[cardId] || {};
      if (ownerIds.includes(viewerId)) {
        cardIds.forEach(cardId => setLocalComment(
          viewerId, cardId, own(cardId).comments?.text || '', own(cardId).comments?.updatedAt,
        ));
        const updateCallDates = previous => cardIds.reduce((next, cardId) => (next[cardId]
          ? { ...next, [cardId]: { ...next[cardId], getInTouch: own(cardId).getInTouch || '' } }
          : next), previous);
        if (usersRef) usersRef.current = updateCallDates(usersRef.current);
        setUsers(updateCallDates);
      }
      onReactionsMoved?.(Object.fromEntries(cardIds.map(cardId => {
        const reaction = kind => ownerIds.map(id => marks[id]?.[cardId]?.[kind]).find(Boolean);
        return [cardId, { favorites: reaction('favorites'), dislikes: reaction('dislikes') }];
      })));
    } catch (error) {
      console.warn('[btnCompare] перенесені позначки не перечитано', error);
    }
    notifyCardSideDataChanged(...cardIds);
  };

  // Позначки власників (нотатка, реакція, дата дзвінка) переїжджають з
  // дубля цілком і знімаються з нього — дубль далі видаляють, і лишене під
  // його id було б сміттям (`transferOwnerMarksBetweenCards`).
  const moveOwnerMarks = async (sourceUserId, targetUserId, ownerIds) => {
    try {
      const { moved, cleared } = await queueCardSave(targetUserId, () => (
        transferOwnerMarksBetweenCards({ sourceCardId: sourceUserId, targetCardId: targetUserId, ownerIds })
      ));
      const movedCount = moved.reduce((sum, item) => sum + item.kinds.length, 0);
      toast.success(`Позначки власників: перенесено ${movedCount}, знято з ${sourceUserId} — ${cleared}`, { duration: 3500 });
      await showMovedOwnerMarks([sourceUserId, targetUserId], ownerIds);
    } catch (error) {
      toast.error(`Не вдалося перенести позначки: ${error?.message || error}`);
    }
    await refreshComparison();
  };

  // Нотатка інспектора лежить під карткою (`multiData/inspectorNotes`), а не
  // під власником, тож переноситься окремим рядком таблиці, а не «Позначками».
  const moveInspectorNote = async (sourceUserId, targetUserId) => {
    try {
      const { moved, cleared } = await queueCardSave(targetUserId, () => (
        transferInspectorNoteBetweenCards({ sourceCardId: sourceUserId, targetCardId: targetUserId })
      ));
      toast.success(`Нотатка інспектора: ${moved ? `перенесена в ${targetUserId}` : 'вже є на отримувачі'}${cleared ? `, знята з ${sourceUserId}` : ''}`, { duration: 3500 });
    } catch (error) {
      toast.error(`Не вдалося перенести нотатку інспектора: ${error?.message || error}`);
    }
    notifyCardSideDataChanged(sourceUserId, targetUserId);
    await refreshComparison();
  };

  // Історія вагітностей — так само під карткою: цикли отримувача лишаються, з
  // дубля додаються лише ті, яких там немає (`planPregnancyHistoryTransfer`).
  const movePregnancyHistory = async (sourceUserId, targetUserId) => {
    try {
      const { moved, cleared } = await queueCardSave(targetUserId, () => (
        transferPregnancyHistoryBetweenCards({ sourceCardId: sourceUserId, targetCardId: targetUserId })
      ));
      toast.success(`Історія вагітностей: ${moved ? `перенесена в ${targetUserId}` : 'вже є на отримувачі'}${cleared ? `, знята з ${sourceUserId}` : ''}`, { duration: 3500 });
    } catch (error) {
      toast.error(`Не вдалося перенести історію вагітностей: ${error?.message || error}`);
    }
    await refreshComparison();
  };

  // Програми лежать окремим вузлом (`multiData/programs/{uid}`), а не в
  // анкеті, тож переносяться власним рядком: дотик дописує програми картки
  // до іншої, не стираючи програм отримувача (`transferProgramsBetweenCards`).
  const movePrograms = async (sourceUser, targetUserId) => {
    const target = (usersRef?.current || users)[targetUserId];
    if (!target || isJsonStateCard(target)) return;
    if (isDraftProfileRecord(target)) {
      toast.error(`${targetUserId} — чернетка: програми переносяться з неї в готову анкету, а не навпаки`);
      return;
    }
    const roles = rolesOf(target.userRole ?? target.role);
    const advertise = !isProgramsOwnerRoleHidden(roles, parseHiddenRoles(target.hiddenRoles));
    try {
      const { added, at } = await queueCardSave(targetUserId, () => transferProgramsBetweenCards({
        sourceUserId: sourceUser.userId,
        targetUserId,
        advertise,
        sourceFallbackItems: sourceUser.programs,
        targetFallbackItems: target.programs,
      }));
      if (!added.length) {
        toast.success(`Програми: у ${targetUserId} вже є всі`, { duration: 2500 });
      } else {
        const programsAt = advertise ? at : undefined;
        updateCachedUser({ userId: targetUserId, programsAt });
        const updateTarget = previous => ({
          ...previous,
          [targetUserId]: { ...previous[targetUserId], programsAt },
        });
        if (usersRef) usersRef.current = updateTarget(usersRef.current);
        setUsers(updateTarget);
        // Без ролі власника програм (агенція, клініка, батьки) картка програм
        // не показує — кажемо одразу, щоб адмін переніс і роль.
        const hint = resolveProgramsOwnerRole(roles)
          ? ''
          : '; на картці їх не видно, доки немає ролі агенції, клініки чи батьків';
        toast.success(`Програми: перенесено ${added.length} в ${targetUserId}${hint}`, { duration: hint ? 6000 : 3500 });
      }
    } catch (error) {
      toast.error(`Не вдалося перенести програми: ${error?.message || error}`);
    }
    await refreshComparison();
  };

  const refreshComparison = async (reloadProfiles = false) => {
    const generation = ++refreshGeneration;
    if (reloadProfiles) {
      const latestBefore = usersRef?.current || users;
      const profiles = await Promise.all(pairIds
        .filter(id => !isJsonStateCard(latestBefore[id]))
        .map(id => fetchProfileRecordById(id, isDraftProfileRecord(latestBefore[id])
          ? { prefer: 'draft', creatorUid: getDraftRecordCreator(latestBefore[id]) }
          : {})));
      const loaded = Object.fromEntries(profiles.filter(Boolean).map(user => [user.userId, user]));
      if (usersRef) usersRef.current = { ...usersRef.current, ...loaded };
      setUsers(previous => ({ ...previous, ...loaded }));
    }
    const latest = usersRef?.current || users;
    const currentUserRaw = latest[pairIds[0]] || {};
    const nextUserRaw = latest[pairIds[1]] || {};
    const ownerId = auth.currentUser?.uid;
    // У анкети з файлу немає ні нотатки, ні відгуків, ні фото в Storage —
    // питати базу про її id нема сенсу.
    const remoteId = user => (isJsonStateCard(user) ? undefined : user.userId);
    const remotePairIds = [remoteId(currentUserRaw), remoteId(nextUserRaw)].filter(Boolean);
    // Автор чернетки — теж власник позначок: картка показує адмінові його
    // нотатку, а таблиця її не бачила, бо питала лише адміна й
    // `multiDataSourceUserIds`. Нотатка інспектора («[чернетка-аналіз …]»)
    // живе окремо (`multiData/inspectorNotes`) і має власний рядок нижче.
    const draftCreatorIds = [currentUserRaw, nextUserRaw].map(getDraftRecordCreator).filter(Boolean);
    const loadOwnerMarks = async () => {
      if (remotePairIds.length !== 2) return { ownerIds: [], marks: {} };
      try {
        const ownerIds = [...new Set([...(await resolveOwnerMarkOwnerIds()), ...draftCreatorIds])];
        return { ownerIds, marks: await readOwnerMarksForCards(remotePairIds, ownerIds) };
      } catch (error) {
        console.warn('[btnCompare] позначки власників не прочитано', error);
        return { ownerIds: [], marks: {}, failed: true };
      }
    };
    const loadInspectorNotes = async () => {
      if (remotePairIds.length !== 2) return {};
      try {
        const notes = await Promise.all(remotePairIds.map(cardId => fetchInspectorNote(cardId)));
        return Object.fromEntries(remotePairIds.map((cardId, index) => [cardId, notes[index]]));
      } catch (error) {
        console.warn('[btnCompare] нотатки інспектора не прочитано', error);
        return { failed: true };
      }
    };
    const loadPregnancyHistories = async () => {
      if (remotePairIds.length !== 2) return {};
      try {
        const histories = await Promise.all(remotePairIds.map(cardId => fetchPregnancyHistory(cardId)));
        return Object.fromEntries(remotePairIds.map((cardId, index) => [cardId, histories[index]]));
      } catch (error) {
        console.warn('[btnCompare] історію вагітностей не прочитано', error);
        return { failed: true };
      }
    };
    // Старі програми, записані ще в анкету, теж показуємо: картку з ними
    // не відкривали після переїзду програм в окремий вузол.
    const loadPrograms = async user => {
      const id = remoteId(user);
      if (!id) return [];
      const stored = await readProgramsFromDb(id);
      return listComparisonPrograms(stored?.items && Object.keys(stored.items).length ? stored.items : user.programs);
    };
    const loadProgramPair = async () => {
      try {
        return await Promise.all([loadPrograms(currentUserRaw), loadPrograms(nextUserRaw)]);
      } catch (error) {
        console.warn('[btnCompare] програми не прочитано', error);
        return { failed: true };
      }
    };
    const loadProposals = async () => {
      // Чужі доповнення читають лише адміни й інспектор.
      if (!isAdminUid(ownerId)) return {};
      try {
        const layers = await Promise.all(remotePairIds.map(loadCardProposals));
        return Object.fromEntries(remotePairIds.map((cardId, index) => [cardId, layers[index]]));
      } catch (error) {
        console.warn('[btnCompare] доповнення не прочитано', error);
        return { failed: true };
      }
    };
    const [currentCommentResult, nextCommentResult, publicByProfile, currentPhotos, nextPhotos, ownerMarks, inspectorNotes, pregnancyHistories, programPair, proposals] = await Promise.all([
      ownerId && remoteId(currentUserRaw) ? fetchUserComment(ownerId, currentUserRaw.userId) : null,
      ownerId && remoteId(nextUserRaw) ? fetchUserComment(ownerId, nextUserRaw.userId) : null,
      fetchPublicProfileComments([remoteId(currentUserRaw), remoteId(nextUserRaw)].filter(Boolean)),
      remoteId(currentUserRaw) ? getAllUserPhotos(currentUserRaw.userId) : [],
      remoteId(nextUserRaw) ? getAllUserPhotos(nextUserRaw.userId) : [],
      loadOwnerMarks(),
      loadInspectorNotes(),
      loadPregnancyHistories(),
      loadProgramPair(),
      loadProposals(),
    ]);
    if (requestId !== latestCompareRequest || generation !== refreshGeneration) return;

    // Тексти — лише для показу різниці; переносить відгуки не ця таблиця, а
    // `copyPublicCommentsBetweenCards`, яка читає їх наново разом з автором.
    const publicCommentTexts = profileId => (publicByProfile?.[profileId] || [])
      .map(comment => String(comment?.text || '').trim())
      .filter(Boolean);

    const currentUser = {
      ...currentUserRaw,
      myComment: currentPersonalComment(currentUserRaw.myComment, currentCommentResult),
      [PUBLIC_COMMENTS_KEY]: publicCommentTexts(currentUserRaw.userId),
    };
    const currentPhotoList = normalizePhotoList(currentPhotos);
    const nextPhotoList = normalizePhotoList(nextPhotos);
    const nextUser = {
      ...nextUserRaw,
      myComment: currentPersonalComment(nextUserRaw.myComment, nextCommentResult),
      [PUBLIC_COMMENTS_KEY]: publicCommentTexts(nextUserRaw.userId),
    };
    const filteredKeys = new Set([
      ...Object.keys(currentUser).filter(key => !HIDDEN_KEYS.has(key) && !key.startsWith('_')),
      ...Object.keys(nextUser).filter(key => !HIDDEN_KEYS.has(key) && !key.startsWith('_')),
    ]);

    const rows = [...filteredKeys].map(key => {
      const currentSet = formatValue(key, currentUser[key]);
      const nextSet = formatValue(key, nextUser[key]);
      if (!currentSet.size && !nextSet.size) return null;
      if ([...currentSet].every(value => nextSet.has(value)) && [...nextSet].every(value => currentSet.has(value))) return null;

      const uniqueCurrent = [...currentSet].filter(value => !nextSet.has(value));
      const uniqueNext = [...nextSet].filter(value => !currentSet.has(value));
      const isUserId = key === 'userId';
      const canCopyPublicComments = key !== PUBLIC_COMMENTS_KEY || isAdminUid(auth.currentUser?.uid);
      const transferable = !isUserId && canTransferComparisonKey(key);
      const canCopyCurrent = transferable && canCopyPublicComments && currentSet.size > 0;
      const canCopyNext = transferable && canCopyPublicComments && nextSet.size > 0;
      const cellStyle = { width: '40%', whiteSpace: 'normal', wordBreak: 'break-word' };
      return (
        <tr key={key}>
          <td
            style={{ width: '20%', whiteSpace: 'normal', wordBreak: 'break-word', color: transferable || isUserId ? undefined : '#888' }}
            title={transferable || isUserId ? undefined : 'Це поле порівняння не переносить'}
          >
            {key}
          </td>
          <td
            style={{ ...cellStyle, cursor: canCopyCurrent ? 'pointer' : 'default' }}
            onClick={canCopyCurrent
              ? () => copyValue(key, currentUser[key], nextUser.userId, currentUser.userId, nextUser[key])
              : undefined}
          >
            {uniqueCurrent.join(', ')}
          </td>
          <td
            style={{ ...cellStyle, cursor: canCopyNext ? 'pointer' : 'default' }}
            onClick={canCopyNext
              ? () => copyValue(key, nextUser[key], currentUser.userId, nextUser.userId, currentUser[key])
              : undefined}
          >
            {uniqueNext.join(', ')}
          </td>
        </tr>
      );
    }).filter(Boolean);

    const photosRow = (() => {
      const currentKeys = new Set(currentPhotoList.map(url => photoComparisonKey(url, currentUser.userId)));
      const nextKeys = new Set(nextPhotoList.map(url => photoComparisonKey(url, nextUser.userId)));
      const uniqueCurrent = currentPhotoList.filter(url => !nextKeys.has(photoComparisonKey(url, currentUser.userId)));
      const uniqueNext = nextPhotoList.filter(url => !currentKeys.has(photoComparisonKey(url, nextUser.userId)));
      if (!uniqueCurrent.length && !uniqueNext.length) return null;
      const photoCell = (unique, source, target, sourceList, targetList) => (
        <td
          style={{ width: '40%', whiteSpace: 'normal', cursor: unique.length ? 'pointer' : 'default' }}
          title={unique.length ? `Перенести ${unique.length} фото в ${target.userId}` : undefined}
          onClick={unique.length
            ? () => copyValue(PHOTOS_KEY, sourceList, target.userId, source.userId, targetList)
            : undefined}
        >
          {unique.map(url => (
            <img key={url} src={url} alt="" style={{ width: 40, height: 40, objectFit: 'cover', margin: 2, borderRadius: 4 }} />
          ))}
          {unique.length ? <div>→ перенести {unique.length}</div> : null}
        </td>
      );
      return (
        <tr key={PHOTOS_KEY}>
          <td style={{ width: '20%' }}>{PHOTOS_KEY}</td>
          {photoCell(uniqueCurrent, currentUser, nextUser, currentPhotoList, nextPhotoList)}
          {photoCell(uniqueNext, nextUser, currentUser, nextPhotoList, currentPhotoList)}
        </tr>
      );
    })();

    // Нотатки, реакції й дати дзвінка кожного власника, видимого адмінові.
    // Рядок — власник, клітинка — його позначки на картці; дотик переносить
    // усі позначки з цієї картки на іншу й знімає їх тут. Писати за власника
    // правила дають лише повним адмінам, інспектор бачить без дотику.
    const canMoveOwnerMarks = ADMIN_UIDS.includes(auth.currentUser?.uid);
    const ownerMarkRows = ownerMarks.ownerIds.map(markOwnerId => {
      const onCurrent = describeOwnerMarks(ownerMarks.marks[markOwnerId]?.[currentUser.userId]);
      const onNext = describeOwnerMarks(ownerMarks.marks[markOwnerId]?.[nextUser.userId]);
      if (!onCurrent.length && !onNext.length) return null;
      const ownerLabel = markOwnerId === ownerId
        ? 'ви'
        : draftCreatorIds.includes(markOwnerId) ? `${markOwnerId} (автор чернетки)` : markOwnerId;
      const marksCell = (parts, source, target) => {
        const canMove = canMoveOwnerMarks && parts.length > 0;
        return (
          <td
            style={{ width: '40%', whiteSpace: 'pre-line', wordBreak: 'break-word', cursor: canMove ? 'pointer' : 'default' }}
            title={canMove ? `Перенести позначки ${ownerLabel} в ${target.userId} і зняти з ${source.userId}` : undefined}
            onClick={canMove ? () => moveOwnerMarks(source.userId, target.userId, ownerMarks.ownerIds) : undefined}
          >
            {parts.join('\n')}
            {canMove ? <div style={{ fontWeight: 700 }}>→ перенести й зняти тут</div> : null}
          </td>
        );
      };
      return (
        <tr key={`owner-marks-${markOwnerId}`}>
          <td style={{ width: '20%', wordBreak: 'break-word' }}>{`Позначки: ${ownerLabel}`}</td>
          {marksCell(onCurrent, currentUser, nextUser)}
          {marksCell(onNext, nextUser, currentUser)}
        </tr>
      );
    }).filter(Boolean);
    const inspectorNoteRow = (() => {
      if (inspectorNotes.failed) return <tr key="inspector-note-failed"><td colSpan={3}>Нотатки інспектора не прочитано</td></tr>;
      const onCurrent = inspectorNotes[currentUser.userId]?.text || '';
      const onNext = inspectorNotes[nextUser.userId]?.text || '';
      if (!onCurrent && !onNext) return null;
      const noteCell = (text, source, target) => {
        const canMove = canMoveOwnerMarks && Boolean(text);
        return (
          <td
            style={{ width: '40%', whiteSpace: 'pre-line', wordBreak: 'break-word', cursor: canMove ? 'pointer' : 'default' }}
            title={canMove ? `Перенести нотатку інспектора в ${target.userId} і зняти з ${source.userId}` : undefined}
            onClick={canMove ? () => moveInspectorNote(source.userId, target.userId) : undefined}
          >
            {text ? `🔎 ${text}` : ''}
            {canMove ? <div style={{ fontWeight: 700 }}>→ перенести й зняти тут</div> : null}
          </td>
        );
      };
      return (
        <tr key="inspector-note">
          <td style={{ width: '20%', wordBreak: 'break-word' }}>Нотатка інспектора</td>
          {noteCell(onCurrent, currentUser, nextUser)}
          {noteCell(onNext, nextUser, currentUser)}
        </tr>
      );
    })();
    const pregnancyHistoryRow = (() => {
      if (pregnancyHistories.failed) return <tr key="pregnancy-history-failed"><td colSpan={3}>Історію вагітностей не прочитано</td></tr>;
      const onCurrent = describePregnancyHistory(pregnancyHistories[currentUser.userId]);
      const onNext = describePregnancyHistory(pregnancyHistories[nextUser.userId]);
      if (!onCurrent.length && !onNext.length) return null;
      const historyCell = (lines, source, target) => {
        const canMove = canMoveOwnerMarks && lines.length > 0;
        return (
          <td
            style={{ width: '40%', whiteSpace: 'pre-line', wordBreak: 'break-word', cursor: canMove ? 'pointer' : 'default' }}
            title={canMove ? `Перенести історію вагітностей в ${target.userId} і зняти з ${source.userId}` : undefined}
            onClick={canMove ? () => movePregnancyHistory(source.userId, target.userId) : undefined}
          >
            {lines.join('\n')}
            {canMove ? <div style={{ fontWeight: 700 }}>→ перенести й зняти тут</div> : null}
          </td>
        );
      };
      return (
        <tr key="pregnancy-history">
          <td style={{ width: '20%', wordBreak: 'break-word' }}>Історія вагітностей</td>
          {historyCell(onCurrent, currentUser, nextUser)}
          {historyCell(onNext, nextUser, currentUser)}
        </tr>
      );
    })();
    const programsRow = (() => {
      if (programPair.failed) return <tr key="programs-failed"><td colSpan={3}>Програми не прочитано</td></tr>;
      const [currentPrograms, nextPrograms] = programPair;
      const currentSignatures = new Set(currentPrograms.map(programSignature));
      const nextSignatures = new Set(nextPrograms.map(programSignature));
      const uniqueCurrent = currentPrograms.filter(program => !nextSignatures.has(programSignature(program)));
      const uniqueNext = nextPrograms.filter(program => !currentSignatures.has(programSignature(program)));
      if (!uniqueCurrent.length && !uniqueNext.length) return null;
      const programsCell = (unique, source, target) => {
        const canMove = canMoveOwnerMarks && unique.length > 0 && !isJsonStateCard(target);
        return (
          <td
            style={{ width: '40%', whiteSpace: 'pre-line', wordBreak: 'break-word', cursor: canMove ? 'pointer' : 'default' }}
            title={canMove ? `Перенести ${unique.length} програм(и) в ${target.userId}` : undefined}
            onClick={canMove ? () => movePrograms(source, target.userId) : undefined}
          >
            {unique.map(describeComparisonProgram).join('\n')}
            {canMove ? <div style={{ fontWeight: 700 }}>→ перенести {unique.length}</div> : null}
          </td>
        );
      };
      return (
        <tr key="programs">
          <td style={{ width: '20%', wordBreak: 'break-word' }}>Програми</td>
          {programsCell(uniqueCurrent, currentUser, nextUser)}
          {programsCell(uniqueNext, nextUser, currentUser)}
        </tr>
      );
    })();
    const proposalsRow = (() => {
      if (proposals.failed) return <tr key="proposals-failed"><td colSpan={3}>Доповнення не прочитано</td></tr>;
      const onCurrent = describeCardProposals(proposals[currentUser.userId], currentUser);
      const onNext = describeCardProposals(proposals[nextUser.userId], nextUser);
      if (!onCurrent.length && !onNext.length) return null;
      const proposalsCell = (lines, source, target) => {
        const canMove = canMoveOwnerMarks && lines.length > 0 && !isJsonStateCard(target);
        return (
          <td
            style={{ width: '40%', whiteSpace: 'pre-line', wordBreak: 'break-word', cursor: canMove ? 'pointer' : 'default' }}
            title={canMove ? `Перенести доповнення в ${target.userId} і зняти з ${source.userId}` : undefined}
            onClick={canMove ? () => moveProposals(source.userId, target.userId) : undefined}
          >
            {lines.join('\n')}
            {canMove ? <div style={{ fontWeight: 700 }}>→ перенести й зняти тут</div> : null}
          </td>
        );
      };
      return (
        <tr key="proposals">
          <td style={{ width: '20%', wordBreak: 'break-word' }}>Доповнення</td>
          {proposalsCell(onCurrent, currentUser, nextUser)}
          {proposalsCell(onNext, nextUser, currentUser)}
        </tr>
      );
    })();
    const ownerMarksFailedRow = ownerMarks.failed ? (
      <tr key="owner-marks-failed"><td colSpan={3}>Позначки власників не прочитано</td></tr>
    ) : null;

    setCompare(
      <div style={{ fontSize: '10px', fontFamily: 'Arial, sans-serif' }}>
        <table border="1" cellSpacing="0" cellPadding="5" style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr><th style={{ width: '20%' }}>Key</th>{[currentUser, nextUser].map(user => (
            <th key={user.userId} style={{ width: '40%' }}>
              {onOpenCard && !isJsonStateCard(user) ? <button type="button" onClick={() => onOpenCard(user.userId, () => refreshComparison(true))}>{user.userId}</button> : user.userId}
            </th>
          ))}</tr></thead>
          <tbody>{inspectorNoteRow}{pregnancyHistoryRow}{ownerMarkRows}{ownerMarksFailedRow}{proposalsRow}{photosRow}{programsRow}{rows}</tbody>
        </table>
      </div>,
    );
  };

  const handleCompareClick = async e => {
    e.stopPropagation();
    pairIds = Object.keys(users).slice(index, index + 2);
    if (pairIds.length !== 2) return;
    requestId = ++latestCompareRequest;
    setCompare(null);
    setShowInfoModal('compareCards');
    try {
      await refreshComparison();
    } catch (error) {
      toast.error(`Не вдалося відкрити порівняння: ${error?.message || error}`);
    }
  };

  return (
    <button
      type="button"
      style={{ ...styles.removeButton, ...style }}
      aria-label="Порівняти"
      title="Порівняти"
      onClick={handleCompareClick}
    >
      {content}
    </button>
  );
};

const styles = {
  removeButton: {
    width: '30px', height: '30px', minHeight: '30px', padding: 0,
    backgroundColor: 'purple', color: 'white', border: 'none', borderRadius: '9px',
    cursor: 'pointer', position: 'static', display: 'inline-flex', alignItems: 'center',
    justifyContent: 'center', boxShadow: '0 3px 8px rgba(17, 24, 39, 0.25)',
  },
};
