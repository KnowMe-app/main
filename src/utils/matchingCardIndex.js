import { normalizePublish } from './reactionPriority';
import { hasCurrentValue } from 'components/getCurrentValue';
import {
  deriveSurnameShort,
  deriveRh,
  hasMeaningfulValue,
  deriveRole,
  normalizeFeedDateValue,
  resolveMatchingCardAvatarFromProfile,
} from './profileFieldDerive';
import { encodeSeekingRoles, isProgramsOwnerRoleHidden } from './donorPrograms';
import { listProfileRoles } from './matchingPeerVisibility';
import { normalizeProfileRole } from './profileRole';
import {
  LIKED_AUDIENCE,
  MATCHING_CARD_AUDIENCE_FIELD,
  PUBLISH_AUDIENCE_FIELD,
  isLikedAudienceProfile,
  isPrivateProfile,
} from './likedAudience';

/**
 * `matchingCards` — проєкція анкети рівно під стрічку матчингу.
 *
 * Стрічка рендерить фото, імʼя, вік, локацію і рядок метрик, а пост-фільтри
 * читають ще кілька похідних. Це десяток скалярів, тоді як повна анкета — це
 * кілька кілобайтів контактів, описів і службових полів. Раніше стрічка тягнула
 * повний вузол `users/{id}` на кожну картку (та ще й двічі: вдруге заради поля
 * `photos`), плюс рекурсивний лістинг Storage заради одного аватара.
 *
 * Тепер це ще й межа безпеки, а не лише економія трафіку. Контакти, повне
 * прізвище, робочі позначки і технічні дані живуть у власних вузлах із власними
 * правами; сюди потрапляє тільки те, без чого не намалювати рядок стрічки.
 *
 * Тут лежить контракт цієї проєкції: що в ній є, як її зібрати з анкети і як
 * розгорнути назад у форму, яку розуміють `renderFacts`, `filterMain` і
 * `applyMatchingSearchKeyFilters`. Писач (`syncMatchingCardIndex`) і читач
 * (стрічка) беруть його звідси, тому розійтись вони не можуть.
 */

export const MATCHING_CARDS_ROOT = 'matchingCards';

/**
 * `feedDate` — і допуск до стрічки, і порядок у ній, одним ключем.
 *
 * Значень у нього три, і кожне — це окрема відповідь на питання «чи показувати»:
 *
 * - **дата** (`YYYY-MM-DD`) — картка в стрічці, і дата ж задає її місце в ній;
 * - **`false`** — анкету сховали навмисно (кнопка «Приховати анкету» на
 *   `MyProfile`). Це не те саме, що відсутній ключ: сховану не показує ані
 *   стрічка, ані пошук;
 * - **ключа немає** — анкету ще не публікували. У стрічку вона не потрапляє,
 *   але пошук її знаходить: у `searchId` лежать усі анкети, і мовчати про
 *   знайдене лише тому, що воно не опубліковане, означає не відповісти на
 *   запит.
 *
 * Стрічку тримає в межах сам індекс, а не клієнт: `startAt('')` по цьому полю
 * бере лише рядки, тож і `false`, і відсутній ключ у діапазон не входять — і
 * сховану картку у видачу привезти нема чим.
 *
 * Ключ один, бо стрічка одна — і колекція у вебі одна: анкета потрапляє в
 * стрічку за `publish`, а не за тим, де лежить її тіло.
 *
 * Порядок у RTDB завжди зростаючий, і `val()` до того ж повертає обʼєкт, у
 * якому порядок запиту не зберігається. Тож найновіші беруться з хвоста
 * (`limitToLast`), а сортує читач.
 */
export const MATCHING_CARD_FEED_FIELD = 'feedDate';

/** Поле, за яким сортується стрічка (потребує `.indexOn` у правилах БД). */
export const MATCHING_CARD_ORDER_FIELD = MATCHING_CARD_FEED_FIELD;

/**
 * Прапорець «на цю картку є публічний відгук» — щоб рядок стрічки підвантажив
 * і показав відгук сам, без кліку «перевірити наявність».
 *
 * Джерело правди для нього — не анкета, а `comments/{userId}`: новий відгук
 * ставить його тим самим записом (`addPublicProfileComment`), а на кожну
 * появу й зникнення відгуку його перераховує тригер функцій
 * `syncPublicReviewFlag` (правка й видалення відгуку йдуть через чергу
 * пристрою й прапорця не чіпають; перебудова картки — теж, див.
 * `independentlyOwnedFields` у `syncMatchingCardIndex`). Тому `buildMatchingCardProjection`
 * тут його не рахує — рахувати нема з чого, `data` цієї функції відгуків не
 * бачить, — а лише переносить те, що вже стояло в попередній картці.
 */
export const MATCHING_CARD_REVIEW_FLAG_FIELD = 'hasPublicReview';

/**
 * Час останньої зміни відгуків картки. Ставить його лише тригер функцій
 * (`stampReviewsChange`) на **кожен** запис відгуку, і проєкція його лише
 * переносить: прапорець міняється тільки на першому й останньому відгуку, тож
 * без цієї мітки другий відгук чи правка картку не міняли, журнал змін карток
 * про них мовчав, а кеш відгуків інших читачів показував старий список.
 */
export const MATCHING_CARD_REVIEWS_AT_FIELD = 'reviewsAt';

/** Версія відгуків картки; `0` — невідома (картка до появи мітки). */
export const readCardReviewsVersion = card => {
  const at = Number(card?.[MATCHING_CARD_REVIEWS_AT_FIELD]);
  return Number.isFinite(at) && at > 0 ? at : 0;
};

/** Прапорець на розгорнутій картці: це проєкція, а не повна анкета. */
export const MATCHING_SUMMARY_FLAG = '__matchingSummary';

/**
 * Скаляри, які переносяться в проєкцію як є.
 *
 * Тут немає ані `surname`, ані `lastLogin2`, ані `lastAction`,
 * ані `getInTouch`: у кожного з них тепер свій вузол, а стрічці потрібне не
 * саме значення, а похідна від нього.
 */
const COPIED_FIELDS = [
  'name',
  'birth',
  'city',
  'region',
  'country',
  'height',
  'weight',
  'bmi',
  'maritalStatus',
  'csection',
  'ownKids',
  'lastDelivery',
  'experience',
  'eyeColor',
  'hairColor',
  // Копії з `profileDetails` (`MATCHING_CARD_MIRRORED_FIELDS`).
  'agencyName',
  'orgFeatures',
];

// Аліаси кесаревого: анкети різних поколінь тримають його під різними іменами,
// а `renderFacts` шукає перший непорожній. Проєкція зводить їх до `csection`.
const CSECTION_ALIASES = ['cSection', 'csection', 'c_section', 'cesareanSection'];

/**
 * Час останньої зміни програм картки (`multiData/programs/{uid}/updatedAt`).
 *
 * Самих програм картка не несе: вони важать більше, ніж решта картки разом,
 * а читає їх лише той, хто бачить картку агенції в списку. Цей час — версія
 * для кеша браузера (`utils/programsStore`): збігся з тим, що лежить у
 * `localStorage`, — програми не питаються зовсім. Як і `hasPublicReview`,
 * з анкети він не рахується, а переноситься з попередньої картки.
 */
export const MATCHING_CARD_PROGRAMS_AT_FIELD = 'programsAt';

/**
 * Версія анкети (`profileNodeSchema`, `MATCHING_CARD_REVISION_FIELDS`). Як і
 * `programsAt`, з анкети не рахується, а переноситься з попередньої картки;
 * ставить нову сам писач (`syncMatchingCardIndex` з `bumpRevision`).
 */
export const MATCHING_CARD_REVISION_FIELD = 'rev';

/** Версія анкети з картки чи з повної анкети, що несе поля картки; `0` — немає. */
export const readCardRevision = card => {
  const rev = Number(card?.[MATCHING_CARD_REVISION_FIELD]);
  return Number.isFinite(rev) && rev > 0 ? rev : 0;
};

/**
 * Ролі, які людина сховала (`hiddenRoles`, рядок кодів через кому — масив у
 * полі анкети читався б як історія версій). Донорка, яка ще й підбирає
 * донорок як агентка, може зняти одну з анкет, не знімаючи іншої.
 */
export const parseHiddenRoles = value => [...new Set(String(Array.isArray(value) ? value[value.length - 1] ?? '' : value ?? '')
  .split(',')
  .map(item => item.trim().toLowerCase())
  .filter(Boolean))];

export const normalizeSeekingRole = value => encodeSeekingRoles(value);

const trimmed = value => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value.trim();
  return '';
};

/**
 * Плоский список значень поля: порядок збережено, порожні прибрано, однакові
 * не двояться (повторне збереження інакше нарощувало б масив).
 */
const collectFieldValues = value => {
  const flatten = current => {
    if (Array.isArray(current)) return current.flatMap(flatten);
    if (current && typeof current === 'object') return Object.values(current).flatMap(flatten);
    const scalar = trimmed(current);
    return scalar ? [scalar] : [];
  };
  return [...new Set(flatten(value))];
};

/**
 * Значення поля анкети для картки: скаляр лишається скаляром, кілька значень
 * лишаються кількома.
 *
 * `trimmed` лишається там, де значення завжди скаляр (id, аватар), а поля
 * анкети скаляром бувають не завжди: форма дозволяє тримати в полі кілька
 * значень, і в базі воно лежить масивом. Мовчазне `''` на такий масив коштувало
 * імені: `name` живе **тільки** в цій проєкції — роутер записів `matchingCards`
 * не чіпає (`profileNodeWriter.js`), а в `PROFILE_DETAIL_FIELDS` його немає.
 * Тобто поле, викинуте тут, не зберігалось узагалі ніде, скільки б разів його
 * не вводили, і анкета переставала знаходитись за власним іменем.
 *
 * Кілька значень лишаються масивом, а не зводяться до одного і не склеюються в
 * рядок. Причина та сама, що й у решті бази: анкета тримає кілька імен, кілька
 * телефонів, кілька дат пологів, і `searchId` індексує їх усі
 * (`extractIndexableFieldValues`). Звести їх тут означало б зробити картку
 * єдиним місцем, де частина анкети зникає, — а вона єдине місце, де ці поля
 * взагалі зберігаються.
 *
 * Ціна одна, і вона свідома: `.indexOn: ['name']` упорядковує лише скаляри, тож
 * картку з кількома іменами не знайде префіксний скан `searchMatchingCardsByText`.
 * Її знаходить `searchId`, де лежить кожне зі значень.
 */
const projectionValue = value => {
  if (value !== null && typeof value === 'object') {
    const values = collectFieldValues(value);
    if (!values.length) return undefined;
    // Стерте поле лишає по собі позначку, а не зникає безслідно.
    //
    // `collectFieldValues` знімає порожні значення — і разом з ними знімало
    // єдине, чим стирання відрізняється від його відсутності. Людина прибирала
    // імʼя, у вузлі лишалось `['Оксана', '']`, а в картку їхало `['Оксана']` —
    // і рядок стрічки показував далі те, чого в анкеті вже немає, тоді як
    // відкрита анкета показувала порожньо. Дві відповіді на одне питання.
    //
    // Тому історія лишається історією (усі непорожні версії — картка єдине
    // місце, де живе `name`, і зводити її до одного значення означало б
    // втратити решту), а порожня остання версія доїжджає позначкою.
    return hasCurrentValue(value) ? values : [...values, ''];
  }
  const scalar = trimmed(value);
  return scalar || undefined;
};

const firstNonEmpty = (data, keys) => {
  for (const key of keys) {
    const value = projectionValue(data?.[key]);
    if (value !== undefined) return value;
  }
  return undefined;
};

/**
 * Чи є в полі бодай щось, що мало б доїхати до картки.
 *
 * Навмисно ширше за `collectFieldValues`: питання тут не «що ми змогли
 * прочитати», а «чи було що читати». Збіг цих двох відповідей і робив втрату
 * поля невидимою.
 */
const hasAnyValue = value => {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasAnyValue);
  if (typeof value === 'object') return Object.values(value).some(hasAnyValue);
  return true;
};

/**
 * Поля, значення яких є в анкеті, але в картку не потрапили.
 *
 * Проєкція навмисно бере не все — але «не взяли, бо не належить картці» і «не
 * взяли, бо не змогли прочитати значення» на вигляд однакові: обидва просто
 * відсутній ключ. Саме на цій тиші й згубилось ім'я. Тут перелічені другі:
 * поле є в переліку картки, значення в анкеті непорожнє, а в проєкції ключа
 * немає. Викликач вирішує, що з цим робити, — писати в консоль чи в звіт.
 */
export const listDroppedProjectionFields = (data, projection) => {
  if (!data || typeof data !== 'object') return [];
  const isEmptyInCard = key => projectionValue(projection?.[key]) === undefined;

  const dropped = COPIED_FIELDS.filter(key => hasAnyValue(data[key]) && isEmptyInCard(key));
  // Роль виводиться, а не копіюється, але губилась так само — і в перелік
  // копійованих полів вона не входить, тож перевіряється окремо.
  if ((hasAnyValue(data.role) || hasAnyValue(data.userRole)) && isEmptyInCard('role')) {
    dropped.push('role');
  }
  return dropped;
};

// Вибір основного фото живе поруч з рештою похідних — і офлайн-міграція, і
// писач індексу беруть його звідти, тож аватар у них не може розійтись.
export { resolveMatchingCardAvatarFromProfile };

/**
 * Чи стоїть картка в стрічці — питання, на яке відповідає сама картка.
 *
 * Стани три, і два з них означають «поза стрічкою»: дата — показана, `false` —
 * сховали навмисно, ключа немає — ще не публікували. Тому питати `publish`
 * першим не можна: у проєкції його немає взагалі, і кожна картка стрічки
 * виглядала б неопублікованою. `publish` лишається відкотом для повної анкети,
 * куди `expandMatchingCard` перекладає `feedDate` назад.
 */
export const isMatchingCardPublished = card => {
  if (!card || typeof card !== 'object') return false;
  const raw = card[MATCHING_CARD_FEED_FIELD];
  if (raw === undefined || raw === null) return normalizePublish(card.publish);
  return typeof raw === 'string' && raw.trim() !== '';
};

/** Чи стоїть у полі `publish` явне «ні». */
const isPublishExplicitlyDenied = data => {
  const publish = data?.publish;
  return publish === false || publish === 'false';
};

/** Чи був у попередньої картки ключ стрічки — байдуже, дата чи `false`. */
const hasFeedKey = card => Boolean(card)
  && typeof card === 'object'
  && Object.prototype.hasOwnProperty.call(card, MATCHING_CARD_FEED_FIELD);

/**
 * Значення `feedDate` для картки — див. три його стани вище.
 *
 * Раніше тут стояла ще одна умова: картка мусила бути з колекції `users`. Це
 * була умова часів двох дек, і коштувала вона дорого — анкета, створена у
 * вебі, отримувала push-ключ, тобто «не users», і в стрічку не потрапляла
 * ніколи. Колекція одна, і право показу дає рівно `publish`.
 *
 * Показана картка без придатної дати в індекс не йде: впорядкувати її нема за
 * чим, а з порожнім значенням вона лягла б на дно діапазону і однаково не
 * показалась би.
 *
 * Знята з публікації отримує `false`, а не порожнє поле: «сховали» і «ще не
 * публікували» — різні стани, і пошук поводиться з ними по-різному.
 *
 * Але сховати можна лише те, що вже мало ключ: `publish: false` в анкеті — це
 * не завжди рішення сховати. Це ще й початковий стан форми (старий
 * `ProfileScreen` стартував саме з нього) і те, як виглядає анкета, якої ніколи не публікували, —
 * і мітити її як сховану означало б викинути з пошуку тих, кого щойно завели.
 * Тож рішення читається з переходу: попередня картка вже стояла в стрічці (або
 * вже позначена схованою) — це зняття публікації; ключа в неї не було — анкета
 * так і лишається неопублікованою.
 *
 * Попередню картку передає писач (`syncMatchingCardIndex`), який її вже
 * прочитав. Коли її не передали взагалі (офлайн-збірка вузла з локальних
 * файлів), переходу нема звідки взятись — і `publish: false` береться як є, бо
 * туди він приходить із самої ж картки через `expandMatchingCard`.
 */
const resolveFeedDate = (data, { existingCard } = {}) => {
  // Публікація лише для вподобаних — явне рішення, а не стан форми, тож
  // перехід тут не питається: дати в такої картки не буває ніколи, інакше
  // запит стрічки (`startAt('')`) показав би її всім.
  if (isLikedAudienceProfile(data)) return false;
  // «Не публікувати» — теж рішення: картки не має бути й у пошуку.
  if (isPrivateProfile(data)) return false;
  if (isPublishExplicitlyDenied(data)) {
    return existingCard === undefined || hasFeedKey(existingCard) ? false : '';
  }
  if (!normalizePublish(data?.publish)) return '';
  return normalizeFeedDateValue(data?.lastLogin2)
    || normalizeFeedDateValue(data?.lastLogin)
    || normalizeFeedDateValue(data?.createdAt2)
    || normalizeFeedDateValue(data?.createdAt);
};

/**
 * Значення `blood` для картки: повна група — лише в опублікованої (дата у
 * `feedDate`), інакше ключа немає. Те саме питання ставить і разова дописка
 * карткам, опублікованим раніше (`backfillMatchingCardBlood`).
 */
/**
 * Перші рядки «Про нас» біологічних батьків для рядка стрічки. Лише в
 * опублікованої картки й лише коли в людини видима роль батьків: донорці
 * чи агенції цей текст у картці ні до чого (їх описують смуга показників і
 * програми), а поза стрічкою текст людини за межею приватності — як `blood`.
 */
export const ABOUT_SHORT_MAX_LENGTH = 180;
export const resolveCardAboutShort = (about, roles, feedDate) => {
  if (!(typeof feedDate === 'string' && feedDate.trim())) return undefined;
  if (!(roles || []).some(role => role === 'ip' || role === 'pp')) return undefined;
  const raw = Array.isArray(about) ? about[about.length - 1] : about;
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  if (text.length <= ABOUT_SHORT_MAX_LENGTH) return text;
  const cut = text.slice(0, ABOUT_SHORT_MAX_LENGTH - 1);
  const atSpace = cut.lastIndexOf(' ');
  return `${(atSpace > ABOUT_SHORT_MAX_LENGTH * 0.6 ? cut.slice(0, atSpace) : cut).replace(/[\s,.;:!?—-]+$/, '')}…`;
};

export const resolveCardBlood = (blood, feedDate) => (
  typeof feedDate === 'string' && feedDate.trim() ? projectionValue(blood) : undefined
);

/**
 * Дата публікації для анкети, яку публікують просто зараз.
 *
 * `resolveFeedDate` бере дату з анкети — останній вхід чи створення — і без
 * неї картку в стрічку не ставить: впорядкувати нема за чим. Для перебудови
 * з бази це правильно, а для самої публікації — ні: адмін ставив анкеті
 * `publish: true`, у якої ще не було ні `lastLogin`, ні `createdAt` (акаунт,
 * заведений до того, як дати почали писатись у вузли), — і картка мовчки
 * лишалась без `feedDate`. В анкеті `publish: true`, у формі «Опубліковано»,
 * а в стрічці людини немає, і жодної помилки ніде. Рішення опублікувати —
 * саме і є подією з датою, тож коли інших дат немає, нею стає сьогоднішня.
 *
 * Лише для явного рішення (`publish: true` у тому, що записують зараз), а не
 * для будь-якої перебудови: офлайн-збірка вузла з локальних файлів інакше
 * виставила б «сьогодні» всім старим анкетам без дат.
 */
export const withPublicationDate = (data, { publishRequested = false, today } = {}) => {
  if (!publishRequested || !data || typeof data !== 'object') return data;
  if (!normalizePublish(data.publish)) return data;
  if (resolveFeedDate(data)) return data;
  const date = normalizeFeedDateValue(today);
  return date ? { ...data, lastLogin2: date } : data;
};

/**
 * Збирає проєкцію з повної анкети.
 *
 * `avatar` не резолвиться зі Storage — це окремий, дорогий крок, який робить
 * фонова індексація; сюди його передають через `options.avatar`. Порожні поля
 * не пишуться взагалі: «немає значення» — це відсутність ключа, як і в
 * `searchKey`, і саме тому вузол лишається маленьким.
 *
 * `options.existingCard` — попередня картка з бази; за нею `resolveFeedDate`
 * відрізняє зняття публікації від анкети, якої ніколи не публікували.
 */
export const buildMatchingCardProjection = (userId, data, options = {}) => {
  const id = trimmed(userId) || trimmed(data?.userId);
  if (!id || !data || typeof data !== 'object') return null;

  const projection = {};
  COPIED_FIELDS.forEach(key => {
    const value = projectionValue(data[key]);
    if (value !== undefined) projection[key] = value;
  });

  const csection = firstNonEmpty(data, CSECTION_ALIASES);
  if (csection !== undefined) projection.csection = csection;

  // Похідні від полів, які самі в картку не потрапляють. Кожна з них рахується
  // тим самим кодом, що й офлайн-міграція, — інакше картка, зібрана вручну з
  // локальних файлів, розійшлася б із карткою, дописаною при збереженні анкети.
  const surnameShort = deriveSurnameShort(data.surname).value;
  if (surnameShort) projection.surnameShort = surnameShort;

  // Тільки резус. Номер групи картка не носить: разом вони складаються назад у
  // повне `blood`, а воно живе в `profileDetails` — за межею приватності, яку
  // картка й позначає. За групою стрічка фільтрує через `searchKey/blood`.
  const rh = deriveRh(data.blood).value;
  if (rh) projection.rh = rh;

  // Роль теж буває не одна: `deriveRole` навмисно віддає масив, коли анкета
  // заявляла себе в кількох ролях. `trimmed` повертав на такий масив порожній
  // рядок — і картка з двома ролями лишалась узагалі без `role`.
  //
  // Сховану роль картка не несе: стрічка гортає за роллю, і донорка, яка
  // зняла свою агентську анкету, мусить лишатись у стрічці донорок і зникнути
  // зі стрічки агенцій. Сховати всі ролі не можна — для цього є «Зняти з
  // публікації», — тож коли не лишилось жодної, картка лишає всі.
  const derivedRole = deriveRole(data).value;
  const hiddenRoles = parseHiddenRoles(data.hiddenRoles);
  const shownRole = hiddenRoles.length && Array.isArray(derivedRole)
    // Схована роль — код (`sm`), а в анкеті вона буває й старою назвою
    // («surrogate mother»): порівнюється нормалізована, інакше схована анкета
    // лишалась би в картці.
    ? derivedRole.filter(item => {
      const raw = String(item).trim().toLowerCase();
      return !hiddenRoles.includes(raw) && !hiddenRoles.includes(normalizeProfileRole(raw));
    })
    : derivedRole;
  const roleValue = Array.isArray(shownRole) && shownRole.length === 0
    ? derivedRole
    : (Array.isArray(shownRole) && shownRole.length === 1 ? shownRole[0] : shownRole);
  const role = projectionValue(roleValue);
  if (role !== undefined) projection.role = role;

  const avatar = trimmed(options.avatar) || resolveMatchingCardAvatarFromProfile(data);
  if (avatar) projection.avatar = avatar;

  // «Кого шукаємо» — те, чим біологічні батьки представляються в стрічці
  // замість зросту й ваги.
  const seekingRole = normalizeSeekingRole(data.seeking);
  if (seekingRole) projection.seekingRole = seekingRole;

  // Ані `source`, ані `fieldsCount`, ані `v` картка більше не носить. Колекцію
  // називає формат id; заповненість зі стрічки прибрано разом із фільтром; а
  // версія була потрібна лише доти, доки у вузлі лежали картки двох поколінь.
  const feedDate = resolveFeedDate(data, { existingCard: options.existingCard });
  // `false` — теж значення, і воно мусить лягти в картку: без нього сховану
  // анкету не відрізнити від тієї, яку ще не публікували.
  if (feedDate || feedDate === false) projection[MATCHING_CARD_FEED_FIELD] = feedDate;
  // Коло читачів картки: правила бази відкривають її, деталі й контакти тому,
  // кого власниця вподобала (`utils/likedAudience`). Лише поруч із `false`:
  // так само вимагає й правило поля.
  if (feedDate === false && isLikedAudienceProfile(data)) {
    projection[MATCHING_CARD_AUDIENCE_FIELD] = LIKED_AUDIENCE;
  }

  // Повна група крові — лише в опублікованої картки. Рядок стрічки показував
  // сам резус («Rh+»), і читач не розумів, яка це група. Але картку бачить
  // кожен авторизований, зокрема неопубліковану, яку знаходить пошук, а повне
  // `blood` за межею приватності (`profileDetails` відкриває саме публікація).
  // Тож у картці воно рівно доти, доки в ній стоїть дата: зняття з публікації
  // перебудовує картку, і писач знімає ключ разом з датою.
  const blood = resolveCardBlood(data.blood, feedDate);
  if (blood !== undefined) projection.blood = blood;
  const aboutShort = resolveCardAboutShort(data.moreInfo_main, listProfileRoles({ ...data, role: projection.role, userRole: projection.role }), feedDate);
  if (aboutShort) projection.aboutShort = aboutShort;

  // Переноситься, а не рахується: `syncMatchingCardIndex` перезаписує картку
  // цілком (`set`) на кожне збереження анкети, а не лише зачеплені поля. Без
  // цього переносу правка будь-якого поля анкети — імені, міста, чого завгодно
  // — тихо гасила б прапорець, виставлений писачами коментарів, і рядок
  // стрічки переставав показувати вже прочитаний відгук аж до нового.
  if (options.existingCard?.[MATCHING_CARD_REVIEW_FLAG_FIELD] === true) {
    projection[MATCHING_CARD_REVIEW_FLAG_FIELD] = true;
  }
  // З тієї ж причини: програми пише свій писач (`saveCardPrograms`), а не
  // збереження анкети.
  //
  // Окрім одного випадку: програми належать ролі (організації, а без неї —
  // батькам, `resolveProgramsOwnerRole`), і сховану роль картка не несе разом
  // з її програмами. Інакше агенція, яка сховала агентську анкету й лишила
  // анкету батьків, далі показувала б свої програми — уже під батьками.
  const programsAt = Number(options.existingCard?.[MATCHING_CARD_PROGRAMS_AT_FIELD]);
  if (Number.isFinite(programsAt) && programsAt > 0 && !isProgramsOwnerRoleHidden(listProfileRoles(data), hiddenRoles)) {
    projection[MATCHING_CARD_PROGRAMS_AT_FIELD] = programsAt;
  }
  const revision = readCardRevision(options.existingCard);
  if (revision) projection[MATCHING_CARD_REVISION_FIELD] = revision;
  const reviewsVersion = readCardReviewsVersion(options.existingCard);
  if (reviewsVersion) projection[MATCHING_CARD_REVIEWS_AT_FIELD] = reviewsVersion;

  return projection;
};

/**
 * Збирає весь вузол `matchingCards` з локальних копій колекцій.
 *
 * Це офлайн-двійник фонової індексації: жодного запиту в базу, ані на читання,
 * ані на запис. Адмін викачує анкети файлом, збирає з них вузол тут, у
 * браузері, і заливає його в базу вручну одним імпортом — замість тисяч
 * дрібних записів з телефона.
 *
 * Аватар береться лише з поля `photos` анкети: лістинг Storage — це мережа, а
 * тут її немає за визначенням. Скільки карток лишилось без аватара, функція
 * каже окремо, щоб це не було сюрпризом.
 *
 * Форма результату — вміст вузла, а не шлях від кореня: файл імпортується саме
 * в `matchingCards`, так само як індекси `searchKey` імпортуються у свій вузол.
 */
export const buildMatchingCardsPayloadFromCollections = (collectionsMap = {}) => {
  const payload = {};
  const stats = { total: 0, written: 0, skipped: 0, withAvatar: 0, inFeed: 0, byCollection: {} };

  Object.entries(collectionsMap).forEach(([collectionName, usersMap]) => {
    const collectionStats = { total: 0, written: 0, withAvatar: 0, inFeed: 0 };

    Object.entries(usersMap || {}).forEach(([userId, userData]) => {
      if (!userId || !userData || typeof userData !== 'object') return;
      collectionStats.total += 1;
      stats.total += 1;

      const projection = buildMatchingCardProjection(userId, userData);
      if (!projection) {
        stats.skipped += 1;
        return;
      }

      payload[userId] = projection;
      collectionStats.written += 1;
      stats.written += 1;
      if (projection.avatar) {
        collectionStats.withAvatar += 1;
        stats.withAvatar += 1;
      }
      if (projection[MATCHING_CARD_FEED_FIELD]) {
        collectionStats.inFeed += 1;
        stats.inFeed += 1;
      }
    });

    stats.byCollection[collectionName] = collectionStats;
  });

  stats.withoutAvatar = stats.written - stats.withAvatar;
  return { payload, stats };
};

/**
 * Чи це взагалі картка.
 *
 * Версії схеми більше немає: усі картки перебудовані, і другого покоління у
 * вузлі не лишилось. Тож питання звузилось до «чи є тут хоч щось» — порожній
 * або битий вузол читач і далі відрізняє від картки й догідратовує анкету.
 */
export const isCurrentMatchingCardSchema = card =>
  Boolean(card) && typeof card === 'object' && !Array.isArray(card) && Object.keys(card).length > 0;

/**
 * Розгортає проєкцію у форму, яку читають рендер рядка і пост-фільтри.
 *
 * Це адаптер, а не друга схема: у базі лежать похідні (`surnameShort`, `rh`,
 * `feedDate`), а стрічка й далі отримує ті імена полів, які знала
 * завжди. Тобто розділення вузлів не переписує ані `renderFacts`, ані
 * `applyMatchingSearchKeyFilters`, ані сортування — вони бачать те саме, просто
 * значення приходить з іншого місця.
 *
 * Фото вважається гідратованим: аватар уже в картці, тож стрічці нема за чим
 * іти в Storage.
 */
export const expandMatchingCard = (userId, card) => {
  if (!isCurrentMatchingCardSchema(card)) return null;
  const id = trimmed(userId);
  if (!id) return null;

  const {
    avatar, surnameShort, rh,
    [MATCHING_CARD_FEED_FIELD]: feedDate,
    [MATCHING_CARD_AUDIENCE_FIELD]: audience,
    ...rest
  } = card;

  // Повна група крові лежить лише в опублікованій картці; без неї `blood`
  // збирається з резуса. Формат той самий, який читає `toRhCategory`;
  // `toBloodGroupCategory` на голому резусі каже «групи тут немає», і фільтр за
  // групою її не питає в картки, а бере з індексу `searchKey/blood`.
  const blood = hasMeaningfulValue(rest.blood) ? rest.blood : trimmed(rh);

  return {
    ...rest,
    userId: id,
    // Повного прізвища в картці немає; стрічка показує ініціал там, де раніше
    // показувала прізвище. Ініціалів у картці буває кілька — по одному на
    // версію прізвища, зі стиранням у кінці, — тож список їде списком: звести
    // його до рядка тут означало б показати «К.,М.,» замість поточного «М.».
    ...(hasMeaningfulValue(surnameShort) ? { surname: surnameShort } : {}),
    ...(blood ? { blood } : {}),
    // Ключ стрічки є датою — картка показана; немає ключа — ні. `publish`
    // ставиться лише в першому випадку: `normalizePublish` читає відсутнє
    // значення як «не показувати», так само як у повній анкеті. Сама дата
    // віддається під старим іменем, бо за ним сортує і курсор, і
    // `compareUsersByLastLogin2`.
    //
    // `false` повертається назад як `publish: false` — і це не косметика:
    // картка перебудовується з перечитаної анкети при кожному збереженні
    // (`runMatchingCardRefresh`), тож без цього перша ж правка сусіднього поля
    // стирала б позначку «сховано» і повертала анкету в пошук.
    ...(feedDate === false ? { publish: false } : {}),
    ...(trimmed(feedDate) ? { publish: true, lastLogin2: feedDate } : {}),
    // Коло вподобаних — назад під імʼям поля анкети, разом із `publish: false`:
    // без нього перша ж правка сусіднього поля перебудувала б картку як просто
    // сховану, і вподобані перестали б її бачити. `publish` лишається `false`
    // і тут — показ відкриває лише той шлях, що довів членство читача в колі.
    ...(feedDate === false && audience === LIKED_AUDIENCE ? { [PUBLISH_AUDIENCE_FIELD]: LIKED_AUDIENCE } : {}),
    // «Кого шукаємо» — під тим самим іменем, що й в анкеті: показ читає одне
    // поле, хоч би звідки картка приїхала.
    ...(rest.seekingRole ? { seeking: rest.seekingRole } : {}),
    photos: avatar ? [avatar] : [],
    __photosHydrated: true,
    [MATCHING_SUMMARY_FLAG]: true,
  };
};

export const isMatchingSummaryCard = user => Boolean(user?.[MATCHING_SUMMARY_FLAG]);

/**
 * Проєкція будь-якого походження: рядок стрічки (`__matchingSummary`) чи
 * урізана видача пошуку (`__limitedProfile`). У кеш анкет вона не лягає:
 * `sanitizeMatchingCardForCache` знімає обидві позначки, і збережена проєкція
 * далі читалась би як повна анкета — з ініціалом замість прізвища.
 */
export const isMatchingProfileProjection = user => (
  isMatchingSummaryCard(user) || Boolean(user?.__limitedProfile)
);

/**
 * Порівняння значень, яке розуміє поле з кількох значень.
 *
 * `!==` на двох масивах істинний завжди, тож без цього писач вважав би картку
 * зміненою на кожне збереження і переписував би її дарма. Скаляр і масив з тим
 * самим значенням — теж різні: перехід між формами має доїхати до бази.
 */
const sameProjectionValue = (left, right) => {
  const leftIsObject = left !== null && typeof left === 'object';
  const rightIsObject = right !== null && typeof right === 'object';
  if (leftIsObject !== rightIsObject) return false;
  if (!leftIsObject) return left === right;

  // Позначка стирання — теж різниця, і саме та, яку легко не помітити:
  // `['Оксана']` і `['Оксана', '']` дають однакові непорожні значення, тож без
  // цієї перевірки писач вважав би картку незміненою і не доніс би до бази
  // те, що поле прибрали.
  if (hasCurrentValue(left) !== hasCurrentValue(right)) return false;

  const leftValues = collectFieldValues(left);
  const rightValues = collectFieldValues(right);
  return leftValues.length === rightValues.length
    && leftValues.every((value, index) => value === rightValues[index]);
};

/**
 * Чи змінилась проєкція? Писач звіряє її з тим, що вже лежить у базі, і мовчить,
 * коли правка анкети не зачепила жодного поля стрічки — а це більшість правок.
 */
export const areMatchingCardProjectionsEqual = (a, b) => {
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (!sameProjectionValue(a[key], b[key])) return false;
  }
  return true;
};
