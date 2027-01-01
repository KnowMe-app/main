const { get, onValue, push, ref, remove, runTransaction, update } = require('firebase/database');

jest.mock('firebase/database', () => ({
  get: jest.fn(),
  onValue: jest.fn(),
  push: jest.fn(() => ({ key: 'history-entry' })),
  ref: jest.fn((db, path) => ({ db, path })),
  remove: jest.fn(),
  runTransaction: jest.fn(),
  update: jest.fn(),
}));

jest.mock('components/config', () => ({
  database: { app: 'db' },
  updateSearchId: jest.fn(async () => undefined),
  fetchProfileDraftById: jest.fn(async () => null),
}));

const { updateSearchId, fetchProfileDraftById } = require('components/config');

const {
  applyOverlayToCard,
  getOwnOverlayCardIndex,
  getOwnOverlayCardIds,
  getOwnOverlayFieldsForCards,
  collectOverlayIndexValues,
  buildOverlayFromDraft,
  getCanonicalCard,
  getOverlayForUserCard,
  getOverlaysForCard,
  removeOverlayForUserCard,
  removeOverlayHistoryEntry,
  saveOverlayForUserCard,
} = require('../multiAccountEdits');

describe('multiAccountEdits field history', () => {
  it('appends an entered value instead of replacing the canonical value', () => {
    const fields = buildOverlayFromDraft({ phone: '111' }, { phone: ['222'] });
    expect(fields.phone).toEqual({ added: ['222'], removed: ['111'] });

    // The repeatable form includes the canonical history when it edits an
    // existing value, so the resulting overlay is addition-only.
    const accumulated = buildOverlayFromDraft({ phone: '111' }, { phone: ['111', '222'] });
    expect(accumulated.phone).toEqual({ added: ['222'] });
    expect(applyOverlayToCard({ phone: '111' }, accumulated)).toEqual({ phone: ['111', '222'] });
  });

  it('treats the form empty row as a removal rather than historical card data', () => {
    const fields = buildOverlayFromDraft({ phone: '111' }, { phone: [''] });
    expect(fields.phone).toEqual({ removed: ['111'] });
    expect(applyOverlayToCard({ phone: '111' }, fields)).toEqual({});
  });
});

const LONG_USER_ID = 'Oghb1LphfASVOY3b6JO1Ov4CDyD2';

describe('multiAccountEdits storage structure', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ref.mockImplementation((db, path) => ({ db, path }));
    push.mockImplementation(() => ({ key: 'history-entry' }));
    onValue.mockImplementation((_ref, listener) => { listener(); return () => {}; });
    runTransaction.mockImplementation(async (_ref, change) => {
      const value = change(null);
      return { committed: true, snapshot: { exists: () => value != null, val: () => value } };
    });
  });

  it('removes exactly one overlay history journal entry', async () => {
    await removeOverlayHistoryEntry({ cardUserId: 'card-1', entryId: 'history-2' });

    expect(remove).toHaveBeenCalledWith(expect.objectContaining({
      path: 'multiData/profileProposals/live/history/update/card-1/history-2',
    }));
  });

  it('saves overlay under cardUserId/editorUserId path', async () => {
    await saveOverlayForUserCard({
      expectedCurrent: null,
      editorUserId: 'editor-1',
      cardUserId: 'card-1',
      fields: {
        name: { from: 'old', to: 'new' },
        empty: { from: 'same', to: 'same' },
      },
    });

    const [target, change] = runTransaction.mock.calls[0];
    expect(target.path).toBe('multiData/profileProposals/live/heads/update/card-1/editor-1');
    expect(change(null)).toEqual(
      expect.objectContaining({
        cardUserId: 'card-1',
        editorUserId: 'editor-1',
        fields: { name: { from: 'old', to: 'new' } },
      }),
    );
  });

  it('прихований шар зберігає позначку й не йде у спільний пошук', async () => {
    const save = adminOnly => saveOverlayForUserCard({
      expectedCurrent: null, editorUserId: 'editor-1', cardUserId: 'card-1', adminOnly,
      fields: { phone: { added: ['380501112233'] } },
    });
    updateSearchId.mockClear();
    await save(true);
    expect(runTransaction.mock.calls[0][1](null)).toMatchObject({ adminOnly: true });
    expect(updateSearchId).not.toHaveBeenCalled();
    await save(false);
    expect(updateSearchId).toHaveBeenCalledTimes(1);
  });

  /*
   * Перелік власних доповнень — те, чим стрічка платить за показ шару.
   *
   * Оверлеї лежать під карткою, тож без цього переліку питання «у котрих із
   * цих сотень рядків є мій шар» коштує читання на кожен рядок. Пишеться він
   * тим самим збереженням, що й сам оверлей, і під власним uid редактора.
   */
  it('records the card in the editor own overlay index', async () => {
    await saveOverlayForUserCard({
      expectedCurrent: null,
      editorUserId: 'editor-1',
      cardUserId: 'card-1',
      fields: { phone: { added: ['380501112233'] } },
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/targetsByEditor/editor-1' }),
      { 'card-1': expect.any(Number) },
    );
  });

  // Оверлей прибрали — картка йде з переліку: інакше стрічка читала б вузол,
  // якого вже немає, на кожному відкритті списку.
  it('drops the card from the index when the overlay is removed', async () => {
    await removeOverlayForUserCard({ editorUserId: 'editor-1', cardUserId: 'card-1' });

    expect(remove).toHaveBeenCalledWith(expect.objectContaining({
      path: 'multiData/profileProposals/live/targetsByEditor/editor-1/card-1',
    }));
  });

  // Правила бази викочуються руками, тож вузла переліку може ще не бути.
  // Відмова читання — це не порожня відповідь: лишається памʼять браузера про
  // те, що дописали в ньому самому.
  it('falls back to the browser memory when the index node is unreadable', async () => {
    const { rememberOwnOverlayCardLocally } = require('../ownOverlayCardsStorage');
    rememberOwnOverlayCardLocally('editor-1', 'card-local');
    get.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));

    await expect(getOwnOverlayCardIds('editor-1')).resolves.toContain('card-local');
  });

  it('distinguishes local markers from remotely confirmed index entries', async () => {
    const { rememberOwnOverlayCardLocally } = require('../ownOverlayCardsStorage');
    rememberOwnOverlayCardLocally('editor-index-sources', 'card-local-only');
    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({ 'card-remote': 123 }),
    });

    await expect(getOwnOverlayCardIndex('editor-index-sources')).resolves.toEqual({
      cardUserIds: expect.arrayContaining(['card-local-only', 'card-remote']),
      remoteCardUserIds: ['card-remote'],
    });
  });

  it('backfills the inverse index when search discovers a legacy overlay', async () => {
    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({ phone: { added: ['380501112233'] } }),
    });

    await expect(getOwnOverlayFieldsForCards({
      editorUserId: 'editor-1',
      cardUserIds: ['card-legacy'],
    })).resolves.toEqual({
      'card-legacy': { phone: { added: ['380501112233'] } },
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/targetsByEditor/editor-1' }),
      { 'card-legacy': expect.any(Number) },
    );
  });

  it('does not rewrite an inverse index entry that is already remembered', async () => {
    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({ phone: { added: ['380501112233'] } }),
    });

    await getOwnOverlayFieldsForCards({
      editorUserId: 'editor-1',
      cardUserIds: ['card-current'],
      remotelyIndexedCardUserIds: new Set(['card-current']),
    });

    expect(update).not.toHaveBeenCalled();
  });

  it('does not block an overlay read on the best-effort index backfill', async () => {
    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({ phone: { added: ['380501112233'] } }),
    });
    let finishBackfill;
    update.mockImplementationOnce(() => new Promise(resolve => { finishBackfill = resolve; }));

    await expect(getOwnOverlayFieldsForCards({
      editorUserId: 'editor-1',
      cardUserIds: ['card-legacy'],
      remotelyIndexedCardUserIds: new Set(),
    })).resolves.toEqual({
      'card-legacy': { phone: { added: ['380501112233'] } },
    });
    finishBackfill();
  });

  it('appends one removal entry to the admin history when a value is cleared', async () => {
    get.mockResolvedValueOnce({ exists: () => false });

    await saveOverlayForUserCard({
      expectedCurrent: null,
      editorUserId: 'editor-1',
      cardUserId: 'card-1',
      fields: { phone: { removed: ['111'] } },
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/history/update/card-1' }),
      {
        'history-entry': expect.objectContaining({
          action: 'edit',
          cardUserId: 'card-1',
          editorUserId: 'editor-1',
          fieldName: 'phone',
          change: { removed: ['111'] },
        }),
      },
    );
  });

  // The roster outlives both the overlay and the journal: when the card is
  // published, it is the only record of who is entitled to keep it.
  it('records the editor in the card contributor roster on every save', async () => {
    get.mockResolvedValueOnce({ exists: () => false });

    await saveOverlayForUserCard({
      expectedCurrent: null,
      editorUserId: 'editor-1',
      cardUserId: 'card-1',
      fields: { phone: { added: ['222'] } },
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/contributors/card-1' }),
      { 'editor-1': expect.any(Number) },
    );
  });

  // Дописане в доповненні мусить знаходитись пошуком: читач знає цей номер
  // саме тому, що шукав за ним людину, і без індексу наступний такий пошук
  // знову не знайде нічого — а знайде лише привід завести дубль.
  it('індексує дописані доповненням значення на картку, яку доповнюють', async () => {
    get.mockResolvedValueOnce({ exists: () => false });

    await saveOverlayForUserCard({
      expectedCurrent: null,
      editorUserId: 'editor-1',
      cardUserId: 'card-1',
      fields: {
        phone: { added: ['380505553344'] },
        surname: { from: '', to: 'Бугаренко' },
        // Поле поза індексом пошуку в індекс і не їде.
        city: { added: ['Київ'] },
        // Прибране в оверлеї ще не прибране в анкеті: ключ знімає лише явний
        // намір адміна, а не пропозиція читача.
        email: { removed: ['a@b.c'] },
      },
    });

    expect(updateSearchId.mock.calls).toEqual([
      ['phone', '380505553344', 'card-1', 'add', { verify: true }],
      ['surname', 'Бугаренко', 'card-1', 'add', { verify: true }],
    ]);
  });

  it('бере з оверлея лише додане, у формі «поле + значення»', () => {
    expect(collectOverlayIndexValues({
      phone: { added: ['111', '111', ''] },
      name: { from: 'Оксана', to: 'Ксенія' },
      note: { added: ['текст'] },
    })).toEqual([
      { field: 'phone', value: '111' },
      { field: 'name', value: 'Ксенія' },
    ]);
  });

  it('loads all overlays from a card directory', async () => {
    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({
        editorA: { fields: { name: { from: 'a', to: 'b' } }, updatedAt: 1 },
        editorB: { fields: { city: { from: 'x', to: 'y' } }, updatedAt: 2 },
        broken: { hello: 'world' },
      }),
    });

    const overlays = await getOverlaysForCard('card-1');

    expect(get).toHaveBeenCalledWith(expect.objectContaining({ path: 'multiData/profileProposals/live/heads/update/card-1' }));
    expect(Object.keys(overlays)).toEqual(['editorA', 'editorB']);
    expect(overlays.editorA.fields.name.to).toBe('b');
  });

  it('prefers selected editor overlay but falls back to first available', async () => {
    get.mockResolvedValueOnce({
      exists: () => false,
      val: () => null,
    });

    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({
        editorA: { fields: { phone: { from: '', to: '+380' } } },
        editorB: { fields: { city: { from: 'A', to: 'B' } } },
      }),
    });

    const preferred = await getOverlayForUserCard({ editorUserId: 'editorB', cardUserId: 'card-1' });
    expect(preferred.editorUserId).toBe('editorB');

    get.mockResolvedValueOnce({
      exists: () => false,
      val: () => null,
    });

    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({
        editorA: { fields: { phone: { from: '', to: '+380' } } },
      }),
    });

    const fallback = await getOverlayForUserCard({ editorUserId: 'missing', cardUserId: 'card-1' });
    expect(fallback.editorUserId).toBe('editorA');

    get.mockResolvedValueOnce({
      exists: () => true,
      val: () => ({
        editorC: { fields: { city: { from: 'C', to: 'D' } } },
      }),
    });

    const adminFallback = await getOverlayForUserCard({ cardUserId: 'card-1' });
    expect(adminFallback.editorUserId).toBe('editorC');

  });

  it('removes only the selected author’s proposal', async () => {
    await removeOverlayForUserCard({ editorUserId: 'editor-1', cardUserId: 'card-1' });
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ path: 'multiData/profileProposals/live/heads/update/card-1/editor-1' }));
  });

  it('does not save overlay with technical-only fields', async () => {
    await expect(saveOverlayForUserCard({
      expectedCurrent: null,
      editorUserId: 'editor-1',
      cardUserId: 'card-1',
      fields: {
        lastAction: { from: 1, to: 2 },
        cachedAt: { from: 1, to: 2 },
      },
    })).rejects.toMatchObject({ code: 'INVALID_DRAFT' });

    expect(runTransaction).not.toHaveBeenCalled();
  });
});

describe('getCanonicalCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ref.mockImplementation((db, path) => ({ db, path }));
  });

  const snapshotFor = data => ({ exists: () => data !== null, val: () => data });

  // Картка, яка ще живе чернеткою, вузлів не має: її канон — дані самої
  // чернетки. Порожня основа означала б, що доповнення чернетки «додає» все,
  // що в ній уже стоїть, а прийняте лягало б у вузли поруч із нею.
  it('falls back to the draft when the card has no profile node at all', async () => {
    get.mockImplementation(async () => snapshotFor(null));
    fetchProfileDraftById.mockResolvedValueOnce({
      userId: 'draft-1', phone: ['380501112233'], __profileMutationOperation: 'create', __profileMutationCreatedBy: 'author-1',
    });

    const card = await getCanonicalCard('draft-1');

    expect(fetchProfileDraftById).toHaveBeenCalledWith('draft-1');
    expect(card).toEqual(expect.objectContaining({ phone: ['380501112233'], __profileMutationCreatedBy: 'author-1' }));
  });

  it('does not look for a draft when the card has its nodes', async () => {
    get.mockImplementation(async ({ path }) => snapshotFor(path === 'matchingCards/card-1' ? { name: 'A' } : null));

    await getCanonicalCard('card-1');

    expect(fetchProfileDraftById).not.toHaveBeenCalled();
  });

  it('merges the profile nodes and never reads the legacy collection', async () => {
    // Legacy-колекція сюди не входить: веб із неї не читає, вона лишилась
    // адресатом дзеркального запису для мобільного застосунку. Інакше чернетка
    // правки складалася б із копії, у якій ще лежить те, що у вебі вже стерли.
    get.mockImplementation(async ({ path }) => snapshotFor({
      [`users/${LONG_USER_ID}`]: { name: 'Legacy', phone: ['old'] },
      [`matchingCards/${LONG_USER_ID}`]: { name: 'Canonical' },
      [`profileContacts/${LONG_USER_ID}`]: { phone: ['new', 'kept'] },
    }[path] || null));

    const card = await getCanonicalCard(LONG_USER_ID);

    expect(get).toHaveBeenCalledTimes(5);
    expect(get).not.toHaveBeenCalledWith(expect.objectContaining({ path: `users/${LONG_USER_ID}` }));
    expect(card).toEqual(expect.objectContaining({
      userId: LONG_USER_ID,
      name: 'Canonical',
      phone: ['new', 'kept'],
    }));
  });

  it('hydrates a node-only profile without a users record', async () => {
    get.mockImplementation(async ({ path }) => snapshotFor(
      path === `profileDetails/${LONG_USER_ID}` ? { languages: ['uk', 'en'] } : null,
    ));

    const card = await getCanonicalCard(LONG_USER_ID);

    expect(card).toEqual(expect.objectContaining({
      userId: LONG_USER_ID,
      languages: ['uk', 'en'],
    }));
  });

  it('takes a short-format card from the nodes too', async () => {
    get.mockImplementation(async ({ path }) => snapshotFor({
      'users/TG0016': { name: 'Users' },
      'matchingCards/TG0016': { name: 'Card' },
      'profileWorkflow/TG0016': { getInTouch: '2026-06-19' },
    }[path] || null));

    const card = await getCanonicalCard('TG0016');

    expect(get).toHaveBeenCalledTimes(5);
    expect(get).not.toHaveBeenCalledWith(expect.objectContaining({ path: 'users/TG0016' }));
    expect(card).toEqual(expect.objectContaining({
      userId: 'TG0016',
      name: 'Card',
      getInTouch: '2026-06-19',
    }));
  });
});
