import { get, ref } from 'firebase/database';
import { database } from 'components/config';
import { buildOverlayFieldEntries } from 'utils/multiAccountEdits';
import { profileProposalPaths } from 'utils/profileProposalStoragePaths';

/**
 * Доповнення редакторів для картки у списку (`UsersList` → `TopBlock`).
 *
 * Форма відкритої картки читає їх сама (`ProfileForm.readOverlayFieldAdditions`),
 * а список — тут: одне читання `heads/update/{картка}` на картку, лише для
 * адміна. На відміну від форми, список нічого не пише: пропозиції, що вже
 * збігаються з карткою, просто не показуються (`dropEntriesPresentInCard`),
 * а прибирає їх форма, коли картку відкривають. Відповідь тримається 60 с у
 * памʼяті таба, щоб перегортання й повторні рендери списку не читали знову.
 */
export const LIST_OVERLAY_CACHE_TTL_MS = 60 * 1000;

const cache = new Map();

export const clearListOverlayAdditionsCache = cardId => {
  if (cardId) cache.delete(String(cardId));
  else cache.clear();
};

const readListOverlayAdditions = async cardId => {
  const snapshot = await get(ref(database, `${profileProposalPaths.update}/${cardId}`));
  if (!snapshot.exists()) return {};
  return buildOverlayFieldEntries(snapshot.val() || {}) || {};
};

export const loadListOverlayAdditions = (cardId, { now = Date.now() } = {}) => {
  const key = String(cardId || '').trim();
  if (!key) return Promise.resolve({});
  const cached = cache.get(key);
  if (cached && now - cached.at < LIST_OVERLAY_CACHE_TTL_MS) return cached.promise;
  const promise = readListOverlayAdditions(key).catch(error => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, { at: now, promise });
  return promise;
};

const normalizeComparable = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const cardValues = value => {
  if (Array.isArray(value)) return value.map(normalizeComparable).filter(Boolean);
  if (value && typeof value === 'object') return Object.values(value).map(normalizeComparable).filter(Boolean);
  const normalized = normalizeComparable(value);
  return normalized ? [normalized] : [];
};

/** Без пропозицій, які картка вже містить (додавання) чи вже не містить (видалення). */
export const dropEntriesPresentInCard = (fields = {}, card = {}) => {
  const result = {};
  Object.entries(fields || {}).forEach(([fieldName, entries]) => {
    const present = cardValues(card?.[fieldName]);
    const kept = (entries || []).filter(entry => {
      if (entry?.superseded) return false;
      const value = normalizeComparable(entry?.value);
      if (!value) return false;
      return entry.isDeleted ? present.includes(value) : !present.includes(value);
    });
    if (kept.length) result[fieldName] = kept;
  });
  return result;
};
