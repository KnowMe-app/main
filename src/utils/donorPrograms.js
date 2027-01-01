/**
 * Програми агенцій і клінік — що саме вони пропонують донорці чи сурогатній
 * мамі.
 *
 * Досі агенція казала про себе лише «Про себе», а донорка бачила в стрічці її
 * зріст і вагу. Пропозиції ж жили в чатах картинками: «до 35 років, можна з
 * 1 КР, 20 000 $ + 500 $ щомісяця, перенос 400 $, КС +2 000 $». Одна агенція
 * веде кілька програм одночасно — в Україні й у Грузії, для різного віку, з
 * різними доплатами, — і в чаті їх розрізняють лише за кольором картинки.
 *
 * Тут програма — окремий запис зі своїми вимогами, виплатами, можливими
 * доплатами й тим, що агенція покриває. Лежать програми не в анкеті й не в
 * картці стрічки, а окремо — `multiData/programs/{uid}` (`utils/programsStore`):
 * вони не приватні, тож відкриті кожному авторизованому, а картка несе про них
 * сам лише час останньої зміни (`programsAt`) — щоб кеш браузера знав, чи
 * його копія ще чинна.
 *
 * Модуль чистий: жодної мережі, лише форма даних і правила порівняння.
 * Програми картки, прочитані окремо, він бере через `setCardProgramsLookup`.
 */

import {
  DEFAULT_PROGRAM_CURRENCY,
  convertProgramAmount,
  normalizeProgramMoney,
  programMoneyInUsd,
} from './programCurrency';
import { listProfileRoles, listViewerRoles } from './matchingPeerVisibility';
import { resolveOblastFromPlace } from './profileNormalization';
import { monthsSinceDate, readDeliveryDateParts } from './deliveryRecency';
import { PARENT_DONOR_WISH_FIELDS, describeWishTokens, evaluateRequiredLook } from './donorLooks';

export const PROGRAM_TYPES = Object.freeze(['ed', 'sm']);

/**
 * Хто веде програми картки. Вузол програм один на картку
 * (`multiData/programs/{uid}`), тож і власник у нього один: організація, якщо
 * вона є серед ролей людини, інакше біологічні батьки. Так само вирішує
 * «Мій профіль», ставлячи редактор програм в анкету цієї ролі
 * (`programsRole`), — і за цим же переліком стрічка рахує програми картки:
 * рядок (`CardRoleBlock`), дочитування (`ensureProgramsForCards`), фільтр
 * «Виплата» й сортування. Поки батьків знав лише рядок, решта вважала їхню
 * картку такою, що програм не має зовсім.
 */
// `pp` — роль старих анкет батьків (`matchingPeerVisibility`): картка з нею й
// `programsAt` інакше випадала б з усього, що питає цей перелік, — програми не
// дочитувались, рядок їх не малював, а фільтр «Виплата» вважав, що їх немає.
export const PROGRAMS_OWNER_ROLES = Object.freeze(['ag', 'cl', 'ip', 'pp']);
const ORGANISATION_PROGRAM_ROLES = Object.freeze(['ag', 'cl']);
const PARENT_PROGRAM_ROLES = Object.freeze(['ip', 'pp']);

export const resolveProgramsOwnerRole = roles => {
  const list = Array.isArray(roles) ? roles : [];
  return list.find(role => ORGANISATION_PROGRAM_ROLES.includes(role))
    || PARENT_PROGRAM_ROLES.find(role => list.includes(role))
    || '';
};

/** Чи несе картка роль, яка веде програми. */
export const hasVisibleProgramsOwnerRole = card => {
  const roles = listProfileRoles(card);
  // Legacy/program-only fixtures have no projected role. An explicit role is
  // authoritative: a card that shows only a person role has no programs.
  return !roles.length || roles.some(role => PROGRAMS_OWNER_ROLES.includes(role));
};

/**
 * Чи сховала людина саме ту анкету, якій належать програми.
 *
 * Сховану роль картка не несе, а з нею — і програм цієї ролі: агенція, яка ще
 * й шукає донорку як батьки, ховає агентську анкету — і програми агенції мусять
 * зникнути разом з нею, а не перейти до батьків, які в картці лишились. Тому
 * тоді в картці немає й версії програм (`programsAt`): її знімають писачі
 * картки (`buildMatchingCardProjection`, `syncMatchingCardIndex`) і не ставить
 * писач програм (`saveCardPrograms` з `advertise: false`).
 *
 * Сховати всі ролі не можна — тоді картка лишає всі, і програми теж.
 */
export const isProgramsOwnerRoleHidden = (roles, hiddenRoles) => {
  const list = Array.isArray(roles) ? roles : [];
  const hidden = Array.isArray(hiddenRoles) ? hiddenRoles : [];
  const owner = resolveProgramsOwnerRole(list);
  if (!owner || !hidden.includes(owner)) return false;
  return list.some(role => !hidden.includes(role));
};

export const PROGRAM_TYPE_LABELS = Object.freeze({
  ed: 'Донор ооцитів',
  sm: 'Сурогатна мати',
});

/**
 * Назва програми як пропозиції, а не ролі людини. «Донор ооцитів» у шапці
 * програми читався як підпис самої агенції («хто це»), тож заголовок
 * програми каже, кого агенція шукає. «Донорство ооцитів» тут теж стояло — і
 * пішло на прохання власниці продукту: програма — це оголошення агенції, і
 * читається воно як «Шукаємо донора ооцитів — 2 800 $».
 */
export const PROGRAM_OFFER_LABELS = Object.freeze({
  ed: 'Шукаємо донора ооцитів',
  sm: 'Шукаємо сурогатну маму',
});

/**
 * Виплати за типом програми. Перша — основна виплата (`final`), решта —
 * виплати понад неї: досвід, повторна донація, щомісячні, перенос, КС, двійня.
 *
 * Вид основної суми (`payKind`: за цикл, фінальна, загальна, «гарантовано +
 * до …») агенція тут вибирала сама — і прибраний на прохання власниці
 * продукту: рахунок від нього не залежав, а три відповіді з поясненнями
 * стояли над єдиним полем суми. Основна виплата тепер одна й рахується як
 * фінальна; старі `payKind` і `payMax` нормалізація не читає.
 *
 * Виплата понад основну буває двох родів (`isGuaranteedPayment`):
 * **гарантована** (щомісячні, перенос, підписання договору — їх отримує
 * кожна) входить у суму програми сама, а **додаткова** (КС, двійня, досвід)
 * стоїть у картці перемикачем, типово знятим: кандидатка відмічає те, що її
 * стосується, і бачить, на скільки сума може зрости. Поки в суму йшло все,
 * заголовок обіцяв гроші за двійню кожній.
 */
export const PROGRAM_PAYMENT_FIELDS = Object.freeze({
  ed: Object.freeze([
    { key: 'final', label: 'Винагорода за цикл' },
    { key: 'experience', label: 'Доплата за досвід' },
    { key: 'repeat', label: 'Повторна донація' },
  ]),
  sm: Object.freeze([
    { key: 'final', label: 'Фінальна виплата' },
    { key: 'monthly', label: 'Щомісячно' },
    { key: 'transfer', label: 'Перенос ембріона' },
    { key: 'contract', label: 'Підписання договору' },
    { key: 'cSection', label: 'Кесарів розтин' },
    { key: 'twins', label: 'Двійня' },
    { key: 'firstTry', label: 'Вагітність з першої спроби' },
    { key: 'experience', label: 'Доплата за досвід СМ' },
  ]),
});

/**
 * Загальна сума за програму, введена агенцією рукою. Нові програми її не
 * пишуть — суму рахує `programBreakdown` з самих виплат, — а старі записи
 * без жодної окремої виплати показуються через неї.
 */
export const PROGRAM_TOTAL_FIELD = 'total';

/**
 * Щомісячна виплата сама по собі нічого не каже про заробіток: «500 $
 * щомісяця» — це 4 000 $ за вісім місяців. Тож поруч із сумою лежить
 * кількість місяців (`payments.monthly.months`), а коли агенція її не
 * вказала, рахунок бере 8 місяців (з 10.12, на прохання власниці) і робить суму «≈».
 */
export const DEFAULT_MONTHLY_MONTHS = 8;
export const MAX_MONTHLY_MONTHS = 24;

/** Відомі виплати понад основну — усе, крім основної суми. */
export const listExtraPaymentFields = type => (PROGRAM_PAYMENT_FIELDS[type] || []).filter(field => field.key !== 'final');

/*
 * До якої програми стосується назва доплати. Словник назв
 * (`multiData/programTerms`) спільний для всіх агенцій і типу не знає, тож
 * програмі СМ підказувало «Повторну пункцію», а донорській — «Двійню».
 * Тип читається зі слів назви: пункція, ооцити, стимуляція бувають лише в
 * донорки; перенос, вагітність, пологи, двійня — лише в сурогатної мами.
 * Назва без таких слів («За досвід», «Після обстеження») годиться обом.
 */
const DONOR_TERM_PATTERN = /пункц|ооцит|яйцекліт|клітин|фолікул|стимуляц|донац|донор|кріо/i;
const SURROGACY_TERM_PATTERN = /перенос|ембріон|вагітн|пологи|пологів|двійн|трійн|кесар|(^|[^а-яіїєґa-z])(кс|см)($|[^а-яіїєґa-z])|сурогат|одяг|щомісяч|скринінг|узд/i;

export const classifyProgramPaymentTerm = label => {
  const text = String(label || '');
  const donor = DONOR_TERM_PATTERN.test(text);
  const surrogacy = SURROGACY_TERM_PATTERN.test(text);
  if (donor === surrogacy) return null;
  return donor ? 'ed' : 'sm';
};

export const isPaymentTermForProgramType = (label, type) => {
  const termType = classifyProgramPaymentTerm(label);
  return !termType || !type || termType === type;
};

/**
 * Виплати, які гарантовані типово: їх платять кожній, хто пройшла програму.
 * Агенція може перекласти будь-яку виплату в інший рід (`guaranteed` на
 * самій виплаті); дописана агенцією типово — додаткова.
 */
export const DEFAULT_GUARANTEED_PAYMENTS = Object.freeze(['monthly', 'transfer', 'contract']);

export const isGuaranteedPayment = (key, item) => {
  if (key === 'final' || key === PROGRAM_TOTAL_FIELD) return true;
  if (typeof item?.guaranteed === 'boolean') return item.guaranteed;
  return DEFAULT_GUARANTEED_PAYMENTS.includes(key);
};

export const PROGRAM_COVERAGE_OPTIONS = Object.freeze([
  { key: 'travel', label: 'Проїзд' },
  { key: 'housing', label: 'Житло' },
  { key: 'food', label: 'Харчування' },
  // Одяг — потреба вагітності, а не циклу донації: донорській програмі його
  // не пропонуємо й не показуємо.
  { key: 'clothes', label: 'Одяг', types: ['sm'] },
  { key: 'exams', label: 'Обстеження' },
  { key: 'insurance', label: 'Страховка' },
  { key: 'legal', label: 'Юридичний супровід' },
  { key: 'notary', label: 'Нотаріальний договір' },
  // Без «24/7»: назва пункту обіцяла цілодобовий супровід кожній агенції,
  // яка відмітила просто «супровід». Цілодобовість — примітка агенції.
  { key: 'support', label: 'Супровід' },
  { key: 'family', label: 'Переїзд із сімʼєю' },
]);

// Витрати й супровід — різні питання («скільки я витрачу» і «хто мені
// допоможе»), тож картка показує їх двома групами.
/**
 * Пункти покриття, доречні для типу програми.
 *
 * «Переїзд із сімʼєю» тут не пропонується: те саме питає блок «Переїзд»
 * (`relocation.family`), і агенція відповідала на одне питання двічі.
 * Старе значення переїжджає туди ж (`normalizeProgram`).
 */
export const listCoverageOptions = type => PROGRAM_COVERAGE_OPTIONS
  .filter(option => option.key !== 'family')
  .filter(option => !option.types || option.types.includes(type === 'sm' ? 'sm' : 'ed'));

export const PROGRAM_SUPPORT_COVERAGE = Object.freeze(['legal', 'notary', 'support', 'insurance']);

/**
 * Що ще дає програма понад перелік — словами агенції: подарунки, аванс,
 * компенсація за пропущену роботу. Перелік (`PROGRAM_COVERAGE_OPTIONS`)
 * описує витрати, а агенції пропонують і те, що витратою не є, — і писати це
 * було ніде, крім коментаря.
 */
export const MAX_CUSTOM_COVERAGE = 8;

/**
 * Виплати, суму яких агенція не назвала: «додатково виплати за старт,
 * перенос, одяг, добові» (13.12, на прохання власниці продукту). Картка
 * показує їх окремо від грошей — у суму програми, «до …» й сортування вони
 * не входять, бо скільки це, невідомо. Назва мусить щось означати: щонайменше
 * три знаки з літерою; повтор і назва виплати, що вже має суму в цій самій
 * програмі, відкидаються (`normalizeUnpricedPayments`).
 */
export const MAX_UNPRICED_PAYMENTS = 8;
export const UNPRICED_PAYMENT_MIN_LENGTH = 3;
export const UNPRICED_PAYMENT_MAX_LENGTH = 60;
export const CUSTOM_COVERAGE_MAX_LENGTH = 60;

/**
 * Як саме агенція покриває витрату. «Житло» без пояснення читалось і як
 * «знімаємо квартиру», і як «компенсуємо оренду», і як «гроші на житло
 * всередині винагороди» — а для кандидатки це три різні суми на руках.
 */
export const PROGRAM_COVERAGE_MODES = Object.freeze([
  { key: 'paid', label: 'Оплачує агенція' },
  { key: 'reimbursed', label: 'Компенсує за чеками' },
  { key: 'allowance', label: 'Видає кошти' },
  { key: 'included', label: 'Входить у винагороду' },
]);

export const PROGRAM_COVERAGE_PER = Object.freeze([
  { key: 'total', label: 'за весь час' },
  { key: 'day', label: 'на день' },
  { key: 'month', label: 'на місяць' },
]);

export const PROGRAM_REQUIREMENT_KEYS = Object.freeze(['age', 'bmi', 'height', 'rh', 'bloodGroups', 'amh', 'regions', 'marital', 'ownKids', 'births', 'csection', 'recovery', 'embryos', 'spouseConsent']);

/**
 * Перерва після пологів — скільки місяців мусить минути від останніх пологів
 * (`requirements.afterBirthMonths`) і окремо після кесаревого
 * (`afterCsectionMonths`), 10.12 на прохання власниці продукту: «з 1 КР від
 * 2 років», «через 9 місяців після пологів». Рахується від дати останніх
 * пологів в анкеті (`lastDelivery`). Кандидатку, якій ще рано, програма не
 * відсіює, а каже, з якого місяця підійде (`evaluateProgram` → `later`).
 * Якщо в анкеті є хоч одне КР, діє перерва після КР: кесаревим найчастіше
 * були й останні пологи, а окремого питання «останні — КР?» анкета не має.
 */
export const RECOVERY_MONTHS_LIMITS = Object.freeze({ min: 1, max: 36 });

/**
 * Група крові — окремо від резусу: «бажано 2, 3, 4 (+)». Лежить рядком
 * цифр через кому (`'2,3,4'`), бо так його просто перевірити правилом бази;
 * жодної позначки — підходить будь-яка.
 */
export const PROGRAM_BLOOD_GROUPS = Object.freeze([
  { key: '1', label: 'I' },
  { key: '2', label: 'II' },
  { key: '3', label: 'III' },
  { key: '4', label: 'IV' },
]);
const BLOOD_GROUP_BY_ABO = Object.freeze({ O: '1', A: '2', B: '3', AB: '4' });

/** Звідки кандидаток не беруть — словами агенції, до 120 знаків. */
export const REGIONS_EXCLUDED_MAX_LENGTH = 120;

/**
 * Області, які агенція назвала в «звідки не беруть». Незнайоме («схід»,
 * «прифронтові») лишається текстом у картці, але не відсіює нікого: чесно
 * відмовити можна лише на тому, що впізнали.
 */
export const listExcludedOblasts = value => [...new Set(String(value || '')
  // «Харків — одразу ні»: тире відділяє коментар агенції від назви.
  .split(/[,;/\n—–]|\s-\s|\s+(?:і|та|и)\s+/)
  .map(part => resolveOblastFromPlace(part))
  .filter(Boolean))];

/**
 * Власні вимоги агенції — те, чого немає серед полів (`requirements`):
 * «без татуювань», «не курить», «закордонний паспорт». Текст пише агенція,
 * рівня в нього немає. Відсіяти за таким текстом анкету не
 * можна, тож «підходить» ці вимоги не рахує: вони стоять у картці чіпами.
 */
export const MAX_CUSTOM_REQUIREMENTS = 8;

// «Як це відбувається» — кроки програми словами агенції («Знайомство й
// обстеження», «Стимуляція — уколи вдома») з необовʼязковою тривалістю
// («1–2 дні», «~12 днів»). Порядок — порядок агенції.
export const MAX_PROGRAM_STEPS = 6;
export const PROGRAM_STEP_MAX_LENGTH = 100;
export const PROGRAM_STEP_DURATION_MAX_LENGTH = 40;
export const CUSTOM_REQUIREMENT_MAX_LENGTH = 80;

export const PROGRAM_REQUIREMENT_LABELS = Object.freeze({
  age: 'Вік',
  bmi: 'ІМТ',
  height: 'Зріст',
  rh: 'Резус',
  bloodGroups: 'Група крові',
  amh: 'АМГ',
  regions: 'Звідки не беруть',
  marital: 'Сімейний стан',
  ownKids: 'Власні діти',
  births: 'Кількість пологів',
  csection: 'Кесарів розтин',
  recovery: 'Перерва після пологів',
  embryos: 'Перенос ембріонів',
  spouseConsent: 'Згода чоловіка',
  eyes: 'Колір очей',
  hair: 'Колір волосся',
  education: 'Вища освіта',
});

/**
 * Побажання до зовнішності й освіти донорки — у самій програмі, поруч із
 * вимогами (`requirements.eyeColors`, `hairColors` — значення довідників анкети
 * донорки рядком через кому; `education: 'higher'`). Жили вони окремим
 * блоком «Бажано у донорки» в анкеті батьків, тобто далеко від вимог, з якими
 * їх і читають. **Це не вимога**: донорку вони не відсіюють і в «Вам
 * підходить» не рахуються (`evaluateProgram` про них не знає), а картка лише
 * ставить «✓ як у вас» (`utils/parentWishes`, `describeProgramWishes`). Лише
 * донорській програмі.
 *
 * Колір агенція може зробити обовʼязковим (`eyesRequired`, `hairRequired`;
 * 01.01.2027, на прохання власниці продукту): тоді це звичайна вимога —
 * відсіює, рахується в «підходить» і стоїть чипом серед вимог.
 */
export const PROGRAM_WISH_FIELDS = Object.freeze(['eyeColors', 'hairColors', 'education']);
export const PROGRAM_REQUIRED_LOOKS = Object.freeze([
  { key: 'eyes', field: 'eyeColors', requiredField: 'eyesRequired', fact: 'eyeColor', look: PARENT_DONOR_WISH_FIELDS[0], text: 'очі: {value}' },
  { key: 'hair', field: 'hairColors', requiredField: 'hairRequired', fact: 'hairColor', look: PARENT_DONOR_WISH_FIELDS[1], text: 'волосся: {value}' },
]);
const listRequiredLooks = req => PROGRAM_REQUIRED_LOOKS.filter(def => req[def.requiredField] === true && req[def.field]);
const WISH_LIST_MAX_LENGTH = 200;

const normalizeWishList = value => {
  const seen = new Set();
  const list = String(value ?? '').split(',').map(item => item.trim().slice(0, 40)).filter(item => {
    const key = item.toLowerCase();
    if (!item || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  let out = '';
  list.forEach(item => {
    const next = out ? `${out},${item}` : item;
    if (next.length <= WISH_LIST_MAX_LENGTH) out = next;
  });
  return out;
};

export const PROGRAM_FAMILY_OPTIONS = Object.freeze([
  { key: '', label: 'Не вказано' },
  { key: 'yes', label: 'Можна з сімʼєю' },
  { key: 'no', label: 'Без сімʼї' },
]);

export const MAX_PROGRAM_HIGHLIGHTS = 4;

export const PROGRAM_RH_OPTIONS = Object.freeze([
  { key: 'any', label: 'Не вказано' },
  { key: '+', label: 'Лише Rh+' },
  { key: '-', label: 'Лише Rh−' },
]);

export const PROGRAM_MARITAL_OPTIONS = Object.freeze([
  { key: 'any', label: 'Не вказано' },
  { key: 'unmarried', label: 'Незаміжня' },
  { key: 'married', label: 'Заміжня' },
]);

export const PROGRAM_KIDS_OPTIONS = Object.freeze([
  { key: 'any', label: 'Не вказано' },
  { key: 'required', label: 'Потрібна' },
]);

export const PROGRAM_CSECTION_OPTIONS = Object.freeze([
  { key: 'any', label: 'Не вказано' },
  { key: '0', label: 'Без КР' },
  { key: 'individual', label: 'Можна з КР' },
  { key: '1', label: 'Можна з 1 КР' },
  { key: '2', label: 'Можна з 2 КР' },
]);

/**
 * Скільки ембріонів переносить агенція — вимога програми СМ (11.12, на
 * прохання власниці продукту). Звіряється з побажанням СМ в анкеті
 * (`embryoTransfer`, `PROFILE_EMBRYO_TRANSFER_OPTIONS`): «лише 1» не
 * підходить програмі з переносом двох, «1 або 2» й «обговорю» — підходять.
 */
export const PROGRAM_EMBRYO_OPTIONS = Object.freeze([
  { key: 'any', label: 'Не вказано' },
  { key: '1', label: '1 ембріон' },
  { key: 'upToTwo', label: '1–2 ембріони' },
  { key: '2', label: '2 ембріони' },
]);

/** Побажання СМ в анкеті: скільки ембріонів готова перенести за раз. */
export const PROFILE_EMBRYO_TRANSFER_OPTIONS = Object.freeze([
  { key: 'one', label: 'Лише 1' },
  { key: 'upToTwo', label: '1 або 2' },
  { key: 'discuss', label: 'Обговорю' },
]);

/**
 * Згода чоловіка — вимога програми СМ (13.12, на прохання власниці
 * продукту): агенції пишуть і «у шлюбі — обовʼязкова згода чоловіка», і
 * «згода чоловіка не потрібна». Стосується лише заміжньої кандидатки, тож
 * звіряється з анкетою СМ лише тоді, коли там «у шлюбі» (`maritalStatus`) і
 * відповідь «Згода чоловіка» (`spouseConsent`, `PROFILE_SPOUSE_CONSENT_OPTIONS`).
 * «Не потрібна» нікого не відсіює — це перевага програми для заміжньої.
 */
export const PROGRAM_SPOUSE_CONSENT_OPTIONS = Object.freeze([
  { key: 'any', label: 'Не вказано' },
  { key: 'required', label: 'Потрібна (якщо заміжня)' },
  { key: 'notRequired', label: 'Не потрібна' },
]);

/** Відповідь заміжньої СМ в анкеті: чи дає чоловік згоду на програму. */
export const PROFILE_SPOUSE_CONSENT_OPTIONS = Object.freeze([
  { key: 'yes', label: 'Згода є' },
  { key: 'no', label: 'Згоди немає' },
]);

/** Послуги агенції чи клініки — чіпи в анкеті й у рядку стрічки. */
export const AGENCY_SERVICE_OPTIONS = Object.freeze([
  { key: 'ed', label: 'Донорство ооцитів' },
  { key: 'sm', label: 'Сурогатне материнство' },
  { key: 'ivf', label: 'ЕКЗ' },
  { key: 'cryo', label: 'Кріобанк' },
  { key: 'legal', label: 'Юридичний супровід' },
]);

/**
 * Кого шукають біологічні батьки — **набір**, а не один вибір: батьки, які
 * ще нічого не знають, шукають і донорку, і агенцію, яка допоможе, і
 * клініку. Агенція чи клініка, побачивши в стрічці «Шукають агенцію», може
 * сама написати їм з пропозицією.
 *
 * Записується одним рядком (`encodeSeekingRoles`): «Обох» тут був окремий
 * варіант (`both`), і старі записи його несуть — читається він як донорка й
 * СМ. Набір із самих донорки й СМ і далі пишеться старими словами (`ed`,
 * `sm`, `both`): їх приймає й ще не викочене правило картки
 * `matchingCards/…/seekingRole`, тож нове правило потрібне лише агенції й
 * клініці в наборі.
 */
export const PARENT_SEEKING_OPTIONS = Object.freeze([
  { key: 'ed', label: 'Донорку ооцитів' },
  { key: 'sm', label: 'Сурогатну маму' },
  { key: 'ag', label: 'Агенцію' },
  { key: 'cl', label: 'Клініку' },
]);

const SEEKING_ORDER = PARENT_SEEKING_OPTIONS.map(option => option.key);

/** Записане «кого шукають» — списком ключів у сталому порядку. */
export const parseSeekingRoles = value => {
  const raw = Array.isArray(value) ? value[value.length - 1] : value;
  const tokens = String(raw ?? '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
  const keys = new Set(tokens.flatMap(token => (token === 'both' ? ['ed', 'sm'] : [token])));
  return SEEKING_ORDER.filter(key => keys.has(key));
};

/** Список ключів — рядком для анкети й картки (порожній набір — порожній рядок). */
export const encodeSeekingRoles = keys => {
  const list = parseSeekingRoles(Array.isArray(keys) ? keys.join(',') : keys);
  if (list.length === 2 && list[0] === 'ed' && list[1] === 'sm') return 'both';
  return list.join(',');
};

/** Дотик до варіанта: обраний знімається, інший додається. */
export const toggleSeekingRole = (value, key) => {
  const list = parseSeekingRoles(value);
  return encodeSeekingRoles(list.includes(key) ? list.filter(item => item !== key) : [...list, key]);
};

// Раніше записані ознаки організації (`orgFeatures`, коди через кому)
// рядок стрічки показує під назвою.
export const ORG_FEATURE_OPTIONS = Object.freeze([
  { key: 'ownLab', label: 'Власна лабораторія', roles: ['cl'] },
  { key: 'direct', label: 'Без посередників', roles: ['cl'] },
  { key: 'freeExams', label: 'Обстеження безкоштовно', roles: ['ag', 'cl'] },
  { key: 'legal', label: 'Юридичний супровід', roles: ['ag', 'cl'] },
  { key: 'coordinator', label: 'Особистий координатор', roles: ['ag', 'cl'] },
  { key: 'housing', label: 'Житло на час програми', roles: ['ag', 'cl'] },
]);
export const parseOrgFeatures = value => {
  const raw = Array.isArray(value) ? value[value.length - 1] : value;
  const keys = new Set(String(raw ?? '').split(',').map(item => item.trim()).filter(Boolean));
  return ORG_FEATURE_OPTIONS.filter(option => keys.has(option.key)).map(option => option.key);
};

export const PARENT_VIA_OPTIONS = Object.freeze([
  { key: 'agency', label: 'Через агенцію' },
  { key: 'clinic', label: 'Через клініку' },
  { key: 'direct', label: 'Напряму' },
]);

// 12 не вміщали одну агенцію (15 програм Юрія, 12.12) — на прохання
// власниці продукту ліміт 24. Правила бази кількість не обмежують.
export const MAX_PROGRAMS = 24;
const MAX_TEXT = 80;
// 600 знаків не вміщали навіть одного реального оголошення (програма з
// гепатитом B — ~650), а поле ще й мовчки обрізало вставлений текст.
export const PROGRAM_NOTE_MAX_LENGTH = 1000;
const MAX_NOTE = PROGRAM_NOTE_MAX_LENGTH;

const text = (value, max = MAX_TEXT) => String(value ?? '').trim().slice(0, max);

const wholeNumber = (value, { min = 0, max = 1000 } = {}) => {
  const n = Number(String(value ?? '').replace(',', '.').trim());
  if (!Number.isFinite(n) || String(value ?? '').trim() === '') return null;
  const rounded = Math.round(n * 10) / 10;
  return rounded >= min && rounded <= max ? rounded : null;
};

const pickOption = (value, options, fallback = 'any') => {
  const key = String(value ?? '').trim();
  return options.some(option => option.key === key) ? key : fallback;
};

export const programSeeksDonor = program => program?.type !== 'sm';

/** Порожня програма для кнопки «Додати програму». */
export const createEmptyProgram = (type = 'ed', id = `p${Date.now().toString(36)}`) => ({
  id,
  type,
  location: '',
  requirements: { rh: 'any', marital: 'any', ownKids: 'any', csectionMax: 'any' },
  payments: { final: { amount: '', currency: DEFAULT_PROGRAM_CURRENCY } },
  otherPayments: [],
  bonuses: [],
  coverage: [],
  note: '',
});

/**
 * Приводить програму до форми, яку можна записати й показати.
 *
 * Порожні суми й вимоги зникають зовсім, а не лягають нулями: «0 $ за
 * двійню» і «про двійню нічого не сказано» — різні речі.
 */
export const normalizeProgram = (raw, id) => {
  if (!raw || typeof raw !== 'object') return null;
  const type = PROGRAM_TYPES.includes(raw.type) ? raw.type : 'ed';
  const requirementsRaw = raw.requirements || {};
  const requirements = {
    rh: pickOption(requirementsRaw.rh, PROGRAM_RH_OPTIONS),
    marital: pickOption(requirementsRaw.marital, PROGRAM_MARITAL_OPTIONS),
    ownKids: pickOption(requirementsRaw.ownKids, PROGRAM_KIDS_OPTIONS),
    csectionMax: pickOption(requirementsRaw.csectionMax, PROGRAM_CSECTION_OPTIONS),
  };
  // Лише коли вказано: старі програми й донорські поля не мають.
  const embryos = type === 'sm' ? pickOption(requirementsRaw.embryos, PROGRAM_EMBRYO_OPTIONS) : 'any';
  if (embryos !== 'any') requirements.embryos = embryos;
  // Згода чоловіка нічого не каже програмі лише для незаміжніх.
  const spouseConsent = type === 'sm' && requirements.marital !== 'unmarried'
    ? pickOption(requirementsRaw.spouseConsent, PROGRAM_SPOUSE_CONSENT_OPTIONS)
    : 'any';
  if (spouseConsent !== 'any') requirements.spouseConsent = spouseConsent;
  const ageFrom = wholeNumber(requirementsRaw.ageFrom, { min: 16, max: 60 });
  const ageTo = wholeNumber(requirementsRaw.ageTo, { min: 16, max: 60 });
  const bmiMax = wholeNumber(requirementsRaw.bmiMax, { min: 15, max: 45 });
  const heightFrom = wholeNumber(requirementsRaw.heightFrom, { min: 130, max: 200 });
  const maxBirths = wholeNumber(requirementsRaw.maxBirths, { min: 0, max: 10 });
  if (ageFrom !== null) requirements.ageFrom = ageFrom;
  if (ageTo !== null) requirements.ageTo = ageTo;
  if (bmiMax !== null) requirements.bmiMax = bmiMax;
  if (heightFrom !== null) requirements.heightFrom = heightFrom;
  if (maxBirths !== null) requirements.maxBirths = maxBirths;
  ['afterBirthMonths', 'afterCsectionMonths'].forEach(key => {
    const months = wholeNumber(requirementsRaw[key], RECOVERY_MONTHS_LIMITS);
    if (months !== null) requirements[key] = Math.round(months);
  });
  const bloodGroups = normalizeBloodGroups(requirementsRaw.bloodGroups);
  if (bloodGroups) requirements.bloodGroups = bloodGroups;
  const amhFrom = wholeNumber(requirementsRaw.amhFrom, { min: 0.1, max: 20 });
  if (amhFrom !== null) requirements.amhFrom = amhFrom;
  const regionsExcluded = text(requirementsRaw.regionsExcluded, REGIONS_EXCLUDED_MAX_LENGTH);
  if (regionsExcluded) requirements.regionsExcluded = regionsExcluded;
  if (type === 'ed') {
    const eyeColors = normalizeWishList(requirementsRaw.eyeColors);
    if (eyeColors) requirements.eyeColors = eyeColors;
    const hairColors = normalizeWishList(requirementsRaw.hairColors);
    if (hairColors) requirements.hairColors = hairColors;
    // Без обраного кольору «обовʼязково» нічого не каже.
    PROGRAM_REQUIRED_LOOKS.forEach(def => {
      if (requirementsRaw[def.requiredField] === true && requirements[def.field]) requirements[def.requiredField] = true;
    });
    if (requirementsRaw.education === 'higher') requirements.education = 'higher';
  }

  const payments = {};
  [...PROGRAM_PAYMENT_FIELDS[type].map(field => field.key), PROGRAM_TOTAL_FIELD].forEach(key => {
    const money = normalizeProgramMoney(raw.payments?.[key]);
    if (!money) return;
    if (key === 'monthly') {
      const months = wholeNumber(raw.payments.monthly.months, { min: 1, max: MAX_MONTHLY_MONTHS });
      if (money && months !== null) money.months = Math.round(months);
    }
    if (key === PROGRAM_TOTAL_FIELD) {
      payments[key] = money;
      return;
    }
    const extras = normalizePaymentExtras(raw.payments[key]);
    // Основна виплата гарантована за означенням — позначка їй ні до чого.
    if (key === 'final') delete extras.guaranteed;
    // «До 70 000 грн» без мінімуму (18.12, на прохання власниці продукту):
    // сума — верхня межа, і картка пише її з «до». Лише в основної виплати.
    if (key === 'final' && raw.payments.final.upTo === true) extras.upTo = true;
    // КС буває першим і повторним з різною сумою («1 500 €, повторне —
    // 1 000 €»): друга сума — `repeatAmount` у валюті першої.
    if (key === 'cSection') {
      const repeatAmount = Number(raw.payments.cSection.repeatAmount);
      if (Number.isFinite(repeatAmount) && repeatAmount > 0 && repeatAmount <= 1000000000) extras.repeatAmount = repeatAmount;
    }
    payments[key] = { ...money, ...extras };
  });
  const otherPayments = normalizeLabeledPayments(raw.otherPayments);
  const bonuses = normalizeLabeledPayments(raw.bonuses, { extras: false });
  const coverageKeys = new Set(PROGRAM_COVERAGE_OPTIONS.map(option => option.key));
  const coverageRaw = (Array.isArray(raw.coverage) ? raw.coverage : Object.keys(raw.coverage || {}))
    .filter(key => coverageKeys.has(key));
  // «Переїзд із сімʼєю» в покритті — те саме, що «Сімʼя: можна» в переїзді.
  // Відповідь лишається одна, у переїзді, і питання більше не дублюється.
  const familyFromCoverage = coverageRaw.includes('family');
  const coverage = coverageRaw.filter(key => key !== 'family');

  const program = {
    id: text(raw.id || id, 40) || `p${Date.now().toString(36)}`,
    type,
    requirements,
    payments,
  };
  // «Тривалість і візити» тут було окремим полем — і лишилось порожнім у
  // кожної програми: це примітка, а не вимога чи виплата. Старе значення
  // переїжджає в примітку, а не зникає.
  const legacyDuration = text(raw.duration);
  const location = text(raw.location);
  const noteRaw = text(raw.note, MAX_NOTE);
  const note = legacyDuration && !noteRaw.includes(legacyDuration)
    ? text([legacyDuration, noteRaw].filter(Boolean).join('\n'), MAX_NOTE)
    : noteRaw;
  if (location) program.location = location;
  if (note) program.note = note;
  // Власна назва програми — `name`, а не `title`: `title` прибрали 30.09, і в
  // старих записах він дублює місце («Київ»), тож воскресити його означало б
  // показати назви, яких агенція вже не бачить у редакторі.
  const name = text(raw.name, 60);
  if (name) program.name = name;
  // `payKind` і `payMax` («гарантовано + до …») більше не читаються: вибір
  // виду суми прибрано, основна виплата рахується як фінальна.
  if (raw.startNow === true) program.startNow = true;
  // `featured` (яку суму показати головною) і `counting` виплат більше не
  // читаються: сума програми одна — головна плюс доплати (`programBreakdown`).
  // Рівні вимог («бажано», «індивідуально», «без обмежень») і пояснення до
  // кожної (`requirementMeta`, `level` своєї вимоги) більше не читаються:
  // прибрано на прохання власниці продукту — сказати «індивідуально» агенція
  // може своєю вимогою чи коментарем. Етапи з місцями (`stages`) — так само:
  // їх пишуть в описі програми. Перший же запис програми їх знімає.
  const customRequirements = normalizeCustomRequirements(raw.customRequirements);
  if (customRequirements.length) program.customRequirements = customRequirements;
  const customCoverage = normalizeCustomCoverage(raw.customCoverage);
  if (customCoverage.length) program.customCoverage = customCoverage;
  const steps = normalizeProgramSteps(raw.steps);
  if (steps.length) program.steps = steps;
  const relocation = normalizeRelocation(familyFromCoverage && !raw.relocation?.family
    ? { ...(raw.relocation || {}), family: 'yes' }
    : raw.relocation);
  if (relocation) program.relocation = relocation;
  const coverageDetails = normalizeCoverageDetails(raw.coverageDetails, program.coverage || coverage);
  if (coverageDetails) program.coverageDetails = coverageDetails;
  const highlights = (Array.isArray(raw.highlights) ? raw.highlights : Object.values(raw.highlights || {}))
    .map(key => text(key, 30))
    .filter(Boolean);
  // Агенція, яка зняла всі ознаки, теж вибрала — і типові їй не
  // підставляються: це `['none']` (`HIGHLIGHTS_NONE`), а не порожній список.
  if (highlights.length) program.highlights = [...new Set(highlights)].slice(0, MAX_PROGRAM_HIGHLIGHTS);
  if (otherPayments.length) program.otherPayments = otherPayments;
  if (bonuses.length) program.bonuses = bonuses;
  // Назва, що вже має суму (відома виплата чи дописана з сумою), без суми
  // вдруге не показується: «Перенос ембріона +300 $» і «Перенос ембріона —
  // сума в агенції» поруч суперечили б одне одному.
  const pricedLabels = [
    ...(PROGRAM_PAYMENT_FIELDS[type] || []).filter(field => payments[field.key]).map(field => field.label),
    ...otherPayments.map(item => item.label),
    ...bonuses.map(item => item.label),
  ];
  const unpricedPayments = normalizeUnpricedPayments(raw.unpricedPayments, pricedLabels);
  if (unpricedPayments.length) program.unpricedPayments = unpricedPayments;
  if (coverage.length) program.coverage = [...new Set(coverage)];
  // Прихована програма лишається в редакторі, але її не бачить ніхто інший:
  // агенція набирає її раз і вмикає, коли набір знову відкритий.
  if (raw.hidden === true) program.hidden = true;
  const order = Number(raw.order);
  if (Number.isFinite(order)) program.order = Math.max(0, Math.min(99, Math.round(order)));
  return program;
};

/**
 * Подробиці однієї виплати графіка: коли платять, за якої умови, і що вже
 * всередині неї. «900 $ щомісяця, з них 400 $ на одяг» — це 900, а не 1 300:
 * вкладена сума (`includes`) показується, але до разом не додається.
 */
const normalizePaymentExtras = raw => {
  const extras = {};
  const when = text(raw?.when, 60);
  const condition = text(raw?.condition, 120);
  if (when) extras.when = when;
  if (condition) extras.condition = condition;
  if (typeof raw?.guaranteed === 'boolean') extras.guaranteed = raw.guaranteed;
  const included = normalizeProgramMoney(raw?.includes);
  const includedLabel = text(raw?.includes?.label, 60);
  if (included && includedLabel) extras.includes = { label: includedLabel, ...included };
  return extras;
};

const normalizeLabeledPayments = (value, { extras = true } = {}) => (Array.isArray(value) ? value : Object.values(value || {}))
  .map(item => {
    const money = normalizeProgramMoney(item);
    const label = text(item?.label, 60);
    if (!money || !label) return null;
    if (extras) return { label, ...money, ...normalizePaymentExtras(item) };
    const condition = text(item?.condition, 120);
    return condition ? { label, ...money, condition } : { label, ...money };
  })
  .filter(Boolean)
  .slice(0, 8);

const normalizeBloodGroups = raw => {
  const keys = new Set((Array.isArray(raw) ? raw : String(raw ?? '').split(','))
    .map(key => String(key).trim())
    .filter(key => PROGRAM_BLOOD_GROUPS.some(option => option.key === key)));
  // Усі чотири групи — це «будь-яка», тобто вимоги немає.
  if (!keys.size || keys.size === PROGRAM_BLOOD_GROUPS.length) return '';
  return PROGRAM_BLOOD_GROUPS.filter(option => keys.has(option.key)).map(option => option.key).join(',');
};

const normalizeCustomRequirements = raw => (Array.isArray(raw) ? raw : Object.values(raw || {}))
  .map(item => {
    const value = text(item?.text, CUSTOM_REQUIREMENT_MAX_LENGTH);
    return value ? { text: value } : null;
  })
  .filter(Boolean)
  .slice(0, MAX_CUSTOM_REQUIREMENTS);

const normalizeProgramSteps = raw => (Array.isArray(raw) ? raw : Object.values(raw || {}))
  .map(item => {
    const value = text(typeof item === 'string' ? item : item?.text, PROGRAM_STEP_MAX_LENGTH);
    if (!value) return null;
    const duration = text(item?.duration, PROGRAM_STEP_DURATION_MAX_LENGTH);
    return duration ? { text: value, duration } : { text: value };
  })
  .filter(Boolean)
  .slice(0, MAX_PROGRAM_STEPS);

const normalizeCustomCoverage = raw => [...new Set((Array.isArray(raw) ? raw : Object.values(raw || {}))
  .map(item => text(typeof item === 'string' ? item : item?.text, CUSTOM_COVERAGE_MAX_LENGTH))
  .filter(Boolean))]
  .slice(0, MAX_CUSTOM_COVERAGE);

const unpricedKey = label => String(label || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Чи назва виплати без суми щось означає: досить довга й має літеру. */
export const isMeaningfulPaymentLabel = label => {
  const value = String(label || '').trim();
  return value.length >= UNPRICED_PAYMENT_MIN_LENGTH && /\p{L}/u.test(value);
};

const normalizeUnpricedPayments = (raw, pricedLabels = []) => {
  const seen = new Set(pricedLabels.map(unpricedKey));
  return (Array.isArray(raw) ? raw : Object.values(raw || {}))
    .map(item => text(typeof item === 'string' ? item : item?.label, UNPRICED_PAYMENT_MAX_LENGTH))
    .filter(label => {
      if (!isMeaningfulPaymentLabel(label) || seen.has(unpricedKey(label))) return false;
      seen.add(unpricedKey(label));
      return true;
    })
    .slice(0, MAX_UNPRICED_PAYMENTS)
    .map(label => ({ label }));
};

const normalizeRelocation = raw => {
  if (!raw || typeof raw !== 'object') return null;
  const relocation = {};
  const when = text(raw.when);
  const note = text(raw.note, 120);
  if (when) relocation.when = when;
  if (raw.family === 'yes' || raw.family === 'no') relocation.family = raw.family;
  if (note) relocation.note = note;
  return Object.keys(relocation).length ? relocation : null;
};

const COVERAGE_MODE_KEYS = new Set(PROGRAM_COVERAGE_MODES.map(option => option.key));
const COVERAGE_PER_KEYS = new Set(PROGRAM_COVERAGE_PER.map(option => option.key));

// Подробиці лише для відміченого: зняте покриття не лишає по собі «ліміту»,
// якого в картці вже не видно.
const normalizeCoverageDetails = (raw, coverage) => {
  if (!raw || typeof raw !== 'object') return null;
  const allowed = new Set(Array.isArray(coverage) ? coverage : []);
  const details = {};
  Object.entries(raw).forEach(([key, value]) => {
    if (!allowed.has(key) || !value || typeof value !== 'object') return;
    const item = {};
    // Гарантія — не витрата: «як покриваєте» й «межа на день» для
    // нотаріального договору чи супроводу нічого не кажуть, лишається примітка.
    const guarantee = PROGRAM_SUPPORT_COVERAGE.includes(key);
    if (!guarantee && COVERAGE_MODE_KEYS.has(value.mode)) item.mode = value.mode;
    const limit = guarantee ? null : normalizeProgramMoney(value.limit);
    if (limit) {
      item.limit = limit;
      if (COVERAGE_PER_KEYS.has(value.per) && value.per !== 'total') item.per = value.per;
    }
    const note = text(value.note, 120);
    if (note) item.note = note;
    if (Object.keys(item).length) details[key] = item;
  });
  return Object.keys(details).length ? details : null;
};

/**
 * Чи програма каже читачеві хоч щось, окрім свого типу.
 *
 * «Додати програму» заводить запис одразу, і агенція, яка натиснула й
 * пішла, лишала в стрічці слайд із самою назвою «Донор ооцитів» і порожнім
 * місцем на пів екрана — у проді така програма є. Порожня програма — це
 * чернетка: редактор її показує й тримає, а читачам вона не видна, доки в
 * ній не зʼявиться місце, виплата, вимога, покриття чи умова.
 */
export const isProgramPresentable = program => {
  if (!program) return false;
  const payments = program.payments || {};
  const req = program.requirements || {};
  const hasRequirement = ['ageFrom', 'ageTo', 'bmiMax', 'heightFrom', 'maxBirths', 'amhFrom', 'afterBirthMonths', 'afterCsectionMonths', 'bloodGroups', 'regionsExcluded', ...PROGRAM_WISH_FIELDS].some(key => req[key] !== undefined && req[key] !== null && req[key] !== '')
    || ['rh', 'marital', 'ownKids', 'csectionMax', 'embryos', 'spouseConsent'].some(key => req[key] && req[key] !== 'any');
  return Object.keys(payments).length > 0
    || Boolean(program.otherPayments?.length)
    || Boolean(program.bonuses?.length)
    || Boolean(program.coverage?.length)
    || Boolean(String(program.note || '').trim())
    || Boolean(String(program.location || '').trim())
    || Boolean(String(program.name || '').trim())
    || Boolean(program.customCoverage?.length)
    || Boolean(program.unpricedPayments?.length)
    || Boolean(program.customRequirements?.length)
    || Boolean(program.steps?.length)
    || hasRequirement;
};

// Порядок програм задає агенція (`order`, стрілки в редакторі): найцікавішу
// вона ставить першою. Без `order` — за id, тобто за часом створення.
const compareProgramOrder = (a, b) => {
  const left = a.order ?? Number.MAX_SAFE_INTEGER;
  const right = b.order ?? Number.MAX_SAFE_INTEGER;
  return (left - right) || a.id.localeCompare(b.id);
};

/**
 * Програми списком, у порядку агенції. Приховані — лише на прохання
 * (`includeHidden`): їх бачить сам редактор.
 */
export const listPrograms = (programs, { includeHidden = false } = {}) => {
  if (!programs || typeof programs !== 'object') return [];
  const entries = Array.isArray(programs)
    ? programs.map((program, index) => [program?.id || `p${index}`, program])
    : Object.entries(programs);
  return entries
    .map(([id, program]) => normalizeProgram(program, id))
    .filter(program => program && (includeHidden || (!program.hidden && isProgramPresentable(program))))
    .sort(compareProgramOrder)
    .slice(0, MAX_PROGRAMS);
};

/**
 * Мапа `{ id: program }` для запису: разом із прихованими, а `order` —
 * позиція в переданому списку, тож порядок редактора й є записаний порядок.
 */
export const programsToRecord = programs => {
  const list = Array.isArray(programs)
    ? programs.map((program, index) => normalizeProgram(program, program?.id || `p${index}`)).filter(Boolean).slice(0, MAX_PROGRAMS)
    : listPrograms(programs, { includeHidden: true });
  return list.reduce((acc, program, index) => ({ ...acc, [program.id]: { ...program, order: index } }), {});
};

/** Головна сума програми: фінальна виплата, а без неї — загальна. */
export const programHeadlinePay = program => program?.payments?.final || program?.payments?.[PROGRAM_TOTAL_FIELD] || null;

let cardProgramsLookup = null;

/**
 * Звідки брати програми картки, яка сама їх не несе. Реєструє сховище
 * (`utils/programsStore`) — так само, як курс кладе `setProgramRates`: цей
 * модуль мережі не знає, а в картці стрічки самих програм немає.
 */
export const setCardProgramsLookup = lookup => {
  cardProgramsLookup = typeof lookup === 'function' ? lookup : null;
};

/**
 * Видимі програми картки: ті, що несе сама картка (`programs` — «Мій
 * профіль», прев'ю), інакше прочитані сховищем. Порожній список — або
 * програм немає, або їх ще не дочитали; `loaded` каже, що саме.
 */
export const resolveCardPrograms = card => {
  if (card?.programs && typeof card.programs === 'object') {
    return { programs: listPrograms(card.programs), loaded: true };
  }
  const found = cardProgramsLookup ? cardProgramsLookup(card) : null;
  if (!found) return { programs: [], loaded: false };
  return { programs: listPrograms(found), loaded: true };
};

// --- порівняння з анкетою читача -------------------------------------------

const YES = new Set(['yes', 'так', 'є', 'true']);
// «-» — так анкета зберігає «Ні» в «Кесарів розтин» (`csectionOptions`,
// значення варіанта — його `placeholder`): без нього СМ, що відповіла «Ні»,
// бачила «не вказано в анкеті: кесарів розтин».
const NO = new Set(['no', 'ні', 'немає', 'false', '0', '-', '—']);

const readCount = value => {
  const raw = Array.isArray(value) ? value[value.length - 1] : value;
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (NO.has(s)) return 0;
  if (YES.has(s)) return 1;
  return null;
};

const readMarital = value => {
  const raw = Array.isArray(value) ? value[value.length - 1] : value;
  const s = String(raw ?? '').trim().toLowerCase().replace(/[.,;:!]/g, '').replace(/\s+/g, '');
  if (!s) return '';
  if (['+', 'yes', 'так', 'заміжня', 'замужем', 'одружена', 'married'].includes(s)) return 'married';
  if (['-', 'no', 'ні', 'незаміжня', 'незамужем', 'неодружена', 'single', 'unmarried'].includes(s)) return 'unmarried';
  return '';
};

/** «У шлюбі» в анкеті (`maritalStatus`): так, ні чи не сказано (`null`). */
export const isMarriedAnswer = value => {
  const marital = readMarital(value);
  return marital ? marital === 'married' : null;
};

const readSpouseConsent = value => {
  const key = String(value ?? '').trim();
  return PROFILE_SPOUSE_CONSENT_OPTIONS.some(option => option.key === key) ? key : '';
};

const readEmbryoTransfer = value => {
  const key = String(value ?? '').trim();
  return PROFILE_EMBRYO_TRANSFER_OPTIONS.some(option => option.key === key) ? key : '';
};

/**
 * Що з анкети читача важить для вимог програми.
 *
 * Функції розбору передаються ззовні (`helpers`): вони живуть у компонентах
 * поруч із показом (`getProfileAge`, `parseBloodValue`, `computeBmi`), і
 * порівняння мусить читати анкету рівно так, як її показує картка.
 */
export const extractViewerProgramFacts = (profile, helpers = {}) => {
  if (!profile || typeof profile !== 'object') return null;
  const last = value => (Array.isArray(value) ? value[value.length - 1] : value);
  const age = Number(helpers.age?.(profile)) || null;
  const heightCm = helpers.height?.(last(profile.height)) || null;
  const bmi = Number(last(profile.bmi)) || helpers.bmi?.(last(profile.height), last(profile.weight)) || null;
  const rh = helpers.rh?.(last(profile.blood)) || '';
  const bloodGroup = BLOOD_GROUP_BY_ABO[helpers.abo?.(last(profile.blood)) || ''] || '';
  const oblast = resolveOblastFromPlace(last(profile.region)) || resolveOblastFromPlace(last(profile.city)) || '';
  const csectionRaw = profile.csection ?? profile.cSection ?? profile.c_section;
  return {
    age,
    heightCm,
    bmi,
    rh,
    bloodGroup,
    oblast,
    marital: readMarital(profile.maritalStatus),
    births: readCount(profile.ownKids),
    csections: readCount(csectionRaw),
    // Сира дата, як її пише анкета: рахує `evaluateProgram` на момент показу.
    lastDelivery: String(last(profile.lastDelivery) ?? '').trim(),
    experience: readCount(profile.surrogacyExperience ?? profile.experience ?? profile.donationExperience ?? profile.previousDonation),
    // Скільки ембріонів СМ готова перенести (`PROFILE_EMBRYO_TRANSFER_OPTIONS`).
    embryoTransfer: readEmbryoTransfer(last(profile.embryoTransfer)),
    // Згода чоловіка (`PROFILE_SPOUSE_CONSENT_OPTIONS`) — важить лише заміжній.
    spouseConsent: readSpouseConsent(last(profile.spouseConsent)),
    // Не для вимог програми — для побажань батьків до зовнішності донорки
    // (`utils/parentWishes`): «✓ як у вас» на картці батьків.
    eyeColor: String(last(profile.eyeColor) ?? '').trim(),
    hairColor: String(last(profile.hairColor) ?? '').trim(),
    education: String(last(profile.education) ?? '').trim(),
  };
};

/**
 * Одна програма проти анкети читача.
 *
 * Кожна вимога дає `true` (підходить), `false` (ні) або `null` (в анкеті
 * цього немає). Програма «підходить», коли жодна вимога не каже «ні»: чесно
 * відмовити можна лише на тому, що відомо. Невідоме показується окремо —
 * «вкажіть вік в анкеті», — а не ховає програму.
 */
export const evaluateProgram = (program, facts, { now = new Date() } = {}) => {
  const req = program?.requirements || {};
  const checks = [];
  const push = (key, ok) => checks.push({ key, ok });
  const f = facts || {};
  if (req.ageFrom !== undefined || req.ageTo !== undefined) {
    push('age', f.age ? (req.ageFrom === undefined || f.age >= req.ageFrom) && (req.ageTo === undefined || f.age <= req.ageTo) : null);
  }
  if (req.bmiMax !== undefined) push('bmi', f.bmi ? f.bmi <= req.bmiMax : null);
  if (req.heightFrom !== undefined) push('height', f.heightCm ? f.heightCm >= req.heightFrom : null);
  if (req.rh && req.rh !== 'any') push('rh', f.rh ? f.rh === req.rh : null);
  if (req.bloodGroups) push('bloodGroups', f.bloodGroup ? req.bloodGroups.split(',').includes(f.bloodGroup) : null);
  // АМГ в анкеті немає, тож ця вимога лише показується: «вкажіть в анкеті»
  // тут просило б того, чого вказати ніде.
  const excludedOblasts = listExcludedOblasts(req.regionsExcluded);
  if (excludedOblasts.length) push('regions', f.oblast ? !excludedOblasts.includes(f.oblast) : null);
  if (req.marital && req.marital !== 'any') push('marital', f.marital ? f.marital === req.marital : null);
  if (req.ownKids === 'required') push('ownKids', f.births === null || f.births === undefined ? null : f.births > 0);
  if (req.maxBirths !== undefined) push('births', f.births === null || f.births === undefined ? null : f.births <= req.maxBirths);
  if (['0', '1', '2'].includes(req.csectionMax)) {
    push('csection', f.csections === null || f.csections === undefined ? null : f.csections <= Number(req.csectionMax));
  }
  // Перенос двох ембріонів: «лише 1» в анкеті — ні; «1 або 2» чи «обговорю
  // з агенцією» — так; не вказано — невідомо.
  if (req.embryos === '2' || req.embryos === 'upToTwo') {
    push('embryos', f.embryoTransfer ? f.embryoTransfer !== 'one' : null);
  }
  // Згода чоловіка обовʼязкова: незаміжньої не стосується; заміжня — за
  // відповіддю в анкеті; невідомий сімейний стан чи згода — невідомо.
  // Без сімейного стану бракує саме його (`missing`): питання про згоду
  // анкета ставить лише після «у шлюбі — так».
  if (req.spouseConsent === 'required' && f.marital !== 'unmarried') {
    if (f.marital !== 'married') checks.push({ key: 'spouseConsent', ok: null, missing: 'marital' });
    else push('spouseConsent', f.spouseConsent ? f.spouseConsent === 'yes' : null);
  }
  listRequiredLooks(req).forEach(def => push(def.key, evaluateRequiredLook(req[def.field], def.look, f[def.fact])));
  const recovery = evaluateRecovery(req, f, now);
  if (recovery) checks.push(recovery);
  const failed = checks.some(check => check.ok === false);
  const unknown = checks.some(check => check.ok === null);
  const later = !failed && recovery?.ok === 'later' ? recovery.later : null;
  return { matches: !failed, uncertain: !failed && unknown, later, checks };
};

/**
 * Перерва після пологів проти анкети. `ok`: `true` — минула (чи пологів не
 * було), `null` — анкета не каже (`missing`: `date` чи `csection`),
 * `'later'` — ще рано: `later` несе дату, з якої програма підійде
 * (`availableFrom`), скільки місяців лишилось і чия це перерва (`reason`).
 * Відмовою це не буває: перерва минає сама.
 */
const evaluateRecovery = (req, facts, now) => {
  const afterBirth = req.afterBirthMonths || 0;
  const afterCsection = req.afterCsectionMonths || 0;
  if (!afterBirth && !afterCsection) return null;
  const check = ok => ({ key: 'recovery', ok });
  const cs = facts.csections;
  const csKnown = cs !== null && cs !== undefined;
  // Після КР діє своя перерва, а без неї — та сама, що після пологів.
  const withCsection = afterCsection || afterBirth;
  const required = !csKnown ? Math.max(afterBirth, withCsection) : cs > 0 ? withCsection : afterBirth;
  // Без КР перерва лише після КР кандидатки не стосується.
  if (!required) return check(true);
  const since = facts.lastDelivery ? monthsSinceDate(facts.lastDelivery, now) : null;
  if (since === null) {
    // Пологів не було — чекати нема чого.
    if (facts.births === 0) return check(true);
    return { ...check(null), missing: 'date' };
  }
  if (since >= required) return check(true);
  // Кількість КР невідома: «ще рано» певне лише за перервою після будь-яких
  // пологів; довша, після КР, залежить від того, чого анкета не каже.
  const certain = csKnown ? required : afterBirth;
  if (since >= certain) return { ...check(null), missing: 'csection' };
  const reason = csKnown && cs > 0 && afterCsection ? 'csection' : 'birth';
  const parts = readDeliveryDateParts(facts.lastDelivery, now);
  const availableFrom = parts ? new Date(parts.year, parts.month - 1 + certain, parts.day) : null;
  return {
    ...check('later'),
    later: { availableFrom, monthsLeft: certain - since, required: certain, reason },
  };
};

/** Тип програм, які стосуються читача: донорка бачить донорські, СМ — свої. */
export const resolveViewerProgramType = viewerRole => {
  const roles = listViewerRoles(viewerRole);
  const current = roles[roles.length - 1];
  if (current === 'ed') return 'ed';
  if (current === 'sm') return 'sm';
  return '';
};

/**
 * Зведення програм картки для рядка стрічки.
 *
 * `relevant` — програми типу читача (донорці — донорські); для решти читачів
 * (агенція, адмін, батьки) — усі. «Підходить N з M» рахується лише тоді, коли
 * читач — донорка чи СМ і його анкету прочитано.
 */
export const summarizeCardPrograms = (card, { viewerType = '', facts = null } = {}) => {
  const { programs } = resolveCardPrograms(card);
  if (!programs.length) return null;
  // Програм поки мало, тож читач бачить усі — і донорські, і програми СМ:
  // сховані за типом, вони лишали картку агенції майже порожньою. Свого типу
  // стоять першими, і лише їх звіряють з анкетою читача («Вам підходить …»):
  // вимоги донорської програми до сурогатної мами нічого не кажуть.
  // Фільтрацію за типом повернемо, коли програм стане багато.
  const own = viewerType ? programs.filter(program => program.type === viewerType) : [];
  const list = viewerType ? [...own, ...programs.filter(program => program.type !== viewerType)] : programs;
  const evaluated = list.map(program => ({
    program,
    result: viewerType && facts && program.type === viewerType ? evaluateProgram(program, facts) : null,
  }));
  // «Підходить» — лише те, що анкета підтвердила. Програму, вимоги якої
  // анкета не каже (резус не вказано), заголовок рахував як підхожу, а чіп
  // поруч писав «? Може підходити»: два сигнали, що суперечили один одному.
  const matched = evaluated.filter(item => item.result?.matches && !item.result?.uncertain && !item.result?.later).length;
  // Програма, якій ще рано через недавні пологи, — окремо: «підійде пізніше».
  // Якщо ж анкета ще й чогось не каже, це «може підходити»: інакше вийшло б,
  // що програма підійде сама, хоч вік, може, уже поза межею.
  const later = evaluated.filter(item => item.result?.later && !item.result?.uncertain).length;
  const uncertain = evaluated.filter(item => item.result?.uncertain).length;
  // Діапазон рядка — гарантовано за програму, а не сама фінальна виплата:
  // картка програми показує саме цю суму першою, і число в рядку мусить
  // бути тим самим числом, а не третім.
  const finals = list.map(program => programGuaranteedMoney(program)).filter(Boolean);
  const byType = PROGRAM_TYPES
    .map(type => ({ type, totals: list.filter(program => program.type === type).map(program => programGuaranteedMoney(program)).filter(Boolean) }))
    .filter(item => item.totals.length);
  return {
    total: list.length,
    allTotal: programs.length,
    ownTotal: own.length,
    matched: viewerType && facts && own.length ? matched : null,
    uncertain: viewerType && facts && own.length ? uncertain : 0,
    later: viewerType && facts && own.length ? later : 0,
    evaluated,
    finals,
    byType,
  };
};

/** Найбільша гарантована сума програми в доларах — для сорту й фільтра. */
export const maxProgramPayUsd = (programs, rates) => programs
  .map(program => programGuaranteedUsd(program, rates))
  .filter(value => Number.isFinite(value))
  .reduce((max, value) => (max === null || value > max ? value : max), null);

/**
 * Бакети фільтра «Виплата» — за **гарантованою сумою за програму**
 * (`programGuaranteedUsd`), тим самим числом, яке картка програми показує
 * першим. Межі різні для донорок і СМ: 1 600 $ і 25 000 $ — звичайні суми
 * кожна у своїй програмі, і одна шкала на обидві була б порожньою для однієї
 * з них. Ключі СМ нові (`sm_lt22k`…): межі тут рахувались від самої
 * фінальної виплати, і збережений у браузері старий вибір під новими межами
 * означав би інше.
 */
export const PAYMENT_FILTER_BUCKETS = Object.freeze({
  ed: Object.freeze([
    { key: 'ed_lt1500', label: 'до 1 500 $', max: 1500 },
    { key: 'ed_1500', label: '1 500–2 000 $', min: 1500, max: 2000 },
    { key: 'ed_2000', label: 'від 2 000 $', min: 2000 },
  ]),
  sm: Object.freeze([
    { key: 'sm_lt22k', label: 'до 22 000 $', max: 22000 },
    { key: 'sm_22k', label: '22 000–26 000 $', min: 22000, max: 26000 },
    { key: 'sm_26k', label: 'від 26 000 $', min: 26000 },
  ]),
});

export const PAYMENT_FILTER_NONE = 'none';

/**
 * У які бакети фільтра потрапляє картка. Кожна програма кладе картку у свій
 * бакет, тож агенція з програмою на 1 400 $ і на 2 200 $ відповідає і «до
 * 1 500 $», і «від 2 000 $». Без курсу валютна програма бакета не має — і не
 * вдає, що має.
 */
let paymentFilterProgramTypes = null;

/**
 * Які типи програм рахує фільтр «Виплата». Донорці шухляда показує лише
 * донорські бакети, а приховані лишаються в стані увімкненими — і агенція
 * з самими програмами СМ проходила б крізь «від 2 000 $». Тож бакети картки
 * рахуються лише з програм того типу, який цікавить читача. Тип кладе
 * `Matching`, так само як курс (`setProgramRates`), бо фільтр стрічки читача
 * не знає.
 */
export const setPaymentFilterProgramTypes = types => {
  paymentFilterProgramTypes = Array.isArray(types) && types.length ? types : null;
};

export const listPaymentBuckets = (card, rates, types = paymentFilterProgramTypes) => {
  if (!hasVisibleProgramsOwnerRole(card)) return [PAYMENT_FILTER_NONE];
  const { programs } = resolveCardPrograms(card);
  const buckets = new Set();
  programs.filter(program => !types || types.includes(program.type)).forEach(program => {
    const usd = programGuaranteedUsd(program, rates);
    if (!Number.isFinite(usd)) return;
    PAYMENT_FILTER_BUCKETS[program.type].forEach(bucket => {
      if ((bucket.min === undefined || usd >= bucket.min) && (bucket.max === undefined || usd < bucket.max)) {
        buckets.add(bucket.key);
      }
    });
  });
  if (!buckets.size) buckets.add(PAYMENT_FILTER_NONE);
  return [...buckets];
};

/**
 * Релевантність картки для читача — для сортування за замовчуванням.
 *
 * Картка з програмою, яка підходить, стоїть вище за ту, де програм немає, а
 * та — вище за ту, де жодна не підходить. Усередині однакової релевантності
 * лишається порядок стрічки (сорт стабільний), тож для читача, якому
 * програми не адресовані, порядок не змінюється зовсім.
 */
export const programRelevanceScore = (card, { viewerType = '', facts = null } = {}) => {
  if (!viewerType || !facts) return 0;
  if (!hasVisibleProgramsOwnerRole(card)) return 0;
  const summary = summarizeCardPrograms(card, { viewerType, facts });
  if (!summary) return 0;
  const typed = summary.evaluated.filter(item => item.program.type === viewerType);
  if (!typed.length) return 0;
  return typed.some(item => item.result?.matches) ? 1 : -1;
};

export const MATCHING_SORT_MODES = Object.freeze([
  { key: 'relevance', label: 'За релевантністю' },
  { key: 'payment', label: 'За виплатою' },
  { key: 'newest', label: 'Спершу нові' },
]);

/**
 * Сортує деку, не чіпаючи порядку там, де ключі рівні.
 *
 * «Спершу нові» — порядок стрічки як він є (за `feedDate`). Релевантність і
 * виплата переставляють лише картки, які відрізняються за ключем.
 */
export const sortCardsByMode = (cards, mode, { viewerType = '', facts = null, rates = null } = {}) => {
  const list = Array.isArray(cards) ? cards : [];
  if (mode === 'newest' || !list.length) return list;
  const keyed = list.map((card, index) => {
    if (mode === 'payment') {
      const { programs } = resolveCardPrograms(card);
      const typed = viewerType ? programs.filter(program => program.type === viewerType) : programs;
      const pay = hasVisibleProgramsOwnerRole(card) ? maxProgramPayUsd(typed, rates) : null;
      return { card, index, key: Number.isFinite(pay) ? pay : -1 };
    }
    return { card, index, key: programRelevanceScore(card, { viewerType, facts }) };
  });
  if (keyed.every(item => item.key === keyed[0].key)) return list;
  return keyed
    .sort((a, b) => (b.key - a.key) || (a.index - b.index))
    .map(item => item.card);
};

/**
 * Вимоги програми словами — по чіпу на вимогу, з ключем для позначки збігу.
 * Порядок сталий: спершу те, за чим відсіюють найчастіше (вік, ІМТ).
 * `language` — для кольорів: їхні назви беруться з довідника анкети.
 */
export const describeProgramRequirements = (program, language = 'uk') => {
  const req = program?.requirements || {};
  const items = [];
  if (req.ageFrom !== undefined && req.ageTo !== undefined) items.push({ key: 'age', text: '{from}–{to} років', variables: { from: req.ageFrom, to: req.ageTo } });
  // «Включно»: підбір рахує межу як дозволену (33 — підходить), а «до 33»
  // читалось і як «до 33-го дня народження».
  else if (req.ageTo !== undefined) items.push({ key: 'age', text: 'до {value} років включно', variables: { value: req.ageTo } });
  else if (req.ageFrom !== undefined) items.push({ key: 'age', text: 'від {value} років', variables: { value: req.ageFrom } });
  if (req.bmiMax !== undefined) items.push({ key: 'bmi', text: 'ІМТ до {value}', variables: { value: req.bmiMax } });
  if (req.heightFrom !== undefined) items.push({ key: 'height', text: 'зріст від {value} см', variables: { value: req.heightFrom } });
  if (req.rh === '+') items.push({ key: 'rh', text: 'лише Rh+' });
  if (req.rh === '-') items.push({ key: 'rh', text: 'лише Rh−' });
  if (req.bloodGroups) {
    const groups = req.bloodGroups.split(',').map(key => PROGRAM_BLOOD_GROUPS.find(option => option.key === key)?.label).filter(Boolean);
    items.push({ key: 'bloodGroups', text: 'група крові {value}', variables: { value: groups.join(', ') } });
  }
  listRequiredLooks(req).forEach(def => {
    items.push({ key: def.key, text: def.text, variables: { value: describeWishTokens(req[def.field], def.look, language) } });
  });
  if (req.amhFrom !== undefined) items.push({ key: 'amh', text: 'АМГ від {value}', variables: { value: req.amhFrom } });
  if (req.regionsExcluded) items.push({ key: 'regions', text: 'крім: {value}', variables: { value: req.regionsExcluded } });
  if (req.marital === 'unmarried') items.push({ key: 'marital', text: 'незаміжня' });
  if (req.marital === 'married') items.push({ key: 'marital', text: 'заміжня' });
  if (req.ownKids === 'required') items.push({ key: 'ownKids', text: 'є власна дитина' });
  if (req.maxBirths !== undefined) items.push({ key: 'births', text: 'до {value} пологів', variables: { value: req.maxBirths } });
  if (req.csectionMax === '0') items.push({ key: 'csection', text: 'без КР' });
  if (req.csectionMax === 'individual') items.push({ key: 'csection', text: 'Можна з КР' });
  if (req.csectionMax === '1') items.push({ key: 'csection', text: 'можна з 1 КР' });
  if (req.csectionMax === '2') items.push({ key: 'csection', text: 'можна з 2 КР' });
  if (req.embryos === '1') items.push({ key: 'embryos', text: 'перенос 1 ембріона' });
  if (req.embryos === 'upToTwo') items.push({ key: 'embryos', text: 'перенос 1–2 ембріонів' });
  if (req.embryos === '2') items.push({ key: 'embryos', text: 'перенос 2 ембріонів' });
  if (req.spouseConsent === 'required') items.push({ key: 'spouseConsent', text: 'у шлюбі — згода чоловіка' });
  if (req.spouseConsent === 'notRequired') items.push({ key: 'spouseConsent', text: 'згода чоловіка не потрібна' });
  if (req.afterBirthMonths && req.afterCsectionMonths) {
    items.push({ key: 'recovery', text: 'після пологів від {birth} міс., після КР від {csection} міс.', variables: { birth: req.afterBirthMonths, csection: req.afterCsectionMonths } });
  } else if (req.afterBirthMonths) {
    items.push({ key: 'recovery', text: 'після пологів від {value} міс.', variables: { value: req.afterBirthMonths } });
  } else if (req.afterCsectionMonths) {
    items.push({ key: 'recovery', text: 'після КР від {value} міс.', variables: { value: req.afterCsectionMonths } });
  }
  const described = [...items];
  // Текст агенції йде змінною, а не шаблоном: фігурні дужки в ньому не мусять
  // ставати підстановкою, а перекладати чужий текст словник не вміє.
  (program?.customRequirements || []).forEach((item, index) => {
    described.push({ key: `custom-${index}`, text: '{value}', variables: { value: item.text } });
  });
  return described;
};

const paymentExtras = item => ({
  ...(item?.upTo === true ? { upTo: true } : {}),
  ...(item?.when ? { when: item.when } : {}),
  ...(item?.condition ? { condition: item.condition } : {}),
});

const labeledEntries = (items, prefix) => (items || []).map((item, index) => ({
  key: `${prefix}-${index}`,
  label: item.label,
  money: { amount: item.amount, currency: item.currency },
  guaranteed: item.guaranteed === true,
  ...paymentExtras(item),
}));

export const MAIN_PAYMENT_LABEL = 'Основна виплата';

/** Основна виплата програми як рядок розбивки. */
export const listProgramPayments = program => {
  if (!program) return [];
  if (program.payments?.final) {
    return [{ key: 'final', label: MAIN_PAYMENT_LABEL, money: program.payments.final, ...paymentExtras(program.payments.final) }];
  }
  return [];
};

/**
 * Виплати понад основну одним списком: відомі за типом, далі дописані
 * агенцією, кожна з позначкою роду (`guaranteed`). Дописані лежать у двох
 * масивах — `otherPayments` (так їх пише редактор) і `bonuses` (старі
 * записи), — але для читачки це та сама річ.
 */
export const listProgramBonuses = (program, { facts = null } = {}) => {
  if (!program) return [];
  const known = listExtraPaymentFields(program.type)
    .filter(({ key }) => program.payments?.[key])
    .flatMap(({ key, label }) => {
      const entry = {
        key,
        label,
        money: program.payments[key],
        guaranteed: isGuaranteedPayment(key, program.payments[key]),
        ...paymentExtras(program.payments[key]),
      };
      if (key === 'cSection') return cSectionVariants(entry, facts);
      // СМ, яка переносить лише 1 ембріон, доплати за двійню майже напевно
      // не отримає: її немає ні в «до …», ні серед перемикачів.
      if (key === 'twins' && facts?.embryoTransfer === 'one') return [];
      return [entry];
    });
  return [...known, ...labeledEntries(program.otherPayments, 'other'), ...labeledEntries(program.bonuses, 'bonus')];
};

export const CSECTION_REPEAT_KEY = 'cSection-repeat';

/**
 * Кесарів розтин з окремою сумою за повторний (`repeatAmount`) — два
 * варіанти, з яких підходить один. Скільки КС у читачки, відомо з анкети
 * (`facts.csections`): жодного — лише перший КС («Кесарів розтин»), один і
 * більше — лише повторний. Невідомо — обидва, і відмітити можна лише один
 * (`exclusive`): «1 500 або 1 000», а не 2 500 разом.
 */
const cSectionVariants = (entry, facts) => {
  const repeatAmount = Number(entry.money?.repeatAmount);
  if (!(repeatAmount > 0)) return [entry];
  const first = { ...entry, money: { amount: entry.money.amount, currency: entry.money.currency } };
  const repeat = {
    ...entry,
    key: CSECTION_REPEAT_KEY,
    label: 'Повторний кесарів розтин',
    money: { amount: repeatAmount, currency: entry.money.currency },
  };
  const count = facts?.csections;
  if (count === 0) return [first];
  if (Number.isFinite(count) && count > 0) return [repeat];
  const group = ['cSection', CSECTION_REPEAT_KEY];
  return [
    { ...first, label: 'Кесарів розтин — перший', exclusive: group },
    { ...repeat, exclusive: group },
  ];
};

/** Додаткові виплати — ті, що стоять у картці перемикачем. */
export const listProgramAdditionalPayments = (program, options) => listProgramBonuses(program, options).filter(item => !item.guaranteed);

/**
 * Відмічені виплати з урахуванням взаємовиключних (`exclusive`): з групи
 * лишається та, яку відмітили останньою.
 */
const pickExclusiveSelection = (bonuses, selectedKeys) => {
  const order = Array.isArray(selectedKeys) ? selectedKeys : [];
  const selected = new Set(order);
  bonuses.forEach(item => {
    if (!item.exclusive || !selected.has(item.key)) return;
    const last = [...order].reverse().find(key => item.exclusive.includes(key));
    if (last !== item.key) selected.delete(item.key);
  });
  return selected;
};

/** З групи взаємовиключних у «до …» іде одна, найбільша. */
const withoutExclusiveExtras = bonuses => bonuses.filter(item => {
  if (!item.exclusive) return true;
  const rivals = bonuses.filter(other => other.exclusive && item.exclusive.includes(other.key));
  const best = rivals.reduce((top, other) => (Number(other.subtotal?.amount) > Number(top.subtotal?.amount) ? other : top), rivals[0]);
  return best === item;
});

/**
 * Сума кількох виплат у валюті програми. Інша валюта переводиться за курсом
 * НБУ і робить суму «≈»; без курсу вона лишається окремою частиною
 * («23 800 $ + 2 000 ₴») — вигадана сума гірша за дві чесні.
 */
const sumMoney = (items, baseCurrency, rates, { approximate: forced = false } = {}) => {
  const parts = new Map([[baseCurrency, 0]]);
  let approximate = forced;
  items.forEach(money => {
    const amount = Number(money?.amount);
    if (!Number.isFinite(amount) || !money?.currency) return;
    if (money.currency === baseCurrency) {
      parts.set(baseCurrency, parts.get(baseCurrency) + amount);
      return;
    }
    // Без явного курсу береться той, що поклав `useProgramRates`
    // (`setProgramRates`): рядок стрічки курсу в руках не тримає.
    const converted = convertProgramAmount(amount, money.currency, baseCurrency, rates || undefined);
    if (Number.isFinite(converted)) {
      parts.set(baseCurrency, parts.get(baseCurrency) + converted);
      approximate = true;
      return;
    }
    parts.set(money.currency, (parts.get(money.currency) || 0) + amount);
  });
  // Сума за курсом — не точна, і точних одиниць вона не вдає: «≈ 1 650 $», а
  // не «1 649 $». Крок той самий, що й у діапазоні рядка (`formatPayRange`).
  const step = baseCurrency === 'UAH' ? 100 : 10;
  const list = [...parts.entries()]
    .filter(([currency, amount]) => amount > 0 || currency === baseCurrency)
    .map(([currency, amount]) => ({ currency, amount: approximate && currency === baseCurrency ? Math.round(amount / step) * step : amount }));
  return { parts: list, approximate, amount: list[0]?.amount || 0, currency: baseCurrency };
};

/**
 * Із чого складається заробіток за програмою — одне місце на картку
 * програми, редактор, рядок стрічки, фільтр і сортування.
 *
 * - `guaranteed` — основна виплата плюс гарантовані: сума програми, яку
 *   отримує кожна. Це число стоїть у заголовку, у діапазоні рядка й у
 *   фільтрі.
 * - `total` — те саме плюс відмічені читачкою додаткові
 *   (`selectedBonusKeys`); без вибору додаткові не рахуються зовсім.
 * - `max` — з усіма додатковими: «сума може бути вищою, до …».
 *
 * Щомісячна виплата важить суму × місяці; не вказала агенція місяців —
 * береться 9, і сума стає «≈»: це наша оцінка, а не умова агенції.
 */
export const programBreakdown = (program, { selectedBonusKeys = null, rates = null, facts = null } = {}) => {
  let lines = listProgramPayments(program).map(entry => ({ ...entry, subtotal: entry.money }));
  // Старий запис, де агенція ввела саму загальну суму, без складових.
  const legacyTotal = program?.payments?.[PROGRAM_TOTAL_FIELD];
  if (!lines.length && legacyTotal) {
    lines = [{ key: PROGRAM_TOTAL_FIELD, label: 'Загальна сума за програму', money: legacyTotal, subtotal: legacyTotal }];
  }
  const main = lines[0] || null;
  const listed = listProgramBonuses(program, { facts });
  const selected = pickExclusiveSelection(listed, selectedBonusKeys);
  const bonuses = listed.map(entry => {
    const base = { ...entry, selected: entry.guaranteed || selected.has(entry.key) };
    if (entry.key !== 'monthly') return { ...base, subtotal: entry.money };
    const months = Number(entry.money.months) || DEFAULT_MONTHLY_MONTHS;
    return {
      ...base,
      months,
      monthsEstimated: !entry.money.months,
      subtotal: { amount: Number(entry.money.amount) * months, currency: entry.money.currency },
    };
  });
  const baseCurrency = main?.money?.currency || bonuses[0]?.money?.currency || DEFAULT_PROGRAM_CURRENCY;
  const mainItems = main ? [main.subtotal] : [];
  const sumWith = list => sumMoney(
    [...mainItems, ...list.map(item => item.subtotal)],
    baseCurrency,
    rates,
    { approximate: list.some(item => item.monthsEstimated) },
  );
  const guaranteedBonuses = bonuses.filter(item => item.guaranteed);
  const additional = bonuses.filter(item => !item.guaranteed);
  // Основна «до …» — верхня межа: кожна сума з нею теж «до …» (`upTo`).
  const upTo = main?.key === 'final' && main.money?.upTo === true;
  const mark = sum => (upTo ? { ...sum, upTo: true } : sum);
  const guaranteed = mark(sumWith(guaranteedBonuses));
  const total = mark(sumWith(bonuses.filter(item => item.selected)));
  const max = mark(sumWith(withoutExclusiveExtras(bonuses)));
  return {
    main,
    lines,
    bonuses,
    guaranteedBonuses,
    additional,
    baseCurrency,
    total,
    max,
    guaranteed,
    upTo,
    hasMonthlyEstimate: guaranteedBonuses.some(item => item.monthsEstimated),
    reliable: guaranteed.parts.length === 1 && guaranteed.amount > 0,
  };
};

/**
 * Сума програми однією сумою в одній валюті — для діапазону рядка. Без
 * курсу й з виплатами у двох валютах однієї суми немає; тоді рядок показує
 * саму головну виплату, а не вигадану суму.
 */
export const programGuaranteedMoney = (program, rates) => {
  const { guaranteed } = programBreakdown(program, { rates });
  if (guaranteed.parts.length === 1 && guaranteed.amount > 0) {
    return {
      amount: guaranteed.amount,
      currency: guaranteed.currency,
      ...(guaranteed.approximate ? { approximate: true } : {}),
      ...(guaranteed.upTo ? { upTo: true } : {}),
    };
  }
  return programHeadlinePay(program);
};

/** Гарантована сума програми в доларах — фільтр «Виплата» й сортування. */
export const programGuaranteedUsd = (program, rates) => {
  const breakdown = programBreakdown(program, { rates });
  const usd = [...breakdown.lines, ...breakdown.guaranteedBonuses].map(line => programMoneyInUsd(line.subtotal, rates || undefined));
  if (usd.length && usd.every(value => Number.isFinite(value))) return usd.reduce((sum, value) => sum + value, 0);
  return null;
};

// --- порівняння програм однієї агенції --------------------------------------

/**
 * Ключові ознаки програми для рядка списку — те, за чим програми однієї
 * агенції й відрізняються: місце, вік, головні вимоги, доплати, покриття.
 *
 * Кожна ознака має `key`: `listProgramDifferences` порівнює програми саме за
 * ними, і рядок підсвічує те, чим ця програма не схожа на сусідні. Порожніх
 * ознак немає — чого агенція не вказала, того в рядку просто нема.
 */
export const describeProgramHighlights = (program, language = 'uk') => {
  if (!program) return [];
  const requirements = describeProgramRequirements(program, language);
  const age = requirements.find(item => item.key === 'age');
  const others = requirements.filter(item => item.key !== 'age');
  const bonuses = listProgramBonuses(program);
  const items = [];
  if (age) items.push({ ...age, compare: `${age.text}|${JSON.stringify(age.variables || {})}` });
  others.slice(0, 2).forEach(item => items.push({ ...item, compare: `${item.text}|${JSON.stringify(item.variables || {})}` }));
  if (bonuses.length) {
    items.push({
      key: 'bonuses',
      text: bonuses.length === 1 ? '+1 доплата' : '+{count} доплати',
      variables: { count: bonuses.length },
      compare: bonuses.map(item => `${item.label}:${item.money.amount}${item.money.currency}`).sort().join(','),
    });
  }
  if (program.coverage?.length) {
    items.push({
      key: 'coverage',
      text: 'покриває {count}',
      variables: { count: program.coverage.length },
      compare: [...program.coverage].sort().join(','),
    });
  }
  return items;
};

const programPayCompareKey = program => {
  const money = programGuaranteedMoney(program);
  return money ? `${money.amount}${money.currency}` : '';
};

/**
 * Чим кожна програма відрізняється від інших програм **того самого типу** в
 * цієї агенції: `Map<id, Set<key>>`, де `key` — 'location', 'pay' або ключ
 * ознаки з `describeProgramHighlights`. Дві донорські програми, що різняться
 * лише віком і сумою, мусять показати саме це, а не змусити читати обидві.
 * Єдина програма свого типу відмінностей не має — порівнювати нема з чим.
 */
export const listProgramDifferences = programs => {
  const result = new Map();
  const list = Array.isArray(programs) ? programs : [];
  PROGRAM_TYPES.forEach(type => {
    const group = list.filter(program => program.type === type);
    if (group.length < 2) return;
    const signatures = group.map(program => {
      const sig = new Map([
        ['location', String(program.location || '').trim().toLowerCase()],
        ['pay', programPayCompareKey(program)],
      ]);
      describeProgramHighlights(program).forEach(item => sig.set(item.key, item.compare));
      return sig;
    });
    const keys = new Set(signatures.flatMap(sig => [...sig.keys()]));
    group.forEach((program, index) => {
      const differs = new Set();
      keys.forEach(key => {
        const own = signatures[index].get(key) ?? '';
        if (signatures.some((sig, other) => other !== index && (sig.get(key) ?? '') !== own)) differs.add(key);
      });
      result.set(program.id, differs);
    });
  });
  return result;
};

// --- головне в картці --------------------------------------------------------

export const HIGHLIGHTS_NONE = 'none';

// Порядок типових ознак: те, що в оголошеннях агенцій стоїть першим рядком
// («старт одразу», «щомісячно 500 $»). Вимог серед ознак немає: згорнута
// картка показує їх усі й завжди — за ними кандидатка й вирішує, чи читати
// далі, а чотири ознаки на вибір агенції ховали решту вимог у деталі.
// Грошей серед ознак немає зовсім: чіпи «+5 доплат» і «≈ 540 €/міс»
// повторювали суму, яку заголовок програми вже називає діапазоном «від
// основної до максимальної з усіма доплатами», — прибрано на прохання
// власниці продукту.
const DEFAULT_HIGHLIGHT_ORDER = Object.freeze(['startNow', 'family']);

/**
 * Усе, що програма може винести в згорнуту картку, — ознаки, зібрані з
 * самих полів програми. Агенція вибирає з них і ставить у свій порядок
 * (`highlights`), але тексту не пише: інакше «до 30 років» у згорнутій
 * картці й «до 32 років» у вимогах розійшлись би з першою ж правкою.
 */
export const listProgramHighlightOptions = program => {
  if (!program) return [];
  const options = [];
  if (program.startNow) options.push({ key: 'startNow', text: 'старт одразу' });
  if (program.relocation?.family === 'yes') options.push({ key: 'family', text: 'переїзд із сімʼєю' });
  return options;
};

/**
 * Ознаки згорнутої картки в порядку агенції, а без її вибору — типові.
 * Ознака, якої в програмі вже немає (агенція прибрала вимогу), зникає сама.
 */
export const resolveProgramHighlights = (program, { limit = MAX_PROGRAM_HIGHLIGHTS } = {}) => {
  const options = listProgramHighlightOptions(program);
  const byKey = new Map(options.map(option => [option.key, option]));
  const chosen = Array.isArray(program?.highlights) ? program.highlights : null;
  if (chosen?.includes(HIGHLIGHTS_NONE)) return [];
  if (chosen?.length) return chosen.map(key => byKey.get(key)).filter(Boolean).slice(0, limit);
  return DEFAULT_HIGHLIGHT_ORDER.map(key => byKey.get(key)).filter(Boolean).slice(0, limit);
};

/** Ключі типових ознак — редактор показує їх відміченими, доки агенція не вибрала свої. */
export const defaultProgramHighlightKeys = program => resolveProgramHighlights({ ...program, highlights: undefined }).map(item => item.key);

// --- що покриває -------------------------------------------------------------

/**
 * Покриття програми з подробицями: витрати окремо від супроводу. Кожен
 * пункт несе, як саме його покривають (`mode`), межу й примітку — у
 * згорнутій картці від нього лишається саме слово.
 */
export const describeProgramCoverage = program => {
  const details = program?.coverageDetails || {};
  const items = listCoverageOptions(program?.type)
    .filter(option => program?.coverage?.includes(option.key))
    .map(option => ({ key: option.key, label: option.label, ...(details[option.key] || {}) }));
  // Своє агенції — текстом як є, без перекладу й без подробиць.
  const custom = (program?.customCoverage || []).map((label, index) => ({ key: `custom-${index}`, label, custom: true }));
  return {
    expenses: items.filter(item => !PROGRAM_SUPPORT_COVERAGE.includes(item.key)),
    support: items.filter(item => PROGRAM_SUPPORT_COVERAGE.includes(item.key)),
    custom,
    all: [...items, ...custom],
  };
};

// --- місце -------------------------------------------------------------------

const capitalizeFirst = value => value.charAt(0).toLocaleUpperCase('uk-UA') + value.slice(1);

/**
 * Місце програми так, як його показують: «київ» → «Київ». Частини через
 * «;» лишаються частинами, і кожна з великої літери; довідник міст тут не
 * потрібен — це вільний текст агенції, і його лише не показують «сирим».
 */
export const formatProgramPlace = value => String(value || '')
  .split(/\s*;\s*/)
  .map(part => part.trim())
  .filter(Boolean)
  .map(capitalizeFirst)
  .join('; ');
