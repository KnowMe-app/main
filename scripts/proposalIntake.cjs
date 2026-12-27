#!/usr/bin/env node
/*
 * Імпорт партії даних (Telegram-група тощо) як ПРОПОЗИЦІЙ інспектора.
 *
 * Пише справжнім кодом застосунку (profileProposalService, buildEditorProposal)
 * у unified-сховище від імені інспектора: firebase-admin з
 * databaseAuthVariableOverride, тож правила бази діють як для нього, а адмін
 * бачить автора й вирішує сам. Правила й порядок — docs/telegram-chat-intake.md
 * («Runner»). Персональні дані — лише у файлах плану й логу поза репозиторієм.
 *
 *   node scripts/proposalIntake.cjs --plan <plan.json> --log <log.json> [--dry]
 *
 * Потрібні змінні (значення не друкуються): FIREBASE_PRIVATE_KEY,
 * FIREBASE_CLIENT_EMAIL, REACT_APP_PROJECT_ID, REACT_APP_DATABASE_URL.
 *
 * Пункт плану (масив):
 *   { key, cardId?, changes: { поле: значення | [значення] }, note? }
 *   cardId є  → доповнення наявної картки: новий оверлей або ДОПИС у наявний
 *               оверлей інспектора (лише відсутні значення; поле, якого в
 *               наявному оверлеї вже немає, тобто розібране адміном, — не
 *               повертається, а потрапляє у звіт як skipped);
 *   cardId нема → нова чернетка; повторний запуск дописує в неї ж (лог).
 * telegram: лінки на повідомлення групи йдуть першими (orderTelegram).
 */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { parseArgs } = require('node:util');

const ROOT = path.resolve(__dirname, '..');
const INSPECTOR_UID = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';
// Нотатка інспектора лежить під карткою окремо від особистих нотаток адмінів
// (`multiData/comments`) — той самий шлях, що `src/utils/inspectorNotes.js`.
const inspectorNotePath = cardId => `multiData/inspectorNotes/${cardId}`;

// ---------- чисті функції (тести: scripts/proposalIntake.test.cjs) ----------

const asList = value => (Array.isArray(value) ? value : (value == null || value === '' ? [] : [value]));
const isTelegramMessageLink = value => /^https?:\/\/t\.me\/c\/\d+\/\d+/i.test(String(value ?? '').trim());
const telegramIdLabel = value => {
  const match = String(value ?? '').trim().match(/^tg:\/\/user\?id=(\d{5,15})$/i);
  return match ? `id${match[1]}` : String(value ?? '').trim();
};

/** Лінки першими, далі решта в поданому порядку; `tg://user?id=N` → `idN`; без дублів. */
const orderTelegram = values => {
  const seen = new Set();
  const clean = asList(values).map(telegramIdLabel).filter(value => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
  return [...clean.filter(isTelegramMessageLink), ...clean.filter(value => !isTelegramMessageLink(value))];
};

const TELEGRAM_LINK_LIMIT = 10;

/**
 * Не більше `limit` лінків на повідомлення (`https://t.me/c/...`) у telegram
 * картки: з нових лишаємо лише стільки лінків, скільки вільних місць після
 * наявних (картка + пропозиція). Інші значення (нік, idN) — без обмежень.
 */
const capTelegramLinks = (values, existing, limit = TELEGRAM_LINK_LIMIT) => {
  const have = new Set(asList(existing).map(String).filter(isTelegramMessageLink));
  let room = Math.max(0, limit - have.size);
  let dropped = 0;
  const kept = asList(values).filter(value => {
    if (!isTelegramMessageLink(value) || have.has(String(value))) return true;
    if (room > 0) {
      room -= 1;
      have.add(String(value));
      return true;
    }
    dropped += 1;
    return false;
  });
  return { values: kept, dropped };
};

/** Чого з бажаного ще немає ні в картці, ні в наявній пропозиції. */
const missingValues = (wanted, ...present) => {
  const have = new Set(present.flatMap(asList).map(String));
  return asList(wanted).filter(value => !have.has(String(value)));
};

/**
 * Допис у наявний оверлей інспектора: лише нові значення. Значення, які
 * інспектор колись уже пропонував (`proposedBefore`: лог + історія картки),
 * не повертаємо: їх відсутність в оверлеї означає рішення адміна. Поле, якого
 * в оверлеї немає, але значення в ньому нові (нова партія), повертається у
 * `fresh` — раннер будує для нього зміну так само, як для нового оверлея.
 * Скалярну заміну `{from, to}` не чіпаємо й явно звітуємо в `pending`,
 * щоб нове значення не зникло мовчки.
 */
const extendOverlayChanges = (currentChanges, wanted, card, proposedBefore = {}) => {
  const next = { ...currentChanges };
  const added = {};
  const skipped = [];
  const pending = [];
  const proposed = {};
  const fresh = {};
  let linksDropped = 0;
  const capped = (field, extra, existing) => {
    if (field !== 'telegram') return extra;
    const { values, dropped } = capTelegramLinks(extra, existing);
    linksDropped += dropped;
    return values;
  };
  Object.entries(wanted).forEach(([field, value]) => {
    const change = currentChanges[field];
    if (!change) {
      // Поля немає в оверлеї: або адмін його розібрав (значення пропонувались
      // раніше — не повертаємо), або це нові дані партії — їх додаємо.
      const missing = missingValues(value, card?.[field], proposedBefore[field]);
      const extra = capped(field, missing, card?.[field]);
      if (extra.length) fresh[field] = extra; else if (!missing.length) skipped.push(field);
      return;
    }
    if (!Array.isArray(change.added)) {
      if (missingValues(value, change.to, card?.[field], proposedBefore[field]).length) pending.push(field);
      return;
    }
    proposed[field] = asList(change.added);
    const extra = capped(
      field,
      missingValues(value, change.added, card?.[field], proposedBefore[field]),
      [...asList(card?.[field]), ...asList(change.added)],
    );
    if (!extra.length) return;
    const merged = field === 'telegram' ? orderTelegram([...extra, ...change.added]) : [...change.added, ...extra];
    next[field] = { ...change, added: merged };
    added[field] = extra.length;
    proposed[field] = [...proposed[field], ...extra];
  });
  return { changes: next, added, skipped, pending, proposed, fresh, linksDropped };
};

/** Значення поля для buildEditorProposal: картка + нові, telegram — лінки першими. */
const editsFor = (card, wanted) => Object.fromEntries(Object.entries(wanted).map(([field, values]) => [
  field,
  field === 'telegram' ? orderTelegram([...values, ...asList(card?.[field])]) : [...asList(card?.[field]), ...values],
]));

/** Значення, які інспектор уже пропонував картці, з журналу історії. */
const proposedFromHistory = (entries, uid) => {
  const out = {};
  Object.values(entries || {}).forEach(entry => {
    if ((entry?.actorUid ?? entry?.editorUserId) !== uid || !entry.fieldName) return;
    const change = entry.change || {};
    out[entry.fieldName] = [...new Set([...asList(out[entry.fieldName]), ...asList(change.added), ...asList(change.to)].map(String))];
  });
  return out;
};

/**
 * Нові поля в наявний оверлей: зміна й база (`originalValues`) з
 * buildEditorProposal — без бази перевірка конфлікту при схваленні
 * порівнювала б із уже зміненою карткою.
 */
const mergeFreshChanges = (changes, originalValues, built, fresh) => {
  const added = {};
  const nextOriginal = { ...(originalValues || {}) };
  Object.keys(fresh).forEach(field => {
    if (!built?.changes?.[field]) return;
    changes[field] = built.changes[field];
    if (built.originalValues && Object.prototype.hasOwnProperty.call(built.originalValues, field)) {
      nextOriginal[field] = built.originalValues[field];
    }
    added[field] = fresh[field].length;
  });
  return { originalValues: nextOriginal, added };
};

const mergeProposed = (before = {}, now = {}) => {
  const out = { ...before };
  Object.entries(now).forEach(([field, values]) => {
    out[field] = [...new Set([...asList(before[field]), ...asList(values)].map(String))];
  });
  return out;
};

// ---------- запуск ----------

// `uid` — від чийого імені пише раннер (правила бази діють як для нього);
// типово інспектор. `scripts/programImport.cjs` пише як адмін.
const bootstrap = ({ uid = INSPECTOR_UID, appName = 'proposal-intake' } = {}) => {
  for (const name of ['FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL', 'REACT_APP_PROJECT_ID', 'REACT_APP_DATABASE_URL']) {
    if (!process.env[name]) throw new Error(`Missing env ${name}`);
  }
  process.env.NODE_ENV = 'test';
  process.env.BABEL_ENV = 'test';
  const fnReq = Module.createRequire(path.join(ROOT, 'functions/package.json'));
  const rootReq = Module.createRequire(path.join(ROOT, 'package.json'));
  const { initializeApp, cert } = fnReq('firebase-admin/app');
  const { getDatabase } = fnReq('firebase-admin/database');
  const adminDbModule = fnReq('@firebase/database');
  const app = initializeApp({
    credential: cert({
      projectId: process.env.REACT_APP_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    }),
    databaseURL: process.env.REACT_APP_DATABASE_URL,
    databaseAuthVariableOverride: { uid },
  }, appName);
  const db = getDatabase(app)._delegate;
  const user = { uid };
  const realAuth = rootReq('firebase/auth');
  const overrides = {
    'firebase/database': { ...adminDbModule, getDatabase: () => db },
    'firebase/auth': {
      ...realAuth,
      getAuth: () => ({ currentUser: user, onAuthStateChanged: () => () => {} }),
      onAuthStateChanged: (auth, callback) => { if (callback) callback(user); return () => {}; },
    },
  };
  const originalLoad = Module._load;
  Module._load = function load(request, ...rest) {
    return overrides[request] || originalLoad.call(this, request, ...rest);
  };
  for (const ext of ['.css', '.scss', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp3']) {
    require.extensions[ext] = (module, file) => { module.exports = path.basename(file); };
  }
  process.env.NODE_PATH = path.join(ROOT, 'src');
  Module._initPaths();
  rootReq('@babel/register')({
    presets: [rootReq.resolve('babel-preset-react-app')],
    extensions: ['.js', '.jsx'],
    only: [file => file.startsWith(path.join(ROOT, 'src'))],
    cache: false,
  });
  const src = file => require(path.join(ROOT, 'src', file));
  return {
    db,
    adminDbModule,
    fetchUserById: src('components/config').fetchUserById,
    service: src('utils/profileProposalRepository').profileProposalService,
    buildEditorProposal: src('utils/profileProposalEditor').buildEditorProposal,
    reserveProfileCardId: src('utils/profileMutations').reserveProfileCardId,
    updateHistoryPath: src('utils/profileProposalStoragePaths').profileProposalPaths.updateHistory,
    schema: src('utils/profileNodeSchema'),
    historyQueue: src('utils/pregnancyHistoryQueue'),
  };
};

// Рядок-джерело нотатки: «ДД.ММ.РРРР | <лінк або #id> | поле | «цитата»».
const NOTE_SOURCE_RE = /^\d{2}\.\d{2}\.\d{4} \| (\S+) \| ([^|]+?) \| /;
const noteSourceKey = line => {
  const match = String(line).trim().match(NOTE_SOURCE_RE);
  return match ? `${match[1]}|${match[2].trim()}` : '';
};
/**
 * Лише нове з нотатки партії: рядок-джерело з тим самим повідомленням і полем,
 * що вже є в нотатці картки, і дослівний повтор рядка «- …» відкидаються.
 * Лишились тільки заголовки («[чернетка-аналіз …]») — дописувати нічого.
 */
const freshNoteText = (previous, note) => {
  const oldLines = String(previous ?? '').split('\n').map(line => line.trim());
  const oldKeys = new Set(oldLines.map(noteSourceKey).filter(Boolean));
  const oldText = new Set(oldLines.filter(Boolean));
  const kept = String(note ?? '').split('\n').filter(line => {
    const key = noteSourceKey(line);
    if (key) return !oldKeys.has(key);
    return !(line.trim().startsWith('- ') && oldText.has(line.trim()));
  });
  const meaningful = kept.some(line => line.trim() && !line.trim().startsWith('['));
  return meaningful ? kept.join('\n').trim() : '';
};

/**
 * Правки власної нотатки інспектора: { from, to } — дослівний рядок, що вже є в
 * нотатці рівно один раз, і його нова редакція (порожня — рядок прибрати).
 * Нотатка лише бота, на анкету не впливає; рядок, якого немає чи який
 * повторюється, зупиняє всю правку цієї нотатки — без вгадування.
 */
const applyNoteEdits = (text, edits) => {
  const lines = String(text ?? '').split('\n');
  asList(edits).forEach(({ from, to } = {}) => {
    const wanted = String(from ?? '').trim();
    const hits = wanted ? lines.flatMap((line, index) => (line.trim() === wanted ? [index] : [])) : [];
    if (hits.length !== 1) {
      throw new Error(`note edit: line ${hits.length ? 'repeats' : 'not found'}: ${wanted.slice(0, 60)}`);
    }
    const next = String(to ?? '').trim();
    if (next) lines[hits[0]] = next;
    else lines.splice(hits[0], 1);
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

const appendNote = async ({ db, adminDbModule }, cardId, note, edits) => {
  if (!note && !asList(edits).length) return 'none';
  const noteRef = adminDbModule.ref(db, inspectorNotePath(cardId));
  const current = (await adminDbModule.get(noteRef)).val();
  const stored = typeof current?.text === 'string' ? current.text.trim() : '';
  const previous = applyNoteEdits(stored, edits);
  const fresh = note ? freshNoteText(previous, note) : '';
  if (!fresh && previous === stored) return 'present';
  const text = [previous, fresh].filter(Boolean).join('\n\n');
  // Правки (`noteEdits` з `to: ""`) можуть зняти всі рядки: порожнього тексту
  // правила `multiData/inspectorNotes` не приймають, тож запис знімається.
  if (!text) {
    await adminDbModule.remove(noteRef);
    return 'removed';
  }
  await adminDbModule.set(noteRef, { text, updatedAt: Date.now() });
  if (previous !== stored) return fresh ? 'edited+appended' : 'edited';
  return previous ? 'appended' : 'created';
};

// Мітка «перескласти історію вагітностей» (`multiData/pregnancyHistoryQueue`):
// репродуктивні ключі рядків-джерел і поля анкети, від яких історія залежить.
const HISTORY_KEYS = new Set(['transfer', 'pregnancy', 'loss', 'delivery', 'complication', 'stimulation', 'opu', 'program']);
const HISTORY_FIELDS = new Set(['lastDelivery', 'lastCycle', 'ownKids', 'csection', 'experience']);
const queueKeysOfItem = item => [...new Set([
  ...String(item?.note ?? '').split('\n').map(line => noteSourceKey(line).split('|')[1]?.replace(/#\d+$/, '')).filter(key => HISTORY_KEYS.has(key)),
  ...Object.keys(item?.changes || {}).filter(field => HISTORY_FIELDS.has(field)),
])];
const NOTE_CHANGED = new Set(['created', 'appended', 'edited', 'edited+appended']);
// Нове — це змінена нотатка або додане поле; самі лише контакти історії не стосуються.
const needsQueueMark = result => NOTE_CHANGED.has(result.note) || [
  ...(Array.isArray(result.fields) ? result.fields : []), ...Object.keys(result.added || {}),
].some(field => field !== 'telegram');
const writeQueueMark = async ({ db, adminDbModule, historyQueue }, cardId, mark) => {
  const markRef = adminDbModule.ref(db, historyQueue.pregnancyHistoryQueuePath(cardId));
  const current = (await adminDbModule.get(markRef)).val();
  await adminDbModule.set(markRef, historyQueue.mergeQueueMark(current, { updatedAt: Date.now(), ...mark }));
};

// Ключі плану: лише поля анкети зі схеми (profileNodeSchema). Службові й
// технічні поля (publish, getInTouch, доступи, входи) та вигадані ключі
// зупиняють увесь запуск до першого запису — адмін не мусить їх відловлювати.
const INTAKE_FIELD_NODES = new Set(['matchingCards', 'profileDetails', 'profileContacts']);
// userRole — старе імʼя ролі, з якого картка рахує role; lastCycle живе в profileWorkflow.
const INTAKE_EXTRA_FIELDS = new Set(['lastCycle', 'userRole']);
const INTAKE_BLOCKED_FIELDS = new Set([
  'publish', 'getInTouch', 'lastLogin', 'lastLogin2', 'lastAction', 'cycleStatus',
  'photos', 'userId', 'password', 'godMode', 'myComment',
]);
const planFieldProblems = (plan, ownerOf) => asList(plan).flatMap(item => (
  Object.keys(item?.changes || {})
    .filter(field => INTAKE_BLOCKED_FIELDS.has(field) || !(
      INTAKE_FIELD_NODES.has(ownerOf(field)) || INTAKE_EXTRA_FIELDS.has(field)
    ))
    .map(field => ({ key: item.key, field }))
));

const withTelegramOrder = changes => (
  changes.telegram ? { ...changes, telegram: orderTelegram(changes.telegram) } : changes
);

const runItem = async (ctx, item, logEntry, dry) => {
  const { service, fetchUserById, buildEditorProposal, reserveProfileCardId } = ctx;
  const changes = withTelegramOrder(item.changes || {});
  const cardId = item.cardId || logEntry?.cardId;
  const withDropped = (result, dropped) => (dropped ? { ...result, linksDropped: dropped } : result);

  if (!item.cardId) {
    if (cardId) {
      const draft = await service.getDraft({ operation: 'create', cardId, createdBy: INSPECTOR_UID });
      if (draft && draft.status !== 'accepted') {
        const data = { ...draft.data };
        const added = {};
        let dropped = 0;
        Object.entries(changes).forEach(([field, value]) => {
          let extra = missingValues(value, data[field]);
          if (field === 'telegram') {
            const cap = capTelegramLinks(extra, data[field]);
            extra = cap.values;
            dropped += cap.dropped;
          }
          if (!extra.length) return;
          data[field] = field === 'telegram' ? orderTelegram([...extra, ...asList(data[field])]) : [...asList(data[field]), ...extra];
          if (data[field].length === 1) [data[field]] = data[field];
          added[field] = extra.length;
        });
        if (Object.keys(added).length && !dry) await service.saveDraft({ ...draft, data }, { expected: draft });
        return withDropped({ action: 'draft-extend', cardId, added }, dropped);
      }
      if (!draft) throw new Error(`logged draft ${cardId} is gone — check before recreating`);
      return runItem(ctx, { ...item, cardId }, logEntry, dry); // опубліковано → оверлей
    }
    const cap = changes.telegram ? capTelegramLinks(changes.telegram, []) : { dropped: 0 };
    const draftChanges = cap.dropped ? { ...changes, telegram: cap.values } : changes;
    if (dry) return withDropped({ action: 'draft-new', fields: Object.keys(draftChanges) }, cap.dropped);
    const newId = reserveProfileCardId();
    const locator = { operation: 'create', cardId: newId, createdBy: INSPECTOR_UID };
    const proposal = buildEditorProposal({ locator, expected: null, base: {}, visible: {} }, draftChanges);
    await service.createDraft(proposal);
    return withDropped({ action: 'draft-new', cardId: newId, fields: Object.keys(draftChanges) }, cap.dropped);
  }

  const card = await fetchUserById(cardId, { includePhotos: false });
  if (!card) throw new Error('card not readable');
  const locator = { operation: 'update', cardId, createdBy: INSPECTOR_UID };
  const history = (await ctx.adminDbModule.get(ctx.adminDbModule.ref(ctx.db, `${ctx.updateHistoryPath}/${cardId}`))).val();
  const before = mergeProposed(proposedFromHistory(history, INSPECTOR_UID), logEntry?.proposed);
  const current = await service.getDraft(locator);
  if (current) {
    const { changes: next, added, skipped, pending, proposed, fresh, linksDropped } = extendOverlayChanges(
      current.changes || {}, changes, card, before,
    );
    let originalValues = current.originalValues;
    if (Object.keys(fresh).length) {
      const built = buildEditorProposal({ locator, expected: null, base: card, visible: card, rawBase: card }, editsFor(card, fresh));
      const merged = mergeFreshChanges(next, originalValues, built, fresh);
      originalValues = merged.originalValues;
      Object.entries(merged.added).forEach(([field, count]) => { added[field] = count; proposed[field] = fresh[field]; });
    }
    if (Object.keys(added).length && !dry) {
      await service.saveDraft({ ...current, changes: next, originalValues }, { expected: current });
    }
    return withDropped({ action: 'overlay-extend', cardId, added, skipped, pending, proposed }, linksDropped);
  }
  let dropped = 0;
  const wanted = Object.fromEntries(Object.entries(changes)
    .map(([field, value]) => {
      const missing = missingValues(value, card[field], before[field]);
      if (field !== 'telegram') return [field, missing];
      const cap = capTelegramLinks(missing, card[field]);
      dropped += cap.dropped;
      return [field, cap.values];
    })
    .filter(([, values]) => values.length));
  // Оверлей зник (адмін розібрав) — новий лише з тим, чого ще не пропонували.
  if (!Object.keys(wanted).length) {
    return logEntry?.overlayCreated || Object.keys(before).length
      ? { action: 'overlay-settled-by-admin', cardId, skipped: Object.keys(changes) }
      : withDropped({ action: 'card-has-all', cardId }, dropped);
  }
  const edits = editsFor(card, wanted);
  if (dry) return withDropped({ action: 'overlay-new', cardId, fields: Object.keys(edits) }, dropped);
  const proposal = buildEditorProposal({ locator, expected: null, base: card, visible: card, rawBase: card }, edits);
  if (!proposal) return { action: 'card-has-all', cardId };
  await service.createDraft(proposal);
  return withDropped({ action: 'overlay-new', cardId, fields: Object.keys(edits), overlayCreated: true, proposed: wanted }, dropped);
};

const main = async () => {
  const { values } = parseArgs({ options: { plan: { type: 'string' }, log: { type: 'string' }, dry: { type: 'boolean' } } });
  if (!values.plan || !values.log) throw new Error('Usage: --plan <plan.json> --log <log.json> [--dry]');
  const plan = JSON.parse(fs.readFileSync(values.plan, 'utf8'));
  const log = fs.existsSync(values.log) ? JSON.parse(fs.readFileSync(values.log, 'utf8')) : {};
  const ctx = bootstrap();
  const problems = planFieldProblems(plan, ctx.schema.resolveFieldOwnerNode);
  if (problems.length) {
    throw new Error(`plan has non-profile fields, nothing written: ${problems.map(({ key, field }) => `${key}.${field}`).join(', ')}`);
  }
  const summary = {};
  for (const item of plan) {
    const previous = log[item.key] || {};
    let result;
    try {
      // eslint-disable-next-line no-await-in-loop
      result = await runItem(ctx, item, previous, values.dry);
    } catch (error) {
      result = { action: 'error', error: `${error.code || ''} ${error.message}`.trim() };
    }
    if (!values.dry && result.cardId) {
      // Нотатка окремо: її збій не має стерти cardId щойно створеної чернетки,
      // інакше повторний запуск створить дублікат.
      try {
        // eslint-disable-next-line no-await-in-loop
        result.note = await appendNote(ctx, result.cardId, item.note, item.noteEdits);
      } catch (error) {
        result.noteError = `${error.code || ''} ${error.message}`.trim();
        console.log(item.key, 'note failed:', result.noteError);
      }
      if (needsQueueMark(result)) {
        result.historyKeys = queueKeysOfItem(item).join(',');
        try {
          // eslint-disable-next-line no-await-in-loop
          await writeQueueMark(ctx, result.cardId, { keys: result.historyKeys, source: path.basename(path.dirname(path.resolve(values.log))) });
          result.historyMark = 'set';
        } catch (error) {
          // Дані вже записано: мітку доставить `history:queue -- seed --log`.
          result.historyMark = 'failed';
          console.log(item.key, 'history mark failed:', `${error.code || ''} ${error.message}`.trim());
        }
      }
    }
    summary[result.action] = (summary[result.action] || 0) + 1;
    if (!values.dry) {
      log[item.key] = {
        ...previous,
        ...result,
        proposed: mergeProposed(previous.proposed, result.proposed),
        overlayCreated: previous.overlayCreated || result.overlayCreated || result.action === 'overlay-extend',
        linksDropped: result.linksDropped || undefined, // лише цього запуску
        at: Date.now(),
      };
      fs.writeFileSync(values.log, JSON.stringify(log, null, 2));
    }
    if (result.action === 'error') console.log(item.key, result.error);
    else if (values.dry) {
      const { action, cardId: id, added: add, fields, skipped, pending, linksDropped } = result;
      console.log(item.key, action, id || '', JSON.stringify({ add: add || fields, skipped, pending, linksDropped }));
    }
  }
  console.log(values.dry ? 'DRY' : 'WRITE', JSON.stringify(summary));
};

if (require.main === module) {
  main().then(() => process.exit(0), error => { console.error('FATAL', error.message); process.exit(1); });
}

module.exports = { bootstrap, INSPECTOR_UID, inspectorNotePath, appendNote, queueKeysOfItem, needsQueueMark, writeQueueMark, planFieldProblems, freshNoteText, applyNoteEdits, TELEGRAM_LINK_LIMIT, capTelegramLinks, mergeFreshChanges, orderTelegram, missingValues, extendOverlayChanges, mergeProposed, proposedFromHistory, editsFor, isTelegramMessageLink, telegramIdLabel };
