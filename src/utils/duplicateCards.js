import { listNameVariants } from './nameVariants';
import { normalizeArray, normalizeOverlayFields } from './profileFieldChanges';
import { normalizeSearchIdInput, readSearchIdEntryIds } from './searchKeyUtils';

/**
 * Картки, які схожі на одну людину, — для кнопки «Знайти дублікати».
 *
 * Доти кнопка питала лише індекс `searchId`: два id під одним полем одного
 * значення. Цього мало. Більшість справжніх дублів у базі заведено з різних
 * джерел (таблиця, VK, форма), і спільного контакту в них немає: збігаються
 * дата народження й прізвище, а імʼя написане іншою мовою. Той самий нік
 * теж лежить у різних полях: в одній картці Instagram, у другій TikTok.
 *
 * Джерела — анкети, чернетки й доповнення. Доповнення не є окремою карткою:
 * його значення додаються до картки, яку воно доповнює, тож пара «картка та її
 * ж доповнення» не виникає, а збіг доповнення з іншою карткою видно.
 *
 * Це підказка для людини, а не дозвіл зливати: автоматичне злиття
 * (`mergeDuplicateUsers`) цими парами не користується.
 *
 * Пороги звірені на живій базі (01.01.2027, 26,7 тис. анкет): самі лише «дата
 * народження + імʼя» дають сотні випадкових пар, тому там потрібна ще одна
 * ознака.
 */

const NICK_FIELDS = [
  'telegram', 'instagram', 'facebook', 'tiktok', 'vk', 'twitter', 'youtube',
  'linkedin', 'ameblo', 'line', 'otherLink', 'other',
];
const INDEXED_CONTACT_FIELDS = new Set(['phone', 'email', ...NICK_FIELDS].filter(field => field !== 'other'));
const FIELD_LABELS = { phone: 'телефон', email: 'пошта', otherLink: 'посилання', other: 'інше' };
const labelField = field => FIELD_LABELS[field] || field;

// Контакт, який стоїть у багатьох картках, — це агенція чи посередник, а не
// людина: одна така адреса дала б тисячі пар.
const MAX_CARDS_PER_CONTACT = 5;
const MIN_NICK_LENGTH = 5;
const MIN_PHONE_DIGITS = 7;

const SOCIAL_HOST_RE = /^(?:[a-z]{2}-[a-z]{2}\.|m\.)?(?:instagram\.com|facebook\.com|fb\.com|t\.me|telegram\.me|tiktok\.com|vk\.com|vk\.ru|twitter\.com|x\.com|ameblo\.jp)$/;
const ROUTED_HOSTS = [
  [/^(?:m\.)?(?:youtube\.com|youtu\.be)$/, 'youtube'],
  [/^(?:[a-z]{2}\.)?linkedin\.com$/, 'linkedin'],
];
// Перший відрізок шляху, який веде на допис чи групу, а не на людину.
const SOCIAL_ROUTES = new Set([
  'c', 's', 'p', 'reel', 'reels', 'stories', 'explore', 'groups', 'share', 'sharer', 'people', 'pages',
  'watch', 'shorts', 'playlist', 'embed', 'events', 'photo', 'photo.php', 'permalink.php', 'story.php', 'joinchat', 'profile.php',
]);

const listValues = value => {
  if (value === null || value === undefined) return [];
  if (typeof value === 'object') return Object.values(value).flatMap(listValues);
  const text = String(value).trim();
  return text ? [text] : [];
};

const nickKey = nick => (nick.length >= MIN_NICK_LENGTH ? [`nick:${nick}`] : []);

const readUrlKeys = text => {
  const match = text.match(/^(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(\/\S*)?$/);
  if (!match) return null;
  const [, host, rawPath = ''] = match;
  // «anna.petrenko» без схеми й шляху — це нік із крапкою, а не сайт; адреса
  // сайту без схеми лишається порівнюваною, бо обидва боки дають той самий текст.
  // Ці дві мережі мають власний розбір адреси — той самий, що й в індексі.
  const routedField = ROUTED_HOSTS.find(([pattern]) => pattern.test(host))?.[1];
  if (routedField && rawPath.length > 1) {
    const nick = normalizeSearchIdInput(routedField, text);
    return SOCIAL_ROUTES.has(nick) || nick === text ? [`url:${host}${rawPath.replace(/\/+$/, '')}`] : nickKey(nick);
  }
  const hasScheme = /^https?:\/\/|^www\./.test(text);
  if (!SOCIAL_HOST_RE.test(host)) {
    const path = rawPath.replace(/#.*$/, '').replace(/\/+$/, '');
    return [`url:${host}${path}`, ...(!hasScheme && !path ? nickKey(host) : [])];
  }
  const profileId = rawPath.match(/profile\.php\?(?:.*&)?id=(\d+)/)?.[1];
  if (profileId) return nickKey(profileId);
  const segments = rawPath.replace(/[?#].*$/, '').split('/').filter(Boolean);
  const [segment = ''] = segments;
  if (!segment || segment.startsWith('+')) return [];
  // Допис (`t.me/c/…/123`, `instagram.com/p/…`) нікнейму не називає, але той
  // самий допис у двох картках — це одне джерело: так збігаються доповнення
  // анкети й чернетка, заведена з того ж повідомлення.
  const isTelegramPost = /^(?:t|telegram)\.me$/.test(host) && segments.length > 1;
  if (SOCIAL_ROUTES.has(segment) || isTelegramPost) {
    return segments.length > 1 ? [`url:${host}/${segments.join('/')}`] : [];
  }
  return nickKey(segment.replace(/^@/, ''));
};

/** Ключі контакту, спільні для всіх полів: нік порівнюється з ніком будь-де. */
export const listContactKeys = (field, rawValue) => {
  const text = String(rawValue ?? '').trim().toLowerCase();
  if (!text) return [];
  if (field === 'phone') {
    const digits = String(normalizeSearchIdInput('phone', text) || '').replace(/\D/g, '');
    return digits.length >= MIN_PHONE_DIGITS ? [`phone:${digits}`] : [];
  }
  if (field === 'email') return /^\S+@\S+\.\S+$/.test(text) ? [`email:${text}`] : [];

  const urlKeys = readUrlKeys(text);
  if (urlKeys) return urlKeys;
  // «УК СМ Імʼя Прізвище @nick» — підпис контакту разом із ніком.
  const handles = [...text.matchAll(/(?:^|[\s(,;:])@([a-z0-9._]+)/g)].flatMap(match => nickKey(match[1]));
  // `other` — вільний текст: збіг фрази там людину не називає.
  const whole = field === 'other' ? [] : nickKey(text.replace(/^@/, '').replace(/\s+/g, ' '));
  return [...new Set([...whole, ...handles])];
};

const TO_LATIN = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', є: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ь: '', ы: 'i', э: 'e', ю: 'u', я: 'a',
};

/** Одне написання для української, російської й латиниці: лише для порівняння. */
export const toComparableName = value => {
  const lower = String(value ?? '').trim().toLowerCase();
  const latin = lower
    .replace(/[а-яёєіїґ]/g, char => TO_LATIN[char] ?? '')
    .replace(/shch/g, 'sh')
    .replace(/kh/g, 'h')
    .replace(/ts/g, 'c')
    .replace(/[iy]+([aeu])/g, '$1')
    .replace(/y/g, 'i')
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1');
  // Японське чи інше письмо порівнюється як є.
  return latin || lower.replace(/[\s\p{P}\d]/gu, '');
};

const isOneEditApart = (left, right) => {
  if (Math.abs(left.length - right.length) > 1) return false;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  let index = 0;
  while (index < short.length && short[index] === long[index]) index += 1;
  return short.slice(short.length === long.length ? index + 1 : index) === long.slice(index + 1);
};

const areNamesClose = (left, right) => left === right
  || (Math.min(left.length, right.length) >= 5 && isOneEditApart(left, right));

const variantsCache = new Map();
const listVariants = name => {
  if (!variantsCache.has(name)) variantsCache.set(name, new Set([name, ...listNameVariants(name, { limit: 50 })]));
  return variantsCache.get(name);
};

/** День і місяць обовʼязкові, рік — ні: в імпорті з VK дата часто «15.3». */
export const parseBirthParts = value => {
  const text = String(value ?? '').trim();
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const dotted = text.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/);
  if (!iso && !dotted) return null;
  const [year, month, day] = iso
    ? [iso[1], iso[2], iso[3]].map(Number)
    : [dotted[3] || 0, dotted[2], dotted[1]].map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
};

const EVIDENCE_FIELDS = ['city', 'region', 'height', 'weight', 'fathersname'];

const buildRecord = (id, card, overlays) => {
  const added = {};
  Object.values(overlays || {}).forEach(overlay => {
    Object.entries(normalizeOverlayFields(overlay?.fields)).forEach(([field, change]) => {
      (added[field] ??= []).push(...listValues('to' in change ? change.to : normalizeArray(change.added)));
    });
  });
  const read = field => [...listValues(card?.[field]), ...(added[field] || [])];

  const contacts = new Map();
  ['phone', 'email', ...NICK_FIELDS].forEach(field => {
    read(field).forEach(value => listContactKeys(field, value).forEach(key => {
      if (!contacts.has(key)) contacts.set(key, new Set());
      contacts.get(key).add(field);
    }));
  });

  const names = read('name');
  // Одна літера — ініціал, за ним збігаються десятки карток.
  const comparable = values => [...new Set(values.map(toComparableName).filter(name => name.length > 1))];
  return {
    id,
    contacts,
    names: comparable(names),
    rawNames: names.map(name => name.toLowerCase()),
    surnames: comparable(read('surname')),
    births: read('birth').map(parseBirthParts).filter(Boolean),
    evidence: Object.fromEntries(EVIDENCE_FIELDS.map(field => [
      field, new Set(read(field).map(value => value.toLowerCase())),
    ])),
  };
};

const isSameName = (left, right) => left.names.some(a => right.names.some(b => areNamesClose(a, b)))
  || left.rawNames.some(a => right.rawNames.some(b => listVariants(a).has(b) || listVariants(b).has(a)));

const isSameSurname = (left, right) => left.surnames.some(a => right.surnames.some(b => areNamesClose(a, b)));

const compareBirths = (left, right) => {
  let result = '';
  left.births.forEach(a => right.births.forEach(b => {
    if (a.day !== b.day || a.month !== b.month) return;
    if (a.year && b.year) {
      if (a.year === b.year) result = 'full';
    } else if (!result) result = 'dayMonth';
  }));
  return result;
};

const describeSameBirthMatch = (left, right) => {
  const birth = compareBirths(left, right);
  if (!birth) return '';
  const shares = field => [...left.evidence[field]].some(value => right.evidence[field].has(value));
  const birthLabel = birth === 'full' ? 'дата народження' : 'день народження';

  if (isSameSurname(left, right)) {
    if (isSameName(left, right)) return `${birthLabel}, імʼя та прізвище`;
    // Без року прізвище й день збігаються випадково, тож потрібна ще ознака.
    if (birth === 'full' || shares('city') || shares('height')) return `${birthLabel} і прізвище`;
    return '';
  }
  if (birth !== 'full') return '';

  const surnameMissing = !left.surnames.length || !right.surnames.length;
  if (isSameName(left, right)) {
    // Прізвище міняють, тож розбіжність у ньому пару не відкидає, але місто
    // тоді не доказ: у великому місті тезки з тією самою датою трапляються.
    return shares('height') || shares('region') || shares('fathersname') || (surnameMissing && shares('city'))
      ? `${birthLabel}, імʼя та дані анкети`
      : '';
  }
  return surnameMissing && shares('height') && shares('weight') && shares('region')
    ? `${birthLabel}, зріст, вага й область`
    : '';
};

const groupBy = (records, listKeys) => {
  const groups = new Map();
  records.forEach(record => new Set(listKeys(record)).forEach(key => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }));
  return groups;
};

const forEachPair = (records, callback) => {
  records.forEach((left, index) => {
    for (let next = index + 1; next < records.length; next += 1) callback(left, records[next]);
  });
};

/**
 * Пари карток із причиною збігу: `[{ ids: [a, b], reasons: [...] }]`.
 *
 * `profiles` — анкети з вузлів, `drafts` — активні чернетки створення,
 * `overlays` — `heads/update` (`{картка}/{автор}`), `searchId` — індекс. Він
 * додає контакти, яких у шарі вже немає, але рішення про які ще не прийняте:
 * автор замінив А на Б, а ключ А стоїть в індексі, доки адмін його не
 * розсудить. Журнал цілим вузлом не читається, а індекс їх і так тримає.
 */
export const findDuplicatePairs = ({ profiles = {}, drafts = {}, overlays = {}, searchId = {} } = {}) => {
  // Опублікована чернетка живе під тим самим id — чинна анкета.
  const cards = { ...(drafts || {}), ...(profiles || {}) };
  const records = Object.entries(cards)
    .filter(([id, card]) => id && card && typeof card === 'object')
    .map(([id, card]) => buildRecord(id, card, overlays?.[id]));

  const pairs = new Map();
  const addPair = (left, right, reason, byContact = false) => {
    const ids = [left.id, right.id].sort();
    const key = ids.join('|');
    if (!pairs.has(key)) pairs.set(key, { ids, reasons: [], byContact: false });
    const pair = pairs.get(key);
    if (!pair.reasons.includes(reason)) pair.reasons.push(reason);
    pair.byContact = pair.byContact || byContact;
  };

  groupBy(records, record => record.contacts.keys()).forEach((group, key) => {
    if (group.length > MAX_CARDS_PER_CONTACT) return;
    forEachPair(group, (left, right) => {
      const leftFields = [...left.contacts.get(key)];
      const rightFields = [...right.contacts.get(key)];
      const common = leftFields.find(field => rightFields.includes(field));
      addPair(left, right, common
        ? labelField(common)
        : `${labelField(leftFields[0])} = ${labelField(rightFields[0])}`, true);
    });
  });

  const recordsById = new Map(records.map(record => [record.id, record]));
  Object.entries(searchId || {}).forEach(([valueKey, entry]) => {
    if (valueKey.length < MIN_NICK_LENGTH || !entry || typeof entry !== 'object' || Array.isArray(entry)) return;
    Object.keys(entry).forEach(field => {
      if (!INDEXED_CONTACT_FIELDS.has(field)) return;
      // Індекс лишає ключі видалених карток — рахуються тільки наявні.
      const group = readSearchIdEntryIds(entry, [field]).map(id => recordsById.get(id)).filter(Boolean);
      if (group.length > MAX_CARDS_PER_CONTACT) return;
      forEachPair(group, (left, right) => addPair(left, right, labelField(field), true));
    });
  });

  groupBy(records, record => record.births.map(({ day, month }) => `${day}.${month}`)).forEach(group => {
    forEachPair(group, (left, right) => {
      const reason = describeSameBirthMatch(left, right);
      if (reason) addPair(left, right, reason);
    });
  });

  // Помилка в даті: рік той самий, імʼя й прізвище ті самі. Поширене
  // прізвище тут не доказ, тож або воно лише в цих двох, або збігається місто.
  const bySurname = groupBy(records, record => record.surnames);
  groupBy(records, record => record.names.flatMap(name => record.surnames.map(surname => `${name}|${surname}`)))
    .forEach((group, key) => {
      const isRareSurname = bySurname.get(key.split('|')[1]).length <= 2;
      forEachPair(group, (left, right) => {
        if (compareBirths(left, right)) return;
        const sameYear = left.births.some(a => a.year && right.births.some(b => a.year === b.year));
        const sameCity = [...left.evidence.city].some(city => right.evidence.city.has(city));
        if (sameYear && (isRareSurname || sameCity)) addPair(left, right, 'імʼя, прізвище та рік народження');
      });
    });

  return [...pairs.values()];
};

/**
 * Пари, зведені в групи: A–B і B–C — це одна людина в трьох картках, і стояти
 * їм треба поруч, бо ⇆ порівнює сусідів.
 *
 * Групи з двох ідуть першими: сторінка списку парна, тож пара ніколи не
 * розривається між сторінками.
 */
export const groupDuplicatePairs = pairs => {
  const neighbours = new Map();
  pairs.forEach(({ ids: [left, right] }) => {
    [[left, right], [right, left]].forEach(([from, to]) => {
      if (!neighbours.has(from)) neighbours.set(from, []);
      neighbours.get(from).push(to);
    });
  });

  const groupIndexById = new Map();
  const groups = [];
  [...neighbours.keys()].sort().forEach(start => {
    if (groupIndexById.has(start)) return;
    const ids = [start];
    groupIndexById.set(start, groups.length);
    for (let index = 0; index < ids.length; index += 1) {
      neighbours.get(ids[index]).forEach(next => {
        if (groupIndexById.has(next)) return;
        groupIndexById.set(next, groups.length);
        ids.push(next);
      });
    }
    groups.push({ ids, reasons: [], byContact: false });
  });
  pairs.forEach(pair => {
    const group = groups[groupIndexById.get(pair.ids[0])];
    group.reasons = [...new Set([...group.reasons, ...pair.reasons])];
    group.byContact = group.byContact || pair.byContact;
  });

  return groups.sort((left, right) => (
    left.ids.length - right.ids.length
    || Number(right.byContact) - Number(left.byContact)
    || (left.ids[0] < right.ids[0] ? -1 : 1)
  ));
};
