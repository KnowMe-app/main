import { planCardProposalsTransfer, transferProposalsBetweenCards } from './cardProposalsTransfer';
import { createProfileProposalAdapter } from './createProfileProposalAdapter';
import { getOverlaysForCard, settleOverlayValueForCard } from './multiAccountEdits';
import { profileProposalService } from './profileProposalRepository';
import { updateProfileProposalAdapter } from './updateProfileProposalAdapter';

jest.mock('components/config', () => ({ auth: { currentUser: { uid: 'admin' } }, database: {} }));
jest.mock('./multiAccountEdits', () => ({
  ...jest.requireActual('./multiAccountEdits'),
  getOverlaysForCard: jest.fn(),
  settleOverlayValueForCard: jest.fn(),
}));
jest.mock('./profileProposalRepository', () => ({ profileProposalService: { saveDraft: jest.fn(async value => value) } }));
jest.mock('./createProfileProposalAdapter', () => ({
  createProfileProposalAdapter: { get: jest.fn() },
}));
jest.mock('./updateProfileProposalAdapter', () => ({
  updateProfileProposalAdapter: { get: jest.fn(), save: jest.fn(async value => value), checkTarget: jest.fn() },
}));

const record = (fields, extra = {}) => ({ fields, updatedAt: 5, cardUserId: 'SRC', editorUserId: 'E', ...extra });
const plan = (fields, targetCard, targetChanges, extra) => planCardProposalsTransfer({
  sourceRecord: record(fields, extra), targetCard, targetChanges,
}).changes;

beforeEach(() => {
  jest.clearAllMocks();
  createProfileProposalAdapter.get.mockResolvedValue({ proposal: { id: 'legacy-draft' } });
  // Те, що лишає справжнє зняття одного значення.
  settleOverlayValueForCard.mockImplementation(async ({ expectedCurrent, fieldName, value }) => {
    const fields = { ...expectedCurrent.fields };
    const added = (fields[fieldName].added || []).filter(item => item !== value);
    if (added.length) fields[fieldName] = { added };
    else delete fields[fieldName];
    return { remainingOverlay: Object.keys(fields).length ? { ...expectedCurrent, fields } : null };
  });
});

describe('planCardProposalsTransfer', () => {
  it('додає лише те, чого отримувач ще не має ні в анкеті, ні в пропозиції', () => {
    expect(plan(
      { weight: { added: ['80', '82'] }, height: { added: ['168'] }, city: { added: ['Київ'] } },
      { weight: ['82'], city: 'київ' },
      { height: { added: ['170'] } },
    )).toEqual({ weight: { added: ['80'] }, height: { added: ['170', '168'] } });
  });

  it('заміна лишається заміною, коли старе значення є й тут, інакше стає додаванням', () => {
    const change = { city: { from: 'Київ', to: 'Львів' } };
    expect(plan(change, { city: 'Київ' })).toEqual({
      city: { added: ['Львів'], removed: ['Київ'], replacements: [{ from: 'Київ', to: 'Львів' }] },
    });
    expect(plan(change, { city: 'Одеса' })).toEqual({ city: { added: ['Львів'] } });
  });

  it('прибирає лише те, що стоїть на отримувачі', () => {
    const change = { phone: { removed: ['1', '2'] } };
    expect(plan(change, { phone: ['2', '3'] })).toEqual({ phone: { removed: ['2'] } });
    expect(plan(change, {})).toEqual({});
  });
});

describe('transferProposalsBetweenCards', () => {
  const run = targetCard => transferProposalsBetweenCards({ sourceCardId: 'SRC', targetCard, actorUid: 'admin' });
  const source = extra => getOverlaysForCard.mockResolvedValue({
    E: { expectedCurrent: record({ weight: { added: ['80', '82'] } }, extra) },
  });

  it('заводить пропозицію того самого автора, а тоді знімає з дубля кожне значення', async () => {
    source({ adminOnly: true });
    updateProfileProposalAdapter.get.mockResolvedValue(null);
    await expect(run({ userId: 'DST', weight: '82' })).resolves.toEqual({ moved: 1, cleared: 2 });
    expect(updateProfileProposalAdapter.save).toHaveBeenCalledWith(expect.objectContaining({
      createdBy: 'E', targetCardId: 'DST', revision: 1, adminOnly: true,
      changes: { weight: { added: ['80'] } },
      // Автор пропозиції читає свій шар: значень чужої картки там бути не може.
      originalValues: {},
    }), { current: null, actorUid: 'admin' });
  });

  it('до чернетки називає її пропозицію', async () => {
    source();
    updateProfileProposalAdapter.get.mockResolvedValue(null);
    await run({ userId: 'DR', __profileMutationOperation: 'create', __profileMutationCreatedBy: 'bot' });
    expect(updateProfileProposalAdapter.save.mock.calls[0][0].targetCreateProposalId).toBe('legacy-draft');
  });

  it('дописує в наявну пропозицію автора', async () => {
    source();
    const proposal = { id: 'p', changes: { city: { added: ['Київ'] } }, originalValues: {} };
    updateProfileProposalAdapter.get.mockResolvedValue({ proposal });
    await run({ userId: 'DST' });
    expect(profileProposalService.saveDraft).toHaveBeenCalledWith(expect.objectContaining({
      id: 'p', changes: { city: { added: ['Київ'] }, weight: { added: ['80', '82'] } },
    }), { expected: proposal });
  });

  it('нічого не знімає з дубля, коли запис отримувача не пройшов або йде розгляд', async () => {
    source();
    updateProfileProposalAdapter.get.mockResolvedValue(null);
    updateProfileProposalAdapter.save.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
    await expect(run({ userId: 'DST' })).rejects.toThrow('PERMISSION_DENIED');
    source({ reviewClaim: { fieldName: 'weight' } });
    await expect(run({ userId: 'DST' })).rejects.toThrow('розглядають');
    expect(settleOverlayValueForCard).not.toHaveBeenCalled();
  });
});
