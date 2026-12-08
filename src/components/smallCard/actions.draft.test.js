jest.mock('components/config', () => ({
  fetchUserById: jest.fn(),
  updateProfileNodesInRTDB: jest.fn(),
  updateDataInRealtimeDB: jest.fn(),
}));
jest.mock('utils/cache', () => ({ updateCachedUser: jest.fn() }));
jest.mock('utils/multiAccountEdits', () => ({
  isAccountProfileCard: jest.fn(() => false),
}));
jest.mock('utils/profileRecordSource', () => ({
  ...jest.requireActual('utils/profileRecordSource'),
  saveDraftProfileFields: jest.fn(async () => ({ cardId: 'draft-1', revision: 29 })),
}));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn() } }));

const { updateProfileNodesInRTDB, updateDataInRealtimeDB } = require('components/config');
const { updateCachedUser } = require('utils/cache');
const { saveDraftProfileFields } = require('utils/profileRecordSource');
const toast = require('react-hot-toast').default;
const { handleChange, handleSubmit, removeField } = require('./actions');

// Чернетка з видачі пошуку на AddNewProfile: несе адресу свого джерела.
const draftCard = (overrides = {}) => ({
  userId: 'draft-1',
  name: 'Олена',
  phone: '380505554409',
  role: 'ed',
  __profileMutationOperation: 'create',
  __profileMutationCreatedBy: 'author-1',
  __profileMutationRevision: 28,
  ...overrides,
});

const runUpdater = (state, updater) => (typeof updater === 'function' ? updater(state) : updater);

describe('швидкі поля картки списку для чернетки', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('пише правку в саму чернетку, а не у вузли готової анкети', async () => {
    await handleSubmit(draftCard({ getInTouch: '10.12.2026', cycleStatus: 'menstruation' }), 'overwrite');

    expect(updateProfileNodesInRTDB).not.toHaveBeenCalled();
    expect(updateDataInRealtimeDB).not.toHaveBeenCalled();
    // Чернетки не лежать у спільному кеші карток.
    expect(updateCachedUser).not.toHaveBeenCalled();
    expect(saveDraftProfileFields).toHaveBeenCalledTimes(1);
    const [{ record, fields, deletedKeys }] = saveDraftProfileFields.mock.calls[0];
    expect(record.__profileMutationRevision).toBe(28);
    expect(fields).toEqual(expect.objectContaining({ getInTouch: '2026-12-10', cycleStatus: 'menstruation', role: 'ed' }));
    expect(deletedKeys).toEqual([]);
  });

  it('стерта дата чернетки йде як видалення поля', async () => {
    await handleSubmit(draftCard({ getInTouch: '' }), 'overwrite');

    const [{ fields, deletedKeys }] = saveDraftProfileFields.mock.calls[0];
    expect(deletedKeys).toEqual(['getInTouch']);
    expect(fields.getInTouch).toBeNull();
  });

  it('правки однієї чернетки йдуть по черзі, а не внапуск', async () => {
    const order = [];
    let releaseFirst;
    saveDraftProfileFields
      .mockImplementationOnce(() => new Promise(resolve => {
        order.push('first:start');
        releaseFirst = () => { order.push('first:end'); resolve({}); };
      }))
      .mockImplementationOnce(async () => { order.push('second:start'); return {}; });

    const first = handleSubmit(draftCard({ role: 'ag' }), 'overwrite');
    const second = handleSubmit(draftCard({ role: 'ip' }), 'overwrite');
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(['first:start']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['first:start', 'first:end', 'second:start']);
  });

  it('відмова запису чернетки не мовчить', async () => {
    saveDraftProfileFields.mockRejectedValueOnce(new Error('Чернетку змінили після того, як її відкрили.'));

    await expect(handleSubmit(draftCard({ role: 'ag' }), 'overwrite')).rejects.toThrow('Чернетку змінили');
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Чернетку змінили'));
    expect(updateProfileNodesInRTDB).not.toHaveBeenCalled();
  });

  it('дата дзвінка з картки списку чернетки доходить до чернетки', async () => {
    let users = { 'draft-1': draftCard() };
    const setUsers = updater => { users = runUpdater(users, updater); };

    handleChange(setUsers, undefined, 'draft-1', 'getInTouch', '15.12.2026', true, {});
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(updateProfileNodesInRTDB).not.toHaveBeenCalled();
    expect(saveDraftProfileFields).toHaveBeenCalledTimes(1);
    expect(saveDraftProfileFields.mock.calls[0][0].fields.getInTouch).toBe('2026-12-15');
  });

  it('хрестик на полі чернетки знімає поле в самій чернетці', async () => {
    const card = draftCard({ city: 'Київ', phone: ['380505554409', '380505554416'] });
    let users = { 'draft-1': card };
    const setUsers = updater => { users = runUpdater(users, updater); };

    removeField('draft-1', 'city', setUsers, undefined, 'city', { cardData: card });
    await new Promise(resolve => setTimeout(resolve, 0));
    removeField('draft-1', 'phone.1', setUsers, undefined, 'phone.1', { cardData: users['draft-1'] });
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(updateProfileNodesInRTDB).not.toHaveBeenCalled();
    const calls = saveDraftProfileFields.mock.calls.map(([args]) => args);
    expect(calls[0].deletedKeys).toEqual(['city']);
    expect(calls[0].fields.city).toBeNull();
    const last = calls[calls.length - 1];
    expect(last.fields.phone).toBe('380505554409');
    expect(last.deletedKeys).not.toContain('phone.1');
  });

  it('правка лише адресою чернетки й зміненими полями не тягне старих позначок', async () => {
    const { userId, __profileMutationOperation, __profileMutationCreatedBy, __profileMutationRevision } = draftCard();
    await handleSubmit({
      userId, __profileMutationOperation, __profileMutationCreatedBy, __profileMutationRevision,
      lastCycle: '2026-12-01',
    }, 'overwrite');

    const [{ fields }] = saveDraftProfileFields.mock.calls[0];
    expect(Object.keys(fields).sort()).toEqual(['lastCycle', 'userId']);
  });

  it('готова картка й далі пишеться у свої вузли', async () => {
    await handleSubmit({ userId: 'AB1', role: 'ed' }, 'overwrite');
    expect(saveDraftProfileFields).not.toHaveBeenCalled();
    expect(updateProfileNodesInRTDB).toHaveBeenCalledTimes(1);
  });
});
