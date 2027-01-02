/*
 * Послідовні етапи партії Telegram в одній сесії (`npm run intake:prep`):
 * view — стислий перегляд частини людей (лише повідомлення з фактами + контекст
 * відповідей, поля картки й репродуктивні рядки нотатки); add — пункти плану
 * з короткої специфікації (цитата береться з chat.txt за номером повідомлення,
 * не переписується); stats — підсумок частин для короткого звіту.
 * Правила — docs/telegram-chat-intake.md («Batch prep», «Sequential parts»).
 * Персональні дані — лише у <dir> поза репозиторієм.
 */
const fs = require('node:fs');
const path = require('node:path');

const PART_SIZE = 15;
const QUOTE_MAX = 300;
const NOTE_WIDTH = 130;
const NOTE_LAST = 6;
const SHORT_SECTION = 5;
const CONTEXT_WIDTH = 120;
const EVENTS_LAST = 12;
const SHORT_ANSWER = 40;

/**
 * Повідомлення з можливим фактом: цифри або ключові слова Schema й
 * репродуктивної історії. Широко навмисно: краще показати зайве, ніж
 * сховати факт. Решта — лише лічильник «+N без фактів».
 */
const FACT_RE = new RegExp(`\\d|(?<!\\p{L})(до|см|кс|эко|еко)(?!\\p{L})|(?<!\\p{L})(${[
  'програм', 'прогр', 'клінік', 'клиник', 'агенц', 'агентств', 'куратор', 'перенос', 'підсад', 'подсад', 'ембр', 'эмбр',
  'протокол', 'стимул', 'пункц', 'ооцит', 'фолік', 'фоллик', 'донор', 'сур', 'вагітн', 'беремен', 'тест',
  'смужк', 'полоск', 'хгч', 'хгл', 'дпп', 'полог', 'род', 'народ', 'кесар', 'викид', 'выкид', 'завмер', 'замер',
  'втрат', 'біохім', 'биохим', 'ускладн', 'осложн', 'гематом', 'відшар', 'отслой', 'шийк', 'шейк', 'шов', 'тиск',
  'давлен', 'лікарн', 'больниц', 'госпітал', 'госпитал', 'стаціонар', 'зберег', 'сохран', 'заміж', 'замуж', 'чолов',
  'муж', 'розлуч', 'развед', 'розвед', 'діт', 'дит', 'дет', 'ребен', 'ребён', 'син', 'сын', 'доч', 'донь',
  'живу', 'жила', 'живем', 'живём', 'мешка', 'переїх', 'переех', 'місто', 'город', 'област', 'район', 'село', 'рок',
  'рік', 'лет', 'вага', 'вес', 'кг', 'зріст', 'рост', 'кров', 'резус', 'алерг', 'операц', 'лапаро', 'кіст', 'кист',
  'освіт', 'образов', 'працю', 'работа', 'профес', 'імт', 'имт', 'місячн', 'месячн', 'цикл', 'амг', 'диферел',
  'золадекс', 'утрож', 'дюфаст', 'дуфаст', 'прогин', 'інжест', 'инжест', 'біо', 'био', 'договір', 'договор', 'виплат',
  'выплат', 'компенс', 'анкет', 'документ', 'прог', 'пролет', 'пролёт', 'проліт', 'прольот', 'льоп', 'удвоил',
  'подвоїл', 'подвоєн', 'овуляц', 'токс', 'узд', 'узи', 'плід', 'плод', 'раст', 'двійн', 'двойн', 'близн', 'ковид', 'covid',
  'для себе', 'для себя', 'ендометр', 'эндометр', 'міом', 'миом', 'поліп', 'полип', 'щитовид', 'тироїд', 'тиреоид', 'діабет',
  'диабет', 'гіпертон', 'гипертон', 'анемі', 'гемоглоб', 'хвор', 'болез', 'діагноз', 'диагноз', 'лікуван', 'лечен', 'ліки',
  'таблет', 'антибіот', 'антибиот', 'хронічн', 'хронич', 'запал', 'воспал', 'інфекц', 'инфекц', 'вірус', 'вирус', 'гепат',
  'вич', 'віл', 'курю', 'курил', 'палю', 'алког', 'спорт', 'груп', 'карант', 'кордон', 'границ', 'виїзд', 'выезд',
  'закордон', 'загран', 'польщ', 'польш', 'європ', 'европ', 'україн', 'украин', 'чех', 'німеч', 'герман',
  'живот', 'живіт', 'пуз', 'загроз', 'угроз', 'швидк', 'скор', 'згуст', 'сгуст', 'мазан', 'мажет', 'кровот', 'укол', 'колю',
  'колол', 'колот', 'колют', 'вкол', 'п\'ю', 'пью', 'пила', 'пили', 'ліки', 'лікар', 'лекарств', 'врач', 'капельн', 'крапельн',
  'диф', 'малі', 'малих', 'малыш', 'дочк', 'синоч', 'сынуль', 'раз', 'спроб', 'попыт', 'вакуум', 'чистк', 'дефіцит', 'дефицит',
  'аналіз', 'анализ', 'показник', 'показател', 'лабор', 'гормон', 'декрет', 'відмов', 'отказ', 'свідоцт', 'свидетельств',
  'нотар', 'суд', 'виписк', 'выписк', 'термін', 'срок',
  'виділ', 'выдел', 'випиш', 'выпиш', 'лежал', 'лежу', 'голов', 'тошн', 'нудот', 'темн', 'світл', 'светл', 'очі', 'глаз',
  'київ', 'киев', 'одес', 'харк', 'львів', 'львов', 'дніпр', 'днепр', 'запоріж', 'запорож', 'полтав', 'вінниц', 'винниц',
  'черкас', 'чернігів', 'чернигов', 'житомир', 'рівн', 'ровн', 'луцьк', 'луцк', 'тернопіл', 'тернопол', 'ужгород', 'франків',
  'франков', 'хмельниц', 'суми', 'сумы', 'миколаїв', 'николаев', 'херсон', 'кропивниц', 'кривий', 'кривой', 'бровар', 'ірпін',
  'ирпен', 'ізмаїл', 'измаил', 'кременчу', 'біла церк', 'белая церк',
  'плат', 'гроші', 'деньг', 'аспірин', 'аспирин', 'аспірін', 'фолі', 'фоли', 'вітамін', 'витамин', 'залізо', 'железо',
].join('|')})`, 'iu');
/** Прийменник + назва з великої («з Полтави», «в Одесі») — місто чи країна. */
const PLACE_RE = /(?<!\p{L})(з|із|зі|зо|из|с|в|у|до|на|під|под|біля|возле)\s+\p{Lu}\p{Ll}/u;
/** Рядки нотатки про репродуктивну історію — для звірки attempt / outcome. */
const NOTE_REPRO_RE = /перенос|підсад|подсад|вагітн|беремен|полог|народ|родил|викид|выкид|завмер|замер|втрат|біохім|биохим|ускладн|осложн|гематом|стимул|пункц|\bДО\b|програм|клінік|клиник|агенц|ембр|эмбр|хгч|тиж|нед|дпп|кесар|\bкс\b|спроб|попыт/i;

const LINE_RE = /^(\d+) (\d{4})-(\d\d)-(\d\d)T\d\d:\d\d(?: ↩(\d+))? (.*)$/;
const FLAGS_RE = /(?: ⚑[^\s⚑]+)+$/;

/** chat.txt → { linkBase, order: [idN], sections: {idN: {head, lines}}, byMsg: {msg: {...}} }. */
const parseChat = text => {
  const out = { linkBase: '', order: [], sections: {}, byMsg: {}, prev: {} };
  let current = null;
  String(text).split('\n').forEach(raw => {
    const base = raw.match(/^# лінк повідомлення: (https:\/\/t\.me\/c\/\d+\/)/);
    if (base) { out.linkBase = base[1]; return; }
    if (raw.startsWith('## ')) {
      const key = raw.slice(3).split(' | ')[0].trim();
      current = /^id\d+$/.test(key) ? key : null;
      if (current) { out.order.push(current); out.sections[current] = { head: raw.slice(3), lines: [] }; }
      return;
    }
    const match = raw.match(LINE_RE);
    if (!match) return;
    const [, msg, year, month, day, reply, rest] = match;
    const flags = (rest.match(FLAGS_RE) || [''])[0].trim();
    const line = {
      msg, sender: current, date: `${day}.${month}.${year}`, reply: reply || null,
      text: rest.replace(FLAGS_RE, ''), flags, raw,
    };
    out.byMsg[msg] = line;
    if (current) out.sections[current].lines.push(line);
  });
  // Попереднє повідомлення чату (за номером): контекст для відповіді без ↩.
  const ids = Object.keys(out.byMsg).map(Number).sort((a, b) => a - b);
  ids.forEach((id, index) => { if (index) out.prev[id] = String(ids[index - 1]); });
  return out;
};

/** Вкладення, яке є у вивантаженні: його відкривають і занотовують рядком `P`. */
const PHOTO_RE = /\[(?:фото|файл) (?!не вивантажено)([^\]]+)\]/;
const PHOTO_QUOTE_RE = /^фото:\s*(?=\S)/i;
/** Фото людей `keys` (без `keys` — усього чату, разом із постами групи), яких ще не переглянуто. */
const unreadPhotos = (chat, seen = {}, keys = null) => Object.values(chat.byMsg)
  .filter(line => PHOTO_RE.test(line.text) && !seen[line.msg] && (!keys || keys.includes(line.sender)))
  .map(line => ({ msg: line.msg, sender: line.sender, path: line.text.match(PHOTO_RE)[1] }));

/**
 * Рядки `P <msg>|<що на фото>` специфікації: підтвердження, що фото відкрито.
 * Повертає переглянуті фото й специфікацію без цих рядків.
 */
const takePhotoLines = (spec, chat) => {
  const seen = {};
  const rest = String(spec).split('\n').filter(raw => {
    const line = raw.trim();
    if (!line.startsWith('P ')) return true;
    const [msg, ...text] = line.slice(2).split('|');
    const id = msg.trim();
    const what = text.join('|').trim();
    if (!chat.byMsg[id] || !PHOTO_RE.test(chat.byMsg[id].text)) throw new Error(`P ${id}: у цьому повідомленні немає вивантаженого фото`);
    if (!what) throw new Error(`P ${id}: напиши, що на фото (або «без даних: …»)`);
    seen[id] = what;
    return false;
  });
  return { seen, spec: rest.join('\n') };
};

const cut = (value, width) => (String(value).length > width ? `${String(value).slice(0, width)}…` : String(value));

/** Довге повідомлення — зазвичай розповідь: показуємо завжди. */
const LONG_LINE = 80;
const isFactLine = line => Boolean(line.flags) || line.text.length >= LONG_LINE || FACT_RE.test(line.text) || PLACE_RE.test(line.text);

/**
 * Коротка відповідь на чуже запитання («Два», «Так», «Ні») — факт лише разом
 * із запитанням: показуємо її, якщо запитання — та репліка, на яку вона
 * відповідає (↩), або (без ↩) попереднє повідомлення чату.
 */
const questionFor = (line, chat) => {
  if (line.text.length > SHORT_ANSWER) return null;
  // Без ↩ — лише справді сусіднє повідомлення (номер на 1 менший): якщо між
  // ними щось відсіяли чи видалили, зв'язку не вигадуємо.
  const before = chat.prev?.[line.msg];
  const id = line.reply || (before && Number(before) === Number(line.msg) - 1 ? before : null);
  const context = id && chat.byMsg[id];
  return context && context.sender !== line.sender && context.text.includes('?') ? context : null;
};
const isShownLine = (line, chat) => isFactLine(line) || Boolean(questionFor(line, chat));

/**
 * Активна учасниця (модераторка чату тощо): понад HEAVY_LINES повідомлень,
 * здебільшого відповіді іншим, пересилання й суперечки. Для неї view за
 * замовчуванням показує лише рядки «про себе» — репродуктивні позначки,
 * перша особа, факт не у відповідь на чуже повідомлення. Чужі історії
 * («Анонімне», переслане) — не її події. Повністю — --all.
 */
const HEAVY_LINES = 200;
const SELF_FLAG_RE = /⚑(вагітність|втрата|ускладнення|діти)/;
const FIRST_PERSON_RE = /(?<!\p{L})(я|мене|мені|меня|мне|мой|моя|моё|мое|моє|мои|мої|мій|моего|моей|моїй|мого|свою|свой|своя|своє|своего|сама|сам|мы|ми|нас|нам|наш|наша|наше|наши|наші)(?!\p{L})/iu;
// Репліка, звернена до неї: запитання або друга особа — відповідь про себе.
const ADDRESSED_RE = /\?|(?<!\p{L})(ти|ты|тебе|тебя|тобі|твій|твой|твоя|вы|ви|вас|вам|ваш|ваша)(?!\p{L})/iu;
const OTHERS_STORY_RE = /^(↪переслано|аноні?мн|анонимн)/i;
const isSelfLine = (line, chat, key) => {
  // Фото дивимось завжди, навіть переслане: чиє воно, видно лише на ньому.
  if (line.flags.includes('⚑фото')) return true;
  if (OTHERS_STORY_RE.test(line.text.trim())) return false;
  if (SELF_FLAG_RE.test(line.flags) || FIRST_PERSON_RE.test(line.text)) return true;
  const context = line.reply && chat.byMsg[line.reply];
  const toOther = Boolean(context) && context.sender !== key;
  // isShownLine: і коротка відповідь («Так») на запитання — з ↩ чи сусіднє.
  return isShownLine(line, chat) && (!toOther || ADDRESSED_RE.test(context.text));
};

/** Відправники частини K (з 1) у порядку chat.txt. */
const partKeys = (order, part, size = PART_SIZE) => order.slice((part - 1) * size, part * size);
const partCount = (order, size = PART_SIZE) => Math.max(1, Math.ceil(order.length / size));

const targetOf = sender => sender?.cardId || (String(sender?.action || '').match(/^draft-extend (\S+)/) || [])[1] || null;

const hasIdOnTarget = (sender, key) => {
  const target = targetOf(sender);
  return Boolean(target) && (sender?.hits || []).some(hit => hit.kind === 'id' && hit.value === key && (hit.ids || []).includes(target));
};

const compactTarget = (target, compactCard) => {
  if (!target || target.kind === 'unreadable') return '(ціль не прочитано)';
  const fields = target.kind === 'card' ? target.card : compactCard(target.data);
  const parts = [`${target.kind} ${JSON.stringify(fields)}`, `links ${target.links ?? 0}/10`];
  if (target.overlay && Object.keys(target.overlay).length) parts.push(`overlay ${JSON.stringify(target.overlay)}`);
  if (target.decisions?.rejected?.length) parts.push(`REJECTED ${target.decisions.rejected.filter(value => !/t\.me\/c\//.test(value)).join(', ')}`);
  return parts.join(' | ');
};

/**
 * Стислий перегляд однієї людини. Без повідомлень з фактами — один рядок
 * (і нотатку не показуємо). Контекст відповіді — одразу під рядком, з
 * позначкою, чий він: [вона] або [idX] (не її факт).
 */
const viewPerson = ({
  key, sender, target, section, byMsg, prev = {}, compactCard, all = false, facts = false,
}) => {
  const lines = section?.lines || [];
  const chat = { byMsg, prev };
  // За замовчуванням — усі повідомлення (повнота важливіша за токени), крім
  // дуже активних (> HEAVY_LINES): у них лише «про себе»; фільтр «лише з
  // фактами» — свідомий вибір через --facts.
  const heavy = !all && !facts && lines.length > HEAVY_LINES;
  const shown = all ? lines
    : facts ? lines.filter(line => isShownLine(line, chat))
      : heavy ? lines.filter(line => isSelfLine(line, chat, key)) : lines;
  if (!lines.length) return `## ${section?.head || key} → ${targetOf(sender) || '—'} ${sender?.action || ''}`.trim() + ' — без повідомлень';
  const head = `## ${section?.head || key} → ${targetOf(sender) || '—'} ${sender?.action || ''}`.trim();
  // Короткий розділ без «фактових» рядків показуємо цілком: фільтр за словами
  // може пропустити факт без ключового слова, а таких розділів мало.
  if (!shown.length && lines.length && lines.length <= SHORT_SECTION) {
    return [`${head} — без ключових слів, усі ${lines.length}:`, ...lines.map(line => `${line.msg} ${line.date} ${line.text}`)].join('\n');
  }
  if (!shown.length) return `${head} — без фактів (${lines.length} повідомлень; view --ids ${key} --all)`;
  const note = target?.note?.lines || [];
  // Останні NOTE_LAST репродуктивних рядків: свіжа історія для звірки attempt / outcome.
  const noteShown = all ? note : note.filter(line => NOTE_REPRO_RE.test(line)).slice(-NOTE_LAST);
  const out = [head, `C ${compactTarget(target, compactCard)}`];
  // Попередні репродуктивні події з рядків-джерел нотатки: дата, ключ, атрибути.
  const events = target?.note?.events || [];
  const eventsShown = all ? events : events.slice(-EVENTS_LAST);
  if (events.length > eventsShown.length) out.push(`H (+${events.length - eventsShown.length} раніших подій)`);
  eventsShown.forEach(event => out.push(`H ${event}`));
  noteShown.forEach(line => out.push(`N ${cut(line, all ? 1000 : NOTE_WIDTH)}`));
  if (noteShown.length < note.length) out.push(`N (+${note.length - noteShown.length} рядків нотатки: notes --ids=${targetOf(sender)})`);
  shown.forEach(line => {
    out.push(`${line.msg} ${line.date} ${line.text}${line.flags ? ` ${line.flags}` : ''}`);
    if (!line.reply) {
      const question = questionFor(line, chat);
      if (question) out.push(`  ↑${question.msg} [${question.sender || 'група'}] ${cut(question.text, CONTEXT_WIDTH)}`);
      return;
    }
    const context = byMsg[line.reply];
    if (context && !all && shown.includes(context)) { out.push(`  ↩${line.reply} [вона, вище]`); return; }
    out.push(context
      ? `  ↩${line.reply} [${context.sender === key ? 'вона' : context.sender || 'група'}] ${cut(context.text, CONTEXT_WIDTH)}`
      : `  ↩${line.reply} (немає в chat.txt)`);
  });
  if (heavy && shown.length < lines.length) {
    out.push(`(+${lines.length - shown.length} не про себе: відповіді іншим, переслане, анонімне; повністю — view --ids ${key} --all)`);
  } else if (shown.length < lines.length) out.push(`(+${lines.length - shown.length} без фактів)`);
  return out.join('\n');
};

const normalize = value => String(value).replace(/\s+/g, ' ').trim();

/**
 * Цитата з повідомлення: порожньо — весь текст (до QUOTE_MAX); «початок…кінець» —
 * точний відрізок між ними; інакше — точний підрядок. Не знайдено — помилка:
 * цитата ніколи не домислюється.
 */
const resolveQuote = (text, fragment) => {
  const source = normalize(text);
  const wanted = normalize(String(fragment ?? '').replace(/^«|»$/g, ''));
  if (!wanted) {
    if (source.length > QUOTE_MAX) throw new Error(`повідомлення довше за ${QUOTE_MAX} символів — дай фрагмент`);
    return source;
  }
  const split = wanted.split(/…|\.\.\./);
  if (split.length === 2 && split[0] && split[1]) {
    const start = source.indexOf(split[0].trim());
    const end = start < 0 ? -1 : source.indexOf(split[1].trim(), start + split[0].trim().length);
    if (start < 0 || end < 0) throw new Error(`фрагмент «${cut(wanted, 40)}» не знайдено`);
    return source.slice(start, end + split[1].trim().length);
  }
  if (!source.includes(wanted)) throw new Error(`фрагмент «${cut(wanted, 40)}» не знайдено`);
  return wanted;
};

const todayLabel = (now = new Date()) => {
  const iso = now.toISOString().slice(0, 10);
  return iso.split('-').reverse().join('.');
};

/**
 * Специфікація (stdin) → пункти плану.
 *   KEY idN            — людина (ціль — з match.json; CARD <id> лише щоб змінити)
 *   F поле=значення    — поле Schema з прямої цитати
 *   L msg|ключ|фрагмент|атрибути — рядок-джерело (фрагмент: підрядок, «початок…кінець» або порожньо)
 *   E з=>на            — noteEdits
 *   - рядок            — рядок нотатки після заголовка
 * Повідомлення L має бути з розділу цієї людини.
 */
const buildItems = ({ spec, chat, senders, targets = {}, tag, today = todayLabel() }) => {
  const items = [];
  let item = null;
  const fail = message => { throw new Error(`${item ? `${item.key}: ` : ''}${message}`); };
  String(spec).split('\n').forEach(raw => {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) return;
    if (line.startsWith('KEY ')) {
      const key = line.slice(4).trim();
      if (!senders[key]) fail(`${key} немає в match.json`);
      item = { key, cardId: senders[key].cardId || null, fields: {}, sources: [], links: [], lines: [], edits: [] };
      items.push(item);
      return;
    }
    if (!item) fail(`рядок до KEY: ${cut(line, 40)}`);
    if (line.startsWith('CARD ')) { item.cardId = line.slice(5).trim() || null; return; }
    if (line.startsWith('F ')) {
      const at = line.indexOf('=');
      if (at < 0) fail(`F без «=»: ${cut(line, 40)}`);
      const field = line.slice(2, at).trim();
      (item.fields[field] = item.fields[field] || []).push(line.slice(at + 1).trim());
      return;
    }
    if (line.startsWith('L ')) {
      const [msg = '', key = '', fragment = '', ...attrs] = line.slice(2).split('|');
      const message = chat.byMsg[msg.trim()];
      if (!message) fail(`повідомлення ${msg.trim()} немає в chat.txt`);
      if (message.sender !== item.key) fail(`повідомлення ${msg.trim()} не її (${message.sender || 'група'})`);
      let quote;
      // Факт із фото: «фото: <текст із фото>» — у chat.txt його немає, тож лише для повідомлень з фото.
      const fromPhoto = PHOTO_QUOTE_RE.test(fragment.trim());
      if (fromPhoto && !PHOTO_RE.test(message.text)) fail(`${msg.trim()}: у повідомленні немає вивантаженого фото`);
      try { quote = fromPhoto ? fragment.trim() : resolveQuote(message.text, fragment); } catch (error) { fail(`${msg.trim()}: ${error.message}`); }
      const attr = attrs.join('|').trim();
      const link = `${chat.linkBase}${message.msg}`;
      item.sources.push(`${message.date} | ${link} | ${key.trim()} | «${quote}»${attr ? ` | ${attr}` : ''}`);
      if (!item.links.includes(link)) item.links.push(link);
      return;
    }
    if (line.startsWith('E ')) {
      const [from, to = ''] = line.slice(2).split('=>');
      item.edits.push({ from: from.trim(), to: to.trim() });
      return;
    }
    if (line.startsWith('- ')) { item.lines.push(line); return; }
    fail(`невідомий рядок: ${cut(line, 40)}`);
  });
  return items.map(entry => toPlanItem({ ...entry, sender: senders[entry.key], target: targets[targetOf(senders[entry.key])], tag, today }));
};

/** Рядок telegramId — лише коли нотатка цілі його ще не має. */
const telegramIdLine = (key, target) => {
  const number = key.replace(/^id/, '');
  return (target?.note?.telegramIds || []).includes(number) ? null : `- telegramId: ${number} (у telegram як ${key}).`;
};

const toPlanItem = ({ key, cardId, fields, sources, links, lines, edits, target, tag, today, sender }) => {
  const extra = [telegramIdLine(key, target)].filter(Boolean);
  const body = [...extra, ...lines];
  const note = [...sources, ...(body.length ? [`[чернетка-аналіз ${today}, ${tag}]`, ...body] : [])];
  // Контакт людини (і агенції): імʼя в чаті, @username і idN — як у картці, яку заводять вручну.
  const contact = [sender?.name, sender?.username].filter(Boolean);
  const changes = { ...fields, telegram: [...new Set([...links, ...(fields.telegram || []), ...contact, key])] };
  const result = { key };
  if (cardId) result.cardId = cardId;
  result.changes = changes;
  if (note.length) result.note = note.join('\n');
  if (edits.length) result.noteEdits = edits;
  return result;
};

/**
 * Хто з частини лишився без пункту й без idN на цілі — мінімальний пункт:
 * idN + рядок telegramId (+ «лише вступ» або «лише за іменем — перевірити»).
 */
const fillMissing = ({ keys, items, senders, targets = {}, tag, today = todayLabel() }) => {
  const have = new Set(items.map(item => item.key));
  const joinedOnly = sender => !sender.messages && !sender.cardId && !/^draft-extend /.test(String(sender.action || ''));
  return keys.filter(key => !have.has(key) && senders[key] && !joinedOnly(senders[key]) && !hasIdOnTarget(senders[key], key)).map(key => {
    const sender = senders[key];
    const lines = [];
    if (!sender.messages && sender.joined) lines.push(`- У партії лише вступ до чату ${sender.joined.slice(0, 10).split('-').reverse().join('.')}, повідомлень немає.`);
    if (/лише за іменем/.test(sender.action || '')) lines.push(`- Картку знайдено лише за іменем контакту (${tag}) — перевірити.`);
    return toPlanItem({
      key, cardId: sender.cardId || null, fields: {}, sources: [], links: [], lines, edits: [],
      sender, target: targets[targetOf(sender)], tag, today,
    });
  });
};

/** Злиття за key: новий пункт замінює старий. */
const mergeItems = (existing, incoming) => {
  const byKey = new Map(existing.map(item => [item.key, item]));
  incoming.forEach(item => byKey.set(item.key, item));
  return [...byKey.values()];
};

const REPRO_KEYS = ['transfer', 'pregnancy', 'loss', 'delivery', 'complication', 'stimulation', 'opu', 'program'];

/** Підсумок планів: рядки-джерела за ключами, поля, «перевірити». */
const planStats = items => {
  const keys = Object.fromEntries(REPRO_KEYS.map(key => [key, 0]));
  const fields = {};
  let verify = 0;
  items.forEach(item => {
    Object.keys(item.changes || {}).filter(field => field !== 'telegram').forEach(field => { fields[field] = (fields[field] || 0) + 1; });
    String(item.note || '').split('\n').forEach(line => {
      const match = line.match(/^\d\d\.\d\d\.\d{4} \| \S+ \| ([a-z]+)(?:#\d+)? \|/);
      if (match && match[1] in keys) keys[match[1]] += 1;
      if (/перевірити|certainty=verify/.test(line)) verify += 1;
    });
  });
  return { items: items.length, keys, fields, verify };
};

/**
 * Еталонна оцінка: gold = { people: [idN], facts: [{ msg, key }] } — вручну
 * перевірені рядки-джерела (ключ поля чи події) для цих людей. Порівнюємо з
 * рядками-джерелами планів за парою «повідомлення + ключ» (суфікс #N не
 * рахуємо). Друкує лише номери повідомлень і ключі, без тексту.
 */
const evaluatePlans = (gold, items) => {
  const people = new Set(gold.people || []);
  const pair = (msg, key) => `${msg}|${String(key).replace(/#\d+$/, '')}`;
  const expected = new Set((gold.facts || []).map(fact => pair(fact.msg, fact.key)));
  const found = new Set();
  items.filter(item => people.has(item.key)).forEach(item => String(item.note || '').split('\n').forEach(line => {
    const match = line.match(/^\d\d\.\d\d\.\d{4} \| \S*\/(\d+) \| ([a-zA-Z]+(?:#\d+)?) \|/);
    if (match) found.add(pair(match[1], match[2]));
  }));
  const hit = [...expected].filter(value => found.has(value));
  const ratio = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
  return {
    expected: expected.size, found: found.size, matched: hit.length,
    recall: ratio(hit.length, expected.size), precision: ratio(hit.length, found.size),
    missed: [...expected].filter(value => !found.has(value)), extra: [...found].filter(value => !expected.has(value)),
  };
};

// ---------- команди (обгортки над файлами <dir>) ----------

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

const loadBatch = out => {
  const chat = parseChat(fs.readFileSync(path.join(out, 'chat.txt'), 'utf8'));
  const match = readJson(path.join(out, 'match.json'));
  const meta = fs.existsSync(path.join(out, 'senders.json')) ? readJson(path.join(out, 'senders.json')) : {};
  return { chat, senders: match.senders || {}, targets: match.targets || {}, tag: meta.batch || path.basename(path.resolve(out)) };
};

const partOrder = ({ chat, senders }) => [...new Set([...chat.order, ...Object.keys(senders)])];

const runView = ({
  out, part, size, ids, all, facts,
}, { compactCard }) => {
  if (!out || (!part && !ids)) throw new Error('Usage: view --out <dir> --part K [--size 15] | --ids idA,idB [--all] [--facts]');
  const batch = loadBatch(out);
  const order = partOrder(batch);
  const partSize = Number(size) || PART_SIZE;
  const keys = ids ? String(ids).split(',').map(id => id.trim()).filter(Boolean) : partKeys(order, Number(part), partSize);
  keys.forEach(key => console.log(`${viewPerson({
    key, sender: batch.senders[key], target: batch.targets[targetOf(batch.senders[key])], section: batch.chat.sections[key],
    byMsg: batch.chat.byMsg, prev: batch.chat.prev, compactCard, all: Boolean(all), facts: Boolean(facts),
  })}\n`));
  if (part) console.log(`частина ${part}/${partCount(order, partSize)} (${keys.length} людей)`);
};

const runAdd = ({ out, part, size }) => {
  if (!out || !part) throw new Error('Usage: add --out <dir> --part K [--size 15] < spec');
  const batch = loadBatch(out);
  const order = partOrder(batch);
  const keys = partKeys(order, Number(part), Number(size) || PART_SIZE);
  const file = path.join(out, `plan-${part}.json`);
  const existing = fs.existsSync(file) ? readJson(file) : [];
  // Переглянуті фото зберігаємо до перевірок: повторний add не просить їх знову.
  const photosFile = path.join(out, 'photos.json');
  const photos = takePhotoLines(fs.readFileSync(0, 'utf8'), batch.chat);
  const seen = { ...(fs.existsSync(photosFile) ? readJson(photosFile) : {}), ...photos.seen };
  fs.writeFileSync(photosFile, JSON.stringify(seen, null, 1));
  const unread = unreadPhotos(batch.chat, seen, keys);
  if (unread.length) {
    throw new Error(`план не записано: не переглянуто фото (${unread.length}) — відкрий кожне й додай «P <msg>|що на фото»:\n`
      + unread.map(photo => `  ${photo.msg} ${photo.sender} ${photo.path}`).join('\n'));
  }
  const { spec } = photos;
  const items = buildItems({ spec, chat: batch.chat, senders: batch.senders, targets: batch.targets, tag: batch.tag });
  const outside = items.filter(item => !keys.includes(item.key)).map(item => item.key);
  if (outside.length) throw new Error(`не з частини ${part}: ${outside.join(',')}`);
  const merged = mergeItems(existing, items);
  const filled = fillMissing({ keys, items: merged, senders: batch.senders, targets: batch.targets, tag: batch.tag });
  const plan = [...merged, ...filled];
  fs.writeFileSync(file, JSON.stringify(plan, null, 1));
  console.log(`plan-${part}.json: ${plan.length} пунктів (нових ${items.length}, лише idN ${filled.length})`);
};

const runStats = ({ out }) => {
  if (!out) throw new Error('Usage: stats --out <dir>');
  const plans = fs.readdirSync(out).filter(name => /^plan-\d+\.json$/.test(name));
  const stats = planStats(plans.flatMap(name => readJson(path.join(out, name))));
  const chatFile = path.join(out, 'chat.txt');
  const photosFile = path.join(out, 'photos.json');
  const seen = fs.existsSync(photosFile) ? readJson(photosFile) : {};
  const unread = fs.existsSync(chatFile) ? unreadPhotos(parseChat(fs.readFileSync(chatFile, 'utf8')), seen) : [];
  console.log(JSON.stringify({
    parts: plans.length, ...stats, photosRead: Object.keys(seen).length, photosUnread: unread.map(photo => photo.msg),
  }));
};

const runEval = ({ out, gold }) => {
  if (!out || !gold) throw new Error('Usage: eval --out <dir> --gold <gold.json>');
  const plans = fs.readdirSync(out).filter(name => /^plan(-\d+)?\.json$/.test(name));
  console.log(JSON.stringify(evaluatePlans(readJson(gold), plans.flatMap(name => readJson(path.join(out, name))))));
};

module.exports = {
  evaluatePlans, runEval,
  PART_SIZE, HEAVY_LINES, FACT_RE, NOTE_REPRO_RE, parseChat, isFactLine, isShownLine, isSelfLine, questionFor, partKeys, partCount, targetOf, hasIdOnTarget, viewPerson,
  unreadPhotos, takePhotoLines, resolveQuote, buildItems, fillMissing, mergeItems, planStats, todayLabel, runView, runAdd, runStats,
};
