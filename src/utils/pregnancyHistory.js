/**
 * Історія вагітностей кандидатки — один обʼєкт під карткою.
 *
 * Чому окремий ключ, а не ще одне поле анкети: історію складає адмін (або
 * раннер) з нотаток — особистої нотатки адміна й нотатки інспектора, де кожен
 * перенос, вагітність, втрата, пологи чи ускладнення вже лежать рядками-
 * джерелами (`transfer`, `pregnancy`, `loss`, `delivery`, `complication`,
 * `program`). Видимість та сама, що в нотатки інспектора: лише адміни. Тому
 * сховище — `multiData/pregnancyHistory/{cardId}`, поруч із
 * `multiData/inspectorNotes/{cardId}`, а не в анкеті, яку читає сама людина.
 *
 * Формат — обʼєкт із ключами замість масивів (як `stimulationSchedule`): RTDB
 * масиви зберігає як обʼєкти з числовими ключами, і вставка в середину
 * переписувала б усі наступні елементи.
 *
 *   {
 *     updatedAt: 1797600000000,
 *     cycles: {
 *       c01: {
 *         kind: 'own' | 'surrogacy' | 'donation' | 'other',
 *         title: 'Програма 1 — Клініка А',
 *         clinic, agency, country, note,             // необовʼязкові
 *         status: 'ongoing',                          // лише для поточної
 *         certainty: 'verify',                        // дані суперечливі
 *         events: {
 *           e01: { type: 'transfer', at: '2024-09', outcome: 'pregnancy', embryos: 1 },
 *           e02: { type: 'complication', at: '~2024-11', label: 'кровотеча, 8 днів у лікарні' },
 *           e03: { type: 'delivery', at: '2025-06-05', weight: '4200', label: 'хлопчик' },
 *         },
 *       },
 *     },
 *     verify: { v01: 'Що перевірити' },
 *   }
 *
 * `at` — `YYYY-MM-DD`, `YYYY-MM` або `YYYY`, з `~` для оцінки; цикл без
 * жодної дати стоїть після попереднього в записі (`orderCycles`).
 */

export const PREGNANCY_HISTORY_ROOT = 'multiData/pregnancyHistory';
export const pregnancyHistoryPath = cardId => `${PREGNANCY_HISTORY_ROOT}/${cardId}`;

export const EVENT_TYPES = Object.freeze([
  'program', 'stimulation', 'transfer', 'pregnancy', 'complication', 'loss', 'delivery', 'note',
]);
export const CYCLE_KINDS = Object.freeze(['own', 'surrogacy', 'donation', 'other']);
export const TRANSFER_SUCCESS = 'pregnancy';
const TRANSFER_FAILED = new Set(['negative', 'biochemical', 'ectopic', 'miscarriage']);

// Пауза між циклами від стількох місяців показується окремим рядком,
// щоб довга перерва була видна на лінії, а не губилась між двома датами.
// Рахуємо місяці, а не різницю років: грудень → березень через рік — це
// 15 місяців, а не «пауза 2 р.».
export const LONG_PAUSE_MONTHS = 24;

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const cleanString = value => (typeof value === 'string' || typeof value === 'number'
  ? String(value).trim()
  : '');

const AT_RE = /^~?\d{4}(-\d{2}(-\d{2})?)?$/;

/** `'~2023-06'` → `{ sortKey: 20230600, approx: true, text: '≈06.2023' }`. */
export const parseAt = raw => {
  const value = cleanString(raw);
  if (!AT_RE.test(value)) return null;
  const approx = value.startsWith('~');
  const [year, month, day] = value.replace('~', '').split('-');
  const sortKey = Number(year) * 10000 + Number(month || 0) * 100 + Number(day || 0);
  const text = day ? `${day}.${month}.${year}` : month ? `${month}.${year}` : year;
  const monthIndex = Number(year) * 12 + Math.max(Number(month || 1), 1) - 1;
  return { sortKey, approx, year: Number(year), monthIndex, text: `${approx ? '≈' : ''}${text}` };
};

/** Обʼєкт або масив → упорядкований за ключем масив `[key, value]`. */
const entriesOf = value => {
  if (Array.isArray(value)) return value.map((item, index) => [String(index), item]);
  if (!isPlainObject(value)) return [];
  return Object.entries(value).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
};

const normalizeEvent = (key, raw) => {
  if (!isPlainObject(raw)) return null;
  const type = EVENT_TYPES.includes(raw.type) ? raw.type : 'note';
  const at = parseAt(raw.at);
  return {
    key,
    type,
    at,
    label: cleanString(raw.label),
    outcome: cleanString(raw.outcome),
    embryos: cleanString(raw.embryos),
    weeks: cleanString(raw.weeks),
    weight: cleanString(raw.weight),
    kind: cleanString(raw.kind),
    certainty: raw.certainty === 'verify' ? 'verify' : '',
  };
};

/**
 * Події одного циклу в хронологічному порядку. Подія без дати стоїть там,
 * де її поставив автор (після попередньої датованої) — сортування стабільне.
 */
const sortEvents = events => {
  let lastKey = 0;
  return events
    .map((event, index) => {
      if (event.at) lastKey = event.at.sortKey;
      return { event, index, sortKey: event.at ? event.at.sortKey : lastKey };
    })
    .sort((a, b) => a.sortKey - b.sortKey || a.index - b.index)
    .map(item => item.event);
};

/**
 * Фаза рядка на лінії: `prep` — підготовка й невдалі спроби (тонка пунктирна
 * лінія), `pregnant` — від вдалого переносу до пологів чи втрати включно
 * (суцільна кольорова). Після пологів чи втрати цикл знову в `prep`: наступна
 * спроба в тій самій програмі починає нову вагітність, а не продовжує стару.
 */
const assignPhases = events => {
  let phase = 'prep';
  return events.map(event => {
    if (phase === 'prep') {
      const starts = (event.type === 'transfer' && event.outcome === TRANSFER_SUCCESS)
        || event.type === 'pregnancy';
      if (starts) phase = 'pregnant';
    }
    const current = phase;
    if (phase === 'pregnant' && (event.type === 'delivery' || event.type === 'loss')) phase = 'prep';
    // `phaseAfter` — вигляд відрізка лінії під подією, до наступної.
    return { ...event, phase: current, phaseAfter: phase };
  });
};

// Донорство не має на меті вагітності, тож її відсутність — не невдача:
// без цього кожна донація читалась би червоним «без вагітності».
const cycleOutcome = (events, status, kind, title) => {
  if (events.some(event => event.type === 'delivery' && event.outcome !== 'neonatalDeath')) return 'birth';
  if (events.some(event => event.type === 'delivery' || event.type === 'loss')) return 'loss';
  if (status === 'ongoing') {
    return events.some(event => event.phase === 'pregnant') ? 'ongoingPregnant' : 'ongoing';
  }
  if (events.some(event => event.phase === 'pregnant')) return 'unknown';
  if (kind === 'donation') return 'donation';
  // «Без вагітності» — лише коли перенос не вдався чи скасований (або так сказано
  // в назві). «Програму завершила» чи сам токсикоз — це невідомий результат.
  const failed = events.some(event => event.type === 'transfer'
    && (TRANSFER_FAILED.has(event.outcome) || event.outcome === 'cancelled'));
  const undecided = events.some(event => event.type === 'transfer'
    && !TRANSFER_FAILED.has(event.outcome) && event.outcome !== 'cancelled');
  if ((failed && !undecided) || /без вагітності/i.test(title)) return 'noPregnancy';
  return 'unclear';
};

/**
 * Датовані цикли — за датою; цикл без дати стоїть одразу після циклу, що йде
 * перед ним у записі (автор складає запис у логічному порядку: програма 1 перед
 * програмою 2). Якщо перед ним нічого немає — на самому початку.
 */
const orderCycles = cycles => {
  const ordered = cycles
    .filter(cycle => cycle.from)
    .sort((a, b) => a.from.sortKey - b.from.sortKey);
  cycles.forEach((cycle, index) => {
    if (cycle.from) return;
    ordered.splice(index > 0 ? ordered.indexOf(cycles[index - 1]) + 1 : 0, 0, cycle);
  });
  return ordered;
};

export const normalizePregnancyHistory = raw => {
  if (!isPlainObject(raw)) return { cycles: [], verify: [], updatedAt: 0 };
  const cycles = entriesOf(raw.cycles)
    .map(([key, cycle]) => {
      if (!isPlainObject(cycle)) return null;
      const events = assignPhases(sortEvents(
        entriesOf(cycle.events).map(([eventKey, event]) => normalizeEvent(eventKey, event)).filter(Boolean),
      ));
      const status = cycle.status === 'ongoing' ? 'ongoing' : '';
      const dated = events.filter(event => event.at);
      const from = parseAt(cycle.from) || dated[0]?.at || null;
      const to = dated.length ? dated[dated.length - 1].at : from;
      return {
        key,
        kind: CYCLE_KINDS.includes(cycle.kind) ? cycle.kind : 'other',
        title: cleanString(cycle.title),
        clinic: cleanString(cycle.clinic),
        agency: cleanString(cycle.agency),
        country: cleanString(cycle.country),
        note: cleanString(cycle.note),
        certainty: cycle.certainty === 'verify' ? 'verify' : '',
        status,
        from,
        to,
        events,
        outcome: cycleOutcome(events, status, cycle.kind, cleanString(cycle.title)),
      };
    })
    .filter(Boolean);
  return {
    cycles: orderCycles(cycles),
    verify: entriesOf(raw.verify).map(([, text]) => cleanString(text)).filter(Boolean),
    updatedAt: Number(raw.updatedAt) || 0,
  };
};

/**
 * Рядки лінії: цикли з паузами між ними (`{ type: 'pause', fromYear, toYear }`).
 * Поруч із циклом без дати паузи немає: він міг бути саме в цьому проміжку.
 */
export const buildTimelineRows = history => {
  const rows = [];
  history.cycles.forEach((cycle, index) => {
    const previous = history.cycles[index - 1];
    if (previous?.from && cycle.from) {
      const end = previous.to || previous.from;
      const fromYear = end.year;
      const toYear = cycle.from.year;
      if (cycle.from.monthIndex - end.monthIndex >= LONG_PAUSE_MONTHS) {
        rows.push({ type: 'pause', key: `pause-${cycle.key}`, fromYear, toYear, years: toYear - fromYear });
      }
    }
    rows.push({ type: 'cycle', key: cycle.key, cycle });
  });
  return rows;
};

/** Короткий підсумок над лінією: скільки пологів, переносів, втрат, ускладнень. */
export const summarizePregnancyHistory = history => {
  const all = history.cycles;
  const events = all.flatMap(cycle => cycle.events.map(event => ({ event, cycle })));
  const count = predicate => events.filter(predicate).length;
  const births = ({ event }) => event.type === 'delivery' && event.outcome !== 'neonatalDeath';
  return {
    surrogacyBirths: count(item => births(item) && item.cycle.kind === 'surrogacy'),
    ownBirths: count(item => births(item) && item.cycle.kind === 'own'),
    transfers: count(({ event }) => event.type === 'transfer' && event.outcome !== 'cancelled'),
    successfulTransfers: count(({ event }) => event.type === 'transfer' && event.outcome === TRANSFER_SUCCESS),
    failedTransfers: count(({ event }) => event.type === 'transfer' && TRANSFER_FAILED.has(event.outcome)),
    cancelledTransfers: count(({ event }) => event.type === 'transfer' && event.outcome === 'cancelled'),
    losses: count(({ event }) => event.type === 'loss'
      || (event.type === 'delivery' && event.outcome === 'neonatalDeath')),
    complications: count(({ event }) => event.type === 'complication' && event.outcome !== 'none'),
    surrogacyPrograms: all.filter(cycle => cycle.kind === 'surrogacy').length,
    ongoing: all.find(cycle => cycle.status === 'ongoing') || null,
  };
};

export const isPregnancyHistoryEmpty = history => !history.cycles.length;

/**
 * Синтетичний приклад — для перегляду вигляду лінії без справжніх даних.
 * Вигадані клініки й дати; жодна жива картка так не виглядає.
 */
export const SYNTHETIC_PREGNANCY_HISTORY = Object.freeze({
  updatedAt: 1797600000000,
  cycles: {
    c01: {
      kind: 'own',
      title: 'Власна вагітність — син',
      events: {
        e01: { type: 'delivery', at: '2008-05', label: 'син, природні пологи', weeks: '40', weight: '3500' },
      },
    },
    c02: {
      kind: 'own',
      title: 'Власна вагітність — донька',
      events: {
        e01: { type: 'complication', at: '2013-03', label: 'токсикоз до 16 тиж.' },
        e02: { type: 'delivery', at: '2013-10', label: 'донька', weeks: '39', weight: '3300' },
      },
    },
    c03: {
      kind: 'surrogacy',
      title: 'Програма 1',
      clinic: 'Клініка «Альфа»',
      events: {
        e01: { type: 'transfer', at: '2019-02', outcome: 'negative', embryos: '1', label: 'перший перенос' },
        e02: { type: 'transfer', at: '2019-04', outcome: 'pregnancy', embryos: '2', label: 'другий перенос' },
        e03: { type: 'pregnancy', at: '2019-05', label: 'двійня, серцебиття' },
        e04: { type: 'complication', at: '2019-09', label: 'ІЦН — шов на 24 тиж.' },
        e05: { type: 'delivery', at: '2019-12', label: 'двійня, кесарів розтин', weeks: '36', weight: '2600/2400' },
      },
    },
    c04: {
      kind: 'surrogacy',
      title: 'Програма 2',
      clinic: 'Клініка «Бета»',
      events: {
        e01: { type: 'transfer', at: '2021-03', outcome: 'pregnancy', embryos: '1' },
        e02: { type: 'loss', at: '2021-05', kind: 'missed', weeks: '9', label: 'завмерла на 9 тиж.' },
        e03: { type: 'transfer', at: '2021-09', outcome: 'biochemical', embryos: '1' },
        e04: { type: 'transfer', at: '2021-11', outcome: 'cancelled', label: 'тонкий ендометрій — скасовано' },
      },
    },
    c05: {
      kind: 'surrogacy',
      title: 'Програма 3',
      clinic: 'Клініка «Гамма»',
      status: 'ongoing',
      events: {
        e01: { type: 'program', at: '2025-10', label: 'старт підготовки' },
        e02: { type: 'transfer', at: '2026-01', outcome: 'negative', embryos: '1' },
        e03: { type: 'transfer', at: '2026-04', outcome: 'pregnancy', embryos: '1' },
        e04: { type: 'pregnancy', at: '2026-05', label: 'серцебиття, 7 тиж.' },
        e05: { type: 'complication', at: '2026-06', label: 'алергія на препарат — замінено' },
        e06: { type: 'pregnancy', at: '2026-11', weeks: '33', label: 'ПДР ≈ січень 2027' },
      },
    },
  },
  verify: {
    v01: 'Приклад: вага дітей у різних повідомленнях різниться.',
  },
});

// Поля, які знає лінія. Правила бази інші поля циклу й події пропускають, але
// лінія їх не покаже — тож редактор попереджає про них (найчастіше це опечатка).
const KNOWN_CYCLE_FIELDS = new Set([
  'kind', 'title', 'clinic', 'agency', 'country', 'note', 'status', 'certainty', 'from', 'events',
]);
const KNOWN_EVENT_FIELDS = new Set([
  'type', 'at', 'outcome', 'embryos', 'weeks', 'weight', 'kind', 'label', 'certainty',
]);
const TOP_LEVEL_FIELDS = new Set(['updatedAt', 'source', 'cycles', 'verify']);
// RTDB не приймає ці символи в ключах, а суто числові ключі (`"0"`, `"1"`)
// повертає масивом — після перечитування такий обʼєкт уже не той, що вставили.
const BAD_KEY_RE = /[.$#[\]/]|^\d+$/;
const BAD_KEY_MESSAGE = 'ключ не може містити . $ # [ ] / чи бути лише числом (пишіть c01, e01, v01)';
const hasEntries = value => isPlainObject(value) && Object.keys(value).length > 0;

/**
 * Перевірка вставленого JSON історії перед записом — ті самі вимоги, що
 * `database.rules.json` (`multiData/pregnancyHistory`), щоб відмова бази не
 * була першим повідомленням про помилку. `errors` блокують запис, `warnings`
 * — ні (поле, якого лінія не знає, нерозпізнана дата). `value` — обʼєкт, що
 * піде в базу, з `updatedAt` на момент перевірки.
 */
export const validatePregnancyHistoryInput = (text, now = Date.now()) => {
  const errors = [];
  const warnings = [];
  let parsed;
  try {
    parsed = JSON.parse(String(text || ''));
  } catch (error) {
    return { value: null, errors: [`Це не JSON: ${error.message}`], warnings };
  }
  if (!isPlainObject(parsed)) return { value: null, errors: ['Очікується обʼєкт { … }.'], warnings };

  Object.keys(parsed).forEach(key => {
    if (!TOP_LEVEL_FIELDS.has(key)) errors.push(`Зайве поле верхнього рівня «${key}» (дозволено: updatedAt, source, cycles, verify).`);
  });
  if (parsed.source !== undefined && (typeof parsed.source !== 'string' || parsed.source.length > 500)) {
    errors.push('source — рядок до 500 знаків.');
  }
  if (!hasEntries(parsed.cycles)) {
    errors.push('cycles — обʼєкт з хоча б одним циклом ({ "c01": { … } }).');
  } else {
    Object.entries(parsed.cycles).forEach(([cycleKey, cycle]) => {
      const where = `cycles.${cycleKey}`;
      if (BAD_KEY_RE.test(cycleKey)) errors.push(`${where}: ${BAD_KEY_MESSAGE}`);
      if (!isPlainObject(cycle)) { errors.push(`${where}: має бути обʼєктом.`); return; }
      if (!CYCLE_KINDS.includes(cycle.kind)) errors.push(`${where}.kind: одне з ${CYCLE_KINDS.join(', ')}.`);
      Object.keys(cycle).forEach(field => {
        if (!KNOWN_CYCLE_FIELDS.has(field)) warnings.push(`${where}.${field}: лінія це поле не показує.`);
      });
      if (cycle.from !== undefined && !parseAt(cycle.from)) warnings.push(`${where}.from: дата не розпізнана.`);
      if (!hasEntries(cycle.events)) {
        errors.push(`${where}.events — обʼєкт з хоча б однією подією.`);
        return;
      }
      Object.entries(cycle.events).forEach(([eventKey, event]) => {
        const at = `${where}.events.${eventKey}`;
        if (BAD_KEY_RE.test(eventKey)) errors.push(`${at}: ${BAD_KEY_MESSAGE}`);
        if (!isPlainObject(event)) { errors.push(`${at}: має бути обʼєктом.`); return; }
        if (!EVENT_TYPES.includes(event.type)) errors.push(`${at}.type: одне з ${EVENT_TYPES.join(', ')}.`);
        Object.keys(event).forEach(field => {
          if (!KNOWN_EVENT_FIELDS.has(field)) warnings.push(`${at}.${field}: лінія це поле не показує.`);
        });
        if (event.at !== undefined && !parseAt(event.at)) {
          warnings.push(`${at}.at: «${event.at}» — не YYYY-MM-DD, YYYY-MM чи YYYY (з ~ для оцінки).`);
        }
      });
    });
  }
  if (parsed.verify !== undefined) {
    if (!isPlainObject(parsed.verify)) {
      errors.push('verify — обʼєкт рядків ({ "v01": "…" }).');
    } else {
      Object.entries(parsed.verify).forEach(([key, line]) => {
        if (BAD_KEY_RE.test(key)) errors.push(`verify.${key}: ${BAD_KEY_MESSAGE}`);
        if (typeof line !== 'string' || !line.length || line.length > 2000) errors.push(`verify.${key}: непорожній рядок до 2000 знаків.`);
      });
    }
  }
  return { value: errors.length ? null : { ...parsed, updatedAt: now }, errors, warnings };
};

const objectFromArray = value => (Array.isArray(value)
  ? Object.fromEntries(value.map((item, index) => [String(index), item]).filter(([, item]) => item != null))
  : value);

/**
 * Історія з бази → текст для редактора. Якщо колись записали числові ключі,
 * RTDB віддає масиви; повертаємо їм вигляд обʼєкта, щоб збережене можна було
 * відкрити й виправити, а не отримати помилку «cycles — обʼєкт».
 */
export const pregnancyHistoryToEditorText = history => {
  if (!isPlainObject(history)) return '';
  const cycles = objectFromArray(history.cycles);
  const copy = { ...history };
  if (isPlainObject(cycles)) {
    copy.cycles = Object.fromEntries(Object.entries(cycles).map(([key, cycle]) => [
      key,
      isPlainObject(cycle) ? { ...cycle, events: objectFromArray(cycle.events) } : cycle,
    ]));
  }
  if (history.verify !== undefined) copy.verify = objectFromArray(history.verify);
  return JSON.stringify(copy, null, 2);
};

// Однаковість циклу чи рядка — за вмістом: порядок полів у RTDB інший, ніж у
// вставленому JSON, а масив і обʼєкт із числовими ключами — той самий запис.
const contentKey = value => {
  const plain = objectFromArray(value);
  if (!isPlainObject(plain)) return JSON.stringify(value ?? null);
  return `{${Object.keys(plain).sort().map(key => `${JSON.stringify(key)}:${contentKey(plain[key])}`).join(',')}}`;
};

const appendUnderFreeKeys = (target, source, prefix) => {
  const merged = Object.fromEntries(entriesOf(target).filter(([, value]) => value != null));
  const known = new Set(Object.values(merged).map(contentKey));
  let number = 1;
  let added = 0;
  entriesOf(source).forEach(([, value]) => {
    if (value == null || known.has(contentKey(value))) return;
    while (`${prefix}${String(number).padStart(2, '0')}` in merged) number += 1;
    merged[`${prefix}${String(number).padStart(2, '0')}`] = value;
    known.add(contentKey(value));
    added += 1;
  });
  return { merged, added };
};

/**
 * План переносу історії з `sourceCardId` на `targetCardId` (дубль закривають):
 * цикли й рядки «Перевірити» отримувача лишаються під своїми ключами, з дубля
 * додається лише те, чого в отримувача немає, під вільними ключами. З дубля
 * історія знімається завжди, як і нотатка інспектора.
 */
export const planPregnancyHistoryTransfer = ({ sourceCardId, targetCardId, source, target }) => {
  const patch = {};
  if (!sourceCardId || !targetCardId || sourceCardId === targetCardId || !isPlainObject(source)) return { patch, moved: 0 };
  const cycles = appendUnderFreeKeys(target?.cycles, source.cycles, 'c');
  const verify = appendUnderFreeKeys(target?.verify, source.verify, 'v');
  if (cycles.added || verify.added) {
    const origin = target?.source || source.source;
    patch[pregnancyHistoryPath(targetCardId)] = {
      ...(isPlainObject(target) ? target : {}),
      ...(origin ? { source: origin } : {}),
      cycles: cycles.merged,
      ...(Object.keys(verify.merged).length ? { verify: verify.merged } : {}),
      updatedAt: Math.max(Number(source.updatedAt) || 0, Number(target?.updatedAt) || 0) || Date.now(),
    };
  }
  patch[pregnancyHistoryPath(sourceCardId)] = null;
  return { patch, moved: cycles.added + verify.added };
};

/** Рядки історії для таблиці порівняння: назва циклу й скільки в ньому подій. */
export const describePregnancyHistory = history => {
  if (!isPlainObject(history)) return [];
  const cycles = entriesOf(history.cycles).filter(([, cycle]) => isPlainObject(cycle)).map(([key, cycle]) => (
    `${cleanString(cycle.title) || key} · подій: ${entriesOf(cycle.events).filter(([, event]) => event != null).length}`
  ));
  const verify = entriesOf(history.verify).filter(([, line]) => line != null).length;
  return verify ? [...cycles, `Перевірити: ${verify}`] : cycles;
};
