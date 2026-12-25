/**
 * Видалення чернетки мусить бути видаленням, а не зникненням з екрана.
 *
 * Слідів у чернетки більше, ніж вона сама: заявка на унікальність тримає
 * зайнятим її номер, `searchId` і далі віддає її в пошуку, шари доповнень і
 * журнал лишаються під `cardId`, якого немає. Кожен з них — місце, звідки
 * видалена картка повертається на екран, тож перевіряється кожен.
 */
const removed = [];
const transactions = [];

jest.mock('firebase/database', () => ({
  get: jest.fn(),
  push: jest.fn(),
  ref: jest.fn(),
  remove: jest.fn(),
  runTransaction: jest.fn(),
  update: jest.fn(),
}));

jest.mock('components/config', () => ({
  PUBLIC_COMMENTS_ROOT_PATH: 'comments',
  database: {},
  removeAdminDataOfCard: jest.fn(),
  removeCardAndSearchId: jest.fn(async () => {}),
  syncUserSearchKeyIndex: jest.fn(),
  syncMatchingCardIndex: jest.fn(),
}));

jest.mock('../multiAccountEdits', () => ({
  buildOverlayFromDraft: jest.fn(() => ({})),
  getOverlaysForCard: jest.fn(async () => ({})),
  purgeCardOverlays: jest.fn(async () => ({ editorUserIds: [] })),
}));

const { get, ref, remove, runTransaction } = require('firebase/database');
const { removeAdminDataOfCard, removeCardAndSearchId } = require('components/config');
const { purgeCardOverlays } = require('../multiAccountEdits');
const { ADMIN_UIDS } = require('../accessLevel');
const {
  deleteCreateProfileMutation,
  deleteProfileByCardId,
  saveCreateProfileMutation,
} = require('../profileMutations');

const MUTATION = {
  cardId: 'card-1',
  createdBy: 'author-1',
  operation: 'create',
  status: 'pendingReview',
  revision: 3,
  identityKeys: ['phone_380501112233'],
  data: { userId: 'card-1', phone: '380501112233', name: 'Анна' },
};

describe('deleteCreateProfileMutation', () => {
  it('порожня чернетка, знята адміном, забирає нотатку інспектора й історію вагітностей; збій названо', async () => {
    get.mockImplementation(async () => ({ exists: () => false, val: () => null }));
    removeAdminDataOfCard.mockRejectedValueOnce(new Error('не знято: історія вагітностей'));
    const report = await deleteCreateProfileMutation({ cardId: 'card-1', creatorUid: 'author-1', expectedCurrent: MUTATION });
    expect(removeAdminDataOfCard).toHaveBeenCalledWith('card-1');
    expect(removeCardAndSearchId).not.toHaveBeenCalled();
    expect(report.failures).toContainEqual({ step: 'adminCardData', message: 'не знято: історія вагітностей' });
  });

  // CRA скидає моки перед кожним тестом (`resetMocks`), тож реалізації живуть
  // тут, а не у фабриці `jest.mock`.
  beforeEach(() => {
    removed.length = 0;
    transactions.length = 0;
    ref.mockImplementation((_db, path) => ({ path }));
    remove.mockImplementation(async node => { removed.push(node.path); });
    runTransaction.mockImplementation(async (node, updater) => {
      const result = updater(node.path.startsWith('multiData/profileProposals/live/heads/create/')
        ? MUTATION
        : ['card-1', 'card-2']);
      transactions.push({ path: node.path, result });
      return { committed: result !== undefined, snapshot: { val: () => result } };
    });
    removeCardAndSearchId.mockImplementation(async () => {});
    purgeCardOverlays.mockImplementation(async () => ({ editorUserIds: [] }));
    get.mockImplementation(async node => (
      node.path.startsWith('multiData/profileProposals/live/history/create')
        ? { exists: () => true, val: () => ({ 'entry-1': {}, 'entry-2': {} }) }
        : { exists: () => true, val: () => MUTATION }
    ));
  });

  it('вимагає і картку, і автора', async () => {
    await expect(deleteCreateProfileMutation({ cardId: 'card-1' })).rejects.toThrow();
    await expect(deleteCreateProfileMutation({ creatorUid: 'author-1' })).rejects.toThrow();
  });

  it('знімає заявку на унікальність — інакше номер лишається зайнятим', async () => {
    await deleteCreateProfileMutation({ cardId: 'card-1', creatorUid: 'author-1' });

    expect(transactions.some(entry => (
      entry.path === 'multiData/profileProposals/live/identityClaims/phone_380501112233'
    ))).toBe(true);
  });

  it('знімає id картки з `searchId`, лишаючи там сусідів', async () => {
    await deleteCreateProfileMutation({ cardId: 'card-1', creatorUid: 'author-1' });

    const searchIdWrites = transactions.filter(entry => entry.path.startsWith('searchId/'));
    expect(searchIdWrites.length).toBeGreaterThan(0);
    // Значення інших карток під тим самим ключем лишаються на місці.
    expect(searchIdWrites.every(entry => entry.result === 'card-2')).toBe(true);
  });

  it('зносить шари, відгуки, вузли анкети й саму чернетку', async () => {
    await deleteCreateProfileMutation({ cardId: 'card-1', creatorUid: 'author-1' });

    expect(purgeCardOverlays).toHaveBeenCalledWith('card-1');
    expect(removeCardAndSearchId).toHaveBeenCalledWith('card-1');
    expect(removed).toContain('comments/card-1');
    expect(removed).toContain('multiData/profileProposals/live/heads/create/author-1/card-1');
  });

  it('зносить журнал ревізій поштучно: правила не дають писати у вузол картки', async () => {
    await deleteCreateProfileMutation({ cardId: 'card-1', creatorUid: 'author-1' });

    expect(removed).toContain('multiData/profileProposals/live/history/create/card-1/entry-1');
    expect(removed).toContain('multiData/profileProposals/live/history/create/card-1/entry-2');
    expect(removed).not.toContain('multiData/profileProposals/live/history/create/card-1');
  });

  it('відмова одного кроку не скасовує решти й потрапляє у звіт', async () => {
    removeCardAndSearchId.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));

    const report = await deleteCreateProfileMutation({ cardId: 'card-1', creatorUid: 'author-1' });

    expect(report.failures).toEqual([
      expect.objectContaining({ step: 'profileNodes', message: 'PERMISSION_DENIED' }),
    ]);
    expect(removed).toContain('multiData/profileProposals/live/heads/create/author-1/card-1');
  });

  it('сама чернетка йде останньою — поки вона є, видно, що ще не дочищено', async () => {
    await deleteCreateProfileMutation({ cardId: 'card-1', creatorUid: 'author-1' });

    expect(removed[removed.length - 1]).toBe('multiData/profileProposals/live/heads/create/author-1/card-1');
  });

  it('знаходить стару чернетку за точним id без індексу авторів', async () => {
    const mutationPath = 'multiData/profileProposals/live/heads/create/author-1/card-1';
    const records = {
      'multiData/profileProposals/live/heads/create': {
        'author-1': { 'card-1': MUTATION },
        'author-2': { 'card-2': { ...MUTATION, cardId: 'card-2', createdBy: 'author-2' } },
      },
      [mutationPath]: MUTATION,
    };
    get.mockImplementation(async ({ path }) => ({
      exists: () => Boolean(records[path]),
      val: () => records[path] || null,
    }));

    await expect(deleteProfileByCardId({ cardId: 'card-1', actorUid: ADMIN_UIDS[0] }))
      .resolves.toEqual({ deletedDraft: true, failures: [] });
    expect(removed).toContain(mutationPath);
    expect(removed).not.toContain('multiData/profileProposals/live/heads/create/author-2/card-2');
  });

  it('видаляє звичайну анкету без чернетки через наявний механізм', async () => {
    get.mockResolvedValue({ exists: () => false, val: () => null });

    await expect(deleteProfileByCardId({ cardId: 'card-1', actorUid: ADMIN_UIDS[0] }))
      .resolves.toEqual({ deletedDraft: false, failures: [] });
    expect(removeCardAndSearchId).toHaveBeenCalledWith('card-1', {
      purgeProposals: true, strict: true,
    });
    expect(removed).toEqual([]);
  });

  it('зберігає запис для повтору, якщо очищення AddNewProfile завершилося частково', async () => {
    removeCardAndSearchId.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));

    const report = await deleteProfileByCardId({
      cardId: 'card-1', creatorUid: 'author-1', actorUid: ADMIN_UIDS[0],
    });
    expect(report.failures).toEqual([{ step: 'profileNodes', message: 'PERMISSION_DENIED' }]);
    expect(transactions[0].result).toEqual({ ...MUTATION, deleting: true });
    expect(removed).not.toContain('multiData/profileProposals/live/heads/create/author-1/card-1');
  });

  it('відмовляє у видаленні, поки триває публікація', async () => {
    runTransaction.mockImplementation(async (_node, updater) => ({
      committed: updater({ ...MUTATION, status: 'publishing', publicationAttemptId: 'test-attempt' }) !== undefined,
    }));

    await expect(deleteProfileByCardId({
      cardId: 'card-1', creatorUid: 'author-1', actorUid: ADMIN_UIDS[0],
    })).rejects.toThrow('Анкета змінилася або публікується');
    expect(removed).toEqual([]);
    expect(removeCardAndSearchId).not.toHaveBeenCalled();
  });

  it('відхиляє автозбереження видаленої ревізії', async () => {
    runTransaction.mockImplementation(async (node, updater) => {
      const result = updater(null);
      expect(node.path).toBe('multiData/profileProposals/live/heads/create/author-1/card-1');
      expect(result).toBeNull();
      return { committed: true, snapshot: { val: () => null } };
    });

    await expect(saveCreateProfileMutation({
      cardId: 'card-1', creatorUid: 'author-1', actorUid: 'author-1',
      expectedRevision: 3, data: {},
    })).rejects.toThrow('REVISION_CONFLICT');
  });
});
