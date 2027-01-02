#!/usr/bin/env node
/*
 * Підготовка партії Telegram-експорту до раннера пропозицій
 * (`npm run intake:proposals`). Замінює одноразові скрипти, які кожна сесія
 * писала заново: зведення чату, зіставлення відправників і звіт.
 *
 *   node scripts/telegramBatchPrep.cjs flatten --export <batch.json> --out <dir> [--bot <id>,…]
 *   node scripts/telegramBatchPrep.cjs match   --out <dir> [--quiet] [--log <log.json>]
 *   node scripts/telegramBatchPrep.cjs view    --out <dir> --part K [--size 15] | --ids idA,idB [--all] [--facts]
 *   node scripts/telegramBatchPrep.cjs add     --out <dir> --part K [--size 15] < spec
 *   node scripts/telegramBatchPrep.cjs verify  --out <dir>
 *   node scripts/telegramBatchPrep.cjs stats   --out <dir>
 *   node scripts/telegramBatchPrep.cjs eval    --out <dir> --gold <gold.json>
 *   node scripts/telegramBatchPrep.cjs notes   --out <dir> [--ids A,B] [--width 200]
 *   node scripts/telegramBatchPrep.cjs report  --log <log.json> [--brief]
 *   node scripts/telegramBatchPrep.cjs due     --at <YYYY-MM-DD> --weeks N | --transfer <YYYY-MM-DD>
 *   node scripts/telegramBatchPrep.cjs phone   <номер або назва> […]
 *
 * flatten — без бази: <dir>/chat.txt (основа лінка вгорі; рядки «id дата ↩reply текст», згруповані
 *   за відправником, без бота, службових повідомлень, медіа без тексту й
 *   ігрового шуму; пересланий текст із префіксом «↪переслано від …:») і
 *   <dir>/senders.json (відправники + ті, хто лише вступив).
 * match — лише читання, права інспектора (bootstrap раннера): ключі searchId
 *   (display name → @username → idN), що стоїть за кожним id (картка чи
 *   неопублікована чернетка інспектора), оверлей, рішення адміна з історії й
 *   стислий витяг нотатки. Пише <dir>/match.json, <dir>/notes.txt і
 *   <dir>/log.seed.json (cardId чернеток для раннера); друкує одну таблицю.
 *   Пріоритет ключів: idN і @username → імʼя; збіги за іменем понад
 *   NAME_DESCRIBE_LIMIT не розкриваються (лише кількість).
 * notes — блоки notes.txt лише для вказаних цілей, рядки обрізані.
 * view / add / stats — послідовні частини партії (scripts/telegramBatchParts.cjs).
 * verify — після запису: повторний match у <dir>/verify, лише idN без цілі.
 * due — очікувана дата пологів: `--at <дата> --weeks N [--days D]` (термін на
 *   дату повідомлення) або `--transfer <дата> [--embryo-day 5]` (від переносу).
 * report — таблиця з логу раннера після запису.
 * phone — лише читання, права інспектора: сторонній контакт (клініка,
 *   агенція, куратор, номер з оголошення) у searchId за всіма написаннями
 *   номера (українські варіанти — лише для українського) або назви (name,
 *   telegram, з «УК СМ» і без), лише збіги в цих полях; друкує
 *   лише id карток/чернеток і поле збігу. Одна → пропозиція на неї, жодної →
 *   окрема чернетка.
 *
 * Правила зіставлення й запису — docs/telegram-chat-intake.md («Batch prep»).
 * Персональні дані — лише у <dir> поза репозиторієм.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const parts = require('./telegramBatchParts.cjs');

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
/**
 * Відповідь на репліку — не шум, навіть коротка: «Два», «Так», «Ні», «Є» на
 * запитання — факт. Шум серед відповідей — лише подяка, сміх і смайли.
 */
const isReplyNoise = text => {
  const letters = String(text).replace(/[^\p{L}\p{N}]/gu, '');
  return !letters || /^(дякую|дякуюю|спасибі|спасибо|ахах\p{L}*|хаха\p{L}*|аха\p{L}*|хех\p{L}*)$/iu.test(letters);
};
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
const ANSWER_GAP_MS = 10 * 60000;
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
/**
 * Контакт у тексті: @username, посилання t.me, телефон, месенджер. Такі рядки
 * ніколи не відсіюються як шум чи гра — контактні дані не губимо.
 */
const CONTACT_RE = /@[A-Za-z0-9_]{4,}|t\.me\/|tg:\/\/|\+?\d[\d\s().-]{8,}\d|viber|вайбер|whats\s?app|ватсап|instagram|інстаграм|инстаграм/i;
const hasContact = text => CONTACT_RE.test(String(text ?? ''));
/** Вагітність, перенос, ХГЧ — підказка рахувати очікувані пологи (lastDelivery). */
const PREGNANCY_RE = /\d+\s*(тиж|тижн|т\.|нед|недел|week)|дпп|хг[чл]|hcg|вагітн|беремен|перенос|підсад|подсад|скринінг|скрининг|серцебит|сердц|до пологів|до родов/i;
/** Вік чи народження дитини — підказка для lastDelivery / ownKids. */
const CHILD_RE = /(дитин|дитя|сину|синові|сина|син |доньц|доньк|доці|малому|малій|малої|ребен|ребён|сыну|дочк|дочер|малый|малой)[^.!?]{0,25}\d|\d+\s*(рок|рік|лет|год|міс|мес)[^.!?]{0,15}(дитин|сину|доньц|малому|малій|ребен|сыну|дочк)|народила|родила/i;
/**
 * Втрата чи невдалий перенос — підказка записати подію `loss` / `transfer` з
 * результатом у рядок-джерело нотатки (репродуктивна історія кандидатки).
 */
const LOSS_RE = /викид[ен]|выкидыш|завмер|замер[лш]|біохім|биохим|позаматк|внематоч|невдал\S*\s+(перенос|підсад|спроб|протокол)|неудачн\S*\s+(перенос|подсад|попыт|протокол)|не\s+прижи|не\s+приж[иы]в|выскабл|вишкріб/i;
/** Ускладнення вагітності, пологів чи стимуляції — подія `complication`. */
const COMPLICATION_RE = /ускладн|осложн|прееклам|преэклам|гестоз|кровотеч|гсд|гестаційн\S*\s+діаб|гестационн\S*\s+диаб|передчасн\S*\s+полог|преждевремен\S*\s+род|гіперстимул|гиперстимул|сгя|відшаров|отслойк|істміко|истмико|серкляж|пессар/i;
/**
 * Вкладення, яке треба відкрити й прочитати: фото (і зображення чи PDF, надіслані
 * файлом). На них аналізи з прізвищем, роком народження й результатом, УЗД,
 * скриншоти — без цього рядка фото без підпису зникало ще до читання. Стікери
 * не рахуємо; `не вивантажено` — фото було, але файлу в експорті немає.
 */
const ATTACHMENT_RE = /\[(?:фото|файл) [^\]]*\]/g;
/** Шлях лише всередині теки експорту й лише зображення чи PDF: його відкриває той, хто читає партію. */
const isExportPath = source => {
  const value = String(source);
  return !/^([/\\~]|[a-z]+:)/i.test(value) && !value.split(/[/\\]/).includes('..') && !/[\]\r\n]/.test(value)
    && /\.(jpe?g|png|webp|gif|bmp|heic|heif|tiff?|pdf)$/i.test(value);
};
/** Текст із чату не може вдавати вкладення: «[фото …]», яке написала людина, втрачає дужку. */
const plainText = text => String(text).replace(/\[(?=\s*(?:фото|файл)\s)/gi, '(');
const attachmentText = message => {
  if (!message || message.media_type === 'sticker') return '';
  const isFile = !message.photo && /^(image\/|application\/pdf)/i.test(String(message.mime_type ?? ''));
  const source = message.photo || (isFile ? message.file : '');
  if (!source && message.media_type !== 'photo') return '';
  const kind = isFile ? 'файл' : 'фото';
  // Telegram Desktop пише замість шляху «(File not included…)» — це теж не шлях.
  const missing = !source || !isExportPath(source) || (message.photo_status && message.photo_status !== 'saved');
  return `[${kind} ${missing ? 'не вивантажено' : source}]`;
};
/** Підказки рахуємо без шляху до файлу: довгі числа в ньому схожі на телефон. */
const lineFlags = line => {
  const text = line.replace(ATTACHMENT_RE, '');
  return [
    hasContact(text) ? '⚑контакт' : '',
    PREGNANCY_RE.test(text) ? '⚑вагітність' : '',
    LOSS_RE.test(text) ? '⚑втрата' : '',
    COMPLICATION_RE.test(text) ? '⚑ускладнення' : '',
    CHILD_RE.test(text) ? '⚑діти' : '',
    text !== line ? '⚑фото' : '',
  ].filter(Boolean);
};
/**
 * Переслане повідомлення — чужий текст (анкета, оголошення агенції), а не факти
 * про того, хто переслав: рядок отримує префікс з автором оригіналу.
 * Прихований автор у експорті — `forwarded_from: null`.
 */
const forwardedPrefix = message => (
  Object.prototype.hasOwnProperty.call(message || {}, 'forwarded_from')
    ? `↪переслано від ${plainText(String(message.forwarded_from ?? '').trim()) || 'прихованого автора'}:`
    : ''
);
const withForward = (message, text) => [forwardedPrefix(message), text].filter(Boolean).join(' ');
const isGameChatter = text => String(text).length < 100 && !/\d/.test(text) && !hasContact(text);

/** Контакт-картка з експорту (`contact_information`) → текст, щоб телефон не загубився. */
const contactText = message => {
  // Картка-контакт: у різних версіях експорту поля або в `contact_information`,
  // або прямо в повідомленні (`media_type: 'contact'`, first_name/phone_number).
  const info = message?.contact_information
    || (message?.media_type === 'contact' ? message : null);
  if (!info) return '';
  const name = [info.first_name, info.last_name].filter(Boolean).join(' ').trim();
  const phone = String(info.phone_number || '').trim();
  return phone || name ? `[контакт: ${[name, phone].filter(Boolean).join(', ')}]` : '';
};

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
  const groupLines = [];
  const joins = [];
  const touch = (id, name, date, username = '') => {
    const sender = senders[id] || (senders[id] = { id, names: [], messages: 0, kept: 0, first: date, joined: null });
    if (name && !sender.names.includes(name)) sender.names.push(name);
    // @username з експорту (`from_username`) — точний ключ і контакт, а не лише те, що вписано в імʼя.
    if (username && !sender.username) sender.username = String(username).replace(/^@/, '');
    return sender;
  };
  const windows = gameWindows(asList(chat.messages), message => message.type !== 'service' && isBotMessage(message, bots));
  let lastMessage = null;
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
    if (!id) {
      // Пости від імені групи/каналу: відправника немає, але контакт з оголошення не губимо.
      // Фото без відправника (пост адміна) часто несе контакти лише на картинці:
      // такий рядок теж лишаємо, з шляхом до фото — його читають і застосовують правило контактів.
      const photo = attachmentText(message);
      const text = [photo, plainText([textOf(message.text).replace(/\s*\n\s*/g, ' / ').trim(), contactText(message)].filter(Boolean).join(' '))].filter(Boolean).join(' ');
      if (text && (photo || hasContact(text)) && !isBotMessage(message, bots)) {
        groupLines.push({ msg: message.id, date, id: '', reply: message.reply_to_message_id || null, text: withForward(message, text) });
      }
      return;
    }
    if (isBotMessage(message, bots)) return;
    const previous = lastMessage;
    lastMessage = { id, text: textOf(message.text), time: Date.parse(message.date) };
    const sender = touch(id, message.from, date, message.from_username);
    sender.messages += 1;
    const caption = plainText([textOf(message.text).replace(/\s*\n\s*/g, ' / ').trim(), contactText(message)]
      .filter(Boolean).join(' '));
    // Фото лишаємо завжди, навіть без підпису чи з вигуком: факт може бути лише на ньому.
    const photo = attachmentText(message);
    const text = [photo, caption].filter(Boolean).join(' ');
    // Коротка відповідь без ↩ одразу після чужого запитання (≤10 хв) — теж відповідь.
    const answers = message.reply_to_message_id || (previous && previous.id !== id
      && previous.text.includes('?') && Date.parse(message.date) - previous.time <= ANSWER_GAP_MS);
    const noise = answers ? isReplyNoise(caption) : isNoise(caption);
    if (!photo && (!caption || (!hasContact(caption) && noise) || (inGame(windows, message.date) && isGameChatter(caption)))) return;
    sender.kept += 1;
    lines.push({ msg: message.id, date, id, reply: message.reply_to_message_id || null, text: withForward(message, text) });
  });
  return { chatId, linkBase: `https://t.me/c/${chatId}/`, senders, lines, groupLines, joins };
};

const formatLine = line => {
  const flags = lineFlags(line.text);
  return `${line.msg} ${line.date}${line.reply ? ` ↩${line.reply}` : ''} ${line.text}${flags.length ? ` ${flags.join(' ')}` : ''}`;
};

/**
 * chat.txt: блок на відправника — один прохід читання на людину; наприкінці —
 * пости від імені групи з контактами (сторонні контакти: клініки, агенції).
 */
const groupBySender = ({ senders, lines, groupLines = [] }) => [...Object.values(senders).map(sender => {
  const own = lines.filter(line => line.id === sender.id);
  const head = `## id${sender.id} | ${sender.names.join(' / ') || '(без імені)'} | повідомлень ${sender.messages}, `
    + `змістовних ${own.length}${sender.joined ? ` | вступ ${sender.joined.slice(0, 10)}` : ''}`;
  const body = own.map(formatLine);
  return [head, ...(body.length ? body : ['(немає змістовних повідомлень)'])].join('\n');
}), ...(groupLines.length
  ? [['## група (без відправника) | повідомлення з контактами й фото (контакти можуть бути на фото)', ...groupLines.map(formatLine)].join('\n')]
  : [])].join('\n\n');

/** Заголовок chat.txt: основа лінка один раз, а не в кожному рядку. */
const chatHeader = ({ linkBase }) => `# лінк повідомлення: ${linkBase}<id> (id — перше число рядка)`;

const parseUsername = name => (String(name ?? '').match(/@([A-Za-z0-9_]{4,})/) || [])[1] || '';

/** Порядок ключів пошуку: display name, @username (з експорту або з імені), idN. */
const matchKeys = (name, id, username = '') => {
  const login = username || parseUsername(name);
  return [
    ...(name ? [['name', name]] : []),
    ...(login ? [['username', login]] : []),
    ['id', `id${id}`],
  ];
};

/** Перший ключ, що дав рівно один id, — ціль; інакше нова чернетка. */
const pickTarget = hits => {
  const single = hits.find(hit => hit.ids.length === 1);
  if (single) return { id: single.ids[0], by: single.kind };
  return { id: null, by: hits.some(hit => hit.ids.length > 1) ? 'ambiguous' : 'none' };
};

/** «поле=значення» стисло: відхилені/прийняті лінки t.me/c — лише кількістю. */
const compactDecisions = values => {
  const links = values.filter(value => /t\.me\/c\//.test(value)).length;
  const rest = values.filter(value => !/t\.me\/c\//.test(value));
  return [...rest, ...(links ? [`telegram: ${links} лінк(и) t.me/c`] : [])].join(', ') || '—';
};

/**
 * Скільки літер лишається в імені без службових префіксів («УК СМ», «КМСД»…),
 * @username, дат і емодзі. 1–2 літери — не ідентифікація.
 */
const nameLetters = name => String(name ?? '')
  .replace(/@[A-Za-z0-9_]+/g, '')
  .replace(/^\s*(УК\s*СМ|КМСД|КМД|КМ)(?=\s|$)/iu, '')
  .replace(/[^\p{L}]/gu, '').length;
const WEAK_NAME_LETTERS = 2;
/**
 * Мітка контакту ідентифікує людину лише тоді, коли в ній є дата збереження
 * («УК СМ Оля 12.05.2025») або щонайменше два слова імені («Оля Коваль»).
 * Одне імʼя без дати («УК СМ Наталя») збігається з чужими картками.
 */
const strongNameLabel = name => {
  const value = String(name ?? '');
  if (/\d{1,2}\.\d{1,2}\.\d{2,4}/.test(value)) return true;
  const words = value.replace(/@[A-Za-z0-9_]+/g, ' ')
    .replace(/^\s*(УК\s*СМ|КМСД|КМД|КМ)(?=\s|$)/iu, ' ')
    .split(/[^\p{L}'ʼ’-]+/u).filter(word => (word.match(/\p{L}/gu) || []).length >= 2);
  return words.length >= 2;
};

/** Збіги за іменем понад цю кількість не розкриваємо: це не ідентифікація, лише шум і токени. */
const NAME_DESCRIBE_LIMIT = 3;

/** Які id варто розкривати (картка чи чернетка): усі за id/@username, за іменем — лише кілька. */
const idsToDescribe = hits => [...new Set(hits
  .filter(hit => hit.kind !== 'name' || hit.ids.length <= NAME_DESCRIBE_LIMIT)
  .flatMap(hit => hit.ids))];

/**
 * Ціль відправника. Пріоритет: idN і @username (точні ключі) → імʼя.
 * Одна картка за точним ключем → overlay; інакше одна чернетка за точним
 * ключем → draft-extend (картка лише за іменем — `nameCandidates`, перевірити);
 * інакше одна картка за іменем → overlay, але не за іменем з 1–2 літер
 * (тоді нова чернетка); інакше одна чернетка за іменем → draft-extend;
 * інакше нова чернетка. Інші чернетки поруч з карткою — дублі.
 * `kinds`: id → 'card' | 'draft' | 'unreadable'.
 */
const decideTarget = (hits, kinds) => {
  const of = (filter, kind) => [...new Set(hits.filter(filter).flatMap(hit => hit.ids))]
    .filter(id => kinds[id] === kind);
  const strong = hit => hit.kind !== 'name';
  const byName = hit => hit.kind === 'name' && hit.ids.length <= NAME_DESCRIBE_LIMIT;
  const strongCards = of(strong, 'card');
  const strongDrafts = of(strong, 'draft');
  const nameCards = of(byName, 'card');
  const nameDrafts = of(byName, 'draft');
  const nameCount = hits.find(hit => hit.kind === 'name')?.ids.length || 0;
  const drafts = [...new Set([...strongDrafts, ...nameDrafts])];
  const nameValue = hits.find(hit => hit.kind === 'name')?.value;
  if (strongCards.length === 1) {
    return { action: 'overlay', cardId: strongCards[0], duplicates: drafts, by: 'exact' };
  }
  // Дубль (кілька карток за точним ключем): нової чернетки не створюємо.
  // Є чернетка інспектора за точним ключем — дописуємо її; немає — оверлей на
  // першу з карток дубля, решта названа в дії «перевірити».
  if (strongCards.length > 1) {
    if (strongDrafts.length) {
      return { action: 'draft-extend', draftId: strongDrafts[0], by: 'exact', duplicateCards: strongCards };
    }
    return {
      action: 'overlay', cardId: strongCards[0], duplicates: drafts, by: 'exact', duplicateCards: strongCards.slice(1),
    };
  }
  if (strongDrafts.length === 1) {
    return {
      action: 'draft-extend', draftId: strongDrafts[0], by: 'exact',
      ...(nameCards.length ? { nameCandidates: nameCards } : {}),
    };
  }
  if (nameCards.length === 1) {
    if (nameValue != null && nameLetters(nameValue) <= WEAK_NAME_LETTERS) {
      return { action: 'new', reason: `лише ${nameLetters(nameValue)} літер(и) імені; кандидат ${nameCards[0]} — перевірити`, nameCandidates: nameCards };
    }
    if (nameValue != null && !strongNameLabel(nameValue)) {
      if (nameDrafts.length === 1) return { action: 'draft-extend', draftId: nameDrafts[0], by: 'name', nameCandidates: nameCards };
      return { action: 'new', reason: `лише одне імʼя без дати; кандидат ${nameCards[0]} — перевірити`, nameCandidates: nameCards };
    }
    return { action: 'overlay', cardId: nameCards[0], duplicates: drafts, by: 'name' };
  }
  if (!nameCards.length && nameDrafts.length === 1 && !strongDrafts.length) {
    return { action: 'draft-extend', draftId: nameDrafts[0], by: 'name' };
  }
  if (nameCount > 1) return { action: 'new', reason: `кілька карток за іменем: ${nameCount}` };
  return { action: 'new', reason: 'none' };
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
const REPRO_SOURCE_KEYS = new Set(['transfer', 'pregnancy', 'loss', 'delivery', 'complication', 'stimulation', 'opu', 'program']);
/**
 * Рядок-джерело репродуктивної події → «дата ключ атрибути» без цитати й
 * лінка: щоб звіряти attempt / outcome з попередніми партіями за кілька токенів.
 */
const compactSourceLine = line => {
  const match = String(line).match(/^(\d\d\.\d\d\.\d{4}) \| \S+ \| ([a-z]+)(#\d+)? \| «.*» ?(?:\| (.*))?$/);
  if (!match || !REPRO_SOURCE_KEYS.has(match[2])) return null;
  return [match[1], match[2], match[4] || ''].join(' ').trim();
};
const noteDigest = text => {
  const lines = String(text ?? '').split('\n');
  return {
    telegramIds: [...new Set(lines.flatMap(line => [...line.matchAll(/telegramId: (\d+)/g)].map(match => match[1])))],
    lines: lines.filter(line => line.startsWith('- ')),
    events: lines.map(compactSourceLine).filter(Boolean),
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
  fs.writeFileSync(path.join(out, 'chat.txt'), `${chatHeader(flat)}\n\n${groupBySender(flat)}\n`);
  fs.writeFileSync(path.join(out, 'senders.json'), JSON.stringify({
    batch: path.basename(file).replace(/\.json$/i, ''), chatId: flat.chatId, linkBase: flat.linkBase, senders: flat.senders, joins: flat.joins,
    dates: Object.fromEntries(flat.lines.map(line => [line.msg, line.date])),
  }, null, 1));
  const rows = Object.values(flat.senders).map(sender => [`id${sender.id}`, sender.names.join(' / ') || '—',
    sender.messages, sender.kept, sender.joined ? sender.joined.slice(0, 10) : '']);
  console.log(table(['id', 'імʼя', 'повідомлень', 'змістовних', 'вступ'], rows));
  console.log(`chat ${flat.chatId}: ${rows.length} контактів, ${flat.lines.length} рядків → ${path.join(out, 'chat.txt')}`);
};

/**
 * log.seed.json → лог раннера: лише ключі, яких у лозі ще немає (cardId
 * чернеток, щоб раннер розширював їх, а не створював дублікати).
 */
const mergeSeed = (log, seed) => {
  const merged = { ...(log || {}) };
  let added = 0;
  Object.entries(seed || {}).forEach(([key, entry]) => {
    if (merged[key]) return;
    merged[key] = entry;
    added += 1;
  });
  return { merged, added };
};

/** Лише вступ без повідомлень і без цілі — не записуємо (див. match). */
const onlyJoined = sender => !sender?.messages && !sender?.cardId
  && !/^draft-extend /.test(String(sender?.action || ''));

/** Чи стоїть idN на картці/чернетці (searchId за ключем idN знаходить ціль). */
const missingIds = senders => Object.entries(senders || {})
  .filter(([, sender]) => !onlyJoined(sender))
  .filter(([key, sender]) => !(sender.hits || []).some(hit => hit.kind === 'id' && hit.value === key && hit.ids?.length))
  .map(([key]) => key);

/** Тихий режим: лише рядки, що потребують уваги (не просте overlay / draft-extend). */
const needsAttention = action => !/^(overlay|draft-extend \S+)$/.test(String(action || ''));

const runMatch = async ({ out, quiet, log, into }) => {
  if (!out) throw new Error('Usage: match --out <dir> [--quiet] [--log <log.json>]');
  const dest = into || out;
  fs.mkdirSync(dest, { recursive: true });
  const { bootstrap, INSPECTOR_UID, inspectorNotePath } = require('./proposalIntake.cjs');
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
      const note = await read(inspectorNotePath(id));
      targets[id] = {
        kind: 'card', card: compactCard(card), telegram: asList(card.telegram),
        links: telegramLinkCount(card.telegram, overlay?.fields?.telegram?.added),
        overlay: overlaySummary(overlay?.fields), decisions: historyDecisions(history, overlay?.fields, card, INSPECTOR_UID),
        note: noteDigest(note?.text),
      };
    } else {
      const draft = await ctx.service.getDraft({ operation: 'create', cardId: id, createdBy: INSPECTOR_UID }).catch(() => null);
      const note = await read(inspectorNotePath(id));
      targets[id] = draft && draft.status !== 'accepted'
        ? { kind: 'draft', data: draft.data, links: telegramLinkCount(draft.data?.telegram), note: noteDigest(note?.text) }
        : { kind: 'unreadable' };
    }
    return targets[id];
  };
  const result = {};
  const seed = {};
  const used = new Set();
  const rows = [];
  for (const sender of Object.values(senders)) {
    const name = sender.names[0] || '';
    const hits = [];
    for (const [kind, value] of matchKeys(name, sender.id, sender.username)) {
      const key = searchKeys.buildSearchIdValueKey('telegram', value);
      // eslint-disable-next-line no-await-in-loop
      const entry = key ? await read(`searchId/${key}`) : null;
      hits.push({ kind, value, ids: [...new Set(entry ? searchKeys.readSearchIdEntryIds(entry) : [])] });
    }
    // eslint-disable-next-line no-await-in-loop
    const described = await Promise.all(idsToDescribe(hits).map(async id => [id, (await describe(id)).kind]));
    const decision = decideTarget(hits, Object.fromEntries(described));
    let action;
    let cardId = null;
    if (decision.action === 'overlay') {
      cardId = decision.cardId;
      decision.duplicates.forEach(id => used.add(id));
      action = decision.duplicates.length ? `overlay; дубль-чернетка ${decision.duplicates.join(',')}` : 'overlay';
      if (decision.by === 'name') action += ' (лише за іменем — перевірити)';
      if (decision.duplicateCards?.length) {
        decision.duplicateCards.forEach(id => used.add(id));
        action += `; дубль-картки ${decision.duplicateCards.join(',')} — перевірити`;
      }
    } else if (decision.action === 'draft-extend') {
      action = `draft-extend ${decision.draftId}`;
      if (decision.nameCandidates) action += ` (за іменем ще картка ${decision.nameCandidates.join(',')} — не ціль, перевірити)`;
      if (decision.duplicateCards) {
        decision.duplicateCards.forEach(id => used.add(id));
        action += ` (дубль-картки ${decision.duplicateCards.join(',')} — не ціль, перевірити)`;
      }
      seed[`id${sender.id}`] = { cardId: decision.draftId };
    } else if (!sender.messages) {
      // Лише вступ до чату без жодного повідомлення — ще не кандидатка: нову
      // чернетку не створюємо, idN дописуємо лише на вже наявну ціль.
      action = 'skip (лише вступ, без цілі)';
    } else {
      action = `new draft (${decision.reason})`;
    }
    const targetId = cardId || decision.draftId;
    if (targetId) used.add(targetId);
    const compactHits = hits.map(hit => (hit.ids.length > NAME_DESCRIBE_LIMIT
      ? { kind: hit.kind, value: hit.value, count: hit.ids.length } : hit));
    const by = hits.filter(hit => hit.ids.length).map(hit => `${hit.kind}${hit.ids.length > 1 ? `×${hit.ids.length}` : ''}`).join('+') || '—';
    result[`id${sender.id}`] = {
      name, username: sender.username || parseUsername(name) || undefined, joined: sender.joined, messages: sender.messages, kept: sender.kept, hits: compactHits, cardId, action,
    };
    rows.push([`id${sender.id}`, name || '—', targetId || '—', by, action, sender.kept,
      sender.joined ? sender.joined.slice(0, 10) : '']);
  }
  // У notes.txt — лише цілі цієї партії та їхні дублі, а не всі кандидати за іменем.
  Object.keys(targets).forEach(id => { if (!used.has(id)) delete targets[id]; });
  fs.writeFileSync(path.join(dest, 'match.json'), JSON.stringify({ senders: result, targets }, null, 1));
  fs.writeFileSync(path.join(dest, 'log.seed.json'), JSON.stringify(seed, null, 1));
  if (into) return result;
  if (log) {
    const { merged, added } = mergeSeed(fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : {}, seed);
    fs.writeFileSync(log, JSON.stringify(merged, null, 1));
    console.log(`log: +${added} cardId чернеток з log.seed.json`);
  }
  const notes = Object.entries(targets).filter(([, target]) => target.kind !== 'unreadable').map(([id, target]) => [
    `== ${id} (${target.kind})`,
    target.kind === 'card' ? `card ${JSON.stringify(target.card)} tg ${JSON.stringify(target.telegram.filter(value => !/t\.me\/c\//.test(value)))}`
      : `draft ${JSON.stringify(target.data)}`,
    `links ${target.links ?? 0}/10${(target.links ?? 0) >= 10 ? ' — нових t.me/c не додавати' : ''}`,
    target.overlay && Object.keys(target.overlay).length ? `overlay ${JSON.stringify(target.overlay)}` : '',
    target.decisions?.accepted.length ? `accepted ${compactDecisions(target.decisions.accepted)}` : '',
    target.decisions?.rejected.length ? `REJECTED ${compactDecisions(target.decisions.rejected)}` : '',
    `note telegramId: ${target.note.telegramIds.join(',') || '—'}`,
    ...target.note.lines,
  ].filter(Boolean).join('\n')).join('\n\n');
  fs.writeFileSync(path.join(out, 'notes.txt'), `${notes}\n`);
  const shownRows = quiet ? rows.filter(row => needsAttention(row[4])) : rows;
  if (shownRows.length) console.log(table(['id', 'імʼя', 'картка/чернетка', 'збіг за', 'дія', 'змістовних', 'вступ'], shownRows));
  if (quiet) {
    const counts = rows.reduce((acc, row) => {
      const kind = String(row[4]).split(/[ ;(]/)[0];
      return { ...acc, [kind]: (acc[kind] || 0) + 1 };
    }, {});
    console.log(`${rows.length} контактів: ${JSON.stringify(counts)}; вище — лише ті, що потребують уваги`);
  }
  const decided = Object.entries(targets).filter(([, target]) => target.decisions
    && (target.decisions.accepted.length || target.decisions.rejected.length));
  if (!quiet) console.log(decided.length
    ? decided.map(([id, target]) => `${id}: прийнято ${compactDecisions(target.decisions.accepted)}; відхилено ${compactDecisions(target.decisions.rejected)}`).join('\n')
    : 'Адмін нічого з пропозицій інспектора ще не прийняв і не відхилив.');
  console.log(`→ ${path.join(out, 'match.json')}, notes.txt, log.seed.json (${Object.keys(seed).length} чернеток)`);
};

/**
 * Очікувана дата пологів (40 тиж. від ОМ): за терміном на дату повідомлення
 * або від переносу (ембріон N-го дня → термін на перенос 2 тиж. + N днів).
 * Повертає YYYY-MM-DD або '' для неповних даних.
 */
const DAY_MS = 86400000;
const estimateDue = ({ at, weeks, days = 0, transfer, embryoDay = 5 } = {}) => {
  const base = Date.parse(`${transfer || at}T00:00:00Z`);
  if (!Number.isFinite(base)) return '';
  let gestation;
  if (transfer) gestation = 14 + Number(embryoDay);
  else if (weeks != null && weeks !== '') gestation = Number(weeks) * 7 + Number(days || 0);
  else return '';
  if (!Number.isFinite(gestation)) return '';
  return new Date(base + (280 - gestation) * DAY_MS).toISOString().slice(0, 10);
};

const runDue = ({ at, weeks, days, transfer, 'embryo-day': embryoDay }) => {
  const iso = estimateDue({ at, weeks, days, transfer, embryoDay: embryoDay ?? 5 });
  if (!iso) throw new Error('Usage: due --at <YYYY-MM-DD> --weeks N [--days D] | --transfer <YYYY-MM-DD> [--embryo-day 5]');
  console.log(`${iso} (${iso.split('-').reverse().join('.')})`);
};

/** Блоки notes.txt лише для потрібних цілей, рядки обрізані: читати нотатки без зайвих токенів. */
const notesBlocks = (text, ids, width = 200) => text.split('\n\n')
  .filter(block => !ids.length || ids.some(id => block.startsWith(`== ${id} (`)))
  .map(block => block.split('\n').map(line => (line.length > width ? `${line.slice(0, width)}…` : line)).join('\n'))
  .join('\n\n');

const runNotes = ({ out, ids, width }) => {
  if (!out) throw new Error('Usage: notes --out <dir> [--ids A,B] [--width 200]');
  const list = (ids || '').split(',').map(id => id.trim()).filter(Boolean);
  console.log(notesBlocks(fs.readFileSync(path.join(out, 'notes.txt'), 'utf8'), list, Number(width) || 200));
};

// Усі написання стороннього номера, якими його могли зберегти чи шукати.
// Українські варіанти (380…, +380…, 0…) — лише для українського номера:
// іноземний з них не синтезується, інакше чужий номер «знайшов» би
// українську картку з тими ж дев'ятьма цифрами.
const phoneSearchVariants = raw => {
  const value = String(raw ?? '').trim();
  const digits = value.replace(/\D/g, '');
  if (digits.length < 9) return value ? [value] : [];
  const ukrainian = digits.startsWith('380') ? digits.slice(3)
    : (digits.length === 10 && digits.startsWith('0') ? digits.slice(1) : (digits.length === 9 ? digits : ''));
  if (ukrainian.length !== 9) return [...new Set([value, digits, `+${digits}`])];
  return [...new Set([value, digits, `380${ukrainian}`, `+380${ukrainian}`, `0${ukrainian}`])];
};

// Назва — у полях, що є в індексі searchId (agencyName там немає).
const CONTACT_NAME_FIELDS = ['name', 'telegram'];

const runPhone = async values => {
  if (!values.length) throw new Error('Usage: phone <номер або назва> […]');
  const { bootstrap } = require('./proposalIntake.cjs');
  const ctx = bootstrap();
  const searchKeys = require(path.join(ROOT, 'src/utils/searchKeyUtils'));
  const read = async refPath => (await ctx.adminDbModule.get(ctx.adminDbModule.ref(ctx.db, refPath))).val();
  const rows = [];
  for (const raw of values) {
    const isPhone = searchKeys.looksLikePhoneSearchInput(raw);
    const name = String(raw).trim();
    const spellings = isPhone ? phoneSearchVariants(raw)
      : [...new Set([name, name.replace(/^УК СМ\s+/i, ''), `УК СМ ${name.replace(/^УК СМ\s+/i, '')}`])];
    const fields = isPhone ? ['phone'] : CONTACT_NAME_FIELDS;
    // Ключі — лише через buildSearchIdValueKey: він нормалізує й кодує
    // значення так само, як запис індексу (крапка в назві не ламає шлях).
    const keys = new Set();
    spellings.forEach(spelling => fields.forEach(field => {
      const key = searchKeys.buildSearchIdValueKey(field, spelling);
      if (key) keys.add(key);
    }));
    const found = {};
    for (const key of keys) {
      // eslint-disable-next-line no-await-in-loop
      const entry = await read(`searchId/${key}`);
      // Ключ спільний для всіх полів: беремо лише збіги в полях контакту.
      (entry ? searchKeys.readSearchIdEntryMatches(entry, fields) : [])
        .forEach(({ id, field }) => { found[id] = [...new Set([...(found[id] || []), field || '?'])]; });
    }
    const ids = Object.keys(found);
    rows.push([raw, keys.size, ids.map(id => `${id} (${found[id].join(',')})`).join('; ') || '—',
      ids.length === 1 ? 'пропозиція на картку' : (ids.length ? 'кілька — перевірити' : 'нова чернетка')]);
  }
  console.log(table(['запит', 'ключів', 'знайдено', 'дія'], rows));
};

/** Після запису: повторний match у <dir>/verify, друкує лише idN без картки/чернетки. */
const runVerify = async ({ out }) => {
  if (!out) throw new Error('Usage: verify --out <dir>');
  const result = await runMatch({ out, into: path.join(out, 'verify') });
  const missing = missingIds(result);
  const skipped = Object.values(result).filter(onlyJoined).length;
  const total = Object.keys(result).length - skipped;
  console.log(`${missing.length ? `без idN на картці/чернетці: ${missing.join(', ')}` : `усі ${total} idN знайдено`}`
    + `${skipped ? `; лише вступ без цілі (не записуються): ${skipped}` : ''}`);
};

const runReport = ({ log, brief }) => {
  if (!log) throw new Error('Usage: report --log <log.json> [--brief]');
  const rows = reportRows(JSON.parse(fs.readFileSync(log, 'utf8')));
  const shown = brief ? rows.filter(row => row[4]) : rows;
  if (shown.length) console.log(table(['key', 'картка', 'дія', 'поля', 'помилки'], shown));
  else if (brief) console.log('помилок немає');
  const summary = rows.reduce((acc, [, , action]) => ({ ...acc, [action]: (acc[action] || 0) + 1 }), {});
  console.log(JSON.stringify(summary));
};

const main = async () => {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'phone') return runPhone(rest);
  const { values } = parseArgs({
    args: rest,
    options: {
      export: { type: 'string' }, out: { type: 'string' }, bot: { type: 'string' }, log: { type: 'string' },
      ids: { type: 'string' }, width: { type: 'string' },
      at: { type: 'string' }, weeks: { type: 'string' }, days: { type: 'string' }, transfer: { type: 'string' },
      'embryo-day': { type: 'string' }, quiet: { type: 'boolean' }, brief: { type: 'boolean' },
      part: { type: 'string' }, size: { type: 'string' }, all: { type: 'boolean' }, facts: { type: 'boolean' }, gold: { type: 'string' },
    },
  });
  if (command === 'flatten') return runFlatten(values);
  if (command === 'match') return runMatch(values);
  if (command === 'report') return runReport(values);
  if (command === 'notes') return runNotes(values);
  if (command === 'due') return runDue(values);
  if (command === 'view') return parts.runView(values, { compactCard });
  if (command === 'add') return parts.runAdd(values);
  if (command === 'stats') return parts.runStats(values);
  if (command === 'verify') return runVerify(values);
  if (command === 'eval') return parts.runEval(values);
  throw new Error('Usage: telegramBatchPrep.cjs flatten|match|view|add|notes|verify|report|stats|eval|due|phone …');
};

if (require.main === module) {
  // exit лише після того, як stdout дописано: у канал (`| grep`) вивід інакше обрізається.
  main().then(() => process.stdout.write('', () => process.exit(0)), error => { console.error('FATAL', error.message); process.exit(1); });
}

module.exports = {
  telegramLinkCount,
  textOf, isNoise, gameWindows, flattenExport, groupBySender, parseUsername, matchKeys, pickTarget,
  idsToDescribe, decideTarget, compactDecisions, notesBlocks, NAME_DESCRIBE_LIMIT,
  historyDecisions, noteDigest, compactCard, overlaySummary, reportRows,
  hasContact, lineFlags, contactText, nameLetters, estimateDue, forwardedPrefix, chatHeader,
  phoneSearchVariants, mergeSeed, missingIds, needsAttention, isReplyNoise, strongNameLabel, compactSourceLine,
  onlyJoined,
};
