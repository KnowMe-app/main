'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const activity = require('../adminActivity');
const { ADMIN_EVENTS, FREQUENCIES } = require('../adminActivityCatalog');

const ADMIN = activity.RECIPIENT_UIDS[0];
const USER = 'userUid00000000000000000001';
const DONOR = 'donorUid0000000000000000001';
// 15.11.2026, 12:00 за Києвом (UTC+2) — не тихі години.
const NOON = Date.UTC(2026, 10, 15, 10, 0, 0);

const getPath = (data, path) => path.split('/').reduce((node, key) => (node == null ? undefined : node[key]), data);
const setPath = (data, path, value) => {
  const keys = path.split('/');
  const last = keys.pop();
  const parent = keys.reduce((node, key) => {
    if (!node[key] || typeof node[key] !== 'object') node[key] = {};
    return node[key];
  }, data);
  if (value === null) delete parent[last];
  else parent[last] = value;
};

const makeDeps = ({ data = {}, now = NOON, settings, telegram = true } = {}) => {
  let seq = 0;
  const sent = { telegram: [], push: [] };
  if (settings) setPath(data, `adminNotificationSettings/${ADMIN}`, settings);
  const db = {
    get: async path => getPath(data, path) ?? null,
    set: async (path, value) => setPath(data, path, value),
    update: async updates => Object.entries(updates).forEach(([path, value]) => setPath(data, path, value)),
    push: async (path, value) => { seq += 1; setPath(data, `${path}/k${String(seq).padStart(4, '0')}`, value); },
    transaction: async (path, update) => {
      const next = update(getPath(data, path) ?? null);
      if (next === undefined) return { committed: false };
      setPath(data, path, next);
      return { committed: true };
    },
    queryEventsBetween: async (since, until) => Object.values(getPath(data, activity.EVENTS_PATH) || {})
      .filter(event => event.t > since && event.t <= until),
  };
  return {
    data,
    sent,
    deps: {
      db,
      now,
      forceFlush: true,
      readSettings: async uid => activity.normalizeSettings(getPath(data, `adminNotificationSettings/${uid}`)),
      isExcludedActor: async uid => activity.isStaffUid(uid),
      resolveTelegramChat: async uid => (telegram && uid === ADMIN ? '777' : null),
      sendTelegram: async (chatId, html, options) => { sent.telegram.push({ chatId, html, options }); },
      sendPush: async ({ tokens, data: payload }) => { sent.push.push({ tokens, payload }); return tokens.map(() => ({ success: true })); },
    },
  };
};

const settingsWith = (events, channels = { telegram: true, push: true }) => ({ events, channels, quietHours: true, updatedAt: 1 });
const user = { actor: USER, authType: 'app_user' };

test('каталог: унікальні ключі й відомі типові частоти', () => {
  const keys = ADMIN_EVENTS.map(event => event.key);
  assert.equal(new Set(keys).size, keys.length);
  ADMIN_EVENTS.forEach(event => assert.ok(FREQUENCIES.includes(event.defaultFrequency), event.key));
});

test('картка: нова, опублікована, прихована, правка — і щоденний вхід подій не дає', () => {
  assert.deepEqual(activity.classifyCardWrite({ cardId: USER, before: null, after: { name: 'A' }, actor: USER })
    .map(event => event.type), ['profile_created']);
  assert.deepEqual(activity.classifyCardWrite({ cardId: USER, before: { feedDate: false }, after: { feedDate: '2026-11-15' } })
    .map(event => event.type), ['profile_published']);
  assert.deepEqual(activity.classifyCardWrite({ cardId: USER, before: { feedDate: '2026-11-14' }, after: { feedDate: false } })
    .map(event => event.type), ['profile_hidden']);
  assert.deepEqual(activity.classifyCardWrite({ cardId: USER, before: { rev: 1 }, after: { rev: 2 } })
    .map(event => event.type), ['profile_edited']);
  // Вхід переставляє лише дату — це не подія.
  assert.deepEqual(activity.classifyCardWrite({ cardId: USER, before: { feedDate: '2026-11-14', rev: 1 }, after: { feedDate: '2026-11-15', rev: 1 } }), []);
});

test('реакції: нова, донорська після агентської, зняття — не подія', () => {
  assert.equal(activity.classifyReactionWrite({ kind: 'favorites', cardId: DONOR, before: null, after: true })[0].type, 'like');
  assert.equal(activity.classifyReactionWrite({ kind: 'dislikes', cardId: DONOR, before: null, after: 1 })[0].type, 'dislike');
  assert.equal(activity.classifyReactionWrite({ kind: 'favorites', cardId: DONOR, before: 'ag', after: 'ag,ed' })[0].meta.anketa, 'ed');
  assert.deepEqual(activity.classifyReactionWrite({ kind: 'favorites', cardId: DONOR, before: true, after: null }), []);
  assert.deepEqual(activity.classifyReactionWrite({ kind: 'favorites', cardId: DONOR, before: 'ag,ed', after: 'ag' }), []);
});

test('дотик до контакту — канал, що виріс; пошук — новий запит чи повтор', () => {
  const tap = activity.classifyContactWrite({ cardId: DONOR, before: { count: 1, channels: { phone: 1 } }, after: { count: 2, channels: { phone: 1, telegram: 1 } } });
  assert.deepEqual(tap[0].meta, { channel: 'telegram' });
  assert.deepEqual(activity.classifyContactWrite({ cardId: DONOR, before: { count: 2 }, after: { count: 2 } }), []);
  const saved = activity.classifyContactWrite({ cardId: DONOR, before: { count: 2, channels: { phone: 2 } }, after: { count: 3, channels: { phone: 2, vcard: 1 } } });
  assert.equal(saved[0].type, 'contact_saved');
  const shared = activity.classifyContactWrite({ cardId: DONOR, before: null, after: { count: 1, channels: { share_copied: 1 } } });
  assert.deepEqual(shared[0], { type: 'card_shared', card: DONOR, meta: { via: 'copied' } });
  assert.equal(activity.classifySearchWrite({ before: null, after: { query: 'Ольга', count: 1 } })[0].meta.query, 'Ольга');
  assert.deepEqual(activity.classifySearchWrite({ before: { query: 'x', count: 3 }, after: { query: 'x', count: 3, updatedAt: 2 } }), []);
});

test('чернетка, доповнення, відгук, посилання, видалення акаунта', () => {
  assert.equal(activity.classifyDraftWrite({ cardId: 'c1', before: null, after: { a: 1 } })[0].type, 'draft_created');
  assert.equal(activity.classifyDraftWrite({ cardId: 'c1', before: { a: 1 }, after: { a: 2 } })[0].type, 'draft_updated');
  assert.equal(activity.classifyEditsWrite({ cardId: 'c1', before: null, after: { phone: { added: ['1'] } } })[0].meta.fields, 'phone');
  assert.equal(activity.classifyReviewWrite({ cardId: DONOR, before: null, after: { text: 'Дуже приємна' } })[0].type, 'public_review');
  assert.deepEqual(activity.classifyReviewWrite({ cardId: DONOR, before: { text: 'a' }, after: { text: 'b' } }), []);
  assert.equal(activity.classifyShareWrite({ before: null, after: { owner: USER } })[0].card, USER);
  assert.equal(activity.classifyAccountDeletion({ uid: USER, before: null, after: { requestedAt: 1 } })[0].allowSystem, true);
});

test('номер у тексті пошуку маскується до 4 останніх цифр — ще до запису в журнал', () => {
  assert.equal(activity.maskDigits('380 50 123 45 67'), '…4567');
  assert.equal(activity.maskDigits('Ольга Київ'), 'Ольга Київ');
  assert.equal(activity.classifySearchWrite({ before: null, after: { query: '+380501234567', count: 1 } })[0].meta.query, '…4567');
});

test('виключені — адміни, інспектор і тестові акаунти за uid, а не за поштою', () => {
  assert.equal(activity.isExcludedActorUid(activity.RECIPIENT_UIDS[0]), true);
  assert.equal(activity.isExcludedActorUid(activity.QA_UIDS[0]), true);
  assert.equal(activity.isExcludedActorUid(USER), false);
});

test('подію записує журнал; миттєва йде в Telegram і push', async () => {
  const { deps, data, sent } = makeDeps({
    data: { matchingCards: { [USER]: { name: ['Олена'], surnameShort: 'К.', role: 'ag' }, [DONOR]: { name: 'Марія', role: 'ed' } }, pushTokens: { [ADMIN]: { tokA: { at: 1 } } } },
    settings: settingsWith({ like: 'instant' }),
  });
  await activity.recordAdminEvents([{ type: 'like', card: DONOR, meta: {} }], user, deps);
  const events = Object.values(data.adminActivity.events);
  assert.equal(events.length, 1);
  assert.equal(events[0].actorInfo.name, 'Олена');
  assert.equal(sent.telegram.length, 1);
  assert.match(sent.telegram[0].html, /Олена К\. \(агенція\) → Марія \(донор ооцитів\)/);
  assert.equal(sent.push[0].payload.kind, 'admin');
});

test('дії адміна, інспектора й самих функцій не рахуються', async () => {
  const { deps, data } = makeDeps({ settings: settingsWith({ like: 'instant' }) });
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], { actor: ADMIN, authType: 'app_user' }, deps);
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], { actor: '', authType: 'admin', pathActor: USER }, deps);
  assert.equal(data.adminActivity?.events, undefined);
  // Видалення акаунта пише функція — але подію дає.
  await activity.recordAdminEvents([{ type: 'account_deleted', card: USER, actor: USER, allowSystem: true }], { authType: 'admin' }, deps);
  assert.equal(Object.keys(data.adminActivity.events).length, 1);
});

test('без автора від бази — автор зі шляху запису', async () => {
  const { deps, data } = makeDeps({ settings: settingsWith({}) });
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], { actor: '', authType: 'unknown', pathActor: USER }, deps);
  assert.equal(Object.values(data.adminActivity.events)[0].actor, USER);
});

test('автозбереження: та сама правка у вікні рахується раз', async () => {
  const { deps, data } = makeDeps({ settings: settingsWith({}) });
  await activity.recordAdminEvents([{ type: 'profile_edited', card: USER }], user, deps);
  await activity.recordAdminEvents([{ type: 'profile_edited', card: USER }], user, { ...deps, now: NOON + 60 * 1000 });
  assert.equal(Object.keys(data.adminActivity.events).length, 1);
  await activity.recordAdminEvents([{ type: 'profile_edited', card: USER }], user, { ...deps, now: NOON + 31 * 60 * 1000 });
  assert.equal(Object.keys(data.adminActivity.events).length, 2);
});

test('без налаштувань і з «вимкнено» — нічого не шле, але журнал пише', async () => {
  const { deps, data, sent } = makeDeps();
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], user, deps);
  assert.equal(Object.keys(data.adminActivity.events).length, 1);
  assert.equal(sent.telegram.length + sent.push.length, 0);
});

test('тихі години: Telegram без звуку, push не шлеться', async () => {
  const night = Date.UTC(2026, 10, 15, 22, 0, 0); // 00:00 за Києвом
  const { deps, sent } = makeDeps({ now: night, data: { pushTokens: { [ADMIN]: { tokA: { at: 1 } } } }, settings: settingsWith({ like: 'instant' }) });
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], user, deps);
  assert.equal(sent.telegram[0].options.silent, true);
  assert.equal(sent.push.length, 0);
});

test('погодинний дайджест: перший раз ставить відлік, далі збирає події за годину', async () => {
  const { deps, sent } = makeDeps({ settings: settingsWith({ like: 'hourly' }) });
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], user, deps);
  assert.equal(sent.telegram.length, 0); // відлік поставлено, ще рано
  await activity.recordAdminEvents([{ type: 'like', card: 'other' }], user, { ...deps, now: NOON + 20 * 60 * 1000 });
  assert.equal(sent.telegram.length, 0);
  await activity.recordAdminEvents([], user, { ...deps, now: NOON + 61 * 60 * 1000 });
  assert.equal(sent.telegram.length, 1);
  assert.match(sent.telegram[0].html, /Активність за годину/);
  assert.match(sent.telegram[0].html, /Лайк: 1/); // перша подія — до відліку
});

test('щоденний дайджест — після 9:00 за Києвом, раз на день', () => {
  const yesterdayEvening = Date.UTC(2026, 10, 14, 18, 0, 0);
  assert.equal(activity.isDigestDue('daily', yesterdayEvening, Date.UTC(2026, 10, 15, 5, 0, 0)), false); // 7:00
  assert.equal(activity.isDigestDue('daily', yesterdayEvening, Date.UTC(2026, 10, 15, 7, 30, 0)), true); // 9:30
  assert.equal(activity.isDigestDue('daily', Date.UTC(2026, 10, 15, 7, 30, 0), Date.UTC(2026, 10, 15, 15, 0, 0)), false);
});

test('зведення після тихих днів: дата біля старої події й справжній період у заголовку', async () => {
  // Випадок 24.12: події 22.12, а зведення прийшло 24.12 о 19:48.
  const since = Date.UTC(2026, 11, 22, 14, 51);
  const { deps, sent, data } = makeDeps({ now: Date.UTC(2026, 11, 24, 17, 48), settings: settingsWith({ dislike: 'daily' }) });
  setPath(data, `${activity.DIGEST_PATH}/${ADMIN}/daily`, { lastAt: since });
  setPath(data, `${activity.EVENTS_PATH}/a`, { t: Date.UTC(2026, 11, 22, 20, 17), type: 'dislike', actor: USER, card: DONOR });
  setPath(data, `${activity.EVENTS_PATH}/b`, { t: Date.UTC(2026, 11, 24, 17, 40), type: 'dislike', actor: USER, card: DONOR });
  await activity.flushDueDigests(deps);
  assert.equal(sent.telegram.length, 1);
  assert.match(sent.telegram[0].html, /Активність за 22\.12–24\.12</);
  assert.match(sent.telegram[0].html, /\n22\.12 22:17 /);
  assert.match(sent.telegram[0].html, /\n19:40 /); // сьогоднішня — без дати
  // Повторна перевірка за розкладом того ж дня нічого не дублює.
  await activity.flushDueDigests({ ...deps, now: deps.now + 15 * 60 * 1000 });
  assert.equal(sent.telegram.length, 1);
});

test('заголовок зведення: звичайний проміжок — «за добу» / «за годину», довший — період', () => {
  const HOUR = 60 * 60 * 1000;
  const title = (frequency, hours) => activity
    .buildDigestMessage([{ t: NOON, type: 'like' }], frequency, { since: NOON - hours * HOUR, until: NOON }).push.title;
  assert.equal(title('daily', 24), '📊 Активність за добу');
  assert.equal(title('daily', 48), '📊 Активність за 13.11–15.11');
  assert.equal(title('hourly', 1.25), '📊 Активність за годину');
  assert.equal(title('hourly', 4), '📊 Активність за 08:00–12:00');
  assert.equal(title('hourly', 14), '📊 Активність за 14.11–15.11');
});

test('розклад: порожнє зведення не надсилається', async () => {
  const { deps, sent, data } = makeDeps({ settings: settingsWith({ like: 'daily' }) });
  setPath(data, `${activity.DIGEST_PATH}/${ADMIN}/daily`, { lastAt: NOON - 24 * 60 * 60 * 1000 });
  await activity.flushDueDigests(deps);
  assert.equal(sent.telegram.length, 0);
});

test('Telegram не привʼязано — сповіщення каже про це, push іде', async () => {
  const { deps, sent } = makeDeps({ telegram: false, data: { pushTokens: { [ADMIN]: { tokA: { at: 1 } } } }, settings: settingsWith({ like: 'instant' }) });
  const outcome = await activity.recordAdminEvents([{ type: 'like', card: DONOR }], user, deps);
  assert.match(outcome, /telegram-not-linked/);
  assert.equal(sent.push.length, 1);
});

test('налаштування: невідомі ключі й частоти відкидаються', () => {
  const settings = activity.normalizeSettings({ events: { like: 'hourly', bogus: 'instant', dislike: 'weekly' }, channels: { telegram: true } });
  assert.deepEqual(settings.events, { like: 'hourly' });
  assert.deepEqual(settings.channels, { telegram: true, push: false });
});

test('зведення вміщається в ліміт Telegram, навіть з довгими відгуками', () => {
  const longName = 'Ім’я'.repeat(10);
  const events = Array.from({ length: 60 }, (_, index) => ({
    t: NOON + index * 1000,
    type: 'public_review',
    actor: `u${index}`,
    card: `c${index}`,
    meta: { text: 'Дуже довгий відгук '.repeat(8) },
    actorInfo: { name: longName, surname: 'К.', role: 'ag' },
    cardInfo: { name: longName, surname: 'М.', role: 'ed' },
  }));
  const { html } = activity.buildDigestMessage(events, 'daily');
  assert.ok(html.length <= 4096, `довжина ${html.length}`);
  assert.match(html, /…і ще \d+ \(старіші\)/);
  assert.match(html, /подій: 60/);
});

test('обрізаний рядок зведення не рве HTML-сутності', () => {
  const events = [{
    t: NOON, type: 'public_review', actor: 'u1', card: 'c1',
    meta: { text: '&'.repeat(140) },
    actorInfo: { name: 'Н'.repeat(40), role: 'ag' },
    cardInfo: { name: 'М'.repeat(40), role: 'ed' },
  }];
  const { html } = activity.buildDigestMessage(events, 'daily');
  // Кожен `&` у тексті — повна сутність `&amp;`, жодного обірваного.
  assert.doesNotMatch(html.replace(/&(amp|lt|gt);/g, ''), /&/);
});

test('тижневий звіт: тиждень проти попереднього, воронка, інтерес, пошук', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const ev = (type, t, extra = {}) => ({ type, t, actor: extra.actor || 'u1', card: extra.card || '', meta: extra.meta || {}, cardInfo: extra.cardInfo || null });
  const events = [
    ev('profile_created', NOON - DAY, { actor: 'a', card: 'a' }),
    ev('profile_created', NOON - 2 * DAY, { actor: 'b', card: 'b' }),
    ev('profile_published', NOON - DAY, { actor: 'a', card: 'a' }),
    // Публікація старої анкети й повторна — не конверсія нових.
    ev('profile_published', NOON - DAY, { actor: 'old', card: 'old' }),
    ev('profile_published', NOON - DAY / 2, { actor: 'a', card: 'a' }),
    ev('like', NOON - DAY, { card: DONOR, cardInfo: { name: 'Марія', role: 'ed' } }),
    ev('contact_tap', NOON - DAY, { card: DONOR, cardInfo: { name: 'Марія', role: 'ed' } }),
    ev('contact_saved', NOON - DAY, { card: DONOR, cardInfo: { name: 'Марія', role: 'ed' } }),
    ev('search', NOON - DAY, { meta: { query: 'Ольга' } }),
    ev('like', NOON - 9 * DAY, { card: 'x' }),
    ev('like', NOON - 10 * DAY, { card: 'y' }),
  ];
  const { html, push } = activity.buildWeeklyReport(events, NOON);
  assert.match(html, /Тиждень 08\.11–15\.11/);
  assert.match(html, /Лайк: <b>1<\/b> \(було 2\)/);
  assert.match(html, /нових анкет 2 → з них опубліковано 1 \(50%\)/);
  assert.match(html, /Марія \(донор ооцитів\) — ❤️ 1 · 📞 2/);
  assert.match(push.body, /контактів: 2/);
  assert.match(html, /«ольга» ×1/);
  assert.ok(html.length < 4096);
  assert.equal(push.kind, 'admin-weekly');
});

test('тижневий звіт — щопонеділка після 9:00 за Києвом або за 7,5 доби', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const monday930 = Date.UTC(2026, 10, 16, 7, 30, 0); // пн 16.11, 9:30 Київ
  const sunday = Date.UTC(2026, 10, 15, 10, 0, 0);
  assert.equal(activity.isDigestDue('weekly', monday930 - 7 * DAY, monday930), true);
  assert.equal(activity.isDigestDue('weekly', monday930 - 3 * DAY, Date.UTC(2026, 10, 16, 5, 0, 0)), false); // пн 7:00
  assert.equal(activity.isDigestDue('weekly', sunday - 2 * DAY, sunday), false);
  assert.equal(activity.isDigestDue('weekly', sunday - 8 * DAY, sunday), true); // пропущений понеділок
});

// 23.11, на прохання власниці продукту: у звіті — хто кого вподобав.
test('тижневий звіт: хто кого вподобав і хто шукав без результату', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const agency = { name: 'Surrohelp', role: 'ag' };
  const like = (actor, actorInfo, card, cardInfo, t = NOON - DAY) => ({ type: 'like', t, actor, card, actorInfo, cardInfo, meta: {} });
  const events = [
    like('ag1', agency, 'd1', { name: 'Марія', surname: 'К.', role: 'ed' }),
    like('ag1', agency, 'd2', { name: 'Олена', role: 'sm' }),
    // Повторний лайк тієї самої картки — раз.
    like('ag1', agency, 'd1', { name: 'Марія', surname: 'К.', role: 'ed' }, NOON - DAY / 2),
    like('ip1', { name: 'Пара з Києва', role: 'ip' }, 'd1', { name: 'Марія', surname: 'К.', role: 'ed' }),
    // Минулий тиждень у цей блок не йде.
    like('old', { name: 'Стара', role: 'ag' }, 'd3', { name: 'Інна', role: 'ed' }, NOON - 9 * DAY),
    { type: 'search', t: NOON - DAY, actor: 'ed1', actorInfo: { name: 'Катя', role: 'ed' }, meta: { query: 'сурогатна мама' } },
  ];
  const searchQueries = { ed1: { q1: { query: 'Сурогатна мама', updatedAt: NOON - DAY, resultsCount: 0, intent: 'sm' } } };
  const { html } = activity.buildWeeklyReport(events, NOON, { searchQueries });
  assert.match(html, /<b>Хто кого вподобав<\/b>\n• Surrohelp \(агенція\) → Марія К\. \(донор ооцитів\), Олена \(сурогатна мати\)\n• Пара з Києва/);
  assert.doesNotMatch(html, /Стара/);
  // Донорка не бачить СМ за задумом — це межа видимості, а не провал пошуку.
  assert.match(html, /<b>Не показується цій ролі<\/b>[^\n]*\n• «сурогатна мама» — Катя \(донор ооцитів\)/);
  assert.doesNotMatch(html, /Без результату/);
});

test('тижневий звіт: хто кому писав, без нулів в інтересі, пошук з історії, «було N»', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const agency = { name: 'Surrohelp', role: 'ag' };
  const events = [
    { type: 'contact_tap', t: NOON - DAY, actor: 'ag1', actorInfo: agency, card: 'd1', cardInfo: { name: 'Марія', role: 'ed' }, meta: {} },
    { type: 'contact_saved', t: NOON - DAY, actor: 'ag1', actorInfo: agency, card: 'd1', cardInfo: { name: 'Марія', role: 'ed' }, meta: {} },
    { type: 'search', t: NOON - DAY, actor: 'ip1', actorInfo: { name: 'Пара', role: 'ip' }, meta: { query: 'сурогатна' } },
  ];
  const searchQueries = {
    ip1: {
      q1: { query: 'Сурогатна', updatedAt: NOON - DAY, resultsCount: 0, intent: 'sm' },
      q2: { query: 'Олена', updatedAt: NOON - DAY, resultsCount: 3 },
    },
  };
  const { html } = activity.buildWeeklyReport(events, NOON, { searchQueries });
  assert.match(html, /<b>Хто кому писав чи дзвонив<\/b>\n• Surrohelp \(агенція\) → Марія \(донор ооцитів\)/);
  assert.match(html, /• Марія \(донор ооцитів\) — 📞 2\n/);
  assert.doesNotMatch(html, /❤️ 0/);
  assert.match(html, /Пошук: <b>2<\/b> \(було 0\)/);
  assert.match(html, /<b>Без результату<\/b>: 1 з 2 запитів\n• «сурогатна» \(категорія\) — Пара \(біологічні батьки\)/);
  assert.match(html, /Діяли людей: <b>2<\/b> \(було 0\)/);
});

test('тижневий звіт іде з потоку подій, коли ввімкнено', async () => {
  const DAY = 24 * 60 * 60 * 1000;
  const monday930 = Date.UTC(2026, 10, 16, 7, 30, 0);
  const { deps, sent, data } = makeDeps({
    now: monday930,
    settings: { events: {}, channels: { telegram: true, push: false }, quietHours: true, weeklyReport: true },
  });
  data.adminActivity = { digestState: { [ADMIN]: { weekly: { lastAt: monday930 - 7 * DAY } } } };
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], user, deps);
  assert.equal(sent.telegram.length, 1);
  assert.match(sent.telegram[0].html, /Тиждень/);
});

test('тижневий звіт: тиждень із самих правок не зветься порожнім', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const { html } = activity.buildWeeklyReport([{ type: 'profile_edited', t: NOON - DAY, actor: 'u1', card: 'u1', meta: {} }], NOON);
  assert.doesNotMatch(html, /Подій за тиждень не було/);
  assert.match(html, /Правка власної анкети: <b>1<\/b>/);
});

test('збережене до тижневого звіту «Вимкнути все» звіту не вмикає', () => {
  const allOff = activity.normalizeSettings({ events: { like: 'off', dislike: 'off' }, channels: { telegram: true } });
  assert.equal(allOff.weeklyReport, false);
  const someOn = activity.normalizeSettings({ events: { like: 'hourly' }, channels: { telegram: true } });
  assert.equal(someOn.weeklyReport, true);
  assert.equal(activity.normalizeSettings({ events: { like: 'hourly' }, weeklyReport: false }).weeklyReport, false);
});

test('автоматичний тижневий звіт у тихі години — без звуку й без push', async () => {
  const DAY = 24 * 60 * 60 * 1000;
  const monday2330 = Date.UTC(2026, 10, 16, 21, 30, 0); // пн 23:30 Київ
  const { deps, sent, data } = makeDeps({
    now: monday2330,
    settings: { events: {}, channels: { telegram: true, push: true }, quietHours: true, weeklyReport: true },
  });
  data.adminActivity = { digestState: { [ADMIN]: { weekly: { lastAt: monday2330 - 7 * DAY } } } };
  data.pushTokens = { [ADMIN]: { tokA: { at: 1 } } };
  await activity.recordAdminEvents([{ type: 'like', card: DONOR }], user, deps);
  const weekly = sent.telegram.filter(entry => /Тиждень/.test(entry.html));
  assert.equal(weekly.length, 1);
  assert.equal(weekly[0].options.silent, true);
  assert.equal(sent.push.filter(entry => entry.payload && entry.payload.kind === 'admin-weekly').length, 0);
});

test('тижневий звіт: порожній тиждень лишає порівняння з попереднім', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const { html } = activity.buildWeeklyReport([{ type: 'like', t: NOON - 9 * DAY, actor: 'u1', card: 'x', meta: {} }], NOON);
  assert.match(html, /Подій за тиждень не було/);
  assert.match(html, /Лайк: <b>0<\/b> \(було 1\)/);
});

// 15.11, на прохання власниці продукту: причина й аналітика видалення — у
// самому повідомленні адмінові, а не лише в черзі на `AddNewProfile`.
test('видалення акаунта: причина, публікація й останні запити — у Telegram', () => {
  const [event] = activity.classifyAccountDeletion({
    uid: USER,
    before: null,
    after: {
      requestedAt: 1,
      reason: 'not_found',
      reasonText: 'Шукала СМ, мій номер 0501234567',
      wasPublished: false,
      recentSearchQueries: [
        { query: 'Сурогатна мати', updatedAt: 5, intent: 'sm', intentChoice: 'find', resultsCount: 0 },
        { query: 'Олена', updatedAt: 3, resultsCount: 2 },
      ],
    },
  });
  assert.equal(event.meta.reason, 'not_found');
  assert.ok(!event.meta.reasonText.includes('0501234567'));
  const { html } = activity.buildInstantMessage({ ...event, t: 1, actorInfo: { name: 'Оксана', role: 'ip' } });
  assert.match(html, /Причина: не знайшла те, що шукала — «Шукала СМ/);
  assert.match(html, /Анкета не була в публічній стрічці на момент запиту/);
  assert.match(html, /«Сурогатна мати» · категорія СМ, шукала · знайдено 0/);
  assert.match(html, /«Олена» · знайдено 2/);
});

test('видалення акаунта без причини й пошуку — так і сказано', () => {
  const [event] = activity.classifyAccountDeletion({ uid: USER, before: null, after: { requestedAt: 1 } });
  assert.equal(event.meta, undefined);
  assert.equal(activity.describeAccountDeletion({}), 'Причину не вказано\nПошуком не користувалась');
});

test('видалення акаунта: вік акаунта й заповненість — першими рядками', () => {
  const [event] = activity.classifyAccountDeletion({
    uid: USER, before: null, after: { requestedAt: 1, wasPublished: false, accountAgeSec: 65, filledFields: 2 },
  });
  assert.deepEqual(event.meta, { wasPublished: false, accountAgeSec: 65, filledFields: 2 });
  assert.equal(activity.describeAccountDeletion(event.meta), [
    'Видалила через 1 хв після реєстрації',
    'Заповнено полів анкети: 2',
    'Причину не вказано',
    'Анкета не була в публічній стрічці на момент запиту',
    'Пошуком не користувалась',
  ].join('\n'));
  assert.match(activity.describeAccountDeletion({ accountAgeSec: 40 }), /через 40 с/);
  assert.match(activity.describeAccountDeletion({ accountAgeSec: 3 * 86400 }), /через 3 дн/);
  // Від’ємне чи нечислове значення в meta не потрапляє.
  const [bad] = activity.classifyAccountDeletion({ uid: USER, before: null, after: { requestedAt: 1, accountAgeSec: -5, filledFields: 'x' } });
  assert.equal(bad.meta, undefined);
});

// Кейс 14.11: «Сурогатна мати» → порожня видача → видалений акаунт. Запити без
// результату адмін бачить у тижневому звіті, а не з причини видалення.
test('тижневий звіт: запити без результату — з історії пошуку, без адмінів і QA', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const searchQueries = {
    u1: {
      k1: { query: 'Сурогатна мати', updatedAt: NOON - DAY, resultsCount: 0, intent: 'sm' },
      k2: { query: 'Ольга', updatedAt: NOON - DAY, resultsCount: 4 },
      k3: { query: 'Olga', updatedAt: NOON - 2 * DAY, resultsCount: 0 },
      k4: { query: 'стара', updatedAt: NOON - 9 * DAY, resultsCount: 0 },
      k5: { query: 'без наслідку', updatedAt: NOON - DAY },
    },
    u2: {
      k1: { query: 'olga', updatedAt: NOON - DAY, resultsCount: 0 },
      k2: { query: '+380 50 123 45 67', updatedAt: NOON - DAY, resultsCount: 0 },
    },
    [activity.QA_UIDS[0]]: { k1: { query: 'тест', updatedAt: NOON - DAY, resultsCount: 0 } },
    [activity.STAFF_UIDS[0]]: { k1: { query: 'адмін', updatedAt: NOON - DAY, resultsCount: 0 } },
  };
  const summary = activity.collectFailedSearches(searchQueries, NOON - 7 * DAY, NOON);
  assert.equal(summary.answered, 5);
  assert.equal(summary.failedTotal, 4);
  assert.deepEqual({ ...summary.failed[0], owners: undefined }, { query: 'olga', people: 2, owners: undefined, category: false });
  assert.equal(summary.failed[0].owners.length, 2);

  const { html } = activity.buildWeeklyReport([], NOON, { searchQueries });
  assert.match(html, /<b>Без результату<\/b>: 4 з 5 запитів/);
  assert.match(html, /«olga» — 2 людей/);
  assert.match(html, /«сурогатна мати» \(категорія\)/);
  assert.doesNotMatch(html, /тест|адмін|стара|123 45/);
});

test('тижневий звіт без історії пошуку — без рядка «Без результату»', () => {
  const { html } = activity.buildWeeklyReport([], NOON);
  assert.doesNotMatch(html, /Без результату/);
});

test('нова реєстрація з телефоном, що вже є в іншій картці, — «можливий дубль» з посиланням', async () => {
  const NEW_UID = 'newAccountUid0000000000001';
  const OLD = 'AB0042';
  const { deps, data, sent } = makeDeps({
    settings: settingsWith({ profile_created: 'instant' }),
    data: {
      matchingCards: {
        [NEW_UID]: { name: 'Ирина', surnameShort: 'Р.', role: 'sm' },
        [OLD]: { name: 'Ирина', surnameShort: 'Р.', role: 'sm' },
      },
      // Номер в анкеті з пробілами й нулем на початку — ключ індексу нормалізований.
      profileContacts: { [NEW_UID]: { phone: '050 123 45 67', email: 'Irina.R@gmail.com' } },
      searchId: {
        380501234567: { phone: [OLD, NEW_UID] },
        'irina_dot_r_at_gmail_dot_com': { email: OLD },
      },
    },
  });
  await activity.recordAdminEvents(
    activity.classifyCardWrite({ cardId: NEW_UID, before: null, after: { name: 'Ирина' }, actor: NEW_UID }),
    { actor: NEW_UID, authType: 'app_user', pathActor: NEW_UID },
    deps,
  );
  const [event] = Object.values(data.adminActivity.events);
  assert.deepEqual(event.meta.duplicates, [{ id: OLD, fields: 'phone,email', label: 'Ирина Р. (сурогатна мати)' }]);
  const { html } = sent.telegram[0];
  assert.match(html, /Можливий дубль:/);
  assert.match(html, /Ирина Р\. \(сурогатна мати\) — збіг: телефон, пошта/);
  assert.match(html, /href="https:\/\/knowme\.pp\.ua\/edit\/AB0042">Дубль 1</);
  assert.match(activity.buildInstantMessage(event).push.body, /можливий дубль/);
  // У зведенні — одним рядком.
  const digest = activity.buildDigestMessage([event], 'daily');
  assert.match(digest.html, /можливий дубль: Ирина Р\. \(сурогатна мати\)/);
});

test('нова реєстрація без збігів і картка, заведена вручну, — без дубля', async () => {
  const NEW_UID = 'newAccountUid0000000000002';
  const { deps, data, sent } = makeDeps({
    settings: settingsWith({ profile_created: 'instant' }),
    data: {
      profileContacts: { [NEW_UID]: { phone: '+380671112233' }, AB0001: { phone: '+380671112244' } },
      searchId: { 380671112233: { phone: NEW_UID }, 380671112244: { phone: ['AB0001', 'AB0002'] } },
    },
  });
  await activity.recordAdminEvents([{ type: 'profile_created', card: NEW_UID, meta: { account: true } }], { actor: NEW_UID, authType: 'app_user' }, deps);
  await activity.recordAdminEvents([{ type: 'profile_created', card: 'AB0001', meta: { account: false } }], { actor: USER, authType: 'app_user' }, deps);
  Object.values(data.adminActivity.events).forEach(event => assert.equal(event.meta.duplicates, undefined));
  sent.telegram.forEach(message => assert.doesNotMatch(message.html, /дубль/i));
});

test('контакти ще не записані — читаються вдруге після паузи', async () => {
  const NEW_UID = 'newAccountUid0000000000003';
  const { deps, data } = makeDeps({ data: { searchId: { 380931234567: { phone: 'TG0007' } } } });
  let slept = 0;
  deps.sleep = async () => {
    slept += 1;
    setPath(data, `profileContacts/${NEW_UID}`, { phone: '0931234567' });
  };
  const result = await activity.findPossibleDuplicateCards(NEW_UID, deps);
  assert.equal(slept, 1);
  assert.deepEqual(result.duplicates.map(item => item.id), ['TG0007']);
});

// 22.12: «ніколи не публікувала» і «сховала до видалення» — різні історії.
test('видалення акаунта: історія публікації — у сповіщенні', () => {
  const describe = after => {
    const [event] = activity.classifyAccountDeletion({ uid: USER, before: null, after: { requestedAt: 1, wasPublished: false, ...after } });
    return activity.describeAccountDeletion(event.meta);
  };
  assert.match(describe({ publication: 'never' }), /Анкету ніколи не публікувала/);
  assert.match(
    describe({ publication: 'hidden', publishedAt: Date.parse('2026-12-10T10:00:00Z'), hiddenAt: Date.parse('2026-12-12T10:00:00Z') }),
    /Анкету публікувала, але сховала до видалення \(опублікована 10\.12, знята 12\.12\)/,
  );
  assert.match(describe({ publication: 'liked' }), /лише вподобаним/);
  assert.match(describe({ publication: 'none30d' }), /раніше — невідомо/);
  assert.match(describe({ publication: 'hacked' }), /не була в публічній стрічці на момент запиту/);
});

test('тижневий звіт: хто не у стрічці — з розбивкою', () => {
  const event = (publication, index) => ({
    type: 'account_deleted', t: NOON - 1000 * (index + 1), actor: `u${index}`, card: `u${index}`,
    meta: { wasPublished: publication === 'feed', ...(publication ? { publication } : {}) },
  });
  const { html } = activity.buildWeeklyReport(['never', 'never', 'hidden', 'feed', ''].map(event), NOON);
  assert.match(html, /Не у публічній стрічці на момент запиту: 4 \(сховали раніше — 1, ніколи не публікували — 2\)/);
});

// 21.12: тижневий звіт зводить причини видалень — що саме виправляти.
test('тижневий звіт: «Чому видаляли акаунти» — причини, швидкі й ті, кого не було в публічній стрічці', () => {
  const events = [
    { type: 'account_deleted', t: NOON - 1000, actor: 'a', card: 'a', meta: { accountAgeSec: 65, wasPublished: false } },
    { type: 'account_deleted', t: NOON - 2000, actor: 'b', card: 'b', meta: { reason: 'privacy', accountAgeSec: 7200, wasPublished: false } },
    { type: 'account_deleted', t: NOON - 3000, actor: 'c', card: 'c', meta: { reason: 'privacy', wasPublished: true } },
    { type: 'account_deleted', t: NOON - 4000, actor: 'd', card: 'd', meta: { reason: 'prefer_not' } },
  ];
  const { html } = activity.buildWeeklyReport(events, NOON);
  assert.match(html, /<b>Чому видаляли акаунти<\/b>: 4/);
  assert.match(html, /• турбується про приватність — 2/);
  assert.match(html, /• причину не вказано — 1/);
  assert.match(html, /• не захотіла вказувати — 1/);
  assert.match(html, /Протягом години після реєстрації: 1/);
  // 22.12: `wasPublished: false` — це і «ніколи не публікувала», і «сховала
  // перед видаленням», тож звіт каже лише про стан на момент запиту.
  assert.match(html, /Не у публічній стрічці на момент запиту: 2/);
  assert.doesNotMatch(html, /не опублікували/);
  assert.doesNotMatch(activity.buildWeeklyReport([], NOON).html, /Чому видаляли/);
});

test('перенесена пропозиція не сповіщає адмінів, а її пізніша правка — так', () => {
  const after = { fields: { city: {} }, transferredAt: 5 };
  assert.deepEqual(activity.classifyDraftWrite({ cardId: 'c1', before: null, after, authType: 'admin' }), []);
  assert.deepEqual(activity.classifyEditsWrite({ cardId: 'c1', before: null, after, authType: 'admin' }), []);
  // Клієнт не сховає свою чернетку, дописавши позначку сам.
  assert.equal(activity.classifyDraftWrite({ cardId: 'c1', before: null, after, authType: 'app_user' }).length, 1);
  assert.equal(activity.classifyEditsWrite({ cardId: 'c1', before: null, after, authType: 'app_user' }).length, 1);
  assert.equal(activity.classifyDraftWrite({ cardId: 'c1', before: after, after: { a: 1 } })[0].type, 'draft_updated');
  assert.equal(activity.classifyEditsWrite({ cardId: 'c1', before: after, after: { a: 1 } }).length, 1);
});
