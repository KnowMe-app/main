/**
 * Памʼять пошуку за контактами (`searchId`) для адміна на `AddNewProfile`.
 *
 * Пошук за контактом навмисно не бере відповідь із кешу запитів
 * (`requiresLiveSearchIdLookup`): контакт може належати чернетці чи пропозиції,
 * стан якої щойно змінився. Але адмін, що повторює той самий список id, щоразу
 * чекав на ту саму відповідь бази (08.12, на прохання власниці продукту).
 * Тож відповідь памʼятається **лише в памʼяті цієї вкладки** (не в
 * localStorage — дані чернеток на диску не осідають), на час, який задає
 * екран (`liveLookupMemoMs`), і скидається на кожен запис анкети, індексу
 * `searchId` чи чернетки (`clearLiveSearchMemo`). Відповідь пошуку, під час
 * якого щось записувалось, не запамʼятовується: вона могла прочитати стан до
 * запису.
 */

const MAX_ENTRIES = 500;

const entries = new Map();
let generation = 0;
let pendingWrites = 0;

const clone = value => {
  if (value === null || typeof value !== 'object') return value;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Нижче — JSON.
    }
  }
  return JSON.parse(JSON.stringify(value));
};

export const LIVE_SEARCH_MEMO_ADMIN_TTL_MS = 10 * 60 * 1000;

export const liveSearchMemoGeneration = () => generation;

export const clearLiveSearchMemo = () => {
  entries.clear();
  generation += 1;
};

export const readLiveSearchMemo = (key, ttlMs, now = Date.now()) => {
  if (!key || !(ttlMs > 0)) return { hit: false };
  const entry = entries.get(key);
  if (!entry) return { hit: false };
  if (now - entry.at > ttlMs) {
    entries.delete(key);
    return { hit: false };
  }
  return { hit: true, value: clone(entry.value) };
};

export const rememberLiveSearch = (key, value, startedAtGeneration, now = Date.now()) => {
  if (!key || value === null || value === undefined) return false;
  if (pendingWrites > 0 || startedAtGeneration !== generation) return false;
  if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
  entries.set(key, { at: now, value: clone(value) });
  return true;
};

/**
 * Обгортка запису: памʼять скидається і до запису, і після нього, а поки
 * запис летить, нічого нового не запамʼятовується.
 */
export const invalidatingLiveSearchMemo = write => async (...args) => {
  pendingWrites += 1;
  clearLiveSearchMemo();
  try {
    return await write(...args);
  } finally {
    pendingWrites -= 1;
    clearLiveSearchMemo();
  }
};
