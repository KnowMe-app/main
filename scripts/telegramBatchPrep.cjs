#!/usr/bin/env node
/*
 * Підготовка партії Telegram-експорту до раннера пропозицій
 * (`npm run intake:proposals`). Замінює одноразові скрипти, які кожна сесія
 * писала заново: зведення чату, зіставлення відправників і звіт.
 *
 *   node scripts/telegramBatchPrep.cjs flatten --export <batch.json> --out <dir> [--bot <id>,…]
 *   node scripts/telegramBatchPrep.cjs match   --out <dir>
 *   node scripts/telegramBatchPrep.cjs report  --log <log.json>
 *
 * flatten — без бази: <dir>/chat.txt (рядки «id дата ↩reply текст», згруповані
 *   за відправником, без бота, службових повідомлень, медіа без тексту й
 *   ігрового шуму) і <dir>/senders.json (відправники + ті, хто лише вступив).
 * match — лише читання, права інспектора (bootstrap раннера): ключі searchId
 *   (display name → @username → idN), що стоїть за кожним id (картка чи
 *   неопублікована чернетка інспектора), оверлей, рішення адміна з історії й
 *   стислий витяг нотатки. Пише <dir>/match.json, <dir>/notes.txt і
 *   <dir>/log.seed.json (cardId чернеток для раннера); друкує одну таблицю.
 * report — таблиця з логу раннера після запису.
 *
 * Правила зіставлення й запису — docs/telegram-chat-intake.md («Batch prep»).
 * Персональні дані — лише у <dir> поза репозиторієм.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_BOT_IDS = ['1232884816']; // «Крокодил» — ігровий бот чату
const JOIN_ACTIONS = new Set(['add_members', 'join_group_by_link', 'join_group_by_request']);
const CARD_FIELDS = [
  'name', 'surname', 'fathersname', 'userRole', 'birth', 'blood', 'maritalStatus', 'csection', 'weight', 'height',
  'ownKids', 'lastDelivery', 'lastCycle', 'experience', 'education', 'profession', 'phone', 'city', 'region', 'country',
];

// ---------- чисті функції (тести: scripts/telegramBatchPrep.test.cjs) ----------

const asList = value => (Array.isArray(value) ? value : (value == null || value === '' ? [] : [value]));

const textOf = text => (Array.isArray(text)
  ? text.map(part => (typeof part === 'string' ? part : part?.text || '')).join('')
  : String(text ?? ''));

/**
 * Поза грою: вигук, смайл чи «дякую» без змісту. Короткі відповіді на кшталт
 * «Я Полтава» чи «Дніпро» — факти, їх лишаємо.
 */
const isNoise = text => {
  const letters = String(text).replace(/[^\p{L}\p{N}]/gu, '');
  return letters.length <= 3 || /^(дякую|спасибі|спасибо|дякуюю|ок|окей|ага|ахах\p{L}*|хаха\p{L}*|аха\p{L}*)$/iu.test(letters);
};

const userNumber = fromId => {
  const match = String(fromId ?? '').match(/^user(\d+)$/);
  return match ? match[1] : '';
};

/**
 * Ігрові вікна: серії з ≥3 повідомлень бота (розрив >30 хв — нова серія),
 * від 5 хв до першого до 10 хв після останнього. Там короткі репліки без
 * цифр — загадки й підказки, а не факти.
 */
const GAME_GAP_MS = 30 * 60000;
const gameWindows = (messages, isBot) => {
  const times = messages.filter(isBot).map(message => Date.parse(message.date)).filter(Number.isFinite).sort((a, b) => a - b);
  const series = [];
  times.forEach(time => {
    const last = series[series.length - 1];
    if (last && time - last[last.length - 1] <= GAME_GAP_MS) last.push(time); else series.push([time]);
  });
  return series.filter(run => run.length >= 3).map(run => [run[0] - 5 * 60000, run[run.length - 1] + 10 * 60000]);
};
const inGame = (windows, date) => {
  const time = Date.parse(date);
  return windows.some(([from, to]) => time >= from && time <= to);
};
const isGameChatter = text => String(text).length < 100 && !/\d/.test(text);

const isBotMessage = (message, botIds) => Boolean(message.via_bot)
  || botIds.has(userNumber(message.from_id))
  || /крокодил|bot$/i.test(String(message.from ?? ''));

const memberIds = members => asList(members)
  .map(member => (typeof member === 'object' ? String(member?.id ?? '') : ''))
  .map(id => id.replace(/^user/, ''))
  .filter(id => /^\d+$/.test(id));

/** Експорт → рядки, відправники й вступи. Бот не стає відправником. */
const flattenExport = (data, { botIds = DEFAULT_BOT_IDS } = {}) => {
  const chat = data?.chats?.[0] || data;
  const bots = new Set(botIds.map(String));
  const chatId = String(chat.id ?? '').replace(/^-100/, '');
  const senders = {};
  const lines = [];
  const joins = [];
  const touch = (id, name, date) => {
    const sender = senders[id] || (senders[id] = { id, names: [], messages: 0, kept: 0, first: date, joined: null });
    if (name && !sender.names.includes(name)) sender.names.push(name);
    return sender;
  };
  const windows = gameWindows(asList(chat.messages), message => message.type !== 'service' && isBotMessage(message, bots));
  asList(chat.messages).forEach(message => {
    const date = String(message.date ?? '').slice(0, 16);
    if (message.type === 'service') {
      if (!JOIN_ACTIONS.has(message.action)) return;
      const by = userNumber(message.actor_id);
      const ids = memberIds(message.members);
      (ids.length ? ids : [by]).filter(Boolean).forEach(id => {
        if (bots.has(id)) return;
        joins.push({ id, date, by, msg: message.id });
        const sender = touch(id, id === by ? message.actor : '', date);
        if (!sender.joined) sender.joined = date;
      });
      return;
    }
    const id = userNumber(message.from_id);
    if (!id || isBotMessage(message, bots)) return;
    const sender = touch(id, message.from, date);
    sender.messages += 1;
    const text = textOf(message.text).replace(/\s*\n\s*/g, ' / ').trim();
    if (!text || isNoise(text) || (inGame(windows, message.date) && isGameChatter(text))) return;
    sender.kept += 1;
    lines.push({ msg: message.id, date, id, reply: message.reply_to_message_id || null, text });
  });
  return { chatId, linkBase: `https://t.me/c/${chatId}/`, senders, lines, joins };
};

/** chat.txt: блок на відправника — один прохід читання на людину. */
const groupBySender = ({ senders, lines }) => Object.values(senders).map(sender => {
  const own = lines.filter(line => line.id === sender.id);
  const head = `## id${sender.id} | ${sender.names.join(' / ') || '(без імені)'} | повідомлень ${sender.messages}, `
    + `змістовних ${own.length}${sender.joined ? ` | вступ ${sender.joined.slice(0, 10)}` : ''}`;
  const body = own.map(line => `${line.msg} ${line.date}${line.reply ? ` ↩${line.reply}` : ''} ${line.text}`);
  return [head, ...(body.length ? body : ['(немає змістовних повідомлень)'])].join('\n');
}).join('\n\n');

const parseUsername = name => (String(name ?? '').match(/@([A-Za-z0-9_]{4,})/) || [])[1] || '';

/** Порядок ключів пошуку: display name, @username, idN. */
const matchKeys = (name, id) => [
  ...(name ? [['name', name]] : []),
  ...(parseUsername(name) ? [['username', parseUsername(name)]] : []),
  ['id', `id${id}`],
];

/** Перший ключ, що дав рівно один id, — ціль; інакше нова чернетка. */
const pickTarget = hits => {
  const single = hits.find(hit => hit.ids.length === 1);
  if (single) return { id: single.ids[0], by: single.kind };
  return { id: null, by: hits.some(hit => hit.ids.length > 1) ? 'ambiguous' : 'none' };
};

/**
 * Значення, які інспектор пропонував картці: досі в оверлеї → pending,
 * немає в оверлеї, але є на картці → accepted, немає ніде → rejected.
 */
const historyDecisions = (history, overlayFields, card, uid) => {
  const out = { pending: [], accepted: [], rejected: [] };
  const seen = new Set();
  Object.values(history || {}).forEach(entry => {
    if ((entry?.actorUid ?? entry?.editorUserId) !== uid || !entry.fieldName) return;
    const field = entry.fieldName;
    const change = entry.change || {};
    [...asList(change.added), ...asList(change.to)].map(String).forEach(value => {
      const key = `${field}=${value}`;
      if (seen.has(key)) return;
      seen.add(key);
      const overlay = overlayFields?.[field];
      const proposed = [...asList(overlay?.added), ...asList(overlay?.to)].map(String);
      if (proposed.includes(value)) out.pending.push(key);
      else if (asList(card?.[field]).map(String).includes(value)) out.accepted.push(key);
      else out.rejected.push(key);
    });
  });
  return out;
};

/** Із нотатки — лише аналітичні рядки «- …» і вже записані telegramId. */
const noteDigest = text => {
  const lines = String(text ?? '').split('\n');
  return {
    telegramIds: [...new Set(lines.flatMap(line => [...line.matchAll(/telegramId: (\d+)/g)].map(match => match[1])))],
    lines: lines.filter(line => line.startsWith('- ')),
  };
};

const compactCard = card => Object.fromEntries(CARD_FIELDS
  .filter(field => card?.[field] != null && card[field] !== '')
  .map(field => [field, card[field]]));

/** Скільки різних лінків `https://t.me/c/...` у поданих списках (картка + оверлей / чернетка). */
const telegramLinkCount = (...lists) => new Set(lists.flatMap(asList).map(String)
  .filter(value => /^https?:\/\/t\.me\/c\/\d+\/\d+/i.test(value.trim()))).size;

const overlaySummary = fields => Object.fromEntries(Object.entries(fields || {}).map(([field, change]) => [
  field,
  field === 'telegram'
    ? asList(change?.added).filter(value => !/^https?:\/\/t\.me\/c\//.test(value))
    : (change?.added ?? change?.to),
]));

const reportRows = log => Object.entries(log || {}).map(([key, entry]) => {
  const fields = entry.added ? Object.entries(entry.added).map(([field, count]) => `${field}+${count}`) : asList(entry.fields);
  return [key, entry.cardId || '—', entry.action, fields.join(', ') || '—',
    [entry.error, entry.noteError, asList(entry.pending).length ? `pending: ${entry.pending.join(',')}` : '']
      .filter(Boolean).join('; ') || ''];
});

const table = (head, rows) => [head, head.map(() => '---'), ...rows]
  .map(row => `| ${row.map(cell => String(cell ?? '').replace(/\|/g, '/')).join(' | ')} |`).join('\n');

// ---------- команди ----------

const runFlatten = ({ export: file, out, bot }) => {
  if (!file || !out) throw new Error('Usage: flatten --export <batch.json> --out <dir> [--bot <id>,…]');
  const botIds = [...DEFAULT_BOT_IDS, ...String(bot || '').split(',').filter(Boolean)];
  const flat = flattenExport(JSON.parse(fs.readFileSync(file, 'utf8')), { botIds });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'chat.txt'), `${groupBySender(flat)}\n`);
  fs.writeFileSync(path.join(out, 'senders.json'), JSON.stringify({
    chatId: flat.chatId, linkBase: flat.linkBase, senders: flat.senders, joins: flat.joins,
    dates: Object.fromEntries(flat.lines.map(line => [line.msg, line.date])),
  }, null, 1));
  const rows = Object.values(flat.senders).map(sender => [`id${sender.id}`, sender.names.join(' / ') || '—',
    sender.messages, sender.kept, sender.joined ? sender.joined.slice(0, 10) : '']);
  console.log(table(['id', 'імʼя', 'повідомлень', 'змістовних', 'вступ'], rows));
  console.log(`chat ${flat.chatId}: ${rows.length} контактів, ${flat.lines.length} рядків → ${path.join(out, 'chat.txt')}`);
};

const runMatch = async ({ out }) => {
  if (!out) throw new Error('Usage: match --out <dir>');
  const { bootstrap, INSPECTOR_UID } = require('./proposalIntake.cjs');
  const ctx = bootstrap();
  const searchKeys = require(path.join(ROOT, 'src/utils/searchKeyUtils'));
  const read = async refPath => (await ctx.adminDbModule.get(ctx.adminDbModule.ref(ctx.db, refPath))).val();
  const { senders } = JSON.parse(fs.readFileSync(path.join(out, 'senders.json'), 'utf8'));
  const targets = {};
  const describe = async id => {
    if (targets[id]) return targets[id];
    const card = await ctx.fetchUserById(id, { includePhotos: false }).catch(() => null);
    if (card) {
      const overlay = await read(`multiData/profileProposals/live/heads/update/${id}/${INSPECTOR_UID}`);
      const history = await read(`${ctx.updateHistoryPath}/${id}`);
      const note = await read(`multiData/comments/${INSPECTOR_UID}/${id}`);
      targets[id] = {
        kind: 'card', card: compactCard(card), telegram: asList(card.telegram),
        links: telegramLinkCount(card.telegram, overlay?.fields?.telegram?.added),
        overlay: overlaySummary(overlay?.fields), decisions: historyDecisions(history, overlay?.fields, card, INSPECTOR_UID),
        note: noteDigest(note?.text),
      };
    } else {
      const draft = await ctx.service.getDraft({ operation: 'create', cardId: id, createdBy: INSPECTOR_UID }).catch(() => null);
      const note = await read(`multiData/comments/${INSPECTOR_UID}/${id}`);
      targets[id] = draft && draft.status !== 'accepted'
        ? { kind: 'draft', data: draft.data, links: telegramLinkCount(draft.data?.telegram), note: noteDigest(note?.text) }
        : { kind: 'unreadable' };
    }
    return targets[id];
  };
  const result = {};
  const seed = {};
  const rows = [];
  for (const sender of Object.values(senders)) {
    const name = sender.names[0] || '';
    const hits = [];
    for (const [kind, value] of matchKeys(name, sender.id)) {
      const key = searchKeys.buildSearchIdValueKey('telegram', value);
      // eslint-disable-next-line no-await-in-loop
      const entry = key ? await read(`searchId/${key}`) : null;
      hits.push({ kind, value, ids: [...new Set(entry ? searchKeys.readSearchIdEntryIds(entry) : [])] });
    }
    const allIds = [...new Set(hits.flatMap(hit => hit.ids))];
    // eslint-disable-next-line no-await-in-loop
    const described = await Promise.all(allIds.map(async id => [id, (await describe(id)).kind]));
    const cards = described.filter(([, kind]) => kind === 'card').map(([id]) => id);
    const drafts = described.filter(([, kind]) => kind === 'draft').map(([id]) => id);
    let action;
    let cardId = null;
    if (cards.length === 1) {
      cardId = cards[0];
      action = drafts.length ? `overlay; дубль-чернетка ${drafts.join(',')}` : 'overlay';
    } else if (cards.length === 0 && drafts.length === 1) {
      action = `draft-extend ${drafts[0]}`;
      seed[`id${sender.id}`] = { cardId: drafts[0] };
    } else {
      const pick = pickTarget(hits);
      action = cards.length > 1 ? `new draft (кілька карток: ${cards.join(',')})` : `new draft (${pick.by})`;
    }
    const by = hits.filter(hit => hit.ids.length).map(hit => hit.kind).join('+') || '—';
    result[`id${sender.id}`] = { name, joined: sender.joined, messages: sender.messages, kept: sender.kept, hits, cardId, action };
    rows.push([`id${sender.id}`, name || '—', cardId || drafts.join(',') || '—', by, action, sender.kept]);
  }
  fs.writeFileSync(path.join(out, 'match.json'), JSON.stringify({ senders: result, targets }, null, 1));
  fs.writeFileSync(path.join(out, 'log.seed.json'), JSON.stringify(seed, null, 1));
  const notes = Object.entries(targets).filter(([, target]) => target.kind !== 'unreadable').map(([id, target]) => [
    `== ${id} (${target.kind})`,
    target.kind === 'card' ? `card ${JSON.stringify(target.card)} tg ${JSON.stringify(target.telegram.filter(value => !/t\.me\/c\//.test(value)))}`
      : `draft ${JSON.stringify(target.data)}`,
    `links ${target.links ?? 0}/10${(target.links ?? 0) >= 10 ? ' — нових t.me/c не додавати' : ''}`,
    target.overlay && Object.keys(target.overlay).length ? `overlay ${JSON.stringify(target.overlay)}` : '',
    target.decisions?.accepted.length ? `accepted ${target.decisions.accepted.join(', ')}` : '',
    target.decisions?.rejected.length ? `REJECTED ${target.decisions.rejected.join(', ')}` : '',
    `note telegramId: ${target.note.telegramIds.join(',') || '—'}`,
    ...target.note.lines,
  ].filter(Boolean).join('\n')).join('\n\n');
  fs.writeFileSync(path.join(out, 'notes.txt'), `${notes}\n`);
  console.log(table(['id', 'імʼя', 'картка/чернетка', 'збіг за', 'дія', 'змістовних'], rows));
  const decided = Object.entries(targets).filter(([, target]) => target.decisions
    && (target.decisions.accepted.length || target.decisions.rejected.length));
  console.log(decided.length
    ? decided.map(([id, target]) => `${id}: прийнято ${target.decisions.accepted.join(', ') || '—'}; відхилено ${target.decisions.rejected.join(', ') || '—'}`).join('\n')
    : 'Адмін нічого з пропозицій інспектора ще не прийняв і не відхилив.');
  console.log(`→ ${path.join(out, 'match.json')}, notes.txt, log.seed.json (${Object.keys(seed).length} чернеток)`);
};

const runReport = ({ log }) => {
  if (!log) throw new Error('Usage: report --log <log.json>');
  const rows = reportRows(JSON.parse(fs.readFileSync(log, 'utf8')));
  console.log(table(['key', 'картка', 'дія', 'поля', 'помилки'], rows));
  const summary = rows.reduce((acc, [, , action]) => ({ ...acc, [action]: (acc[action] || 0) + 1 }), {});
  console.log(JSON.stringify(summary));
};

const main = async () => {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: { export: { type: 'string' }, out: { type: 'string' }, bot: { type: 'string' }, log: { type: 'string' } },
  });
  if (command === 'flatten') return runFlatten(values);
  if (command === 'match') return runMatch(values);
  if (command === 'report') return runReport(values);
  throw new Error('Usage: telegramBatchPrep.cjs flatten|match|report …');
};

if (require.main === module) {
  main().then(() => process.exit(0), error => { console.error('FATAL', error.message); process.exit(1); });
}

module.exports = {
  telegramLinkCount,
  textOf, isNoise, gameWindows, flattenExport, groupBySender, parseUsername, matchKeys, pickTarget,
  historyDecisions, noteDigest, compactCard, overlaySummary, reportRows,
};
