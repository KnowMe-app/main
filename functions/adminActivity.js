'use strict';

/**
 * Сповіщення адміна про дії користувачів (14.11, на прохання власниці
 * продукту): нові анкети, правки, доповнення чужих карток, чернетки, лайки й
 * дизлайки, дотики до контактів, відгуки, пошук, посилання, видалення акаунта.
 * Звичайні користувачі сповіщень не отримують зовсім — ні про лайки, ні про
 * що інше (доти донорці писали «вашу анкету вподобали»; це прибрано).
 *
 * Як це працює:
 * - **Тригери бази** класифікують запис (`classify…`) і віддають події сюди.
 *   Автора дає сама подія бази (`event.authId`): так рахується лише те, що
 *   зробив справжній користувач, а не адмін, інспектор, тестові акаунти
 *   тестові акаунти (`QA_UIDS`) чи самі функції (`isExcludedActorUid`).
 * - **Журнал** `adminActivity/events/{push}` — кожна подія, 30 днів. Його
 *   показує сторінка `/notifications`, і з нього складаються дайджести.
 * - **Налаштування** кожного адміна — `adminNotificationSettings/{uid}`:
 *   частота кожного виду (вимкнено / одразу / щогодини / раз на день), канали
 *   (Telegram, push) і тихі години. Немає налаштувань — немає сповіщень
 *   (журнал пишеться однаково).
 * - **Дайджести.** Кожна подія (і кожен запис картки, зокрема щоденний вхід)
 *   перевіряє, чи не настав час дайджесту, і забирає його транзакцією
 *   (`claimDigest`), тож двічі він не піде. Те саме вдень кожні 15 хвилин
 *   робить `flushAdminDigests` за розкладом: без нього у тихі дні щоденне
 *   зведення чекало чиєїсь дії й приходило із запізненням на добу й більше.
 *
 * Модуль — чиста логіка з підставними залежностями (`deps`), як `telegramAuth`.
 */

const { ADMIN_EVENT_BY_KEY, FREQUENCIES } = require('./adminActivityCatalog');

const EVENTS_PATH = 'adminActivity/events';
const DEDUP_PATH = 'adminActivity/dedup';
const DIGEST_PATH = 'adminActivity/digestState';
const SETTINGS_ROOT = 'adminNotificationSettings';
const PUSH_TOKENS_ROOT = 'pushTokens';
const APP_URL = 'https://knowme.pp.ua';
const NOTIFICATIONS_URL = `${APP_URL}/notifications`;

// Ті самі uid, що й `ADMIN_UIDS` / `READONLY_ADMIN_UIDS` у `src/utils/accessLevel.js`.
const FULL_ADMIN_UIDS = Object.freeze(['3LiD7JGCJTSJoVMU7fdR1ZrcIZH2', '0ghb1LphfASV0Y3b6J010v4CDyD2']);
const INSPECTOR_UID = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';
// Отримують сповіщення лише повні адміни. Інспектор — тестовий акаунт: його
// налаштування зберігаються (сторінку видно), але реальна активність людей
// йому не шлеться.
const RECIPIENT_UIDS = FULL_ADMIN_UIDS;
const STAFF_UIDS = Object.freeze([...FULL_ADMIN_UIDS, INSPECTOR_UID]);
// Тестові акаунти (CLAUDE.md, «Звичайні тестові акаунти») — переліком uid, а
// не за поштою `@example.com`: пошту при реєстрації ніхто не перевіряє, і
// будь-хто з такою адресою інакше зник би з журналу адміна. Новий тестовий
// акаунт — новий рядок тут.
const QA_UIDS = Object.freeze([
  'o8wZo0ZHOJhaE3QH2pS1nAzMnV03', // knowme.qa.10191547.a — донорка
  'EfOJemQREjZmYybk76WIK3G9aIx2', // knowme.qa.10191547.b — агенція A
  'rMCqyZH6hRfFckRzo5XTj2s9Fgr2', // knowme.qa.10191547.c — агенція B
  'yaKVDu4G0xM3RFdtrUkRyUaSPFf1', // knowme.qa.10191547.d — донорка
  'SmXhwjGkJNRzthWIbd8tACHM1ai1', // km-qa-ed — донорка
  '8Y4ikBttvEPd49d2lfKxLbRK4H12', // km-qa-ip — біологічні батьки
  'EQkVFJtUFMbOR8DlPqftmxpP2523', // km-qa-ag — агенція
]);
const isExcludedActorUid = uid => STAFF_UIDS.includes(uid) || QA_UIDS.includes(uid);

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RETENTION_MS = 30 * DAY;
const DEDUP_RETENTION_MS = DAY;
const DAILY_DIGEST_HOUR = 9;
const QUIET_FROM_HOUR = 22;
const QUIET_TO_HOUR = 8;
const DIGEST_MAX_LINES = 25;
const KYIV_TZ = 'Europe/Kyiv';
const FLUSH_THROTTLE_MS = 5 * 60 * 1000;
let lastFlushAt = 0;

const ROLE_LABELS = Object.freeze({
  ed: 'донор ооцитів', sm: 'сурогатна мати', ip: 'біологічні батьки', pp: 'біологічні батьки', ag: 'агенція', cl: 'клініка',
});

// --- допоміжне --------------------------------------------------------------

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isFeedDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const truthy = value => value !== null && value !== undefined && value !== false && value !== '';

const escapeHtml = text => String(text ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Поточне значення поля-історії (масив версій — поточна остання). */
const currentValue = value => {
  if (Array.isArray(value)) {
    for (let index = value.length - 1; index >= 0; index -= 1) {
      if (value[index] !== null && value[index] !== undefined) return value[index];
    }
    return '';
  }
  return value ?? '';
};

const normalizeRoles = role => (Array.isArray(role) ? role : String(role || '').split(','))
  .map(item => String(item || '').trim().toLowerCase()).filter(Boolean);

const kyivParts = timestamp => {
  const parts = new Intl.DateTimeFormat('uk-UA', {
    timeZone: KYIV_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));
  const get = type => (parts.find(part => part.type === type) || {}).value || '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), time: `${get('hour')}:${get('minute')}` };
};

const kyivWeekday = timestamp => new Intl.DateTimeFormat('en-US', { timeZone: KYIV_TZ, weekday: 'short' }).format(new Date(timestamp));
const kyivShortDate = timestamp => {
  const { date } = kyivParts(timestamp);
  const [, month, day] = date.split('-');
  return `${day}.${month}`;
};

const isQuietTime = timestamp => {
  const { hour } = kyivParts(timestamp);
  return hour >= QUIET_FROM_HOUR || hour < QUIET_TO_HOUR;
};

/** Номер телефону в тексті пошуку — лише останні 4 цифри: текст їде через Telegram. */
const maskDigits = text => String(text || '').replace(/\+?\d[\d\s()-]{6,}\d/g, match => {
  const digits = match.replace(/\D/g, '');
  return `…${digits.slice(-4)}`;
});

const clip = (text, max) => {
  const value = String(text || '').trim().replace(/\s+/g, ' ');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

// --- класифікатори записів (чисті) -----------------------------------------

/** Запис картки стрічки `matchingCards/{cardId}`. */
const classifyCardWrite = ({ cardId, before, after, actor }) => {
  if (!isPlainObject(after)) return [];
  if (!isPlainObject(before)) {
    return [{ type: 'profile_created', card: cardId, meta: { account: actor === cardId } }];
  }
  const events = [];
  if (!isFeedDate(before.feedDate) && isFeedDate(after.feedDate)) events.push({ type: 'profile_published', card: cardId });
  if (isFeedDate(before.feedDate) && after.feedDate === false) events.push({ type: 'profile_hidden', card: cardId });
  // `rev` міняє лише збереження, що міняє показане читачеві (вхід і службові
  // записи — ні), тож це і є «правка анкети».
  if (truthy(after.rev) && after.rev !== before.rev) events.push({ type: 'profile_edited', card: cardId });
  return events;
};

// Які анкети покриває значення реакції: `'ed,ag'` — перелік, будь-яке інше
// непорожнє (`true`, мітка часу) — людину цілком (`*`).
const ROLE_LIST_RE = /^[a-z]{2}(,[a-z]{2})*$/;
const reactionCoverage = value => {
  if (!truthy(value)) return [];
  if (typeof value === 'string' && ROLE_LIST_RE.test(value.trim())) return value.trim().split(',');
  return ['*'];
};

/** Лайк чи дизлайк: реакція почала покривати анкету, якої не покривала. */
const classifyReactionWrite = ({ kind, cardId, before, after }) => {
  const was = reactionCoverage(before);
  const now = reactionCoverage(after);
  if (!now.length || was.includes('*')) return [];
  const added = now.includes('*') ? ['*'] : now.filter(role => !was.includes(role));
  if (!added.length) return [];
  const anketa = added.includes('*') ? '' : added.join(',');
  return [{ type: kind === 'dislikes' ? 'dislike' : 'like', card: cardId, meta: anketa ? { anketa } : {} }];
};

/** «Відкласти»: нова майбутня дата в `getInTouch`. */
const classifyPostponeWrite = ({ cardId, before, after, now }) => {
  if (!isFeedDate(after) || after === before) return [];
  if (after <= kyivParts(now).date) return [];
  return [{ type: 'postpone', card: cardId, meta: { until: after } }];
};

const CONTACT_CHANNEL_LABELS = Object.freeze({
  phone: 'дзвінок', call: 'дзвінок', telegram: 'Telegram', viber: 'Viber', whatsapp: 'WhatsApp',
  instagram: 'Instagram', facebook: 'Facebook', email: 'пошта', tiktok: 'TikTok',
  vcard: 'збережено в контакти телефону',
});

/** Дотик до контакту: лічильник `contactViews/{читач}/{картка}/count` виріс. */
const classifyContactWrite = ({ cardId, before, after }) => {
  const prevCount = Number(isPlainObject(before) ? before.count : 0) || 0;
  const nextCount = Number(isPlainObject(after) ? after.count : 0) || 0;
  if (nextCount <= prevCount) return [];
  const prevChannels = isPlainObject(before) && isPlainObject(before.channels) ? before.channels : {};
  const nextChannels = isPlainObject(after) && isPlainObject(after.channels) ? after.channels : {};
  const channel = Object.keys(nextChannels).find(key => (Number(nextChannels[key]) || 0) > (Number(prevChannels[key]) || 0)) || '';
  // Збереження в контакти й «Поділитися» пишуться тим самим лічильником
  // (`recordContactAction`), але це інші дії, і адмін обирає їх окремо
  // (20.11, на прохання власниці продукту): `vcard` — контакт ліг у телефонну
  // книжку, `share_*` — посилання на картку пішло далі (як саме — у назві каналу).
  if (channel === 'vcard') return [{ type: 'contact_saved', card: cardId, meta: {} }];
  if (channel.startsWith('share')) {
    const via = channel.slice('share_'.length);
    return [{ type: 'card_shared', card: cardId, meta: via ? { via } : {} }];
  }
  return [{ type: 'contact_tap', card: cardId, meta: channel ? { channel } : {} }];
};

const SHARE_RESULT_LABELS = Object.freeze({
  shared: 'через меню телефона', copied: 'скопіювали посилання', shown: 'посилання показано для копіювання',
});

/** Пошук: новий рядок історії або повтор того самого запиту. */
const classifySearchWrite = ({ before, after }) => {
  if (!isPlainObject(after) || typeof after.query !== 'string') return [];
  const prevCount = Number(isPlainObject(before) ? before.count : 0) || 0;
  const nextCount = Number(after.count) || 1;
  if (isPlainObject(before) && nextCount <= prevCount) return [];
  // Номери — скороченими ще до запису: журнал живе 30 днів і читається з
  // браузера адміна, а повний номер там нічого не дає.
  return [{ type: 'search', card: '', meta: { query: maskDigits(clip(after.query, 80)) } }];
};

// Пропозиція, яку переніс сервер (злиття акаунтів, старі вузли), не нова: її
// вже бачили, і сповіщати про неї адмінів нема чого. Позначку може поставити й
// клієнт, тож віримо їй лише в записі сервера.
const isTransferredProposal = ({ before, after, authType }) => (
  authType === 'admin' && before == null && Number(after.transferredAt) > 0
);

/** Доповнення чужої картки: шар редактора `multiData/edits/{картка}/{редактор}`. */
const classifyEditsWrite = ({ cardId, before, after, authType }) => {
  if (!isPlainObject(after)) return [];
  if (JSON.stringify(before ?? null) === JSON.stringify(after) || isTransferredProposal({ before, after, authType })) return [];
  const fields = Object.keys(after).filter(key => !key.startsWith('_') && !['updatedAt', 'createdAt', 'at'].includes(key));
  return [{ type: 'card_suggestion', card: cardId, meta: { fields: fields.slice(0, 6).join(', ') } }];
};

/** Чернетка `multiData/profileMutations/{автор}/{картка}`. */
const classifyDraftWrite = ({ cardId, before, after, authType }) => {
  if (!isPlainObject(after)) return [];
  if (isTransferredProposal({ before, after, authType })) return [];
  if (!isPlainObject(before)) return [{ type: 'draft_created', card: cardId }];
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  return [{ type: 'draft_updated', card: cardId }];
};

/** Публічний відгук `comments/{картка}/{відгук}` — лише новий. */
const classifyReviewWrite = ({ cardId, before, after }) => {
  if (isPlainObject(before) || !isPlainObject(after)) return [];
  return [{ type: 'public_review', card: cardId, meta: { text: clip(after.text, 140) } }];
};

/** Посилання на анкету `profileShares/{token}` — лише нове. */
const classifyShareWrite = ({ before, after }) => {
  if (isPlainObject(before) || !isPlainObject(after)) return [];
  return [{ type: 'share_link_created', card: String(after.owner || '') }];
};

/** Запит на видалення акаунта `accountDeletions/{uid}` — його пише сама функція. */
// Причина й аналітика видалення приходять адмінові разом із подією (15.11, на
// прохання власниці продукту): кейс 14.11 — «Сурогатна мати» → порожня
// видача → видалення — мусить бути видно з самого повідомлення.
const DELETION_REASON_LABELS = Object.freeze({
  not_found: 'не знайшла те, що шукала',
  confusing: 'не зрозуміла, як користуватись',
  not_for_me: 'платформа не для мене',
  privacy: 'турбується про приватність',
  wanted_contact: 'хотіла, щоб звʼязались',
  other: 'інше',
  prefer_not: 'не захотіла вказувати',
});
// Стан публікації на момент запиту (`describePublicationHistory` у
// `accountDeletion.js`) — підпис для сповіщення й короткий для звіту.
const PUBLICATION_LABELS = Object.freeze({
  feed: { full: 'Анкета була в публічній стрічці' },
  liked: { full: 'Анкету показувала лише вподобаним', short: 'лише вподобаним' },
  hidden: { full: 'Анкету публікувала, але сховала до видалення', short: 'сховали раніше' },
  never: { full: 'Анкету ніколи не публікувала', short: 'ніколи не публікували' },
  none30d: { full: 'За останні 30 днів анкету не публікувала, раніше — невідомо', short: 'не публікували за 30 днів' },
  unknown: { full: 'Анкета не в публічній стрічці, історія публікацій невідома', short: 'історія невідома' },
});
const SEARCH_INTENT_LABELS = Object.freeze({ sm: 'СМ', ed: 'донорки', ag: 'агенції', ip: 'батьки', cl: 'клініки' });
const SEARCH_INTENT_CHOICE_LABELS = Object.freeze({ find: 'шукала', become: 'хотіла стати', name: 'шукала як імʼя' });

const describeDeletionQuery = entry => {
  const parts = [`«${maskDigits(clip(entry.query, 80))}»`];
  if (SEARCH_INTENT_LABELS[entry.intent]) {
    const choice = SEARCH_INTENT_CHOICE_LABELS[entry.intentChoice];
    parts.push(`категорія ${SEARCH_INTENT_LABELS[entry.intent]}${choice ? `, ${choice}` : ''}`);
  } else if (SEARCH_INTENT_CHOICE_LABELS[entry.intentChoice]) {
    parts.push(SEARCH_INTENT_CHOICE_LABELS[entry.intentChoice]);
  }
  if (Number.isFinite(entry.resultsCount)) parts.push(`знайдено ${entry.resultsCount}`);
  return parts.join(' · ');
};

const classifyAccountDeletion = ({ uid, before, after }) => {
  if (isPlainObject(before) || !isPlainObject(after)) return [];
  const queries = (Array.isArray(after.recentSearchQueries) ? after.recentSearchQueries : [])
    .filter(entry => isPlainObject(entry) && typeof entry.query === 'string' && entry.query)
    .slice(0, 3)
    .map(describeDeletionQuery);
  const meta = {
    ...(DELETION_REASON_LABELS[after.reason] ? { reason: after.reason } : {}),
    ...(typeof after.reasonText === 'string' && after.reasonText ? { reasonText: maskDigits(clip(after.reasonText, 300)) } : {}),
    ...(typeof after.wasPublished === 'boolean' ? { wasPublished: after.wasPublished } : {}),
    ...(PUBLICATION_LABELS[after.publication] ? { publication: after.publication } : {}),
    ...(Number(after.publishedAt) > 0 ? { publishedAt: Number(after.publishedAt) } : {}),
    ...(Number(after.hiddenAt) > 0 ? { hiddenAt: Number(after.hiddenAt) } : {}),
    ...(Number.isFinite(after.accountAgeSec) && after.accountAgeSec >= 0 ? { accountAgeSec: after.accountAgeSec } : {}),
    ...(Number.isFinite(after.filledFields) && after.filledFields >= 0 ? { filledFields: after.filledFields } : {}),
    ...(queries.length ? { queries } : {}),
  };
  return [{
    type: 'account_deleted',
    card: uid,
    actor: uid,
    allowSystem: true,
    ...(Object.keys(meta).length ? { meta } : {}),
  }];
};

/** «через 40 с», «через 3 хв», «через 5 год», «через 12 дн». */
const formatAccountAge = seconds => {
  if (seconds < 60) return `${seconds} с`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} хв`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} год`;
  return `${Math.floor(seconds / 86400)} дн`;
};

const describeAccountDeletion = meta => {
  const lines = [];
  // 20.12: «зареєструвалась і за хвилину видалила» — інший сигнал, ніж
  // «пішла через місяць», тож вік акаунта й заповненість — першими.
  if (Number.isFinite(meta.accountAgeSec)) lines.push(`Видалила через ${formatAccountAge(meta.accountAgeSec)} після реєстрації`);
  if (Number.isFinite(meta.filledFields)) lines.push(`Заповнено полів анкети: ${meta.filledFields}`);
  if (meta.reason || meta.reasonText) {
    const label = DELETION_REASON_LABELS[meta.reason] || DELETION_REASON_LABELS.other;
    lines.push(`Причина: ${label}${meta.reasonText ? ` — «${meta.reasonText}»` : ''}`);
  } else {
    lines.push('Причину не вказано');
  }
  if (PUBLICATION_LABELS[meta.publication]) {
    const dates = [
      meta.publishedAt ? `опублікована ${kyivShortDate(meta.publishedAt)}` : '',
      meta.hiddenAt ? `знята ${kyivShortDate(meta.hiddenAt)}` : '',
    ].filter(Boolean);
    lines.push(`${PUBLICATION_LABELS[meta.publication].full}${dates.length ? ` (${dates.join(', ')})` : ''}`);
  } else if (typeof meta.wasPublished === 'boolean') {
    // Запис, зроблений до 22.12: відомо лише стан на момент запиту.
    lines.push(meta.wasPublished ? 'Анкета була в публічній стрічці' : 'Анкета не була в публічній стрічці на момент запиту');
  }
  const queries = Array.isArray(meta.queries) ? meta.queries : [];
  lines.push(queries.length ? `Останні запити:\n${queries.map(query => `• ${query}`).join('\n')}` : 'Пошуком не користувалась');
  return lines.join('\n');
};

// --- налаштування ------------------------------------------------------------

const normalizeSettings = raw => {
  if (!isPlainObject(raw)) return null;
  const events = {};
  Object.entries(isPlainObject(raw.events) ? raw.events : {}).forEach(([key, value]) => {
    if (ADMIN_EVENT_BY_KEY[key] && FREQUENCIES.includes(value)) events[key] = value;
  });
  const channels = isPlainObject(raw.channels) ? raw.channels : {};
  return {
    events,
    channels: { telegram: channels.telegram === true, push: channels.push === true },
    quietHours: raw.quietHours !== false,
    // Тижневий звіт зʼявився пізніше за налаштування: збереженого без поля
    // читаємо за рештою — хто обрав «Вимкнути все», той і звіту не просив.
    weeklyReport: typeof raw.weeklyReport === 'boolean'
      ? raw.weeklyReport
      : Object.values(events).some(value => value !== 'off'),
  };
};

const frequencyFor = (settings, type) => (settings && settings.events[type]) || 'off';

// --- опис подій --------------------------------------------------------------

const describePerson = info => {
  if (!info) return '';
  const name = [info.name, info.surname].filter(Boolean).join(' ').trim();
  const role = info.role ? ROLE_LABELS[info.role] || info.role : '';
  if (name && role) return `${name} (${role})`;
  return name || (role ? `анкета без імені (${role})` : '');
};

const detailLine = event => {
  const meta = event.meta || {};
  switch (event.type) {
    case 'profile_created': {
      const base = meta.account ? 'Зареєструвався новий акаунт' : 'Картку завели вручну';
      const duplicates = Array.isArray(meta.duplicates) ? meta.duplicates : [];
      return duplicates.length ? `${base} · можливий дубль: ${duplicates.map(item => item.label || 'картка без імені').join(', ')}` : base;
    }
    case 'contact_tap': return meta.channel ? `Канал: ${CONTACT_CHANNEL_LABELS[meta.channel] || meta.channel}` : '';
    case 'card_shared': return meta.via && SHARE_RESULT_LABELS[meta.via] ? `Як: ${SHARE_RESULT_LABELS[meta.via]}` : '';
    case 'search': return meta.query ? `Запит: «${maskDigits(meta.query)}»` : '';
    case 'card_suggestion': return meta.fields ? `Поля: ${meta.fields}` : '';
    case 'public_review': return meta.text ? `«${meta.text}»` : '';
    case 'postpone': return meta.until ? `До ${meta.until.split('-').reverse().join('.')}` : '';
    case 'account_deleted': return describeAccountDeletion(meta);
    case 'like':
    case 'dislike': return meta.anketa ? `Анкета: ${normalizeRoles(meta.anketa).map(role => ROLE_LABELS[role] || role).join(', ')}` : '';
    default: return '';
  }
};

const cardLink = event => (event.card && event.type !== 'account_deleted' ? `${APP_URL}/edit/${encodeURIComponent(event.card)}` : NOTIFICATIONS_URL);

/** Хто й кого — однією фразою (для дайджесту й push). */
const summarizeEvent = event => {
  const who = describePerson(event.actorInfo) || 'користувач';
  const whom = event.card && event.card !== event.actor ? describePerson(event.cardInfo) || 'картка' : '';
  return whom ? `${who} → ${whom}` : who;
};

const buildInstantMessage = event => {
  const def = ADMIN_EVENT_BY_KEY[event.type];
  const duplicateLines = describeDuplicateLines(event.meta);
  // У миттєвому листі дублі стоять окремим блоком з посиланнями, тож у рядку
  // подробиці їх не повторюємо.
  const detail = duplicateLines.length && event.type === 'profile_created'
    ? detailLine({ ...event, meta: { ...event.meta, duplicates: [] } })
    : detailLine(event);
  const lines = [
    `${def.emoji} <b>${escapeHtml(def.label)}</b>`,
    escapeHtml(summarizeEvent(event)),
    detail ? escapeHtml(detail) : '',
  ].filter(Boolean);
  const duplicateLinks = (Array.isArray(event.meta && event.meta.duplicates) ? event.meta.duplicates : [])
    .map((item, index) => `<a href="${escapeHtml(`${APP_URL}/edit/${encodeURIComponent(item.id)}`)}">Дубль ${index + 1}</a>`);
  const html = [
    lines.join('\n'),
    duplicateLines.length ? escapeHtml(duplicateLines.join('\n')) : '',
    [`<a href="${escapeHtml(cardLink(event))}">Відкрити</a>`, ...duplicateLinks].join(' · '),
  ].filter(Boolean).join('\n');
  const push = {
    kind: 'admin',
    title: `${def.emoji} ${def.label}`,
    body: [summarizeEvent(event), detail, duplicateLines.length ? 'можливий дубль' : ''].filter(Boolean).join(' · ').slice(0, 240),
    url: cardLink(event),
  };
  return { html, push };
};

// Telegram приймає до 4096 знаків тексту; лишаємо запас на розмітку посилання.
const TELEGRAM_TEXT_BUDGET = 3800;

/**
 * Проміжок у заголовку зведення. «За добу» / «за годину» — лише коли це
 * правда: після тихих днів чи ночі зведення охоплює більше, і тоді стоїть
 * справжній період — дати, а в межах одного дня години.
 */
const describeDigestPeriod = (frequency, since, until) => {
  const usual = frequency === 'daily' ? 26 * HOUR : 2 * HOUR;
  if (!since || until - since <= usual) return frequency === 'daily' ? 'добу' : 'годину';
  const from = kyivParts(since);
  const to = kyivParts(until);
  return from.date === to.date
    ? `${from.time}–${to.time}`
    : `${kyivShortDate(since)}–${kyivShortDate(until)}`;
};

/**
 * Зведення. Рядків — не більше `DIGEST_MAX_LINES` і не довше бюджету Telegram:
 * 25 відгуків з іменами давали ~7 тис. знаків, Telegram такий лист відкидав,
 * а відлік дайджесту вже пішов далі — і адмін не отримував того проміжку
 * зовсім. Тепер найновіші рядки беруться, доки влазять, решта — «…і ще N».
 */
const buildDigestMessage = (events, frequency, { since = 0, until = Date.now() } = {}) => {
  const title = `Активність за ${describeDigestPeriod(frequency, since, until)}`;
  const today = kyivParts(until).date;
  // Подія не дня відправки — з датою: «22:17» у листі, що прийшов о 19:48,
  // читалось як сьогоднішня подія, якої чомусь немає в журналі (24.12).
  const eventTime = timestamp => {
    const { date, time } = kyivParts(timestamp);
    return date === today ? time : `${kyivShortDate(timestamp)} ${time}`;
  };
  const counts = {};
  events.forEach(event => { counts[event.type] = (counts[event.type] || 0) + 1; });
  const summary = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => `${ADMIN_EVENT_BY_KEY[type].emoji} ${ADMIN_EVENT_BY_KEY[type].label}: ${count}`);
  const head = `📊 <b>${title}</b> · подій: ${events.length}\n${escapeHtml(summary.join('\n'))}\n`;
  const footer = `<a href="${NOTIFICATIONS_URL}">Усі події</a>`;
  const hiddenNote = count => `…і ще ${count} (старіші)`;
  // Запас під «…і ще N» і посилання — щоб хвіст точно вліз.
  let budget = TELEGRAM_TEXT_BUDGET - head.length - footer.length - hiddenNote(events.length).length - 4;
  const picked = [];
  for (let index = events.length - 1; index >= 0 && picked.length < DIGEST_MAX_LINES; index -= 1) {
    const event = events[index];
    const def = ADMIN_EVENT_BY_KEY[event.type];
    // Багаторядкова подробиця (видалення акаунта) у зведенні — одним рядком.
    const detail = detailLine(event).replace(/\n•?\s*/g, ' · ');
    // Обрізаємо текст до заміни `&`/`<`/`>` на сутності: обрізаний посеред
    // `&amp;` рядок робив увесь лист невалідним HTML, і Telegram його відкидав.
    const line = escapeHtml(clip(`${eventTime(event.t)} ${def.emoji} ${summarizeEvent(event)}${detail ? ` — ${detail}` : ''}`, 300));
    if (line.length + 1 > budget) break;
    budget -= line.length + 1;
    picked.unshift(line);
  }
  const hidden = events.length - picked.length;
  // Без обрізання готового HTML: воно рвало б сутності й теги. Підсумок видів
  // обмежений самим каталогом (15 рядків), рядки подій — бюджетом вище.
  const html = [head, ...picked, hidden > 0 ? hiddenNote(hidden) : '', footer]
    .filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n');
  const push = { kind: 'admin-digest', title: `📊 ${title}`, body: summary.slice(0, 4).join(' · ').slice(0, 240), url: NOTIFICATIONS_URL };
  return { html, push };
};

/**
 * Тижневий звіт (щопонеділка): скільки подій кожного виду за 7 днів проти
 * попередніх 7, воронка «нові → опубліковані», скільки людей діяли, кому
 * найбільше інтересу (лайки й дотики до контактів) і що шукали. Рахує всі
 * події журналу незалежно від того, які з них адмін отримує окремо.
 */
// «Хто кого вподобав»: рядків і карток у рядку — щоб звіт влазив у 4096 знаків Telegram.
const WEEKLY_LIKE_ACTORS_MAX = 8;
const WEEKLY_LIKE_CARDS_MAX = 4;

const WEEKLY_REPORT_TYPES = [
  'profile_created', 'profile_published', 'profile_hidden', 'account_deleted',
  'profile_edited', 'card_suggestion', 'draft_created', 'draft_updated',
  'like', 'dislike', 'contact_tap', 'contact_saved', 'card_shared', 'postpone', 'public_review', 'search', 'share_link_created',
];

/**
 * Запити, на які людина побачила нуль карток (`resultsCount: 0` у ряду
 * `multiData/searchQueries/{власник}/{запит}`), за тиждень. Кейс 14.11:
 * «Сурогатна мати» → порожня видача → видалений акаунт, і дізнались про це
 * лише з причини видалення. Тепер такі запити адмін бачить щопонеділка, ще
 * до того, як людина пішла. Береться з історії пошуку, а не з журналу подій:
 * подія «Пошук» пишеться на сам запит, а скільки карток показано, клієнт
 * дописує окремим записом на 1,5 с пізніше — і повтор того самого ряду
 * журнал склеює `dedupMs`. Адміни, інспектор і тестові акаунти не
 * рахуються, як і в журналі.
 */
// Донорка й СМ (лише особисті ролі) не бачать у стрічці ні донорок, ні СМ —
// так задумано (`listViewerHiddenCardRoles` на клієнті). Нуль на такий
// запит — межа видимості, а не порожня видача.
const PERSONAL_ROLES = new Set(['ed', 'sm']);
const isHiddenForPersonalViewer = (intent, roles) => PERSONAL_ROLES.has(intent)
  && roles.length > 0 && roles.every(role => PERSONAL_ROLES.has(role));

const forEachSearchRow = (searchQueries, from, to, visit) => {
  if (!isPlainObject(searchQueries)) return;
  Object.entries(searchQueries).forEach(([ownerId, rows]) => {
    if (isExcludedActorUid(ownerId) || !isPlainObject(rows)) return;
    Object.values(rows).forEach(row => {
      if (!isPlainObject(row) || typeof row.query !== 'string') return;
      const at = Number(row.updatedAt) || 0;
      if (at <= from || at > to) return;
      const query = row.query.trim().toLowerCase();
      if (query) visit(ownerId, row, query);
    });
  });
};

const collectFailedSearches = (searchQueries, weekStart, now, { ownerRoles = () => [] } = {}) => {
  const failed = new Map();
  const hidden = new Map();
  let answered = 0;
  const add = (map, query, ownerId, category) => {
    const entry = map.get(query) || { query, owners: new Set(), category: false };
    entry.owners.add(ownerId);
    if (category) entry.category = true;
    map.set(query, entry);
  };
  forEachSearchRow(searchQueries, weekStart, now, (ownerId, row, query) => {
    if (!Number.isInteger(row.resultsCount)) return;
    const intent = typeof row.intent === 'string' ? row.intent : '';
    // 23.11: «сурогатна мама» з нулем у донорки — не провал пошуку, а межа
    // видимості; такий запит іде окремим рядком і в «без результату» не рахується.
    if (row.resultsCount === 0 && isHiddenForPersonalViewer(intent, normalizeRoles(ownerRoles(ownerId)))) {
      add(hidden, query, ownerId, true);
      return;
    }
    answered += 1;
    if (row.resultsCount === 0) add(failed, query, ownerId, Boolean(intent));
  });
  const toList = map => [...map.values()]
    .map(entry => ({ query: entry.query, people: entry.owners.size, owners: [...entry.owners], category: entry.category }))
    .sort((a, b) => b.people - a.people || a.query.localeCompare(b.query, 'uk'));
  const list = toList(failed);
  const failedTotal = list.reduce((sum, entry) => sum + entry.people, 0);
  return { failed: list.slice(0, 10), answered, failedTotal, hidden: toList(hidden).slice(0, 10) };
};

/**
 * Хто кого — лайки чи дотики до контактів тижня, згруповані за тим, хто діяв
 * (23.11, на прохання власниці продукту): «агенція X вподобала донорку Y»
 * підказує, кому з них написати. Найактивніші першими; повтор тієї самої
 * картки (зняли й поставили знову) рахується раз.
 */
const buildActorTargetLines = (events, types) => {
  const byActor = new Map();
  events.filter(event => types.has(event.type) && event.card && event.actor && event.card !== event.actor).forEach(event => {
    const entry = byActor.get(event.actor) || { info: event.actorInfo, cards: new Map() };
    if (!entry.info && event.actorInfo) entry.info = event.actorInfo;
    if (!entry.cards.has(event.card)) entry.cards.set(event.card, event.cardInfo);
    byActor.set(event.actor, entry);
  });
  const lines = [...byActor.values()]
    .sort((a, b) => b.cards.size - a.cards.size)
    .slice(0, WEEKLY_LIKE_ACTORS_MAX)
    .map(entry => {
      const cards = [...entry.cards.values()];
      const shown = cards.slice(0, WEEKLY_LIKE_CARDS_MAX).map(info => describePerson(info) || 'картка');
      const rest = cards.length - shown.length;
      const who = describePerson(entry.info) || 'користувач';
      return `• ${escapeHtml(clip(`${who} → ${shown.join(', ')}${rest > 0 ? ` і ще ${rest}` : ''}`, 260))}`;
    });
  if (byActor.size > lines.length) lines.push(`…і ще ${byActor.size - lines.length}`);
  return lines;
};

const buildWeeklyReport = (events, now, { searchQueries = null } = {}) => {
  const weekStart = now - 7 * DAY;
  const thisWeek = events.filter(event => event.t > weekStart && event.t <= now);
  const lastWeek = events.filter(event => event.t > weekStart - 7 * DAY && event.t <= weekStart);
  const count = (list, type) => list.filter(event => event.type === type).length;
  // «(↑6)» читалось і як різниця, і як минулий тиждень — тепер пишемо саме
  // число минулого тижня (23.11, на прохання власниці продукту).
  const delta = (current, previous) => (current === previous ? 'без змін' : `було ${previous}`);

  // Пошук — з одного джерела з «Без результату»: історії пошуку, рядок на
  // людину й запит. Подія журналу склеює повтори (`dedupMs`), тож «Пошук: 2»
  // поруч із «2 з 3 запитів» не сходилось. Без історії — як раніше, з подій.
  const hasSearchHistory = isPlainObject(searchQueries);
  const searchRowsCount = (from, to) => {
    let total = 0;
    forEachSearchRow(searchQueries, from, to, () => { total += 1; });
    return total;
  };
  const rowCounts = type => (type === 'search' && hasSearchHistory
    ? { current: searchRowsCount(weekStart, now), previous: searchRowsCount(weekStart - 7 * DAY, weekStart) }
    : { current: count(thisWeek, type), previous: count(lastWeek, type) });
  const rows = WEEKLY_REPORT_TYPES
    .map(type => ({ type, ...rowCounts(type) }))
    .filter(row => row.current || row.previous)
    .map(row => `${ADMIN_EVENT_BY_KEY[row.type].emoji} ${ADMIN_EVENT_BY_KEY[row.type].label}: <b>${row.current}</b> (${delta(row.current, row.previous)})`);

  // Воронка — по когорті: опубліковані з тих карток, що зʼявились цього ж
  // тижня. Публікація старої анкети чи повторна після приховування — не
  // конверсія нових (інакше одна нова й дві старі давали 200%).
  const createdCards = new Set(thisWeek.filter(event => event.type === 'profile_created' && event.card).map(event => event.card));
  const created = count(thisWeek, 'profile_created');
  const published = new Set(thisWeek
    .filter(event => event.type === 'profile_published' && createdCards.has(event.card))
    .map(event => event.card)).size;
  const actors = new Set(thisWeek.map(event => event.actor).filter(Boolean)).size;
  const previousActors = new Set(lastWeek.map(event => event.actor).filter(Boolean)).size;

  const interest = new Map();
  // Збережений у телефон контакт — теж інтерес до звʼязку, і рахується як контакт.
  const contactTypes = new Set(['contact_tap', 'contact_saved']);
  thisWeek.filter(event => (event.type === 'like' || contactTypes.has(event.type)) && event.card).forEach(event => {
    const entry = interest.get(event.card) || { likes: 0, contacts: 0, info: event.cardInfo };
    if (event.type === 'like') entry.likes += 1; else entry.contacts += 1;
    interest.set(event.card, entry);
  });
  // Нулі не пишемо: «❤️ 0 · 📞 1» — шум, важить те, що було.
  const topCards = [...interest.values()]
    .sort((a, b) => (b.likes + b.contacts * 2) - (a.likes + a.contacts * 2))
    .slice(0, 5)
    .map(entry => {
      const parts = [entry.likes ? `❤️ ${entry.likes}` : '', entry.contacts ? `📞 ${entry.contacts}` : ''].filter(Boolean);
      return `• ${escapeHtml(clip(describePerson(entry.info) || 'картка', 70))} — ${parts.join(' · ')}`;
    });

  const likeLines = buildActorTargetLines(thisWeek, new Set(['like']));
  const contactLines = buildActorTargetLines(thisWeek, contactTypes);

  // Хто шукав — за подіями тижня: так видно, хто шукав без результату, і
  // роль, за якою нуль — межа видимості, а не порожня стрічка.
  const actorInfoByUid = new Map();
  thisWeek.forEach(event => {
    if (event.actor && event.actorInfo && !actorInfoByUid.has(event.actor)) actorInfoByUid.set(event.actor, event.actorInfo);
  });
  const namePeople = entry => {
    const named = entry.owners.map(uid => describePerson(actorInfoByUid.get(uid))).filter(Boolean);
    if (named.length && named.length === entry.people) {
      return ` — ${clip(named.slice(0, 3).join(', '), 120)}${named.length > 3 ? ` і ще ${named.length - 3}` : ''}`;
    }
    return entry.people > 1 ? ` — ${entry.people} людей` : '';
  };

  const searches = new Map();
  if (hasSearchHistory) {
    forEachSearchRow(searchQueries, weekStart, now, (ownerId, row, query) => {
      searches.set(query, (searches.get(query) || 0) + 1);
    });
  } else {
    thisWeek.filter(event => event.type === 'search' && event.meta && event.meta.query).forEach(event => {
      const query = String(event.meta.query).toLowerCase();
      searches.set(query, (searches.get(query) || 0) + 1);
    });
  }
  const topSearches = [...searches.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([query, times]) => `«${escapeHtml(clip(maskDigits(query), 40))}» ×${times}`);

  const title = `Тиждень ${kyivShortDate(weekStart + HOUR)}–${kyivShortDate(now)}`;
  const lines = [
    `📈 <b>${title}</b>`,
    `Діяли людей: <b>${actors}</b> (${delta(actors, previousActors)}) · подій: ${thisWeek.length}`,
    '',
    // Порожній тиждень проти непорожнього — саме тут порівняння найцінніше
    // («Лайк: 0 (було 10)»), тож рядки лишаються, а примітка стоїть над ними.
    ...(thisWeek.length ? [] : ['Подій за тиждень не було.']),
    ...rows,
  ];
  if (createdCards.size) {
    lines.push('', `Воронка: нових анкет ${createdCards.size} → з них опубліковано ${published} (${Math.round((published / createdCards.size) * 100)}%)`);
  }
  // 21.12: «чому йдуть» — разом за тиждень, щоб бачити, що виправляти, а не
  // лише окремі сповіщення. Причина, швидкі (до години після реєстрації) й ті,
  // кого не було в публічній стрічці на момент запиту: `wasPublished` — знімок
  // стану, тож серед них і ті, хто публікувався раніше, а потім сховався.
  const deletions = thisWeek.filter(event => event.type === 'account_deleted');
  if (deletions.length) {
    const byReason = new Map();
    deletions.forEach(event => {
      const meta = event.meta || {};
      const label = DELETION_REASON_LABELS[meta.reason] || (meta.reasonText ? DELETION_REASON_LABELS.other : 'причину не вказано');
      byReason.set(label, (byReason.get(label) || 0) + 1);
    });
    const fast = deletions.filter(event => event.meta && Number.isFinite(event.meta.accountAgeSec) && event.meta.accountAgeSec < 3600).length;
    const notInFeed = deletions.filter(event => event.meta && event.meta.wasPublished === false);
    const byPublication = Object.entries(PUBLICATION_LABELS)
      .map(([state, { short }]) => [short, notInFeed.filter(event => event.meta.publication === state).length])
      .filter(([short, times]) => short && times)
      .map(([short, times]) => `${short} — ${times}`);
    lines.push(
      '',
      `<b>Чому видаляли акаунти</b>: ${deletions.length}`,
      ...[...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([label, times]) => `• ${escapeHtml(label)} — ${times}`),
      ...(fast ? [`Протягом години після реєстрації: ${fast}`] : []),
      ...(notInFeed.length
        ? [`Не у публічній стрічці на момент запиту: ${notInFeed.length}${byPublication.length ? ` (${byPublication.join(', ')})` : ''}`]
        : []),
    );
  }
  if (topCards.length) lines.push('', '<b>Найбільше інтересу</b>', ...topCards);
  if (likeLines.length) lines.push('', '<b>Хто кого вподобав</b>', ...likeLines);
  if (contactLines.length) lines.push('', '<b>Хто кому писав чи дзвонив</b>', ...contactLines);
  if (topSearches.length) lines.push('', `<b>Шукали</b>: ${topSearches.join(', ')}`);
  const failedSearches = collectFailedSearches(searchQueries, weekStart, now, {
    ownerRoles: uid => (actorInfoByUid.get(uid) || {}).role,
  });
  if (failedSearches.failed.length) {
    lines.push(
      '',
      `<b>Без результату</b>: ${failedSearches.failedTotal} з ${failedSearches.answered} запитів`,
      ...failedSearches.failed.map(entry => `• «${escapeHtml(clip(maskDigits(entry.query), 40))}»${entry.category ? ' (категорія)' : ''}${escapeHtml(namePeople(entry))}`),
    );
  }
  if (failedSearches.hidden.length) {
    lines.push(
      '',
      '<b>Не показується цій ролі</b> (донорка й СМ не бачать донорок і СМ)',
      ...failedSearches.hidden.map(entry => `• «${escapeHtml(clip(maskDigits(entry.query), 40))}»${escapeHtml(namePeople(entry))}`),
    );
  }
  lines.push('', `<a href="${NOTIFICATIONS_URL}">Журнал подій</a>`);
  const html = lines.join('\n');
  const push = {
    kind: 'admin-weekly',
    title: `📈 ${title}`,
    body: `Діяли людей: ${actors} · нових анкет: ${created} · лайків: ${count(thisWeek, 'like')} · контактів: ${count(thisWeek, 'contact_tap') + count(thisWeek, 'contact_saved')}`,
    url: NOTIFICATIONS_URL,
  };
  return { html, push };
};

// --- доставка ----------------------------------------------------------------

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/** Push на всі пристрої адміна; мертві токени знімаються. */
const sendPushToAccount = async (uid, data, { db, sendPush }) => {
  const tokensNode = await db.get(`${PUSH_TOKENS_ROOT}/${uid}`);
  const tokens = Object.keys(isPlainObject(tokensNode) ? tokensNode : {});
  if (!tokens.length) return { sent: 0, removed: 0 };
  // Лише `data`: показує сповіщення наш service worker (`src/service-worker.js`,
  // подія `push`), тож блок `notification` дав би друге сповіщення.
  const responses = await sendPush({ tokens, data });
  const dead = tokens.filter((token, index) => {
    const response = responses[index];
    return response && !response.success && INVALID_TOKEN_CODES.has(response.errorCode);
  });
  if (dead.length) await db.update(Object.fromEntries(dead.map(token => [`${PUSH_TOKENS_ROOT}/${uid}/${token}`, null])));
  return { sent: responses.filter(response => response && response.success).length, removed: dead.length };
};

/** Один лист адмінові всіма увімкненими каналами. Збій каналу не валить решту. */
const deliverToAdmin = async (uid, settings, message, deps, { quiet = false } = {}) => {
  const outcomes = [];
  if (settings.channels.telegram) {
    try {
      const chatId = await deps.resolveTelegramChat(uid);
      if (chatId) {
        await deps.sendTelegram(chatId, message.html, { silent: quiet });
        outcomes.push('telegram');
      } else {
        outcomes.push('telegram-not-linked');
      }
    } catch (error) {
      outcomes.push(`telegram-failed-${error.status || 'error'}`);
    }
  }
  // Уночі push не будить телефон зовсім, а Telegram приходить без звуку.
  if (settings.channels.push && !quiet) {
    try {
      const push = await sendPushToAccount(uid, Object.fromEntries(Object.entries(message.push).map(([k, v]) => [k, String(v)])), deps);
      outcomes.push(push.sent ? `push-${push.sent}` : 'push-no-devices');
    } catch (error) {
      outcomes.push('push-failed');
    }
  }
  return outcomes;
};

// --- конвеєр подій -----------------------------------------------------------

const createSettingsReader = (ttlMs = 60 * 1000) => {
  const cache = new Map();
  return async (uid, deps) => {
    const hit = cache.get(uid);
    if (hit && deps.now - hit.at < ttlMs) return hit.value;
    const value = normalizeSettings(await deps.db.get(`${SETTINGS_ROOT}/${uid}`));
    cache.set(uid, { at: deps.now, value });
    return value;
  };
};
const readSettings = createSettingsReader();

const readPersonInfo = async (id, deps) => {
  if (!id) return null;
  const card = await deps.db.get(`matchingCards/${id}`).catch(() => null);
  if (!isPlainObject(card)) return null;
  const roles = normalizeRoles(card.role);
  return {
    name: clip(currentValue(card.name), 40),
    surname: clip(currentValue(card.surnameShort), 6),
    role: roles[roles.length - 1] || '',
  };
};

// --- можливий дубль нової реєстрації ----------------------------------------

/*
 * Нова реєстрація людини, чия анкета вже є (картку завели вручну, або вона
 * мала акаунт і увійшла іншим способом — Telegram, пошта й Google не
 * звʼязуються за номером навмисно), виглядала в Telegram адміна як звичайна
 * «Нова анкета»: 24.11 так прийшла СМ, чия картка стояла в стрічці. Тепер
 * подія несе картки, що вже тримають телефон чи пошту нового акаунта в
 * `searchId`, — адмін бачить дубль одразу й може звести картки порівнянням.
 */
const DUPLICATE_LOOKUP_FIELDS = Object.freeze(['phone', 'email']);
const DUPLICATE_MAX = 3;
const DUPLICATE_CONTACTS_RETRY_MS = 3000;

// Та сама нормалізація, що й `normalizePhoneValue` у застосунку
// (`src/components/inputValidations.js`): ключ `searchId` пише клієнт.
const normalizePhoneForSearchId = number => {
  const digits = String(number ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits;
  if (/^380380\d{9}$/.test(digits)) return `380${digits.slice(6)}`;
  if (digits.startsWith('3800')) return `380${digits.slice(4)}`;
  if (digits.startsWith('380')) return digits;
  if (digits.startsWith('0')) return `38${digits}`;
  if (digits.startsWith('80')) return `3${digits}`;
  return digits;
};

// `encodeKey` з `src/utils/searchIndexCandidates.js` + нижній регістр
// (`buildSearchIdValueKey`).
const encodeSearchIdKey = value => String(value)
  .replace(/\s/g, '_space_')
  .replace(/@/g, '_at_')
  .replace(/\./g, '_dot_')
  .replace(/#/g, '_hash_')
  .replace(/\$/g, '_dollar_')
  .replace(/\//g, '_slash_')
  .replace(/\[/g, '_lbracket_')
  .replace(/\]/g, '_rbracket_')
  .toLowerCase();

const searchIdKeyFor = (field, raw) => {
  const base = String(raw ?? '').trim();
  if (!base) return '';
  const normalized = field === 'phone' ? normalizePhoneForSearchId(base) : base.replace(/\s+/g, ' ');
  return normalized ? encodeSearchIdKey(normalized) : '';
};

// Поле анкети — історія версій; дубль шукаємо за всіма, а не лише поточною:
// стара картка могла лишитись зі старим номером.
const listFieldValues = value => (Array.isArray(value) ? value : [value])
  .filter(item => typeof item === 'string' || typeof item === 'number')
  .map(item => String(item).trim())
  .filter(Boolean);

const listSearchIdKeysFromContacts = contacts => {
  if (!isPlainObject(contacts)) return [];
  const keys = [];
  DUPLICATE_LOOKUP_FIELDS.forEach(field => {
    listFieldValues(contacts[field]).forEach(raw => {
      const valueKey = searchIdKeyFor(field, raw);
      if (valueKey && !keys.some(entry => entry.valueKey === valueKey && entry.field === field)) {
        keys.push({ field, valueKey });
      }
    });
  });
  return keys;
};

const readSearchIdIds = value => (Array.isArray(value) ? value : [value])
  .filter(item => typeof item === 'string' && item);

/**
 * Картки, що вже тримають телефон чи пошту нового акаунта.
 * Контакти пишуться поруч із карткою (Telegram — до неї, пошта — тим самим
 * записом), тож порожні контакти читаються ще раз після паузи. Збій читання —
 * без дублів: сповіщення важливіше за підказку.
 */
const findPossibleDuplicateCards = async (cardId, deps) => {
  let contacts = await deps.db.get(`profileContacts/${cardId}`).catch(() => null);
  let keys = listSearchIdKeysFromContacts(contacts);
  if (!keys.length && deps.sleep) {
    await deps.sleep(DUPLICATE_CONTACTS_RETRY_MS);
    contacts = await deps.db.get(`profileContacts/${cardId}`).catch(() => null);
    keys = listSearchIdKeysFromContacts(contacts);
  }
  const found = [];
  for (const { field, valueKey } of keys) {
    // eslint-disable-next-line no-await-in-loop
    const entry = await deps.db.get(`searchId/${valueKey}/${field}`).catch(() => null);
    readSearchIdIds(entry).forEach(id => {
      if (id === cardId) return;
      const existing = found.find(item => item.id === id);
      if (existing) {
        if (!existing.fields.includes(field)) existing.fields.push(field);
      } else {
        found.push({ id, fields: [field] });
      }
    });
  }
  const picked = found.slice(0, DUPLICATE_MAX);
  const described = await Promise.all(picked.map(async item => {
    const info = await readPersonInfo(item.id, deps);
    return { id: item.id, fields: item.fields.join(','), label: describePerson(info) || '' };
  }));
  return { duplicates: described, more: Math.max(0, found.length - picked.length) };
};

const DUPLICATE_FIELD_LABELS = Object.freeze({ phone: 'телефон', email: 'пошта' });

const describeDuplicateLines = meta => {
  const duplicates = Array.isArray(meta && meta.duplicates) ? meta.duplicates : [];
  if (!duplicates.length) return [];
  const lines = duplicates.map(item => {
    const fields = String(item.fields || '').split(',').filter(Boolean)
      .map(field => DUPLICATE_FIELD_LABELS[field] || field).join(', ');
    return `• ${item.label || 'картка без імені'}${fields ? ` — збіг: ${fields}` : ''}`;
  });
  if (meta.duplicatesMore) lines.push(`…і ще ${meta.duplicatesMore}`);
  return [duplicates.length === 1 ? '⚠️ Можливий дубль:' : '⚠️ Можливі дублі:', ...lines];
};

/** Однакова подія у вікні `dedupMs` рахується раз. */
const passesDedup = async (event, actor, deps) => {
  const window = ADMIN_EVENT_BY_KEY[event.type].dedupMs || 0;
  if (!window) return true;
  const key = `${event.type}~${actor || '-'}~${event.card || '-'}`.replace(/[.#$/[\]]/g, '_');
  const result = await deps.db.transaction(`${DEDUP_PATH}/${key}`, previous => {
    if (Number(previous) && deps.now - Number(previous) < window) return undefined;
    return deps.now;
  });
  return result.committed;
};

/**
 * Записує події одного запису бази в журнал, шле миттєві й перевіряє
 * дайджести. Повертає підсумок для журналу функцій (без особистих даних).
 */
const recordAdminEvents = async (events, { actor, authType, pathActor = '' }, deps) => {
  const outcomes = [];
  // Запис самих функцій (Admin SDK) чи без входу — не дія користувача. Коли
  // база не назвала автора (`unknown`, старіше середовище), береться власник
  // зі шляху запису (`favorites/{хто}/…`): писати під чужий uid правила не дають.
  const systemWrite = authType === 'admin' || authType === 'unauthenticated';
  const userActor = authType === 'app_user' ? actor : '';
  for (const raw of events) {
    const def = ADMIN_EVENT_BY_KEY[raw.type];
    if (!def) continue;
    const eventActor = raw.actor || userActor || pathActor || '';
    if (!raw.allowSystem && (systemWrite || !eventActor)) { outcomes.push(`${raw.type}:system`); continue; }
    // eslint-disable-next-line no-await-in-loop
    if (!raw.allowSystem && await deps.isExcludedActor(eventActor)) { outcomes.push(`${raw.type}:staff`); continue; }
    // eslint-disable-next-line no-await-in-loop
    if (!(await passesDedup(raw, eventActor, deps))) { outcomes.push(`${raw.type}:dedup`); continue; }
    // eslint-disable-next-line no-await-in-loop
    const [actorInfo, cardInfo] = await Promise.all([
      readPersonInfo(eventActor, deps),
      raw.card && raw.card !== eventActor ? readPersonInfo(raw.card, deps) : Promise.resolve(null),
    ]);
    let meta = raw.meta || {};
    if (raw.type === 'profile_created' && meta.account && raw.card) {
      // eslint-disable-next-line no-await-in-loop
      const { duplicates, more } = await findPossibleDuplicateCards(raw.card, deps)
        .catch(() => ({ duplicates: [], more: 0 }));
      if (duplicates.length) meta = { ...meta, duplicates, ...(more ? { duplicatesMore: more } : {}) };
    }
    const event = {
      t: deps.now,
      type: raw.type,
      actor: eventActor,
      card: raw.card || '',
      meta,
      actorInfo: actorInfo || null,
      cardInfo: raw.card === eventActor ? actorInfo || null : cardInfo || null,
    };
    // eslint-disable-next-line no-await-in-loop
    await deps.db.push(EVENTS_PATH, event);
    outcomes.push(raw.type);

    for (const uid of RECIPIENT_UIDS) {
      // eslint-disable-next-line no-await-in-loop
      const settings = await (deps.readSettings || readSettings)(uid, deps);
      if (frequencyFor(settings, event.type) !== 'instant') continue;
      // eslint-disable-next-line no-await-in-loop
      const delivered = await deliverToAdmin(uid, settings, buildInstantMessage(event), deps, { quiet: settings.quietHours && isQuietTime(deps.now) });
      outcomes.push(...delivered.map(item => `${raw.type}>${item}`));
    }
  }
  // Перевірка дайджестів — щонайбільше раз на 5 хвилин на екземпляр функції:
  // тригер картки спрацьовує й на кожен щоденний вхід, і без межі кожен
  // такий запис коштував би ще кілька транзакцій.
  if (deps.forceFlush || deps.now - lastFlushAt >= FLUSH_THROTTLE_MS) {
    lastFlushAt = deps.now;
    await flushDueDigests(deps).catch(() => outcomes.push('digest-failed'));
  }
  return outcomes.join(',') || 'none';
};

// --- дайджести й прибирання --------------------------------------------------

const WEEKLY_REPORT_SLACK_MS = 7 * DAY + 12 * HOUR;

const isDigestDue = (frequency, lastAt, now) => {
  if (frequency === 'hourly') return now - lastAt >= HOUR;
  if (frequency === 'weekly') {
    // Щопонеділка після 9:00 за Києвом. Запасна межа — 7,5 доби від
    // попереднього: якщо понеділок пропущено (розклад не спрацював), звіт
    // піде найближчою перевіркою.
    const today = kyivParts(now);
    const mondayMorning = kyivWeekday(now) === 'Mon' && today.hour >= DAILY_DIGEST_HOUR && kyivParts(lastAt).date !== today.date;
    return mondayMorning || now - lastAt >= WEEKLY_REPORT_SLACK_MS;
  }
  const today = kyivParts(now);
  return today.hour >= DAILY_DIGEST_HOUR && kyivParts(lastAt).date !== today.date;
};

/**
 * Забирає дайджест транзакцією. Перший раз лише ставить відлік (нічого не
 * шле): інакше перший дайджест приніс би все з початку журналу.
 * @returns {Promise<number|null>} мітка попереднього дайджесту або `null`.
 */
const claimDigest = async (path, frequency, deps) => {
  let previous = null;
  const result = await deps.db.transaction(path, current => {
    const lastAt = Number(isPlainObject(current) ? current.lastAt : 0) || 0;
    if (!lastAt) { previous = null; return { lastAt: deps.now }; }
    if (!isDigestDue(frequency, lastAt, deps.now)) return undefined;
    previous = lastAt;
    return { lastAt: deps.now };
  });
  return result.committed ? previous : null;
};

const flushDueDigests = async deps => {
  for (const uid of RECIPIENT_UIDS) {
    // eslint-disable-next-line no-await-in-loop
    const settings = await (deps.readSettings || readSettings)(uid, deps);
    if (!settings) continue;
    for (const frequency of ['hourly', 'daily']) {
      const types = Object.keys(settings.events).filter(type => settings.events[type] === frequency);
      if (!types.length) continue;
      // eslint-disable-next-line no-await-in-loop
      const since = await claimDigest(`${DIGEST_PATH}/${uid}/${frequency}`, frequency, deps);
      if (since === null) continue;
      // eslint-disable-next-line no-await-in-loop
      const events = (await deps.db.queryEventsBetween(since, deps.now)).filter(event => types.includes(event.type));
      if (!events.length) continue;
      // eslint-disable-next-line no-await-in-loop
      await deliverToAdmin(uid, settings, buildDigestMessage(events, frequency, { since, until: deps.now }), deps, {
        quiet: frequency === 'hourly' && settings.quietHours && isQuietTime(deps.now),
      });
    }
  }
  for (const uid of RECIPIENT_UIDS) {
    // eslint-disable-next-line no-await-in-loop
    const settings = await (deps.readSettings || readSettings)(uid, deps);
    if (!settings || !settings.weeklyReport) continue;
    // eslint-disable-next-line no-await-in-loop
    const since = await claimDigest(`${DIGEST_PATH}/${uid}/weekly`, 'weekly', deps);
    if (since === null) continue;
    // eslint-disable-next-line no-await-in-loop
    await sendWeeklyReport(uid, settings, deps, { quiet: settings.quietHours && isQuietTime(deps.now) });
  }
  // Раз на добу — прибрати журнал старший за 30 днів і старі ключі дублів.
  const cleanupSince = await claimDigest(`${DIGEST_PATH}/_cleanup`, 'daily', deps);
  if (cleanupSince !== null && deps.db.removeOlderThan) {
    await deps.db.removeOlderThan(deps.now - RETENTION_MS, deps.now - DEDUP_RETENTION_MS);
  }
  if (cleanupSince !== null && deps.db.removeLegacyNotificationData) {
    await deps.db.removeLegacyNotificationData(STAFF_UIDS).catch(() => {});
  }
};

// Автоматичний звіт поважає тихі години (може настати й уночі: перша подія
// після 22:00 у понеділок чи запасні 7,5 доби); «Надіслати зараз» — ні.
const sendWeeklyReport = async (uid, settings, deps, { quiet = false } = {}) => {
  const [events, searchQueries] = await Promise.all([
    deps.db.queryEventsBetween(deps.now - 14 * DAY, deps.now),
    // Історія пошуку цілком — раз на тиждень, на сервері. Збій читання звіт
    // не зупиняє: лишається без рядка «Без результату».
    deps.db.get('multiData/searchQueries').catch(() => null),
  ]);
  return deliverToAdmin(uid, settings, buildWeeklyReport(events, deps.now, { searchQueries }), deps, { quiet });
};

/** «Звіт за тиждень зараз» на сторінці сповіщень — увімкненими каналами викликача. */
const sendWeeklyReportNow = async (uid, deps) => {
  const settings = normalizeSettings(await deps.db.get(`${SETTINGS_ROOT}/${uid}`))
    || { channels: { telegram: true, push: true }, events: {}, quietHours: false, weeklyReport: true };
  return sendWeeklyReport(uid, settings, deps);
};

// --- callables ---------------------------------------------------------------

const isStaffUid = uid => STAFF_UIDS.includes(uid);

/** Стан каналів для сторінки налаштувань: чи привʼязано Telegram, скільки пристроїв. */
const readNotificationStatus = async (uid, deps) => {
  const [chatId, tokens] = await Promise.all([
    deps.resolveTelegramChat(uid).catch(() => null),
    deps.db.get(`${PUSH_TOKENS_ROOT}/${uid}`).catch(() => null),
  ]);
  return {
    telegramLinked: Boolean(chatId),
    pushDevices: Object.keys(isPlainObject(tokens) ? tokens : {}).length,
    receivesActivity: RECIPIENT_UIDS.includes(uid),
  };
};

const sendTestNotification = async (uid, deps) => {
  const settings = normalizeSettings(await deps.db.get(`${SETTINGS_ROOT}/${uid}`))
    || { channels: { telegram: true, push: true }, events: {}, quietHours: false };
  const message = {
    html: '🔔 <b>Тестове сповіщення KnowMe</b>\nКанал працює — так виглядатимуть сповіщення про активність.',
    push: { kind: 'admin-test', title: '🔔 Тестове сповіщення', body: 'Канал працює — так виглядатимуть сповіщення про активність.', url: NOTIFICATIONS_URL },
  };
  return deliverToAdmin(uid, settings, message, deps, { quiet: false });
};

module.exports = {
  describeAccountDeletion,
  describeDuplicateLines,
  findPossibleDuplicateCards,
  listSearchIdKeysFromContacts,
  EVENTS_PATH,
  DEDUP_PATH,
  DIGEST_PATH,
  SETTINGS_ROOT,
  QA_UIDS,
  RECIPIENT_UIDS,
  STAFF_UIDS,
  RETENTION_MS,
  buildDigestMessage,
  buildWeeklyReport,
  collectFailedSearches,
  buildInstantMessage,
  classifyAccountDeletion,
  classifyCardWrite,
  classifyContactWrite,
  classifyDraftWrite,
  classifyEditsWrite,
  classifyPostponeWrite,
  classifyReactionWrite,
  classifyReviewWrite,
  classifySearchWrite,
  classifyShareWrite,
  createSettingsReader,
  flushDueDigests,
  isDigestDue,
  isQuietTime,
  isExcludedActorUid,
  isStaffUid,
  maskDigits,
  normalizeSettings,
  readNotificationStatus,
  recordAdminEvents,
  sendTestNotification,
  sendWeeklyReportNow,
};
