import toast from "react-hot-toast";
import {
  auth,
  fetchUserById,
  updateDataInRealtimeDB,
  updateProfileNodesInRTDB,
} from "components/config";
import { updateCachedUser } from "utils/cache";
import { formatDateAndFormula, formatDateToServer } from "components/inputValidations";
import { makeUploadedInfo } from "components/makeUploadedInfo";
import { getUserStateShape, markUserPendingRemove, updateUserInState } from "./userStateUpdate";
import { isAccountProfileCard } from "utils/multiAccountEdits";
import { CARD_LIST_FILTER } from "utils/cardListQuery";
import { isDraftProfileRecord, saveDraftProfileFields } from "utils/profileRecordSource";

// Картка «Списку» на `AddNewProfile`, якій щойно поставили дату дзвінка поза
// запитом списку (скажімо, «через тиждень» у «Кому дзвонити»), зникає
// анімацією — так, як колись робив лише GIT (`'DATE2'`). Чи лишається вона в
// списку, каже сам екран (`isDateInRange` = `cardListKeepsValue`).
const removesCardWhenDateLeavesList = currentFilter => currentFilter === CARD_LIST_FILTER;

// Стерте поле лишається в стані порожнім рядком, а не зникає ключем.
//
// Картка списку на `AddNewProfile` складається з кешу й стану
// (`{ ...cachedCard, ...currentUser }`). Поки стирання знімало ключ зі стану,
// кеш підставляв стару дату назад: на кожну літеру `onChange` (без запису, тож
// кеш не чіпався) дата знову малювалась у полі, а `onBlur` бачив уже її, а не
// порожнє поле, і записував стару дату ще раз. Стерти «Get in touch» у списку
// не виходило ніяк — лише у відкритій окремо картці, де кешу в злитті немає.
// Порожній рядок перекриває кеш, а в базу стирання й далі йде як `null`
// (`removeKeys` у `handleSubmit`).
const CLEARED_FIELD_VALUE = '';

export const handleChange = (
  setUsers,
  setState,
  userId,
  key,
  value,
  click,
  options = {}
) => {
  const triggerHistorySnapshot = payload => {
    if (typeof options?.onSubmitHistorySnapshot !== 'function') {
      return;
    }
    const snapshot = payload && typeof payload === 'object' ? { ...payload } : payload;
    options.onSubmitHistorySnapshot(snapshot);
  };

  const submitWithHistory = (payload, removalList = []) => {
    triggerHistorySnapshot(payload);
    handleSubmit(payload, 'overwrite', removalList);
  };

  const formatValue = (k, v) => {
    if (k === 'getInTouch' || k === 'lastCycle') return formatDateAndFormula(v);
    if (k === 'lastDelivery') return formatDateToServer(v);
    return v;
  };

  // Одиночна картка (`state`) і список (`users`) живуть поруч в одному екрані.
  // Правка картки зі списку не мусить лягати в іншу, відкриту окремо картку:
  // поки `setState` писав у будь-який стан, дата дзвінка однієї картки
  // переїжджала в чужу відкриту анкету.
  const belongsToAnotherCard = prev =>
    Boolean(
      prev
      && typeof prev === 'object'
      && userId
      && (prev.userId ? prev.userId !== userId : typeof setUsers === 'function'),
    );

  const invokeSetUsers = updater => {
    if (typeof setUsers === 'function') {
      setUsers(updater);
    }
  };

  const submitWithoutUsers = (data, removalList, wasClicked) => {
    if (!wasClicked || typeof setUsers === 'function') {
      return;
    }

    const payload = typeof data === 'object' && data !== null ? { ...data } : {};
    const resolvedId = userId || payload.userId;

    if (!resolvedId) {
      return;
    }

    submitWithHistory({ ...payload, userId: resolvedId }, removalList);
  };

  if (typeof key === 'object' && key !== null) {
    const updates = key;
    const clickFlag = value;
    const opts = click || {};
    const formattedEntries = Object.entries(updates).map(([k, v]) => [k, formatValue(k, v)]);
    const shouldDrop = (key, value) =>
      (key === 'lastDelivery' || key === 'getInTouch') && !value;
    const formatted = Object.fromEntries(
      formattedEntries.filter(([k, v]) => !shouldDrop(k, v))
    );
    const actionTimestamp = clickFlag ? Date.now() : undefined;
    const formattedWithAction =
      actionTimestamp !== undefined
        ? { ...formatted, lastAction: actionTimestamp }
        : formatted;
    const removeKeys = formattedEntries.filter(([k, v]) => shouldDrop(k, v)).map(([k]) => k);
    removeKeys.forEach(key => {
      formattedWithAction[key] = CLEARED_FIELD_VALUE;
    });

    if (setState)
      setState(prev => {
        if (belongsToAnotherCard(prev)) return prev;
        const newState = { ...prev, ...formattedWithAction };
        submitWithoutUsers(newState, removeKeys, clickFlag);
        return newState;
      });
    else {
      submitWithoutUsers(formattedWithAction, removeKeys, clickFlag);
    }

    const applyUpdates = prevState => {
      return updateUserInState(prevState, userId, currentUser => {
        const updatedUser = { ...currentUser, ...formattedWithAction };
        clickFlag &&
          submitWithHistory(
            { ...updatedUser, userId: userId || updatedUser.userId },
            removeKeys,
          );
        return updatedUser;
      });
    };

    invokeSetUsers(applyUpdates);

    if (
      formatted.getInTouch &&
      removesCardWhenDateLeavesList(opts.currentFilter) &&
      opts.isDateInRange &&
      !opts.isDateInRange(formatted.getInTouch)
    ) {
      invokeSetUsers(prev => markUserPendingRemove(prev, userId));
    }
    return;
  }

  const newValue = formatValue(key, value);
  const removalKeys =
    (key === 'lastDelivery' || key === 'getInTouch') && !newValue ? [key] : [];

  const stateValue = removalKeys.length ? CLEARED_FIELD_VALUE : newValue;

  if (setState)
    setState(prev => {
      if (belongsToAnotherCard(prev)) return prev;
      const newState = { ...prev, [key]: stateValue };
      if (click) {
        newState.lastAction = Date.now();
      }
      submitWithoutUsers(newState, removalKeys, click);
      return newState;
    });
  else {
    const payload =
      (key === 'lastDelivery' || key === 'getInTouch') && !newValue
        ? {}
        : { [key]: newValue };
    submitWithoutUsers(payload, removalKeys, click);
  }

  if (setState) {
    invokeSetUsers(prevState => {
      return updateUserInState(prevState, userId, currentUser => {
        const updatedUser = { ...currentUser, [key]: stateValue };
        if (click) {
          updatedUser.lastAction = Date.now();
        }
        click &&
          submitWithHistory(
            { ...updatedUser, userId: userId || updatedUser.userId },
            removalKeys,
          );
        return updatedUser;
      });
    });
  } else {
    invokeSetUsers(prevState => {
      return updateUserInState(prevState, userId, currentUser => {
        const updatedUser = { ...currentUser, [key]: stateValue };
        if (click) {
          updatedUser.lastAction = Date.now();
        }
        click &&
          submitWithHistory(
            { ...updatedUser, userId: userId || updatedUser.userId },
            removalKeys,
          );
        return updatedUser;
      });
    });
  }

  if (
    key === 'getInTouch' &&
    removesCardWhenDateLeavesList(options.currentFilter) &&
    options.isDateInRange &&
    !options.isDateInRange(newValue)
  ) {
    invokeSetUsers(prev => {
      if (!prev || typeof prev !== 'object') {
        return prev;
      }
      return markUserPendingRemove(prev, userId);
    });
  }
};

// Ланцюжок видалень: одна картка — один запис за раз.
//
// Хрестики натискають серіями: десяток ключів за кілька секунд. Поки кожен клік
// слав власний незалежний, ні з чим не впорядкований запис, вони йшли внапуск —
// і кожен тягнув за собою окремий прогін проєкції стрічки, який читає анкету,
// читає проєкцію і лістить Storage. Тут вони шикуються в ланцюжок: перший клік
// іде одразу (без штучної затримки і без вікна, в якому видалення можна
// втратити, закривши вкладку), а все, що натиснули, поки той запис у польоті,
// накопичується і йде наступним запитом — одним `update` на всі ключі одразу.
// Десять кліків стають двома-трьома записами, і жоден ключ не губиться.
//
// `card` — накопичений стан картки після всіх видалень цієї серії. Наступний
// клік рахується саме від нього, а не від знімка з рендера: React ще не
// перемалював список, тож знімок у замиканні відстає рівно на всі попередні
// кліки серії.
const fieldRemovalQueues = new Map();

const flushFieldRemovals = async userId => {
  const entry = fieldRemovalQueues.get(userId);
  if (!entry || entry.flushing) return;

  entry.flushing = true;
  try {
    while (entry.removalKeys.size) {
      const removalList = [...entry.removalKeys];
      // Чернетка йде цілою карткою: лише з неї `handleSubmit` знає, що це
      // чернетка і чия вона, — з голого `{ userId, ключ }` видалення лягало у
      // вузли готової анкети, а в чернетці поле лишалось.
      const payload = isDraftProfileRecord(entry.card) ? { ...entry.card, userId } : { userId };
      entry.topLevelKeys.forEach(key => {
        // Ключа немає в накопиченій картці — значить, його зносять цілком, і
        // null за нього підставить handleSubmit за removalList. Є — значить,
        // зняли лише частину (елемент масиву чи вкладений ключ), і в базу має
        // лягти те, що лишилось.
        if (Object.prototype.hasOwnProperty.call(entry.card, key)) {
          payload[key] = entry.card[key];
        }
      });

      entry.removalKeys = new Set();
      entry.topLevelKeys = new Set();

      try {
        await handleSubmit(payload, 'overwrite', removalList);
      } catch (error) {
        console.error('[removeField] не вдалося зберегти видалення полів', {
          userId,
          removalList,
          error,
        });
      }
    }
  } finally {
    entry.flushing = false;
    if (!entry.removalKeys.size) {
      fieldRemovalQueues.delete(userId);
    }
  }
};

const enqueueFieldRemoval = (userId, removalKey, topLevelKey, cardAfterRemoval) => {
  let entry = fieldRemovalQueues.get(userId);
  if (!entry) {
    entry = {
      card: cardAfterRemoval,
      removalKeys: new Set(),
      topLevelKeys: new Set(),
      flushing: false,
    };
    fieldRemovalQueues.set(userId, entry);
  }

  entry.card = cardAfterRemoval;
  if (removalKey) entry.removalKeys.add(removalKey);
  entry.topLevelKeys.add(topLevelKey);

  if (entry.flushing) return;
  // Мікротаска, а не таймер: затримки немає, але кліки одного тіку встигають
  // злитися в один запис. Планувати треба саме звідси — enqueue може статись з
  // updater-колбека setUsers, тобто під час рендеру, а мережевий запис звідти
  // стартувати не повинен.
  const run = () => flushFieldRemovals(userId);
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(run);
  } else {
    Promise.resolve().then(run);
  }
};

/** Стан ланцюжка для цієї картки — база для розрахунку наступного видалення. */
export const peekQueuedRemovalCard = userId => fieldRemovalQueues.get(userId)?.card ?? null;

export const removeField = (
  userId,
  nestedKey,
  setUsers,
  setState,
  removedKey = nestedKey,
  options = {},
) => {
  const keys = nestedKey.split('.');

  const removePath = obj => {
    if (obj === undefined || obj === null) {
      return { changed: false, value: obj };
    }

    const removeRecursive = (current, depth) => {
      if (current === undefined || current === null) {
        return { changed: false, value: current };
      }

      const key = keys[depth];
      const isLast = depth === keys.length - 1;

      if (Array.isArray(current)) {
        if (!/^\d+$/.test(key)) {
          return { changed: false, value: current };
        }

        const index = Number(key);
        if (index < 0 || index >= current.length) {
          return { changed: false, value: current };
        }

        if (isLast) {
          const newArray = current.slice();
          newArray.splice(index, 1);
          if (newArray.length === 1) {
            return { changed: true, value: newArray[0] };
          }
          return { changed: true, value: newArray };
        }

        const { changed, value } = removeRecursive(current[index], depth + 1);
        if (!changed) {
          return { changed: false, value: current };
        }

        const newArray = current.slice();
        newArray[index] = value;
        return { changed: true, value: newArray };
      }

      if (typeof current === 'object') {
        if (!Object.prototype.hasOwnProperty.call(current, key)) {
          return { changed: false, value: current };
        }

        if (isLast) {
          const { [key]: _, ...rest } = current;
          return { changed: true, value: rest };
        }

        const { changed, value } = removeRecursive(current[key], depth + 1);
        if (!changed) {
          return { changed: false, value: current };
        }

        return { changed: true, value: { ...current, [key]: value } };
      }

      return { changed: false, value: current };
    };

    return removeRecursive(obj, 0);
  };

  const removalKey = removedKey ?? nestedKey;
  const topLevelKey = keys[0];
  const triggerHistorySnapshot = payload => {
    if (typeof options?.onSubmitHistorySnapshot !== 'function') {
      return;
    }
    const snapshot = payload && typeof payload === 'object' ? { ...payload } : payload;
    options.onSubmitHistorySnapshot(snapshot);
  };

  // В ланцюжок це видалення стає рівно один раз: нижче є два незалежні джерела
  // зміненої картки (синхронний знімок і колбек setUsers), а React до того ж
  // має право переграти свій колбек.
  let submitted = false;

  const submitRemoval = (resolvedUserId, cardAfterRemoval) => {
    if (submitted || !resolvedUserId) {
      return;
    }
    submitted = true;

    // Картка списку збирається з React state і локального кешу. Якщо змінити
    // лише state, старий ключ із кешованої картки знову потрапить у mergedCard
    // ще до завершення фонового запису. Дзеркалимо оптимістичне видалення в
    // той самий кеш синхронно з карткою; handleSubmit повторить це після
    // формування backend payload, що для updateCachedUser є ідемпотентним.
    updateCachedUser(
      { ...cardAfterRemoval, userId: resolvedUserId },
      { removeKeys: removalKey ? [removalKey] : [] },
    );

    triggerHistorySnapshot({ ...cardAfterRemoval, userId: resolvedUserId });
    enqueueFieldRemoval(resolvedUserId, removalKey, topLevelKey, cardAfterRemoval);
  };

  // Головний шлях: рахуємо видалення звичайним синхронним JS — від стану
  // ланцюжка, якщо серія вже почалась, і від знімка картки з рендера, якщо ні.
  // Ніякого React-планувальника в ланцюжку запису немає навмисно: раніше
  // пейлоад знімався всередині updater-колбека setUsers, а React виконує такий
  // колбек синхронно лише через внутрішню оптимізацію "eager state" — і лише
  // поки на цьому fiber немає інших запланованих оновлень. У списку карток
  // setUsers і setState живуть в одному компоненті (AddNewProfile), тож
  // setState нижче вже позначав fiber брудним, колбек setUsers відкладався до
  // рендеру, і перевірка "чи є що слати" бачила ще незаповнені змінні: локально
  // ключ зникав, а в базу не летіло нічого. Саме тому не видалялись поля,
  // наявні у відкритій анкеті (name, writer), і "видалялись" ті, яких у ній не
  // було.
  const cardSnapshot = peekQueuedRemovalCard(userId)
    || (options?.cardData && typeof options.cardData === 'object' ? options.cardData : null);

  if (cardSnapshot) {
    const { changed, value } = removePath(cardSnapshot);
    if (changed) {
      const updated = value ?? {};
      submitRemoval(userId || updated.userId || cardSnapshot.userId, updated);
    }
  }

  if (typeof setUsers === 'function') {
    // Резервний шлях для викликачів без cardData: там картку доводиться брати
    // з updater-колбека. Сам запис звідси не стартує — enqueue лише ставить
    // ключ у ланцюжок, а той шле його вже з мікротаски, поза рендером.
    let capturedChanged = false;

    setUsers(prev => {
      const shape = getUserStateShape(prev);
      const next = updateUserInState(prev, userId, currentUser => {
        const { changed, value } = removePath(currentUser);
        if (!changed) return currentUser;
        const updated = value ?? {};
        const resolvedUserId = userId || updated.userId;
        if (resolvedUserId) {
          capturedChanged = true;
          submitRemoval(resolvedUserId, updated);
        }
        return updated;
      });

      if (shape === 'unknown' || capturedChanged || next !== prev) {
        return next;
      }

      return prev;
    });
  }

  if (typeof setState === 'function') {
    setState(prev => {
      const { changed, value } = removePath(prev);
      return changed ? value : prev;
    });
  }
};

// Записи однієї чернетки — по одному: кожен перевіряє ревізію, яку записав
// попередній, і два внапуск відмовили б один одному «чернетку змінили».
// Відмова не мовчить: картка вже показує правку, а в базі її немає.
const draftSaveQueues = new Map();

const enqueueDraftSave = (cardId, save) => {
  const previous = draftSaveQueues.get(cardId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(save).catch(error => {
    toast.error(`Чернетку не збережено: ${error?.message || error}`);
    throw error;
  });
  draftSaveQueues.set(cardId, next);
  const forget = () => {
    if (draftSaveQueues.get(cardId) === next) draftSaveQueues.delete(cardId);
  };
  next.then(forget, forget);
  return next;
};

export const handleSubmit = async (userData, condition, removeKeys = []) => {
  // Поля, які редагує саме цей екран. Анкета без legacy-тіла отримує рівно їх:
  // решту ключів цей список ніколи й не змінював.
  const workflowFields = [
    'role',
    'getInTouch',
    'lastCycle',
    'myComment',
    'writer',
    'cycleStatus',
    'stimulationSchedule',
  ];
  const contacts = ['instagram', 'facebook', 'email', 'phone', 'telegram', 'tiktok', 'linkedin', 'youtube', 'twitter', 'line', 'otherLink', 'other', 'vk', 'userId'];
  const ppTechnicalInputFields = ['name', 'surname', ...contacts];
  const commonFields = [
    'lastAction',
    'lastLogin2',
    'getInTouch',
    'lastDelivery',
    'ownKids',
    'cycleStatus',
    'stimulationSchedule',
  ];
  const dublicateFields = ['weight', 'height'];

  const uploadedInfo = { ...userData };
  if (uploadedInfo.lastDelivery) {
    uploadedInfo.lastDelivery = formatDateToServer(uploadedInfo.lastDelivery);
  } else {
    delete uploadedInfo.lastDelivery;
  }

  if (uploadedInfo.getInTouch) {
    uploadedInfo.getInTouch = formatDateToServer(uploadedInfo.getInTouch);
  } else {
    delete uploadedInfo.getInTouch;
  }

  // Оновлюємо поле lastAction поточною датою в мілісекундах
  uploadedInfo.lastAction = Date.now();

  // Анкета акаунта пишеться цілком, картка — лише полями, які веде форма.
  const writesAccountProfile = isAccountProfileCard(userData?.userId);
  const basePayload = writesAccountProfile
    ? { ...uploadedInfo }
    : Object.fromEntries(
        Object.entries(uploadedInfo).filter(([key]) =>
          [...workflowFields, ...ppTechnicalInputFields, ...commonFields, ...dublicateFields].includes(key)
        )
      );

  // Явно стерта дата — це видалення, навіть коли викликач не назвав її в
  // `removeKeys`: ключ є, а значення порожнє чи `undefined` (`fieldLastCycle`
  // так знімає дату дзвінка, коли картка виходить із вагітності). Без цього
  // порожнє значення просто випадало з запису: база й кеш тримали стару дату,
  // і картка списку показувала її знову.
  const implicitRemovals = ['getInTouch', 'lastDelivery'].filter(key =>
    Object.prototype.hasOwnProperty.call(userData || {}, key)
    && (userData[key] === undefined || userData[key] === null || userData[key] === ''),
  );

  const removalTargets = [
    ...new Set([
      ...(Array.isArray(removeKeys) ? removeKeys.map(key => String(key)) : []),
      ...implicitRemovals,
    ]),
  ].filter(Boolean);

  const backendPayload = { ...basePayload };
  const nestedRemovalPayload = {};

  removalTargets.forEach(path => {
    if (path.includes('.')) {
      const [topLevel] = path.split('.');
      if (!(topLevel in backendPayload)) {
        nestedRemovalPayload[path.replace(/\./g, '/')] = null;
      }
    } else if (path !== 'userId') {
      backendPayload[path] = null;
    }
  });

  const payloadForBackend = {
    ...backendPayload,
    ...nestedRemovalPayload,
  };

  // Чернетка (картка з видачі пошуку, `operation: 'create'`) пишеться в себе
  // саму, як і з форми (`remoteUpdate` в `AddNewProfile`). Доти дата дзвінка,
  // роль чи цикл, поставлені в картці списку, йшли у вузли готової анкети:
  // поруч із чернеткою виростала друга картка з кількох полів, а сама чернетка
  // правки не бачила. У спільний кеш карток чернетка теж не лягає.
  if (isDraftProfileRecord(userData)) {
    const fields = { ...backendPayload };
    delete fields.lastAction;
    // Знято частину поля (елемент масиву) — у чернетку лягає те, що лишилось.
    removalTargets.filter(path => path.includes('.')).forEach(path => {
      const [topLevel] = path.split('.');
      fields[topLevel] = userData[topLevel] ?? null;
    });
    return enqueueDraftSave(userData.userId, () => saveDraftProfileFields({
      record: userData,
      fields,
      deletedKeys: removalTargets.filter(path => path !== 'userId' && !path.includes('.')),
      actorUid: auth?.currentUser?.uid,
    }));
  }

  updateCachedUser(
    { ...backendPayload, userId: userData.userId },
    { removeKeys: removalTargets },
  );

  if (writesAccountProfile) {
    await updateDataInRealtimeDB(userData.userId, payloadForBackend, 'update');
  } else {
    await updateProfileNodesInRTDB(userData.userId, payloadForBackend, 'update');
  }
};

export const handleSubmitAll = async (userData, overwrite) => {
  const { existingData } = await fetchUserById(userData.userId);
  const uploadedInfo =
    makeUploadedInfo(existingData, userData, overwrite) || {};
  if (uploadedInfo.lastDelivery) {
    uploadedInfo.lastDelivery = formatDateToServer(uploadedInfo.lastDelivery);
  } else {
    delete uploadedInfo.lastDelivery;
  }

  uploadedInfo.lastAction = Date.now();

  updateCachedUser({ ...uploadedInfo, userId: userData.userId });

  if (isAccountProfileCard(userData?.userId)) {
    await updateDataInRealtimeDB(userData.userId, uploadedInfo, 'update');
  } else {
    await updateProfileNodesInRTDB(userData.userId, uploadedInfo, 'update');
  }
};
