/**
 * Подання історії вагітностей без повторів: кожен факт показується один раз.
 *
 * У записі назва циклу часто вже містить клініку, роки й результат («Програма 5
 * — New Hope, 2024–2025»), а опис події — її назву («Перший перенос — вдалий»).
 * Записів це не змінює: тут лише вирішується, що й де намалювати. Що не
 * розпізнано як повтор — лишається на екрані, а не зникає.
 */

const MONTHS_GENITIVE = [
  'січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня',
];
const MONTHS = [
  'січень', 'лютий', 'березень', 'квітень', 'травень', 'червень',
  'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень',
];

const KIND_NAMES = { own: 'Власна вагітність', surrogacy: 'Програма', donation: 'Донорство', other: 'Цикл' };
// Чи видно вид циклу з самої назви; якщо ні — він додається словами.
const KIND_IN_NAME = { own: /власн/i, surrogacy: /програм|підготовк|(^|\s)СМ(\s|$)/i, donation: /донор|донац/i };
const KIND_HINTS = { own: 'власна вагітність', surrogacy: 'програма СМ', donation: 'донорство' };

export const TRANSFER_OUTCOME_LABELS = {
  pregnancy: 'прижився',
  negative: 'не прижився',
  biochemical: 'біохімічна',
  ectopic: 'позаматкова',
  miscarriage: 'викидень',
  cancelled: 'скасовано',
  unknown: 'результат невідомий',
};

export const LOSS_LABELS = {
  biochemical: 'біохімічна',
  miscarriage: 'викидень',
  missed: 'завмерла',
  ectopic: 'позаматкова',
  termination: 'переривання',
  stillbirth: 'мертвонародження',
};

const LOSS_SAID = {
  missed: /завмер|анембр|не розвин/i,
  miscarriage: /викид|зірвал|втрат/i,
  termination: /аборт|перерив|штучн/i,
  biochemical: /біохім/i,
  ectopic: /позаматк/i,
  stillbirth: /мертвонар/i,
};

export const plural = (count, one, few, many) => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

const capitalize = text => (text ? text[0].toUpperCase() + text.slice(1) : '');
const decapitalize = text => (text ? text[0].toLowerCase() + text.slice(1) : '');
const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// «Клініка Феськова» = «Феськов», «Сантревел» = «Сан Тревел».
const PLACE_ALIASES = {
  ньюхоуп: 'newhope', санмедікал: 'sunmedical', оксфордмедікал: 'oxfordmedical', кіндерлі: 'kinderly', бебіплан: 'babyplan',
};
const placeKey = text => {
  const key = text.toLowerCase().replace(/клінік[аи]|агенці[яї]|куратор(ка)?/g, '').replace(/[«»"'’ʼ\s.]/g, '');
  return PLACE_ALIASES[key] || key;
};
// Той самий куратор повним і коротким імʼям: однакові прізвище й перша літера.
const samePerson = (a, b) => {
  const [x, y] = [a, b].map(text => text.replace(/^куратор(ка)? /i, '').split(' '));
  return x.length === 2 && y.length === 2 && x[1].length >= 5 && x[1] === y[1] && x[0][0] === y[0][0];
};
const samePlace = (a, b) => {
  const [x, y] = [placeKey(a), placeKey(b)];
  if (!x || !y) return false;
  if (samePerson(a, b)) return true;
  return x === y || (Math.min(x.length, y.length) >= 5 && (x.startsWith(y) || y.startsWith(x)));
};
const unquote = text => text.replace(/^«([^«»]*)»$/, '$1');

const YEAR_RE = /^(?:до |після |≈|початок |кінець |весна |літо |осінь |зима )?(?:[а-яіїєґ]+ )?≈?((?:19|20)\d{2})(?:\s?[–-]\s?((?:19|20)\d{2}))?(?: року)?$/i;

/**
 * Що лишається від фрагмента назви, коли результат уже показано словом. Втрату
 * прибираємо, лише якщо подія знає той самий вид і термін: «завмерла на 9
 * тижнях» без `weeks` у події лишає «на 9 тижнях».
 */
const withoutResult = (item, cycle) => {
  if (cycle.outcome === 'noPregnancy') return /^(поки )?без вагітності$/i.test(item) ? '' : item;
  if (cycle.outcome !== 'loss') return item;
  const losses = cycle.events.filter(event => event.type === 'loss');
  if (losses.length === 2 && /^дві втрати$/i.test(item)) return '';
  const said = item.match(/^(?:завмерла|викидень|переривання)(?: вагітність)?(?: (на (\S+) тиж\S*))?$/i);
  if (!said || losses.length !== 1 || !LOSS_SAID[losses[0].kind]?.test(item)) return item;
  return said[1] && said[2] !== losses[0].weeks ? said[1] : '';
};
// «Без пологів» нічого не додає до втрати чи «без вагітності».
const IMPLIED_BY_OUTCOME = {
  noPregnancy: /^без (пологів|результату)$/i,
  loss: /^без пологів$/i,
};
const UNKNOWN_DATE_RE = /^(дата невідома|дати невідомі|рік не названо)$/i;
// Скільки було пологів, сказано словами: одна подія може означати кілька пологів,
// тож лічба подій («2 пологи · шість») суперечила б назві.
const COUNT_WORD_RE = /двічі|тричі|двоє|троє|четверо|пʼятеро|шіст|(^|\s)(два|дві|три|чотири|кілька|понад)(\s|$)/i;
const LOSS_IN_NAME = /втрат|завмерл|викид|перериван|позаматков/i;
const NO_RESULT_NEEDED = /^без (переносу|пологів|пункції|вагітності|результату)|^не відбулося$|^зупинена$/i;

const yearsText = (from, to) => {
  if (!from) return '';
  if (to && to.year !== from.year) return `${from.year}–${to.year}`;
  const yearOnly = from.sortKey % 10000 === 0;
  return `${from.approx && yearOnly ? '≈' : ''}${from.year}`;
};

/** День і місяць події словами; рік — лише якщо його не видно з років циклу. */
const dayText = (at, lastYear) => {
  if (!at) return '';
  const month = Math.floor(at.sortKey / 100) % 100;
  const day = at.sortKey % 100;
  const year = at.year === lastYear ? '' : ` ${at.year}`;
  if (!month) return year.trim();
  return `${at.approx ? '≈' : ''}${day ? `${day} ${MONTHS_GENITIVE[month - 1]}` : MONTHS[month - 1]}${year}`;
};

const describeResult = (cycle, name, hidden) => {
  const isDeath = event => event.type === 'delivery' && event.outcome === 'neonatalDeath';
  const births = cycle.events.filter(event => event.type === 'delivery' && !isDeath(event));
  const losses = cycle.events.filter(event => event.type === 'loss' || isDeath(event));
  const lastYear = cycle.to?.year;
  const join = (...parts) => parts.filter(Boolean).join(', ');
  switch (cycle.outcome) {
    case 'birth': {
      const word = /полог/i.test(name) ? '' : 'пологи';
      if (births.length === 1) return join(word, dayText(births[0].at, lastYear));
      const counted = [cycle.title, ...births.map(event => event.label)].some(text => COUNT_WORD_RE.test(text));
      return counted ? word : `${births.length} ${plural(births.length, 'пологи', 'пологи', 'пологів')}`;
    }
    case 'loss': {
      if (losses.length > 1) return `${losses.length} ${plural(losses.length, 'втрата', 'втрати', 'втрат')}`;
      const [loss] = losses;
      const day = dayText(loss.at, lastYear);
      if (isDeath(loss)) return join('дитина не вижила', day);
      const kind = LOSS_LABELS[loss.kind];
      // «Завмерла вагітність» → лише термін і дата; «Вагітність із втратою» → ще й яка.
      const said = LOSS_IN_NAME.test(name) && (!kind || LOSS_SAID[loss.kind].test(name));
      const word = said ? '' : kind || 'втрата';
      return join([word, loss.weeks && `на ${loss.weeks} тиж.`].filter(Boolean).join(' '), day);
    }
    case 'ongoingPregnant': return 'вагітність триває';
    case 'ongoing': return 'триває зараз';
    case 'unknown': return hidden ? '' : 'вагітність, результат не вказано';
    case 'noPregnancy': return 'без вагітності';
    case 'unclear': return hidden ? '' : 'результат не вказано';
    default: return '';
  }
};

/**
 * Заголовок циклу: `name` («Програма 5»), `years` (права колонка), `result`
 * (словом, з днем і місяцем), `details` (те, чого ще не сказано), `place`.
 */
export const describeCycle = cycle => {
  const [head, ...rest] = (cycle.title || KIND_NAMES[cycle.kind]).split(' — ');
  const [base, ...headParts] = head.split(', ');
  const place = [cycle.clinic, cycle.agency, cycle.country]
    .filter(Boolean)
    .filter((item, index, all) => all.findIndex(other => samePlace(other, item)) === index)
    .map(unquote);

  let name = base.trim();
  let years = yearsText(cycle.from, cycle.to);
  const fromYear = cycle.from?.year;
  const toYear = cycle.to?.year;
  let noResult = false;
  const details = [];

  const inlineYear = name.match(/^(.+?) ((?:19|20)\d{2}) року$/);
  if (inlineYear && Number(inlineYear[2]) === fromYear) [, name] = inlineYear;
  if (place.some(item => samePlace(item, name))) name = KIND_NAMES[cycle.kind];

  [...headParts, ...rest.join(' — ').split(', ')].map(item => item.trim()).filter(Boolean).forEach(item => {
    const year = item.match(YEAR_RE);
    if (year) {
      const low = Number(year[1]);
      const high = Number(year[2] || year[1]);
      if (!cycle.from) {
        if (!years) years = item;
        else if (years !== item) details.push(item);
        return;
      }
      // «Весна 2024», «до 2022» точніші за сам рік; місяць із дати події — вже ні.
      const season = /^(весна|літо|осінь|зима|початок|кінець) /i.test(item);
      const yearOnly = cycle.from.sortKey % 10000 === 0;
      if (fromYear === toYear && low === fromYear && (season || (yearOnly && /^(до|після) /i.test(item)))) {
        years = item;
        return;
      }
      if (low >= fromYear && high <= toYear) return;
      // Назва знає ширший період, ніж дати подій: «2019–2020» проти самих пологів 2020.
      if (/^\d/.test(item) && low <= fromYear && high >= toYear) { years = item; return; }
      details.push(item);
      return;
    }
    if (place.some(known => samePlace(known, item))) return;
    if (!cycle.from && UNKNOWN_DATE_RE.test(item)) return;
    if (IMPLIED_BY_OUTCOME[cycle.outcome]?.test(item)) return;
    const left = withoutResult(item, cycle);
    if (!left) return;
    if (NO_RESULT_NEEDED.test(item)) noResult = true;
    details.push(unquote(left));
  });
  if (KIND_IN_NAME[cycle.kind] && !KIND_IN_NAME[cycle.kind].test(name)) details.unshift(KIND_HINTS[cycle.kind]);

  // «Спроби в «Сан Тревел»», «пологи в Чехії» — місце вже назване.
  const said = [name, ...details].map(placeKey).join('|');
  const restPlace = place.filter(item => !said.includes(placeKey(item).slice(0, -1)));

  return {
    name: capitalize(name),
    years,
    result: capitalize(describeResult(cycle, name, noResult || /підготовк/i.test(name))),
    details,
    place: restPlace,
  };
};

const TRANSFER_NAME = /перенос|спроб|біохімічн/i;
const TRANSFER_SAID = {
  pregnancy: text => /прижи|вдал|вагітн|двійн|трійн/i.test(text) && !/не прижи|невдал/i.test(text),
  negative: text => /не прижи|невдал|негатив/i.test(text),
  biochemical: text => /біохім/i.test(text),
  ectopic: text => /позаматк/i.test(text),
  miscarriage: text => /викид/i.test(text),
  cancelled: text => /скас|не відбу/i.test(text),
};
const CHILD_RE = /^((перш|друг|трет|четверт|старш|молодш|менш|здоров)[а-яіїєґ]+ )?(син|доньк|дівч|хлоп|дитин)|^(двійн|трійн|двоє|троє|четверо|пʼятеро)/i;
const DEATH_RE = /померл|не вижи|загин/i;
const STIMULATION_NAME = /стимул|донаці|пункці|дифер|золад|біопс|гістероскоп|підготов|протизапл/i;

/** Обовʼязкова назва події, коли опису немає або з нього не видно, що це. */
const genericTitle = event => {
  const outcome = TRANSFER_OUTCOME_LABELS[event.outcome];
  const loss = LOSS_LABELS[event.kind];
  switch (event.type) {
    case 'transfer': return `Перенос${outcome ? ` — ${outcome}` : ''}`;
    case 'loss': return `Втрата${loss ? ` — ${loss}` : ''}`;
    case 'delivery': return event.outcome === 'neonatalDeath' ? 'Пологи — дитина не вижила' : 'Пологи';
    case 'pregnancy': return 'Вагітність';
    case 'complication': return event.outcome === 'none' ? 'Без ускладнень' : 'Ускладнення';
    case 'program': return 'Програма';
    case 'stimulation': return 'Стимуляція';
    default: return '';
  }
};

/** Назва з самого опису, якщо він уже каже, що це за подія й чим закінчилась. */
const titleFromLabel = (event, head) => {
  switch (event.type) {
    case 'transfer': {
      if (!TRANSFER_NAME.test(head)) return '';
      if (TRANSFER_SAID[event.outcome]?.(head)) return head;
      const outcome = TRANSFER_OUTCOME_LABELS[event.outcome];
      return outcome && !head.includes(' — ') ? `${head} — ${outcome}` : '';
    }
    case 'loss': return LOSS_SAID[event.kind]?.test(head) ? head : '';
    case 'delivery':
      if (event.outcome === 'neonatalDeath') return DEATH_RE.test(head) ? head : '';
      if (/пологи|кесар|народ/i.test(head)) return head;
      return CHILD_RE.test(head) ? `Пологи — ${decapitalize(head)}` : '';
    case 'pregnancy':
      if (/вагітн/i.test(head)) return head;
      return CHILD_RE.test(head) || /^один плід/i.test(head) ? `Вагітність — ${decapitalize(head)}` : '';
    default: return '';
  }
};

/**
 * Рядок події: `title` (виділений), `text` (решта опису), `details` (тижні,
 * вага, ембріони — лише ті, яких у описі немає), `plain` — другорядна подія без
 * виділеної назви; тоді `type` каже читачу екрана, що це.
 */
export const describeEvent = event => {
  let label = event.label;
  if (!event.at) label = label.replace(/[;,]?\s*(дату|дати|дат)( й)? не названо$/i, '');
  if (event.type === 'transfer' && event.outcome === 'unknown') {
    label = label.replace(/[;,]\s*результат( прямо)? не названо$/i, '');
  }
  const has = pattern => new RegExp(pattern, 'i').test(event.label);
  const details = [
    event.embryos && !has(`(^|\\D)${escapeRe(event.embryos)}[ -][^;]{0,16}ембріон`)
      ? `${event.embryos} ${plural(Number(event.embryos) || 5, 'ембріон', 'ембріони', 'ембріонів')}` : '',
    event.weeks && !has(`(^|[^\\d+])${escapeRe(event.weeks)}(-?[а-яіїє]{1,3})? тиж`) ? `${event.weeks} тиж.` : '',
    event.weight && !has(escapeRe(event.weight)) ? `${event.weight} г` : '',
  ].filter(Boolean);

  const [head, ...tail] = label.split('; ');
  const own = titleFromLabel(event, head);
  if (own) return { title: capitalize(own), text: capitalize(tail.join('; ')), details, plain: false };

  const minor = event.type === 'program' || event.type === 'note'
    || (event.type === 'complication' && event.outcome !== 'none')
    || (event.type === 'stimulation' && STIMULATION_NAME.test(label));
  if (label && minor) return { title: '', text: capitalize(label), details, plain: true, type: genericTitle(event) };
  return { title: genericTitle(event), text: capitalize(label), details, plain: false };
};
