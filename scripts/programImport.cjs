#!/usr/bin/env node
/*
 * Імпорт програм агенції з тексту (оголошення в Telegram тощо) у картку.
 *
 * Пише справжнім кодом застосунку від імені адміна (firebase-admin з
 * databaseAuthVariableOverride, правила бази діють як для адміна):
 * `importAgencyProgram` — програма за її `id` (повторний імпорт оновлює її на
 * тому ж місці), далі `planAgencyProgramsPublication` — публікується лише
 * анкета агенції, інші анкети людини лишаються схованими. Правила розбору
 * тексту в програму — docs/program-intake.md. Персональні дані не друкуються.
 *
 *   node scripts/programImport.cjs find --phone 0635933793
 *   node scripts/programImport.cjs import --plan <plan.json> [--dry]
 *
 * План (масив): [{ cardId, phone?, gaps?, programs: [ <обʼєкт програми>, ... ] }]
 * `gaps` — чого форма не вміщує: [{ key, title, example }] → облік у
 * docs/program-form-gaps.json; на порозі скрипт каже запропонувати зміну форми.
 * `phone` — номер з оголошення: стає останнім (поточним) у телефонах картки.
 * Потрібні змінні (значення не друкуються): FIREBASE_PRIVATE_KEY,
 * FIREBASE_CLIENT_EMAIL, REACT_APP_PROJECT_ID, REACT_APP_DATABASE_URL.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const ROOT = path.resolve(__dirname, '..');
const ADMIN_UID = '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2';
const PROGRAM_ID = /^[a-zA-Z0-9_-]{1,40}$/;

/** Помилки плану до будь-якого запису (тести: scripts/programImport.test.cjs). */
const planProblems = plan => {
  if (!Array.isArray(plan)) return ['план має бути масивом'];
  const problems = [];
  plan.forEach((item, index) => {
    const at = `пункт ${index + 1}`;
    if (!String(item?.cardId || '').trim()) problems.push(`${at}: немає cardId`);
    if (!Array.isArray(item?.programs) || !item.programs.length) problems.push(`${at}: немає programs`);
    const ids = new Set();
    (item?.programs || []).forEach(program => {
      if (!PROGRAM_ID.test(String(program?.id || ''))) problems.push(`${at}: id програми латиницею, до 40 знаків`);
      if (!['sm', 'ed'].includes(program?.type)) problems.push(`${at} ${program?.id}: type sm або ed`);
      if (ids.has(program?.id)) problems.push(`${at}: повтор id ${program.id}`);
      ids.add(program?.id);
    });
  });
  return problems;
};

/** Цифри телефону в міжнародному вигляді: `063…` → `38063…`. */
const phoneDigits = value => {
  const digits = String(value ?? '').replace(/\D/g, '');
  return /^0\d{9}$/.test(digits) ? `38${digits}` : digits;
};

/**
 * Телефон з оголошення стає поточним: стрічка показує **останній** елемент
 * масиву (`getCurrentValue`), тож знайдений номер переїжджає в кінець, у
 * збереженому вигляді, без дублів. Номера, якого в картці немає, не дописує
 * (`found: false`): новий контакт — це ще й ключ пошуку `searchId`, а не
 * перестановка.
 */
const moveContactPhoneLast = (stored, phone) => {
  const wanted = phoneDigits(phone);
  const list = Array.isArray(stored) ? stored : (stored == null || stored === '' ? [] : [stored]);
  const matches = list.filter(value => wanted && phoneDigits(value) === wanted);
  if (!matches.length) return { found: false, changed: false, value: stored };
  if (phoneDigits(list[list.length - 1]) === wanted && matches.length === 1) {
    return { found: true, changed: false, value: stored };
  }
  const value = [...list.filter(value => phoneDigits(value) !== wanted), matches[matches.length - 1]];
  return { found: true, changed: true, value };
};

const GAPS_LEDGER = path.join(ROOT, 'docs/program-form-gaps.json');
const GAP_KEY = /^[a-z0-9-]{2,40}$/;

/**
 * Облік того, чого форма програми не вміщує (`gaps` у пункті плану:
 * `[{ key, title, example }]`). Один пункт плану рахується раз на ключ.
 * `ready` — відкриті ключі, що дійшли до порогу: час запропонувати власниці
 * зміну форми (docs/program-intake.md, «Чого форма не вміщує»).
 */
const recordFormGaps = (ledger, items, date) => {
  const next = { threshold: 3, ...ledger, gaps: { ...(ledger?.gaps || {}) } };
  const ready = [];
  items.forEach(({ cardId, gaps }) => {
    const seen = new Set();
    (gaps || []).forEach(gap => {
      const key = String(gap?.key || '').trim();
      if (!GAP_KEY.test(key) || seen.has(key)) return;
      seen.add(key);
      const current = next.gaps[key] || { title: gap.title || key, status: 'open', count: 0, cards: [], examples: [], firstSeen: date };
      const cards = current.cards.includes(cardId) ? current.cards : [...current.cards, cardId];
      const example = String(gap.example || '').trim().slice(0, 120);
      const examples = example && !current.examples.includes(example) ? [...current.examples, example].slice(-5) : current.examples;
      next.gaps[key] = { ...current, title: current.title || gap.title || key, count: current.count + 1, cards, examples, lastSeen: date };
      const limit = Number(next.gaps[key].threshold) || next.threshold; // власний поріг виду, якщо власниця відклала
      if (next.gaps[key].status === 'open' && next.gaps[key].count >= limit && !ready.includes(key)) ready.push(key);
    });
  });
  return { ledger: next, ready };
};

const sameText = value => String(value ?? '').toLowerCase().replace(/[^a-zа-яіїєґ0-9]/gi, '');
const amountKey = payment => (payment?.amount ? `${payment.amount} ${payment.currency || ''}` : '');

/**
 * Можливі дублікати програми: те саме оголошення часто приходить від кількох
 * контактів чи в кількох пропозиціях. Дубль — той самий тип і та сама головна
 * сума (`final`), а ще збіг місця або щомісячної виплати. Та сама програма
 * тієї самої картки (той самий `id`) — це оновлення, не дубль. Не блокує
 * запис: власниця вирішує сама (docs/program-intake.md, «Дублікати»).
 */
const findProgramDuplicates = (cardId, program, existing) => (existing || [])
  .filter(other => !(other.cardId === cardId && other.program?.id === program?.id))
  .filter(other => other.program?.type === program?.type)
  .filter(other => amountKey(other.program?.payments?.final) && amountKey(other.program.payments.final) === amountKey(program?.payments?.final))
  .map(other => {
    const matches = ['final'];
    if (sameText(other.program.location) && sameText(other.program.location) === sameText(program.location)) matches.push('location');
    if (amountKey(other.program.payments?.monthly) && amountKey(other.program.payments.monthly) === amountKey(program.payments?.monthly)) matches.push('monthly');
    return { cardId: other.cardId, id: other.program.id, matches };
  })
  .filter(match => match.matches.length > 1);

const loadApp = () => {
  const { bootstrap } = require('./proposalIntake.cjs');
  const ctx = bootstrap({ uid: ADMIN_UID, appName: 'program-import' });
  const src = file => require(path.join(ROOT, 'src', file));
  const read = async refPath => (await ctx.adminDbModule.get(ctx.adminDbModule.ref(ctx.db, refPath))).val();
  const write = (refPath, value) => ctx.adminDbModule.set(ctx.adminDbModule.ref(ctx.db, refPath), value);
  return {
    read,
    write,
    searchKeys: src('utils/searchKeyUtils'),
    programs: src('utils/donorPrograms'),
    roles: src('utils/matchingPeerVisibility'),
    importAgencyProgram: src('components/programs/programsRemote').importAgencyProgram,
    updateDataInRealtimeDB: src('components/config').updateDataInRealtimeDB,
  };
};

const describeCard = async (app, cardId) => {
  const card = await app.read(`matchingCards/${cardId}`);
  const hiddenRoles = await app.read(`profileDetails/${cardId}/hiddenRoles`);
  const stored = await app.read(`multiData/programs/${cardId}`);
  return {
    cardId,
    roles: app.roles.listProfileRoles(card),
    hiddenRoles: hiddenRoles || '',
    inFeed: typeof card?.feedDate === 'string' && Boolean(card.feedDate),
    programsAt: card?.programsAt || null,
    programs: Object.keys(stored?.items || {}),
  };
};

/** Усі збережені програми всіх карток (картки з `programsAt`). */
const loadAllPrograms = async app => {
  const cards = (await app.read('matchingCards')) || {};
  const ids = Object.keys(cards).filter(id => cards[id]?.programsAt);
  const all = [];
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    const stored = await app.read(`multiData/programs/${id}`);
    Object.values(stored?.items || {}).forEach(program => all.push({ cardId: id, program }));
  }
  return all;
};

const runFind = async ({ phone }) => {
  if (!phone) throw new Error('Usage: find --phone <digits>');
  const app = loadApp();
  const digits = String(phone).replace(/\D/g, '');
  const variants = [...new Set([digits, digits.startsWith('0') ? `38${digits}` : digits])];
  const ids = new Set();
  for (const value of variants) {
    const key = app.searchKeys.buildSearchIdValueKey('phone', value);
    // eslint-disable-next-line no-await-in-loop
    const entry = key ? await app.read(`searchId/${key}`) : null;
    if (entry) app.searchKeys.readSearchIdEntryIds(entry).forEach(id => ids.add(id));
  }
  if (!ids.size) console.log('карток з цим телефоном немає');
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    console.log(JSON.stringify(await describeCard(app, id)));
  }
};

const runImport = async ({ plan: planPath, dry }) => {
  if (!planPath) throw new Error('Usage: import --plan <plan.json> [--dry]');
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const problems = planProblems(plan);
  if (problems.length) throw new Error(`План не пройшов перевірку:\n${problems.join('\n')}`);
  const app = loadApp();
  const known = await loadAllPrograms(app);
  const planned = plan.flatMap(item => item.programs.map(program => ({ cardId: item.cardId, program: app.programs.normalizeProgram(program) })));
  planned.forEach(({ cardId, program }) => {
    findProgramDuplicates(cardId, program, [...known, ...planned]).forEach(match => {
      console.log(`МОЖЛИВИЙ ДУБЛІКАТ: ${cardId}/${program.id} ≈ ${match.cardId}/${match.id} (збіг: ${match.matches.join(', ')}) — скажіть власниці`);
    });
  });
  for (const item of plan) {
    const normalized = item.programs.map(program => app.programs.normalizeProgram(program));
    const empty = normalized.filter(program => !app.programs.isProgramPresentable(program));
    if (empty.length) throw new Error(`${item.cardId}: порожня програма ${empty.map(program => program.id).join(', ')}`);
    if (dry) {
      normalized.forEach(program => console.log(JSON.stringify(program)));
      continue;
    }
    // Аватар зі Storage скрипт прочитати не може (Storage без входу), а
    // перебудова картки взяла б порожній — тож відомий аватар повертаємо.
    // eslint-disable-next-line no-await-in-loop
    const avatarBefore = await app.read(`matchingCards/${item.cardId}/avatar`);
    for (const program of item.programs) {
      // eslint-disable-next-line no-await-in-loop
      const { publication } = await app.importAgencyProgram(item.cardId, program);
      if (publication?.blocked) console.log(`${item.cardId}: агенцію не публікую (${publication.blocked === 'liked' ? 'анкету відкрито лише вподобаним' : 'картки немає'})`);
      else if (publication) {
        // Те саме, що форма адміна після імпорту: звичайне збереження анкети,
        // яке перебудовує картку (роль-рядок при цьому стає масивом).
        // eslint-disable-next-line no-await-in-loop
        await app.updateDataInRealtimeDB(item.cardId, publication, 'update');
      }
    }
    if (item.phone) {
      // eslint-disable-next-line no-await-in-loop
      const stored = await app.read(`profileContacts/${item.cardId}/phone`);
      const moved = moveContactPhoneLast(stored, item.phone);
      if (!moved.found) console.log(`${item.cardId}: телефону з оголошення в картці немає — не дописую, перевірте вручну`);
      // eslint-disable-next-line no-await-in-loop
      else if (moved.changed) await app.updateDataInRealtimeDB(item.cardId, { phone: moved.value }, 'update');
      console.log(`${item.cardId}: телефон з оголошення ${moved.found ? 'поточний (останній)' : 'не знайдено'}`);
    }
    // eslint-disable-next-line no-await-in-loop
    if (avatarBefore && !(await app.read(`matchingCards/${item.cardId}/avatar`))) await app.write(`matchingCards/${item.cardId}/avatar`, avatarBefore);
    // eslint-disable-next-line no-await-in-loop
    const after = await describeCard(app, item.cardId);
    console.log(JSON.stringify(after));
    const ok = after.inFeed && after.roles.includes('ag') && after.programsAt
      && item.programs.every(program => after.programs.includes(program.id));
    if (!ok) throw new Error(`${item.cardId}: програми записано, але картка агенції не в стрічці — перевірте вручну`);
  }
  if (dry) return;
  const ledgerBefore = fs.existsSync(GAPS_LEDGER) ? JSON.parse(fs.readFileSync(GAPS_LEDGER, 'utf8')) : {};
  const { ledger, ready } = recordFormGaps(ledgerBefore, plan, new Date().toISOString().slice(0, 10));
  fs.writeFileSync(GAPS_LEDGER, `${JSON.stringify(ledger, null, 2)}\n`);
  console.log(`нетипові вимоги записано в docs/program-form-gaps.json (${Object.keys(ledger.gaps).length} видів) — закомітьте файл`);
  ready.forEach(key => {
    const gap = ledger.gaps[key];
    console.log(`ЗАПРОПОНУЙТЕ ЗМІНУ ФОРМИ: «${gap.title}» — ${gap.count} разів (${gap.cards.length} карток)`);
  });
};

const main = async () => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { phone: { type: 'string' }, plan: { type: 'string' }, dry: { type: 'boolean' } },
  });
  if (positionals[0] === 'find') await runFind(values);
  else if (positionals[0] === 'import') await runImport(values);
  else throw new Error('Usage: programImport.cjs find --phone <digits> | import --plan <plan.json> [--dry]');
};

if (require.main === module) {
  main().then(() => process.exit(0)).catch(error => {
    console.error(error.message);
    // Свіжий контейнер: firebase-admin лежить у functions/, і без його
    // залежностей скрипт падає ще до запису.
    if (error.code === 'MODULE_NOT_FOUND' && /firebase-admin/.test(error.message)) {
      console.error('Спершу: (cd functions && npm install)');
    }
    process.exit(1);
  });
}

module.exports = { planProblems, moveContactPhoneLast, phoneDigits, recordFormGaps, findProgramDuplicates };
