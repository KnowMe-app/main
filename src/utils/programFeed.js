/**
 * Видача програм на `/matching` — один алгоритм для донорки й сурогатної
 * мами (11.12, на прохання власниці продукту).
 *
 * Читачка бачить не картки агенцій, а програми всіх агенцій одним списком.
 * Логіка вибору однакова для обох ролей. Різняться лише самі програми:
 * донорці — донорські, СМ — програми СМ (`resolveViewerProgramType`), а суми
 * й вимоги кожна програма несе сама (`programBreakdown`, `evaluateProgram`).
 * Окремої гілки «для СМ» чи «для донорки» тут немає й не має бути.
 *
 * Сортування — чотири, у порядку рейки: «Підходять мені» (типове),
 * «Нові», «Сума з доплатами», «Гарантована сума». «Підходять мені» групує
 * за збігом з анкетою (підходять → можуть підходити → підійдуть пізніше →
 * не підходять), а всередині групи ставить вищу гарантовану суму першою.
 * Решта трьох — один список без груп: людина сама попросила інший порядок,
 * а вердикт «підходить / ні» лишається на кожній програмі.
 *
 * Сховане читачкою — окремо для програми (`hiddenProgramKeys`, ключ
 * `власник:програма`) й для агенції (`hiddenOwnerIds`). Схована агенція не
 * ховає своїх програм: це різні рішення («не цікавить ця програма» проти
 * «не хочу бачити цю агенцію в списку»).
 *
 * Власники без жодної програми типу читачки йдуть окремим списком у кінці
 * (`ownersWithoutPrograms`): у них можна спитати актуальні програми напряму,
 * і хтось шукає саме конкретну агенцію, а не найбільшу суму.
 */
import {
  evaluateProgram,
  programBreakdown,
  programGuaranteedUsd,
} from './donorPrograms';
import { programMoneyInUsd } from './programCurrency';

export const PROGRAM_FEED_SORTS = Object.freeze(['fit', 'new', 'max', 'guaranteed']);
export const DEFAULT_PROGRAM_FEED_SORT = 'fit';

export const PROGRAM_FEED_SORT_LABELS = Object.freeze({
  fit: 'Підходять мені',
  new: 'Нові',
  max: 'З доплатами',
  guaranteed: 'Гарантовано',
});

/** Групи «Підходять мені» в порядку показу. */
export const PROGRAM_FEED_GROUPS = Object.freeze(['match', 'uncertain', 'later', 'mismatch']);

export const normalizeProgramFeedSort = value => (PROGRAM_FEED_SORTS.includes(value) ? value : DEFAULT_PROGRAM_FEED_SORT);

export const programFeedKey = (ownerId, programId) => `${ownerId}:${programId}`;

/** Стан програми щодо анкети: той самий, що в рядку агенції (`programFitState`). */
export const programFeedFitState = result => {
  if (!result) return 'uncertain';
  if (!result.matches) return 'mismatch';
  if (result.uncertain) return 'uncertain';
  return result.later ? 'later' : 'match';
};

const moneyInUsd = (money, rates) => {
  if (!money || !(money.amount > 0)) return null;
  const parts = Array.isArray(money.parts) && money.parts.length ? money.parts : [money];
  const values = parts.map(part => programMoneyInUsd(part, rates || undefined));
  return values.every(value => Number.isFinite(value)) ? values.reduce((sum, value) => sum + value, 0) : null;
};

/** Сума програми з усіма доплатами, у доларах — для сортування «З доплатами». */
// `facts` — анкета читачки: СМ, яка переносить лише 1 ембріон, двійні не
// чекає, тож доплата за двійню в її «З доплатами» не входить.
export const programMaxUsd = (program, rates, facts = null) => {
  const breakdown = programBreakdown(program, { rates, facts });
  const max = moneyInUsd(breakdown.max, rates);
  if (Number.isFinite(max)) return max;
  return programGuaranteedUsd(program, rates);
};

const byNumberDesc = (a, b) => (Number.isFinite(b) ? b : -1) - (Number.isFinite(a) ? a : -1);

const COMPARATORS = {
  // Гарантована сума — те, що читачка отримає точно; без суми — у кінець.
  guaranteed: (a, b) => byNumberDesc(a.guaranteedUsd, b.guaranteedUsd) || (b.updatedAt - a.updatedAt),
  max: (a, b) => byNumberDesc(a.maxUsd, b.maxUsd) || byNumberDesc(a.guaranteedUsd, b.guaranteedUsd),
  // «Нові» — коли агенція востаннє зберегла програми (`programsAt`): окремої
  // дати на кожну програму база не тримає.
  new: (a, b) => (b.updatedAt - a.updatedAt) || byNumberDesc(a.guaranteedUsd, b.guaranteedUsd),
};

/**
 * Програми всіх власників для читачки.
 *
 * `owners` — `[{ id, card, programs, programsAt }]`: картка власника, його
 * видимі програми (`listPrograms`) і коли їх оновлено. Повертає:
 * - `sort` — фактичне сортування;
 * - `groups` — для «Підходять мені» чотири групи (порожні теж, щоб показ
 *   знав лічильники), для решти — одна група `all`;
 * - `items` — усі показані програми одним списком у порядку показу;
 * - `bestKey` — найвища гарантована сума серед тих, що підходять (лише коли
 *   таких більше однієї й сортування «Підходять мені»);
 * - `matched`, `total` — для рядка «Вам підходять N з M»;
 * - `ownersWithoutPrograms` — власники без програм типу читачки, без
 *   схованих агенцій;
 * - `hiddenPrograms`, `hiddenOwners` — скільки сховано.
 */
export const buildProgramFeed = ({
  owners = [],
  viewerType = '',
  facts = null,
  rates = null,
  sort = DEFAULT_PROGRAM_FEED_SORT,
  hiddenProgramKeys = null,
  hiddenOwnerIds = null,
  now = new Date(),
} = {}) => {
  const activeSort = normalizeProgramFeedSort(sort);
  const hiddenPrograms = hiddenProgramKeys instanceof Set ? hiddenProgramKeys : new Set(hiddenProgramKeys || []);
  const hiddenOwners = hiddenOwnerIds instanceof Set ? hiddenOwnerIds : new Set(hiddenOwnerIds || []);
  const all = [];
  const ownersWithoutPrograms = [];
  let hiddenProgramCount = 0;
  let hiddenOwnerCount = 0;

  (owners || []).forEach(owner => {
    if (!owner?.id) return;
    const own = (owner.programs || []).filter(program => program && (!viewerType || program.type === viewerType));
    if (!own.length) {
      if (hiddenOwners.has(owner.id)) hiddenOwnerCount += 1;
      else ownersWithoutPrograms.push(owner);
      return;
    }
    own.forEach((program, index) => {
      const key = programFeedKey(owner.id, program.id);
      if (hiddenPrograms.has(key)) {
        hiddenProgramCount += 1;
        return;
      }
      const result = facts ? evaluateProgram(program, facts, { now }) : null;
      all.push({
        key,
        ownerId: owner.id,
        card: owner.card || null,
        program,
        result,
        fit: programFeedFitState(result),
        guaranteedUsd: programGuaranteedUsd(program, rates),
        maxUsd: programMaxUsd(program, rates, facts),
        updatedAt: Number(owner.programsAt) || 0,
        ownerOrder: index,
      });
    });
  });

  const matchedItems = all.filter(item => item.fit === 'match');
  let groups;
  let bestKey = '';
  if (activeSort === 'fit') {
    groups = PROGRAM_FEED_GROUPS.map(key => ({
      key,
      items: all.filter(item => item.fit === key).sort(COMPARATORS.guaranteed),
    }));
    if (matchedItems.length > 1 && Number.isFinite(groups[0].items[0]?.guaranteedUsd)) bestKey = groups[0].items[0].key;
  } else {
    groups = [{ key: 'all', items: [...all].sort(COMPARATORS[activeSort]) }];
  }

  return {
    sort: activeSort,
    groups,
    items: groups.flatMap(group => group.items),
    bestKey,
    matched: facts ? matchedItems.length : null,
    total: all.length,
    ownersWithoutPrograms,
    hiddenPrograms: hiddenProgramCount,
    hiddenOwners: hiddenOwnerCount,
  };
};

// --- чого бракує анкеті ------------------------------------------------------

// Вимога програми → поле «Мого профілю», яке на неї відповідає.
const CHECK_PROFILE_FIELDS = Object.freeze({
  age: 'birth', height: 'height', rh: 'blood', bloodGroups: 'blood', regions: 'region', marital: 'maritalStatus',
  ownKids: 'ownKids', births: 'ownKids', csection: 'csection', embryos: 'embryoTransfer', spouseConsent: 'spouseConsent', recovery: 'lastDelivery',
});

/**
 * Питання, яких анкета не каже, а програми про них питають: самі перевірки
 * (по одній на вимогу) і поле першої з них. Порядок — скільком програмам це важить.
 */
export const summarizeFeedGaps = (items, facts = null) => {
  const gaps = new Map();
  (items || []).filter(item => item.fit !== 'mismatch').forEach(item => (item.result?.checks || []).forEach(check => {
    if (check.ok !== null) return;
    const key = `${check.key}:${check.missing || ''}`;
    gaps.set(key, { check, count: (gaps.get(key)?.count || 0) + 1 });
  }));
  const checks = [...gaps.values()].sort((a, b) => b.count - a.count).map(gap => gap.check);
  const first = checks[0];
  const field = !first ? '' : first.missing === 'marital' ? 'maritalStatus'
    : first.missing === 'csection' ? 'csection'
      // ІМТ рахується з двох полів — веде до того, якого бракує.
      : first.key === 'bmi' ? (facts?.heightCm ? 'weight' : 'height')
        : CHECK_PROFILE_FIELDS[first.key] || '';
  return { checks, field };
};

// --- памʼять вибору на пристрої -------------------------------------------

/** Вкладки стрічки донорки й СМ: «Програми» (типова) і «Агенції». */
export const MATCHING_FEED_TABS = Object.freeze(['programs', 'agencies']);
export const MATCHING_FEED_TAB_STORAGE_KEY = 'km.matchingFeedTab.v1';
export const PROGRAM_FEED_SORT_STORAGE_KEY = 'km.programFeedSort.v1';
/** Скільки агенцій без програм дочитувати за раз. */
export const PROGRAM_FEED_OWNERS_PAGE = 10;

const readLocal = key => {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};

const writeLocal = (key, value) => {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    // Приватний режим чи повне сховище: вибір просто не запамʼятається.
  }
};

export const readStoredFeedTab = () => {
  const value = readLocal(MATCHING_FEED_TAB_STORAGE_KEY);
  return MATCHING_FEED_TABS.includes(value) ? value : 'programs';
};
export const writeStoredFeedTab = tab => {
  if (MATCHING_FEED_TABS.includes(tab)) writeLocal(MATCHING_FEED_TAB_STORAGE_KEY, tab);
};
const PROFILE_HINT_STORAGE_KEY = 'km.programProfileHint.v1';
/** Закрита плашка «Доповніть анкету» не повертається: нагадали раз — досить. */
export const isProfileHintClosed = () => readLocal(PROFILE_HINT_STORAGE_KEY) === 'closed';
export const closeProfileHint = () => writeLocal(PROFILE_HINT_STORAGE_KEY, 'closed');
export const readStoredProgramFeedSort = () => normalizeProgramFeedSort(readLocal(PROGRAM_FEED_SORT_STORAGE_KEY));
export const writeStoredProgramFeedSort = sort => writeLocal(PROGRAM_FEED_SORT_STORAGE_KEY, normalizeProgramFeedSort(sort));
