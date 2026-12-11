import { get, ref, remove, set, update } from 'firebase/database';
import { database } from '../components/config';
import { programFeedKey } from './programFeed';

/**
 * Сховані читачкою програми — «✕ Не цікаво» у вкладці «Програми» (11.12).
 *
 * `multiData/programDislikes/{читачка}/{картка власника}/{програма}` = коли
 * сховано (мс). Окремо від дизлайку картки (`multiData/dislikes`): схована
 * агенція не ховає своїх програм, а схована програма не ховає агенцію. Пишуть
 * власниця й повні адміни, читає ще й інспектор (`database.rules.json`).
 * Приховане видаляється разом з акаунтом і переноситься при злитті
 * (`functions/accountDeletion.js`, `accountMerge.js`).
 */
export const PROGRAM_DISLIKES_ROOT = 'multiData/programDislikes';

const ID_PATTERN = /^[^.#$[\]/]{1,64}$/;

/** Вузол бази → множина ключів `власник:програма`. */
export const parseProgramDislikes = raw => {
  const keys = new Set();
  if (!raw || typeof raw !== 'object') return keys;
  Object.entries(raw).forEach(([cardId, programs]) => {
    if (!programs || typeof programs !== 'object') return;
    Object.entries(programs).forEach(([programId, at]) => {
      if (Number(at) > 0) keys.add(programFeedKey(cardId, programId));
    });
  });
  return keys;
};

const splitKey = key => {
  const index = String(key || '').indexOf(':');
  if (index <= 0) return null;
  const cardId = key.slice(0, index);
  const programId = key.slice(index + 1);
  return ID_PATTERN.test(cardId) && ID_PATTERN.test(programId) && programId.length <= 40 ? { cardId, programId } : null;
};

export const readProgramDislikes = async ownerId => {
  if (!ownerId) return new Set();
  const snapshot = await get(ref(database, `${PROGRAM_DISLIKES_ROOT}/${ownerId}`));
  return parseProgramDislikes(snapshot.exists() ? snapshot.val() : null);
};

export const setProgramDisliked = async (ownerId, key, disliked, now = Date.now()) => {
  const parts = splitKey(key);
  if (!ownerId || !parts) return false;
  const target = ref(database, `${PROGRAM_DISLIKES_ROOT}/${ownerId}/${parts.cardId}/${parts.programId}`);
  if (disliked) await set(target, now);
  else await remove(target);
  return true;
};

/**
 * Повернути всі сховані програми одним записом. Правила пускають запис на
 * рівні картки, а не всього вузла читачки, тож знімається кожна картка.
 */
export const clearProgramDislikes = async (ownerId, keys) => {
  const cardIds = [...new Set([...(keys || [])].map(splitKey).filter(Boolean).map(parts => parts.cardId))];
  if (!ownerId || !cardIds.length) return false;
  await update(ref(database), Object.fromEntries(cardIds.map(cardId => [`${PROGRAM_DISLIKES_ROOT}/${ownerId}/${cardId}`, null])));
  return true;
};
