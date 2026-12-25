'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildEditsHistoryUpdates,
  buildEditsUpdates,
  buildIdentityClaimUpdates,
  buildLikedAudienceUpdates,
  buildOwnedPaths,
  buildOwnerCardUpdates,
  buildPublicCommentUpdates,
  buildSearchIdUpdates,
  buildSearchKeySetUpdates,
  buildSearchKeyUpdates,
  buildSharedAccessUpdates,
  buildTelegramUpdates,
  canPurgeAccounts,
  canViewDeletionQueue,
  isProtectedUid,
  listAccountDeletionQueue,
  listShareTokens,
  normalizeAccountDeletionReason,
  describePublicationHistory,
  pickRecentSearchQueries,
  purgeAccountData,
  requestAccountDeletion,
  verifyDraftCardIds,
} = require('../accountDeletion');
const { renderAccountDeletedEmail } = require('../emails/accountDeleted');
const {
  PROFILE_PROPOSAL_ARCHIVE,
  LEGACY_PROFILE_PROPOSAL_PATHS: legacyProposals,
  UNIFIED_PROFILE_PROPOSAL_PATHS: unifiedProposals,
} = require('../profileProposalStorage');

const UID = 'abcdefghijklmnopqrst1234';
const DRAFT = '-Ndraft1';
const IDS = new Set([UID, DRAFT]);

test('searchId: знімаються видалені id, а чужі анкети під тим самим значенням лишаються', () => {
  const updates = buildSearchIdUpdates({
    '380671112233': { phone: UID },
    'олена': { name: ['AA0001', UID], surname: 'AA0731' },
    'oksana': { name: [UID, 'AA1', DRAFT, 'AA2'] },
    'legacy': UID,
    'other': { phone: 'AA0002' },
  }, IDS);
  assert.deepEqual(updates, {
    'searchId/380671112233/phone': null,
    'searchId/олена/name': 'AA0001',
    'searchId/oksana/name': ['AA1', 'AA2'],
    'searchId/legacy': null,
  });
});

test('searchKey, зрізи доступу й заявки на унікальність: лише записи видалених карток', () => {
  assert.deepEqual(buildSearchKeyUpdates({
    role: { ed: { [UID]: true, other: true }, ag: { other: true } },
    age: { a26_30: { [UID]: true } },
  }, IDS), {
    [`searchKey/users/role/ed/${UID}`]: null,
    [`searchKey/users/age/a26_30/${UID}`]: null,
  });
  assert.deepEqual(buildSearchKeySetUpdates({ owner__1: { role: { ed: { [UID]: true, x: true } } } }, IDS), {
    [`searchKeySets/owner__1/role/ed/${UID}`]: null,
  });
  assert.deepEqual(buildIdentityClaimUpdates({ k1: UID, k2: 'AA1', k3: DRAFT }, IDS), {
    'multiData/profileIdentityClaims/k1': null,
    'multiData/profileIdentityClaims/k3': null,
  });
});

test('чужі лайки, дизлайки, позначки й нотатки про видалену картку знімаються', () => {
  assert.deepEqual(buildOwnerCardUpdates('favorites', {
    agency: { [UID]: 'ed', AA1: true },
    [UID]: { AA2: true },
  }, UID, IDS), { [`multiData/favorites/agency/${UID}`]: null });
  // Стара перевернута форма `getInTouch`.
  assert.deepEqual(buildOwnerCardUpdates('getInTouch', {
    admin: { '2026-11-01': { [UID]: true, AA1: true }, [DRAFT]: '2026-12-01' },
  }, UID, IDS), {
    [`multiData/getInTouch/admin/2026-11-01/${UID}`]: null,
    [`multiData/getInTouch/admin/${DRAFT}`]: null,
  });
  assert.deepEqual(buildLikedAudienceUpdates({ reader: { [UID]: true, other: true }, [UID]: { x: true } }, UID, IDS), {
    [`multiData/likedAudience/reader/${UID}`]: null,
  });
});

test('сліди на чужих картках: доповнення, журнал, відгуки з прапорцем, спільний доступ, Telegram', () => {
  assert.deepEqual(buildEditsUpdates({ AA1: { [UID]: {}, other: {} }, [UID]: { x: {} } }, UID, IDS), {
    [`multiData/edits/AA1/${UID}`]: null,
  });
  assert.deepEqual(buildEditsHistoryUpdates({ AA1: { e1: { editorUserId: UID }, e2: { editorUserId: 'x' } } }, UID, IDS), {
    'multiData/editsHistory/AA1/e1': null,
  });
  assert.deepEqual(buildPublicCommentUpdates({
    AA1: { c1: { authorId: UID }, c2: { authorId: 'x' } },
    AA2: { c3: { authorId: UID } },
  }, UID, IDS), {
    'comments/AA1/c1': null,
    'replies/c1': null,
    'comments/AA2/c3': null,
    'replies/c3': null,
    // Під AA2 відгуків більше немає — прапорець картки теж іде.
    'matchingCards/AA2/hasPublicReview': null,
  });
  assert.deepEqual(buildSharedAccessUpdates({ helper: { multiDataSourceUserIds: { [UID]: true, z: true } } }, UID, IDS), {
    [`profileTechnical/helper/multiDataSourceUserIds/${UID}`]: null,
  });
  assert.deepEqual(buildTelegramUpdates({ 1: { uid: UID }, 2: { uid: 'x', previousUid: UID }, 3: { uid: 'y' } }, UID), {
    'telegramAccounts/1': null,
    'telegramAccounts/2/previousUid': null,
  });
});

test('видаляються вузли анкети й чернеток, власні multiData, legacy-копії', () => {
  const paths = buildOwnedPaths(UID, [DRAFT]);
  ['matchingCards', 'profileDetails', 'profileContacts', 'profileWorkflow', 'profileTechnical', 'users', 'usersIndex', 'comments']
    .forEach(root => assert.ok(paths.includes(`${root}/${UID}`), root));
  assert.ok(paths.includes(`multiData/favorites/${UID}`));
  assert.ok(paths.includes(`multiData/profileMutations/${UID}`));
  assert.ok(paths.includes(`comments/${DRAFT}`));
  assert.ok(paths.includes(`multiData/profileMutationOwners/${DRAFT}`));
});

test('чернеткою вважається лише доведене сервером: чужа анкета під id «чернетки» не видаляється', async () => {
  const VICTIM_ACCOUNT = 'victimvictimvictimvictim1';
  const drafts = {
    [DRAFT]: { operation: 'create', createdBy: UID, cardId: DRAFT },
    AA0001: { operation: 'create', createdBy: UID, cardId: 'AA0001' },
    [VICTIM_ACCOUNT]: { operation: 'create', createdBy: UID, cardId: VICTIM_ACCOUNT },
    '-Nshared': { operation: 'create', createdBy: UID, cardId: '-Nshared' },
    '-Nforged': { operation: 'create', createdBy: 'someoneElse', cardId: '-Nforged' },
    '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2': { operation: 'create', createdBy: UID, cardId: '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2' },
  };
  const data = {
    'multiData/profileMutations': { [UID]: drafts, other: { '-Nshared': {} } },
    'profileDetails/AA0001': { name: 'Оксана' },
  };
  const deps = {
    read: async path => data[path] ?? null,
    getAuthUser: async id => {
      if (id === VICTIM_ACCOUNT) return { uid: id };
      throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' });
    },
  };
  assert.deepEqual(await verifyDraftCardIds(deps, UID, drafts), [DRAFT]);
});

test('адмінів і інспектора видалити не можна', () => {
  assert.ok(isProtectedUid('3LiD7JGCJTSJoVMU7fdR1ZrcIZH2'));
  assert.ok(isProtectedUid('vtDxkDMjCwYuTDqTUnZsO29bpQr1'));
  assert.ok(!isProtectedUid(UID));
});

test('токени посилань беруться зі слотів', () => {
  assert.deepEqual(listShareTokens({ 0: { token: 'tokentokentoken1' }, 2: { token: 'bad token' } }), ['tokentokentoken1']);
});

const notFound = () => Object.assign(new Error('nf'), { code: 'auth/user-not-found' });

const fakeDeps = (data, overrides = {}) => {
  const log = [];
  const updates = [];
  const files = [];
  let authExists = true;
  return {
    log,
    updates,
    files,
    deps: {
      read: async path => data[path] ?? null,
      update: async next => { updates.push(next); },
      deleteFiles: async prefix => { files.push(prefix); },
      deleteAuthUser: async id => { log.push(`delete:${id}`); authExists = false; },
      getAuthUser: async id => { if (id !== UID || !authExists) throw notFound(); return { uid: UID }; },
      ...overrides,
    },
  };
};

test('крок людини: анкета ховається, посилання гаснуть, запис у черзі, акаунт входу видалено', async () => {
  const { deps, updates, log } = fakeDeps({
    [`matchingCards/${UID}`]: { name: 'Оксана', feedDate: '2026-10-01', audience: 'liked' },
    [`multiData/profileShareSlots/${UID}`]: { 0: { token: 'tokentokentoken1' } },
  });
  const result = await requestAccountDeletion(deps, UID, { now: 1000 });
  assert.deepEqual(result, { status: 'requested', authDeleted: true });
  assert.deepEqual(updates[0], {
    [`accountDeletions/${UID}`]: { requestedAt: 1000, via: 'self', wasPublished: true, publication: 'feed', filledFields: 1 },
    [`matchingCards/${UID}/feedDate`]: false,
    [`matchingCards/${UID}/audience`]: null,
    'profileShares/tokentokentoken1': null,
    // Видалений акаунт сповіщень не отримує вже зараз, до очищення адміном.
    [`pushTokens/${UID}`]: null,
  });
  // Сама анкета й решта даних лишаються — їх очищає адмін.
  assert.ok(!Object.keys(updates[0]).some(path => path.startsWith('profileDetails') || path === `matchingCards/${UID}`));
  assert.deepEqual(updates[1], { [`accountDeletions/${UID}/authDeletedAt`]: 1000 });
  assert.deepEqual(log, [`delete:${UID}`]);
});

test('крок людини: картки-привида не заводить, повтор не переписує час першого запиту', async () => {
  const { deps, updates } = fakeDeps({ [`accountDeletions/${UID}`]: { requestedAt: 500 } }, {
    getAuthUser: async () => { throw notFound(); },
  });
  await requestAccountDeletion(deps, UID, { now: 1000 });
  assert.deepEqual(updates[0], {
    [`accountDeletions/${UID}`]: { requestedAt: 500, via: 'self' },
    [`pushTokens/${UID}`]: null,
  });
});

// 22.12: журнал відрізняє «ніколи не публікувала» від «сховала раніше».
test('історія публікації: стрічка, вподобані, сховала, ніколи, журнал замалий чи недоступний', () => {
  const DAY = 86400;
  const history = (card, events, accountAgeSec = null) => describePublicationHistory({ card, events, uid: UID, accountAgeSec });
  const published = { card: UID, type: 'profile_published', t: 10 };
  const hidden = { card: UID, type: 'profile_hidden', t: 20 };
  assert.deepEqual(history({ feedDate: '2026-12-01' }, [published]), { publication: 'feed', publishedAt: 10 });
  assert.deepEqual(history({ feedDate: false, audience: 'liked' }, []), { publication: 'liked' });
  assert.deepEqual(history({ feedDate: false }, [published, hidden]), { publication: 'hidden', publishedAt: 10, hiddenAt: 20 });
  assert.deepEqual(history({ feedDate: false }, [{ ...published, card: 'хтось інший' }], 60), { publication: 'never' });
  assert.deepEqual(history({ feedDate: false }, [], 90 * DAY), { publication: 'none30d' });
  assert.deepEqual(history({ feedDate: false }, null, 60), { publication: 'unknown' });
});

test('крок людини: історія публікації лягає в чергу, збій журналу видалення не зупиняє', async () => {
  const card = { [`matchingCards/${UID}`]: { feedDate: false } };
  const run = async listActivityEvents => {
    const { deps, updates } = fakeDeps(card, { listActivityEvents });
    const result = await requestAccountDeletion(deps, UID, { now: 5000 });
    assert.equal(result.status, 'requested');
    return updates[0][`accountDeletions/${UID}`];
  };
  const entry = await run(async () => [{ card: UID, type: 'profile_hidden', t: 4000 }]);
  assert.equal(entry.publication, 'hidden');
  assert.equal(entry.hiddenAt, 4000);
  assert.equal(listAccountDeletionQueue({ [UID]: entry })[0].hiddenAt, 4000);
  assert.equal((await run(async () => { throw new Error('offline'); })).publication, 'unknown');
});

test('крок людини: вимкнений акаунт не чіпається', async () => {
  const { deps, updates, log } = fakeDeps({}, { getAuthUser: async () => ({ uid: UID, disabled: true }) });
  assert.deepEqual(await requestAccountDeletion(deps, UID), { status: 'disabled', authDeleted: false });
  assert.deepEqual(updates, []);
  assert.deepEqual(log, []);
});

test('крок людини: акаунт, що лишився після deleteUser, — збій, а не успіх', async () => {
  const { deps } = fakeDeps({}, { deleteAuthUser: async () => {}, getAuthUser: async () => ({ uid: UID }) });
  await assert.rejects(() => requestAccountDeletion(deps, UID), /still exists/);
});

test('причина видалення: лише відомі коди, текст до 300 знаків, відсутня — нормально', () => {
  assert.deepEqual(normalizeAccountDeletionReason({ reason: 'not_found' }), { reason: 'not_found' });
  assert.deepEqual(normalizeAccountDeletionReason({}), {});
  // 21.12: нові коди — «хотіла, щоб звʼязались» і «не хочу вказувати».
  assert.deepEqual(normalizeAccountDeletionReason({ reason: 'wanted_contact' }), { reason: 'wanted_contact' });
  assert.deepEqual(normalizeAccountDeletionReason({ reason: 'prefer_not' }), { reason: 'prefer_not' });
  // 22.12: «не хочу вказувати» — тексту не зберігаємо, навіть якщо він прийшов.
  assert.deepEqual(normalizeAccountDeletionReason({ reason: 'prefer_not', reasonText: 'передумала казати' }), { reason: 'prefer_not' });
  assert.deepEqual(normalizeAccountDeletionReason({ reason: 'hacked', reasonText: '' }), {});
  assert.deepEqual(normalizeAccountDeletionReason({ reason: 'hacked', reasonText: ' шукала СМ ' }), { reason: 'other', reasonText: 'шукала СМ' });
  assert.deepEqual(normalizeAccountDeletionReason({ reason: 'privacy', reasonText: 'рядок\u0000другий\nтретій' }), { reason: 'privacy', reasonText: 'рядок другий третій' });
  assert.equal(normalizeAccountDeletionReason({ reason: 'other', reasonText: 'а'.repeat(500) }).reasonText.length, 300);
  assert.deepEqual(normalizeAccountDeletionReason({ reason: ['not_found'], reasonText: 42 }), {});
});

test('крок людини: причина лягає в запис черги, повтор без причини її не стирає', async () => {
  const { deps, updates } = fakeDeps({}, { getAuthUser: async () => { throw notFound(); } });
  await requestAccountDeletion(deps, UID, { now: 1000, reason: 'not_found', reasonText: 'Не знайшла сурогатну маму' });
  assert.deepEqual(updates[0][`accountDeletions/${UID}`], {
    requestedAt: 1000, via: 'self', reason: 'not_found', reasonText: 'Не знайшла сурогатну маму', wasPublished: false, publication: 'unknown', filledFields: 0,
  });

  const retry = fakeDeps({ [`accountDeletions/${UID}`]: { requestedAt: 1000, reason: 'not_found', reasonText: 'x' } }, {
    getAuthUser: async () => { throw notFound(); },
  });
  await requestAccountDeletion(retry.deps, UID, { now: 2000 });
  assert.deepEqual(retry.updates[0][`accountDeletions/${UID}`], { requestedAt: 1000, via: 'self', reason: 'not_found', reasonText: 'x' });
});

// 22.12 (рев'ю PR #3572): перша спроба впала вже після запису в чергу, а на
// повторі людина відповіла інакше — старий текст до нової відповіді не липне.
test('крок людини: повтор з новою відповіддю замінює попередню разом із текстом', async () => {
  const retryWith = async (previous, answer) => {
    const { deps, updates } = fakeDeps({ [`accountDeletions/${UID}`]: { requestedAt: 1000, ...previous } }, {
      getAuthUser: async () => { throw notFound(); },
    });
    await requestAccountDeletion(deps, UID, { now: 2000, ...answer });
    return updates[0][`accountDeletions/${UID}`];
  };
  const previous = { reason: 'not_found', reasonText: 'старий текст' };
  assert.deepEqual(await retryWith(previous, { reason: 'prefer_not' }), { requestedAt: 1000, via: 'self', reason: 'prefer_not' });
  assert.deepEqual(await retryWith(previous, { reason: 'prefer_not', reasonText: 'старий текст' }), { requestedAt: 1000, via: 'self', reason: 'prefer_not' });
  assert.deepEqual(await retryWith(previous, { reason: 'privacy' }), { requestedAt: 1000, via: 'self', reason: 'privacy' });
  // Запис, що вже встиг лягти з текстом при prefer_not, повтор теж чистить.
  assert.deepEqual(await retryWith({ reason: 'prefer_not', reasonText: 'старий текст' }, {}), { requestedAt: 1000, via: 'self', reason: 'prefer_not' });
});

test('крок людини: знімок аналітики — роль, публікація й останні запити — лягає в запис черги', async () => {
  const { deps, updates } = fakeDeps({
    [`matchingCards/${UID}`]: { name: 'Оксана', role: ['ip'] },
    [`multiData/searchQueries/${UID}`]: {
      a: { query: 'Сурогатна мати', updatedAt: 5, intent: 'sm', intentChoice: 'find', resultsCount: 0 },
    },
  }, { getAuthUser: async () => { throw notFound(); } });
  await requestAccountDeletion(deps, UID, { now: 1000, reason: 'not_found' });
  assert.deepEqual(updates[0][`accountDeletions/${UID}`], {
    requestedAt: 1000,
    via: 'self',
    reason: 'not_found',
    wasPublished: false,
    publication: 'unknown',
    filledFields: 1,
    role: 'ip',
    recentSearchQueries: [{ query: 'Сурогатна мати', updatedAt: 5, resultsCount: 0, intent: 'sm', intentChoice: 'find' }],
  });
  const [entry] = listAccountDeletionQueue({ [UID]: updates[0][`accountDeletions/${UID}`] });
  assert.equal(entry.recentSearchQueries.length, 1);
  assert.equal(entry.wasPublished, false);
});

// Кейс 20.12: сурогатна мати видалила акаунт за хвилину після реєстрації без
// причини — сповіщення мусить показати, скільки прожив акаунт і що встигла заповнити.
test('крок людини: вік акаунта й заповненість картки лягають у запис черги', async () => {
  const created = Date.parse('2026-12-20T14:14:10Z');
  const now = created + 65 * 1000;
  let exists = true;
  const { deps, updates } = fakeDeps({
    [`matchingCards/${UID}`]: { name: 'Ніна', surnameShort: 'Т.', role: 'sm', feedDate: '', userId: UID, csection: '', rev: 5, reviewsAt: 6, programsAt: 7, hasPublicReview: true },
  }, {
    getAuthUser: async () => { if (!exists) throw notFound(); return { uid: UID, metadata: { creationTime: new Date(created).toUTCString() } }; },
    deleteAuthUser: async () => { exists = false; },
  });
  await requestAccountDeletion(deps, UID, { now });
  const entry = updates[0][`accountDeletions/${UID}`];
  assert.equal(entry.accountAgeSec, 65);
  assert.equal(entry.filledFields, 2);
  assert.equal(entry.role, 'sm');

  // Повтор знімок не переписує, а час створення в майбутньому поля не дає.
  const retry = fakeDeps({ [`accountDeletions/${UID}`]: { requestedAt: now, accountAgeSec: 65, filledFields: 2 } }, {
    getAuthUser: async () => { throw notFound(); },
  });
  await requestAccountDeletion(retry.deps, UID, { now: now + 5000 });
  assert.equal(retry.updates[0][`accountDeletions/${UID}`].accountAgeSec, 65);
  assert.equal(retry.updates[0][`accountDeletions/${UID}`].filledFields, 2);

  const future = fakeDeps({}, { getAuthUser: async () => ({ uid: UID, metadata: { creationTime: 'not a date' } }), deleteAuthUser: async () => {} });
  await requestAccountDeletion(future.deps, UID, { now }).catch(() => {});
  assert.equal(future.updates[0][`accountDeletions/${UID}`].accountAgeSec, undefined);
});

test('черга несе причину; останні три запити пошуку — найсвіжіші першими', () => {
  const [entry] = listAccountDeletionQueue({ [UID]: { requestedAt: 1, reason: 'confusing', reasonText: 'незрозуміло' } });
  assert.equal(entry.reason, 'confusing');
  assert.equal(entry.reasonText, 'незрозуміло');
  assert.deepEqual(pickRecentSearchQueries({
    a: { query: 'Олена', updatedAt: 1 },
    b: { query: 'Сурогатна мати', updatedAt: 5, count: 1, intent: 'sm', resultsCount: 0 },
    c: 'Марія',
    d: { query: 'Київ', updatedAt: 3 },
    e: { query: 'сурмама', updatedAt: 4, intentChoice: 'find' },
    f: { updatedAt: 9 },
  }), [
    { query: 'Сурогатна мати', updatedAt: 5, resultsCount: 0, intent: 'sm' },
    { query: 'сурмама', updatedAt: 4, intentChoice: 'find' },
    { query: 'Київ', updatedAt: 3 },
  ]);
  assert.deepEqual(pickRecentSearchQueries(null), []);
});

test('черга: найстаріший запит першим, сміття відкинуто', () => {
  assert.deepEqual(listAccountDeletionQueue({
    [UID]: { requestedAt: 20, authDeletedAt: 21 },
    bbbbbbbbbbbbbbbbbbbbbbbb: { requestedAt: 10 },
    'bad id': { requestedAt: 1 },
    cccccccccccccccccccccccc: 'junk',
  }).map(entry => entry.uid), ['bbbbbbbbbbbbbbbbbbbbbbbb', UID]);
});

test('права: очищає лише повний адмін, чергу бачить і інспектор', () => {
  assert.ok(canPurgeAccounts('3LiD7JGCJTSJoVMU7fdR1ZrcIZH2'));
  assert.ok(!canPurgeAccounts('vtDxkDMjCwYuTDqTUnZsO29bpQr1'));
  assert.ok(canViewDeletionQueue('vtDxkDMjCwYuTDqTUnZsO29bpQr1'));
  assert.ok(!canViewDeletionQueue(UID));
});

test('крок адміна: чужі сліди, база, фото, посилання — і запис черги знято', async () => {
  const { deps, updates, files } = fakeDeps({
    [`multiData/profileShareSlots/${UID}`]: { 0: { token: 'tokentokentoken1' } },
    [`multiData/profileMutations/${UID}`]: { [DRAFT]: { operation: 'create', createdBy: UID, cardId: DRAFT } },
    searchId: { '380': { phone: UID }, '381': { phone: DRAFT } },
    'multiData/favorites': { agency: { [UID]: true, [DRAFT]: true } },
    'multiData/dislikes': { donor: { [UID]: 123 } },
    'multiData/likedAudience': { readerA: { [UID]: true } },
    comments: { AA1: { c1: { authorId: UID } } },
  }, { getAuthUser: async () => { throw notFound(); } });
  const result = await purgeAccountData(deps, UID);
  assert.deepEqual(result.failed, []);
  assert.equal(result.complete, true);
  const merged = Object.assign({}, ...updates);
  assert.equal(merged['searchId/380/phone'], null);
  assert.equal(merged['searchId/381/phone'], null);
  assert.equal(merged[`multiData/favorites/agency/${UID}`], null);
  assert.equal(merged[`multiData/favorites/agency/${DRAFT}`], null);
  assert.equal(merged[`multiData/dislikes/donor/${UID}`], null);
  assert.equal(merged[`multiData/likedAudience/readerA/${UID}`], null);
  assert.equal(merged['comments/AA1/c1'], null);
  assert.equal(merged['profileShares/tokentokentoken1'], null);
  assert.equal(merged[`matchingCards/${UID}`], null);
  assert.equal(merged[`profileDetails/${UID}`], null);
  assert.equal(merged[`multiData/profileMutationOwners/${DRAFT}`], null);
  assert.equal(merged[`accountDeletions/${UID}`], null);
  assert.deepEqual(files, [`avatar/${UID}/`, `avatar/${DRAFT}/`, 'profileShares/tokentokentoken1/']);
});

test('аналіз: той самий план, що й видалення, але без жодного запису', async () => {
  const data = {
    [`multiData/profileShareSlots/${UID}`]: { 0: { token: 'tokentokentoken1' } },
    searchId: { '380': { phone: UID }, 'олена': { name: ['AA1', UID] } },
    'multiData/favorites': { agency: { [UID]: true } },
    [`matchingCards/${UID}`]: { name: 'Оксана' },
    [`profileDetails/${UID}`]: { about: 'x' },
    [`multiData/profileShareSlots/${UID}`]: { 0: { token: 'tokentokentoken1' } },
  };
  const counted = [];
  const { deps, updates, files, log } = fakeDeps(data, {
    countFiles: async prefix => { counted.push(prefix); return prefix.startsWith('avatar/') ? 3 : 0; },
    listLegacyDocs: async () => ['users/' + UID],
  });
  const result = await purgeAccountData(deps, UID, { dryRun: true });
  // Нічого не записано, нічого не видалено, акаунт входу не чіпали.
  assert.deepEqual(updates, []);
  assert.deepEqual(files, []);
  assert.deepEqual(log, []);
  assert.equal(result.dryRun, true);
  assert.equal(result.plan.authExists, true);
  const byStep = Object.fromEntries(result.plan.steps.map(entry => [entry.step, entry]));
  assert.deepEqual(byStep.searchId.paths, ['searchId/380/phone', 'searchId/олена/name']);
  // Чужа анкета під тим самим ключем лишається — план це показує.
  assert.deepEqual(byStep.searchId.kept, { 'searchId/олена/name': 'AA1' });
  assert.deepEqual(byStep.favorites.paths, [`multiData/favorites/agency/${UID}`]);
  // Власні вузли — лише ті, що справді лежать у базі.
  assert.deepEqual(byStep.nodes.paths.sort(), [
    `matchingCards/${UID}`,
    `multiData/profileShareSlots/${UID}`,
    `profileDetails/${UID}`,
  ]);
  assert.deepEqual(result.plan.storage, [{ prefix: `avatar/${UID}/`, files: 3 }]);
  assert.deepEqual(counted, [`avatar/${UID}/`, 'profileShares/tokentokentoken1/']);
  assert.deepEqual(result.plan.legacyDocs, ['users/' + UID]);
});

test('аналіз: довгий перелік шляхів обрізається, а число лишається повним', async () => {
  const searchId = {};
  for (let index = 0; index < 450; index += 1) searchId[`v${index}`] = { phone: UID };
  const { deps } = fakeDeps({ searchId }, { getAuthUser: async () => { throw notFound(); } });
  const result = await purgeAccountData(deps, UID, { dryRun: true });
  const entry = result.plan.steps.find(item => item.step === 'searchId');
  assert.equal(entry.count, 450);
  assert.equal(entry.paths.length, 200);
  assert.equal(result.plan.authExists, false);
});

test('крок адміна: акаунт входу, що лишився після збою людини, теж видаляється', async () => {
  const { deps, log } = fakeDeps({});
  const result = await purgeAccountData(deps, UID);
  assert.equal(result.complete, true);
  assert.deepEqual(log, [`delete:${UID}`]);
});

test('крок адміна: збій лишає запис у черзі з переліком кроків — сповіщення не гасне', async () => {
  const { deps, updates } = fakeDeps({}, {
    getAuthUser: async () => { throw notFound(); },
    update: async next => {
      if (Object.prototype.hasOwnProperty.call(next, `profileDetails/${UID}`)) throw new Error('boom');
      updates.push(next);
    },
  });
  const result = await purgeAccountData(deps, UID, { now: 7 });
  assert.equal(result.complete, false);
  assert.deepEqual(result.failed, ['nodes']);
  assert.deepEqual(updates[updates.length - 1], { [`accountDeletions/${UID}/lastPurge`]: { at: 7, failed: ['nodes'] } });
});

test('видалення охоплює старі, нові та архівні пропозиції й захищає чернетки з конфліктом авторства', async () => {
  const other = 'otherWriterOnAnotherLane';
  const shared = '-NsharedBetweenStores';
  const archived = '-NarchivedOtherOwner';
  const owned = id => ({ operation: 'create', createdBy: UID, cardId: id });
  const after = `${PROFILE_PROPOSAL_ARCHIVE}/legacyRelationships`;
  const { deps, updates, files } = fakeDeps({
    [legacyProposals.create]: { [other]: { [shared]: { operation: 'create', createdBy: other, cardId: shared } } },
    [legacyProposals.createHistory]: { unrelated: { authored: { actorUid: UID }, kept: { actorUid: other } } },
    [legacyProposals.contributors]: { unrelated: { [UID]: 1, [other]: 2 } },
    [PROFILE_PROPOSAL_ARCHIVE]: {
      live: {
        heads: {
          create: { [UID]: { [DRAFT]: owned(DRAFT), [shared]: owned(shared), [archived]: owned(archived) } },
          update: { [DRAFT]: { [other]: {} }, [shared]: { [UID]: {}, [other]: {} }, unrelated: { [other]: {} } },
        },
        history: {
          create: { [DRAFT]: { a: { actorUid: other } }, unrelated: { own: { actorUid: UID }, kept: { actorUid: other } } },
          update: { [shared]: { own: { editorUserId: UID }, kept: { editorUserId: other } } },
        },
        owners: { [DRAFT]: UID, [shared]: other },
        identityClaims: { ownClaim: DRAFT, sharedClaim: shared },
        targetsByEditor: { [UID]: { [shared]: 1 }, [other]: { [DRAFT]: 2, [shared]: 3 } },
        contributors: { [DRAFT]: { [other]: 1 }, [shared]: { [UID]: 1, [other]: 2 } },
      },
      records: {
        owned: { sourcePath: `${legacyProposals.create}/${UID}/${DRAFT}` },
        ownedShared: { sourcePath: `${legacyProposals.create}/${UID}/${shared}` },
        keepsArchivedOwner: { sourcePath: `${legacyProposals.create}/${other}/${archived}` },
        linked: { sourcePath: `${legacyProposals.update}/${DRAFT}/${other}` },
        kept: { sourcePath: `${legacyProposals.update}/${shared}/${other}` },
      },
      history: {
        linked: { entryJson: JSON.stringify({ actorUid: other }), proposalKey: 'ownedShared' },
        authored: { entryJson: JSON.stringify({ actorUid: UID }), cardId: 'unrelated' },
        target: { sourcePath: `${legacyProposals.updateHistory}/${DRAFT}/event` },
        kept: { entryJson: JSON.stringify({ actorUid: other }), cardId: shared },
      },
      unmapped: { owned: { sourcePath: `${legacyProposals.create}/${UID}/unmapped` } },
      legacyRelationships: {
        profileIdentityClaims: { ownClaim: DRAFT, sharedClaim: shared },
        profileMutationOwners: { [DRAFT]: UID, [shared]: other },
        editsByEditor: { [other]: { [DRAFT]: 1, [shared]: 2 } },
        editsContributors: { [shared]: { [UID]: 2, [other]: 3 } },
      },
    },
    searchId: { kept: { email: shared }, removed: { email: DRAFT } },
  });

  const result = await purgeAccountData(deps, UID);
  assert.equal(result.complete, true);
  assert.deepEqual(result.draftIds, [DRAFT]);
  assert.deepEqual(files, [`avatar/${UID}/`, `avatar/${DRAFT}/`]);
  const merged = Object.assign({}, ...updates);
  for (const path of [
    `${unifiedProposals.create}/${UID}`, `${unifiedProposals.update}/${DRAFT}`, `${unifiedProposals.update}/${shared}/${UID}`,
    `${unifiedProposals.createHistory}/${DRAFT}`, `${unifiedProposals.createHistory}/unrelated/own`,
    `${unifiedProposals.updateHistory}/${shared}/own`, `${unifiedProposals.owners}/${DRAFT}`,
    `${unifiedProposals.identityClaims}/ownClaim`, `${unifiedProposals.byEditor}/${UID}`, `${unifiedProposals.byEditor}/${other}/${DRAFT}`,
    `${unifiedProposals.contributors}/${shared}/${UID}`, `${legacyProposals.createHistory}/unrelated/authored`,
    `${legacyProposals.contributors}/unrelated/${UID}`, `${PROFILE_PROPOSAL_ARCHIVE}/records/owned`,
    `${PROFILE_PROPOSAL_ARCHIVE}/records/ownedShared`, `${PROFILE_PROPOSAL_ARCHIVE}/records/linked`,
    `${PROFILE_PROPOSAL_ARCHIVE}/history/linked`, `${PROFILE_PROPOSAL_ARCHIVE}/history/authored`,
    `${PROFILE_PROPOSAL_ARCHIVE}/history/target`, `${PROFILE_PROPOSAL_ARCHIVE}/unmapped/owned`,
    `${after}/profileIdentityClaims/ownClaim`, `${after}/profileMutationOwners/${DRAFT}`,
    `${after}/editsByEditor/${other}/${DRAFT}`, `${after}/editsContributors/${shared}/${UID}`, 'searchId/removed/email',
  ]) assert.equal(merged[path], null, path);
  for (const path of [
    `${unifiedProposals.update}/${shared}/${other}`, `${unifiedProposals.owners}/${shared}`,
    `${unifiedProposals.identityClaims}/sharedClaim`, `${PROFILE_PROPOSAL_ARCHIVE}/records/kept`,
    `${PROFILE_PROPOSAL_ARCHIVE}/records/keepsArchivedOwner`, `${PROFILE_PROPOSAL_ARCHIVE}/history/kept`,
    `${after}/profileIdentityClaims/sharedClaim`, `profileDetails/${shared}`, 'searchId/kept/email',
  ]) assert.equal(Object.hasOwn(merged, path), false, path);
});

test('помилка перевірки архіву зупиняє видалення до першого запису', async () => {
  const { deps, updates, log, files } = fakeDeps({}, {
    read: async path => {
      if (path === PROFILE_PROPOSAL_ARCHIVE) throw new Error('read failed');
      return null;
    },
  });
  const result = await purgeAccountData(deps, UID);
  assert.deepEqual(result.failed, ['drafts']);
  assert.equal(result.complete, false);
  assert.deepEqual(updates, []);
  assert.deepEqual(files, []);
  assert.deepEqual(log, []);
});

test('після збою очищення фото лишаються голови й покажчики для доказу під час повтору', async () => {
  const head = { operation: 'create', createdBy: UID, cardId: DRAFT };
  const { deps, updates } = fakeDeps({
    [`${legacyProposals.create}/${UID}`]: { [DRAFT]: head },
    [legacyProposals.owners]: { [DRAFT]: UID },
    [PROFILE_PROPOSAL_ARCHIVE]: { live: { heads: { create: { [UID]: { [DRAFT]: head } } }, owners: { [DRAFT]: UID } } },
  }, { deleteFiles: async () => { throw new Error('storage unavailable'); } });

  const result = await purgeAccountData(deps, UID);
  assert.deepEqual(result.failed, ['storage']);
  const merged = Object.assign({}, ...updates);
  for (const path of [
    `${legacyProposals.create}/${UID}`, `${unifiedProposals.create}/${UID}`,
    `${legacyProposals.owners}/${DRAFT}`, `${unifiedProposals.owners}/${DRAFT}`,
  ]) assert.equal(Object.hasOwn(merged, path), false, path);
});

test('відповідь знімається лише тоді, коли id відгуку не стоїть під чужим відгуком', () => {
  const updates = buildPublicCommentUpdates({
    AA1: { shared: { authorId: UID }, own: { authorId: UID } },
    AA2: { shared: { authorId: 'victim' } },
  }, UID, IDS);
  assert.equal(updates['comments/AA1/shared'], null);
  assert.ok(!Object.prototype.hasOwnProperty.call(updates, 'replies/shared'));
  assert.equal(updates['replies/own'], null);
});

test('крок адміна: великі переліки пишуться порціями', async () => {
  const searchId = {};
  for (let index = 0; index < 1000; index += 1) searchId[`v${index}`] = { phone: UID };
  const { deps, updates } = fakeDeps({ searchId }, { getAuthUser: async () => { throw notFound(); } });
  const result = await purgeAccountData(deps, UID);
  assert.equal(result.counts.searchId, 1000);
  assert.ok(updates.every(chunk => Object.keys(chunk).length <= 400));
});

test('лист «Профіль видалено» — без кнопки, мовою людини', () => {
  const uk = renderAccountDeletedEmail({ email: 'a@example.com', language: 'uk' });
  assert.equal(uk.subject, 'Профіль видалено');
  assert.match(uk.html, /<html lang="uk"/);
  assert.doesNotMatch(uk.html, /class="km-btn"/);
  assert.ok(uk.text.includes('a@example.com'));
  assert.equal(renderAccountDeletedEmail({ email: 'a@example.com', language: 'de' }).subject, 'Your profile has been deleted');
});

test('очищення знімає події журналу адміна й ключі склейки людини', () => {
  const { buildAdminActivityUpdates, buildAdminActivityDedupUpdates } = require('../accountDeletion');
  const ids = new Set([UID]);
  assert.deepEqual(buildAdminActivityUpdates({
    a: { actor: UID, card: 'x', type: 'like' },
    b: { actor: 'other', card: UID, type: 'like' },
    c: { actor: 'other', card: 'x', type: 'like' },
  }, ids), { 'adminActivity/events/a': null, 'adminActivity/events/b': null });
  assert.deepEqual(buildAdminActivityDedupUpdates({
    [`profile_edited~${UID}~${UID}`]: 1,
    'search~other~-': 2,
  }, ids), { [`adminActivity/dedup/profile_edited~${UID}~${UID}`]: null });
});

test('очищення головного знімає й журнал його злитих акаунтів, а чужий лишає', () => {
  const { buildLiveProposalCleanup } = require('../profileProposalCleanup');
  const live = {
    decisions: { card: { mine: { editorUserId: 'second' }, foreign: { editorUserId: 'other' } } },
    history: { update: { card: { mine: { editorUserId: 'second' } } } },
    cards: { card: { createdBy: 'second' } },
  };
  assert.deepEqual(buildLiveProposalCleanup(live, UID, new Set([UID]), ['second']), {
    'multiData/profileProposals/live/decisions/card/mine': null,
    [`${unifiedProposals.updateHistory}/card/mine`]: null,
  });
  assert.deepEqual(buildLiveProposalCleanup(live, UID, new Set([UID])), {});
});

test('чернетка, перенесена злиттям, видаляється разом зі старою копією другорядного', async () => {
  const record = createdBy => ({ operation: 'create', createdBy, cardId: DRAFT });
  const data = {
    accountAliases: { second: { primary: UID }, unrelated: { primary: 'other' } },
    [legacyProposals.create]: { second: { [DRAFT]: record('second') } },
    [`${legacyProposals.create}/second/${DRAFT}`]: record('second'),
    [legacyProposals.owners]: { [DRAFT]: 'second' },
    [PROFILE_PROPOSAL_ARCHIVE]: { live: { heads: { create: { [UID]: { [DRAFT]: record(UID) } } }, owners: { [DRAFT]: UID },
      history: { create: { [DRAFT]: { e: { editorUserId: 'second' } } } }, decisions: { [DRAFT]: { e: { editorUserId: 'second' } } } } },
  };
  const { deps, updates } = fakeDeps(data, { getAuthUser: async () => { throw notFound(); } });
  const result = await purgeAccountData(deps, UID);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.draftIds, [DRAFT]);
  const merged = Object.assign({}, ...updates);
  assert.equal(merged[`${legacyProposals.create}/second/${DRAFT}`], null);
  assert.equal(merged['accountAliases/second'], null);
  assert.ok(!('accountAliases/unrelated' in merged));
  // RTDB відхиляє запис, де поруч стоять шлях і його нащадок.
  updates.forEach(patch => Object.keys(patch).forEach(path => (
    assert.ok(!Object.keys(patch).some(other => other.startsWith(`${path}/`)), path)
  )));
});
