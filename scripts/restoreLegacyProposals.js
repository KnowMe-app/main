#!/usr/bin/env node
/**
 * Етап 6 перебудови даних (`docs/data-layer-rebuild-plan.md`): пропозиції зі
 * старих вузлів, яких нове сховище не бачило, — у чергу розгляду.
 *
 * Production запустили з порожнім `live`, тож старе не розглядав ніхто.
 * Старі вузли лишаються на місці: їхнє видалення — окремий крок.
 *
 * Переносимо лише однозначне. Чернетку, чий контакт уже має інша анкета,
 * пропозицію автора без акаунта, розгляд, що триває, і зайняте місце лише
 * рахуємо. Правки, які автор сам прибрав і які лишились тільки в журналі, не
 * повертаємо. Перед записом джерело звіряється з копією, місце — з порожнім.
 *
 * Друкує лише кількості: журнал GitHub Actions публічного репозиторію читає
 * будь-хто. Доступ — Admin SDK із `functions/`.
 *
 *   node scripts/restoreLegacyProposals.js copy <файл>    копія й звіт, без записів у базу
 *   node scripts/restoreLegacyProposals.js restore <файл> перенесення за цією копією
 */
const fs = require('node:fs');
const path = require('node:path');

// Модулі застосунку посилаються один на одного від `src/` (`components/…`).
process.env.NODE_PATH = path.resolve(__dirname, '../src');
require('node:module').Module._initPaths();
// Вмикає транспіляцію `src/` для чистих модулів застосунку нижче.
require('./profileProposalMigration');
const { buildProfileDraftCard } = require('../src/utils/profileDraftCard');
const { isPlainObject, normalizeOverlayFields } = require('../src/utils/profileFieldChanges');
const { PROFILE_NODES } = require('../src/utils/profileNodeSchema');
const { LEGACY_PROFILE_PROPOSAL_PATHS: OLD, PROFILE_PROPOSAL_LIVE, UNIFIED_PROFILE_PROPOSAL_PATHS: LIVE } = require('../src/utils/profileProposalStoragePaths');
const { readLegacyCreateProposal, readLegacyUpdateProposal } = require('../src/utils/profileProposalLegacyRecords');
const {
  SEARCH_ID_INDEXED_FIELDS, appendSearchIdEntryId, buildSearchIdClaimKey, buildSearchIdEntryPath, describeSearchIdRecord,
  readSearchIdEntryIds,
} = require('../src/utils/searchKeyUtils');

const entries = value => (isPlainObject(value) ? Object.entries(value) : []);
const list = value => (Array.isArray(value) ? value : value == null ? [] : [value]);
const ordered = value => (Array.isArray(value) ? value.map(ordered) : isPlainObject(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value);
const same = (a, b) => JSON.stringify(ordered(a ?? null)) === JSON.stringify(ordered(b ?? null));
const leaf = node => node.slice('multiData/'.length);

const indexRecords = pairs => pairs
  .filter(([field]) => SEARCH_ID_INDEXED_FIELDS.has(field))
  .flatMap(([field, value]) => list(value).map(item => describeSearchIdRecord({ [field]: item })).filter(Boolean))
  .filter(record => Buffer.byteLength(record.valueKey, 'utf8') <= 768);

const overlayPairs = fields => entries(normalizeOverlayFields(fields)).map(([field, change]) => (
  [field, 'to' in change ? change.to : change.added]
));

const historyUpdates = (rows, operation, cardId, matches = () => true) => Object.fromEntries(entries(rows)
  .filter(([, entry]) => isPlainObject(entry) && matches(entry))
  .map(([id, entry]) => [
    `${operation === 'create' ? LIVE.createHistory : LIVE.updateHistory}/${cardId}/${id}`, { ...entry, operation, cardId },
  ]));

const createDatabaseView = deps => {
  const exists = async route => (await deps.read(route)) != null;
  const isProfile = async id => (await Promise.all(Object.values(PROFILE_NODES).map(node => exists(`${node}/${id}`)))).some(Boolean);
  return {
    exists,
    isProfile,
    isTaken: async id => (await exists(`${LIVE.owners}/${id}`)) || (await exists(`${PROFILE_PROPOSAL_LIVE}/cards/${id}`)) || isProfile(id),
  };
};

const planDraft = async (deps, view, { author, cardId, record, history, now, contested }) => {
  const proposal = readLegacyCreateProposal(record, { creatorUid: author, cardId });
  if (!proposal || !['pendingReview', 'private'].includes(record.status) || record.deleting || record.publicationAttemptId) return 'unclear';
  if (await view.exists(`${LIVE.create}/${author}/${cardId}`)) return 'alreadyThere';
  if (contested) return 'contested';
  if (await view.isTaken(cardId)) return 'taken';
  if (!(await deps.userExists(author))) return 'noAuthor';

  const pairs = entries(proposal.data);
  const contacts = indexRecords(pairs.filter(([field]) => field !== 'name' && field !== 'surname'));
  for (const contact of contacts) {
    const ids = readSearchIdEntryIds(await deps.read(buildSearchIdEntryPath(contact.valueKey, contact.field)));
    for (const id of ids) if (id !== cardId && await view.isTaken(id)) return 'duplicate';
  }
  // Ключі заявок виводимо з контактів: `identityKeys` писав клієнт, а Admin SDK
  // обходить правила, тож чужий рядок тут став би довільним шляхом.
  const identityKeys = contacts.map(contact => buildSearchIdClaimKey(contact.field, contact.valueKey))
    .filter(key => Buffer.byteLength(key, 'utf8') <= 700);
  for (const key of identityKeys) {
    const owner = await deps.read(`${LIVE.identityClaims}/${key}`);
    if (owner != null && owner !== cardId) return 'duplicate';
  }

  const head = {
    ...record, cardId, operation: 'create', createdBy: author, revision: proposal.revision || 1,
    proposalId: proposal.id, identityKeys, transferredAt: now,
  };
  return {
    target: `${LIVE.create}/${author}/${cardId}`,
    updates: {
      [`${LIVE.create}/${author}/${cardId}`]: head,
      [`${LIVE.owners}/${cardId}`]: author,
      [`${PROFILE_PROPOSAL_LIVE}/cards/${cardId}`]: buildProfileDraftCard(cardId, head),
      ...Object.fromEntries(identityKeys.map(key => [`${LIVE.identityClaims}/${key}`, cardId])),
      ...historyUpdates(history, 'create', cardId),
    },
    search: indexRecords(pairs),
  };
};

const planOverlay = async (deps, view, { author, cardId, record, history, now }) => {
  const target = `${LIVE.update}/${cardId}/${author}`;
  if (!readLegacyUpdateProposal(record, { cardId, editorUid: author }) || record.reviewClaim) return 'unclear';
  if (await view.exists(target)) return 'alreadyThere';
  if (!(await view.isProfile(cardId)) && !(await view.exists(`${LIVE.owners}/${cardId}`))) return 'noCard';
  if (!(await deps.userExists(author))) return 'noAuthor';
  const stamp = Number(record.updatedAt) || now;
  return {
    target,
    updates: {
      [target]: { ...record, cardUserId: cardId, editorUserId: author, transferredAt: now },
      [`${LIVE.byEditor}/${author}/${cardId}`]: stamp,
      [`${LIVE.contributors}/${cardId}/${author}`]: stamp,
      ...historyUpdates(history, 'update', cardId, entry => entry.editorUserId === author),
    },
    // Значення «лише для адмінів» у спільний пошук не потрапляють.
    search: record.adminOnly === true ? [] : indexRecords(overlayPairs(record.fields)),
  };
};

/**
 * @param {{ read: Function, update: Function, transaction: Function, userExists: Function }} deps
 * @param {{ copy: object, now: number, write?: boolean }} options `copy` — старі вузли (`multiData` без префікса)
 */
const restoreLegacyProposals = async (deps, { copy, now, write = false }) => {
  if ((await deps.read('profileProposalControl/activeWriter')) !== 'unified') throw new Error('Нове сховище не чинне');
  const view = createDatabaseView(deps);
  const drafts = entries(copy[leaf(OLD.create)]).flatMap(([author, cards]) => entries(cards)
    // Опублікована чи відхилена чернетка вже має рішення.
    .filter(([, record]) => !['accepted', 'archived', 'rejected'].includes(record?.status))
    .map(([cardId, record]) => ({
      author, cardId, record, now, history: copy[leaf(OLD.createHistory)]?.[cardId], source: `${OLD.create}/${author}/${cardId}`,
    })));
  const overlays = entries(copy[leaf(OLD.update)]).flatMap(([cardId, editors]) => entries(editors).map(([author, record]) => ({
    author, cardId, record, now, history: copy[leaf(OLD.updateHistory)]?.[cardId], source: `${OLD.update}/${cardId}/${author}`,
  })));

  // Дві чернетки під одним номером або інший автор у покажчику: чия вона,
  // вирішує людина, а не порядок обходу.
  drafts.forEach(item => {
    const owner = copy[leaf(OLD.owners)]?.[item.cardId];
    item.contested = (owner != null && owner !== item.author) || drafts.some(other => other !== item && other.cardId === item.cardId);
  });

  const report = {};
  for (const [kind, items, plan] of [['Чернетки', drafts, planDraft], ['Доповнення', overlays, planOverlay]]) {
    const counts = { total: items.length, ready: 0, moved: 0 };
    for (const item of items) {
      const outcome = item.record?.restoredAt ? 'restored' : await plan(deps, view, item);
      if (typeof outcome === 'string') {
        counts[outcome] = (counts[outcome] || 0) + 1;
      } else {
        counts.ready += 1;
        if (write) {
          const [source, target] = await Promise.all([deps.read(item.source), deps.read(outcome.target)]);
          if (!same(source, item.record) || target != null) {
            counts.changed = (counts.changed || 0) + 1;
          } else {
            // Індекс — транзакціями: той самий ключ паралельно пише застосунок.
            // І до пропозиції: після збою повтор допише решту.
            for (const { valueKey, field } of outcome.search) {
              await deps.transaction(buildSearchIdEntryPath(valueKey, field), current => appendSearchIdEntryId(current, item.cardId));
            }
            // Позначка в старому записі лягає тим самим записом: без неї повторний
            // запуск повернув би в чергу те, що вже розглянули чи видалили.
            await deps.update({ ...outcome.updates, [`${item.source}/restoredAt`]: item.now });
            if ((await deps.read(outcome.target)) == null) throw new Error('Запис не підтверджено');
            counts.moved += 1;
          }
        }
      }
    }
    report[kind] = counts;
  }
  return report;
};

const LABELS = {
  total: 'не завершено у старих вузлах',
  ready: 'можна перенести',
  moved: 'перенесено',
  restored: 'перенесено раніше',
  alreadyThere: 'уже є в новому сховищі',
  taken: 'під цим номером уже є анкета або чернетка',
  contested: 'кілька авторів на одну картку: звірити вручну',
  duplicate: 'контакт уже має інша анкета: звірити вручну',
  noAuthor: 'автор більше не має акаунта',
  noCard: 'картки більше немає',
  unclear: 'неясний стан або розгляд триває',
  changed: 'змінилось після копії',
};

const formatRestoreReport = report => ['| Що | Стан | Кількість |', '|---|---|---|', ...Object.entries(report).flatMap(([kind, counts]) => (
  Object.entries(counts).map(([key, count]) => `| ${kind} | ${LABELS[key]} | ${count} |`)
))].join('\n');

const connect = () => {
  // SDK сам пише в консоль попередження зі шляхом, а в `searchId` шлях — це
  // контакт людини. Власні повідомлення друкуємо повз консоль.
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) console[method] = () => {};
  const load = name => require(require.resolve(name, { paths: [path.resolve(__dirname, '../functions')] }));
  const { applicationDefault, initializeApp } = load('firebase-admin/app');
  const app = initializeApp({ credential: applicationDefault(), databaseURL: process.env.DATABASE_URL });
  const database = load('firebase-admin/database').getDatabase(app);
  const auth = load('firebase-admin/auth').getAuth(app);
  return {
    read: async route => (await database.ref(route).get()).val(),
    update: updates => database.ref().update(updates),
    transaction: (route, change) => database.ref(route).transaction(change),
    userExists: uid => auth.getUser(uid).then(() => true, error => {
      if (error?.code === 'auth/user-not-found') return false;
      throw error;
    }),
  };
};

const main = async ([mode, file]) => {
  if (!['copy', 'restore'].includes(mode) || !file || !process.env.DATABASE_URL) {
    throw new Error('Usage: DATABASE_URL=… restoreLegacyProposals.js copy|restore <file>');
  }
  const deps = connect();
  if (mode === 'copy') {
    const nodes = await Promise.all(Object.values(OLD).map(async node => [leaf(node), await deps.read(node)]));
    fs.writeFileSync(file, JSON.stringify(Object.fromEntries(nodes)), { mode: 0o600 });
  }
  const copy = JSON.parse(fs.readFileSync(file, 'utf8'));
  const report = await restoreLegacyProposals(deps, { copy, now: Date.now(), write: mode === 'restore' });
  process.stdout.write(`${formatRestoreReport(report)}\n`);
};

module.exports = { formatRestoreReport, restoreLegacyProposals };

if (require.main === module) {
  main(process.argv.slice(2)).then(() => process.stdout.write('', () => process.exit(0)), error => {
    // Повідомлення SDK може містити шлях із id, а журнал публічний.
    const known = /^(Usage|Нове сховище|Запис не)/.test(error?.message || '');
    const code = /^[\w/-]{1,60}$/.test(error?.code || '') ? error.code : 'невідомо';
    process.stderr.write(`${known ? error.message : `Збій: ${code}`}\n`, () => process.exit(1));
  });
}
