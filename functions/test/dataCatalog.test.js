'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { DATA_CATALOG } = require('../dataCatalog');
const { purgeAccountData } = require('../accountDeletion');
const { OWNER_MULTIDATA_NODES, PROFILE_FIELD_NODES, WHOLE_NODES } = require('../accountMerge');
const { PROFILE_PROPOSAL_ARCHIVE, PROFILE_PROPOSAL_LIVE, UNIFIED_PROFILE_PROPOSAL_PATHS } = require('../profileProposalStorage');

const FUNCTIONS_DIR = path.join(__dirname, '..');
const { rules } = JSON.parse(fs.readFileSync(path.join(FUNCTIONS_DIR, '..', 'database.rules.json'), 'utf8'));

const staticPrefix = entryPath => entryPath.split('/{')[0];
const prefixes = DATA_CATALOG.map(entry => staticPrefix(entry.path));
const isCatalogued = node => prefixes.some(prefix => prefix === node || prefix.startsWith(`${node}/`) || node.startsWith(`${prefix}/`));
const childNodes = node => Object.keys(node).filter(key => !key.startsWith('.') && !key.startsWith('$'));

const ACTIONS = {
  onAccountDelete: ['remove', 'sweep', 'last', 'trigger', 'expire', 'keep'],
  onCardDelete: ['removeKeyed', 'sweep', 'trigger', 'notCovered', 'keep', 'none'],
  onAccountMerge: ['fill', 'move', 'write', 'rebuild', 'trigger', 'keep', 'none'],
  onDuplicateTransfer: ['fields', 'ownerMarks', 'mergeText', 'mergeCycles', 'copy', 'rebuild', 'trigger', 'none'],
};

test('каталог: відомі дії, без повторів, кожне «лишити» пояснено', () => {
  assert.equal(new Set(DATA_CATALOG.map(entry => entry.path)).size, DATA_CATALOG.length);
  DATA_CATALOG.forEach(entry => {
    assert.ok(entry.purpose && entry.readers.length, entry.path);
    Object.entries(ACTIONS).forEach(([field, allowed]) => assert.ok(allowed.includes(entry[field]), `${entry.path}: ${field}`));
    if (['keep', 'expire'].includes(entry.onAccountDelete)) assert.ok(entry.reason, `${entry.path}: reason`);
  });
});

test('кожен вузол із правил бази описано в каталозі', () => {
  const live = rules.multiData.profileProposals.live;
  const nodes = [
    ...childNodes(rules).filter(node => node !== 'multiData'),
    ...childNodes(rules.multiData).map(node => `multiData/${node}`),
    ...childNodes(live).filter(node => !['heads', 'history'].includes(node)).map(node => `${PROFILE_PROPOSAL_LIVE}/${node}`),
    ...['heads', 'history'].flatMap(group => childNodes(live[group]).map(node => `${PROFILE_PROPOSAL_LIVE}/${group}/${node}`)),
  ];
  assert.deepEqual(nodes.filter(node => !isCatalogued(node)), []);
});

test('кожен корінь, який називають функції, описано в каталозі', () => {
  const missing = [];
  fs.readdirSync(FUNCTIONS_DIR).filter(name => name.endsWith('.js')).forEach(name => {
    const source = fs.readFileSync(path.join(FUNCTIONS_DIR, name), 'utf8');
    for (const [, node] of source.matchAll(/const [A-Z_]*(?:_ROOT|_PATH|_OUTBOX) = '([^']+)'/g)) {
      if (node !== 'multiData' && !isCatalogued(node)) missing.push(`${name}: ${node}`);
    }
  });
  assert.deepEqual(missing, []);
});

test('злиття акаунтів доливає рівно ті вузли, які каталог позначив «fill»', () => {
  const fill = DATA_CATALOG.filter(entry => entry.onAccountMerge === 'fill').map(entry => staticPrefix(entry.path)).sort();
  assert.deepEqual(fill, [
    'matchingCards', ...PROFILE_FIELD_NODES, ...WHOLE_NODES, ...OWNER_MULTIDATA_NODES.map(node => `multiData/${node}`),
  ].sort());
});

/*
 * Поведінка: у базі лежить по запису людини на кожен вузол каталогу, який
 * очищення мусить стерти, і поруч — чужі. Після справжнього очищення
 * лишаються рівно чужі.
 */
const UID = 'abcdefghijklmnopqrst1234';
const DRAFT = '-Ndraft1';
const OTHER = 'otheraccountotheraccount1';
const CARD = 'AA0001';
const TOKEN = 'tokentokentoken1';
const draftHead = { operation: 'create', createdBy: UID, cardId: DRAFT };

// Вузли, де очищення спирається на вміст запису, а не лише на його адресу.
const OWN_VALUES = {
  'searchId/{value}/{field}': { 'searchId/380/phone': UID, 'searchId/381/phone': DRAFT },
  'multiData/profileMutations/{accountId}/{cardId}': { [`multiData/profileMutations/${UID}/${DRAFT}`]: draftHead },
  'multiData/profileIdentityClaims/{claimKey}': { 'multiData/profileIdentityClaims/own': UID },
  'multiData/profileMutationHistory/{cardId}/{eventId}': {
    [`multiData/profileMutationHistory/${DRAFT}/e`]: { actorUid: OTHER },
    [`multiData/profileMutationHistory/${CARD}/own`]: { actorUid: UID },
  },
  'multiData/editsHistory/{cardId}/{eventId}': {
    [`multiData/editsHistory/${UID}/e`]: { editorUserId: OTHER },
    [`multiData/editsHistory/${CARD}/own`]: { editorUserId: UID },
  },
  'multiData/profileProposals/records/{recordKey}': {
    [`${PROFILE_PROPOSAL_ARCHIVE}/records/own`]: { sourcePath: `multiData/profileMutations/${UID}/${DRAFT}` },
  },
  'multiData/profileProposals/unmapped/{recordKey}': {
    [`${PROFILE_PROPOSAL_ARCHIVE}/unmapped/own`]: { sourcePath: `multiData/profileMutations/${UID}/x` },
  },
  'multiData/profileProposals/history/{recordKey}': {
    [`${PROFILE_PROPOSAL_ARCHIVE}/history/own`]: { cardId: DRAFT },
  },
  'multiData/profileProposals/legacyRelationships': {
    [`${PROFILE_PROPOSAL_ARCHIVE}/legacyRelationships/profileMutationOwners/${DRAFT}`]: UID,
  },
  [`${UNIFIED_PROFILE_PROPOSAL_PATHS.create}/{accountId}/{cardId}`]: { [`${UNIFIED_PROFILE_PROPOSAL_PATHS.create}/${UID}/${DRAFT}`]: draftHead },
  [`${UNIFIED_PROFILE_PROPOSAL_PATHS.identityClaims}/{claimKey}`]: { [`${UNIFIED_PROFILE_PROPOSAL_PATHS.identityClaims}/own`]: DRAFT },
  [`${PROFILE_PROPOSAL_LIVE}/decisions/{cardId}`]: {
    [`${PROFILE_PROPOSAL_LIVE}/decisions/${DRAFT}/e`]: { editorUserId: OTHER },
    [`${PROFILE_PROPOSAL_LIVE}/decisions/${CARD}/own`]: { editorUserId: UID },
  },
  [`${UNIFIED_PROFILE_PROPOSAL_PATHS.owners}/{cardId}`]: { [`${UNIFIED_PROFILE_PROPOSAL_PATHS.owners}/${DRAFT}`]: UID },
  [`${UNIFIED_PROFILE_PROPOSAL_PATHS.createHistory}/{cardId}/{eventId}`]: {
    [`${UNIFIED_PROFILE_PROPOSAL_PATHS.createHistory}/${DRAFT}/e`]: { actorUid: OTHER },
    [`${UNIFIED_PROFILE_PROPOSAL_PATHS.createHistory}/${CARD}/own`]: { actorUid: UID },
  },
  [`${UNIFIED_PROFILE_PROPOSAL_PATHS.updateHistory}/{cardId}/{eventId}`]: {
    [`${UNIFIED_PROFILE_PROPOSAL_PATHS.updateHistory}/${UID}/e`]: { editorUserId: OTHER },
    [`${UNIFIED_PROFILE_PROPOSAL_PATHS.updateHistory}/${CARD}/own`]: { editorUserId: UID },
  },
  'multiData/profileMutationOwners/{cardId}': { [`multiData/profileMutationOwners/${DRAFT}`]: UID },
  'multiData/profileShareSlots/{accountId}': { [`multiData/profileShareSlots/${UID}/0`]: { token: TOKEN } },
  'profileShares/{token}': { [`profileShares/${TOKEN}`]: { owner: UID } },
  'comments/{cardId}/{commentId}': {
    [`comments/${UID}/about`]: { authorId: OTHER },
    [`comments/${CARD}/written`]: { authorId: UID },
  },
  'replies/{commentId}': { 'replies/written': { text: 'відповідь' } },
  'telegramAccounts/{telegramId}': { 'telegramAccounts/1': { uid: UID } },
  'adminActivity/events/{eventId}': { 'adminActivity/events/own': { actor: UID, card: CARD } },
  'adminActivity/dedup/{dedupKey}': { [`adminActivity/dedup/card_like~${UID}~${CARD}`]: 1 },
};

// Під цими картками id чернетки видав би її за опубліковану анкету.
const CANONICAL = ['matchingCards', 'profileDetails', 'profileContacts', 'profileWorkflow', 'profileTechnical'];
const fillPath = (entryPath, ids) => entryPath
  .replace('{accountId}', ids.account)
  .replace('{cardId}', ids.card)
  .replace(/\{(\w+)\}/g, (_match, name) => `any${name}`);

const ownRecords = entry => {
  if (OWN_VALUES[entry.path]) return OWN_VALUES[entry.path];
  const records = {};
  const hasAccount = entry.path.includes('{accountId}');
  const hasCard = entry.path.includes('{cardId}');
  assert.ok(hasAccount || hasCard, `${entry.path}: додайте приклад запису людини в OWN_VALUES`);
  const cards = CANONICAL.includes(staticPrefix(entry.path)) ? [UID] : [UID, DRAFT];
  if (hasAccount) records[fillPath(entry.path, { account: UID, card: CARD })] = { own: 1 };
  if (hasCard) cards.forEach(card => { records[fillPath(entry.path, { account: OTHER, card })] = { own: 1 }; });
  return records;
};

const createMemoryDatabase = () => {
  const root = {};
  const set = (target, value) => {
    const parts = target.split('/');
    const trail = [root];
    parts.slice(0, -1).forEach(part => {
      const parent = trail.at(-1);
      if (parent[part] === undefined && value !== null) parent[part] = {};
      trail.push(parent[part] ?? {});
    });
    if (value !== null) { trail.at(-1)[parts.at(-1)] = structuredClone(value); return; }
    delete trail.at(-1)[parts.at(-1)];
    // Як у RTDB: порожня гілка зникає.
    for (let index = trail.length - 1; index > 0 && !Object.keys(trail[index]).length; index -= 1) delete trail[index - 1][parts[index - 1]];
  };
  const get = target => structuredClone(target.split('/').reduce((node, part) => node?.[part], root) ?? null);
  return { root, set, get };
};

test('очищення акаунта не лишає людини в жодному вузлі, а чуже не чіпає', async () => {
  const db = createMemoryDatabase();
  const foreign = createMemoryDatabase();
  const purged = DATA_CATALOG.filter(entry => ['remove', 'sweep', 'last'].includes(entry.onAccountDelete));
  purged.forEach(entry => {
    Object.entries(ownRecords(entry)).forEach(([target, value]) => db.set(target, value));
    // Чужий запис у тому ж вузлі, де адреса називає акаунт чи картку.
    if (!/\{(accountId|cardId)\}/.test(entry.path)) return;
    const target = fillPath(entry.path, { account: OTHER, card: CARD });
    [db, foreign].forEach(base => base.set(target, { kept: 1 }));
  });

  const update = async updates => Object.entries(updates).forEach(([target, value]) => db.set(target, value));
  const result = await purgeAccountData({
    read: async target => db.get(target),
    update,
    deleteFiles: async () => {},
    deleteAuthUser: async () => {},
    getAuthUser: async () => { throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' }); },
  }, UID);

  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.draftIds, [DRAFT]);
  assert.deepEqual(db.root, foreign.root);
});
