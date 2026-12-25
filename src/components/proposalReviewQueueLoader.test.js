jest.mock('./config', () => ({
  auth: { currentUser: { uid: 'admin' } }, database: {}, fetchMatchingCardsByIds: jest.fn(), fetchUsersByIds: jest.fn(),
}));
jest.mock('./flowOwnersRemote', () => ({ listNodeKeys: jest.fn() }));
jest.mock('firebase/database', () => ({ get: jest.fn(), ref: jest.fn() }));
jest.mock('utils/profileMutations', () => ({ loadProfileMutation: jest.fn() }));
jest.mock('utils/profileProposalRepository', () => ({ profileProposalService: {} }));
jest.mock('utils/multiAccountEdits', () => ({ readPendingOverlayCard: jest.fn() }));

const { get, ref } = require('firebase/database');
const { loadProfileMutation } = require('utils/profileMutations');
const { profileProposalPaths } = require('utils/profileProposalStoragePaths');
const { listNodeKeys } = require('./flowOwnersRemote');
const { forgetReviewedCard, openDraftReviewList, resetProposalReviewQueue } = require('./proposalReviewQueueLoader');

const draftOf = (cardId, updatedAt, status = 'pendingReview') => ({
  cardId, createdBy: 'author', operation: 'create', status, updatedAt, data: {},
});
let records;
const readIds = () => loadProfileMutation.mock.calls.map(([, cardId]) => cardId);
const idsOf = page => page.drafts.map(draft => draft.cardId);

beforeEach(() => {
  resetProposalReviewQueue();
  records = Object.fromEntries(Array.from({ length: 12 }, (_, index) => (
    [`D${String(index).padStart(2, '0')}`, draftOf(`D${String(index).padStart(2, '0')}`, index + 1)]
  )));
  ref.mockImplementation((db, path) => path);
  get.mockImplementation(async path => {
    const [field, cardId, parent] = path.split('/').reverse();
    // Прийнята чернетка картки не має.
    const value = (parent === 'cards' && records[cardId]?.status === 'accepted') ? null : records[cardId]?.[field] ?? null;
    return { exists: () => value !== null, val: () => value };
  });
  listNodeKeys.mockImplementation(async path => (
    path === profileProposalPaths.create ? ['author'] : Object.keys(records)
  ));
  loadProfileMutation.mockImplementation(async (author, cardId) => records[cardId] || null);
});

it('reads ten newest drafts of any open status and keeps them in memory', async () => {
  records.D11.status = 'private';
  records.D10.status = 'accepted';
  const first = await (await openDraftReviewList()).loadPage(1);
  expect(idsOf(first)).toEqual(['D11', 'D09', 'D08', 'D07', 'D06', 'D05', 'D04', 'D03', 'D02', 'D01']);
  expect(first).toMatchObject({ count: 11, totalPages: 2 });
  await (await openDraftReviewList()).loadPage(1);
  expect(loadProfileMutation).toHaveBeenCalledTimes(10);
  expect(idsOf(await (await openDraftReviewList()).loadPage(2))).toEqual(['D00']);
});

it('rereads only the closed draft, drops a deleted one and tops the page up', async () => {
  const list = await openDraftReviewList();
  await list.loadPage(1);
  loadProfileMutation.mockClear();
  delete records.D11;
  forgetReviewedCard({ cardId: 'D11', createdBy: 'author' });
  const page = await list.loadPage(1);
  expect(readIds()).toEqual(['D11', 'D01']);
  expect(page.count).toBe(11);
});

it('shows a draft created after the list was opened', async () => {
  const list = await openDraftReviewList();
  await list.loadPage(1);
  records.NEW = draftOf('NEW', 100);
  forgetReviewedCard({ cardId: 'NEW', createdBy: 'author' });
  expect(idsOf(await list.loadPage(1))[0]).toBe('NEW');
});

it('does not keep an answer that was forgotten while it was being read', async () => {
  const list = await openDraftReviewList();
  let answer;
  loadProfileMutation.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  const page = list.loadPage(1);
  await Promise.resolve();
  const stale = { ...records.D11, revision: 1 };
  records.D11 = { ...records.D11, revision: 2 };
  forgetReviewedCard({ cardId: 'D11', createdBy: 'author' });
  answer(stale);
  expect((await page).drafts[0].revision).toBe(2);
});
