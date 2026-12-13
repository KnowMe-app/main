import { uiText } from '../utils/uiTranslations';
import { resolveProfileLanguage } from '../utils/profileTexts';
import { getExtraLocale, translateOptionValue } from '../utils/locales';

export const yesNoOptions = [
  { placeholder: 'No', ukrainian: 'Ні' },
  { placeholder: 'Yes', ukrainian: 'Так' },
];

export const inputFields = [
  
];

const hasDisplayText = value => typeof value === 'string' ? value.trim() !== '' : value != null;

/*
 * Підпис, підказка й варіант списку знають мову інтерфейсу — але лише там, де
 * її передали.
 *
 * Мова тут необовʼязковий аргумент навмисно: ці ж поля малює десяток екранів
 * поза матчингом (анкета адміна, редагування, імпорт), і всі вони лишаються
 * українськими, як були. Екран, який мову вже знає, передає її — і той самий
 * підпис їде обраною мовою.
 *
 * Варіант списку перекладати не треба взагалі: у формі він уже лежить парою
 * (`placeholder` англійською, `ukrainian` українською), тож англійський бік
 * просто береться з пари.
 */
export const getFieldLabel = (field, language) => {
  const candidates = [field?.ukrainian, field?.label, field?.name];
  const firstValue = candidates.find(hasDisplayText);
  const label = firstValue ?? '';

  return language ? uiText(label, language) : label;
};

export const getFieldPlaceholder = (field, language) => {
  const placeholder = field?.placeholder ?? '';

  return language ? uiText(placeholder, language) : placeholder;
};

export const getFieldHint = (field, language) => {
  const hint = field?.ukrainianHint ?? field?.hint ?? '';

  return language ? uiText(hint, language) : hint;
};

export const getOptionLabel = (option, language) => {
  if (language && getExtraLocale(resolveProfileLanguage(language))) {
    const en = option?.placeholder ?? option?.label ?? option?.value ?? '';
    return translateOptionValue(resolveProfileLanguage(language), '', en) || en;
  }
  if (language && resolveProfileLanguage(language) === 'en') {
    return option?.placeholder ?? option?.label ?? option?.value ?? '';
  }

  return option?.label ?? option?.ukrainian ?? option?.placeholder ?? option?.value ?? '';
};

export const getOptionValue = option =>
  option?.value ?? option?.placeholder ?? option?.label ?? '';


export const inputFieldsEdRowOpu = [
  { name: 'opuDate', placeholder: '30.03.2022', hint: 'date of OPU', svg: 'no', width: '33%', ukrainianHint: 'дата пункції' },
  { name: 'opuCountry', placeholder: 'Ireland', hint: 'country', svg: 'no', width: '33%', ukrainian: 'Ірландія', ukrainianHint: 'країна батьків' },
  { name: 'opuEggsNumber', placeholder: '15', hint: '№ of oocytes', svg: 'no', width: '33%', ukrainianHint: 'отримано клітин' },
];


export const faceShapeOptions = [
  { placeholder: 'Oval', ukrainian: 'Овальне' },
  { placeholder: 'Round', ukrainian: 'Кругле' },
  { placeholder: 'Square', ukrainian: 'Квадратне' },
  { placeholder: 'Rectangle', ukrainian: 'Прямокутне' },
  { placeholder: 'Triangular', ukrainian: 'Трикутне' },
  { placeholder: 'Heart-shaped', ukrainian: 'У формі серця' },
  { placeholder: 'Oblong', ukrainian: 'Видовжене' },

  
];

export const noseShapeOptions = [
  { placeholder: 'Straight', ukrainian: 'Прямий' },
  { placeholder: 'Aquiline', ukrainian: 'Орлиний' },
  { placeholder: 'Crooked', ukrainian: 'Кирпатий' },
  { placeholder: 'Roman', ukrainian: 'Римський' },
  { placeholder: 'Snub', ukrainian: 'Витягнутий' },
  { placeholder: 'Greek', ukrainian: 'Грецький' },
  { placeholder: 'Nubian', ukrainian: 'Нубійський' },
  { placeholder: 'Upturned', ukrainian: 'Загострений' },
];

export const lipsShapeOptions = [
  { placeholder: 'Full', ukrainian: 'Повні' },
  { placeholder: 'Thin', ukrainian: 'Тонкі' },
  { placeholder: 'Wide', ukrainian: 'Широкі' },
  { placeholder: 'Plump', ukrainian: 'Пишні' },
  // Старі анкети мають «average»: без варіанта речення губило губи, і вони
  // стояли окремим рядком англійською.
  { placeholder: 'Average', ukrainian: 'Середні', legacy: true },
];

export const chinShapeOptions = [
  { placeholder: 'Oval', ukrainian: 'Овальне' },
  { placeholder: 'Pointed', ukrainian: 'Гостре' },
  { placeholder: 'Round', ukrainian: 'Кругле' },
  { placeholder: 'Square', ukrainian: 'Квадратне' },
  { placeholder: 'Double', ukrainian: 'Подвійне' },
  { placeholder: 'Prominent', ukrainian: 'Виступаюче' },
  { placeholder: 'Slanted', ukrainian: 'Скошене' },
  { placeholder: 'Cleft', ukrainian: 'З ямкою' },
  { placeholder: 'Rectangular', ukrainian: 'Прямокутне' },

  
];

// Етнічна група
export const raceOptions = [
  { placeholder: 'European', ukrainian: 'Європейська' },
  { placeholder: 'Middle Eastern', ukrainian: 'Близькосхідна' },
  { placeholder: 'Indian', ukrainian: 'Індійська' },
  { placeholder: 'Asian', ukrainian: 'Азіатська' },
  { placeholder: 'African', ukrainian: 'Африканська' },
  { placeholder: 'Latino', ukrainian: 'Латиноамериканська' },

  
];

export const hairColorOptions = [
  // Тринадцять відтінків казали про те саме по кілька разів («Темне»,
  // «Брюнет», «Темний брюнет»; «Коричневе», «Шатен», «Каштанове»). Форма
  // пропонує сім; решта лишається `legacy` — з неї перекладаються вже записані
  // анкети, а запропонованою вона стає лише там, де саме вона й записана.
  // Колір волосся описує жінку, тож іменники — жіночого роду: «Брюнетка»,
  // «Шатенка». У реченні перед «волоссям» їх замінює прикметник
  // (`utils/profileSentences`, «темне», «світло-каштанове»).
  { placeholder: 'Brunette', ukrainian: 'Брюнетка' },
  { placeholder: 'Shoten', ukrainian: 'Шатенка' },
  { placeholder: 'Chestnut', ukrainian: 'Каштанове' },
  { placeholder: 'Fair', ukrainian: 'Русяве' },
  { placeholder: 'Dark Blonde', ukrainian: 'Темно-русяве' },
  { placeholder: 'Blonde', ukrainian: 'Блондинка' },
  { placeholder: 'Red', ukrainian: 'Руде' },
  { placeholder: 'Gray', ukrainian: 'Сиве' },
  { placeholder: 'Dark', ukrainian: 'Темне', legacy: true },
  { placeholder: 'Brown', ukrainian: 'Коричневе', legacy: true },
  { placeholder: 'Dark Brown', ukrainian: 'Темно-коричневе', legacy: true },
  { placeholder: 'Dark Chestnut', ukrainian: 'Темно-каштанове', legacy: true },
  { placeholder: 'Dark Brunette', ukrainian: 'Темна брюнетка', legacy: true },
  //
];

export const eyeColorOptions = [
  // «Карі» й «Коричневі» — одне й те саме українською. Пропонується одне
  // значення; `Hazel` лишається для вже записаних анкет і показується так само.
  { placeholder: 'Brown', ukrainian: 'Карі' },
  { placeholder: 'Gray', ukrainian: 'Сірі' },
  { placeholder: 'Hazel', ukrainian: 'Карі', legacy: true },
  { placeholder: 'Blue', ukrainian: 'Сині' },
  { placeholder: 'Green', ukrainian: 'Зелені' },
  { placeholder: 'Brown-Green', ukrainian: 'Коричнево-зелені' },
  { placeholder: 'Gray-Green', ukrainian: 'Сіро-зелені' },
  { placeholder: 'Gray-Blue', ukrainian: 'Сіро-голубі' },
  { placeholder: 'Sky-Blue', ukrainian: 'Голубі' },
   
];

export const hairStructureOptions = [
  { placeholder: 'Straight', ukrainian: 'Пряме' },
  { placeholder: 'Curly', ukrainian: 'Кучеряве' },
  { placeholder: 'Wavy', ukrainian: 'Хвилясте' },
  // «Гладке» — те саме, що «Пряме».
  { placeholder: 'Smooth', ukrainian: 'Гладке', legacy: true },
  { placeholder: 'Thick', ukrainian: 'Густе' },
  { placeholder: 'Thin', ukrainian: 'Тонке' },
  { placeholder: 'Porous', ukrainian: 'Пористе' },

  
];

export const bodyTypeOptions = [
  { placeholder: 'Pear', ukrainian: 'Груша' },
  { placeholder: 'Round', ukrainian: 'Яблуко' },
  { placeholder: 'Rectangle', ukrainian: 'Прямокутник' },
  { placeholder: 'Triangle', ukrainian: 'Трикутник' },
  { placeholder: 'Hourglass', ukrainian: 'Пісочний годинник' },
  { placeholder: 'Inverted Triangle', ukrainian: 'Перевернутий трикутник' },

  
];

export const educationOptions = [
  { placeholder: 'No', ukrainian: 'Ні' },
  { placeholder: 'Yes', ukrainian: 'Так' },
];

export const educationModalOptions = [
  { placeholder: 'Higher', ukrainian: 'Вища освіта' },
  { placeholder: 'Technical', ukrainian: 'Професійно-технічна освіта' },
  { placeholder: 'Secondary', ukrainian: 'Загальна середня освіта' },
  { placeholder: 'Bachelor', ukrainian: 'Бакалавр' },
  { placeholder: 'Master', ukrainian: 'Магістр' },
  { placeholder: 'PhD', ukrainian: 'Доктор філософії (PhD)' },
];

// «Освіта: Ні / Так» не казала нічого: освіта є майже в кожної. Форма питає
// рівень (ті самі варіанти, що й у модалці), а «Так/Ні» лишаються `legacy` —
// для вже записаних анкет.
const educationLevelOptions = [
  ...educationModalOptions,
  ...educationOptions.map(option => ({ ...option, legacy: true })),
];

// Хобі — це текст («читання, йога»), а не так/ні. Варіанти лишаються лише
// для перекладу вже записаних «Yes»/«No»; форма пропонує поле.
const hobbyLegacyOptions = yesNoOptions.map(option => ({ ...option, legacy: true }));


export const surrogacyProgramInterestOptions = [
  { placeholder: 'Not considering at all', ukrainian: 'Зовсім не розглядаю' },
  { placeholder: 'Maybe later', ukrainian: 'Можливо, пізніше' },
  { placeholder: 'Need more information', ukrainian: 'Потрібно більше інформації' },
  { placeholder: 'Open to consultation', ukrainian: 'Готова до консультації' },
  { placeholder: 'Considering', ukrainian: 'Розглядаю' },
];

// Скільки ембріонів СМ готова перенести за раз: звіряється з вимогою
// програми «Перенос ембріонів» і вирішує, чи рахувати доплату за двійню.
export const embryoTransferOptions = [
  { value: 'one', label: 'Лише 1', placeholder: 'Only 1' },
  { value: 'upToTwo', label: '1 або 2', placeholder: '1 or 2' },
  { value: 'discuss', label: 'Обговорю', placeholder: 'Open to discuss' },
];

// Згода чоловіка на програму — питання лише до заміжньої СМ: звіряється з
// вимогою програми «Згода чоловіка» (`requirements.spouseConsent`).
export const spouseConsentOptions = [
  { value: 'yes', label: 'Згода є', placeholder: 'Has consent' },
  { value: 'no', label: 'Згоди немає', placeholder: 'No consent' },
];

export const csectionOptions = [
  { placeholder: '-', ukrainian: 'Ні' },
  { placeholder: '1', ukrainian: '1' },
  { placeholder: '2', ukrainian: '2' },
];





export const pickerFields = [
  // базове
  { name: 'name', label: 'Ім’я', ukrainian: 'Ім’я', placeholder: 'Марія', svg: 'user' },
  { name: 'surname', label: 'Прізвище', ukrainian: 'Прізвище', placeholder: 'Іваненко', svg: 'user' },
  { name: 'birth', label: 'Дата народження', ukrainian: 'Дата народження', placeholder: 'дд.мм.рррр', ukrainianHint: 'Формат: дд.мм.рррр', svg: 'no', width: '33%' },
  { name: 'country', label: 'Країна', ukrainian: 'Країна', placeholder: 'Україна', svg: 'no', width: '33%' },
  { name: 'region', label: 'Область', ukrainian: 'Область', placeholder: 'Київська', svg: 'no', width: '33%' },
  { name: 'city', label: 'Місто', ukrainian: 'Місто', placeholder: 'Київ', svg: 'no', width: '33%' },

  // контакти
  { name: 'email', label: 'Email', ukrainian: 'Email', placeholder: 'name@example.com', svg: 'mail' },
  { name: 'phone', label: 'Телефон', ukrainian: 'Телефон', placeholder: '380 67 123 45 67', ukrainianHint: 'Номер у міжнародному форматі', svg: 'phone' },
  { name: 'telegram', label: 'Telegram', ukrainian: 'Telegram', placeholder: 'username', svg: 'telegram-plane' },
  { name: 'facebook', label: 'Facebook', ukrainian: 'Facebook', placeholder: 'username', svg: 'facebook-f' },
  { name: 'instagram', label: 'Instagram', ukrainian: 'Instagram', placeholder: 'username', svg: 'instagram' },
  { name: 'tiktok', label: 'TikTok', ukrainian: 'TikTok', placeholder: 'username', svg: 'tiktok' },
  { name: 'twitter', label: 'X / Twitter', ukrainian: 'X / Twitter', placeholder: 'username', svg: 'no' },
  { name: 'linkedin', label: 'LinkedIn', ukrainian: 'LinkedIn', placeholder: 'username', svg: 'no' },
  { name: 'youtube', label: 'YouTube', ukrainian: 'YouTube', placeholder: 'username', svg: 'no' },
  { name: 'vk', label: 'VK', ukrainian: 'VK', placeholder: '123456789', svg: 'vk' },

  // медичне
  { name: 'ownKids', label: 'Кількість пологів', ukrainian: 'Кількість пологів', placeholder: '1', svg: 'no' },
  { name: 'lastDelivery', label: 'Останні пологи', ukrainian: 'Останні пологи', placeholder: 'дд.мм.рррр', ukrainianHint: 'Коли були останні пологи', svg: 'no', width: '33%' },
  {
    name: 'csection',
    label: 'Кесарів розтин',
    ukrainian: 'Кесарів розтин',
    placeholder: 'Ні / 1 / 2',
    svg: 'no',
    width: '33%',
    options: csectionOptions,
  },
  { name: 'experience', label: 'Кількість попередніх донацій', ukrainian: 'Кількість попередніх донацій', placeholder: '2', svg: 'no', width: '33%' },
  { name: 'allergy', label: 'Алергії', ukrainian: 'Алергії', placeholder: 'пеніцилін', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'surgeries', label: 'Перенесені операції', ukrainian: 'Перенесені операції', placeholder: 'апендицит у 2021', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'chronicDiseases', label: 'Хронічні захворювання', ukrainian: 'Хронічні захворювання', placeholder: 'відсутні', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'surrogacyExperience', label: 'Досвід у сурогатному материнстві', ukrainian: 'Досвід у сурогатному материнстві', placeholder: 'Так / Ні', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'embryoTransfer', label: 'Скільки ембріонів готові перенести', ukrainian: 'Скільки ембріонів готові перенести', placeholder: '1 / 1–2', svg: 'no', width: '33%', options: embryoTransferOptions },

  // фізичні
  { name: 'maritalStatus', label: 'Чи перебуваєте в офіційному шлюбі', ukrainian: 'Чи перебуваєте в офіційному шлюбі', placeholder: 'Так / Ні / Інше', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'spouseConsent', label: 'Згода чоловіка на програму', ukrainian: 'Згода чоловіка на програму', placeholder: 'Є / Немає', svg: 'no', width: '33%', options: spouseConsentOptions },
  { name: 'height', label: 'Зріст (см)', ukrainian: 'Зріст (см)', placeholder: '168', ukrainianHint: 'У сантиметрах', svg: 'no' },
  { name: 'weight', label: 'Вага (кг)', ukrainian: 'Вага (кг)', placeholder: '58', ukrainianHint: 'У кілограмах', svg: 'no' },
  { name: 'blood', label: 'Група крові та резус', ukrainian: 'Група крові та резус', placeholder: '3+', svg: 'no' },
  { name: 'clothingSize', label: 'Розмір одягу', ukrainian: 'Розмір одягу', placeholder: '38-40', svg: 'no', width: '33%' },
  { name: 'shoeSize', label: 'Розмір взуття', ukrainian: 'Розмір взуття', placeholder: '38', svg: 'no', width: '33%' },
  { name: 'breastSize', label: 'Розмір грудей', ukrainian: 'Розмір грудей', placeholder: '75B', svg: 'no', width: '33%' },
  { name: 'reward', label: 'Бажана винагорода', ukrainian: 'Бажана винагорода', placeholder: 'від 1000 $, залежить від програми', svg: 'no' },
  { name: 'eyeColor', label: 'Колір очей', ukrainian: 'Колір очей', placeholder: 'голубі', svg: 'no', width: '33%', options: eyeColorOptions },
  { name: 'hairColor', label: 'Колір волосся', ukrainian: 'Колір волосся', placeholder: 'блонд', svg: 'no', width: '33%', options: hairColorOptions },
  { name: 'glasses', label: 'Окуляри', ukrainian: 'Окуляри', placeholder: '-2.5', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'hairStructure', label: 'Структура волосся', ukrainian: 'Структура волосся', placeholder: 'хвилясте', svg: 'no', width: '33%', options: hairStructureOptions },
  { name: 'race', label: 'Етнічна група', ukrainian: 'Етнічна група', placeholder: 'європейська', svg: 'no', width: '33%', options: raceOptions },
  { name: 'bodyType', label: 'Фігура', ukrainian: 'Фігура', placeholder: 'трикутник', svg: 'no', width: '33%', options: bodyTypeOptions },
  { name: 'faceShape', label: 'Форма обличчя', ukrainian: 'Форма обличчя', placeholder: 'овальне', svg: 'no', width: '33%', options: faceShapeOptions },
  { name: 'noseShape', label: 'Форма носа', ukrainian: 'Форма носа', placeholder: 'прямий', svg: 'no', width: '33%', options: noseShapeOptions },
  { name: 'lipsShape', label: 'Форма губ', ukrainian: 'Форма губ', placeholder: 'повні', svg: 'no', width: '33%', options: lipsShapeOptions },
  { name: 'chin', label: 'Підборіддя', ukrainian: 'Підборіддя', placeholder: 'гостре', svg: 'no', width: '33%', options: chinShapeOptions },

  // спосіб життя
  { name: 'smoking', label: 'Куріння', ukrainian: 'Куріння', placeholder: 'Так / Ні / Інше', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'alcohol', label: 'Вживання алкоголю', ukrainian: 'Вживання алкоголю', placeholder: 'Так / Ні / Інше', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'sport', label: 'Спорт', ukrainian: 'Спорт', placeholder: 'волейбол', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'hobbies', label: 'Хобі', ukrainian: 'Хобі', placeholder: 'читання', svg: 'no', width: '33%', options: hobbyLegacyOptions },

  // додатково
  { name: 'education', label: 'Освіта', ukrainian: 'Освіта', placeholder: 'Вища освіта', svg: 'no', width: '33%', options: educationLevelOptions, modalOptions: educationModalOptions },
  { name: 'profession', label: 'Професія', ukrainian: 'Професія', placeholder: 'Лікар', svg: 'no', width: '33%' },
  { name: 'twinsInFamily', label: 'Чи були двійнята в родині?', ukrainian: 'Чи були двійнята в родині?', placeholder: 'Так / Ні / Інше', svg: 'no', width: '33%', options: yesNoOptions },
  { name: 'moreInfo_main', label: 'Про себе', ukrainian: 'Про себе', placeholder: 'Коротко розкажіть про себе', ukrainianHint: 'До 300 символів', svg: 'no', width: '100%' },
  {
    name: 'surrogacyProgramInterest',
    label: 'Чи розглядаєте ви потенційну участь у програмі сурогатного материнства?',
    ukrainian: 'Чи розглядаєте ви потенційну участь у програмі сурогатного материнства?',
    placeholder: 'Оберіть варіант',
    svg: 'no',
    width: '100%',
    options: surrogacyProgramInterestOptions,
  },
  {
    name: 'publicComment',
    label: 'Публічний коментар',
    ukrainian: 'Публічний коментар',
    placeholder: 'Будьте чемні, Ваш коментар побачать усі',
    ukrainianHint: 'Показується в картці всім',
    svg: 'no',
    width: '100%',
  },

];

export const pickerFieldsExtended = [
  { name: 'userId', placeholder: 'id123456', svg: 'user', ukrainian: 'id користувача', ukrainianHint: 'id користувача' },
  { name: 'role', placeholder: 'см / до / смдо / агент', svg: 'user', ukrainian: 'роль', ukrainianHint: 'роль користувача' },
  { name: 'myComment', placeholder: 'внутрішній коментар', svg: 'user', ukrainian: 'коментар', ukrainianHint: 'коментар' },
  { name: 'getInTouch', placeholder: '30.01.2025', svg: 'user', ukrainian: 'коли звернутись', ukrainianHint: 'коли звернутись' },
  { name: 'lastAction', placeholder: '-', svg: 'user', ukrainian: 'останні зміни', ukrainianHint: 'останні зміни' },
  { name: 'lastLogin2', placeholder: '-', svg: 'user', ukrainian: 'останній логін', ukrainianHint: 'останній логін' },
  { name: 'publish', placeholder: 'false', svg: 'user', ukrainian: 'опубліковано', ukrainianHint: 'анкета опублікована' },
  { name: 'fathersname', placeholder: 'по батькові', svg: 'user', ukrainian: 'по батькові', ukrainianHint: 'по батькові' },
  { name: 'otherLink', placeholder: 'https://example.com', svg: 'user', ukrainian: 'додатковий лінк', ukrainianHint: 'додатковий лінк' },

  // { name: 'name', placeholder: 'Ваше ім’я', svg: 'user', ukrainianHint: 'Ім’я' },
  // { name: 'surname', placeholder: 'Ваше призіище', svg: 'user', ukrainianHint: 'Прізвище'},
  // { name: 'email', placeholder: 'Електронна пошта', svg: 'mail', ukrainianHint:'E-mail'},
  // { name: 'phone', placeholder: '380', svg: 'phone', ukrainianHint:'номер телефону в форматі +380'},
  // { name: 'telegram', placeholder: '@username', svg: 'telegram-plane', ukrainian: 'телеграм', ukrainianHint:'телеграм' },
  // { name: 'facebook', placeholder: 'username', svg: 'facebook-f', ukrainian: 'фейсбук', ukrainianHint:'фейсбук' },
  // { name: 'instagram', placeholder: 'username', svg: 'instagram', ukrainian: 'інстаграм', ukrainianHint:'інстаграм' },
  
  ...pickerFields,

 ]

export const pickerFieldNames = [
  ...new Set(pickerFieldsExtended.map(field => field?.name).filter(Boolean)),
];

export const nonPickerContactFieldNames = ['ameblo', 'line', 'other'];

export const ppTechnicalKeyValueFieldNames = [
  ...new Set([...pickerFieldNames, ...nonPickerContactFieldNames]),
].filter(fieldName => fieldName !== 'userId');

// Клієнтські службові ключі: у базі їм не місце, хай яким шляхом анкета туди
// їде. Це не поля анкети, а мітки кешу й стану завантаження.
const technicalSanitizedFieldNames = [
  '_reactionType',
  '__sourceCollection',
  '__photosHydrated',
  '__profileSnapshotVersion',
  '__profileSnapshotSource',
  '__profileSnapshotUpdatedAt',
  'cachedAt',
  'cacheVersion',
  'cashVersion',
  'cash version',
  'localVersion',
  'localUpdatedAt',
  'source',
  'dataSource',
  'loading',
  'loadingCounter',
  'photos',
  'photo',
];

const isTechnicalSanitizedField = key => technicalSanitizedFieldNames.includes(key);

export const sanitizeTechnicalPayload = payload => Object.fromEntries(
  Object.entries(payload || {}).filter(([key]) => !isTechnicalSanitizedField(key))
);

/**
 * Переклад значень, вибраних зі списку.
 *
 * У формі кожен варіант уже лежить парою: `placeholder` — англійською,
 * `ukrainian` — українською. А в анкеті показувалось те, що зберіг вибір, —
 * тож поруч із українськими підписами стояли «Hazel», «Fair», «Thick»,
 * «Triangle», «European» і «Освіта: Yes».
 *
 * Правило «текст, який ввела людина, не перекладається ніколи» від цього не
 * страждає: словник будується по конкретних полях і містить лише їхні
 * варіанти, тож вільний текст просто не має чого зіставити.
 */
const buildFieldValueDictionaries = () => {
  const byField = {};
  [...pickerFields, ...pickerFieldsExtended].forEach(field => {
    const variants = [...(field?.options || []), ...(field?.modalOptions || [])];
    if (!field?.name || variants.length === 0) return;
    const dictionary = byField[field.name] || (byField[field.name] = new Map());
    variants.forEach(variant => {
      const en = String(variant?.placeholder ?? '').trim();
      const uk = String(variant?.ukrainian ?? '').trim();
      if (en && uk) dictionary.set(en.toLowerCase(), uk);
    });
  });
  return byField;
};

let fieldValueDictionaries = null;

// `language` — необовʼязковий: без нього (і з українською) переклад іде
// українською, як ішов; решта мов бере свій словник довідників (`utils/locales`).
export const translateFieldValue = (fieldName, value, language) => {
  const text = String(value ?? '').trim();
  if (!text || !fieldName) return text;
  if (language && getExtraLocale(resolveProfileLanguage(language))) {
    return translateOptionValue(resolveProfileLanguage(language), fieldName, text) || text;
  }
  if (!fieldValueDictionaries) fieldValueDictionaries = buildFieldValueDictionaries();
  return fieldValueDictionaries[fieldName]?.get(text.toLowerCase()) || text;
};
