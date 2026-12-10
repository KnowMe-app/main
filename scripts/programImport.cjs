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
 * План (масив): [{ cardId, programs: [ <обʼєкт програми>, ... ] }]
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
      if (publication?.blocked) console.log(`${item.cardId}: анкету відкрито лише вподобаним — агенцію не публікую`);
      else if (publication) {
        // Те саме, що форма адміна після імпорту: звичайне збереження анкети,
        // яке перебудовує картку (роль-рядок при цьому стає масивом).
        // eslint-disable-next-line no-await-in-loop
        await app.updateDataInRealtimeDB(item.cardId, publication, 'update');
      }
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
    process.exit(1);
  });
}

module.exports = { planProblems };
