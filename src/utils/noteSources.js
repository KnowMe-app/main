/**
 * Першоджерело значення, яке запропонував бот (раннер Telegram-партій).
 *
 * Окремого поля «звідки це» у пропозиції немає й не треба: раннер пише кожен
 * факт у нотатку інспектора рядком
 * `ДД.ММ.РРРР | <лінк або #id> | поле | «цитата» | at=…; …`
 * (docs/telegram-chat-intake.md), а висновки — рядками `- …`. Тут ці рядки
 * лише шукаються за полем і значенням, тож джерело є й у старих пропозицій.
 */
const SOURCE_LINE_RE = /^(\d{2}\.\d{2}\.\d{4}) \| (\S+) \| ([^|]+?) \| (.*)$/;
const URL_RE = /https?:\/\/[^\s)»,;]+/i;
// Колонка джерела йде в `href` цілком, тож і перевіряється ціла: інакше пройшло б
// `javascript:…//https://…`.
const WHOLE_URL_RE = /^https?:\/\/\S+$/i;
const TELEGRAM_RE = /^https?:\/\/(t\.me|telegram\.me)\//i;

export const isTelegramUrl = value => TELEGRAM_RE.test(String(value ?? ''));

const FIELD_LABELS = Object.freeze({
  delivery: 'пологи', lastDelivery: 'пологи', pregnancy: 'вагітність', transfer: 'перенос', loss: 'втрата',
  complication: 'ускладнення', stimulation: 'стимуляція', opu: 'пункція', program: 'програма',
  ownKids: 'діти', kids: 'діти', csection: 'кесарів', maritalStatus: 'сімейний стан', marital: 'сімейний стан',
  city: 'місто', region: 'область', birth: 'дата народження', height: 'зріст', weight: 'вага',
  blood: 'група крові', profession: 'професія', education: 'освіта', experience: 'досвід',
  name: 'імʼя', surname: 'прізвище', fathersname: 'по батькові', userRole: 'роль', role: 'роль',
  agencyName: 'агенція', agency: 'агенція', lastCycle: 'цикл', cycle: 'цикл',
});

// Поле картки → ключі рядків нотатки, від точного до ширшого: береться перший
// рівень, де рядки є.
const FIELD_KEYS = Object.freeze({
  ownKids: [['ownKids'], ['kids', 'delivery']],
  csection: [['csection'], ['delivery']],
  maritalStatus: [['maritalStatus', 'marital']],
  region: [['region'], ['city']],
  city: [['city'], ['region']],
  height: [['height'], ['weight']],
  weight: [['weight'], ['height']],
  lastCycle: [['lastCycle', 'cycle']],
  agencyName: [['agencyName', 'agency'], ['program']],
  userRole: [['userRole', 'role'], ['program']],
  role: [['role', 'userRole'], ['program']],
  experience: [['experience'], ['program', 'delivery']],
  profession: [['profession', 'work']],
});

// Кесарів згадують у рядку пологів, а пологів у картки буває десяток.
const CSECTION_RE = /кесар|mode=cs|(^|[^а-яіїєґ])кс([^а-яіїєґ]|$)/i;

// Кількість дітей у чаті частіше словом: «троє дітей», «двое».
const NUMBER_WORDS = Object.freeze({ 1: 'од[ин]|один|перш', 2: 'дв[аоіе]', 3: 'тр[иоьё]', 4: 'чотир|четыр|четвер', 5: 'п.?ят' });
const namesNumber = (text, value) => new RegExp(
  `(^|\\D)${value}(\\D|$)${NUMBER_WORDS[value] ? `|(^|[^а-яіїєґё])(${NUMBER_WORDS[value]})` : ''}`, 'i',
).test(text);

const parseDate = value => {
  const text = String(value ?? '').trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return text;
  const dotted = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return dotted ? `${dotted[3]}-${dotted[2]}-${dotted[1]}` : '';
};

const keyLevels = (fieldName, isoDate, today) => {
  if (fieldName === 'lastDelivery') {
    // Дата в майбутньому — розрахункова: її джерело — вагітність, а не минулі пологи.
    return isoDate > today
      ? [['lastDelivery'], ['pregnancy'], ['transfer']]
      : [['lastDelivery'], ['delivery'], ['pregnancy']];
  }
  return FIELD_KEYS[fieldName] || [[fieldName]];
};

export const parseNoteSources = text => String(text ?? '').split('\n').map((raw, index) => {
  const line = raw.trim();
  const match = line.match(SOURCE_LINE_RE);
  if (match) {
    const [, date, source, field, rest] = match;
    const keys = field.split(/[,/]/).map(key => key.trim().replace(/#\d+$/, '')).filter(Boolean);
    // Після цитати стоять службові `at=…; mode=…`: людині з них потрібне лише `what`.
    const attrsAt = rest.indexOf('» | ');
    const quote = attrsAt === -1 ? rest : rest.slice(0, attrsAt + 1);
    const what = attrsAt === -1 ? '' : (rest.slice(attrsAt).match(/(?:^|[|;]\s*)what=([^;]+)/) || [])[1]?.trim() || '';
    return {
      index, date, keys, text: rest, quote, what, url: WHOLE_URL_RE.test(source) ? source : '',
      label: FIELD_LABELS[keys[0]] || '',
      eventAt: (rest.match(/(?:^|[|;]\s*)at=~?(\d{4}(?:-\d{2}){0,2})/) || [])[1] || '',
    };
  }
  if (!line.startsWith('- ')) return null;
  return { index, date: '', keys: [], text: line.slice(2), quote: line.slice(2), what: '', url: (line.match(URL_RE) || [])[0] || '', label: '', eventAt: '' };
}).filter(Boolean);

/** Рядки нотатки, з яких узято `value` поля `fieldName`; порожньо — не знайдено. */
export const findValueSources = (noteText, fieldName, value, today = new Date().toISOString().slice(0, 10)) => {
  const rows = parseNoteSources(noteText);
  const text = String(value ?? '').trim();
  if (!rows.length || !text) return [];
  const isoDate = parseDate(text);
  const levels = keyLevels(fieldName, isoDate, today);
  const allKeys = levels.flat();
  const byKey = keys => rows.filter(row => row.keys.some(key => keys.includes(key)));

  if (fieldName === 'ownKids' && /^\d$/.test(text)) {
    // Старе «двоє дітей» не джерело для «3»: беремо рядки, де названо саме це
    // число, а коли таких немає — усе про дітей і пологи, щоб вирішила людина.
    const about = rows.filter(row => (row.keys.length
      ? row.keys.some(key => allKeys.includes(key))
      : /ownKids|діт|дет/i.test(row.text)));
    const own = about.filter(row => row.keys.includes('ownKids') && namesNumber(row.quote, text));
    if (own.length) return own;
    const named = about.filter(row => (row.keys.length ? namesNumber(row.quote, text) : new RegExp(`ownKids\\D{0,3}${text}`).test(row.text)));
    return named.length ? named : about.filter(row => row.keys.length);
  }

  let mentions = () => false;
  if (isoDate) {
    const dotted = isoDate.split('-').reverse().join('.');
    mentions = row => row.text.includes(isoDate) || row.text.includes(dotted)
      || (Boolean(row.eventAt) && row.keys.some(key => allKeys.includes(key)) && isoDate.startsWith(row.eventAt));
  } else if (/^\d+$/.test(text)) {
    // Коротке число («2») збіглося б з будь-чим; довше шукаємо лише у своїх
    // рядках і у висновках.
    const number = new RegExp(`(^|\\D)${text}(\\D|$)`);
    mentions = row => text.length > 2 && number.test(row.text)
      && (!row.keys.length || row.keys.some(key => allKeys.includes(key)));
  } else if (text.length > 2) {
    const needle = text.toLowerCase();
    mentions = row => row.text.toLowerCase().includes(needle);
  }

  const exact = rows.filter(mentions);
  if (exact.some(row => row.url)) return exact;
  let related = levels.map(byKey).find(found => found.length) || [];
  if (fieldName === 'csection' && related.some(row => CSECTION_RE.test(row.text))) {
    related = related.filter(row => CSECTION_RE.test(row.text));
  }
  return [...exact, ...related.filter(row => !exact.includes(row))];
};
