const { get, onValue, push, ref, remove, runTransaction, update } = require('firebase/database');

jest.mock('firebase/database', () => ({
  get: jest.fn(),
  onValue: jest.fn(),
  push: jest.fn(),
  ref: jest.fn((db, path) => ({ db, path })),
  remove: jest.fn(),
  runTransaction: jest.fn(),
  set: jest.fn(),
  update: jest.fn(),
}));

jest.mock('components/config', () => ({
  auth: { currentUser: null },
  database: { app: 'db' },
  updateSearchId: jest.fn(async () => undefined),
}));

const { auth, updateSearchId } = require('components/config');
const { ADMIN_UIDS } = require('../accessLevel');

const {
  buildSupersededOverlayEntries,
  collectOverlaySearchIdValues,
  pruneOverlaysMatchingCanonical,
  removeOverlayForUserCard,
  settleOverlayValueForCard,
  settleSupersededOverlayValue,
} = require('../multiAccountEdits');

// Читач замінив номер на ...667, потім поправив свою ж правку на ...666.
// Шар тримає лише поточну різницю, тож ...667 живе самим лише журналом.
const HISTORY = {
  h1: {
    cardUserId: 'card-1', editorUserId: 'editorA', action: 'edit', fieldName: 'phone',
    change: { from: '380509677493', to: '380503355667' }, at: 100,
  },
  h2: {
    cardUserId: 'card-1', editorUserId: 'editorA', action: 'edit', fieldName: 'phone',
    change: { from: '380509677493', to: '380503355666' }, at: 200,
  },
};
const OVERLAYS = {
  editorA: {
    updatedAt: 200,
    cardUserId: 'card-1',
    editorUserId: 'editorA',
    fields: { phone: { from: '380509677493', to: '380503355666' } },
  },
};
const CANONICAL = { userId: 'card-1', phone: '380509677493' };

const mockReads = ({ canonical = CANONICAL, overlays = OVERLAYS, history = HISTORY } = {}) => {
  get.mockImplementation(async ({ path }) => {
    if (path === 'multiData/profileProposals/live/heads/update/card-1/editorA') {
      return { exists: () => Boolean(overlays.editorA), val: () => overlays.editorA || null };
    }
    if (path === 'multiData/profileProposals/live/heads/update/card-1') return { exists: () => true, val: () => overlays };
    if (path === 'multiData/profileProposals/live/history/update/card-1') return { exists: () => true, val: () => history };
    if (path === 'profileContacts/card-1') return { exists: () => true, val: () => canonical };
    return { exists: () => false, val: () => null };
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  auth.currentUser = null;
  ref.mockImplementation((db, path) => ({ db, path }));
  push.mockImplementation(() => ({ key: 'entry-new' }));
  runTransaction.mockImplementation(async (refObject, updater) => {
    updater(OVERLAYS.editorA);
    return { committed: true };
  });
  mockReads();
});

describe('попередні версії правки', () => {
  it('адмін бачить першу правку поруч із поточною', () => {
    const entries = buildSupersededOverlayEntries({
      historyEntries: Object.values(HISTORY),
      overlaysByEditor: OVERLAYS,
      canonical: CANONICAL,
    });

    expect(entries).toEqual({
      phone: [expect.objectContaining({ value: '380503355667', editorUserId: 'editorA', superseded: true })],
    });
  });

  it('не показує версією те, що вже стоїть у картці чи в поточному шарі', () => {
    const entries = buildSupersededOverlayEntries({
      historyEntries: Object.values(HISTORY),
      overlaysByEditor: OVERLAYS,
      // Написання інше, ключ `searchId` той самий.
      canonical: { userId: 'card-1', phone: ['380509677493', '+38 050 335 56 67'] },
    });

    expect(entries).toEqual({});
  });

  it('показує попередні видалення з правильною ознакою', () => {
    const entries = buildSupersededOverlayEntries({
      historyEntries: [
        { editorUserId: 'editorA', action: 'edit', fieldName: 'phone', change: { from: '380500000004', to: '' }, at: 100 },
        { editorUserId: 'editorA', action: 'edit', fieldName: 'email', change: { removed: ['old@example.com'] }, at: 101 },
      ],
      overlaysByEditor: {},
      canonical: { phone: '380500000004', email: ['old@example.com'] },
    });

    expect(entries.phone).toEqual([
      expect.objectContaining({ value: '380500000004', isDeleted: true, superseded: true }),
    ]);
    expect(entries.email).toEqual([
      expect.objectContaining({ value: 'old@example.com', isDeleted: true, superseded: true }),
    ]);
  });

  it('не ховає видалення, коли поточна заміна лише відштовхується від того самого значення', () => {
    const entries = buildSupersededOverlayEntries({
      historyEntries: [
        { editorUserId: 'editorA', action: 'edit', fieldName: 'phone', change: { from: '380500000004', to: '' }, at: 100 },
      ],
      overlaysByEditor: {
        editorA: { fields: { phone: { from: '380500000004', to: '380500000006' } } },
      },
      canonical: { phone: '380500000004' },
    });

    expect(entries.phone).toEqual([
      expect.objectContaining({ value: '380500000004', isDeleted: true }),
    ]);
  });

  it('не ховає однакові історичні значення різних редакторів', () => {
    const entries = buildSupersededOverlayEntries({
      historyEntries: [
        { editorUserId: 'editorA', action: 'edit', fieldName: 'phone', change: { added: ['380500000005'] }, at: 100 },
        { editorUserId: 'editorB', action: 'edit', fieldName: 'phone', change: { added: ['380500000005'] }, at: 101 },
      ],
      overlaysByEditor: {},
      canonical: {},
    });

    expect(entries.phone.map(entry => entry.editorUserId)).toEqual(['editorA', 'editorB']);
  });

  it('рішення про версію чистить журнал і знімає ключ, якого ніхто не тримає', async () => {
    await settleSupersededOverlayValue({
      editorUserId: 'editorA',
      cardUserId: 'card-1',
      fieldName: 'phone',
      value: '380503355667',
      action: 'discard',
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/history/update/card-1' }),
      { h1: null },
    );
    expect(updateSearchId).toHaveBeenCalledWith(
      'phone', '380503355667', 'card-1', 'remove', { verify: true, throwOnError: true },
    );
  });

  it('лишає журнал для повтору, коли перевірка searchId не вдалася', async () => {
    get.mockImplementation(async ({ path }) => {
      if (path === 'profileContacts/card-1') throw new Error('network');
      if (path === 'multiData/profileProposals/live/history/update/card-1') return { exists: () => true, val: () => HISTORY };
      return { exists: () => false, val: () => null };
    });

    await expect(settleSupersededOverlayValue({
      editorUserId: 'editorA',
      cardUserId: 'card-1',
      fieldName: 'phone',
      value: '380503355667',
      action: 'discard',
    })).rejects.toThrow('network');

    expect(update).not.toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/history/update/card-1' }),
      expect.anything(),
    );
  });

  it('leaves a historical alias used by another unresolved author', async () => {
    const other = { ...HISTORY.h1, editorUserId: 'editorB', change: { added: ['+38 050 335 56 67'] } };
    mockReads({ history: { ...HISTORY, other } });

    await settleSupersededOverlayValue({
      editorUserId: 'editorA', cardUserId: 'card-1', fieldName: 'phone',
      value: '380503355667', action: 'discard',
    });

    expect(updateSearchId).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/history/update/card-1' }), { h1: null },
    );
  });

  it('does not keep a retired alias for an already discarded history entry', async () => {
    mockReads({ history: { ...HISTORY, terminal: { ...HISTORY.h1, editorUserId: 'editorB', action: 'discard' } } });

    await settleSupersededOverlayValue({
      editorUserId: 'editorA', cardUserId: 'card-1', fieldName: 'phone',
      value: '380503355667', action: 'discard',
    });

    expect(updateSearchId).toHaveBeenCalledWith(
      'phone', '380503355667', 'card-1', 'remove', { verify: true, throwOnError: true },
    );
  });

  it('indexes an accepted correction while retaining the submitted alias used by an active pair', async () => {
    const pair = { from: '380509677493', to: '+38 050 335 56 67' };
    const record = {
      fields: { phone: { removed: [pair.from] } },
      proposal: { replacements: JSON.stringify({ phone: [pair] }) },
    };
    mockReads({ overlays: { ...OVERLAYS, editorB: record } });
    expect(collectOverlaySearchIdValues(record)).toEqual([{ field: 'phone', value: pair.to }]);

    await settleSupersededOverlayValue({
      editorUserId: 'editorA', cardUserId: 'card-1', fieldName: 'phone',
      value: '380503355667', acceptedValue: '380503355668', action: 'accept',
    });

    expect(updateSearchId.mock.calls).toEqual([
      ['phone', '380503355668', 'card-1', 'add', { verify: true, throwOnError: true }],
    ]);
  });

  it('keeps the historical decision available when the index write fails', async () => {
    updateSearchId.mockRejectedValueOnce(new Error('index unavailable'));

    await expect(settleSupersededOverlayValue({
      editorUserId: 'editorA', cardUserId: 'card-1', fieldName: 'phone',
      value: '380503355667', action: 'discard',
    })).rejects.toThrow('index unavailable');

    expect(update).not.toHaveBeenCalled();
  });
});

describe('withdrawn overlay aliases', () => {
  it('lets an administrator remove an unreferenced alias after withdrawing its overlay', async () => {
    auth.currentUser = { uid: ADMIN_UIDS[0] };
    const overlays = { ...OVERLAYS };
    mockReads({ overlays, history: {} });
    remove.mockImplementation(async ({ path }) => {
      if (path === 'multiData/profileProposals/live/heads/update/card-1/editorA') delete overlays.editorA;
    });

    await removeOverlayForUserCard({ cardUserId: 'card-1', editorUserId: 'editorA' });

    expect(updateSearchId).toHaveBeenCalledWith(
      'phone', '380503355666', 'card-1', 'remove', { verify: true, throwOnError: true },
    );
  });

  it('keeps the same alias when the withdrawn proposal remains in unresolved history', async () => {
    auth.currentUser = { uid: ADMIN_UIDS[0] };
    const overlays = { ...OVERLAYS };
    mockReads({ overlays });
    remove.mockImplementation(async ({ path }) => {
      if (path === 'multiData/profileProposals/live/heads/update/card-1/editorA') delete overlays.editorA;
    });

    await removeOverlayForUserCard({ cardUserId: 'card-1', editorUserId: 'editorA' });
    expect(updateSearchId).not.toHaveBeenCalled();
  });

  it('withdraws a non-admin author’s overlay without probing private sources', async () => {
    auth.currentUser = { uid: 'editorA' };
    await removeOverlayForUserCard({ cardUserId: 'card-1', editorUserId: 'editorA' });
    expect(get).not.toHaveBeenCalled();
    expect(updateSearchId).not.toHaveBeenCalled();
  });
});

describe('рішення адміна не лишає слідів', () => {
  it('прийняте значення знімає записи журналу замість дописати «accept»', async () => {
    await settleOverlayValueForCard({
      editorUserId: 'editorA',
      cardUserId: 'card-1',
      fieldName: 'phone',
      value: '380503355666',
      action: 'accept',
    });

    expect(push).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/history/update/card-1' }),
      { h2: null },
    );
  });

  it('повідомляє про збій очищення журналу', async () => {
    get.mockImplementation(async ({ path }) => {
      if (path === 'multiData/profileProposals/live/heads/update/card-1/editorA') {
        return { exists: () => true, val: () => OVERLAYS.editorA };
      }
      if (path === 'multiData/profileProposals/live/history/update/card-1') throw new Error('history unavailable');
      return { exists: () => false, val: () => null };
    });

    await expect(settleOverlayValueForCard({
      editorUserId: 'editorA',
      cardUserId: 'card-1',
      fieldName: 'phone',
      value: '380503355666',
      action: 'discard',
    })).rejects.toThrow('history unavailable');
  });
});

describe('шар, який дублює картку', () => {
  it('знімається, щойно картка містить те саме значення', async () => {
    const canonical = { userId: 'card-1', phone: ['380509677493', '380503355666'] };
    mockReads({ canonical });
    onValue.mockImplementation((target, listener) => { listener(); return jest.fn(); });
    runTransaction.mockImplementation(async (target, updater) => {
      const next = updater(OVERLAYS.editorA);
      return { committed: next !== undefined, snapshot: { val: () => next } };
    });

    const pruned = await pruneOverlaysMatchingCanonical({
      cardUserId: 'card-1',
      canonical,
      overlaysByEditor: OVERLAYS,
    });

    expect(pruned).toBe(1);
    // Шар містив лише це поле — він іде цілком.
    expect(runTransaction.mock.calls[0][1](OVERLAYS.editorA)).toBeNull();
    expect(updateSearchId).not.toHaveBeenCalled();
  });

  it('лишає пропозицію, якої в картці ще немає', async () => {
    const pruned = await pruneOverlaysMatchingCanonical({
      cardUserId: 'card-1',
      canonical: CANONICAL,
      overlaysByEditor: OVERLAYS,
    });

    expect(pruned).toBe(0);
    expect(runTransaction).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('запис журналу з кількома значеннями', () => {
  // Одне збереження дописало A і B, друге поправило B на C.
  const MULTI_HISTORY = {
    m1: {
      cardUserId: 'card-1', editorUserId: 'editorA', action: 'edit', fieldName: 'phone',
      change: { added: ['380500000001', '380500000002'] }, at: 100,
    },
    m2: {
      cardUserId: 'card-1', editorUserId: 'editorA', action: 'edit', fieldName: 'phone',
      change: { added: ['380500000001', '380500000003'] }, at: 200,
    },
  };
  const MULTI_OVERLAY = {
    editorA: {
      updatedAt: 200,
      cardUserId: 'card-1',
      editorUserId: 'editorA',
      fields: { phone: { added: ['380500000001', '380500000003'] } },
    },
  };

  beforeEach(() => {
    let counter = 0;
    push.mockImplementation(() => ({ key: `rewritten-${(counter += 1)}` }));
    runTransaction.mockImplementation(async (refObject, updater) => {
      updater(MULTI_OVERLAY.editorA);
      return { committed: true };
    });
    mockReads({ overlays: MULTI_OVERLAY, history: MULTI_HISTORY });
  });

  it('рішення про A переписує записи з рештою значень, а не зносить їх', async () => {
    await settleOverlayValueForCard({
      editorUserId: 'editorA',
      cardUserId: 'card-1',
      fieldName: 'phone',
      value: '380500000001',
      action: 'accept',
    });

    const historyUpdate = update.mock.calls.find(([target]) => target.path === 'multiData/profileProposals/live/history/update/card-1');
    expect(historyUpdate[1]).toEqual({
      m1: null,
      'rewritten-1': expect.objectContaining({
        editorUserId: 'editorA', action: 'edit', fieldName: 'phone', at: 100,
        change: { added: ['380500000002'] },
      }),
      m2: null,
      'rewritten-2': expect.objectContaining({
        at: 200,
        change: { added: ['380500000003'] },
      }),
    });

    // B лишається попередньою версією, поки C — поточна пропозиція.
    const remainingHistory = Object.values(historyUpdate[1]).filter(Boolean);
    const entries = buildSupersededOverlayEntries({
      historyEntries: remainingHistory,
      overlaysByEditor: { editorA: { ...MULTI_OVERLAY.editorA, fields: { phone: { added: ['380500000003'] } } } },
      canonical: { userId: 'card-1', phone: ['380500000001'] },
    });
    expect(entries.phone.map(entry => entry.value)).toEqual(['380500000002']);
  });

  it('запис, у якому нічого не лишилось, зноситься цілком', async () => {
    mockReads({
      overlays: MULTI_OVERLAY,
      history: { solo: { ...MULTI_HISTORY.m1, change: { added: ['380500000001'] } } },
    });

    await settleOverlayValueForCard({
      editorUserId: 'editorA',
      cardUserId: 'card-1',
      fieldName: 'phone',
      value: '380500000001',
      action: 'discard',
    });

    const historyUpdate = update.mock.calls.find(([target]) => target.path === 'multiData/profileProposals/live/history/update/card-1');
    expect(historyUpdate[1]).toEqual({ solo: null });
  });
});

describe('paired list decisions', () => {
  const first = { from: '380501110001', to: '380501110003' };
  const second = { from: '380501110002', to: first.to };
  const fields = {
    phone: {
      added: [first.to, '380501110004'],
      removed: [first.from, second.from, '380501110005'],
    },
  };
  const record = {
    ...OVERLAYS.editorA,
    fields,
    proposal: { revision: 1, replacements: JSON.stringify({ phone: [first, second] }) },
  };

  it('settles only the chosen pair and preserves shared targets and unrelated history', async () => {
    const revised = { ...HISTORY.h2, change: { ...fields.phone, replacements: [first, second] } };
    const other = { ...HISTORY.h1, change: { added: [first.to] } };
    mockReads({ overlays: { editorA: record }, history: { revised, other } });
    onValue.mockImplementation((target, listener) => {
      listener();
      return jest.fn();
    });
    runTransaction.mockImplementation(async (target, updater) => {
      const next = updater(record);
      return { committed: next !== undefined, snapshot: { val: () => next } };
    });

    const result = await settleOverlayValueForCard({
      cardUserId: 'card-1', editorUserId: 'editorA', fieldName: 'phone',
      value: first.to, replacement: first, expectedCurrent: record, action: 'accept',
    });

    const remaining = { added: fields.phone.added, removed: [second.from, '380501110005'] };
    expect(result.remainingOverlay).toMatchObject({
      fields: { phone: remaining },
      proposal: { revision: 2, replacements: JSON.stringify({ phone: [second] }) },
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'multiData/profileProposals/live/history/update/card-1' }),
      { revised: null, 'entry-new': { ...revised, change: { ...remaining, replacements: [second] } } },
    );
  });

  it('does not auto-prune one side of a replacement when the new value is already canonical', async () => {
    const overlays = { editorA: record };
    const canonical = { userId: 'card-1', phone: [first.from, second.from, first.to, '380501110005'] };
    mockReads({ overlays, canonical });

    await expect(pruneOverlaysMatchingCanonical({
      cardUserId: 'card-1', overlaysByEditor: overlays, canonical,
    })).resolves.toBe(0);
    expect(runTransaction).not.toHaveBeenCalled();
  });
});
