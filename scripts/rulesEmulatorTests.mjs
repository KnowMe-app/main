/**
 * Правила бази перевіряються емулятором, а не читанням очима.
 *
 * Мова правил не має ані функцій, ані тестів, і кожна умова тут — довгий
 * ланцюг `||` з підрядковими перевірками рівня доступу. Помилка в такому
 * ланцюгу не падає: вона або тихо відкриває зайве, або тихо закриває потрібне,
 * і виявляється це вже на живих даних. Тому кожна межа доступу з ТЗ описана
 * тут сценарієм: хто саме, що саме і чи має право.
 *
 * Запуск: npm run test:rules
 * (firebase emulators:exec піднімає локальну базу і віддає їй database.rules.json)
 */

import { createRequire } from 'node:module';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import fs from 'node:fs';
import { ref, get, set, update, remove, query, orderByChild, orderByKey, orderByValue, startAt, endAt, limitToFirst, limitToLast, serverTimestamp, increment } from 'firebase/database';

const SUPERADMIN = '0ghb1LphfASV0Y3b6J010v4CDyD2';
const MATCHING_VIEWER = 'matchingViewerUid0000000000';
const MATCHING_EDITOR = 'matchingEditorUid0000000000';
const CONTACTS_VIEWER = 'contactsViewerUid0000000000';
const DELEGATED_READER = 'delegatedReaderUid000000000';
const PROFILE_OWNER = 'profileOwnerUid00000000000';
const OUTSIDER = 'outsiderUid000000000000000';
// Звичайна донорка: роль `ed`, жодних прав адміністрування.
const SELF_SERVE = 'selfServeUid00000000000000';
// Адмін, чиї права вже переїхали: у legacy-колекціях про його доступ нічого
// немає, усе лежить у `profileTechnical`. Саме так виглядатиме кожен адмін
// після міграції, тож саме тут перевіряється, що доступ від переїзду не зник.
const MIGRATED_EDITOR = 'migratedEditorUid0000000000';
// Звичайний користувач матчингу: зареєструвався з екрана входу як агенція
// (`userRole: 'ag'`), жодного рівня доступу йому ніхто не видавав. Саме такий
// акаунт бачить стрічку — і саме на ньому перевіряється, що поза стрічкою він
// не бачить нічого, крім картки.
const ORDINARY_VIEWER = 'ordinaryViewerUid000000000';
// Той самий звичайний користувач; роль живе в `matchingCards/{uid}/role` — і
// поки правила шукали її тільки в legacy `users`, показана анкета відкривалась
// йому урізаною: картка є, а ні прізвища, ні контактів немає. Legacy `users`
// тепер закрито й видалено з правил, тож роль будь-якого читача лежить саме тут.
const NODE_ROLE_VIEWER = 'nodeRoleViewerUid000000000';
// Читачка, якій дозволено заводити картки (`canCreateProfiles`), але рівня
// доступу їй ніхто не давав. Саме такий акаунт доповнює знайдену картку своїм
// оверлеєм — і саме на ньому перевіряється, що дописане нею значення потрапляє
// в `searchId`, а решта індексу лишається їй закритою.
const CARD_CREATOR = 'cardCreatorUid000000000000';

const CARD = 'someOtherProfileId000000000';
// Анкета без ключа стрічки: картка є, але в стрічку не потрапляє.
const HIDDEN_CARD = 'hiddenProfileId00000000000';

const host = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9099';
const [emulatorHost, emulatorPort] = host.split(':');

const results = [];
let failures = 0;

const it = async (name, body) => {
  try {
    await body();
    results.push(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${error?.message || error}`);
  }
};

const describe = name => results.push(`\n${name}`);

const testEnv = await initializeTestEnvironment({
  projectId: 'demo-knowme-rules',
  database: {
    rules: fs.readFileSync('database.rules.json', 'utf8'),
    host: emulatorHost,
    port: Number(emulatorPort),
  },
});

/**
 * Дані сіються повз правила — інакше сам сів даних довелося б робити тим самим
 * доступом, який ці тести й перевіряють.
 */
await testEnv.withSecurityRulesDisabled(async context => {
  const db = context.database();
  // Як у production: єдине сховище пропозицій чинне.
  await set(ref(db, 'profileProposalControl/activeWriter'), 'unified');
  // Legacy `users` закрито: права живуть у `profileTechnical`, роль — у
  // картці стрічки. Самі дані legacy в базі ще лежать, тож сіється й він —
  // щоб перевірити, що правила його справді не відкривають нікому.
  await set(ref(db, 'users'), {
    [CARD]: { name: 'Картка', phone: '+380' },
    [HIDDEN_CARD]: { name: 'Прихована', publish: false, phone: '+380990000000' },
  });
  await set(ref(db, 'matchingCards'), {
    [CARD]: { name: 'Картка', surnameShort: 'К.', feedDate: '2026-08-25' },
    [PROFILE_OWNER]: { name: 'Власниця', feedDate: '2026-08-20', role: 'ed' },
    [CARD_CREATOR]: { name: 'Заводить картки', role: 'ag' },
    [ORDINARY_VIEWER]: { name: 'Агенція', role: 'ag' },
    // Акаунт без запису в legacy: роль лежить лише тут.
    [NODE_ROLE_VIEWER]: { name: 'Агенція без legacy', role: 'ag' },
    // Ключа стрічки немає — анкети немає і в стрічці.
    [HIDDEN_CARD]: { name: 'Прихована', surnameShort: 'П.', city: 'Київ' },
  });
  await set(ref(db, 'profileDetails'), {
    [CARD]: { surname: 'Коваленко', blood: '2+' },
    [HIDDEN_CARD]: { surname: 'Приховайло', blood: '3+' },
  });
  await set(ref(db, 'profileContacts'), {
    [CARD]: { phone: ['+380'], email: 'a@b.c' },
    [HIDDEN_CARD]: { phone: ['+380990000000'], email: 'hidden@b.c' },
  });
  await set(ref(db, 'profileWorkflow'), { [CARD]: { lastAction: 'дзвінок', cycleStatus: 'active' } });
  await set(ref(db, 'profileTechnical'), {
    [CARD]: { lastLogin2: '2026-08-25' },
    [PROFILE_OWNER]: { lastLogin2: '2026-08-20' },
    [MATCHING_VIEWER]: { accessLevel: 'matching:view' },
    [MATCHING_EDITOR]: { accessLevel: 'matching:view&write' },
    [CONTACTS_VIEWER]: { accessLevel: 'matching+profileContacts:view&write' },
    [DELEGATED_READER]: { multiDataSourceUserIds: { [SUPERADMIN]: true } },
    [CARD_CREATOR]: { canCreateProfiles: true },
    // Права після міграції: у legacy цього акаунта немає взагалі.
    [MIGRATED_EDITOR]: { accessLevel: 'matching:view&write', canCreateProfiles: true },
  });
  await set(ref(db, 'multiData/getInTouch'), {
    [SUPERADMIN]: { [CARD]: '2026-09-01', [PROFILE_OWNER]: '2026-08-20' },
  });
  await set(ref(db, 'multiData/writer'), {
    [SUPERADMIN]: { [CARD]: 'Ik, ' },
  });
  await set(ref(db, 'multiData/stimulationSchedule'), {
    [SUPERADMIN]: { [CARD]: { startDate: '2026-09-01' } },
  });
  // Реакції звичайної власниці — саме їх адмін відкриває кнопкою «Like/Dislike»
  // на чужій картці в AddNewProfile.
  await set(ref(db, 'multiData/favorites'), {
    [PROFILE_OWNER]: { [CARD]: true },
    [SUPERADMIN]: { [CARD]: true },
  });
  await set(ref(db, 'multiData/dislikes'), {
    [PROFILE_OWNER]: { [HIDDEN_CARD]: true },
  });
  // Журнал «чиї контакти відкривали» — вузол тієї ж форми, що й реакції.
  await set(ref(db, 'multiData/contactViews'), {
    [PROFILE_OWNER]: { [CARD]: true },
    [SUPERADMIN]: { [CARD]: true },
  });
});

const db = uid => testEnv.authenticatedContext(uid).database();

describe('matchingCards / profileDetails — аудиторія матчингу');

await it('матчинговий переглядач читає картки стрічки', () =>
  assertSucceeds(get(ref(db(MATCHING_VIEWER), `matchingCards/${CARD}`))));

await it('матчинговий переглядач читає деталі анкети', () =>
  assertSucceeds(get(ref(db(MATCHING_VIEWER), `profileDetails/${CARD}`))));

await it('звичайний користувач може точково прочитати опубліковану проєкцію', () =>
  assertSucceeds(get(ref(db(OUTSIDER), `matchingCards/${CARD}`))));

// Картка — це мінімум, який видно поза стрічкою: імʼя, ініціал прізвища, вік,
// місто й аватар. `feedDate` більше не умова її читання, бо ним він коштував
// пошуку: `searchId` знає всі анкети, а картку неопублікованої база віддавати
// відмовлялась — знайдений id мовчки випадав з видачі. Межа приватності від
// цього не зрушила: вона нижче, на `profileDetails` і `profileContacts`, де
// `feedDate` і далі вирішує (перевірки на це — нижче в цьому ж файлі).
await it('звичайний користувач точково читає й неопубліковану проєкцію', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), null));
  await assertSucceeds(get(ref(db(OUTSIDER), `matchingCards/${CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), '2026-08-25'));
});

// Прізвище в картці лежить скороченим — і скороченими лежать **усі** його
// версії: `['К.', 'М.']`, зі стиранням порожнім рядком у кінці. Тож правило
// приймає і рядок, і список рядків, а межу довжини тримає на кожному елементі.
await it('картка приймає список ініціалів прізвища й тримає межу довжини', async () => {
  await assertSucceeds(
    set(ref(db(SUPERADMIN), `matchingCards/${CARD}/surnameShort`), ['К.', 'М.', '']));
  await assertFails(
    set(ref(db(SUPERADMIN), `matchingCards/${CARD}/surnameShort`), ['К.', 'занадто довгий ініціал прізвища']));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/surnameShort`), 'К.'));
});

// Програм картка не несе — лише час їхньої зміни (`programsAt`), за яким
// браузер читача знає, чи чинна його копія. Самі програми лежать у
// `multiData/programs/{uid}`: відкриті кожному авторизованому, а пише їх
// власниця разом із `programsAt` одним записом.
await it('картка приймає версію програм і «кого шукаємо» — а стислих програм і послуг більше ні', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/programsAt`), 1759200000000));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/seekingRole`), 'both'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/programsAt`), 'вчора'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/programsBrief`), { p1: { type: 'ed', pay: 2500, currency: 'USD' } }));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/serviceTags`), 'ed,sm'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/seekingRole`), 'anyone'));
  // Батьки шукають кількох — і агенцію чи клініку теж.
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/seekingRole`), 'ed,ag,cl'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/seekingRole`), 'ag'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/seekingRole`), 'ed,anyone'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/seekingRole`), 'ed,sm,ag,cl,ed'));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/programsAt`), null));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/seekingRole`), null));
});

// Версія анкети (`rev`): час сервера, який ставить писач картки після запису
// вузлів. Браузер читача звіряє з нею кеш повної анкети, тож пише її той
// самий, хто пише картку, і лише числом, не з майбутнього.
await it('картка приймає версію анкети від того, хто її пише', async () => {
  await assertSucceeds(update(ref(db(SUPERADMIN), `matchingCards/${CARD}`), { rev: serverTimestamp() }));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/rev`), 1762770000000));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/rev`), 'вчора'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/rev`), Date.now() + 24 * 60 * 60 * 1000));
  await assertFails(set(ref(db(OUTSIDER), `matchingCards/${CARD}/rev`), 1762770000000));
  await assertSucceeds(update(ref(db(PROFILE_OWNER), `matchingCards/${PROFILE_OWNER}`), { rev: serverTimestamp() }));
  await testEnv.withSecurityRulesDisabled(context => update(ref(context.database()), {
    [`matchingCards/${CARD}/rev`]: null,
    [`matchingCards/${PROFILE_OWNER}/rev`]: null,
  }));
});

// Копія з анкети (`MATCHING_CARD_MIRRORED_FIELDS`): назва агенції в картці
// людини з двома ролями. Структура волосся в картку не йде — її дописує
// повна анкета.
await it('картка приймає назву агенції, але не структуру волосся', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/agencyName`), 'Мрія Донорства'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/hairStructure`), 'Wavy'));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/agencyName`), null));
});

// Ознаки організації — коди через кому; короткий «Про нас» батьків — лише в
// опублікованої картки (як `blood`): поза стрічкою текст людини закритий.
await it('картка приймає ознаки організації й «Про нас» лише опублікованою', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/orgFeatures`), 'ownLab,direct'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/orgFeatures`), 'власна лабораторія'));
  const feedDate = await testEnv.withSecurityRulesDisabled(async context =>
    (await get(ref(context.database(), `matchingCards/${CARD}/feedDate`))).val());
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), false));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/aboutShort`), 'Ми разом 9 років'));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), '2026-11-15'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/aboutShort`), 'Ми разом 9 років'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/aboutShort`), 'х'.repeat(201)));
  await testEnv.withSecurityRulesDisabled(context => update(ref(context.database()), {
    [`matchingCards/${CARD}/orgFeatures`]: null,
    [`matchingCards/${CARD}/aboutShort`]: null,
    [`matchingCards/${CARD}/feedDate`]: feedDate ?? null,
  }));
});

const OWNER_PROGRAMS = {
  updatedAt: 1759200000000,
  items: {
    p1: {
      id: 'p1',
      type: 'ed',
      title: 'Донорство в Києві',
      order: 0,
      requirements: { ageFrom: 21, ageTo: 29, rh: '+', ownKids: 'required', marital: 'any', csectionMax: 'any' },
      payments: {
        final: { amount: 2500, currency: 'USD' },
        total: { amount: 2700, currency: 'USD' },
        repeat: { amount: 2800, currency: 'USD' },
        monthly: { amount: 500, currency: 'USD', months: 9 },
      },
      otherPayments: [{ label: 'Компенсація дороги', amount: 200, currency: 'UAH' }],
      bonuses: [{ label: 'Вагітність з першої спроби', amount: 500, currency: 'USD' }],
      coverage: ['exams', 'legal'],
    },
    p2: { id: 'p2', type: 'sm', hidden: true, order: 1, payments: { final: { amount: 20000, currency: 'USD' } } },
  },
};

await it('власниця пише програми разом із версією в картці, а читає їх кожен авторизований', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `profileDetails/${PROFILE_OWNER}/name`), 'Агенція'));
  await assertSucceeds(update(ref(db(PROFILE_OWNER)), {
    [`multiData/programs/${PROFILE_OWNER}`]: OWNER_PROGRAMS,
    [`matchingCards/${PROFILE_OWNER}/programsAt`]: OWNER_PROGRAMS.updatedAt,
  }));
  await assertSucceeds(get(ref(db(OUTSIDER), `multiData/programs/${PROFILE_OWNER}`)));
  await assertFails(set(ref(db(OUTSIDER), `multiData/programs/${PROFILE_OWNER}/items/p1/title`), 'Чужа назва'));
  await assertFails(get(ref(testEnv.unauthenticatedContext().database(), `multiData/programs/${PROFILE_OWNER}`)));
  // Перелік усіх програм — не читання картки, і анонімно, і цілком — ні.
  await assertFails(get(ref(db(OUTSIDER), 'multiData/programs')));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `multiData/programs/${PROFILE_OWNER}`), null));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${PROFILE_OWNER}`), null));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `profileDetails/${PROFILE_OWNER}/name`), null));
});

await it('програма з невідомим ключем, типом чи валютою не пишеться', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p3: { id: 'p3', type: 'ed', ...program } } });
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ type: 'xx' })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { final: { amount: 1, currency: 'GBP' } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { bribe: { amount: 1, currency: 'USD' } } })));
  // Кількість місяців буває лише в щомісячної виплати й лише в розумних межах.
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { final: { amount: 1, currency: 'USD', months: 9 } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { monthly: { amount: 500, currency: 'USD', months: 40 } } })));
  // Сума повторного КС — лише в КС і лише додатне число.
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ type: 'sm', payments: { cSection: { amount: 1500, currency: 'EUR', repeatAmount: 1000 } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ type: 'sm', payments: { twins: { amount: 1500, currency: 'EUR', repeatAmount: 1000 } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ type: 'sm', payments: { cSection: { amount: 1500, currency: 'EUR', repeatAmount: '1000' } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ secret: 'x' })));
  // Без часу зміни версії в картці не було б із чим звірити.
  await assertFails(set(ref(db(PROFILE_OWNER), base), { items: { p3: { id: 'p3', type: 'ed' } } }));
});

// Рід виплати понад основну: гарантована йде в суму програми, додаткова
// стоїть у картці перемикачем. Основна виплата гарантована за означенням,
// тож позначки на ній немає. Поки правила не викочено, клієнт пише програму
// без неї (`stripNewestProgramFields`).
await it('виплата понад основну приймає позначку «гарантована», основна — ні', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p5: { id: 'p5', type: 'sm', ...program } } });
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({
    payments: { final: { amount: 20000, currency: 'USD' }, cSection: { amount: 1500, currency: 'USD', guaranteed: true }, monthly: { amount: 500, currency: 'USD', guaranteed: false } },
    otherPayments: [{ label: 'Підтвердження вагітності', amount: 300, currency: 'USD', guaranteed: true }],
  })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { final: { amount: 20000, currency: 'USD', guaranteed: true } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { twins: { amount: 3000, currency: 'USD', guaranteed: 'так' } } })));
  // «До 70 000 грн» — позначка лише основної виплати й лише true.
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ type: 'ed', payments: { final: { amount: 70000, currency: 'UAH', upTo: true } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ type: 'ed', payments: { final: { amount: 70000, currency: 'UAH', upTo: false } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ type: 'sm', payments: { twins: { amount: 3000, currency: 'USD', upTo: true } } })));
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { csectionMax: 'individual' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { csectionMax: '3' } })));
  // Перенос ембріонів (лише СМ): 1, 1–2 або 2; «any» не зберігається.
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { embryos: 'upToTwo' } })));
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { embryos: '2' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { embryos: '3' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { embryos: 2 } })));
  // Виплати без суми: лише назва від 3 до 60 знаків, до восьми.
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ unpricedPayments: [{ label: 'Старт програми' }, { label: 'Одяг' }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ unpricedPayments: [{ label: 'ок' }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ unpricedPayments: [{ label: 'Одяг', amount: 300 }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ unpricedPayments: ['Одяг'] })));
  // Згода чоловіка (лише СМ): потрібна чи не потрібна; «any» не зберігається.
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { spouseConsent: 'required' } })));
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { spouseConsent: 'notRequired' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { spouseConsent: 'yes' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { spouseConsent: true } })));
  // Перерва після пологів і після КР — місяці від 1 до 36.
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { afterBirthMonths: 9, afterCsectionMonths: 24 } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { afterBirthMonths: 0 } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { afterCsectionMonths: 48 } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { afterCsectionMonths: '24' } })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// Програми з оголошень: вид суми, «до …» з умовою, подробиці виплат графіка,
// рівні вимог, етапи, переїзд, подробиці покриття й вибрані ознаки. Поки цих
// правил немає в проді, клієнт пише програму без них (`stripExtendedProgramFields`).
await it('приймає розширені поля програми й відкидає невідомі всередині них', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p4: { id: 'p4', type: 'sm', ...program } } });
  const full = {
    name: 'Програма в Києві',
    payKind: 'guaranteed',
    startNow: true,
    payMax: { amount: 70000, currency: 'UAH', condition: 'залежно від результату' },
    payments: {
      final: { amount: 55000, currency: 'UAH', when: 'після пологів' },
      monthly: { amount: 900, currency: 'USD', months: 9, includes: { label: 'одяг', amount: 400, currency: 'USD' } },
    },
    otherPayments: [{ label: '20 тиждень', amount: 500, currency: 'USD', when: 'на 20 тижні', condition: 'якщо вагітність триває' }],
    bonuses: [{ label: 'Кесарів', amount: 1000, currency: 'USD', condition: 'якщо кесарів' }],
    requirementMeta: { csection: { level: 'individual', note: 'через 2 роки' }, rh: { level: 'free' } },
    stages: [{ stage: 'screening', place: 'Київ' }, { stage: 'delivery', place: 'Львів' }],
    relocation: { when: 'з 12 тижня', family: 'yes', note: 'квартира' },
    coverage: ['housing', 'food'],
    coverageDetails: { housing: { mode: 'paid' }, food: { mode: 'allowance', limit: { amount: 10, currency: 'USD' }, per: 'day', note: 'готівкою' } },
    highlights: ['startNow', 'csection'],
  };
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram(full)));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payKind: 'bribe' })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirementMeta: { csection: { level: 'must' } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirementMeta: { salary: { level: 'free' } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ stages: [{ stage: 'moon', place: 'Місяць' }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ relocation: { family: 'maybe' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ coverageDetails: { food: { mode: 'free' } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { final: { amount: 1, currency: 'USD', includes: { label: 'x', amount: 1, currency: 'GBP' } } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ highlights: ['a', 'b', 'c', 'd', 'e'] })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// Власні вимоги агенції — текст і рівень; поки правил немає в проді,
// клієнт пише програму без них (`stripCustomRequirements`).
await it('приймає власні вимоги програми й відкидає чуже в них', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p6: { id: 'p6', type: 'ed', ...program } } });
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({
    customRequirements: [{ text: 'Без татуювань' }, { text: 'Закордонний паспорт', level: 'preferred' }],
  })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customRequirements: [{ text: '' }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customRequirements: [{ text: 'x'.repeat(81) }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customRequirements: [{ text: 'x', level: 'must' }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customRequirements: [{ text: 'x', secret: 1 }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customRequirements: { 8: { text: 'x' } } })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// «Як це відбувається» — кроки програми: текст і необовʼязкова тривалість.
await it('приймає кроки програми й відкидає зайве в них', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p7: { id: 'p7', type: 'ed', ...program } } });
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({
    steps: [{ text: 'Знайомство й обстеження', duration: '1–2 дні' }, { text: 'Пункція' }],
  })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ steps: [{ text: '' }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ steps: [{ text: 'x'.repeat(101) }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ steps: [{ text: 'x', duration: 'x'.repeat(41) }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ steps: [{ text: 'x', secret: 1 }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ steps: { 6: { text: 'x' } } })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// Своє агенції в «Що ще дає програма» — рядки до 60 знаків, не більше
// восьми; поки правил немає в проді, клієнт пише програму без них
// (`stripCustomCoverage`).
await it('приймає своє в покритті програми й відкидає чуже в ньому', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p7: { id: 'p7', type: 'sm', ...program } } });
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ customCoverage: ['Подарунок після пологів', 'Аванс 500 $'] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customCoverage: [''] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customCoverage: ['x'.repeat(61)] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customCoverage: [{ text: 'x' }] })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ customCoverage: { 8: 'x' } })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// Група крові, АМГ і «звідки не беруть» — вимоги з реальних оголошень
// («бажано кров 2, 3, 4 (+)», «АМГ від 4», «Дніпро, Суми, Харків — ні»), і
// коментар до 1000 знаків: опис програми з гепатитом B у 600 не вміщався.
// Поки правил немає в проді, клієнт пише програму без них
// (`stripLatestRequirementFields`).
await it('приймає групу крові, АМГ, регіони й довгий коментар, відкидає чуже', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p8: { id: 'p8', type: 'ed', ...program } } });
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({
    requirements: { rh: '+', bloodGroups: '2,3,4', amhFrom: 4, regionsExcluded: 'Дніпро, Суми, Харків' },
    note: 'x'.repeat(1000),
  })));
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { bloodGroups: '1', amhFrom: 1.5 } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { bloodGroups: '1,2,3,4' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { bloodGroups: '5' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { bloodGroups: 2 } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { amhFrom: 0 } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { amhFrom: '4' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { regionsExcluded: 'x'.repeat(121) } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ note: 'x'.repeat(1001) })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// Побажання до донорки — тепер у програмі, а не блоком в анкеті батьків
// (`PROGRAM_WISH_FIELDS`). Поки правил немає в проді, клієнт пише програму
// без них (`stripProgramWishFields`).
await it('приймає побажання до донорки в програмі, відкидає чуже', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p9: { id: 'p9', type: 'ed', ...program } } });
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({
    requirements: { eyeColors: 'Brown,Blue', hairColors: 'Blonde', education: 'higher' },
  })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { education: 'yes' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { eyeColors: '' } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ requirements: { hairColors: 'x'.repeat(201) } })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// Місце виплати щодо головної суми (додається / уже всередині / за окрему
// процедуру) і вибрана головна сума картки. Головна виплата й повторна донація
// місця не вибирають: перша сама є сумою, друга окрема за визначенням.
await it('приймає місце виплати й вибрану головну суму, відкидає чуже', async () => {
  const base = `multiData/programs/${PROFILE_OWNER}`;
  const withProgram = program => ({ updatedAt: 1759200000000, items: { p5: { id: 'p5', type: 'sm', ...program } } });
  await assertSucceeds(set(ref(db(PROFILE_OWNER), base), withProgram({
    featured: 'monthly',
    payKind: 'total',
    payments: {
      final: { amount: 20000, currency: 'USD' },
      monthly: { amount: 600, currency: 'USD', months: 8, counting: 'included' },
      transfer: { amount: 300, currency: 'USD', counting: 'added' },
    },
    otherPayments: [{ label: 'Повторна пункція', amount: 500, currency: 'USD', counting: 'separate' }],
  })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ featured: 'biggest' })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { final: { amount: 1, currency: 'USD', counting: 'added' } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ payments: { transfer: { amount: 1, currency: 'USD', counting: 'maybe' } } })));
  await assertFails(set(ref(db(PROFILE_OWNER), base), withProgram({ otherPayments: [{ label: 'x', amount: 1, currency: 'USD', counting: 'twice' }] })));
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), base), null));
});

// Назви доплат, які вже вживають агенції, — підказки в редакторі програм.
// Дописати нову може кожен, переписати чужу — ні.
await it('словник назв доплат: новий ключ пише кожен, наявний не переписує ніхто, крім адміна', async () => {
  await assertSucceeds(set(ref(db(OUTSIDER), 'multiData/programTerms/bonus/за досвід'), 'За досвід'));
  await assertFails(set(ref(db(PROFILE_OWNER), 'multiData/programTerms/bonus/за досвід'), 'Інше'));
  await assertFails(set(ref(db(OUTSIDER), 'multiData/programTerms/secret/x'), 'x'));
  await assertFails(set(ref(db(OUTSIDER), 'multiData/programTerms/payment/y'), 42));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), 'multiData/programTerms')));
  await assertSucceeds(set(ref(db(SUPERADMIN), 'multiData/programTerms/bonus/за досвід'), null));
});

await it('неопублікована анкета не віддає ані деталей, ані контактів', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), null));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileDetails/${CARD}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileContacts/${CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), '2026-08-25'));
});

await it('редактор може прочитати неопубліковану проєкцію перед синхронізацією', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), null));
  await assertSucceeds(get(ref(db(MIGRATED_EDITOR), `matchingCards/${CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), '2026-08-25'));
});

await it('суперадмін читає всю колекцію для очищення індексу', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), 'matchingCards'))));

await it('кожен авторизований користувач читає стрічку опублікованих карток', () =>
  assertSucceeds(get(query(
    ref(db(OUTSIDER), 'matchingCards'),
    orderByChild('feedDate'),
    startAt(''),
    endAt('9999-12-31'),
    limitToLast(10),
  ))));

// Ховати контакти сьогодні не треба: їх читає та сама аудиторія, що й картки
// стрічки. Цінність окремого вузла в іншому — доступ до нього описаний одним
// власним правилом, тож звузити його до окремої категорії людей можна, не
// чіпаючи ані анкети, ані стрічки. Токен `profileContacts` — уже готовий для
// цього гвинт.
describe('profileContacts — відкриті, але з власним правилом');

await it('матчинговий переглядач читає контакти', () =>
  assertSucceeds(get(ref(db(MATCHING_VIEWER), `profileContacts/${CARD}`))));

await it('власник токена profileContacts теж читає', () =>
  assertSucceeds(get(ref(db(CONTACTS_VIEWER), `profileContacts/${CARD}`))));

// Контакти показаної картки відкриті кожному авторизованому читачеві — це той
// самий `feedDate`, що пускає картку в стрічку. Закриває їх зняття з публікації,
// а не роль того, хто читає.
await it('стороння читає контакти показаної картки, але не прихованої', async () => {
  await assertSucceeds(get(ref(db(OUTSIDER), `profileContacts/${CARD}`)));
  await assertFails(get(ref(db(OUTSIDER), `profileContacts/${HIDDEN_CARD}`)));
});

// Рівень доступу (`accessLevel`) прибрано цілком (22.11): значення, що лишилось
// у базі в колишніх редакторів, більше нічого не відкриває.
await it('колишній матчинговий редактор чужих контактів не пише', () =>
  assertFails(set(ref(db(MATCHING_EDITOR), `profileContacts/${CARD}/telegram`), '@x')));

await it('матчинговий переглядач без view&write контактів не пише', () =>
  assertFails(set(ref(db(MATCHING_VIEWER), `profileContacts/${CARD}/telegram`), '@nope')));

await it('перелічити контакти цілою колекцією може тільки суперадмін', async () => {
  await assertFails(get(ref(db(CONTACTS_VIEWER), 'profileContacts')));
  await assertFails(get(ref(db(MATCHING_EDITOR), 'profileContacts')));
  // Суперадміну колекція потрібна рівно для перебудови індексів: індекс
  // будується з тих самих вузлів, з яких читає застосунок.
  await assertSucceeds(get(ref(db(SUPERADMIN), 'profileContacts')));
});

await it('перебудова індексів читає всі пʼять вузлів цілком', async () => {
  for (const node of ['matchingCards', 'profileDetails', 'profileContacts', 'profileWorkflow', 'profileTechnical']) {
    await assertSucceeds(get(ref(db(SUPERADMIN), node)));
  }
});

await it('правило контактів окреме — звузити його можна, не чіпаючи стрічки', () => {
  // Саме заради цього вузол і виділявся: `profileContacts` має власний `.read`,
  // не успадкований від `matchingCards`, тож обмеження до окремої категорії
  // людей — це правка одного рядка, а не переїзд даних.
  const rules = JSON.parse(fs.readFileSync('database.rules.json', 'utf8')).rules;
  if (!rules.profileContacts.$uid['.read']) throw new Error('немає власного .read');
  if (rules.profileContacts.$uid['.read'] === rules.matchingCards['.read']) {
    throw new Error('правило контактів не має бути тим самим обʼєктом, що й у стрічки');
  }
  const permissions = JSON.stringify(rules, (key, value) => key === '.validate' ? undefined : value);
  if (permissions.includes('accessLevel')) throw new Error('старий рівень доступу не дає серверних прав');
});

describe('власниця анкети');

await it('читає власні контакти', () =>
  assertSucceeds(get(ref(db(PROFILE_OWNER), `profileContacts/${PROFILE_OWNER}`))));

await it('читає власні технічні дані', () =>
  assertSucceeds(get(ref(db(PROFILE_OWNER), `profileTechnical/${PROFILE_OWNER}`))));

await it('читає власну картку стрічки, щоб знати стан публікації', () =>
  assertSucceeds(get(ref(db(PROFILE_OWNER), `matchingCards/${PROFILE_OWNER}`))));

await it('не читає технічних даних чужої картки', () =>
  assertFails(get(ref(db(PROFILE_OWNER), `profileTechnical/${CARD}`))));

await it('зберігає анкету одним записом у чотири вузли, а відмова одного поля не лишає половини', async () => {
  const patch = city => ({
    [`profileDetails/${PROFILE_OWNER}/education`]: city,
    [`profileContacts/${PROFILE_OWNER}/skype`]: city,
    [`profileWorkflow/${PROFILE_OWNER}/cycleStatus`]: city,
    [`profileTechnical/${PROFILE_OWNER}/language`]: city,
  });
  for (const writer of [PROFILE_OWNER, SUPERADMIN]) {
    await assertSucceeds(update(ref(db(writer)), patch('atomic')));
  }
  await assertFails(update(ref(db(PROFILE_OWNER)), { ...patch('half'), [`profileTechnical/${PROFILE_OWNER}/password`]: 'x' }));
  const left = await get(ref(db(PROFILE_OWNER), `profileContacts/${PROFILE_OWNER}/skype`));
  if (left.val() !== 'atomic') throw new Error('половина анкети записалась');
  await assertSucceeds(update(ref(db(PROFILE_OWNER)), patch(null)));
});

describe('profileTechnical — власник і суперадміни, більше ніхто');

await it('матчинговий переглядач не читає технічних даних чужої картки', () =>
  assertFails(get(ref(db(MATCHING_VIEWER), `profileTechnical/${CARD}`))));

await it('суперадмін читає технічні дані', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `profileTechnical/${CARD}`))));

await it('device-поля не приймаються навіть від суперадміна', () =>
  assertFails(set(ref(db(SUPERADMIN), `profileTechnical/${CARD}/deviceWidth`), 1080)));

await it('пароль не приймається в технічний вузол', () =>
  assertFails(set(ref(db(SUPERADMIN), `profileTechnical/${CARD}/password`), 'x')));

describe('profileWorkflow — внутрішні дані');

await it('колишній матчинговий редактор чужого workflow не читає', () =>
  assertFails(get(ref(db(MATCHING_EDITOR), `profileWorkflow/${CARD}`))));

await it('матчинговий переглядач без view&write workflow не читає', () =>
  assertFails(get(ref(db(MATCHING_VIEWER), `profileWorkflow/${CARD}`))));

await it('getInTouch не можна покласти у workflow', () =>
  assertFails(set(ref(db(SUPERADMIN), `profileWorkflow/${CARD}/getInTouch`), '2026-09-01')));

await it('publish не можна покласти у workflow', () =>
  assertFails(set(ref(db(SUPERADMIN), `profileWorkflow/${CARD}/publish`), true)));

describe('multiData/getInTouch — власник, делегат і решта');

await it('власник читає власні позначки', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `multiData/getInTouch/${SUPERADMIN}`))));

await it('власник пише позначку під карткою', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `multiData/getInTouch/${SUPERADMIN}/${CARD}`), '2026-10-01')));

await it('делегований читач читає позначки власника', () =>
  assertSucceeds(get(ref(db(DELEGATED_READER), `multiData/getInTouch/${SUPERADMIN}`))));

await it('делегований читач НЕ пише у позначки власника', () =>
  assertFails(set(ref(db(DELEGATED_READER), `multiData/getInTouch/${SUPERADMIN}/${CARD}`), '2026-10-01')));

await it('стороння не читає чужих позначок', () =>
  assertFails(get(ref(db(OUTSIDER), `multiData/getInTouch/${SUPERADMIN}`))));

await it('позначка — рядок, а не структура', () =>
  assertFails(set(ref(db(SUPERADMIN), `multiData/getInTouch/${SUPERADMIN}/${CARD}`), { date: '2026-10-01' })));

await it('база сортує позначки за значенням — індекс на місці', async () => {
  const rows = [];
  const snapshot = await get(query(
    ref(db(SUPERADMIN), `multiData/getInTouch/${SUPERADMIN}`),
    orderByValue(),
    startAt('2026-01-01'),
    limitToFirst(10),
  ));
  snapshot.forEach(child => {
    rows.push([child.key, child.val()]);
  });
  // Порядок саме за датою: без `.indexOn: ".value"` запит відповів би
  // «Index not defined», а не відсортованим списком.
  const dates = rows.map(([, value]) => value);
  if (dates.length < 2) throw new Error(`очікували щонайменше дві позначки, отримали ${dates.length}`);
  const sorted = [...dates].sort();
  if (dates.join() !== sorted.join()) throw new Error(`не відсортовано: ${dates.join()}`);
});

describe('multiData/writer — та сама аудиторія, що й у getInTouch');

await it('власник читає власні позначки способу звʼязку', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `multiData/writer/${SUPERADMIN}`))));

await it('власник пише позначку під карткою — зі скороченням, яке ключем бути не могло', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `multiData/writer/${SUPERADMIN}/${CARD}`), 'Ik/T, 01.09')));

await it('делегований читач читає позначки власника', () =>
  assertSucceeds(get(ref(db(DELEGATED_READER), `multiData/writer/${SUPERADMIN}`))));

await it('делегований читач НЕ пише у позначки власника', () =>
  assertFails(set(ref(db(DELEGATED_READER), `multiData/writer/${SUPERADMIN}/${CARD}`), 'T')));

await it('стороння не читає чужих позначок', () =>
  assertFails(get(ref(db(OUTSIDER), `multiData/writer/${SUPERADMIN}`))));

// Реакції — особисті списки власника, і читає їх не той, хто бачить стрічку, а
// той, кому власник делегував доступ, плюс адміни. Адмінського винятку тут
// колись не було зовсім: AddNewProfile просив `multiData/favorites/$чужий`,
// база відмовляла, а `fetchFavoriteUsers` ковтав відмову і повертав `{}` —
// список «Like/Dislike» на чужій картці був порожній замість «немає прав».
describe('multiData/favorites і dislikes — свої реакції, чужі реакції та адмін');

await it('власниця читає власні лайки', () =>
  assertSucceeds(get(ref(db(PROFILE_OWNER), `multiData/favorites/${PROFILE_OWNER}`))));

await it('власниця ставить лайк', () =>
  assertSucceeds(set(ref(db(PROFILE_OWNER), `multiData/favorites/${PROFILE_OWNER}/${CARD}`), true)));

await it('власниця читає власні дизлайки', () =>
  assertSucceeds(get(ref(db(PROFILE_OWNER), `multiData/dislikes/${PROFILE_OWNER}`))));

await it('адмін читає чужі лайки — це і є список Like/Dislike на AddNewProfile', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `multiData/favorites/${PROFILE_OWNER}`))));

await it('адмін читає чужі дизлайки', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `multiData/dislikes/${PROFILE_OWNER}`))));

// Дубль картки закривають, і реакції під його id треба перенести на справжню
// картку й зняти з дубля — за кожного власника, чиї позначки там лежать
// (порівняння ⇆, `transferOwnerMarksBetweenCards`). Тому повні адміни пишуть
// реакції за власника, як уже писали нотатки, дату дзвінка й `writer`.
await it('повний адмін ставить реакцію за власницю (перенос з дубля)', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `multiData/favorites/${PROFILE_OWNER}/${CARD}`), true)));

await it('повний адмін знімає реакцію власниці з дубля', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `multiData/favorites/${PROFILE_OWNER}/${CARD}`), null)));

await it('другий повний адмін ставить дизлайк за власницю', () =>
  assertSucceeds(set(ref(db('3LiD7JGCJTSJoVMU7fdR1ZrcIZH2'), `multiData/dislikes/${PROFILE_OWNER}/${CARD}`), true)));

await it('перенос позначок одним записом: реакція, нотатка й дата дзвінка на двох картках', () =>
  assertSucceeds(update(ref(db(SUPERADMIN)), {
    [`multiData/dislikes/${PROFILE_OWNER}/${CARD}`]: null,
    [`multiData/dislikes/${PROFILE_OWNER}/${HIDDEN_CARD}`]: true,
    [`multiData/comments/${PROFILE_OWNER}/${HIDDEN_CARD}`]: { text: 'мала кількість клітин', updatedAt: 1760000000000 },
    [`multiData/comments/${PROFILE_OWNER}/${CARD}`]: null,
    [`multiData/getInTouch/${PROFILE_OWNER}/${HIDDEN_CARD}`]: '2099-99-99',
  })));

// Нотатка інспектора — окреме сховище під карткою (`multiData/inspectorNotes`),
// не особиста нотатка в `multiData/comments`: пише інспектор (раннер чату),
// читають і переносять/знімають усі адміни; ніхто інший її не бачить.
const INSPECTOR_NOTE_AUTHOR = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';
await it('інспектор пише нотатку під картку', () =>
  assertSucceeds(set(ref(db(INSPECTOR_NOTE_AUTHOR), `multiData/inspectorNotes/${CARD}`), { text: '[чернетка-аналіз] перевірити', updatedAt: 1765400000000 })));

await it('інспектор читає всі нотатки інспектора (раннер, міграція)', () =>
  assertSucceeds(get(ref(db(INSPECTOR_NOTE_AUTHOR), 'multiData/inspectorNotes'))));

await it('повний адмін читає нотатку інспектора на будь-якій картці', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `multiData/inspectorNotes/${CARD}`))));

await it('повний адмін переносить нотатку інспектора з дубля одним записом', () =>
  assertSucceeds(update(ref(db(SUPERADMIN)), {
    [`multiData/inspectorNotes/${HIDDEN_CARD}`]: { text: '[чернетка-аналіз] перевірити', updatedAt: 1765400000000 },
    [`multiData/inspectorNotes/${CARD}`]: null,
  })));

await it('нотатка інспектора — лише текст і дата, без зайвих полів', async () => {
  await assertFails(set(ref(db(INSPECTOR_NOTE_AUTHOR), `multiData/inspectorNotes/${CARD}`), { text: 'x', updatedAt: 1, ownerId: 'a' }));
  await assertFails(set(ref(db(INSPECTOR_NOTE_AUTHOR), `multiData/inspectorNotes/${CARD}`), { text: '', updatedAt: 1 }));
  await assertFails(set(ref(db(INSPECTOR_NOTE_AUTHOR), `multiData/inspectorNotes/${CARD}`), 'текст'));
});

await it('власниця картки й чужі НЕ читають і НЕ пишуть нотатку інспектора', async () => {
  await assertFails(get(ref(db(PROFILE_OWNER), `multiData/inspectorNotes/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(OUTSIDER), 'multiData/inspectorNotes')));
  await assertFails(set(ref(db(OUTSIDER), `multiData/inspectorNotes/${CARD}`), { text: 'x', updatedAt: 1 }));
  await assertFails(get(ref(db(DELEGATED_READER), `multiData/inspectorNotes/${HIDDEN_CARD}`)));
  await assertFails(set(ref(db(MATCHING_VIEWER), `multiData/inspectorNotes/${CARD}`), { text: 'x', updatedAt: 1 }));
});

// Історія вагітностей — один обʼєкт під карткою (`multiData/pregnancyHistory`),
// складений з нотаток адміна й інспектора: видимість та сама, що в нотатки
// інспектора — лише адміни; людина, про яку історія, її не читає.
const PREGNANCY_HISTORY = {
  updatedAt: 1797600000000,
  cycles: {
    c01: { kind: 'surrogacy', title: 'Програма 1', events: { e01: { type: 'transfer', at: '2024-09', outcome: 'pregnancy' }, e02: { type: 'delivery', at: '2025-06' } } },
  },
  verify: { v01: 'вага дитини розходиться' },
};
await it('повний адмін і інспектор пишуть і читають історію вагітностей', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `multiData/pregnancyHistory/${CARD}`), PREGNANCY_HISTORY));
  await assertSucceeds(get(ref(db(SUPERADMIN), `multiData/pregnancyHistory/${CARD}`)));
  await assertSucceeds(set(ref(db(INSPECTOR_NOTE_AUTHOR), `multiData/pregnancyHistory/${HIDDEN_CARD}`), PREGNANCY_HISTORY));
  await assertSucceeds(get(ref(db(INSPECTOR_NOTE_AUTHOR), 'multiData/pregnancyHistory')));
});

await it('історія вагітностей — лише відомі поля, типи подій і види циклів', async () => {
  const path = `multiData/pregnancyHistory/${CARD}`;
  await assertFails(set(ref(db(SUPERADMIN), path), { ...PREGNANCY_HISTORY, ownerId: 'a' }));
  await assertFails(set(ref(db(SUPERADMIN), path), { cycles: PREGNANCY_HISTORY.cycles }));
  await assertFails(set(ref(db(SUPERADMIN), path), { ...PREGNANCY_HISTORY, cycles: { c01: { kind: 'party', events: { e01: { type: 'transfer' } } } } }));
  await assertFails(set(ref(db(SUPERADMIN), path), { ...PREGNANCY_HISTORY, cycles: { c01: { kind: 'own', events: { e01: { type: 'birthday' } } } } }));
  await assertFails(set(ref(db(SUPERADMIN), path), 'текст'));
});

await it('власниця картки й чужі НЕ читають і НЕ пишуть історію вагітностей', async () => {
  await assertFails(get(ref(db(PROFILE_OWNER), `multiData/pregnancyHistory/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(OUTSIDER), 'multiData/pregnancyHistory')));
  await assertFails(set(ref(db(OUTSIDER), `multiData/pregnancyHistory/${CARD}`), PREGNANCY_HISTORY));
  await assertFails(get(ref(db(DELEGATED_READER), `multiData/pregnancyHistory/${HIDDEN_CARD}`)));
  await assertFails(set(ref(db(MATCHING_VIEWER), `multiData/pregnancyHistory/${CARD}`), PREGNANCY_HISTORY));
});

// Мітка «перескласти історію вагітностей» — та сама видимість, що в історії.
const HISTORY_MARK = { updatedAt: 1797600000000, keys: 'delivery,loss', source: 'tg27' };
await it('адмін та інспектор ставлять, читають і знімають мітку оновлення історії', async () => {
  const path = `multiData/pregnancyHistoryQueue/${CARD}`;
  await assertSucceeds(set(ref(db(INSPECTOR_NOTE_AUTHOR), path), HISTORY_MARK));
  await assertSucceeds(get(ref(db(INSPECTOR_NOTE_AUTHOR), 'multiData/pregnancyHistoryQueue')));
  await assertSucceeds(set(ref(db(SUPERADMIN), path), { updatedAt: 1 }));
  await assertSucceeds(set(ref(db(SUPERADMIN), path), null));
});

await it('мітка оновлення історії — лише відомі поля, чужі її не бачать', async () => {
  const path = `multiData/pregnancyHistoryQueue/${CARD}`;
  await assertFails(set(ref(db(SUPERADMIN), path), true));
  await assertFails(set(ref(db(SUPERADMIN), path), { keys: 'loss' }));
  await assertFails(set(ref(db(SUPERADMIN), path), { ...HISTORY_MARK, ownerId: 'a' }));
  await assertFails(set(ref(db(SUPERADMIN), path), { ...HISTORY_MARK, keys: 'x'.repeat(501) }));
  await assertFails(get(ref(db(PROFILE_OWNER), `multiData/pregnancyHistoryQueue/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(MATCHING_VIEWER), 'multiData/pregnancyHistoryQueue')));
  await assertFails(get(ref(db(DELEGATED_READER), `multiData/pregnancyHistoryQueue/${HIDDEN_CARD}`)));
  await assertFails(set(ref(db(OUTSIDER), path), HISTORY_MARK));
});

// Сховані програми (вкладка «Програми» на /matching): окремо від дизлайку
// картки — `programDislikes/{власниця}/{картка}/{програма}` = коли сховано.
await it('власниця ховає програму', () =>
  assertSucceeds(set(ref(db(PROFILE_OWNER), `multiData/programDislikes/${PROFILE_OWNER}/${CARD}/p1abc`), 1765400000000)));

await it('власниця читає сховані програми', () =>
  assertSucceeds(get(ref(db(PROFILE_OWNER), `multiData/programDislikes/${PROFILE_OWNER}`))));

await it('власниця повертає сховану програму', () =>
  assertSucceeds(set(ref(db(PROFILE_OWNER), `multiData/programDislikes/${PROFILE_OWNER}/${CARD}/p1abc`), null)));

await it('схована програма — лише час, не текст і не true', () =>
  assertFails(set(ref(db(PROFILE_OWNER), `multiData/programDislikes/${PROFILE_OWNER}/${CARD}/p1abc`), 'так')));

await it('схована програма — не рядок на місці картки', () =>
  assertFails(set(ref(db(PROFILE_OWNER), `multiData/programDislikes/${PROFILE_OWNER}/${CARD}`), true)));

await it('чужа людина НЕ читає сховані програми власниці', () =>
  assertFails(get(ref(db(OUTSIDER), `multiData/programDislikes/${PROFILE_OWNER}`))));

await it('чужа людина НЕ ховає програму за власницю', () =>
  assertFails(set(ref(db(OUTSIDER), `multiData/programDislikes/${PROFILE_OWNER}/${CARD}/p1abc`), 1765400000000)));

await it('інспектор читає сховані програми, але не пише', async () => {
  await assertSucceeds(get(ref(db('vtDxkDMjCwYuTDqTUnZsO29bpQr1'), `multiData/programDislikes/${PROFILE_OWNER}`)));
  await assertFails(set(ref(db('vtDxkDMjCwYuTDqTUnZsO29bpQr1'), `multiData/programDislikes/${PROFILE_OWNER}/${CARD}/p2`), 1765400000000));
});

await it('матчинговий переглядач НЕ ставить реакцію за власницю', () =>
  assertFails(set(ref(db(MATCHING_VIEWER), `multiData/dislikes/${PROFILE_OWNER}/${CARD}`), true)));

await it('делегований читач читає лайки власника', () =>
  assertSucceeds(get(ref(db(DELEGATED_READER), `multiData/favorites/${SUPERADMIN}`))));

await it('делегований читач НЕ ставить лайк за власника', () =>
  assertFails(set(ref(db(DELEGATED_READER), `multiData/favorites/${SUPERADMIN}/${CARD}`), true)));

// Доступ до стрічки — не доступ до чужих реакцій: рівень `matching` лишається
// поза цим списком, інакше особисті симпатії читав би кожен співробітник.
await it('матчинговий переглядач не читає чужих лайків', () =>
  assertFails(get(ref(db(MATCHING_VIEWER), `multiData/favorites/${PROFILE_OWNER}`))));

await it('стороння не читає чужих лайків', () =>
  assertFails(get(ref(db(OUTSIDER), `multiData/favorites/${PROFILE_OWNER}`))));

await it('стороння не читає чужих дизлайків', () =>
  assertFails(get(ref(db(OUTSIDER), `multiData/dislikes/${PROFILE_OWNER}`))));

// Той самий вузол-журнал, та сама аудиторія: з вебу він лише пишеться
// (`addContactViewUser`), і без адмінського винятку прочитати накопичене не
// могла навіть та людина, задля якої журнал і ведеться.
describe('multiData/contactViews — журнал переглядів контактів');

await it('власник читає власний журнал', () =>
  assertSucceeds(get(ref(db(PROFILE_OWNER), `multiData/contactViews/${PROFILE_OWNER}`))));

await it('власник дописує запис у журнал', () =>
  assertSucceeds(set(ref(db(PROFILE_OWNER), `multiData/contactViews/${PROFILE_OWNER}/${CARD}`), true)));

await it('адмін читає чужий журнал', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `multiData/contactViews/${PROFILE_OWNER}`))));

await it('адмін НЕ дописує запис за власника', () =>
  assertFails(set(ref(db(SUPERADMIN), `multiData/contactViews/${PROFILE_OWNER}/${CARD}`), true)));

await it('делегований читач читає журнал власника', () =>
  assertSucceeds(get(ref(db(DELEGATED_READER), `multiData/contactViews/${SUPERADMIN}`))));

await it('стороння чужого журналу не читає', () =>
  assertFails(get(ref(db(OUTSIDER), `multiData/contactViews/${PROFILE_OWNER}`))));

// Кожен дотик несе свій номер (`ops/{id}`), і номер приймається лише раз:
// той самий запис черги, досланий удруге (друга вкладка, вкладку закрили до
// підтвердження), відхиляється цілком — разом із `increment`.
await it('номер дотику приймається один раз, і повтор не додає лічильника', async () => {
  const base = `multiData/contactViews/${PROFILE_OWNER}/opsCard0000000000000`;
  const tap = { [`${base}/count`]: increment(1), [`${base}/ops/tapAAAAAAAA01`]: true };
  await assertSucceeds(update(ref(db(PROFILE_OWNER)), tap));
  await assertFails(update(ref(db(PROFILE_OWNER)), tap));
  const snapshot = await get(ref(db(PROFILE_OWNER), `${base}/count`));
  if (snapshot.val() !== 1) throw new Error(`лічильник ${snapshot.val()}, очікувалось 1`);
  await assertSucceeds(update(ref(db(PROFILE_OWNER)), { [`${base}/count`]: increment(1), [`${base}/ops/tapAAAAAAAA02`]: true }));
  await assertFails(update(ref(db(PROFILE_OWNER)), { [`${base}/ops/bad id`]: true }));
  await assertFails(update(ref(db(PROFILE_OWNER)), { [`${base}/ops/tapAAAAAAAA03`]: 'x' }));
});

describe('права після переїзду в profileTechnical');

await it('адмін із правами лише в profileTechnical читає стрічку', () =>
  assertSucceeds(get(ref(db(MIGRATED_EDITOR), `matchingCards/${CARD}`))));

// Права в `profileTechnical` (рівень доступу, `canCreateProfiles`) прибрано
// 22.11: чужу анкету правлять лише двоє адмінів, а не той, кому колись видали.
await it('він же чужої картки не редагує', () =>
  assertFails(set(ref(db(MIGRATED_EDITOR), `matchingCards/${CARD}/city`), 'Львів')));

await it('він же чужих деталей анкети не редагує', () =>
  assertFails(set(ref(db(MIGRATED_EDITOR), `profileDetails/${CARD}/education`), 'вища')));

await it('він же чужих контактів не редагує', () =>
  assertFails(set(ref(db(MIGRATED_EDITOR), `profileContacts/${CARD}/phone`), '+380')));

await it('він же створює чернетку анкети', () =>
  assertSucceeds(set(
    ref(db(MIGRATED_EDITOR), `multiData/profileProposals/live/heads/create/${MIGRATED_EDITOR}/migratedDraft001`),
    {
      cardId: 'migratedDraft001',
      operation: 'create',
      createdBy: MIGRATED_EDITOR,
      status: 'pendingReview',
      revision: 1,
    },
  )));

await it('стороння без прав ніде так не може', () =>
  assertFails(set(ref(db(OUTSIDER), `matchingCards/${CARD}/city`), 'Львів')));

await it('profileTechnical приймає права акаунта', () =>
  assertSucceeds(set(
    ref(db(SUPERADMIN), `profileTechnical/${CARD}/accessLevel`),
    'matching:view',
  )));

await it('profileTechnical приймає й делегування читання чужого multiData', () =>
  assertSucceeds(set(
    ref(db(SUPERADMIN), `profileTechnical/${CARD}/multiDataSourceUserIds`),
    { [SUPERADMIN]: true },
  )));

await it('profileTechnical і далі не приймає ані пароля, ані godMode', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `profileTechnical/${CARD}/password`), 'x'));
  await assertFails(set(ref(db(SUPERADMIN), `profileTechnical/${CARD}/godMode`), true));
});

await it('делегування з profileTechnical відкриває чужі позначки', async () => {
  const DELEGATE = 'technicalDelegateUid000000';
  await testEnv.withSecurityRulesDisabled(async context => {
    await set(
      ref(context.database(), `profileTechnical/${DELEGATE}/multiDataSourceUserIds/${SUPERADMIN}`),
      true,
    );
  });
  // У legacy про цього читача не сказано нічого — право лежить тільки в новому
  // вузлі, і саме його правило й мусить побачити.
  await assertSucceeds(get(ref(db(DELEGATE), `multiData/getInTouch/${SUPERADMIN}`)));
});

describe('multiData/stimulationSchedule — той самий власник, але значення значенням');

await it('власник читає власні графіки', () =>
  assertSucceeds(get(ref(db(SUPERADMIN), `multiData/stimulationSchedule/${SUPERADMIN}`))));

await it('власник пише графік під анкету', () =>
  assertSucceeds(set(
    ref(db(SUPERADMIN), `multiData/stimulationSchedule/${SUPERADMIN}/${CARD}`),
    { startDate: '2026-10-01', rows: [{ date: '2026-10-01' }] },
  )));

await it('делегований читач читає графіки власника', () =>
  assertSucceeds(get(ref(db(DELEGATED_READER), `multiData/stimulationSchedule/${SUPERADMIN}`))));

await it('делегований читач НЕ пише у графіки власника', () =>
  assertFails(set(
    ref(db(DELEGATED_READER), `multiData/stimulationSchedule/${SUPERADMIN}/${CARD}`),
    { startDate: '2026-10-01' },
  )));

await it('стороння не читає чужих графіків', () =>
  assertFails(get(ref(db(OUTSIDER), `multiData/stimulationSchedule/${SUPERADMIN}`))));

describe('matchingCards — що взагалі можна покласти в картку');

await it('phone у картку не приймається', () =>
  assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/phone`), '+380')));

await it('email у картку не приймається', () =>
  assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/email`), 'a@b.c')));

await it('street у картку не приймається', () =>
  assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/street`), 'вул. Тестова')));

await it('accessLevel у картку не приймається', () =>
  assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/accessLevel`), 'matching:view')));

await it('довільне невідоме поле у картку не приймається', () =>
  assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/somethingNew`), 'x')));

await it('rh приймає лише + або -', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/rh`), '+'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/rh`), '2+'));
});

await it('surnameShort не приймає повного прізвища', () =>
  assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/surnameShort`),
    'ДужеДовгеПрізвищеЯкеТочноНеІніціал')));

// Найважливіша перевірка розгортання: те, що пише писач, має проходити
// правила цілком, одним записом. Якби бодай одне поле випало з переліку,
// кожне збереження анкети падало б одразу після деплою правил.
await it('повна проєкція писача лягає одним записом', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}`), {
    name: 'Катерина', surnameShort: 'К.', birth: '15.07.1995',
    city: 'Київ', region: 'Київська', country: 'Україна', role: 'sm',
    height: '168', weight: '58', bmi: '20.5', rh: '+',
    ownKids: '2', csection: '0', lastDelivery: '2022-05-15',
    maritalStatus: 'No', experience: '2', eyeColor: 'Green',
    hairColor: 'Dark Brown', avatar: 'https://a', feedDate: '2026-08-25',
  })));

// Поле анкети буває не одним значенням: два імені, дві дати пологів, дві
// ролі. Картка — єдине місце, де `name` взагалі зберігається, тож якби правила
// не приймали масив, писач мовчки лишав би поле поза базою — рівно те, через
// що анкети переставали знаходитись за власним іменем.
await it('поле з кількох значень картка приймає', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/name`), ['IDClinic', 'Ірина']));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/role`), ['ed', 'ag']));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/lastDelivery`), ['2022-05-15', '2024-01-02']));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/name`), 'Катерина'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/role`), 'sm'));
});

await it('сирі поля, що переїхали в інші вузли, картка вже не приймає', async () => {
  for (const [field, value] of [
    ['surname', 'Коваленко'],
    ['getInTouch', '2026-09-01'],
    ['lastAction', 'дзвінок'],
    ['lastLogin2', '2026-08-25'],
    ['contacts', 'phone,email'],
    ['userRole', 'sm'],
    ['feedUsers', '2026-08-25'],
    // Службові поля проєкції теж пішли: усі картки перебудовані, тож версія
    // схеми більше нічого не розрізняє; заповненість прибрано разом із
    // фільтром; а колекцію називає формат id.
    ['v', 5],
    ['fieldsCount', 42],
    ['source', 'users'],
  ]) {
    await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/${field}`), value));
  }
});

// Номер групи разом із резусом відновлює повне `blood`, а воно за межею
// приватності — у `profileDetails`. Тож із картки він прибраний зовсім, і
// правила мусять його відхиляти, а не валідувати.
// Повна група крові — у картці лише опублікованої анкети: картку бачить кожен
// авторизований, а `blood` за межею, яку відкриває саме публікація.
await it('повну групу крові картка приймає лише з датою публікації', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/blood`), '2+'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/blood`), ['1+', '2+']));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${HIDDEN_CARD}/blood`), '3+'));
  // Інваріант стоїть на картці, а не на самому `blood`: правило дитини не
  // бачить запису, який міняє лише сусіда, і зняття самої дати лишало б повну
  // групу на неопублікованій картці.
  await assertFails(remove(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`)));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), false));
  // Зняття з публікації знімає й кров — одним записом.
  await assertSucceeds(update(ref(db(SUPERADMIN), `matchingCards/${CARD}`), { feedDate: false, blood: null }));
  await assertFails(update(ref(db(SUPERADMIN), `matchingCards/${CARD}`), { blood: '2+' }));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${CARD}/feedDate`), '2026-08-25'));
});

await it('номер групи крові картка вже не приймає', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/bloodGroup`), '2'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/rh`), '+'));
});


describe('розкладка збереженої анкети по вузлах');

await it('власниця анкети розкладає власні дані по всіх своїх вузлах', async () => {
  const db1 = db(PROFILE_OWNER);
  await assertSucceeds(update(ref(db1, '/'), {
    [`profileContacts/${PROFILE_OWNER}/phone`]: '+380',
  }));
  await assertSucceeds(update(ref(db1, '/'), {
    [`profileDetails/${PROFILE_OWNER}/surname`]: 'Власна',
  }));
  await assertSucceeds(update(ref(db1, '/'), {
    [`profileTechnical/${PROFILE_OWNER}/language`]: 'uk',
  }));
});

await it('колишній редактор матчингу не пише жодного вузла чужої анкети', async () => {
  const db1 = db(MATCHING_EDITOR);
  await assertFails(update(ref(db1, '/'), { [`profileDetails/${CARD}/surname`]: 'Коваленко' }));
  await assertFails(update(ref(db1, '/'), { [`profileContacts/${CARD}/phone`]: '+380' }));
  await assertFails(update(ref(db1, '/'), { [`profileWorkflow/${CARD}/lastAction`]: 'дзвінок' }));
  await assertFails(update(ref(db1, '/'), { [`profileTechnical/${CARD}/language`]: 'uk' }));
});

await it('відмова на одному вузлі не тягне за собою решту', async () => {
  // Саме тому розкладка йде вузол за вузлом: в одному патчі ці два шляхи
  // впали б разом, і закрите право на технічне знеструмило б `profileDetails`.
  // `screenAccess` власниця собі не пише (видає лише адмін), а деталі — пише.
  const db1 = db(PROFILE_OWNER);
  await assertFails(update(ref(db1, '/'), {
    [`profileDetails/${PROFILE_OWNER}/education`]: 'вища',
    [`profileTechnical/${PROFILE_OWNER}/screenAccess`]: 'flow',
  }));
  await assertSucceeds(update(ref(db1, '/'), { [`profileDetails/${PROFILE_OWNER}/education`]: 'вища' }));
});

await it('видалення поля доїжджає до нового вузла', async () => {
  await assertSucceeds(update(ref(db(SUPERADMIN), '/'), { [`profileContacts/${CARD}/telegram`]: null }));
  await testEnv.withSecurityRulesDisabled(async context => {
    const snapshot = await get(ref(context.database(), `profileContacts/${CARD}/telegram`));
    if (snapshot.exists()) throw new Error('telegram лишився після видалення');
  });
});

describe('feedDate — публікація і зняття з публікації');

await it('видалення feedDate знімає картку зі стрічки', async () => {
  await assertSucceeds(remove(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`)));
  await testEnv.withSecurityRulesDisabled(async context => {
    const snapshot = await get(ref(context.database(), `matchingCards/${CARD}/feedDate`));
    if (snapshot.exists()) throw new Error('feedDate лишився після видалення');
  });
});

await it('публікація — це запис самої лише дати', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), '2026-08-26')));

// «Приховати анкету» на `MyProfile` пише саме `false`, а не видаляє ключ:
// «сховали» і «ще не публікували» — різні стани, і пошук поводиться з ними
// по-різному (сховану не показує, ненадруковану показує).
await it('зняття з публікації — це запис false', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), false));
  await testEnv.withSecurityRulesDisabled(async context => {
    const snapshot = await get(ref(context.database(), `matchingCards/${CARD}/feedDate`));
    if (snapshot.val() !== false) throw new Error('feedDate не став false');
  });
  await assertSucceeds(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), '2026-08-26'));
});

await it('схована картка не потрапляє у вікно стрічки', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), false));
  const snapshot = await get(query(
    ref(db(OUTSIDER), 'matchingCards'),
    orderByChild('feedDate'),
    startAt(''),
    endAt('9999-12-31'),
    limitToLast(50),
  ));
  if (snapshot.hasChild(HIDDEN_CARD)) throw new Error('схована картка приїхала у стрічці');
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), null));
});

await it('схована картка не відкриває ані деталей, ані контактів', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), false));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), null));
});

// Сховати анкету — це рішення власниці, і тримати його самим лише клієнтом не
// можна: id знаходиться в `searchId`, а картка читається точково. Тож `false`
// закриває й саму картку — на відміну від «ще не публікували», яку пошук
// показує навмисно.
await it('сховану картку сторонній не читає навіть точково', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), false));
  await assertFails(get(ref(db(SELF_SERVE), `matchingCards/${HIDDEN_CARD}`)));
  // А ті, хто веде анкету, і сама власниця — читають: інакше ані повернути її
  // в стрічку, ані побачити власний стан публікації нема кому.
  await assertSucceeds(get(ref(db(HIDDEN_CARD), `matchingCards/${HIDDEN_CARD}`)));
  // Колишній рівень доступу сховане вже не відкриває.
  await assertFails(get(ref(db(MATCHING_VIEWER), `matchingCards/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(MIGRATED_EDITOR), `matchingCards/${HIDDEN_CARD}`)));
  await assertSucceeds(get(ref(db(SUPERADMIN), `matchingCards/${HIDDEN_CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), null));
});

await it('неопубліковану картку сторонній читає — саме її показує пошук', () =>
  assertSucceeds(get(ref(db(SELF_SERVE), `matchingCards/${HIDDEN_CARD}`))));

await it('feedDate має бути рядком або false', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), 20260826));
  // `true` сюди не пишуть ніколи: показ описує дата, а не прапорець.
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), true));
});

await it('feedDate приймає лише дату YYYY-MM-DD або false', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), ''));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), '   '));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), 'not-a-date'));
  await assertFails(set(ref(db(SUPERADMIN), `matchingCards/${CARD}/feedDate`), '2026-19-42'));
});

// Застосунок має жити без адміністрування: людина заводить анкету, публікує
// її, ховає — і все це без жодного погодження. Кожен крок тут — те, що робить
// сама користувачка зі своєю анкетою.
describe('самообслуговування: анкета живе без адміна');

// Як і реєстрація: спершу власний вузол анкети, тоді картка — правило картки
// пускає її лише поруч з анкетою.
await it('заводить власну картку стрічки', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}/lastLogin`), '2026-08-26'));
  await assertSucceeds(update(ref(db(SELF_SERVE), '/'), {
    [`matchingCards/${SELF_SERVE}/name`]: 'Донорка',
    [`matchingCards/${SELF_SERVE}/birth`]: '01.01.1995',
    [`matchingCards/${SELF_SERVE}/surnameShort`]: 'Д.',
  }));
});

await it('публікує себе — це запис однієї дати', () =>
  assertSucceeds(set(ref(db(SELF_SERVE), `matchingCards/${SELF_SERVE}/feedDate`), '2026-08-26')));

await it('ховається — це видалення тієї самої дати', () =>
  assertSucceeds(remove(ref(db(SELF_SERVE), `matchingCards/${SELF_SERVE}/feedDate`))));

await it('заповнює власні деталі, контакти й технічне', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileDetails/${SELF_SERVE}/surname`), 'Донорченко'));
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileContacts/${SELF_SERVE}/phone`), '+380'));
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}/lastLogin2`), '2026-08-26'));
});

await it('індексує власну анкету — і старі значення, і нові', async () => {
  // Пошук по контакту тримається на цих індексах. Якби їх могла писати лише
  // адміністрація, самостійно заведена анкета не знаходилась би взагалі.
  //
  // Ключ — саме значення, а поле лежить у ньому: `searchId/{значення}/{поле}`.
  await assertSucceeds(set(ref(db(SELF_SERVE), `searchKey/users/role/ed/${SELF_SERVE}`), true));
  await assertSucceeds(set(ref(db(SELF_SERVE), `searchId/380671112233/phone`), SELF_SERVE));
  // Старе значення лишається в індексі поруч із новим: змінена пошта — не
  // зникла пошта, анкету шукають і ті, хто знає лише старий контакт.
  await assertSucceeds(set(ref(db(SELF_SERVE), `searchId/380500000000/phone`), SELF_SERVE));
});

await it('те саме значення в іншому полі — інший запис, а не конфлікт', async () => {
  // Саме заради цього поле й переїхало в значення: нікнейм, що збігся з
  // чужим імʼям, лягає поруч, а не поверх.
  await assertSucceeds(set(ref(db(SELF_SERVE), `searchId/380671112233/other`), SELF_SERVE));
});

await it('поле поза переліком індексованих не пишеться', async () => {
  // Перелік полів у правилах — те саме, що `$other: false` у картці: інакше
  // під значенням накопичується будь-що, і читач індексу отримує сміття.
  await assertFails(set(ref(db(SELF_SERVE), `searchId/380671112233/moreInfo`), SELF_SERVE));
});

await it('не переписує чужий id у своєму полі', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `searchId/380999999999/phone`), CARD));
  await assertFails(set(ref(db(SELF_SERVE), `searchId/380999999999/phone`), SELF_SERVE));
  // Дописатись поруч — можна: у значення може вести не одна анкета.
  await assertSucceeds(set(ref(db(SELF_SERVE), `searchId/380999999999/phone`), [CARD, SELF_SERVE]));
});

await it('власник прибирає себе зі спільного індексу з двох анкет', async () => {
  const indexPath = 'searchId/380999999998/phone';
  const indexRef = ref(db(SELF_SERVE), indexPath);
  await assertSucceeds(set(indexRef, SELF_SERVE));
  // Друга анкета дописується під тим самим значенням її власницею чи адміном,
  // а не цим читачем: дописати в індекс чужий id правила не дають (і це
  // перевіряє сценарій вище), тож спільний ключ готуємо в обхід правил.
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), indexPath), [SELF_SERVE, CARD]));
  await assertSucceeds(set(indexRef, CARD));
});

await it('сторонній не перетворює чужий спільний індекс на один id', async () => {
  const indexPath = 'searchId/380999999997/phone';
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), indexPath), [SELF_SERVE, CARD]));
  await assertFails(set(ref(db(OUTSIDER), indexPath), CARD));
});

// Доповнення знайденої картки (`multiData/profileProposals/live/heads/update/{картка}/{редактор}`) — це те,
// що читач знає про людину понад картку, і знає він це зазвичай саме тому, що
// шукав її за цим значенням. Тож дописане має потрапити в `searchId`: інакше
// наступний пошук за ним не знаходить нічого, і той самий читач заводить дубль.
// Право дає рівно наявність власного оверлея на цій картці — не рівень доступу
// й не сам лише `canCreateProfiles`.
/**
 * Заводити й доповнювати картки може кожен, хто увійшов.
 *
 * Право `canCreateProfiles` цього більше не стереже: воно лишилось на самі лише
 * службові читання цілих вузлів — перелік усіх чернеток, усі шари однієї
 * картки, перелік заявок на унікальність. Тобто «створити» і «дописати» відкриті
 * всім, а «переглянути, хто що створив і дописав» — ні.
 *
 * Перевіряється це звичайним читачем (`ORDINARY_VIEWER`): жодного рівня доступу
 * й жодного прапорця в нього немає.
 */
describe('чернетки й доповнення — кожному, хто увійшов');

await it('звичайний читач заводить власну чернетку й читає її', async () => {
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}/newCardId0001`), {
    cardId: 'newCardId0001',
    operation: 'create',
    createdBy: ORDINARY_VIEWER,
    status: 'pendingReview',
    revision: 1,
  }));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}`)));
});

await it('у чужу гілку чернеток не пише й чужих чернеток не читає', async () => {
  await assertFails(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${CARD_CREATOR}/newCardId0002`), {
    cardId: 'newCardId0002',
    operation: 'create',
    createdBy: CARD_CREATOR,
    status: 'pendingReview',
    revision: 1,
  }));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${CARD_CREATOR}`)));
  // Перелік усіх чернеток — службове читання, і воно лишилось за прапорцем.
  await assertFails(get(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/heads/create')));
});

const makePublicationFixture = cardId => {
  const path = `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}/${cardId}`;
  const pending = { cardId, operation: 'create', createdBy: ORDINARY_VIEWER, status: 'pendingReview', revision: 1 };
  const publishing = {
    ...pending, status: 'publishing', publicationAttemptId: 'attempt-1', publicationActorUid: SUPERADMIN,
  };
  return { path, pending, publishing };
};

await it('автор може повторно подати повернену анкету, а рішення про неї належить адміну', async () => {
  const { path, pending } = makePublicationFixture('publicationCard0003');
  const author = ref(db(ORDINARY_VIEWER), path);
  const admin = ref(db(SUPERADMIN), path);
  const returned = { ...pending, status: 'private', revision: 2 };
  await assertSucceeds(set(author, pending));
  await assertFails(set(author, { ...pending, status: 'accepted' }));
  await assertFails(set(author, { ...pending, status: 'publishing' }));
  await assertFails(set(author, returned));
  await assertSucceeds(set(admin, returned));
  await assertSucceeds(set(author, { ...pending, revision: 3 }));
});

await it('лише адмін резервує публікацію, і автор не перезаписує або видаляє її ревізію', async () => {
  const { path, pending, publishing } = makePublicationFixture('publicationCard0001');
  const author = ref(db(ORDINARY_VIEWER), path);
  const admin = ref(db(SUPERADMIN), path);
  await assertSucceeds(set(author, pending));
  await assertFails(set(author, { ...publishing, publicationActorUid: ORDINARY_VIEWER }));
  await assertSucceeds(set(admin, publishing));
  await assertFails(set(author, { ...pending, revision: 2 }));
  await assertFails(remove(author));
  await assertFails(set(admin, { ...publishing, publicationAttemptId: 'another-attempt' }));
  await assertSucceeds(set(admin, pending));
  await assertSucceeds(set(author, { ...pending, revision: 2 }));
});

await it('резервована публікація створює канонічні дані один раз і не перезаписує наявну анкету', async () => {
  const cardId = 'publicationCard0002';
  const { path, pending, publishing } = makePublicationFixture(cardId);
  const admin = db(SUPERADMIN);
  const publicNodePath = `profileDetails/${cardId}/surname`;
  const publication = { [path]: { ...publishing, status: 'accepted' }, [publicNodePath]: 'Нове прізвище' };
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), path), pending));
  await assertSucceeds(set(ref(admin, path), publishing));
  await assertSucceeds(set(ref(admin, publicNodePath), 'Наявне прізвище'));
  await assertFails(update(ref(admin), publication));
  const original = await assertSucceeds(get(ref(admin, publicNodePath)));
  if (original.val() !== 'Наявне прізвище') throw new Error('Concurrent canonical record was overwritten');
  await assertSucceeds(remove(ref(admin, publicNodePath)));
  await assertSucceeds(update(ref(admin), publication));
  await assertFails(update(ref(admin), publication));
});

await it('заявляє контакт на унікальність — інакше дубль ловити нічим', async () => {
  // Писач читає ключ перед транзакцією, тож читання тут таке саме потрібне,
  // як і запис.
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/identityClaims/phone_380501110022'), 'newCardId0001'));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/identityClaims/phone_380501110022')));
  // Власну заявку знімає сам — контакт прибрали з чернетки, і значення
  // мусить звільнитись, інакше людина не зможе вписати його назад.
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/identityClaims/phone_380501110022'), null));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/identityClaims/phone_380501110022'), 'newCardId0001'));
  // А перелічити всі заявки не може: ключ заявки — це сам контакт.
  await assertFails(get(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/identityClaims')));
});

// Заявка — це замок на контакті, і зняти його може лише той, чия картка за ним
// стоїть. Інакше «створювати може кожен» означало б і «кожен може забрати
// чужий номер собі»: перезаписати заявку — це відв'язати контакт від чужої
// картки й завести з ним дубль.
await it('чужої заявки не перебиває — замок знімає лише власник картки', async () => {
  await testEnv.withSecurityRulesDisabled(context => set(
    ref(context.database(), 'multiData/profileProposals/live/identityClaims/phone_380501110099'),
    CARD,
  ));
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/identityClaims/phone_380501110099'), 'newCardId0001'));
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/identityClaims/phone_380501110099'), null));
  // Адмін перепризначає: заявку лишила картка, якої вже немає, і розплутувати
  // це нема кому, крім нього.
  await assertSucceeds(set(ref(db(SUPERADMIN), 'multiData/profileProposals/live/identityClaims/phone_380501110099'), 'newCardId0001'));
});

await it('дописує чужу картку власним шаром і читає свій шар назад', async () => {
  const overlay = {
    cardUserId: CARD,
    editorUserId: ORDINARY_VIEWER,
    updatedAt: 1764000000000,
    fields: { phone: { added: ['380501110033'] } },
    proposal: { id: 'overlay-1', revision: 1, createdAt: 1, originalValues: '{}', replacements: '{}' },
  };
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/update/${CARD}/${ORDINARY_VIEWER}`), overlay));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/update/${CARD}/${ORDINARY_VIEWER}/fields`)));
});

await it('порівняння ⇆: адмін переносить чуже доповнення на іншу картку, інспектор — ні', async () => {
  const editor = 'movedLayerEditorUid0000000';
  const live = 'multiData/profileProposals/live';
  const layer = {
    fields: { weight: { added: ['80'] } },
    updatedAt: 1, cardUserId: CARD, editorUserId: editor,
    proposal: { id: 'moved-1', revision: 1, createdAt: 1, originalValues: '{}', replacements: '{}' },
  };
  const entry = {
    operation: 'update', cardId: CARD, cardUserId: CARD, editorUserId: editor, actorUid: SUPERADMIN,
    action: 'edit', fieldName: 'weight', change: { added: ['80'] }, at: 1, revision: 1,
  };
  await assertFails(set(ref(db('vtDxkDMjCwYuTDqTUnZsO29bpQr1'), `${live}/heads/update/${CARD}/${editor}`), layer));
  await assertSucceeds(set(ref(db(SUPERADMIN), `${live}/heads/update/${CARD}/${editor}`), layer));
  await assertSucceeds(update(ref(db(SUPERADMIN), `${live}/contributors/${CARD}`), { [editor]: 1 }));
  await assertSucceeds(update(ref(db(SUPERADMIN), `${live}/targetsByEditor/${editor}`), { [CARD]: 1 }));
  await assertSucceeds(update(ref(db(SUPERADMIN), `${live}/history/update/${CARD}`), { moved1: entry }));
  await assertSucceeds(remove(ref(db(SUPERADMIN), `${live}/history/update/${CARD}/moved1`)));
  await assertSucceeds(remove(ref(db(SUPERADMIN), `${live}/heads/update/${CARD}/${editor}`)));
});

await it('автор не підробляє й не знімає резерв розгляду свого доповнення', async () => {
  const path = `multiData/profileProposals/live/heads/update/${CARD}/${ORDINARY_VIEWER}`;
  const claim = { fieldName: 'phone', value: '380501110033' };
  const author = ref(db(ORDINARY_VIEWER), path);
  const admin = ref(db(SUPERADMIN), path);
  const original = (await assertSucceeds(get(author))).val();
  await assertFails(update(author, { reviewClaim: claim }));
  await assertSucceeds(update(admin, { reviewClaim: claim }));
  await assertFails(set(author, original));
  await assertFails(remove(author));
  await assertSucceeds(update(admin, { reviewClaim: null }));
  await assertSucceeds(set(author, { ...original, proposal: { ...original.proposal, revision: 2 } }));
});

await it('інспектор читає чергу пропозицій і не публікує та не повертає чернетки чи доповнення', async () => {
  const { path, pending, publishing } = makePublicationFixture('publicationCard0004');
  const inspectorUid = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';
  const inspector = db(inspectorUid);
  const updatePath = `multiData/profileProposals/live/heads/update/${CARD}/${ORDINARY_VIEWER}`;
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), path), pending));
  await assertSucceeds(get(ref(inspector, 'multiData/profileProposals/live/heads/create')));
  await assertSucceeds(get(ref(inspector, 'multiData/profileProposals/live/heads/update')));
  await assertFails(set(ref(inspector, path), { ...publishing, publicationActorUid: inspectorUid }));
  await assertFails(update(ref(inspector, path), { status: 'private', revision: 2 }));
  await assertFails(update(ref(inspector, updatePath), { reviewClaim: { fieldName: 'phone', value: '380501110033' } }));
  await assertFails(remove(ref(inspector, updatePath)));
});

await it('чужого шару не пише й усіх шарів картки не читає', async () => {
  await assertFails(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/update/${CARD}/${CARD_CREATOR}`), {
    cardUserId: CARD,
    editorUserId: CARD_CREATOR,
    updatedAt: 1764000000000,
    fields: { phone: { added: ['380501110044'] } },
  }));
  // Вузол картки цілком — це «хто ще її дописував»; його читають адмін і
  // службовий доступ, і саме звідти адмін бачить стос усіх правок.
  await assertFails(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/update/${CARD}`)));
  await assertSucceeds(get(ref(db(SUPERADMIN), `multiData/profileProposals/live/heads/update/${CARD}`)));
});

// Черга доповнень цілком — те, з чого адмін починає перегляд «усе, що дописали».
// Оберненого індексу «картка → є шар» немає: шари лежать під карткою, тож перелік
// береться з кореня `multiData/profileProposals/live/heads/update`. Кому відкрито корінь — тому відкриті шари
// **всіх** карток разом, тобто хто кого дописував по всій базі; тому тут рівно
// адмін, як і в переліку чернеток. Службовий доступ і той, хто вміє створювати
// картки, читають вузол **однієї** картки — і не більше.
await it('корінь усіх шарів читає лише адмін', async () => {
  await assertSucceeds(get(ref(db(SUPERADMIN), 'multiData/profileProposals/live/heads/update')));
  await assertFails(get(ref(db(MATCHING_EDITOR), 'multiData/profileProposals/live/heads/update')));
  await assertFails(get(ref(db(CARD_CREATOR), 'multiData/profileProposals/live/heads/update')));
  await assertFails(get(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/heads/update')));
});

await it('пише власний запис у журнал правок, а стирає його лише адмін', async () => {
  // Журнал веде той, хто справді дописував цю картку: запис лягає одразу після
  // самого шару (`saveOverlayForUserCard`), тож шар на момент запису вже є.
  // Інакше будь-хто міг би наповнювати чужий журнал записами про картки, яких
  // не торкався, — а читає той журнал адмін, вирішуючи по ньому.
  const entry = {
    cardUserId: CARD,
    editorUserId: ORDINARY_VIEWER,
    action: 'edit',
    cardId: CARD,
    operation: 'update',
    fieldName: 'phone',
    change: { added: ['380501110033'] },
    at: 1764000000000,
  };
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/history/update/${CARD}/entryOrdinary1`), entry));
  await assertFails(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/history/update/${CARD}/entryOrdinary2`), {
    ...entry,
    editorUserId: CARD_CREATOR,
  }));
  await assertFails(remove(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/history/update/${CARD}/entryOrdinary1`)));
  await assertSucceeds(remove(ref(db(SUPERADMIN), `multiData/profileProposals/live/history/update/${CARD}/entryOrdinary1`)));
});

await it('у журнал картки, якої не торкався, не пише', async () => {
  await assertFails(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/history/update/${HIDDEN_CARD}/entryOrdinary3`), {
    cardUserId: HIDDEN_CARD,
    editorUserId: ORDINARY_VIEWER,
    action: 'edit',
    fieldName: 'phone',
    change: { added: ['380501110055'] },
    at: 1764000000000,
  }));
});

describe('searchId — дописане в доповненні індексується його автором');

await it('редактор з оверлеєм заводить ключ на картку, яку доповнює', async () => {
  await testEnv.withSecurityRulesDisabled(context => set(
    ref(context.database(), `multiData/profileProposals/live/heads/update/${CARD}/${CARD_CREATOR}`),
    { cardUserId: CARD, editorUserId: CARD_CREATOR, updatedAt: 1, fields: { phone: { added: ['380505553344'] } } },
  ));
  await assertSucceeds(set(ref(db(CARD_CREATOR), 'searchId/380505553344/phone'), CARD));
});

await it('дописується поруч із уже наявним id, не чіпаючи його', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), 'searchId/380505553345/phone'), HIDDEN_CARD));
  await assertSucceeds(set(ref(db(CARD_CREATOR), 'searchId/380505553345/phone'), [HIDDEN_CARD, CARD]));
  // Замістити чужий id своєю карткою оверлей не дозволяє: він додає значення,
  // а не переписує індекс.
  await assertFails(set(ref(db(CARD_CREATOR), 'searchId/380505553345/phone'), CARD));
});

// Писач індексу пише не `set` на поле, а `update` на значення
// (`update(searchId/{значення}, { [поле]: id })`) — саме цією формою правило й
// перевіряється, інакше емулятор підтверджував би те, чого застосунок не робить.
await it('тією самою формою запису, що й писач індексу', async () => {
  await assertSucceeds(update(ref(db(CARD_CREATOR), 'searchId/380505553348'), { phone: CARD }));
  await assertFails(update(ref(db(CARD_CREATOR), 'searchId/380505553349'), { phone: HIDDEN_CARD }));
});

await it('без оверлея на картці ключ на неї не заводиться', async () => {
  await assertFails(set(ref(db(CARD_CREATOR), 'searchId/380505553346/phone'), HIDDEN_CARD));
  // І оверлей одного редактора не дає права писати від імені іншого.
  await assertFails(set(ref(db(SELF_SERVE), 'searchId/380505553347/phone'), CARD));
});

// Чернетка теж мусить потрапити в `searchId`, і кладе її туди сам автор —
// одразу на збереженні (`saveCreateProfileMutation`), а не аж на публікації.
// Це єдиний індекс, у якому чернетка взагалі є: картки стрічки й вузлів анкети
// в неї немає, тож доти заведений номер не знаходив ніхто, крім самого автора
// на `/matching`, і то окремим шляхом повз індекс. Право дає рівно наявність
// власної чернетки під цим id — не рівень доступу й не `canCreateProfiles`.
describe('searchId — чернетка індексується своїм автором');

await it('автор чернетки заводить ключ на неї', async () => {
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}/draftCardId001`), {
    cardId: 'draftCardId001',
    operation: 'create',
    createdBy: ORDINARY_VIEWER,
    status: 'pendingReview',
    revision: 1,
  }));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), 'searchId/380505559911/phone'), 'draftCardId001'));
  // Та сама форма запису, якою пише сам індексатор.
  await assertSucceeds(update(ref(db(ORDINARY_VIEWER), 'searchId/380505559912'), { phone: 'draftCardId001' }));
});

await it('автор чернетки прибирає її застарілий ключ', async () => {
  const ownDraftKey = ref(db(ORDINARY_VIEWER), 'searchId/380505559915/phone');
  await assertSucceeds(set(ownDraftKey, 'draftCardId001'));
  await assertSucceeds(remove(ownDraftKey));

  const foreignKey = ref(db(ORDINARY_VIEWER), 'searchId/380505559916/phone');
  await testEnv.withSecurityRulesDisabled(context => set(
    ref(context.database(), 'searchId/380505559916/phone'),
    'draftCardId002',
  ));
  await assertFails(remove(foreignKey));
});

await it('автор чернетки згортає спільний ключ після видалення власної картки', async () => {
  const sharedKey = ref(db(ORDINARY_VIEWER), 'searchId/380505559918/phone');
  await testEnv.withSecurityRulesDisabled(context => set(
    ref(context.database(), 'searchId/380505559918/phone'),
    [HIDDEN_CARD, 'draftCardId001'],
  ));
  await assertSucceeds(set(sharedKey, HIDDEN_CARD));
});

await it('автор очищує активні чужі оверлеї чернетки, але не їхню історію', async () => {
  const overlayPath = `multiData/profileProposals/live/heads/update/draftCardId001/${CARD_CREATOR}`;
  const historyPath = 'multiData/profileProposals/live/history/update/draftCardId001/keptEntry';
  await testEnv.withSecurityRulesDisabled(async context => {
    // Базу контексту беремо один раз: повторний `context.database()` у тому
    // самому контексті падає з «Cannot call useEmulator() after instance has
    // already been initialized».
    const raw = context.database();
    await set(ref(raw, overlayPath), {
      cardUserId: 'draftCardId001',
      editorUserId: CARD_CREATOR,
      updatedAt: 1,
      fields: { phone: { added: ['380505559917'] } },
    });
    await set(ref(raw, historyPath), {
      cardUserId: 'draftCardId001',
      editorUserId: CARD_CREATOR,
      action: 'edit',
      fieldName: 'phone',
      change: { added: ['380505559917'] },
      at: 1,
    });
    await set(ref(raw, `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}/draftCardId001`), 1);
  });

  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/heads/update/draftCardId001')));
  await assertSucceeds(remove(ref(db(ORDINARY_VIEWER), overlayPath)));
  await assertSucceeds(remove(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}/draftCardId001`)));
  await assertFails(remove(ref(db(ORDINARY_VIEWER), historyPath)));
  await testEnv.withSecurityRulesDisabled(async context => {
    const history = await get(ref(context.database(), historyPath));
    if (!history.exists()) throw new Error('історію оверлея стерто');
  });
});

await it('автор прийнятої чернетки не стирає оверлеї та searchId готової анкети', async () => {
  const acceptedCardId = 'acceptedDraftCard01';
  const overlayPath = `multiData/profileProposals/live/heads/update/${acceptedCardId}/${CARD_CREATOR}`;
  const indexPath = `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}/${acceptedCardId}`;
  const searchPath = 'searchId/380505559919/phone';
  await testEnv.withSecurityRulesDisabled(async context => {
    const raw = context.database();
    await set(ref(raw, `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}/${acceptedCardId}`), {
      cardId: acceptedCardId,
      operation: 'create',
      createdBy: ORDINARY_VIEWER,
      status: 'accepted',
      revision: 2,
    });
    await set(ref(raw, overlayPath), {
      cardUserId: acceptedCardId,
      editorUserId: CARD_CREATOR,
      updatedAt: 1,
      fields: { phone: { added: ['380505559919'] } },
    });
    await set(ref(raw, indexPath), 1);
    await set(ref(raw, searchPath), acceptedCardId);
  });

  await assertFails(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/update/${acceptedCardId}`)));
  await assertFails(remove(ref(db(ORDINARY_VIEWER), overlayPath)));
  await assertFails(remove(ref(db(ORDINARY_VIEWER), indexPath)));
  await assertFails(remove(ref(db(ORDINARY_VIEWER), searchPath)));
});

await it('без власної чернетки під цим id ключ на неї не заводиться', async () => {
  // Чужа чернетка: вона є, але лежить не в гілці цього читача.
  await testEnv.withSecurityRulesDisabled(context => set(
    ref(context.database(), `multiData/profileProposals/live/heads/create/${CARD_CREATOR}/draftCardId002`),
    { cardId: 'draftCardId002', operation: 'create', createdBy: CARD_CREATOR, status: 'pendingReview', revision: 1 },
  ));
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'searchId/380505559913/phone'), 'draftCardId002'));
  // І чернетки під таким id немає взагалі.
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'searchId/380505559914/phone'), 'draftCardId003'));
});

// Знайдена чернетка мусить відкритись не лише авторові.
//
// Шлях до чернетки починається з автора (`profileMutations/{автор}/{картка}`),
// а пошук дає з `searchId` самий лише id картки. Доти прочитати знайдену чужу
// чернетку можна було єдиним способом — узяти вузол цілком, тобто службовим
// читанням «хто що завів по всій базі». Звичайному читачеві пошук за точним
// номером відповідав «немає такої» і пропонував завести картку, яку база тут
// же відхиляла з `DUPLICATE_PROFILE`.
//
// Тому автора називає окрема мапа, і форма в неї та сама, що й у заявок на
// унікальність: ключ відкритий кожному авторизованому, перелік — службовий.
describe('profileMutationOwners — хто завів знайдену картку');

await it('автор називає себе, а чужу картку — ні', async () => {
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}/ownedCardId01`), {
    cardId: 'ownedCardId01',
    operation: 'create',
    createdBy: ORDINARY_VIEWER,
    status: 'pendingReview',
    revision: 1,
  }));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/owners/ownedCardId01'), ORDINARY_VIEWER));
  // Чернетки під цим id у нього немає — отже, і автором він не є.
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/owners/foreignCardId01'), ORDINARY_VIEWER));
  // І чужим автором назватись не можна: інакше будь-хто перенаправив би
  // читача чужої картки у власну гілку.
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'multiData/profileProposals/live/owners/ownedCardId01'), CARD_CREATOR));
});

await it('ключ читає кожен авторизований, а перелік — ні', async () => {
  await assertSucceeds(get(ref(db(OUTSIDER), 'multiData/profileProposals/live/owners/ownedCardId01')));
  // Перелік — це «всі id чернеток у базі», тобто те саме службове читання.
  await assertFails(get(ref(db(OUTSIDER), 'multiData/profileProposals/live/owners')));
});

await it('повний запис чужої чернетки закритий навіть за точною адресою', async () => {
  await testEnv.withSecurityRulesDisabled(context => set(
    ref(context.database(), `multiData/profileProposals/live/heads/create/${CARD_CREATOR}/foundCardId01`),
    { cardId: 'foundCardId01', operation: 'create', createdBy: CARD_CREATOR, status: 'pendingReview', revision: 1 },
  ));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${CARD_CREATOR}/foundCardId01`)));
  // Стороннім видно лише картку чернетки (`live/cards`).
  await assertFails(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/create/${CARD_CREATOR}`)));
});

describe('пропозиції — адресний доступ, права автора й розгляд');

const proposalInspector = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';
const proposalOverlay = (cardUserId, editorUserId = ORDINARY_VIEWER) => ({
  cardUserId, editorUserId, updatedAt: 1764000000000,
  fields: { phone: { added: ['380509770001'] } },
  proposal: { id: 'overlay-1', revision: 1, createdAt: 1, originalValues: '{}', replacements: '{}' },
});

await it('власні чернетки доступні всім звичайним ролям та інспектору', async () => {
  const roles = [
    [SELF_SERVE, 'ed'], [ORDINARY_VIEWER, 'ag'],
    ['proposalSurrogateUid01', 'sm'], ['proposalParentUid0001', 'ip'],
    [proposalInspector, 'ag'],
  ];
  await testEnv.withSecurityRulesDisabled(async context => {
    const raw = context.database();
    await Promise.all(roles.slice(2, 4).map(([uid, role]) => set(ref(raw, `matchingCards/${uid}`), { role })));
  });
  for (const [uid, role] of roles) {
    const cardId = `proposalRole_${uid}`;
    const path = `multiData/profileProposals/live/heads/create/${uid}/${cardId}`;
    const record = {
      cardId, operation: 'create', createdBy: uid, status: 'pendingReview', revision: 1,
      data: { userId: cardId, userRole: role, name: 'Чернетка' },
    };
    await assertSucceeds(set(ref(db(uid), path), record));
    await assertSucceeds(get(ref(db(uid), path)));
    await assertSucceeds(update(ref(db(uid), path), { revision: 2, 'data/name': 'Виправлена чернетка' }));
    await assertFails(update(ref(db(OUTSIDER), path), { revision: 3, 'data/name': 'Чужий запис' }));
    await assertFails(get(ref(testEnv.unauthenticatedContext().database(), path)));
    await assertSucceeds(remove(ref(db(uid), path)));
  }
});

await it('пошук знаходить автора чужої активної чернетки, але не повернутої, прийнятої чи архівної, а запис закрито', async () => {
  const cardId = 'proposalPointAccess01';
  const { path, pending, publishing } = makePublicationFixture(cardId);
  const pointer = `multiData/profileProposals/live/owners/${cardId}`;
  const viewer = db(OUTSIDER);
  const author = db(ORDINARY_VIEWER);
  const ownerData = { ...pending, data: { userId: cardId, phone: '380509770002' } };

  await assertSucceeds(set(ref(author, path), ownerData));
  await assertSucceeds(set(ref(author, pointer), ORDINARY_VIEWER));
  await assertSucceeds(set(ref(author, 'searchId/380509770002/phone'), cardId));
  await assertSucceeds(get(ref(viewer, 'searchId/380509770002')));
  await assertSucceeds(get(ref(viewer, pointer)));
  await assertFails(get(ref(viewer, path)));
  await assertFails(get(ref(viewer, `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}`)));
  await assertFails(get(ref(viewer, 'multiData/profileProposals/live/owners')));
  await assertSucceeds(set(ref(db(SUPERADMIN), path), { ...publishing, data: ownerData.data }));
  await assertFails(get(ref(viewer, path)));
  await assertSucceeds(get(ref(viewer, pointer)));

  for (const status of ['private', 'accepted', 'archived']) {
    await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), path), { ...ownerData, status }));
    await assertFails(get(ref(viewer, path)));
    await assertFails(get(ref(viewer, pointer)));
    await assertSucceeds(get(ref(author, path)));
    await assertSucceeds(get(ref(author, pointer)));
    await assertSucceeds(get(ref(db(proposalInspector), path)));
    await assertSucceeds(get(ref(db(SUPERADMIN), pointer)));
  }
});

await it('чернетка зі старим статусом не відкриває дані прихованої канонічної анкети', async () => {
  const { path, pending } = makePublicationFixture(HIDDEN_CARD);
  const pointer = `multiData/profileProposals/live/owners/${HIDDEN_CARD}`;
  await testEnv.withSecurityRulesDisabled(async context => {
    const raw = context.database();
    await set(ref(raw, path), { ...pending, data: { phone: '380509770003' } });
    await set(ref(raw, pointer), ORDINARY_VIEWER);
  });
  await assertFails(get(ref(db(OUTSIDER), path)));
  await assertFails(get(ref(db(OUTSIDER), pointer)));
  await assertFails(get(ref(db(OUTSIDER), `profileContacts/${HIDDEN_CARD}`)));
  await assertSucceeds(get(ref(db(proposalInspector), path)));
});

await it('чернетка не підміняє автора, ревізію, id анкети чи права доступу', async () => {
  const { path, pending } = makePublicationFixture('proposalOwnedCreate01');
  const author = db(ORDINARY_VIEWER);
  const draft = ref(author, path);
  await assertFails(set(draft, { ...pending, createdBy: OUTSIDER }));
  await assertFails(set(draft, { ...pending, revision: 2 }));
  await assertFails(set(draft, { ...pending, data: { userId: CARD } }));
  await assertFails(set(draft, { ...pending, data: { screenAccess: 'flow' } }));
  await assertSucceeds(set(draft, { ...pending, data: { userId: pending.cardId, userRole: 'ed' } }));
  await assertFails(update(draft, { 'data/name': 'без нової ревізії' }));
  await assertFails(update(draft, { revision: 2, 'data/multiDataSourceUserIds': { [SUPERADMIN]: true } }));
  await assertFails(update(draft, { revision: 2, 'data/publish': true }));
  await assertSucceeds(update(draft, { revision: 2, 'data/name': 'Власне редагування' }));
  await assertFails(set(ref(author, `multiData/profileProposals/live/heads/create/${ORDINARY_VIEWER}/${CARD}`), {
    ...pending, cardId: CARD,
  }));
});

await it('інший автор не може зайняти вже зарезервований id чернетки', async () => {
  const cardId = 'proposalReservedId01';
  const { path, pending } = makePublicationFixture(cardId);
  const pointer = `multiData/profileProposals/live/owners/${cardId}`;
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), path), pending));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), pointer), ORDINARY_VIEWER));
  await assertFails(set(ref(db(OUTSIDER), `multiData/profileProposals/live/heads/create/${OUTSIDER}/${cardId}`), {
    ...pending, createdBy: OUTSIDER,
  }));
  await assertFails(set(ref(db(OUTSIDER), pointer), OUTSIDER));
  await assertFails(set(ref(db(OUTSIDER), 'multiData/profileProposals/live/identityClaims/phone_380509770004'), cardId));
  await assertFails(set(ref(db(OUTSIDER), 'multiData/profileProposals/live/identityClaims/phone_380509770004'), CARD));
  await assertFails(set(ref(db(OUTSIDER), 'multiData/profileProposals/live/identityClaims/phone_380509770004'), { cardId }));
});

await it('доповнення не створює канонічні поля, не змінює автора й не присвоює статус рішення', async () => {
  const dbAuthor = db(SELF_SERVE);
  const path = `multiData/profileProposals/live/heads/update/${CARD}/${SELF_SERVE}`;
  const layer = ref(dbAuthor, path);
  const record = proposalOverlay(CARD, SELF_SERVE);
  const proposal = { id: 'managed-proposal', revision: 1, createdAt: 1, originalValues: '{}', replacements: '{}' };
  await assertFails(set(layer, { ...record, editorUserId: OUTSIDER }));
  await assertFails(set(layer, { ...record, cardUserId: HIDDEN_CARD }));
  await assertFails(set(layer, { ...record, adminOnly: true }));
  await assertFails(set(layer, { ...record, proposal: { ...proposal, status: 'accepted' } }));
  await assertFails(set(layer, { ...record, proposal: { ...proposal, approvedBy: SELF_SERVE } }));
  await assertFails(set(layer, { ...record, proposal: { ...proposal, createdBy: OUTSIDER } }));
  await assertFails(set(layer, { ...record, fields: { screenAccess: { to: 'flow' } } }));
  await assertFails(set(layer, { ...record, fields: { feedDate: { to: '2026-08-25' } } }));
  await assertFails(update(ref(dbAuthor), { [path]: record, [`profileContacts/${CARD}/phone`]: '380509770001' }));
  await assertSucceeds(set(layer, { ...record, proposal }));
  await assertSucceeds(get(layer));
  await assertFails(update(layer, { 'fields/phone': { added: ['380509770005'] } }));
  await assertFails(set(layer, record));
  await assertSucceeds(update(layer, {
    'proposal/revision': 2, 'fields/phone': { added: ['380509770005'] },
  }));
  await assertFails(remove(ref(db(OUTSIDER), path)));
  await assertSucceeds(remove(layer));
});

await it('пропозиція посилається на наявну картку або активну чернетку, а не на вигадану ціль', async () => {
  const viewer = db(OUTSIDER);
  const cardId = 'proposalLinkedDraft01';
  const { path, pending } = makePublicationFixture(cardId);
  const linked = ref(viewer, `multiData/profileProposals/live/heads/update/${cardId}/${OUTSIDER}`);
  const record = proposalOverlay(cardId, OUTSIDER);
  await assertFails(set(linked, record));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), path), pending));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/owners/${cardId}`), ORDINARY_VIEWER));
  await assertSucceeds(set(linked, record));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/update/${cardId}`)));
  await assertSucceeds(update(ref(db(SUPERADMIN), path), { status: 'private', revision: 2 }));
  await assertFails(update(linked, { updatedAt: 1764000000001 }));
  await assertSucceeds(remove(linked));
});

await it('поза стрічкою доповнення не відкриває приватні вузли та поважає аудиторію вподобаних', async () => {
  const cardId = 'proposalLikedViewCard01';
  await testEnv.withSecurityRulesDisabled(async context => {
    const raw = context.database();
    await set(ref(raw, `matchingCards/${cardId}`), { name: 'Прихована', feedDate: false, audience: 'liked' });
    await set(ref(raw, `profileContacts/${cardId}`), { phone: '380509770006' });
    await set(ref(raw, `multiData/favorites/${cardId}/${SELF_SERVE}`), true);
  });
  await assertFails(set(ref(db(OUTSIDER), `multiData/profileProposals/live/heads/update/${cardId}/${OUTSIDER}`), proposalOverlay(cardId, OUTSIDER)));
  await assertFails(get(ref(db(OUTSIDER), `profileContacts/${cardId}`)));
  await assertSucceeds(set(ref(db(SELF_SERVE), `multiData/profileProposals/live/heads/update/${cardId}/${SELF_SERVE}`), proposalOverlay(cardId, SELF_SERVE)));
  await assertSucceeds(get(ref(db(SELF_SERVE), `profileContacts/${cardId}`)));
  await assertSucceeds(set(ref(db(OUTSIDER), `multiData/profileProposals/live/heads/update/${HIDDEN_CARD}/${OUTSIDER}`), proposalOverlay(HIDDEN_CARD, OUTSIDER)));
  await assertFails(get(ref(db(OUTSIDER), `profileContacts/${HIDDEN_CARD}`)));
});

await it('автор індексує тільки відповідне поле пропозиції та веде свій перелік', async () => {
  const author = db(OUTSIDER);
  const pointer = ref(author, `multiData/profileProposals/live/targetsByEditor/${OUTSIDER}/${CARD}`);
  await assertFails(set(pointer, 1));
  await assertSucceeds(set(ref(author, `multiData/profileProposals/live/heads/update/${CARD}/${OUTSIDER}`), proposalOverlay(CARD, OUTSIDER)));
  await assertSucceeds(set(pointer, 1));
  await assertSucceeds(set(ref(author, 'searchId/380509770001/phone'), CARD));
  await assertFails(set(ref(author, 'searchId/380509770001/telegram'), CARD));
  await assertFails(get(ref(author, 'searchId')));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `multiData/profileProposals/live/heads/update/${CARD}/${OUTSIDER}`)));
});

await it('звичайний автор пише лише власну історію редагування пропозиції', async () => {
  const { path, pending } = makePublicationFixture('proposalHistoryDraft01');
  const entry = {
    cardId: pending.cardId, operation: 'create', actorUid: ORDINARY_VIEWER, editorUserId: ORDINARY_VIEWER,
    action: 'edit', fieldName: 'name', change: { from: '', to: 'Ім’я' }, at: 1, revision: 1,
  };
  const history = `multiData/profileProposals/live/history/create/${pending.cardId}`;
  await assertFails(set(ref(db(ORDINARY_VIEWER), `${history}/before`), entry));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), path), pending));
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), `${history}/own`), entry));
  await assertFails(set(ref(db(ORDINARY_VIEWER), `${history}/newer`), { ...entry, revision: 2 }));
  await assertFails(set(ref(db(OUTSIDER), `${history}/foreign`), { ...entry, actorUid: OUTSIDER, editorUserId: OUTSIDER }));
  await assertFails(get(ref(db(ORDINARY_VIEWER), history)));
  await assertSucceeds(get(ref(db(proposalInspector), history)));

  const overlayHistory = `multiData/profileProposals/live/history/update/${CARD}`;
  const layerEntry = {
    cardUserId: CARD, cardId: CARD, operation: 'update', editorUserId: OUTSIDER, actorUid: OUTSIDER, action: 'edit',
    fieldName: 'phone', change: { added: ['380509770001'] }, at: 1,
  };
  await assertSucceeds(set(ref(db(OUTSIDER), `${overlayHistory}/ownProposal`), layerEntry));
  await assertFails(set(ref(db(OUTSIDER), `${overlayHistory}/fakeDecision`), { ...layerEntry, action: 'accept' }));
  await assertFails(set(ref(db(OUTSIDER), `${overlayHistory}/fakeActor`), { ...layerEntry, actorUid: SUPERADMIN }));
  await assertFails(get(ref(db(OUTSIDER), overlayHistory)));
});

await it('адмін дописує пари за старі чернетки', async () => {
  // Перебудова індексу (`backfillProfileDraftOwners`) пише одним `update` і
  // називає чужих авторів — чернеток, заведених до появи мапи.
  await assertSucceeds(update(ref(db(SUPERADMIN), 'multiData/profileProposals/live/owners'), {
    foundCardId01: CARD_CREATOR,
  }));
});

// Перелік власних доповнень (`multiData/profileProposals/live/targetsByEditor/{редактор}`) — це
// відповідь на питання «у яких картках лежить мій шар». Стрічка ставить його
// раз на таб замість читання оверлея на кожен свій рядок, тож вузол мусить
// читатись самим редактором — і тільки ним: список карток, які людина
// доповнювала, розповідає, кого вона шукала.
describe('editsByEditor — власний перелік доповнених карток');

await it('редактор веде власний перелік і читає його', async () => {
  await assertSucceeds(update(ref(db(CARD_CREATOR), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}`), { [CARD]: 1 }));
  await assertSucceeds(get(ref(db(CARD_CREATOR), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}`)));
  // Знімається позначка тим самим правом: оверлей прибрали — картка йде з
  // переліку, інакше стрічка читала б вузол, якого вже немає.
  await assertSucceeds(remove(ref(db(CARD_CREATOR), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}/${CARD}`)));
});

await it('чужого переліку не читає й не пише', async () => {
  await assertFails(get(ref(db(SELF_SERVE), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}`)));
  await assertFails(update(ref(db(SELF_SERVE), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}`), { [CARD]: 1 }));
  await assertFails(get(ref(db(MATCHING_EDITOR), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}`)));
});

await it('у переліку лежить сама лише мітка часу', async () => {
  // Вміст шару читається з `multiData/profileProposals/live/heads/update`, а тут стоять самі id: інакше
  // перелік застаріває окремо від оверлея й показує в стрічці те, чого в
  // ньому вже немає.
  await assertFails(set(ref(db(CARD_CREATOR), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}/${CARD}`), { phone: '380501112233' }));
  await assertSucceeds(set(ref(db(CARD_CREATOR), `multiData/profileProposals/live/targetsByEditor/${CARD_CREATOR}/${CARD}`), 1764000000000));
});

describe('searchId — точковий резолв усім, перелік індексу тільки адміну');

await it('будь-хто авторизований читає один ключ індексу', async () => {
  // На цьому тримається і пошук, і стрілка «відкрити запис searchId» у формі:
  // ключ будується з самого значення, тож перелік вузла для цього не потрібен.
  await assertSucceeds(get(ref(db(SELF_SERVE), 'searchId/380671112233')));
  await assertSucceeds(get(ref(db(MATCHING_EDITOR), 'searchId/380671112233')));
  // Одним читанням приходять усі поля цього значення — саме тому пошук і
  // коштує один запит, а не по запиту на поле.
  await assertSucceeds(get(ref(db(MATCHING_EDITOR), 'searchId/380671112233/phone')));
});

await it('перелічити індекс цілим вузлом може тільки суперадмін', async () => {
  // Індекс називає чужі контакти, тож його перелік — це та сама чутливість,
  // що й `profileContacts`, і та сама аудиторія.
  await assertFails(get(ref(db(SELF_SERVE), 'searchId')));
  await assertFails(get(ref(db(MATCHING_EDITOR), 'searchId')));
  await assertSucceeds(get(ref(db(SUPERADMIN), 'searchId')));
});

await it('сканування по префіксу ключа доступне адміну — і тільки йому', async () => {
  // Це запит, яким пошук розширює точний збіг по префіксу ключа. Стрілка
  // в анкеті сканування не робить — вона читає готовий ключ, тож працює
  // і без цього права.
  const scan = uid => query(
    ref(db(uid), 'searchId'),
    orderByKey(),
    startAt('3805'),
    endAt('3805\uf8ff'),
  );

  await assertFails(get(scan(MATCHING_EDITOR)));
  await assertSucceeds(get(scan(SUPERADMIN)));
});

await it('не може підмінити чужу картку', () =>
  assertFails(set(ref(db(SELF_SERVE), `matchingCards/${CARD}/feedDate`), '2026-08-26')));

// Це і є перевірка на життя без `/users`: анкета, яка існує лише в нових
// вузлах, мусить мати право на картку. Стара умова питала саме legacy — тож
// після зникнення колекції жодна картка не записалась би взагалі, і стрічка
// перестала б оновлюватись з першого ж збереження.
await it('картка законна, коли анкета живе лише в нових вузлах', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}/createdAt2`), '2026-08-27'));
  await assertSucceeds(set(ref(db(SELF_SERVE), `matchingCards/${SELF_SERVE}/feedDate`), '2026-08-27'));
});

await it('картка без анкети де-небудь лишається неможливою', () =>
  // Привид у вузлі стрічки — це картка, за якою нічого немає: вона показується,
  // відкрити її нема куди.
  assertFails(set(ref(db(SUPERADMIN), 'matchingCards/nobodyAtAllUid00000000/name'), 'Привид')));

await it('відгук користувача видно всім авторизованим', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `comments/${CARD}/c1`), {
    text: 'відгук', authorId: SELF_SERVE, createdAt: 1, visibility: 'public',
  }));
  await assertSucceeds(get(ref(db(OUTSIDER), `comments/${CARD}`)));
  await assertSucceeds(get(ref(db(MATCHING_VIEWER), `comments/${CARD}`)));
});

await it('чужий відгук підмінити не можна', () =>
  assertFails(set(ref(db(OUTSIDER), `comments/${CARD}/c1`), {
    text: 'підміна', authorId: OUTSIDER, createdAt: 2, visibility: 'public',
  })));

// Публічний запис про третю особу мусить мати кому зняти: інакше єдиний спосіб
// прибрати наклеп — писати розробникам.
await it('стороння людина чужий відгук не знімає', () =>
  assertFails(remove(ref(db(OUTSIDER), `comments/${CARD}/c1`))));

await it('адмін правит текст чужого відгуку, не чіпаючи авторства', async () => {
  await assertSucceeds(update(ref(db(SUPERADMIN), `comments/${CARD}/c1`), {
    text: 'відредаговано адміном', updatedAt: 3,
  }));
  await assertFails(update(ref(db(SUPERADMIN), `comments/${CARD}/c1`), {
    authorId: SUPERADMIN,
  }));
});

await it('адмін знімає чужий відгук', () =>
  assertSucceeds(remove(ref(db(SUPERADMIN), `comments/${CARD}/c1`))));

await it('автор знімає власний відгук', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `comments/${CARD}/c2`), {
    text: 'передумала', authorId: SELF_SERVE, createdAt: 4, visibility: 'public',
  }));
  await assertSucceeds(remove(ref(db(SELF_SERVE), `comments/${CARD}/c2`)));
});

// Відгуки, зібрані до появи застосунку, писали люди без акаунта: справжнього
// `authorId` у них немає, і підписати їх адміном, який запускає перенос, — це
// приписати йому чужі слова. Тому адмін (і тільки він) заводить запис із
// синтетичним автором; звичайний читач так само лишається здатним підписати
// лише себе.
await it('адмін заводить відгук від імені автора без акаунта', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `comments/${CARD}/legacy1`), {
    text: 'відгук з таблиці', authorId: 'legacy-tg-abc123', authorName: 'Деліверінг дрімз',
    createdAt: 5, visibility: 'public',
  })));

await it('звичайний користувач синтетичного автора не вигадує', () =>
  assertFails(set(ref(db(SELF_SERVE), `comments/${CARD}/legacy2`), {
    text: 'не мій відгук', authorId: 'legacy-tg-abc123', createdAt: 6, visibility: 'public',
  })));

// Право створити запис із чужим авторством не робить авторство змінюваним:
// перенос лише заводить запис, переписати автора не може навіть адмін.
await it('перенесений відгук не змінює автора й після переносу', async () => {
  await assertSucceeds(update(ref(db(SUPERADMIN), `comments/${CARD}/legacy1`), {
    text: 'відгук з таблиці, вичитаний', updatedAt: 7,
  }));
  await assertFails(update(ref(db(SUPERADMIN), `comments/${CARD}/legacy1`), {
    authorId: SUPERADMIN,
  }));
  await assertSucceeds(remove(ref(db(SUPERADMIN), `comments/${CARD}/legacy1`)));
});

// 2000 знаків — межа для того, хто пише коментар зараз. Перенесений відгук
// нового тексту не пише, а рятує вже написаний: довгий опис випадку, який
// агенція вела місяцями. Обрізати його — загубити частину відгуку, розрізати
// надвоє — вдати, що авторка писала двічі. Тому довший текст приймається, але
// лише від адміна, і лише до другої межі.
await it('адмін переносить відгук, довший за межу звичайного коментаря', () =>
  assertSucceeds(set(ref(db(SUPERADMIN), `comments/${CARD}/legacyLong`), {
    text: 'я'.repeat(2500), authorId: 'legacy-author-abc123', createdAt: 8, visibility: 'public',
  })));

await it('звичайний користувач довшого за 2000 не пише', () =>
  assertFails(set(ref(db(SELF_SERVE), `comments/${CARD}/tooLong`), {
    text: 'я'.repeat(2500), authorId: SELF_SERVE, createdAt: 9, visibility: 'public',
  })));

await it('друга межа теж межа — навіть адміну', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `comments/${CARD}/wayTooLong`), {
    text: 'я'.repeat(10001), authorId: 'legacy-author-abc123', createdAt: 10, visibility: 'public',
  }));
  await assertSucceeds(remove(ref(db(SUPERADMIN), `comments/${CARD}/legacyLong`)));
});

// Версія позначок власника (`multiData/ownerMarksAt/{власник}/{вид}`) —
// її пише лише тригер функцій (Admin SDK), а читає те саме коло, що й самі
// памʼятки: власник, адміни, інспектор. Клієнт не може ні записати її (тоді
// чужий пристрій вважав би свій кеш чинним), ні прочитати чужу.
await it('версію позначок власника читає власник, але не пише ніхто з клієнтів', async () => {
  await assertSucceeds(get(ref(db(PROFILE_OWNER), `multiData/ownerMarksAt/${PROFILE_OWNER}`)));
  await assertSucceeds(get(ref(db(SUPERADMIN), `multiData/ownerMarksAt/${PROFILE_OWNER}`)));
  await assertFails(get(ref(db(OUTSIDER), `multiData/ownerMarksAt/${PROFILE_OWNER}`)));
  await assertFails(set(ref(db(PROFILE_OWNER), `multiData/ownerMarksAt/${PROFILE_OWNER}/comments`), Date.now()));
  await assertFails(set(ref(db(SUPERADMIN), `multiData/ownerMarksAt/${PROFILE_OWNER}/comments`), Date.now()));
});

// Версія переліку «лише для вподобаних» — окремо й лише для самої читачки:
// спільний власник не мусить дізнаватись, коли когось із його кола вподобали.
await it('версію «лише для вподобаних» читає лише сама читачка й адмін', async () => {
  await assertSucceeds(get(ref(db(PROFILE_OWNER), `multiData/likedAudienceAt/${PROFILE_OWNER}`)));
  await assertSucceeds(get(ref(db(SUPERADMIN), `multiData/likedAudienceAt/${PROFILE_OWNER}`)));
  await assertFails(get(ref(db(OUTSIDER), `multiData/likedAudienceAt/${PROFILE_OWNER}`)));
  await assertFails(set(ref(db(PROFILE_OWNER), `multiData/likedAudienceAt/${PROFILE_OWNER}`), Date.now()));
});

// Перший відгук під карткою пишеться одним `update` разом із прапорцем
// `reviewsAt` — мітка зміни відгуків, яку ставить тригер функцій; поле
// картки, тож правило `$other: false` мусить його знати, інакше перебудова
// картки з перенесеною міткою відлітала б цілком.
await it('картка приймає мітку зміни відгуків reviewsAt (число)', async () => {
  await assertSucceeds(update(ref(db(SUPERADMIN)), { [`matchingCards/${CARD}/reviewsAt`]: Date.now() }));
  await assertFails(update(ref(db(SUPERADMIN)), { [`matchingCards/${CARD}/reviewsAt`]: 'x' }));
});

// `hasPublicReview` (`addPublicProfileComment*`). `root` у правилах — це база
// ДО запису, тож умова «прапорець дорівнює наявності відгуків» мусить питати
// стан після запису, інакше перший же відгук під карткою без відгуків
// відлітає з PERMISSION_DENIED — так ламався перенос відгуків між дублікатами.
await it('перший відгук під карткою пишеться разом із прапорцем', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `comments/${CARD}`), null));
  await assertSucceeds(update(ref(db(SUPERADMIN)), {
    [`comments/${CARD}/first`]: {
      text: 'перший відгук', authorId: 'legacy-author-abc123', authorName: '',
      createdAt: 11, updatedAt: null, visibility: 'public',
    },
    [`matchingCards/${CARD}/hasPublicReview`]: true,
  }));
  await assertSucceeds(update(ref(db(SELF_SERVE)), {
    [`comments/${CARD}/second`]: {
      text: 'другий', authorId: SELF_SERVE, createdAt: 12, visibility: 'public',
    },
    [`matchingCards/${CARD}/hasPublicReview`]: true,
  }));
  // Прапорець і далі не бреше: зняти останній відгук, лишивши `true`, не можна.
  await assertSucceeds(remove(ref(db(SUPERADMIN), `comments/${CARD}/second`)));
  await assertFails(update(ref(db(SUPERADMIN)), {
    [`comments/${CARD}/first`]: null,
    [`matchingCards/${CARD}/hasPublicReview`]: true,
  }));
  await assertSucceeds(update(ref(db(SUPERADMIN)), {
    [`comments/${CARD}/first`]: null,
    [`matchingCards/${CARD}/hasPublicReview`]: false,
  }));
  await assertFails(set(ref(db(OUTSIDER), `matchingCards/${CARD}/hasPublicReview`), true));
});

describe('історія пошуку — один ряд на запит');

await it('власниця пише запит із ключем від тексту', () =>
  assertSucceeds(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/армандо`), {
    query: 'Армандо', createdAt: 1, updatedAt: 2, count: 3,
  })));

await it('стара форма — просто рядок — лишається дійсною', () =>
  assertSucceeds(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/марія`), 'Марія')));

await it('зайве поле в ряді історії не проходить', () =>
  assertFails(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/оксана`), {
    query: 'Оксана', updatedAt: 2, ownerNote: 'зайве',
  })));

// Аналітика пошуку (етап 4 «пошук розуміє намір»): кейс 14.11 лишив у ряду
// самі «Сурогатна мати» й `count: 1`, і причину відходу доводилось гадати.
await it('ряд історії несе намір, вибір на картці й кількість показаних карток', () =>
  assertSucceeds(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/сурогатна мати`), {
    query: 'Сурогатна мати', updatedAt: 2, count: 1, intent: 'sm', intentChoice: 'find', resultsCount: 0,
  })));

await it('наслідок пошуку дописується в наявний ряд окремим update', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/сурмама`), {
    query: 'сурмама', updatedAt: 2, count: 1,
  }));
  await assertSucceeds(update(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/сурмама`), {
    resultsCount: 9, intentChoice: 'name',
  }));
});

await it('невідомий намір, вибір чи відʼємна кількість не проходять', async () => {
  await assertFails(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/а`), {
    query: 'а', updatedAt: 2, intent: 'xx',
  }));
  await assertFails(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/б`), {
    query: 'б', updatedAt: 2, intentChoice: 'maybe',
  }));
  await assertFails(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/в`), {
    query: 'в', updatedAt: 2, resultsCount: -1,
  }));
  await assertFails(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/г`), {
    query: 'г', updatedAt: 2, resultsCount: '5',
  }));
});

await it('наслідок без ряду (немає тексту запиту) не проходить', () =>
  assertFails(update(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/нема`), {
    resultsCount: 3,
  })));

await it('ряд без тексту запиту не проходить', () =>
  assertFails(set(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}/пусто`), {
    updatedAt: 2, count: 1,
  })));

await it('чужу історію пошуку сторонній не пише і не читає', async () => {
  await assertFails(set(ref(db(OUTSIDER), `multiData/searchQueries/${SELF_SERVE}/чуже`), {
    query: 'чуже', updatedAt: 2,
  }));
  await assertFails(get(ref(db(OUTSIDER), `multiData/searchQueries/${SELF_SERVE}`)));
});

// Вузол цілком — це питання «хто що шукав», і ставить його адмінка: за
// відповіддю вона малює картки тих, хто шукав, разом з їхніми запитами. Читання
// це службове, тож воно адмінське: історія запитів каже, кого людина шукала.
await it('вузол історії цілком читає лише адмін', async () => {
  await assertSucceeds(get(ref(db(SUPERADMIN), 'multiData/searchQueries')));
  await assertFails(get(ref(db(SELF_SERVE), 'multiData/searchQueries')));
  await assertFails(get(ref(db(MATCHING_VIEWER), 'multiData/searchQueries')));
  // Власну гілку власник читає, як і читав.
  await assertSucceeds(get(ref(db(SELF_SERVE), `multiData/searchQueries/${SELF_SERVE}`)));
});

/*
 * Поза стрічкою звичайний користувач бачить рівно картку.
 *
 * Аудиторія матчингу — це не тільки адміністратори: акаунт, заведений з екрана
 * входу як агенція, теж має роль, відмінну від `ed`, і саме за нею правила
 * відкривали йому і `profileDetails`, і `profileContacts` — на будь-яку анкету,
 * хоч і на ту, якої в стрічці немає. Тобто анкету, знайдену за точним
 * контактом, він бачив цілком: прізвище, деталі й контакти, попри те що показу
 * їй ніхто не давав.
 *
 * Межу проводить той самий ключ, що й для самої стрічки: є `feedDate` — анкета
 * показана, і будь-який авторизований читач бачить її як завжди; немає —
 * максимум, який лишається такому читачеві, це проєкція `matchingCards`.
 * Службовий доступ (`accessLevel` з `matching`), власниця анкети й суперадміни
 * від цієї межі не залежать: вони й ведуть анкети до публікації.
 *
 * Про читача правила не питають нічого, крім того, що він авторизований, — і це
 * навмисно. Умова «роль, відмінна від `ed`» тут була, і саме вона показувала
 * донорці картки агенцій без прізвища й контактів: код, який складає анкету,
 * її не повторював, а відмову ковтав мовчки.
 */
describe('звичайний користувач і прихована анкета');

await it('показану анкету читає як завжди — і деталі, і контакти', async () => {
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `matchingCards/${CARD}`)));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `profileDetails/${CARD}`)));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `profileContacts/${CARD}`)));
});

await it('на прихованій анкеті не отримує ані деталей, ані контактів', async () => {
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
});

// Акаунт, чия анкета цілком переїхала у вузли, читає межу так само, як будь-хто
// інший: у ній більше немає жодного питання про читача, крім «чи він
// авторизований».
await it('акаунт без legacy-тіла читає показану анкету', async () => {
  await assertSucceeds(get(ref(db(NODE_ROLE_VIEWER), `profileDetails/${CARD}`)));
  await assertSucceeds(get(ref(db(NODE_ROLE_VIEWER), `profileContacts/${CARD}`)));
});

await it('акаунт без legacy-тіла не відкриває анкету поза стрічкою', async () => {
  await assertFails(get(ref(db(NODE_ROLE_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(NODE_ROLE_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
});

// Роль читача межу більше не проводить — ані з картки, ані з legacy.
//
// Умова «роль, відмінна від `ed`» лишалась тут з часів, коли матчинг був
// інструментом самих агенцій. Відтоді стрічка відкрилась усім
// («Open published matching feed to all users»), а код, який складає анкету
// (`profileVisibilityScope.js`), питання про роль так і не навчився ставити.
// Через це донорка бачила показану анкету агенції без прізвища й контактів:
// правила відмовляли, `readProfileNodePart` навмисно ковтав відмову, і назовні
// це виглядало як порожня картка. Тепер обидві межі кажуть одне й те саме, і
// каже це `feedDate` анкети, яку читають.
await it('роль ed у картці показану анкету не закриває', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${NODE_ROLE_VIEWER}/role`), 'ed'));
  await assertSucceeds(get(ref(db(NODE_ROLE_VIEWER), `profileDetails/${CARD}`)));
  await assertSucceeds(get(ref(db(NODE_ROLE_VIEWER), `profileContacts/${CARD}`)));
  // Прихована лишається прихованою — межа стоїть на ній, а не на читачеві.
  await assertFails(get(ref(db(NODE_ROLE_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${NODE_ROLE_VIEWER}/role`), 'ag'));
});

// Читач без ролі — так само не привід відмовляти в показаній анкеті.
await it('читач без ролі показану анкету бачить', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${NODE_ROLE_VIEWER}/role`), null));
  await assertSucceeds(get(ref(db(NODE_ROLE_VIEWER), `profileDetails/${CARD}`)));
  await assertSucceeds(get(ref(db(NODE_ROLE_VIEWER), `profileContacts/${CARD}`)));
  await assertFails(get(ref(db(NODE_ROLE_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${NODE_ROLE_VIEWER}/role`), 'ag'));
});

// Кореневе читання `matchingCards` (сторінки стрічки з курсором, пошук за
// іменем) дає роль читача, відмінна від `ed`. Картка з кількома ролями несе її
// масивом (`['ed', 'ag']`), а сховану роль не несе зовсім, тож правило питає і
// елементи масиву, і `profileDetails/{uid}/hiddenRoles`. Поки воно питало сам
// рядок, донорка-агентка гортала стрічку лише до першої сторінки.
await it('донорка-агентка читає корінь matchingCards і з масивом ролей, і зі схованою агенцією', async () => {
  const rootQuery = viewer => get(query(ref(db(viewer), 'matchingCards'), orderByChild('name'), limitToFirst(2)));
  const setRole = value => testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${NODE_ROLE_VIEWER}/role`), value));
  const setHidden = value => testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `profileDetails/${NODE_ROLE_VIEWER}/hiddenRoles`), value));
  await setRole('ed');
  await assertFails(rootQuery(NODE_ROLE_VIEWER));
  await setRole(['ed', 'ag']);
  await assertSucceeds(rootQuery(NODE_ROLE_VIEWER));
  // Масив із самих донорських ролей — та сама донорка, що й рядок `ed`.
  await setRole(['ed']);
  await assertFails(rootQuery(NODE_ROLE_VIEWER));
  await setRole('ed');
  await setHidden('ag');
  await assertSucceeds(rootQuery(NODE_ROLE_VIEWER));
  await setHidden(null);
  await setRole('ag');
});

await it('legacy-картка без дати у feedDate не відкриває приватні вузли', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), 'not-a-date'));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
});

await it('максимум, що лишається, — картка', () =>
  assertSucceeds(get(ref(db(ORDINARY_VIEWER), `matchingCards/${HIDDEN_CARD}`))));

await it('перелічити деталі цілою колекцією теж не може', () =>
  assertFails(get(ref(db(ORDINARY_VIEWER), 'profileDetails'))));

await it('зняття з публікації забирає доступ, публікація повертає', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), '2026-08-26'));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${HIDDEN_CARD}/feedDate`), null));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
});

await it('приховану анкету цілком бачать лише адміни — колишній службовий доступ ні', async () => {
  await assertFails(get(ref(db(MATCHING_VIEWER), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(MATCHING_VIEWER), `profileContacts/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(MIGRATED_EDITOR), `profileDetails/${HIDDEN_CARD}`)));
  await assertSucceeds(get(ref(db(SUPERADMIN), `profileContacts/${HIDDEN_CARD}`)));
});

await it('власниця читає власну анкету, поки та прихована', async () => {
  await assertSucceeds(get(ref(db(HIDDEN_CARD), `profileDetails/${HIDDEN_CARD}`)));
  await assertSucceeds(get(ref(db(HIDDEN_CARD), `profileContacts/${HIDDEN_CARD}`)));
});

// Донорка теж читач стрічки: вона відкриває її, щоб знайти агенцію, клініку
// чи батьків, і без контактів така картка не відповідає на її питання. Роль
// читача межу більше не проводить — її проводить `feedDate` картки, яку
// читають, і рівно так само, як для будь-якого іншого читача.
await it('донорка читає показану анкету, а прихованої — ні', async () => {
  await assertSucceeds(get(ref(db(SELF_SERVE), `profileDetails/${CARD}`)));
  await assertSucceeds(get(ref(db(SELF_SERVE), `profileContacts/${CARD}`)));
  await assertFails(get(ref(db(SELF_SERVE), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(SELF_SERVE), `profileContacts/${HIDDEN_CARD}`)));
});

describe('публікація лише для вподобаних — анкету бачить тільки той, кого власниця вподобала');

// Донорка, яка відкрила анкету лише вподобаним: дати стрічки немає (`false`),
// поруч — коло читачів. Вподобала вона агенцію ORDINARY_VIEWER і, щоб
// перевірити саме нове правило картки, донорку SELF_SERVE: у ролі `ed`
// кореневого читання `matchingCards` немає, тож картку їй відкриває лише
// реакція. NODE_ROLE_VIEWER — агенція, яку не вподобали.
const LIKED_ONLY_OWNER = 'likedOnlyOwnerUid000000000';

await testEnv.withSecurityRulesDisabled(async context => {
  const seed = context.database();
  await set(ref(seed, `matchingCards/${LIKED_ONLY_OWNER}`), { name: 'Анонімна', feedDate: false, audience: 'liked' });
  await set(ref(seed, `profileDetails/${LIKED_ONLY_OWNER}`), { surname: 'Анонімна', blood: '1+' });
  await set(ref(seed, `profileContacts/${LIKED_ONLY_OWNER}`), { phone: ['+380671112233'] });
  await set(ref(seed, `multiData/favorites/${LIKED_ONLY_OWNER}`), {
    [ORDINARY_VIEWER]: 1760000000000,
    [SELF_SERVE]: 'ed',
  });
});

await it('вподобана агенція читає картку, деталі й контакти', async () => {
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `matchingCards/${LIKED_ONLY_OWNER}`)));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `profileDetails/${LIKED_ONLY_OWNER}`)));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `profileContacts/${LIKED_ONLY_OWNER}`)));
});

await it('вподобаній читачці без кореневого доступу картку відкриває сама реакція', async () => {
  await assertSucceeds(get(ref(db(SELF_SERVE), `matchingCards/${LIKED_ONLY_OWNER}`)));
  await assertSucceeds(get(ref(db(SELF_SERVE), `profileContacts/${LIKED_ONLY_OWNER}`)));
});

await it('невподобана агенція не отримує ні деталей, ні контактів', async () => {
  await assertFails(get(ref(db(NODE_ROLE_VIEWER), `profileDetails/${LIKED_ONLY_OWNER}`)));
  await assertFails(get(ref(db(NODE_ROLE_VIEWER), `profileContacts/${LIKED_ONLY_OWNER}`)));
});

await it('стороння донорка не бачить навіть картки', async () => {
  await assertFails(get(ref(db(OUTSIDER), `matchingCards/${LIKED_ONLY_OWNER}`)));
  await assertFails(get(ref(db(OUTSIDER), `profileDetails/${LIKED_ONLY_OWNER}`)));
  await assertFails(get(ref(db(OUTSIDER), `profileContacts/${LIKED_ONLY_OWNER}`)));
});

await it('запит стрічки картку без дати не привозить', async () => {
  const snapshot = await assertSucceeds(get(query(ref(db(OUTSIDER), 'matchingCards'), orderByChild('feedDate'), startAt(''))));
  if (snapshot.child(LIKED_ONLY_OWNER).exists()) throw new Error('картка лише для вподобаних потрапила в стрічку');
});

await it('зняте вподобання забирає доступ тієї ж миті', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `multiData/favorites/${LIKED_ONLY_OWNER}/${ORDINARY_VIEWER}`), null));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileDetails/${LIKED_ONLY_OWNER}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileContacts/${LIKED_ONLY_OWNER}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `multiData/favorites/${LIKED_ONLY_OWNER}/${ORDINARY_VIEWER}`), 1760000000000));
});

await it('вподобання без режиму нічого не відкриває: звичайна схована лишається схованою', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${LIKED_ONLY_OWNER}/audience`), null));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileDetails/${LIKED_ONLY_OWNER}`)));
  await assertFails(get(ref(db(SELF_SERVE), `matchingCards/${LIKED_ONLY_OWNER}`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `matchingCards/${LIKED_ONLY_OWNER}/audience`), 'liked'));
});

await it('власниця вмикає режим лише разом із feedDate: false', async () => {
  await assertSucceeds(update(ref(db(LIKED_ONLY_OWNER), `matchingCards/${LIKED_ONLY_OWNER}`), { feedDate: false, audience: 'liked' }));
  // Дата поруч із колом читачів поставила б картку в стрічку всім.
  await assertFails(update(ref(db(LIKED_ONLY_OWNER), `matchingCards/${LIKED_ONLY_OWNER}`), { feedDate: '2026-10-16', audience: 'liked' }));
  await assertFails(set(ref(db(LIKED_ONLY_OWNER), `matchingCards/${LIKED_ONLY_OWNER}/audience`), 'all'));
  // Публікація для всіх знімає коло тим самим записом.
  await assertSucceeds(update(ref(db(LIKED_ONLY_OWNER), `matchingCards/${LIKED_ONLY_OWNER}`), { feedDate: '2026-10-16', audience: null }));
  await assertSucceeds(update(ref(db(LIKED_ONLY_OWNER), `matchingCards/${LIKED_ONLY_OWNER}`), { feedDate: false, audience: 'liked' }));
});

await it('чуже коло не вмикає ніхто, крім власниці', () =>
  assertFails(update(ref(db(ORDINARY_VIEWER), `matchingCards/${LIKED_ONLY_OWNER}`), { feedDate: false, audience: 'liked' })));

await it('обернений перелік: власниця пише себе вподобаному, читає його лише він сам', async () => {
  const entry = `multiData/likedAudience/${ORDINARY_VIEWER}/${LIKED_ONLY_OWNER}`;
  await assertSucceeds(set(ref(db(LIKED_ONLY_OWNER), entry), 1760000000000));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `multiData/likedAudience/${ORDINARY_VIEWER}`)));
  await assertFails(get(ref(db(NODE_ROLE_VIEWER), `multiData/likedAudience/${ORDINARY_VIEWER}`)));
  await assertFails(get(ref(db(OUTSIDER), 'multiData/likedAudience')));
  // Від чужого імені не пише ніхто — ні вподобаний, ні сторонній.
  await assertFails(set(ref(db(ORDINARY_VIEWER), entry), 1760000000001));
  await assertFails(set(ref(db(OUTSIDER), `multiData/likedAudience/${ORDINARY_VIEWER}/${LIKED_ONLY_OWNER}`), 1760000000001));
  await assertFails(set(ref(db(LIKED_ONLY_OWNER), entry), 'yes'));
  await assertFails(set(ref(db(LIKED_ONLY_OWNER), `multiData/likedAudience/${LIKED_ONLY_OWNER}/${LIKED_ONLY_OWNER}`), 1760000000000));
  await assertSucceeds(remove(ref(db(LIKED_ONLY_OWNER), entry)));
});

describe('публікація лише для вподобаних — агенція ховає анкету й програми');

// Той самий режим у агенції: картка без дати з колом читачів, а програми
// (`multiData/programs`) закриті тим самим правилом. Агенція вподобала
// донорку SELF_SERVE; ORDINARY_VIEWER — інша агенція, OUTSIDER — донорка,
// яку не вподобали.
const LIKED_ONLY_AGENCY = 'likedOnlyAgencyUid00000000';

await testEnv.withSecurityRulesDisabled(async context => {
  const seed = context.database();
  await set(ref(seed, `matchingCards/${LIKED_ONLY_AGENCY}`), { name: 'Закрита агенція', role: 'ag', feedDate: false, audience: 'liked', programsAt: 1760000000000 });
  await set(ref(seed, `profileDetails/${LIKED_ONLY_AGENCY}`), { surname: 'Контактна особа' });
  await set(ref(seed, `profileContacts/${LIKED_ONLY_AGENCY}`), { phone: ['+380441112233'] });
  await set(ref(seed, `multiData/programs/${LIKED_ONLY_AGENCY}`), { updatedAt: 1760000000000, items: { p1: { id: 'p1', type: 'ed' } } });
  await set(ref(seed, `multiData/favorites/${LIKED_ONLY_AGENCY}`), { [SELF_SERVE]: 1760000000000 });
});

await it('вподобана донорка бачить картку, контакти й програми агенції', async () => {
  await assertSucceeds(get(ref(db(SELF_SERVE), `matchingCards/${LIKED_ONLY_AGENCY}`)));
  await assertSucceeds(get(ref(db(SELF_SERVE), `profileContacts/${LIKED_ONLY_AGENCY}`)));
  await assertSucceeds(get(ref(db(SELF_SERVE), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
});

await it('невподобані не бачать ні програм, ні контактів агенції', async () => {
  await assertFails(get(ref(db(OUTSIDER), `matchingCards/${LIKED_ONLY_AGENCY}`)));
  await assertFails(get(ref(db(OUTSIDER), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `profileContacts/${LIKED_ONLY_AGENCY}`)));
});

await it('свої програми агенція читає й пише, колишній службовий доступ — ні', async () => {
  await assertSucceeds(get(ref(db(LIKED_ONLY_AGENCY), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
  await assertSucceeds(set(ref(db(LIKED_ONLY_AGENCY), `multiData/programs/${LIKED_ONLY_AGENCY}/updatedAt`), Date.now()));
  await assertFails(get(ref(db(MATCHING_VIEWER), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
  await assertSucceeds(get(ref(db(SUPERADMIN), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
});

await it('зняте вподобання закриває й програми', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `multiData/favorites/${LIKED_ONLY_AGENCY}/${SELF_SERVE}`), null));
  await assertFails(get(ref(db(SELF_SERVE), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
});

await it('опублікована для всіх — програми знову відкриті кожному авторизованому', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    update(ref(context.database(), `matchingCards/${LIKED_ONLY_AGENCY}`), { feedDate: '2026-10-16', audience: null }));
  await assertSucceeds(get(ref(db(OUTSIDER), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
  await assertFails(get(ref(testEnv.unauthenticatedContext().database(), `multiData/programs/${LIKED_ONLY_AGENCY}`)));
});

describe('права доступу видають лише два адміни — не власник анкети й не редактор');

// Правила довіряють `multiDataSourceUserIds` і `screenAccess` власного запису
// читача, тож їх пише лише адмін. `accessLevel` і `canCreateProfiles` прибрано
// 22.11: записати їх власниця може, але вони не відкривають нічого.
await it('власниця не видає собі прав', async () => {
  await assertFails(set(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}/multiDataSourceUserIds/${SUPERADMIN}`), true));
  await assertFails(set(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}/screenAccess`), 'flow'));
  await testEnv.withSecurityRulesDisabled(context =>
    update(ref(context.database(), `profileTechnical/${SELF_SERVE}`), { accessLevel: 'matching+profileContacts:view&write', canCreateProfiles: true }));
  await assertFails(get(ref(db(SELF_SERVE), `profileContacts/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(SELF_SERVE), `profileDetails/${HIDDEN_CARD}`)));
  await assertFails(get(ref(db(SELF_SERVE), 'multiData/profileProposals/live/heads/create')));
  await testEnv.withSecurityRulesDisabled(context =>
    update(ref(context.database(), `profileTechnical/${SELF_SERVE}`), { accessLevel: null, canCreateProfiles: null }));
});

await it('звичайне збереження анкети проходить', async () => {
  await assertSucceeds(update(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}`), { lastLogin: '2026-10-16' }));
});

await it('обидва адміни видають і знімають права', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/multiDataSourceUserIds/${SUPERADMIN}`), true));
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/multiDataSourceUserIds`), null));
});

const INSPECTOR_FOR_FLOW = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';

describe('Flow для не-адміна: екран відкриває адмін, дані — свої');

// Адмін відкриває окремому користувачеві екран Flow полем
// `profileTechnical/{uid}/screenAccess`. Самому собі його не поставить ніхто,
// а відкритий Flow пише лише у власний `multiData/flow/{uid}`: розрахунки
// одного користувача іншому не видно.
await it('власниця не відкриває собі Flow сама', async () => {
  await assertFails(set(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}/screenAccess`), 'flow'));
  await assertFails(update(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}`), { lastLogin: '2026-11-16', screenAccess: 'flow' }));
  await assertFails(set(ref(db(INSPECTOR_FOR_FLOW), `profileTechnical/${SELF_SERVE}/screenAccess`), 'flow'));
});

await it('адмін відкриває й закриває Flow, і значення — лише коди екранів', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/screenAccess`), 'flow'));
  // Незмінене значення в звичайному збереженні анкети проходить.
  await assertSucceeds(update(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}`), { lastLogin: '2026-11-16', screenAccess: 'flow' }));
  await assertFails(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/screenAccess`), 'Flow; drop'));
  await assertFails(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/screenAccess`), true));
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/screenAccess`), ''));
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/screenAccess`), null));
});

await it('адмін читає й править чужий Flow, інспектор лише читає, решта — ні', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `multiData/flow/${SELF_SERVE}/rent`), { a1: { amount: 100 } }));
  // Перелік власників Flow — корінь — читають адміни й інспектор.
  await assertSucceeds(get(ref(db(SUPERADMIN), 'multiData/flow')));
  await assertSucceeds(get(ref(db(INSPECTOR_FOR_FLOW), 'multiData/flow')));
  await assertFails(get(ref(db(SELF_SERVE), 'multiData/flow')));
  await assertFails(get(ref(db(MATCHING_EDITOR), 'multiData/flow')));
  // Чужий Flow.
  await assertSucceeds(get(ref(db(SUPERADMIN), `multiData/flow/${SELF_SERVE}`)));
  await assertSucceeds(set(ref(db(SUPERADMIN), `multiData/flow/${SELF_SERVE}/rent`), { a1: { amount: 120 } }));
  await assertSucceeds(get(ref(db(INSPECTOR_FOR_FLOW), `multiData/flow/${SELF_SERVE}`)));
  await assertFails(set(ref(db(INSPECTOR_FOR_FLOW), `multiData/flow/${SELF_SERVE}/rent`), { a1: { amount: 1 } }));
});

await it('розрахунки Flow — лише свої', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `multiData/flow/${SELF_SERVE}/rent`), { a1: { amount: 100 } }));
  await assertSucceeds(get(ref(db(SELF_SERVE), `multiData/flow/${SELF_SERVE}`)));
  await assertFails(get(ref(db(MATCHING_EDITOR), `multiData/flow/${SELF_SERVE}`)));
  await assertFails(set(ref(db(MATCHING_EDITOR), `multiData/flow/${SELF_SERVE}/rent`), { a2: { amount: 1 } }));
});

describe('Комуналка: екран відкриває адмін, дані — свої');

// `multiData/utilities/{uid}` — квартири й місяці власника (екран
// «Комуналка», `screenAccess` = `utilities`). Так само, як Flow: пише сам
// власник і двоє повних адмінів, читають ще й інспектор; вузли — лише
// `apartments` і `months`.
await it('адмін відкриває комуналку кодом utilities', async () => {
  await assertFails(set(ref(db(SELF_SERVE), `profileTechnical/${SELF_SERVE}/screenAccess`), 'utilities'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/screenAccess`), 'flow,utilities'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileTechnical/${SELF_SERVE}/screenAccess`), null));
});

await it('власниця пише свою комуналку, чужий — ні', async () => {
  await assertSucceeds(set(ref(db(SELF_SERVE), `multiData/utilities/${SELF_SERVE}/apartments/a1`), { name: 'кв. 645', payDay: 19 }));
  await assertSucceeds(update(ref(db(SELF_SERVE)), {
    [`multiData/utilities/${SELF_SERVE}/months/a1/2026-11/vals/light/tDay`]: '4.32',
    [`multiData/utilities/${SELF_SERVE}/months/a1/2026-11/date`]: '2026-11-17',
  }));
  await assertSucceeds(get(ref(db(SELF_SERVE), `multiData/utilities/${SELF_SERVE}`)));
  await assertFails(set(ref(db(SELF_SERVE), `multiData/utilities/${SELF_SERVE}/other/x`), 1));
  await assertFails(set(ref(db(SELF_SERVE), `multiData/utilities/${SELF_SERVE}`), null));
  await assertFails(get(ref(db(MATCHING_EDITOR), `multiData/utilities/${SELF_SERVE}`)));
  await assertFails(set(ref(db(MATCHING_EDITOR), `multiData/utilities/${SELF_SERVE}/apartments/a2`), { name: 'x' }));
  await assertFails(set(ref(db(SELF_SERVE), `multiData/utilities/${MATCHING_EDITOR}/apartments/a1`), { name: 'x' }));
});

await it('адмін читає й править чужу комуналку, інспектор лише читає', async () => {
  await assertSucceeds(get(ref(db(SUPERADMIN), 'multiData/utilities')));
  await assertSucceeds(get(ref(db(INSPECTOR_FOR_FLOW), 'multiData/utilities')));
  await assertFails(get(ref(db(SELF_SERVE), 'multiData/utilities')));
  await assertSucceeds(set(ref(db(SUPERADMIN), `multiData/utilities/${SELF_SERVE}/months/a1/2026-11/budget`), '3500'));
  await assertSucceeds(get(ref(db(INSPECTOR_FOR_FLOW), `multiData/utilities/${SELF_SERVE}`)));
  await assertFails(set(ref(db(INSPECTOR_FOR_FLOW), `multiData/utilities/${SELF_SERVE}/months/a1/2026-11/budget`), '1'));
});

describe('documentsBuilder: тестовий акаунт читає й пише');

// Тестовий акаунт веб-сесій (MIGRATION_EMAIL) читає й правит шаблони, кейси та сторони — так
// власниця доручила вести документи з веб-сесії (кожна правка звітується їй схемою змін).
// Сторонньому вузол закритий повністю: у ньому паспортні дані реальних людей.
const DOCUMENTS_EDITOR = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';

await it('тестовий акаунт читає й пише documentsBuilder', async () => {
  await assertSucceeds(get(ref(db(DOCUMENTS_EDITOR), 'documentsBuilder/templates')));
  await assertSucceeds(set(ref(db(DOCUMENTS_EDITOR), 'documentsBuilder/templates/t1/title'), 'x'));
  await assertSucceeds(update(ref(db(DOCUMENTS_EDITOR), 'documentsBuilder/templates'), { t2: { id: 't2' } }));
});

// Пише він на рівні запису, а не вузла: одним записом зітерти шаблони чи сторони цілком
// (а з ними й паспортні дані) він не може — це лишається за власницею.
await it('тестовий акаунт не стирає колекцію чи запис цілком', async () => {
  await assertFails(set(ref(db(DOCUMENTS_EDITOR), 'documentsBuilder/templates'), null));
  await assertFails(set(ref(db(DOCUMENTS_EDITOR), 'documentsBuilder/templates/t1'), null));
  await assertFails(set(ref(db(DOCUMENTS_EDITOR), 'documentsBuilder'), { templates: {} }));
});

await it('власниця і читає, і пише documentsBuilder; сторонній — ні те, ні те', async () => {
  await assertSucceeds(set(ref(db('0ghb1LphfASV0Y3b6J010v4CDyD2'), 'documentsBuilder/templates/t1/title'), 'x'));
  await assertFails(get(ref(db(OUTSIDER), 'documentsBuilder/templates')));
  await assertFails(set(ref(db(OUTSIDER), 'documentsBuilder/templates/t1/title'), 'x'));
});

// Той самий тестовий акаунт — інспектор: читає все, що читає адмін, і не пише
// нічого поза documentsBuilder. Правка з його сесії мусить відлітати з
// PERMISSION_DENIED, бо адмінські екрани він бачить як адмін.
describe('тестовий акаунт — інспектор лише на читання');

const INSPECTOR = DOCUMENTS_EDITOR;

await it('інспектор читає цілі колекції, як адмін', async () => {
  await assertSucceeds(get(ref(db(INSPECTOR), 'matchingCards')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'profileDetails')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'profileContacts')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'profileWorkflow')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'profileTechnical')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'searchId')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'multiData/profileProposals/live/heads/update')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'multiData/profileProposals/live/heads/create')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'budget')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'invoiceBuilder')));
});

await it('інспектор читає приховану анкету й чужі позначки', async () => {
  await assertSucceeds(get(ref(db(INSPECTOR), `profileContacts/${HIDDEN_CARD}`)));
  await assertSucceeds(get(ref(db(INSPECTOR), `profileDetails/${HIDDEN_CARD}`)));
  await assertSucceeds(get(ref(db(INSPECTOR), `multiData/getInTouch/${SUPERADMIN}`)));
  await assertSucceeds(get(ref(db(INSPECTOR), `multiData/favorites/${PROFILE_OWNER}`)));
});

await it('інспектор не пише ні анкет, ні чужих позначок, ні службових вузлів', async () => {
  await assertFails(set(ref(db(INSPECTOR), `matchingCards/${CARD}/name`), 'Змінено'));
  await assertFails(set(ref(db(INSPECTOR), `profileDetails/${CARD}/surname`), 'Змінено'));
  await assertFails(set(ref(db(INSPECTOR), `profileContacts/${HIDDEN_CARD}/email`), 'x@y.z'));
  await assertFails(set(ref(db(INSPECTOR), `multiData/getInTouch/${SUPERADMIN}/${CARD}`), '2030-01-01'));
  await assertFails(set(ref(db(INSPECTOR), `multiData/favorites/${PROFILE_OWNER}/${CARD}`), null));
  await assertFails(set(ref(db(INSPECTOR), 'budget/x'), 1));
  await assertFails(set(ref(db(INSPECTOR), 'invoiceBuilder/x'), 1));
});

await it('корінь бази інспекторові так само закритий', () =>
  assertFails(get(ref(db(INSPECTOR), '/'))));

describe('latencyProbes — замір затримки бази з пристроїв');

// Кожен пише лише свої лічильники (мілісекунди за кошиками, нічого
// особистого), а зведення по всіх читають адміни та інспектор.
await it('читач пише й читає свої кошики, чужих — ні', async () => {
  await assertSucceeds(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), { '2026-11-09/le300': 1 }));
  await assertSucceeds(get(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}/2026-11-09`)));
  await assertFails(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${OUTSIDER}`), { '2026-11-09/le300': 1 }));
  await assertFails(get(ref(db(ORDINARY_VIEWER), 'latencyProbes')));
});

await it('у вузол лягають лише кошики з числами', async () => {
  await assertFails(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), { '2026-11-09/name': 'Оксана' }));
  await assertFails(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), { 'вчора/le300': 1 }));
  await assertFails(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), { '2026-11-09/le300': 'x' }));
  // Рядок замість вузла на рівні читача чи дня обійшов би перевірку кошиків.
  await assertFails(set(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), 'x'.repeat(1000)));
  await assertFails(set(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}/2026-11-09`), 'x'.repeat(1000)));
});

// Заміри з України — ті самі кошики з префіксом `ua_` (часовий пояс пристрою).
await it('кошик з префіксом країни приймається, інший префікс — ні', async () => {
  await assertSucceeds(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), { '2026-11-09/ua_le300': 1 }));
  await assertFails(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), { '2026-11-09/us_le300': 1 }));
  await assertFails(update(ref(db(ORDINARY_VIEWER), `latencyProbes/${ORDINARY_VIEWER}`), { '2026-11-09/ua_': 1 }));
});

await it('зведення по всіх читають адмін та інспектор', async () => {
  await assertSucceeds(get(ref(db(SUPERADMIN), 'latencyProbes')));
  await assertSucceeds(get(ref(db('vtDxkDMjCwYuTDqTUnZsO29bpQr1'), 'latencyProbes')));
});

describe('перебудова індексу searchKey — вузол цілком знімає лише повний адмін');

// Перебудова бакетів (`createSelectedSearchKeyIndexes` → `resetSearchKeyIndexNodes`)
// спершу знімає вузол індексу цілком, а потім заливає його пачками. Право
// писати на рівні `searchKey/{індекс}` з правил колись прибрали, а прод жив зі
// старими правилами, доки їх не почав викочувати CI (09.11), — і першого ж
// дня перебудова `maritalStatus` упала на PERMISSION_DENIED. Знімати чи
// заливати вузол цілком може лише повний адмін: інспектор читає, але не пише,
// а звичайний читач і далі пише рівно свою позицію.
await it('адмін знімає й заливає вузол індексу цілком', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), 'searchKey/maritalStatus'), { no: { [CARD]: true } }));
  await assertSucceeds(remove(ref(db(SUPERADMIN), 'searchKey/maritalStatus')));
  await assertSucceeds(set(ref(db(SUPERADMIN), 'searchKey/maritalStatus'), { no: { [CARD]: true } }));
  await assertSucceeds(remove(ref(db(SUPERADMIN), 'searchKey/users/maritalStatus')));
});

await it('інспектор і звичайний читач вузла індексу цілком не знімають', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), 'searchKey/maritalStatus'), { no: { [CARD]: true } }));
  await assertFails(remove(ref(db(INSPECTOR), 'searchKey/maritalStatus')));
  await assertFails(remove(ref(db(OUTSIDER), 'searchKey/maritalStatus')));
  await assertFails(remove(ref(db(INSPECTOR), 'searchKey/users/maritalStatus')));
});

describe('анкета за посиланням — знімок читається без входу, але лише за токеном');

// Знімок — не вікно в живі вузли: правила відкривають без входу рівно
// `profileShares/{token}/card` і нічого більше. Перелічити знімки не може
// ніхто, крім адмінів, тож вивантажити каталог так не вийде — інакше це був
// би той самий відкритий анонімно `matchingCards`, від якого межа входу й
// стоїть. Власниця, слот і строк гостеві закриті.
const SHARE_TOKEN = 'shareTokenAAAAAAAAAAAAAAAAAAAAAA';
const SHARE_TOKEN_2 = 'shareTokenBBBBBBBBBBBBBBBBBBBBBB';
const SHARE_PHOTO = `https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/profileShares%2F${SHARE_TOKEN}%2F0.jpg?alt=media&token=t`;
const SHARE_OPTIONS = { photos: 'all', surname: 'initial', location: true, body: true, family: true, about: true, contacts: false };
const shareSlot = (token, extra = {}) => ({ token, role: 'ed', createdAt: 1761200000000, options: SHARE_OPTIONS, ...extra });
const shareNode = (token, extra = {}) => ({
  owner: SELF_SERVE,
  slot: '0',
  createdAt: 1761200000000,
  updatedAt: 1761200000000,
  card: { role: 'ed', name: 'Оксана', surname: 'К.', age: 27, ageAt: '2026-10-23', city: 'Київ', height: '168', photos: [SHARE_PHOTO.replace(SHARE_TOKEN, token)] },
  ...extra,
});
const createShare = (uid, token, slot = '0', extra = {}) => update(ref(db(uid)), {
  [`profileShares/${token}`]: { ...shareNode(token, extra), owner: uid, slot },
  [`multiData/profileShareSlots/${uid}/${slot}`]: shareSlot(token),
});
const anonDb = () => testEnv.unauthenticatedContext().database();
const wipeShares = () => testEnv.withSecurityRulesDisabled(async context => {
  const database = context.database();
  await set(ref(database, 'profileShares'), null);
  await set(ref(database, 'multiData/profileShareSlots'), null);
});

await it('власниця створює знімок разом зі слотом одним записом', async () => {
  await wipeShares();
  await assertSucceeds(createShare(SELF_SERVE, SHARE_TOKEN));
});

await it('гість без входу читає картку знімка за токеном', async () => {
  const snapshot = await assertSucceeds(get(ref(anonDb(), `profileShares/${SHARE_TOKEN}/card`)));
  if (snapshot.val()?.name !== 'Оксана') throw new Error(`card не прочитано: ${JSON.stringify(snapshot.val())}`);
});

await it('гість не бачить ані власниці, ані строку, ані переліку знімків', async () => {
  await assertFails(get(ref(anonDb(), `profileShares/${SHARE_TOKEN}`)));
  await assertFails(get(ref(anonDb(), `profileShares/${SHARE_TOKEN}/owner`)));
  await assertFails(get(ref(anonDb(), `profileShares/${SHARE_TOKEN}/slot`)));
  await assertFails(get(ref(anonDb(), 'profileShares')));
  await assertFails(get(ref(anonDb(), `multiData/profileShareSlots/${SELF_SERVE}`)));
});

await it('авторизований читач так само: картку — так, власницю й перелік — ні', async () => {
  await assertSucceeds(get(ref(db(OUTSIDER), `profileShares/${SHARE_TOKEN}/card`)));
  await assertFails(get(ref(db(OUTSIDER), `profileShares/${SHARE_TOKEN}/owner`)));
  await assertFails(get(ref(db(OUTSIDER), 'profileShares')));
  await assertFails(get(ref(db(OUTSIDER), `multiData/profileShareSlots/${SELF_SERVE}`)));
});

await it('власниця читає свій знімок цілком і свої слоти; адмін та інспектор — перелік', async () => {
  await assertSucceeds(get(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`)));
  await assertSucceeds(get(ref(db(SELF_SERVE), `multiData/profileShareSlots/${SELF_SERVE}`)));
  await assertSucceeds(get(ref(db(SUPERADMIN), 'profileShares')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'profileShares')));
});

await it('неіснуючий токен віддає порожнечу, а не відмову', async () => {
  const snapshot = await assertSucceeds(get(ref(anonDb(), 'profileShares/noSuchTokenCCCCCCCCCCCCCCCC/card')));
  if (snapshot.exists()) throw new Error('порожній токен повернув дані');
});

await it('знімок, строк якого минув, гостеві не віддається', async () => {
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `profileShares/${SHARE_TOKEN}/expiresAt`), Date.now() - 1000));
  await assertFails(get(ref(anonDb(), `profileShares/${SHARE_TOKEN}/card`)));
  await assertFails(get(ref(db(OUTSIDER), `profileShares/${SHARE_TOKEN}/card`)));
  await testEnv.withSecurityRulesDisabled(context =>
    set(ref(context.database(), `profileShares/${SHARE_TOKEN}/expiresAt`), Date.now() + 86400000));
  await assertSucceeds(get(ref(anonDb(), `profileShares/${SHARE_TOKEN}/card`)));
});

await it('власниця оновлює знімок, але дата створення не переписується', async () => {
  const refreshed = { ...shareNode(SHARE_TOKEN), expiresAt: Date.now() + 86400000, updatedAt: Date.now() };
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), refreshed));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...refreshed, createdAt: 1761300000000 }));
});

await it('строк — у майбутньому й не далі, ніж за 400 днів', async () => {
  const base = { ...shareNode(SHARE_TOKEN), updatedAt: Date.now() };
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, expiresAt: Date.now() - 1000 }));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, expiresAt: Date.now() + 500 * 86400000 }));
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, expiresAt: Date.now() + 30 * 86400000 }));
});

// Знімок пускає лише перелічені поля: дати народження (є вік), історії поля,
// робочих позначок чи службових прав у ньому бути не може, хай що поклав клієнт.
await it('картка знімка не приймає полів поза переліком', async () => {
  const base = shareNode(SHARE_TOKEN, { updatedAt: Date.now() });
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, card: { ...base.card, birth: '1999-05-12' } }));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, card: { ...base.card, accessLevel: 'matching:view' } }));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, card: { ...base.card, phone: ['+380501112233', '+380671112233'] } }));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, card: { ...base.card, role: 'ag' } }));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, owner: SELF_SERVE, extra: 1 }));
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), { ...base, card: { ...base.card, phone: '+380501112233' } }));
});

// Фото — лише копії в теці самого знімка: чужий аватар чи зовнішня адреса
// зробили б із посилання сторінку KnowMe з будь-чиїм знімком.
await it('фото знімка — лише з його власної теки у Storage', async () => {
  const base = shareNode(SHARE_TOKEN, { updatedAt: Date.now() });
  const withPhoto = url => ({ ...base, card: { ...base.card, photos: [url] } });
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), withPhoto(`https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/avatar%2F${CARD}%2F1.jpg?alt=media`)));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), withPhoto(`https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/profileShares%2F${SHARE_TOKEN_2}%2F0.jpg?alt=media`)));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), withPhoto('https://example.com/profileShares%2Fx%2F0.jpg')));
  // Потрібний шматок, захований у рядку запиту чи в імені файлу, — не та тека:
  // адреса звіряється цілком, від початку до кінця.
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), withPhoto(`https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/avatar%2F${CARD}%2F1.jpg?alt=media&token=t&x=/o/profileShares%2F${SHARE_TOKEN}%2F`)));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), withPhoto(`https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/avatar%2F${CARD}%2F1.jpg#/o/profileShares%2F${SHARE_TOKEN}%2F`)));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), withPhoto(`https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/profileShares%2F${SHARE_TOKEN}%2F..%2F..%2Favatar%2F${CARD}%2F1.jpg?alt=media&token=t`)));
  await assertSucceeds(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN}`), withPhoto(SHARE_PHOTO)));
});

await it('знімок без власного слоту чи з чужою власницею не створюється', async () => {
  // Слот не записано — знімка, якого не видно в переліку власниці, не буває.
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN_2}`), { ...shareNode(SHARE_TOKEN_2), slot: '1' }));
  // Слот показує на інший токен.
  await assertFails(update(ref(db(SELF_SERVE)), {
    [`profileShares/${SHARE_TOKEN_2}`]: { ...shareNode(SHARE_TOKEN_2), slot: '1' },
    [`multiData/profileShareSlots/${SELF_SERVE}/1`]: shareSlot(SHARE_TOKEN),
  }));
  // Знімок від імені іншої людини.
  await assertFails(update(ref(db(OUTSIDER)), {
    [`profileShares/${SHARE_TOKEN_2}`]: { ...shareNode(SHARE_TOKEN_2), owner: SELF_SERVE, slot: '1' },
    [`multiData/profileShareSlots/${SELF_SERVE}/1`]: shareSlot(SHARE_TOKEN_2),
  }));
  await assertFails(update(ref(db(OUTSIDER)), {
    [`profileShares/${SHARE_TOKEN_2}`]: { ...shareNode(SHARE_TOKEN_2), owner: SELF_SERVE, slot: '1' },
    [`multiData/profileShareSlots/${OUTSIDER}/1`]: shareSlot(SHARE_TOKEN_2),
  }));
});

await it('чужий знімок не переписати, не забрати й не видалити', async () => {
  await assertFails(set(ref(db(OUTSIDER), `profileShares/${SHARE_TOKEN}/card/name`), 'Інша'));
  await assertFails(update(ref(db(OUTSIDER)), {
    [`profileShares/${SHARE_TOKEN}`]: { ...shareNode(SHARE_TOKEN), owner: OUTSIDER },
    [`multiData/profileShareSlots/${OUTSIDER}/0`]: shareSlot(SHARE_TOKEN),
  }));
  await assertFails(set(ref(db(OUTSIDER), `profileShares/${SHARE_TOKEN}`), null));
  await assertFails(set(ref(db(OUTSIDER), `multiData/profileShareSlots/${SELF_SERVE}/0`), null));
  await assertFails(set(ref(anonDb(), `profileShares/${SHARE_TOKEN}/card/name`), 'Анонім'));
});

// Слотів п'ять, і кожен знімок стоїть у своєму: більше п'яти живих посилань
// в однієї людини бути не може, а знімка, якого власниця не бачить у своєму
// переліку (і тому не може відкликати), не лишається.
await it('слотів п\'ять, і слот не віддає токена, доки живий його знімок', async () => {
  await assertFails(update(ref(db(SELF_SERVE)), {
    [`profileShares/${SHARE_TOKEN_2}`]: { ...shareNode(SHARE_TOKEN_2), slot: '5' },
    [`multiData/profileShareSlots/${SELF_SERVE}/5`]: shareSlot(SHARE_TOKEN_2),
  }));
  // Перезаписати слот 0 новим токеном, лишивши старий знімок живим, — ні.
  await assertFails(update(ref(db(SELF_SERVE)), {
    [`profileShares/${SHARE_TOKEN_2}`]: { ...shareNode(SHARE_TOKEN_2), slot: '0' },
    [`multiData/profileShareSlots/${SELF_SERVE}/0`]: shareSlot(SHARE_TOKEN_2),
  }));
  // Зняти слот, лишивши знімок, — теж ні.
  await assertFails(set(ref(db(SELF_SERVE), `multiData/profileShareSlots/${SELF_SERVE}/0`), null));
  // Замінити разом зі старим знімком — так.
  await assertSucceeds(update(ref(db(SELF_SERVE)), {
    [`profileShares/${SHARE_TOKEN}`]: null,
    [`profileShares/${SHARE_TOKEN_2}`]: { ...shareNode(SHARE_TOKEN_2), slot: '0' },
    [`multiData/profileShareSlots/${SELF_SERVE}/0`]: shareSlot(SHARE_TOKEN_2),
  }));
  await assertSucceeds(createShare(SELF_SERVE, SHARE_TOKEN, '4'));
});

await it('відкликання знімає знімок і слот разом, і гість більше не читає нічого', async () => {
  await assertSucceeds(update(ref(db(SELF_SERVE)), {
    [`profileShares/${SHARE_TOKEN}`]: null,
    [`multiData/profileShareSlots/${SELF_SERVE}/4`]: null,
  }));
  const snapshot = await assertSucceeds(get(ref(anonDb(), `profileShares/${SHARE_TOKEN}/card`)));
  if (snapshot.exists()) throw new Error('відкликаний знімок досі читається');
});

await it('адмін знімає чужий знімок, але не створює й не править його', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `profileShares/${SHARE_TOKEN_2}/card/name`), 'Адмін'));
  await assertFails(update(ref(db(SUPERADMIN)), {
    [`profileShares/${SHARE_TOKEN}`]: { ...shareNode(SHARE_TOKEN), owner: SUPERADMIN, slot: '0' },
    [`multiData/profileShareSlots/${SELF_SERVE}/3`]: shareSlot(SHARE_TOKEN),
  }));
  await assertFails(set(ref(db(INSPECTOR), `profileShares/${SHARE_TOKEN_2}`), null));
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileShares/${SHARE_TOKEN_2}`), null));
  await wipeShares();
});

// Знятий адміном знімок не повертається тим самим токеном: інакше наступне ж
// автозбереження анкети відновлювало б його, і модерація скасовувалась би
// сама. Слот, що лишився, власниця прибирає — тим самим записом, яким
// відкликає посилання (знімок у ньому вже `null`).
await it('знятого адміном знімка власниця не відновлює, а слот прибирає', async () => {
  await assertSucceeds(createShare(SELF_SERVE, SHARE_TOKEN_2, '0'));
  await assertSucceeds(set(ref(db(SUPERADMIN), `profileShares/${SHARE_TOKEN_2}`), null));
  await assertFails(set(ref(db(SELF_SERVE), `profileShares/${SHARE_TOKEN_2}`), { ...shareNode(SHARE_TOKEN_2), slot: '0', updatedAt: Date.now() }));
  await assertSucceeds(update(ref(db(SELF_SERVE)), {
    [`profileShares/${SHARE_TOKEN_2}`]: null,
    [`multiData/profileShareSlots/${SELF_SERVE}/0`]: null,
  }));
  // Новий токен у звільненому слоті — звичайне нове посилання.
  await assertSucceeds(createShare(SELF_SERVE, SHARE_TOKEN, '0'));
  await wipeShares();
});

describe('журнал змін карток стрічки');

// Журнал (`matchingCardChanges/{картка}` = час сервера) пише лише тригер
// функцій з Admin SDK. Читач питає «що змінилось після мого останнього разу»
// — запитом за значенням, від мітки й зі стелею 2000 рядків. Вузол цілком і
// точкові читання закриті. Межу «лише недавні» правило поставити не може:
// порівняння `query.startAt` з числом мова правил не виконує (перевірено в
// емуляторі: `>= now - …`, `> 0` — відмова й дозволеному запиту).
const CHANGES_NOW = Date.now();
await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), 'matchingCardChanges'), {
  [CARD]: CHANGES_NOW - 1000,
  [HIDDEN_CARD]: CHANGES_NOW - 2000,
}));

await it('читач бачить недавні зміни запитом за значенням із межею', async () => {
  for (const uid of [ORDINARY_VIEWER, OUTSIDER, MATCHING_VIEWER]) {
    await assertSucceeds(get(query(ref(db(uid), 'matchingCardChanges'),
      orderByValue(), startAt(CHANGES_NOW - 60 * 60 * 1000), limitToFirst(2000))));
  }
});

await it('увесь журнал, точкове читання чи запит без початку й межі — відмова', async () => {
  await assertFails(get(ref(db(ORDINARY_VIEWER), 'matchingCardChanges')));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `matchingCardChanges/${CARD}`)));
  await assertFails(get(query(ref(db(ORDINARY_VIEWER), 'matchingCardChanges'),
    orderByValue(), limitToFirst(2000))));
  await assertFails(get(query(ref(db(ORDINARY_VIEWER), 'matchingCardChanges'),
    orderByValue(), startAt(CHANGES_NOW - 60 * 60 * 1000))));
  await assertFails(get(query(ref(db(ORDINARY_VIEWER), 'matchingCardChanges'),
    orderByValue(), startAt(CHANGES_NOW - 60 * 60 * 1000), limitToFirst(5000))));
});

await it('писати журнал не може ніхто з клієнтів, навіть адмін', async () => {
  for (const uid of [SUPERADMIN, CARD, ORDINARY_VIEWER]) {
    await assertFails(set(ref(db(uid), `matchingCardChanges/${CARD}`), serverTimestamp()));
  }
});

describe('перелік опублікованих карток');

// `matchingFeedIndex/{картка}` = { d, r } — дата в стрічці й роль опублікованої
// картки (`functions/feedIndex.js`). Читає кожен, хто увійшов, — цілком: це ті
// самі дата й роль, що й у відкритій картці. Пише лише тригер функцій.
await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), 'matchingFeedIndex'), {
  [CARD]: { d: '2026-11-13', r: 'ag' },
  _built: CHANGES_NOW,
}));

await it('перелік опублікованих читає кожен, хто увійшов, — цілком', async () => {
  for (const uid of [ORDINARY_VIEWER, OUTSIDER, MATCHING_VIEWER]) {
    await assertSucceeds(get(ref(db(uid), 'matchingFeedIndex')));
  }
  await assertFails(get(ref(testEnv.unauthenticatedContext().database(), 'matchingFeedIndex')));
});

await it('писати перелік не може ніхто з клієнтів, навіть адмін', async () => {
  for (const uid of [SUPERADMIN, CARD, ORDINARY_VIEWER]) {
    await assertFails(set(ref(db(uid), `matchingFeedIndex/${CARD}`), { d: '2026-11-14', r: 'ag' }));
  }
});

describe('статистика заповнення полів анкети');

// `profileFieldStats` = { generatedAt, totals, fields } — лічильники за назвою
// поля для чіпів «Додати поле» у формі картки адміна. Пише лише workflow
// `profile-field-stats.yml` сервісним акаунтом; читають адміни й інспектор.
await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), 'profileFieldStats'), {
  generatedAt: '2026-11-21',
  totals: { all: 10 },
  fields: { name: { all: 9 } },
}));

await it('статистику полів читають адміни й інспектор, а звичайний читач — ні', async () => {
  await assertSucceeds(get(ref(db(SUPERADMIN), 'profileFieldStats')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'profileFieldStats')));
  for (const uid of [ORDINARY_VIEWER, MATCHING_VIEWER, CARD]) {
    await assertFails(get(ref(db(uid), 'profileFieldStats')));
  }
});

await it('писати статистику полів не може ніхто з клієнтів, навіть адмін', async () => {
  for (const uid of [SUPERADMIN, INSPECTOR, ORDINARY_VIEWER]) {
    await assertFails(set(ref(db(uid), 'profileFieldStats/fields/name'), { all: 1 }));
  }
});

describe('сповіщення адміна — налаштування й журнал активності');

// Налаштування сповіщень пише й читає лише сам адмін (і інспектор — свої,
// щоб бачити сторінку); журнал активності пишуть лише функції, читають адміни.
const ADMIN_NOTIFY_SETTINGS = {
  events: { like: 'hourly', profile_created: 'instant' },
  channels: { telegram: true, push: false },
  quietHours: true,
  weeklyReport: true,
  updatedAt: 1,
};

await it('адмін пише й читає свої налаштування сповіщень, чужі — ні', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `adminNotificationSettings/${SUPERADMIN}`), ADMIN_NOTIFY_SETTINGS));
  await assertSucceeds(get(ref(db(SUPERADMIN), `adminNotificationSettings/${SUPERADMIN}`)));
  await assertSucceeds(set(ref(db(INSPECTOR), `adminNotificationSettings/${INSPECTOR}`), ADMIN_NOTIFY_SETTINGS));
  await assertFails(get(ref(db(INSPECTOR), `adminNotificationSettings/${SUPERADMIN}`)));
  await assertFails(set(ref(db(INSPECTOR), `adminNotificationSettings/${SUPERADMIN}`), ADMIN_NOTIFY_SETTINGS));
});

await it('звичайний користувач налаштувань сповіщень не має', async () => {
  await assertFails(set(ref(db(ORDINARY_VIEWER), `adminNotificationSettings/${ORDINARY_VIEWER}`), ADMIN_NOTIFY_SETTINGS));
  await assertFails(get(ref(db(ORDINARY_VIEWER), `adminNotificationSettings/${SUPERADMIN}`)));
});

await it('у налаштування лягають лише відомі частоти й булеві канали', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `adminNotificationSettings/${SUPERADMIN}`), { ...ADMIN_NOTIFY_SETTINGS, events: { like: 'every-minute' } }));
  await assertFails(set(ref(db(SUPERADMIN), `adminNotificationSettings/${SUPERADMIN}`), { ...ADMIN_NOTIFY_SETTINGS, channels: { telegram: 'yes' } }));
  await assertFails(set(ref(db(SUPERADMIN), `adminNotificationSettings/${SUPERADMIN}`), { ...ADMIN_NOTIFY_SETTINGS, chatId: '555' }));
});

await it('журнал активності читають адміни й інспектор, пише лише сервер', async () => {
  await assertSucceeds(get(ref(db(SUPERADMIN), 'adminActivity/events')));
  await assertSucceeds(get(ref(db(INSPECTOR), 'adminActivity/events')));
  await assertFails(get(ref(db(ORDINARY_VIEWER), 'adminActivity/events')));
  await assertFails(set(ref(db(SUPERADMIN), 'adminActivity/events/x'), { t: 1, type: 'like' }));
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'adminActivity/events/x'), { t: 1, type: 'like' }));
});

describe('pushTokens — токени push-сповіщень пристроїв');

// Токен пристрою пише й знімає лише власник акаунта; читає вузол лише
// функція сповіщень (Admin SDK), тож чужі токени не видно нікому.
const PUSH_TOKEN = 'fcmTokenAbcdefghijklmnopqrstuvwxyz0123456789:APA91b-test_token';

// Push отримують лише адміни (сповіщення про активність користувачів), тож
// записати токен може лише адмін; зняти свій — кожен (токени з тестових днів).
await it('адмін пише й знімає свій токен, чужий — ні', async () => {
  await assertSucceeds(set(ref(db(SUPERADMIN), `pushTokens/${SUPERADMIN}/${PUSH_TOKEN}`), { at: serverTimestamp() }));
  await assertSucceeds(remove(ref(db(SUPERADMIN), `pushTokens/${SUPERADMIN}/${PUSH_TOKEN}`)));
  await assertFails(set(ref(db(SUPERADMIN), `pushTokens/${OUTSIDER}/${PUSH_TOKEN}`), { at: 1 }));
});

await it('звичайний користувач токена не записує, але свій старий знімає', async () => {
  await assertFails(set(ref(db(ORDINARY_VIEWER), `pushTokens/${ORDINARY_VIEWER}/${PUSH_TOKEN}`), { at: serverTimestamp() }));
  await assertSucceeds(remove(ref(db(ORDINARY_VIEWER), `pushTokens/${ORDINARY_VIEWER}/${PUSH_TOKEN}`)));
  await assertFails(set(ref(db(ORDINARY_VIEWER), `pushTokens/${OUTSIDER}/${PUSH_TOKEN}`), { at: 1 }));
});

await it('токени не читає ніхто з клієнтів, і власник теж', async () => {
  await assertFails(get(ref(db(ORDINARY_VIEWER), `pushTokens/${ORDINARY_VIEWER}`)));
  await assertFails(get(ref(db(SUPERADMIN), 'pushTokens')));
  await assertFails(get(ref(db(INSPECTOR), `pushTokens/${ORDINARY_VIEWER}`)));
});

await it('у запис токена лягає лише час', async () => {
  await assertFails(set(ref(db(SUPERADMIN), `pushTokens/${SUPERADMIN}/${PUSH_TOKEN}`), { at: 1, name: 'Оксана' }));
  await assertFails(set(ref(db(SUPERADMIN), `pushTokens/${SUPERADMIN}/${PUSH_TOKEN}`), { at: 'x' }));
  await assertFails(set(ref(db(SUPERADMIN), `pushTokens/${SUPERADMIN}/short`), { at: 1 }));
  await assertFails(set(ref(db(SUPERADMIN), `pushTokens/${SUPERADMIN}`), { [PUSH_TOKEN]: { at: 1 } }));
});

describe('сповіщення про лайки й Telegram — лише функції');

await it('likeNotifications і telegramAccounts клієнтам закриті', async () => {
  for (const uid of [SUPERADMIN, INSPECTOR, ORDINARY_VIEWER]) {
    await assertFails(get(ref(db(uid), `likeNotifications/${ORDINARY_VIEWER}`)));
    await assertFails(get(ref(db(uid), 'telegramAccounts')));
  }
  await assertFails(set(ref(db(ORDINARY_VIEWER), `likeNotifications/${ORDINARY_VIEWER}/count`), 99));
  await assertFails(set(ref(db(ORDINARY_VIEWER), 'telegramAccounts/555'), { uid: ORDINARY_VIEWER }));
});

describe('legacy /users закрито для всіх');

// Вузол видалено з правил: ні читати, ні писати його не може ніхто, зокрема
// адміни й інспектор. Поки він був відкритий будь-якій ролі, крім `ed`,
// агенція читала через нього повне тіло схованої анкети разом з контактами.
await it('legacy /users не читає й не пише ніхто', async () => {
  for (const uid of [SUPERADMIN, INSPECTOR, MATCHING_VIEWER, ORDINARY_VIEWER, OUTSIDER]) {
    await assertFails(get(ref(db(uid), 'users')));
    await assertFails(get(ref(db(uid), `users/${HIDDEN_CARD}`)));
  }
  await assertFails(get(ref(db(HIDDEN_CARD), `users/${HIDDEN_CARD}`)));
  await assertFails(set(ref(db(SUPERADMIN), `users/${CARD}/name`), 'x'));
  await assertFails(set(ref(db(SELF_SERVE), `users/${SELF_SERVE}`), { name: 'x' }));
});

await it('корінь бази закритий', () =>
  assertFails(get(ref(db(SUPERADMIN), '/'))));

describe('єдине сховище пропозицій — один чинний писач');

const proposalWriterPath = 'profileProposalControl/activeWriter';
const liveProposalRoot = 'multiData/profileProposals/live';
const liveCreatePath = (author, cardId) => `${liveProposalRoot}/heads/create/${author}/${cardId}`;
const liveUpdatePath = (author, cardId) => `${liveProposalRoot}/heads/update/${cardId}/${author}`;
const setProposalWriter = value => testEnv.withSecurityRulesDisabled(
  context => set(ref(context.database(), proposalWriterPath), value),
);
const prepareCutover = cardId => {
  const publication = makePublicationFixture(cardId);
  return { ...publication, livePath: liveCreatePath(ORDINARY_VIEWER, cardId) };
};

await it('перемикач читає лише авторизований клієнт, змінює сервер, а без нього сховище закрите', async () => {
  const { livePath, pending } = prepareCutover('cutoverLegacy01');
  const author = db(ORDINARY_VIEWER);
  const admin = db(SUPERADMIN);
  for (const mode of [null, 'legacy']) {
    await setProposalWriter(mode);
    await assertFails(set(ref(author, livePath), pending));
    await assertFails(get(ref(admin, livePath)));
  }
  await assertSucceeds(get(ref(author, proposalWriterPath)));
  await assertFails(get(ref(testEnv.unauthenticatedContext().database(), proposalWriterPath)));
  await assertFails(get(ref(admin, 'profileProposalControl')));
  await assertFails(set(ref(admin, proposalWriterPath), 'unified'));
  await assertFails(update(ref(author), { [proposalWriterPath]: 'unified', [livePath]: pending }));
});

await it('старих вузлів пропозицій немає: їх не читає й не пише навіть адмін', async () => {
  await setProposalWriter('legacy');
  const admin = db(SUPERADMIN);
  for (const node of [
    'profileMutations', 'profileMutationOwners', 'profileMutationHistory', 'profileIdentityClaims',
    'edits', 'editsByEditor', 'editsHistory', 'editsContributors',
  ]) {
    await assertFails(get(ref(admin, `multiData/${node}`)));
    await assertFails(set(ref(admin, `multiData/${node}/a/b`), 1));
  }
});

await it('пауза блокує пропозиції та дозволяє пошук за власним канонічним id', async () => {
  const { livePath, pending } = prepareCutover('cutoverFrozen01');
  const author = db(ORDINARY_VIEWER);
  const admin = db(SUPERADMIN);
  const searchPath = 'searchId/380509781001/phone';
  await setProposalWriter('unified');
  await assertSucceeds(set(ref(author, livePath), pending));
  await assertSucceeds(set(ref(author, searchPath), pending.cardId));
  await setProposalWriter('frozen');
  await assertFails(set(ref(admin, livePath), { ...pending, revision: 2 }));
  await assertFails(remove(ref(author, livePath)));
  await assertFails(remove(ref(author, searchPath)));
  await assertFails(set(ref(author, 'searchId/380509781002/phone'), pending.cardId));
  const canonicalAlias = ref(author, 'searchId/380509781003/phone');
  await assertSucceeds(set(canonicalAlias, ORDINARY_VIEWER));
  await assertSucceeds(remove(canonicalAlias));
});

await it('помилковий стан не відкриває жоден шлях до пропозицій', async () => {
  const { livePath, pending } = prepareCutover('cutoverBadMode01');
  const admin = db(SUPERADMIN);
  for (const mode of ['unexpected', { value: 'legacy' }]) {
    await setProposalWriter(mode);
    await assertFails(get(ref(admin, livePath)));
    await assertFails(set(ref(admin, livePath), pending));
  }
});

await it('активний шлях відкриває точну чернетку та незалежні права автора й інспектора', async () => {
  await setProposalWriter('unified');
  // Далі рахуємо права з порожнього сховища.
  await testEnv.withSecurityRulesDisabled(context => remove(ref(context.database(), liveProposalRoot)));
  const { livePath, pending } = prepareCutover('cutoverCreate01');
  const author = db(ORDINARY_VIEWER);
  const inspector = db(proposalInspector);
  const admin = db(SUPERADMIN);
  const viewer = db(OUTSIDER);
  const ownerPath = `${liveProposalRoot}/owners/${pending.cardId}`;
  const privateCopyPath = 'multiData/profileProposals/records/cutover-private-copy';
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), privateCopyPath), pending));
  await assertFails(get(ref(admin, privateCopyPath)));
  await assertFails(get(ref(viewer, livePath)));
  await assertFails(set(ref(author, livePath), { ...pending, operation: 'update', status: 'draft' }));
  await assertFails(set(ref(author, livePath), { ...pending, createdBy: OUTSIDER }));
  await assertFails(set(ref(author, livePath), { ...pending, data: { accessLevel: 'admin' } }));
  await assertSucceeds(set(ref(author, livePath), pending));
  await assertSucceeds(set(ref(author, ownerPath), ORDINARY_VIEWER));
  await assertSucceeds(get(ref(viewer, ownerPath)));
  // Повний запис чернетки (з контактами) сторонньому закритий: йому видно
  // картку чернетки — лише поля проєкції.
  await assertFails(get(ref(viewer, livePath)));
  await assertFails(get(ref(viewer, `${liveProposalRoot}/heads/create/${ORDINARY_VIEWER}`)));
  const draftCardPath = `${liveProposalRoot}/cards/${pending.cardId}`;
  const draftCard = {
    name: 'Олена', city: 'Київ', role: 'ed', createdBy: ORDINARY_VIEWER,
    status: pending.status, revision: pending.revision, updatedAt: 1,
    ...(pending.proposalId ? { proposalId: pending.proposalId } : {}),
  };
  // Картка привʼязана до запису: інший статус, ревізія чи ID пропозиції —
  // відмова, щоб картка не обіцяла того, чого в чернетці немає.
  await assertFails(set(ref(author, draftCardPath), { ...draftCard, status: 'private' }));
  await assertFails(set(ref(author, draftCardPath), { ...draftCard, revision: Number(pending.revision) + 5 }));
  await assertFails(set(ref(author, draftCardPath), { ...draftCard, proposalId: 'forged' }));
  await assertFails(set(ref(viewer, draftCardPath), { ...draftCard, createdBy: OUTSIDER }));
  await assertFails(set(ref(viewer, draftCardPath), draftCard));
  await assertFails(set(ref(author, draftCardPath), { ...draftCard, phone: '380509781010' }));
  await assertFails(set(ref(author, draftCardPath), { ...draftCard, createdBy: OUTSIDER }));
  await assertSucceeds(set(ref(author, draftCardPath), draftCard));
  await assertSucceeds(get(ref(viewer, draftCardPath)));
  await assertFails(get(ref(viewer, `${liveProposalRoot}/cards`)));
  await assertSucceeds(get(ref(inspector, `${liveProposalRoot}/heads/create`)));
  await assertFails(update(ref(inspector, livePath), { status: 'private', revision: 2 }));
  const ownInspector = liveCreatePath(proposalInspector, 'cutoverInspector01');
  await assertSucceeds(set(ref(inspector, ownInspector), { ...pending, cardId: 'cutoverInspector01', createdBy: proposalInspector }));
  await assertSucceeds(update(ref(admin, livePath), { status: 'private', revision: 2 }));
  await assertSucceeds(update(ref(admin, draftCardPath), { status: 'private', revision: 2 }));
  // Поки під id є готова анкета, картку чернетки не пише навіть автор.
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), `profileDetails/${pending.cardId}`), { name: 'x' }));
  await assertFails(update(ref(author, draftCardPath), { updatedAt: 2 }));
  await testEnv.withSecurityRulesDisabled(context => remove(ref(context.database(), `profileDetails/${pending.cardId}`)));
  await assertFails(get(ref(viewer, livePath)));
  await assertFails(get(ref(viewer, ownerPath)));
  // Повернута автору чернетка лишається видимою на рівні картки.
  await assertSucceeds(get(ref(viewer, draftCardPath)));
  await assertSucceeds(get(ref(author, livePath)));
  await assertSucceeds(update(ref(author, livePath), { status: 'pendingReview', revision: 3 }));
});

await it('автори доповнюють окремі записи і читають лише свої дані та індекси', async () => {
  await setProposalWriter('unified');
  const author = db(ORDINARY_VIEWER);
  const other = db(OUTSIDER);
  const inspector = db(proposalInspector);
  const overlay = { ...proposalOverlay(CARD), proposal: null };
  const proposal = { id: 'cutover-managed', revision: 1, createdAt: 1, originalValues: '{}', replacements: '{}' };
  const path = liveUpdatePath(ORDINARY_VIEWER, CARD);
  const rosterPath = `${liveProposalRoot}/contributors/${CARD}`;
  const indexPath = `${liveProposalRoot}/targetsByEditor/${ORDINARY_VIEWER}/${CARD}`;
  await assertFails(set(ref(author, `${rosterPath}/${ORDINARY_VIEWER}`), 1));
  await assertFails(set(ref(author, indexPath), 1));
  await assertFails(set(ref(author, path), overlay));
  await assertFails(set(ref(author, path), { ...overlay, proposal: { ...proposal, status: 'accepted' } }));
  await assertFails(update(ref(author), { [path]: overlay, [`profileContacts/${CARD}/phone`]: '380509781010' }));
  await assertSucceeds(set(ref(author, path), { ...overlay, proposal }));
  await assertSucceeds(set(ref(author, indexPath), 1));
  await assertSucceeds(set(ref(author, `${rosterPath}/${ORDINARY_VIEWER}`), 1));
  await assertFails(set(ref(author, `${rosterPath}/${OUTSIDER}`), 1));
  await assertFails(get(ref(author, rosterPath)));
  await assertSucceeds(get(ref(inspector, rosterPath)));
  await assertFails(update(ref(author, path), { 'fields/phone': { added: ['380509781010'] } }));
  await assertSucceeds(update(ref(author, path), {
    'proposal/revision': 2, 'fields/phone': { added: ['380509781010'] },
  }));
  const migratedPath = liveUpdatePath(OUTSIDER, CARD);
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), migratedPath), { ...proposalOverlay(CARD, OUTSIDER), proposal: null }));
  await assertSucceeds(get(ref(other, migratedPath)));
  await assertFails(update(ref(other, migratedPath), { 'fields/phone': { added: ['380509781011'] } }));
  await assertSucceeds(update(ref(other, migratedPath), {
    proposal: { ...proposal, id: 'cutover-upgraded' }, 'fields/phone': { added: ['380509781011'] },
  }));
  await assertFails(get(ref(other, path)));
  await assertFails(get(ref(other, `${liveProposalRoot}/targetsByEditor/${ORDINARY_VIEWER}`)));
  await assertFails(get(ref(other, `${liveProposalRoot}/heads/update/${CARD}`)));
  await assertSucceeds(get(ref(inspector, `${liveProposalRoot}/heads/update`)));
  await assertFails(remove(ref(inspector, path)));
});

await it('інспектор доповнює наявну картку без проєкції matchingCards, звичайний читач — ні', async () => {
  await setProposalWriter('unified');
  // Заготовка контакту: є лише контакт, полів для підбору немає, тож
  // проєкції `matchingCards` не існує. Інспектор читає всі вузли анкет, тож
  // і доповнити таку картку може; рішення про застосування лишається за адміном.
  const stubCard = 'contactStubCard01';
  await testEnv.withSecurityRulesDisabled(context => set(ref(context.database(), `profileContacts/${stubCard}`), { telegram: 'УК СМ Заготовка' }));
  const proposal = { id: 'stub-overlay', revision: 1, createdAt: 1, originalValues: '{}', replacements: '{}' };
  const overlayFor = editor => ({ ...proposalOverlay(stubCard, editor), proposal });
  await assertSucceeds(set(ref(db(proposalInspector), liveUpdatePath(proposalInspector, stubCard)), overlayFor(proposalInspector)));
  await assertFails(set(ref(db(ORDINARY_VIEWER), liveUpdatePath(ORDINARY_VIEWER, stubCard)), overlayFor(ORDINARY_VIEWER)));
  // Ціль, якої немає в жодному вузлі анкети, інспектору не відкривається.
  const missingCard = 'missingStubCard01';
  await assertFails(set(ref(db(proposalInspector), liveUpdatePath(proposalInspector, missingCard)), { ...proposalOverlay(missingCard, proposalInspector), proposal }));
});

await it('спільний searchId приймає підставу тільки з активного сховища', async () => {
  await setProposalWriter('unified');
  const author = db(ORDINARY_VIEWER);
  const cardId = 'cutoverCreate01';
  const canonicalAndDraft = ref(author, 'searchId/380509781011/phone');
  await assertSucceeds(set(canonicalAndDraft, ORDINARY_VIEWER));
  await assertSucceeds(set(canonicalAndDraft, [ORDINARY_VIEWER, cardId]));
  await assertSucceeds(set(canonicalAndDraft, ORDINARY_VIEWER));
  await assertSucceeds(set(ref(author, 'searchId/380509781010/phone'), CARD));
  await assertFails(set(ref(author, 'searchId/380509781010/telegram'), CARD));
  const legacyOnly = 'cutoverLegacy01';
  await assertFails(set(ref(author, 'searchId/380509781012/phone'), legacyOnly));
  await assertFails(set(canonicalAndDraft, [ORDINARY_VIEWER, legacyOnly]));
  const claimPath = `${liveProposalRoot}/identityClaims/phone_380509781013`;
  await assertSucceeds(set(ref(author, claimPath), cardId));
  await assertFails(set(ref(db(OUTSIDER), claimPath), 'outbid'));
});

await it('власник активної чернетки керує її дописувачами, а старий покажчик не відкриває ціль', async () => {
  await setProposalWriter('unified');
  const author = db(ORDINARY_VIEWER);
  const contributor = db(OUTSIDER);
  const cardId = 'cutoverCreate01';
  const metadata = { id: 'cutover-linked', revision: 1, createdAt: 1, originalValues: '{}', replacements: '{}' };
  const linked = liveUpdatePath(OUTSIDER, cardId);
  await assertFails(set(ref(contributor, liveUpdatePath(OUTSIDER, 'cutoverFrozen01')), {
    ...proposalOverlay('cutoverFrozen01', OUTSIDER), proposal: metadata,
  }));
  await assertSucceeds(set(ref(contributor, linked), { ...proposalOverlay(cardId, OUTSIDER), proposal: metadata }));
  await assertSucceeds(get(ref(author, `${liveProposalRoot}/heads/update/${cardId}`)));
  await assertSucceeds(set(ref(contributor, `${liveProposalRoot}/contributors/${cardId}/${OUTSIDER}`), 1));
  await assertSucceeds(get(ref(author, `${liveProposalRoot}/contributors/${cardId}`)));
  await assertSucceeds(remove(ref(author, linked)));
  await assertSucceeds(remove(ref(author, `${liveProposalRoot}/contributors/${cardId}`)));
  // Повернута автору чернетка лишається спільною: дописувач і далі додає
  // контакт, а знайти її можна за ним, не чекаючи адміна.
  await testEnv.withSecurityRulesDisabled(context => update(
    ref(context.database(), liveCreatePath(ORDINARY_VIEWER, cardId)), { status: 'private' },
  ));
  await assertSucceeds(set(ref(contributor, linked), { ...proposalOverlay(cardId, OUTSIDER), proposal: metadata }));
  await testEnv.withSecurityRulesDisabled(context => update(
    ref(context.database(), liveCreatePath(ORDINARY_VIEWER, cardId)), { status: 'pendingReview' },
  ));
});

await it('нова історія має операцію й ціль, а старі рішення лишаються закритими', async () => {
  await setProposalWriter('unified');
  const author = db(ORDINARY_VIEWER);
  const inspector = db(proposalInspector);
  const creation = 'cutoverCreate01';
  const createLog = `${liveProposalRoot}/history/create/${creation}`;
  const updateLog = `${liveProposalRoot}/history/update/${CARD}`;
  const entry = {
    editorUserId: ORDINARY_VIEWER, actorUid: ORDINARY_VIEWER, action: 'edit',
    fieldName: 'name', change: { from: '', to: 'Ім’я' }, at: 1, revision: 1,
  };
  await assertFails(set(ref(author, `${createLog}/missing-operation`), { ...entry, cardId: creation }));
  await assertFails(set(ref(author, `${createLog}/wrong-operation`), { ...entry, cardId: creation, operation: 'update' }));
  await assertSucceeds(set(ref(author, `${createLog}/edit`), { ...entry, cardId: creation, operation: 'create' }));
  const edit = { ...entry, cardUserId: CARD, cardId: CARD, operation: 'update' };
  await assertFails(set(ref(author, `${updateLog}/wrong-target`), { ...edit, cardId: creation }));
  await assertFails(set(ref(author, `${updateLog}/forged-decision`), { ...edit, action: 'accept' }));
  await assertSucceeds(set(ref(author, `${updateLog}/edit`), edit));
  await assertFails(get(ref(author, createLog)));
  await assertSucceeds(get(ref(inspector, createLog)));
  await assertSucceeds(get(ref(inspector, updateLog)));
  await assertFails(remove(ref(inspector, `${updateLog}/edit`)));
});

await it('у новому сховищі лише повний адмін завершує зарезервовану публікацію один раз', async () => {
  await setProposalWriter('unified');
  const { livePath, pending, publishing } = prepareCutover('cutoverPublish01');
  const author = db(ORDINARY_VIEWER);
  const admin = db(SUPERADMIN);
  const publication = {
    [livePath]: { ...publishing, status: 'accepted' },
    [`profileDetails/${pending.cardId}/surname`]: 'Нова анкета',
  };
  await assertSucceeds(set(ref(author, livePath), pending));
  await assertFails(set(ref(author, livePath), publishing));
  await assertFails(set(ref(db(proposalInspector), livePath), publishing));
  await assertSucceeds(set(ref(admin, livePath), publishing));
  await assertFails(update(ref(author), publication));
  await assertSucceeds(update(ref(admin), publication));
  await assertFails(update(ref(admin), publication));
});

await it('журнал рішень: додає й стирає повний адмін, читає ще інспектор, решті закрито', async () => {
  const root = `multiData/profileProposals/live/decisions/${CARD}`;
  const decision = { cardId: CARD, operation: 'create', action: 'publish', editorUserId: ORDINARY_VIEWER, actorUid: SUPERADMIN, at: Date.now() };
  const review = { ...decision, operation: 'update', action: 'reject', fieldName: 'city', value: 'Київ' };
  const admin = db(SUPERADMIN);
  await assertSucceeds(set(ref(admin, `${root}/a`), decision));
  await assertSucceeds(set(ref(admin, `${root}/b`), review));
  // Запис незмінний, поодинці не стирається, чуже імʼя в ньому неможливе.
  await assertFails(set(ref(admin, `${root}/a/action`), 'return'));
  await assertFails(remove(ref(admin, `${root}/a`)));
  await assertFails(set(ref(admin, `${root}/c`), { ...decision, actorUid: ORDINARY_VIEWER }));
  await assertFails(set(ref(admin, `${root}/c`), { ...decision, action: 'accept' }));
  await assertFails(set(ref(admin, `${root}/c`), { ...review, fieldName: null }));
  await assertFails(set(ref(admin, `${root}/c`), { ...review, extra: 'x' }));
  await assertFails(set(ref(admin, `${root}/c`), { ...review, value: 'x'.repeat(2001) }));
  for (const [uid, reads] of [[SUPERADMIN, true], [proposalInspector, true], [ORDINARY_VIEWER, false], [CARD, false]]) {
    await (reads ? assertSucceeds : assertFails)(get(ref(db(uid), root)));
  }
  for (const uid of [proposalInspector, ORDINARY_VIEWER]) {
    await assertFails(set(ref(db(uid), `${root}/d`), { ...decision, actorUid: uid }));
    await assertFails(remove(ref(db(uid), root)));
  }
  await assertSucceeds(remove(ref(admin, root)));
});

await it('після злиття чернетку бачить і править головний акаунт, а другорядний — ні', async () => {
  await setProposalWriter('unified');
  const { transferProposals } = createRequire(import.meta.url)('../functions/proposalTransfer.js');
  const { livePath, pending } = prepareCutover('mergedDraft01');
  await assertSucceeds(set(ref(db(ORDINARY_VIEWER), livePath), pending));
  await testEnv.withSecurityRulesDisabled(async context => {
    const root = context.database();
    const outcome = await transferProposals({
      read: async path => (await get(ref(root, path))).val(),
      update: updates => update(ref(root), updates),
    }, { from: ORDINARY_VIEWER, to: OUTSIDER, now: Date.now() });
    if (!outcome.moved) throw new Error('чернетку не перенесено');
  });
  const movedPath = liveCreatePath(OUTSIDER, pending.cardId);
  const moved = (await assertSucceeds(get(ref(db(OUTSIDER), movedPath)))).val();
  const { transferredAt, ...record } = moved;
  await assertSucceeds(set(ref(db(OUTSIDER), movedPath), { ...record, revision: record.revision + 1 }));
  await assertFails(get(ref(db(ORDINARY_VIEWER), movedPath)));
  await assertFails(set(ref(db(ORDINARY_VIEWER), livePath), pending));
});

await testEnv.cleanup();

console.log(results.join('\n'));
console.log(`\n${failures ? `${failures} FAILED` : 'усі перевірки пройдено'} `
  + `(${results.filter(line => line.startsWith('  ')).length} перевірок)`);
process.exit(failures ? 1 : 0);
