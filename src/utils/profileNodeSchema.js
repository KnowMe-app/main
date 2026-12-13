/**
 * Розкладка анкети по вузлах RTDB — одне декларативне джерело правди.
 *
 * Досі анкета була одним великим змішаним обʼєктом у `users`:
 * імʼя лежало поруч із телефоном, а телефон — поруч із `deviceWidth`. Стрічці
 * потрібен десяток скалярів, а читала вона кілобайти; контакти читав кожен, хто
 * мав право на матчинг, бо вони фізично в тому ж вузлі.
 *
 * Тут описано, який вузол володіє яким полем. Цим переліком користуються троє:
 * офлайн-міграція (розкладає локальні копії колекцій), runtime-адаптер
 * (збирає анкету назад) і роутер записів (веде збережене поле у свій вузол).
 * Поки перелік один, вони не можуть розійтись.
 *
 * Legacy `/users` не рефакториться: його читає мобільний застосунок.
 */

/** Корені нових вузлів. Назви самопояснювальні — без загальних `profiles`/`contacts`. */
export const PROFILE_NODES = Object.freeze({
  matchingCards: 'matchingCards',
  profileDetails: 'profileDetails',
  profileContacts: 'profileContacts',
  profileWorkflow: 'profileWorkflow',
  profileTechnical: 'profileTechnical',
});

/** Легка картка стрічки: скаляри, які переносяться як є. */
export const MATCHING_CARD_DIRECT_FIELDS = Object.freeze([
  'name',
  'birth',
  'city',
  'region',
  'country',
  'height',
  'weight',
  'bmi',
  'ownKids',
  'csection',
  'lastDelivery',
  'maritalStatus',
  'experience',
  'eyeColor',
  'hairColor',
]);

/**
 * Похідні картки: значення рахується з іншого поля, а не копіюється.
 *
 * `role` теж тут, бо в старих даних роль лежить під двома іменами
 * (`userRole` і `role`), і звести їх до одного ключа — це рішення, а не копія.
 */
export const MATCHING_CARD_DERIVED_FIELDS = Object.freeze({
  // `hiddenRoles` — ролі, чию анкету людина сховала: картка їх не несе.
  role: ['userRole', 'role', 'hiddenRoles'],
  surnameShort: ['surname'],
  // Резус є в кожній картці. Повне `blood` картка несе лише опублікованою
  // (`MATCHING_CARD_MIRRORED_FIELDS`): поза стрічкою воно за межею
  // приватності, у `profileDetails`. Стрічка фільтрує за групою через індекс
  // `searchKey/blood`, а не за карткою.
  rh: ['blood'],
  // Мініатюра головного фото (`photoThumbs`, `utils/photoThumbs`) — теж
  // вхід картки: зʼявилась мініатюра — картка бере її замість оригіналу.
  avatar: ['avatar', 'photos', 'photoThumbs'],
  feedDate: ['publish', 'lastLogin2', 'lastLogin'],
  // Публікація «лише для вподобаних» (`utils/likedAudience`): картка несе коло
  // читачів поруч із `feedDate: false`, і саме його питають правила бази.
  audience: ['publishAudience'],
  // «Кого шукаємо» біологічних батьків. Ключ картки навмисно інший, ніж поле
  // анкети: поле, яке належить картці, роутер записів у `profileDetails` уже
  // не веде (`OWNER_BY_FIELD`).
  //
  // Програм агенцій тут немає: вони лежать окремо (`multiData/programs`), а
  // картка несе лише час їхньої зміни — `programsAt`, `MATCHING_CARD_PROGRAMS_FIELDS`.
  seekingRole: ['seeking'],
  // Перші рядки «Про нас» біологічних батьків (`resolveCardAboutShort`): без
  // них рядок батьків у стрічці майже порожній. Лише в опублікованої картки,
  // як і `blood`: поза стрічкою текст людини за межею приватності.
  aboutShort: ['moreInfo_main', 'userRole', 'role', 'hiddenRoles'],
});

/**
 * Поля-близнюки: той самий факт, записаний двічі й різними форматами.
 *
 * `lastLogin` і `lastLogin2` — це один вхід: `buildAuthSessionPayload` пише їх
 * разом з одного `getCurrentDate()`, просто перший крапками (`25.08.2026`), а
 * другий в ISO (`2026-08-25`). Те саме з `createdAt` / `createdAt2` у
 * `makeNewUser`. Тобто це не два значення, які треба звести, а одне, записане
 * двома написаннями.
 *
 * У новий вузол їде ISO-копія — і під коротким ім'ям, без «2». Не з
 * акуратності: ISO-копія чесніша. `lastLogin2` оновлюють шляхи, які до
 * крапкового `lastLogin` не доходять узагалі (вхід у застосунок, показ картки),
 * тож крапковий просто відстає. А `createdAt` рахується локальним часом, тоді
 * як `createdAt2` — UTC: анкета, створена після 21:00 за Києвом, має в них
 * різні дати, і саме ISO-копія збігається з тим, що бачить решта бази.
 *
 * Ключі перелічені в порядку переваги: перший непорожній і виграє.
 */
export const TWIN_FIELD_SOURCES = Object.freeze({
  createdAt: Object.freeze(['createdAt2', 'createdAt']),
  lastLogin: Object.freeze(['lastLogin2', 'lastLogin']),
});

/**
 * Канонічне ім'я поля в новому вузлі.
 *
 * `lastLogin2`, записаний застосунком сьогодні, лягає в `profileTechnical` під
 * ім'ям `lastLogin` — тим самим, під яким його поклала міграція. Інакше вузол
 * знову розʼїхався б на дві копії однієї дати, тільки вже після переїзду.
 */
const LEGACY_FIELD_ALIASES = Object.freeze({
  state: 'region',
  cSection: 'csection',
  c_section: 'csection',
  cesareanSection: 'csection',
});

const CANONICAL_BY_SOURCE_FIELD = Object.freeze({
  ...Object.fromEntries(
    Object.entries(TWIN_FIELD_SOURCES).flatMap(([field, keys]) => keys.map(key => [key, field])),
  ),
  ...LEGACY_FIELD_ALIASES,
});

export const resolveCanonicalFieldName = field => CANONICAL_BY_SOURCE_FIELD[field] || field;

/** Наскільки ця копія переважна: 0 — та, що виграє. */
export const twinSourceRank = field => {
  const canonical = CANONICAL_BY_SOURCE_FIELD[field];
  if (!canonical) return 0;
  return TWIN_FIELD_SOURCES[canonical].indexOf(field);
};

/**
 * Прапорець «на цю картку є публічний відгук» — третя категорія поля картки,
 * не пряма копія й не похідна з анкети: джерело правди для нього не анкета, а
 * вузол `comments/{uid}`, з яким `buildMatchingCardProjection` узагалі не
 * працює. Ставить його новий відгук тим самим записом, яким пише себе
 * (`addPublicProfileComment`), а перераховує на кожну появу й зникнення
 * відгуку тригер функцій `syncPublicReviewFlag` — правка й видалення відгуку
 * прапорця не чіпають (див. `matchingCardIndex.js`).
 */
// `reviewsAt` — час останньої зміни відгуків картки: ставить лише тригер
// функцій на кожен запис відгуку, і від нього журнал змін карток каже іншим
// пристроям, що їхній кеш відгуків застарів.
export const MATCHING_CARD_REVIEW_FIELDS = Object.freeze(['hasPublicReview', 'reviewsAt']);

/**
 * Той самий рід поля: час зміни програм (`multiData/programs/{uid}`), який
 * пише `saveCardPrograms`, а проєкція лише переносить.
 */
export const MATCHING_CARD_PROGRAMS_FIELDS = Object.freeze(['programsAt']);

/**
 * Копії полів анкети в картці стрічки: значення живе й пишеться у своєму
 * вузлі (`profileDetails`), а картка несе його копію, щоб рядок показав без
 * читання анкети. Тому власником поля картка не стає (`OWNERSHIP` їх
 * пропускає). `agencyName` — назва агенції чи клініки, коли в анкеті ще й
 * особиста роль.
 *
 * Структури волосся (`hairStructure`) тут немає навмисно: картку стрічки
 * читає кожен рядок списку, а структура — уточнення, яке «Зовнішність»
 * дописує, коли приїхала повна анкета (розгорнутий рядок, відкрита картка).
 */
// `blood` — повна група крові, і лише в опублікованої картки
// (`buildMatchingCardProjection`): без неї рядок стрічки казав «Rh+», і читач не
// розумів, яка це група.
// `orgFeatures` — ознаки агенції чи клініки («Власна лабораторія», «Без
// посередників»), коди через кому (`ORG_FEATURE_OPTIONS`).
export const MATCHING_CARD_MIRRORED_FIELDS = Object.freeze(['agencyName', 'blood', 'orgFeatures']);

/**
 * Версія анкети (`rev`, час сервера) — коли востаннє змінилось те, що бачить
 * читач повної анкети. Той самий рід поля, що `programsAt`: кеш браузера
 * звіряє з нею повну анкету й не перечитує незмінену. Пише її лише
 * `syncMatchingCardIndex` після запису вузлів, тож з анкетою вона назад не
 * їде: роутер записів її не знає (`OWNERSHIP` пропускає) — інакше збереження
 * форми з прочитаною колись версією відкотило б її назад.
 */
export const MATCHING_CARD_REVISION_FIELDS = Object.freeze(['rev']);

/** Повний набір ключів, які має право лежати в картці стрічки. */
export const MATCHING_CARD_ALLOWED_FIELDS = Object.freeze([
  ...MATCHING_CARD_DIRECT_FIELDS,
  ...Object.keys(MATCHING_CARD_DERIVED_FIELDS),
  ...MATCHING_CARD_REVIEW_FIELDS,
  ...MATCHING_CARD_PROGRAMS_FIELDS,
  ...MATCHING_CARD_MIRRORED_FIELDS,
  ...MATCHING_CARD_REVISION_FIELDS,
]);

/**
 * Приватні контакти. Сюди ж — точна адреса (`street`); місто/область/країна
 * лишаються в картці стрічки, бо на них фільтрує саме стрічка.
 */
export const PROFILE_CONTACT_FIELDS = Object.freeze([
  'phone',
  'email',
  'instagram',
  'facebook',
  'telegram',
  'telegram2',
  'tiktok',
  'vk',
  'otherLink',
  'other',
  'ameblo',
  'linkedin',
  'twitter',
  'youtube',
  'skype',
  'whatsapp',
  'viber',
  'line',
  'website',
  'street',
]);

/** Внутрішні робочі дані профілю. `getInTouch`/`lastLogin`/`publish` сюди не йдуть. */
export const PROFILE_WORKFLOW_FIELDS = Object.freeze([
  'lastAction',
  'cycleStatus',
  'lastCycle',
]);

/**
 * Права доступу — теж технічні дані, і живуть вони в `profileTechnical`.
 *
 * Спершу їх лишали в legacy-колекціях: правила бази читають рівень доступу
 * саме звідти, і друга копія прав, яку ніхто не синхронізує, — це гірше, ніж
 * незручний залишок. Але з цього виходило, що очищена legacy-анкета мусить
 * везти права з файлу у файл вічно, а вузол акаунта — не знати про них нічого.
 *
 * Тепер джерело істини одне і воно нове: правила питають про рівень доступу і
 * `profileTechnical` теж, тож поле переїжджає туди разом з рештою технічного, а
 * з колекції зникає. `/users` при цьому не чіпається — там своя копія лишається
 * як була, і саме тому переїзд нікому не знімає доступ.
 */
// `accessLevel`, `canCreateProfiles` і `additionalAccessRules` прибрано 22.11:
// прав вони більше не дають, тож роутер записів їх не пише нікуди.
export const PROFILE_TECHNICAL_ACCESS_FIELDS = Object.freeze([
  'multiDataAccessUserIds',
  'multiDataSourceUserIds',
  // Додаткові екрани (Flow), відкриті адміном (`SCREEN_ACCESS_OPTIONS`).
  'screenAccess',
]);

/** Технічні дані та account metadata. Без device-полів. */
export const PROFILE_TECHNICAL_FIELDS = Object.freeze([
  // `lastLogin` і `createdAt` тут в однині: пари з «2» більше немає, значення
  // береться з ISO-копії, а ім'я лишається коротке. Звідки саме береться —
  // у `TWIN_FIELD_SOURCES`.
  'lastLogin',
  'registrationDate',
  'areTermsConfirmed',
  'createdAt',
  'language',
  'login',
  ...PROFILE_TECHNICAL_ACCESS_FIELDS,
]);

/**
 * Залишкові дані анкети — явний allowlist, а не «все, що лишилось».
 *
 * `profileDetails` не є копією старої анкети: базові поля канонічно живуть у
 * картці стрічки, і дублювати їх тут заборонено. Винятки — навмисно різна
 * деталізація: `surname` проти `surnameShort` і `blood` проти `rh`.
 */
export const PROFILE_DETAIL_FIELDS = Object.freeze([
  // повна деталізація того, що в картці лежить урізаним
  'surname',
  // назва агенції чи клініки, коли в анкеті ще й особиста роль: імʼя тоді
  // належить людині (`MyProfile`, `agencyName`)
  'agencyName',
  // ознаки агенції чи клініки (`ORG_FEATURE_OPTIONS`), копія в картці стрічки
  'orgFeatures',
  // «Ускладнення здоровʼя, вагітності, пологів» — «Ні» або розповідь
  'healthComplications',
  'blood',
  'photos',
  'photo',
  // мініатюри фото для стрічки: імʼя файлу оригіналу → адреса мініатюри
  'photoThumbs',

  // зовнішність
  'hairStructure',
  'bodyType',
  'faceShape',
  'noseShape',
  'lipsShape',
  'chin',
  'breastSize',
  'clothingSize',
  'shoeSize',
  'glasses',
  'race',

  // освіта / професія / особисте
  'education',
  'profession',
  'hobbies',
  'sport',
  'moreInfo_main',
  // Публічний коментар анкети. Свого вузла в нього не було, тож роутер його
  // мовчки викидав, а в legacy `/users` його вже ніхто не читає: у стрічці й на
  // сторінці анкети він показується з того, що зібрав `readProfileFromNodes`.
  'publicComment',
  'reward',
  'fathersname',
  // Готовність до програми «Мого профілю» (`utils/profileAnswers`): де
  // готова проходити програму й які країни. Без власного рядка тут роутер
  // записів мовчки відкидав би їх, і в базу вони не потрапляли б.
  'programPlace',
  'programPlaceNote',

  // анкета здоровʼя
  'alcohol',
  'allergy',
  'smoking',
  'surgeries',
  'chronicDiseases',
  'twinsInFamily',

  // IP / подружжя
  'nameWife',
  'nameHusband',
  'birthWife',
  'birthHusband',
  'raceWife',
  'raceHusband',
  'weightWife',
  'weightHusband',
  'heightWife',
  'heightHusband',
  'eyeColorWife',
  'eyeColorHusband',
  'hairColorWife',
  'hairColorHusband',
  'chinWife',
  'chinHusband',
  'faceShapeWife',
  'faceShapeHusband',
  'lipsShapeWife',
  'lipsShapeHusband',
  'noseShapeWife',
  'noseShapeHusband',
  'bloodWife',
  'bloodHusband',
  'peculiaritiesWife',
  'peculiaritiesHusband',

  // решта відомих питань анкети
  'surrogacyProgramInterest',
  'interestInSurrogacy',
  'pastSurrogacyExperience',
  'surrogacyExperience',
  // Скільки ембріонів СМ готова перенести — для підбору програм СМ.
  'embryoTransfer',
  // Згода чоловіка на програму (заміжня СМ) — для підбору програм СМ.
  'spouseConsent',
  'opuCountry',
  'opuDate',
  'opuEggsNumber',

  // агенція / клініка. `programs` тут лише для старих записів: програми
  // переїхали в `multiData/programs/{uid}` (`utils/programsStore`), і «Мій
  // профіль» переносить знайдене тут туди, а звідси знімає. Послуги й досвід
  // з анкети прибрано — їх не заповнював ніхто, — поля лишаються для вже
  // записаного.
  'programs',
  'services',
  'workLocations',
  'foundedYear',
  'programsCompleted',

  // ролі, чию анкету людина сховала (`parseHiddenRoles`)
  'hiddenRoles',

  // біологічні батьки: кого шукають і яких рис хочуть
  'seeking',
  'parentPreferences',
  'programLocation',
  'parentVia',
]);

/**
 * Поля, які не переносяться у новий backend узагалі.
 *
 * `device*` — архаїка часів, коли розмір екрана писався в анкету. `attitude`,
 * `blackList`, `whiteList` — мертві списки. Кеш-артефакти опиняються в анкеті
 * випадково, через збереження стану UI. У legacy `/users` вони можуть лишатись
 * скільки завгодно: цей перелік каже лише, що в нові вузли їх не копіюють.
 */
export const NEVER_MIGRATED_FIELDS = Object.freeze([
  'deviceWidth',
  'deviceHeight',
  'deviceResize',
  'attitude',
  'blackList',
  'whiteList',
  'cachedAt',
  'cacheVersion',
  '__photosHydrated',
  'loading',
  'loadingCounter',

  // Далі — рівно той перелік, який `config.js` уже вважає таким, що не має
  // права лежати на картці (`transientUserDataKeys`). Без нього ті самі ключі
  // потрапляли у звіті міграції в купку «поле поза жодним allowlist», тобто в
  // список рішень для людини, — хоча рішення по них давно ухвалене: кеш-мітки
  // транзитні, а `myComment` має власне сховище `multiData/comments`.
  '__sourceCollection',
  'cashVersion',
  'cash version',
  'localVersion',
  'localUpdatedAt',
  'source',
  '__profileSnapshotVersion',
  '__profileSnapshotSource',
  '__profileSnapshotUpdatedAt',
  'myComment',

  // Технічні мітки самого запису, а не анкети: `id` і `userId` дублюють адресу
  // вузла, `collection` каже, з якого файлу запис прочитали, `updatedAt` —
  // коли його востаннє записав UI. Жодне з них не описує людину, і рішення по
  // них ухвалювати нема кому.
  'id',
  'collection',
  'updatedAt',
]);

/**
 * Права, які в нові вузли не їдуть узагалі.
 *
 * Лишився один: `godMode` — аварійний прапорець, який не видають ні формою, ні
 * міграцією. Решта прав переїхала в `profileTechnical` (див.
 * `PROFILE_TECHNICAL_ACCESS_FIELDS`), але забороненими для картки стрічки,
 * деталей і контактів лишились усі: технічне право не має права лежати там.
 */
export const ACCESS_CONTROL_FIELDS = Object.freeze([
  'godMode',
]);

/** Усі права разом — там, де питання «чи це взагалі право доступу». */
export const ALL_ACCESS_CONTROL_FIELDS = Object.freeze([
  ...PROFILE_TECHNICAL_ACCESS_FIELDS,
  ...ACCESS_CONTROL_FIELDS,
]);

/**
 * Персональні дані власника щодо чужих карток — окремий вузол `multiData`.
 *
 * `getInTouch` каже, коли з контактом звʼязатись; анкети це не описує — та
 * сама жінка для одного адміна «подзвонити 1 вересня», а для іншого не
 * записана взагалі.
 */
export const MULTI_DATA_GET_IN_TOUCH_PATH = 'multiData/getInTouch';

/**
 * `writer` — теж не поле анкети, а позначка того, хто з нею спілкувався.
 *
 * У старих даних воно лежить в анкеті рядком на кшталт «Ik, » або «IgTT, » —
 * тобто ініціалами адмінів, які писали цьому контакту, і яким саме способом.
 */
export const MULTI_DATA_WRITER_PATH = 'multiData/writer';

/**
 * Персональний графік стимуляції — така сама позначка, тільки таблицею.
 *
 * Сусідній `multiData/stimulation` — це вже зведена таблиця медикаментів
 * (`rows`/`startDate`), яку будує сторінка графіка. Тут же лежить те, з чого
 * вона будується, — сире поле анкети, тому і вузол окремий.
 */
export const MULTI_DATA_STIMULATION_SCHEDULE_PATH = 'multiData/stimulationSchedule';

/**
 * Поля, які належать не анкеті, а тому, хто їх поставив.
 *
 * Форма в усіх одна: `{path}/{ownerId}/{profileId}` = значення. Раніше короткі
 * позначки лежали навпаки — значення в назві ключа, анкети прапорцями під ним,
 * — щоб однакове значення не плодило тисячі однакових підструктур. Ця економія
 * коштувала дорожче, ніж давала:
 *
 *   — значення мусило ставати ключем, тобто втрачати `.`, `/`, `#`, `[`, `]`
 *     і власну довжину: нотатка адміна поверталась йому переписаною;
 *   — зміна значення була не записом, а переїздом між двома ключами;
 *   — база не вміла ані відсортувати такі позначки, ані взяти діапазон: під
 *     ключем лежить набір анкет, а не значення.
 *
 * Значенням під анкетою все це зникає, а замість втраченої економії зʼявляється
 * індекс: `.indexOn: ".value"` на вузлі власника (див. `OWNER_MULTI_DATA_INDEXED_FIELDS`)
 * дає `orderByValue()` — і сортування за датою «звʼязатись», і вибірку
 * діапазону, які раніше довелось би робити в памʼяті браузера.
 */
export const OWNER_MULTI_DATA_FIELDS = Object.freeze([
  Object.freeze({ field: 'getInTouch', path: MULTI_DATA_GET_IN_TOUCH_PATH, indexed: true, stringOnly: true }),
  Object.freeze({ field: 'writer', path: MULTI_DATA_WRITER_PATH, stringOnly: true }),
  Object.freeze({ field: 'stimulationSchedule', path: MULTI_DATA_STIMULATION_SCHEDULE_PATH }),
]);

/**
 * Поля власника, за якими база сортує сама.
 *
 * Індексується скаляр, за яким є сенс упорядковувати чи брати діапазон: дата
 * «звʼязатись» — так, таблиця графіка — ні, її не порівнюють.
 */
export const OWNER_MULTI_DATA_INDEXED_FIELDS = Object.freeze(
  OWNER_MULTI_DATA_FIELDS.filter(entry => entry.indexed).map(entry => entry.field),
);

/**
 * Поля власника, які база приймає лише рядком.
 *
 * Це не здогад про дані, а копія правила: на `multiData/getInTouch/$ownerId/$userId`
 * і на `multiData/writer/$ownerId/$userId` у `database.rules.json` стоїть
 * `.validate: "!newData.exists() || newData.isString()"`, а на графіку
 * стимуляції — ні, бо він таблиця. Перелік потрібен саме тут: переїзд мусить
 * зводити значення до рядка ще на етапі плану, інакше масив зі старої анкети
 * доходить до заливки і провалює `.validate` — а це PERMISSION_DENIED на цілу
 * порцію, без натяку, який саме запис завинив.
 */
export const OWNER_MULTI_DATA_STRING_FIELDS = Object.freeze(
  OWNER_MULTI_DATA_FIELDS.filter(entry => entry.stringOnly).map(entry => entry.field),
);

const OWNERSHIP = [
  [PROFILE_NODES.matchingCards, MATCHING_CARD_ALLOWED_FIELDS.filter(field => (
    !MATCHING_CARD_MIRRORED_FIELDS.includes(field) && !MATCHING_CARD_REVISION_FIELDS.includes(field)
  ))],
  [PROFILE_NODES.profileContacts, PROFILE_CONTACT_FIELDS],
  [PROFILE_NODES.profileWorkflow, PROFILE_WORKFLOW_FIELDS],
  [PROFILE_NODES.profileTechnical, PROFILE_TECHNICAL_FIELDS],
  [PROFILE_NODES.profileDetails, PROFILE_DETAIL_FIELDS],
];

const OWNER_BY_FIELD = OWNERSHIP.reduce((acc, [node, fields]) => {
  fields.forEach(field => {
    // Перший вузол у списку виграє: `surname` належить `profileDetails`, але
    // `surnameShort` — картці, і вони не конфліктують, бо це різні ключі.
    if (!(field in acc)) acc[field] = node;
  });
  return acc;
}, {});

/**
 * Куди писати поле після того, як існуюча логіка редагування вже вирішила,
 * яке значення прийняте (§26 ТЗ). Роутер не приймає рішень про значення — лише
 * про шлях.
 *
 * `null` означає «нове місце не визначене»: такі поля лишаються у legacy
 * `/users`, і рішення по них ухвалює людина, а не міграція.
 */
export const resolveFieldOwnerNode = field => OWNER_BY_FIELD[resolveCanonicalFieldName(field)] || null;

/**
 * Далі — те, що потрібне самій міграції.
 *
 * Ці переліки жили тут і раніше; їх прибрали разом з інструментом міграції, і
 * повертаються вони разом із ним. Тримати їх у схемі, а не в міграції, — умова:
 * розкладка полів мусить мати одне джерело, інакше міграція розкладе анкету не
 * так, як її розкладає щоденне збереження.
 */

/**
 * Синоніми джерела: під яким іще іменем те саме поле лежить у старих даних.
 *
 * `state` — це та сама область, яку картка тримає в `region`: у мобільних
 * анкетах поле називалось так, і в даних воно лежить рядком на кшталт
 * «Донецкая область» або «Bayern». Окремого ключа в картці йому не заводять —
 * стрічка фільтрує по локації одним полем, і другий ключ означав би дві різні
 * відповіді на те саме питання. Тож `state` їде в `region`, а якщо обидва є і
 * розходяться — це звичайний конфлікт, а не тихе перезаписування.
 */
export const MATCHING_CARD_FIELD_SOURCES = Object.freeze({
  region: Object.freeze(['region', 'state']),
});

/**
 * Під яким ключем поле може лежати в старих даних — усі вузли разом.
 *
 * Синонім (`state` -> `region`) і близнюк (`lastLogin2` -> `lastLogin`)
 * читаються однаково, а розходяться в тому, що робити з програшною копією:
 * синонім лишається людині як розбіжність, близнюк зникає, бо це те саме
 * значення. Цю різницю знає міграція, а не цей перелік.
 */
export const FIELD_SOURCES = Object.freeze({
  ...MATCHING_CARD_FIELD_SOURCES,
  ...TWIN_FIELD_SOURCES,
});

/** Чи є в поля близнюк, тобто друга копія того самого значення. */
export const isTwinField = field => Object.prototype.hasOwnProperty.call(TWIN_FIELD_SOURCES, field);

/** Усі ключі джерела, з яких збирається картка, включно з синонімами. */
export const MATCHING_CARD_SOURCE_FIELDS = Object.freeze([...new Set(
  MATCHING_CARD_DIRECT_FIELDS.flatMap(field => MATCHING_CARD_FIELD_SOURCES[field] || [field]),
)]);

/**
 * Чого в картці стрічки бути не повинно — перелік із ТЗ, дослівно.
 *
 * Це не документація, а тест: правила бази тримають той самий allowlist, і
 * `databaseRulesProfileNodes` звіряє одне з одним.
 */
export const MATCHING_CARD_FORBIDDEN_FIELDS = Object.freeze([
  'surname',
  // `blood` тут більше немає: опублікована картка несе повну групу
  // (`MATCHING_CARD_MIRRORED_FIELDS`). Окремий номер групи — так само ні.
  'bloodGroup',
  'phone',
  'email',
  'instagram',
  'facebook',
  'telegram',
  'contacts',
  'source',
  'fieldsCount',
  'v',
  'sortAt',
  'publish',
  'lastLogin',
  'lastLogin2',
  'lastAction',
  'getInTouch',
  'lastCycle',
  'cycleStatus',
  'registrationDate',
  'myComment',
  'publicComment',
  'accessLevel',
  'canCreateProfiles',
  'screenAccess',
  'additionalAccessRules',
  'multiDataAccessUserIds',
  'deviceWidth',
  'deviceHeight',
  'deviceResize',
  // Сира назва локації: у картці вона живе під `region`, і другого ключа
  // для тієї самої області там бути не повинно.
  'state',
]);

/** Пароль не потрапляє нікуди. Його поява в даних — інцидент, а не поле. */
export const SECRET_FIELDS = Object.freeze(['password']);

/** Самі назви полів — там, де шлях не потрібен. */
export const OWNER_MULTI_DATA_FIELD_NAMES = Object.freeze(
  OWNER_MULTI_DATA_FIELDS.map(entry => entry.field),
);

/**
 * Чого не має бути в очищеній копії колекції.
 *
 * Це не той самий перелік, що `NEVER_MIGRATED_FIELDS`: там сказано, чого не
 * копіюють у нові вузли, а тут — чого не тягнуть далі взагалі. Різниця видна
 * на `photo` і `login`: обидва мають своє нове місце, але якщо після всіх
 * груп вони й досі лежать у залишку, то лежать вони там порожніми або
 * зайвими, і в наступний прогін їх не беруть.
 *
 * `userId` та `id` — адреса запису, а не дані; `password` у файлі, який
 * зберігають на диску, — інцидент; решта — кеш-мітки, розміри екрана і мертві
 * списки, які й так нікуди не їдуть.
 */
export const CLEANED_COLLECTION_NOISE_FIELDS = Object.freeze([
  'blackList',
  'whiteList',
  'attitude',
  'userId',
  'deviceHeight',
  'deviceResize',
  'deviceWidth',
  'photo',
  'cachedAt',
  'updatedAt',
  '__sourceCollection',
  'id',
  'login',
  'password',
  'cacheVersion',
  'collection',
]);

/**
 * Що лишається в очищеній копії завжди — навіть порожнім.
 *
 * Права, які нікуди не переїжджають, живуть тільки в самій колекції. Якби
 * очищення прибрало їх разом із рештою порожніх ключів, залитий назад файл
 * зняв би делегування — і зробив би це мовчки. Решта прав тут не потрібна:
 * вона переїжджає в `profileTechnical`, а звідти вже зникає з колекції як усе
 * перенесене.
 */
export const CLEANED_COLLECTION_PRESERVED_FIELDS = Object.freeze([
  ...ACCESS_CONTROL_FIELDS,
]);

/** Поле, за яким і сортується, і фільтрується стрічка. */
export const FEED_DATE_FIELD = 'feedDate';

/** Усі поля, яким розкладка дала нове місце. */
export const ALL_MAPPED_FIELDS = Object.freeze(Object.keys(OWNER_BY_FIELD).sort());

/** Чи можна це поле взагалі переносити у нові вузли. */
export const isMigratableField = field => (
  !NEVER_MIGRATED_FIELDS.includes(field)
  && !ACCESS_CONTROL_FIELDS.includes(field)
  && !SECRET_FIELDS.includes(field)
);
