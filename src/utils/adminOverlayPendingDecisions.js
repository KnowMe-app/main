/**
 * Рішення адміна про пропозицію редактора («ОК» чи «×») — на пристрої, до запису.
 *
 * Чому. Прийняти пропозицію — довгий ланцюжок запитів: захоплення пропозиції,
 * запис поля, індекси, картка стрічки, зняття з шару редактора, журнал. На
 * мобільному звʼязку це секунди, без звʼязку — транзакція висить у памʼяті
 * вкладки. Тож «ОК» ставить значення на екран одразу, а саме рішення спершу
 * лягає сюди (`km.adminOverlayPending.v1:{uid}`) і знімається, лише коли база
 * його прийняла або остаточно відмовила. Закрита чи перезавантажена вкладка
 * доводить ланцюжок до кінця на наступному відкритті картотеки й на подію
 * `online` (`utils/adminOverlayDecisionRunner`) — так само, як
 * недослані правки самої картки (`utils/adminCardPendingSaves`).
 *
 * Ключ рішення — картка, поле й підпис рядка пропозиції: друге натискання на
 * той самий рядок заміняє перше, а не ставить його в чергу двічі.
 */

const STORAGE_KEY_PREFIX = 'km.adminOverlayPending.v1:';
// Стеля життя, як у правок картки: рішення, яке місяць не вдалось дослати,
// вже нічого не означає.
export const ADMIN_OVERLAY_PENDING_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const listeners = new Set();
let lastStamp = 0;
let version = 0;

const storageKey = uid => `${STORAGE_KEY_PREFIX}${uid}`;
const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const nextStamp = () => {
  const now = Date.now();
  lastStamp = now > lastStamp ? now : lastStamp + 1;
  return lastStamp;
};

const notify = () => {
  version += 1;
  listeners.forEach(listener => {
    try {
      listener();
    } catch {
      // слухач не мусить ламати збереження
    }
  });
};

const isValidDecision = decision => isPlainObject(decision)
  && typeof decision.cardUserId === 'string' && decision.cardUserId
  && typeof decision.fieldName === 'string' && decision.fieldName
  && typeof decision.editorUserId === 'string' && decision.editorUserId
  && (decision.action === 'accept' || decision.action === 'discard');

const readAll = uid => {
  if (!uid) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey(uid)) || '{}');
    if (!isPlainObject(parsed)) return {};
    const cutoff = Date.now() - ADMIN_OVERLAY_PENDING_MAX_AGE_MS;
    return Object.fromEntries(
      Object.entries(parsed).filter(([key, entry]) => key && Number(entry?.at) > cutoff && isValidDecision(entry?.decision))
    );
  } catch {
    return {};
  }
};

const writeAll = (uid, all) => {
  if (!uid) return false;
  try {
    if (Object.keys(all).length) localStorage.setItem(storageKey(uid), JSON.stringify(all));
    else localStorage.removeItem(storageKey(uid));
    return true;
  } catch {
    return false;
  } finally {
    notify();
  }
};

// JSON знімає `undefined` і функції — у базу вони й так не йдуть.
const toStorable = value => {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
};

export const buildOverlayDecisionKey = ({ cardUserId, fieldName, signature }) => (
  `${cardUserId}::${fieldName}::${signature || ''}`
);

export const sanitizeOverlayValue = value => {
  if (Array.isArray(value)) {
    const normalized = value.map(item => sanitizeOverlayValue(item)).filter(item => item !== '');
    return normalized.join(', ');
  }

  if (value === null || value === undefined) return '';
  return String(value).trim();
};

/** Підпис рядка пропозиції: той самий у формі картки й у черзі «Пропозиції». */
export const getOverlayEntrySignature = entry => {
  const value = sanitizeOverlayValue(entry?.value);
  const replaced = entry?.replacement ? JSON.stringify(entry.replacement.from) : '';
  return `${value}::${entry?.editorUserId || ''}::${entry?.isDeleted ? '1' : '0'}::${replaced}`;
};

/**
 * Покласти рішення на пристрій до запису. Повертає `{ key, at }`, з якими його
 * потім знімає `forgetOverlayDecision`, або `null`, коли диска немає.
 */
export const rememberOverlayDecision = (uid, decision) => {
  const storable = toStorable(decision);
  if (!uid || !isValidDecision(storable)) return null;
  const key = buildOverlayDecisionKey(storable);
  const all = readAll(uid);
  const at = nextStamp();
  all[key] = { at, decision: storable };
  return writeAll(uid, all) ? { key, at } : null;
};

/** Зняти рішення — лише своє (`at`): новіше рішення про той самий рядок лишається. */
export const forgetOverlayDecision = (uid, key, at) => {
  if (!uid || !key) return;
  const all = readAll(uid);
  if (!all[key] || (at && all[key].at !== at)) return;
  delete all[key];
  writeAll(uid, all);
};

/** Рішення, що чекають на базу, від найстарішого; з `cardUserId` — лише цієї картки. */
export const listOverlayDecisions = (uid, cardUserId) => Object.entries(readAll(uid))
  .map(([key, entry]) => ({ key, at: entry.at, decision: entry.decision }))
  .filter(item => !cardUserId || item.decision.cardUserId === String(cardUserId))
  .sort((a, b) => a.at - b.at);

export const subscribeOverlayDecisions = listener => {
  listeners.add(listener);
  const onStorage = event => {
    if (!event?.key || event.key.startsWith(STORAGE_KEY_PREFIX)) {
      version += 1;
      listener();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
};

/** Лічильник змін сховища — знімок для `useSyncExternalStore`. */
export const getOverlayDecisionsVersion = () => version;

/** Вихід з акаунта: недослані рішення — теж памʼять пристрою про читача. */
export const clearAdminOverlayPending = () => {
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith(STORAGE_KEY_PREFIX))
      .forEach(key => localStorage.removeItem(key));
  } catch {
    // нічого
  }
  notify();
};
