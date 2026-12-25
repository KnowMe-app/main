const test = require('node:test');
const assert = require('node:assert/strict');
const { formatRestoreReport, restoreLegacyProposals } = require('./restoreLegacyProposals');

const createDb = initial => {
  const root = structuredClone(initial);
  const read = async route => structuredClone(route.split('/').reduce((node, key) => node?.[key], root) ?? null);
  return {
    root,
    writes: [],
    read,
    async update(updates) {
      this.writes.push(updates);
      for (const [route, value] of Object.entries(updates)) {
        const keys = route.split('/');
        const last = keys.pop();
        keys.reduce((node, key) => (node[key] ??= {}), root)[last] = structuredClone(value);
      }
    },
    async transaction(route, change) {
      const keys = route.split('/');
      const last = keys.pop();
      const parent = keys.reduce((node, key) => (node[key] ??= {}), root);
      parent[last] = change(parent[last] ?? null);
    },
    userExists: async uid => uid !== 'gone',
  };
};

const draft = (author, cardId, extra = {}) => ({
  operation: 'create', createdBy: author, cardId, status: 'pendingReview', revision: 2, updatedAt: 10,
  data: { userId: cardId, name: 'Тест', phone: '380500000001' }, identityKeys: ['phone_380500000001'], ...extra,
});
const seed = () => ({
  profileProposalControl: { activeWriter: 'unified' },
  matchingCards: { card: { name: 'Є' }, other: { name: 'Інша' } },
  searchId: { 380500000002: { phone: 'other' } },
  multiData: {
    profileMutations: {
      author: {
        d1: draft('author', 'd1'),
        twin: draft('author', 'twin', { data: { phone: '380500000002' }, identityKeys: [] }),
        card: draft('author', 'card'),
        done: draft('author', 'done', { status: 'accepted' }),
        busy: draft('author', 'busy', { status: 'publishing' }),
      },
      gone: { d2: draft('gone', 'd2', { data: {}, identityKeys: [] }) },
    },
    profileMutationHistory: { d1: { e1: { editorUserId: 'author', action: 'edit' } } },
    edits: {
      card: { author: { fields: { phone: { from: '', to: '380500000003' } }, updatedAt: 7 }, gone: { fields: { city: { from: '', to: 'К' } } } },
      nowhere: { author: { fields: { city: { from: '', to: 'К' } } } },
    },
    editsHistory: { card: { e2: { editorUserId: 'author' }, e3: { editorUserId: 'someone' } } },
  },
});
const copyOf = db => structuredClone(db.root.multiData);

test('копія лише рахує, перенесення пише однозначне, повтор нічого не змінює', async () => {
  const db = createDb(seed());
  const copy = copyOf(db);
  const dry = await restoreLegacyProposals(db, { copy, now: 99 });
  assert.equal(db.writes.length, 0);
  assert.deepEqual(dry, {
    'Чернетки': { total: 5, ready: 1, moved: 0, duplicate: 1, taken: 1, unclear: 1, noAuthor: 1 },
    'Доповнення': { total: 3, ready: 1, moved: 0, noAuthor: 1, noCard: 1 },
  });

  const done = await restoreLegacyProposals(db, { copy, now: 99, write: true });
  assert.equal(done['Чернетки'].moved, 1);
  assert.equal(done['Доповнення'].moved, 1);
  const { live } = db.root.multiData.profileProposals;
  assert.deepEqual(live.heads.create, { author: { d1: { ...draft('author', 'd1'), proposalId: 'legacy:create:author:d1', transferredAt: 99 } } });
  assert.equal(live.owners.d1, 'author');
  assert.equal(live.cards.d1.createdBy, 'author');
  assert.equal(live.cards.d1.phone, undefined);
  assert.equal(live.identityClaims.phone_380500000001, 'd1');
  assert.deepEqual(live.history.create.d1.e1, { editorUserId: 'author', action: 'edit', operation: 'create', cardId: 'd1' });
  assert.deepEqual(Object.keys(live.history.update.card), ['e2']);
  assert.deepEqual(live.targetsByEditor, { author: { card: 7 } });
  assert.deepEqual(live.contributors, { card: { author: 7 } });
  assert.equal(db.root.searchId[380500000001].phone, 'd1');
  assert.equal(db.root.searchId[380500000003].phone, 'card');
  // Старі вузли на місці, додалась лише позначка.
  copy.profileMutations.author.d1.restoredAt = 99;
  copy.edits.card.author.restoredAt = 99;
  assert.deepEqual({ ...db.root.multiData, profileProposals: undefined }, { ...copy, profileProposals: undefined });

  // Адмін уже розглянув: повтор не повертає ні чернетки, ні доповнення.
  db.root.multiData.profileProposals.live = {};
  const again = await restoreLegacyProposals(db, { copy: copyOf(db), now: 100, write: true });
  assert.equal(again['Чернетки'].restored, 1);
  assert.equal(again['Доповнення'].restored, 1);
  assert.equal(again['Чернетки'].moved + again['Доповнення'].moved, 0);
  assert.equal(db.writes.length, 2);
});

test('змінене після копії не переноситься, а старе сховище зупиняє роботу', async () => {
  const db = createDb(seed());
  const copy = copyOf(db);
  db.root.multiData.profileMutations.author.d1.revision = 3;
  const report = await restoreLegacyProposals(db, { copy, now: 1, write: true });
  assert.equal(report['Чернетки'].changed, 1);
  assert.equal(report['Чернетки'].moved, 0);
  db.root.profileProposalControl.activeWriter = 'frozen';
  await assert.rejects(restoreLegacyProposals(db, { copy, now: 1 }));
});

test('звіт не містить id', async () => {
  const db = createDb(seed());
  const text = formatRestoreReport(await restoreLegacyProposals(db, { copy: copyOf(db), now: 1 }));
  assert.doesNotMatch(text, /author|d1|380|undefined/);
});

test('чужий ключ заявки не стає шляхом, а «лише для адмінів» не йде в пошук', async () => {
  const data = seed();
  data.multiData.profileMutations.author.d1.identityKeys = ['x/../../../accountDeletions/victim'];
  data.multiData.edits.card.author.adminOnly = true;
  const db = createDb(data);
  await restoreLegacyProposals(db, { copy: copyOf(db), now: 1, write: true });
  const { live } = db.root.multiData.profileProposals;
  assert.deepEqual(live.identityClaims, { phone_380500000001: 'd1' });
  assert.deepEqual(live.heads.create.author.d1.identityKeys, ['phone_380500000001']);
  assert.equal(live.heads.update.card.author.adminOnly, true);
  assert.equal(db.root.searchId[380500000003], undefined);
});

test('кілька авторів на одну картку — лише до ручної звірки', async () => {
  const data = seed();
  data.multiData.profileMutationOwners = { d1: 'someone' };
  data.multiData.profileMutations.author.shared = draft('author', 'shared', { data: {} });
  data.multiData.profileMutations.second = { shared: draft('second', 'shared', { data: {} }) };
  const db = createDb(data);
  const report = await restoreLegacyProposals(db, { copy: copyOf(db), now: 1, write: true });
  assert.equal(report['Чернетки'].contested, 3);
  assert.equal(report['Чернетки'].moved, 0);
});

test('індекс доливається до чужих id, записаних паралельно', async () => {
  const db = createDb(seed());
  const { transaction } = db;
  db.transaction = async (route, change) => {
    if (route.includes('380500000003')) db.root.searchId[380500000003] = { phone: 'parallel' };
    return transaction(route, change);
  };
  await restoreLegacyProposals(db, { copy: copyOf(db), now: 1, write: true });
  assert.deepEqual(db.root.searchId[380500000003].phone, ['parallel', 'card']);
});
