// Програми, збережені під схованою анкетою, лягають у свій вузол, але версії
// в картку не ставлять: інакше збереження показало б програми агенції під
// батьками, які в картці лишились (`isProgramsOwnerRoleHidden`).

jest.mock('../config', () => ({ database: {}, isReactionPermissionDeniedError: () => false }));

const mockUpdate = jest.fn();
const mockGet = jest.fn();
jest.mock('firebase/database', () => ({
  get: (...args) => mockGet(...args),
  ref: (_db, path = '') => path,
  remove: jest.fn(),
  serverTimestamp: () => ({ '.sv': 'timestamp' }),
  set: jest.fn(),
  update: (...args) => mockUpdate(...args),
}));

const { importAgencyProgram, writeProgramsToDb } = require('./programsRemote');
const { resetProgramsStoreForTests, saveCardPrograms } = require('../../utils/programsStore');

const program = { id: 'p1', type: 'ed', location: 'Київ', payments: { final: { amount: 1500, currency: 'USD' } } };

beforeEach(() => {
  mockUpdate.mockReset().mockResolvedValue(undefined);
  mockGet.mockReset();
  resetProgramsStoreForTests();
  window.localStorage.clear();
});

it('пише версію в картку разом із програмами', async () => {
  await writeProgramsToDb('U1', { p1: program }, 5);
  expect(mockUpdate).toHaveBeenCalledWith('', {
    'multiData/programs/U1': { updatedAt: 5, items: { p1: program } },
    'matchingCards/U1/programsAt': 5,
  });
});

it('під схованою роллю-власницею — програми без версії в картці', async () => {
  await writeProgramsToDb('U1', { p1: program }, 5, { advertise: false });
  expect(mockUpdate).toHaveBeenCalledWith('', {
    'multiData/programs/U1': { updatedAt: 5, items: { p1: program } },
    'matchingCards/U1/programsAt': null,
  });
});

it('«Мій профіль» передає це писачеві через сховище програм', async () => {
  await saveCardPrograms('U2', { p1: program }, { advertise: false });
  const [, patch] = mockUpdate.mock.calls[0];
  expect(patch['multiData/programs/U2']).toEqual(expect.objectContaining({ items: expect.any(Object) }));
  expect(patch['matchingCards/U2/programsAt']).toBeNull();
});

it('відмову бази не обходить урізаним записом — кидає її далі', async () => {
  mockUpdate.mockRejectedValue(new Error('PERMISSION_DENIED'));
  const withWishes = { p1: { ...program, requirements: { bloodGroups: '2,3', eyeColors: 'Brown' } } };
  await expect(writeProgramsToDb('U1', withWishes, 5)).rejects.toThrow('PERMISSION_DENIED');
  expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('імпортує одну програму агенції й оновлює мітки одним записом', async () => {
  mockGet.mockResolvedValueOnce({ val: () => ({ role: 'ag', feedDate: '2026-11-01' }) });
  mockGet.mockResolvedValueOnce({ val: () => null });
  mockGet.mockResolvedValueOnce({ exists: () => true, val: () => ({ items: { another: program } }) });
  const imported = {
    id: 'test-sm', type: 'sm', location: 'Україна',
    payments: { final: { amount: 18500, currency: 'EUR' } },
  };
  await expect(importAgencyProgram('U1', imported)).resolves.toMatchObject({ program: imported, visibleInFeed: true, publication: null });
  expect(mockUpdate).toHaveBeenCalledWith('', {
    'multiData/programs/U1/items/test-sm': expect.objectContaining(imported),
    'multiData/programs/U1/updatedAt': { '.sv': 'timestamp' },
    'matchingCards/U1/programsAt': { '.sv': 'timestamp' },
  });
});

it.each([{ role: 'ag' }, { role: 'ag', feedDate: false }])('імпортує програму неопублікованої агенції й планує публікацію лише агенції', async card => {
  mockGet.mockResolvedValueOnce({ val: () => card });
  mockGet.mockResolvedValueOnce({ val: () => null });
  mockGet.mockResolvedValueOnce({ exists: () => false });

  await expect(importAgencyProgram('U1', program)).resolves.toMatchObject({
    program,
    visibleInFeed: false,
    publication: { publish: true, publishAudience: null, hiddenRoles: '' },
  });
  expect(mockUpdate).toHaveBeenCalledWith('', {
    'multiData/programs/U1/items/p1': expect.objectContaining(program),
    'multiData/programs/U1/updatedAt': { '.sv': 'timestamp' },
    'matchingCards/U1/programsAt': { '.sv': 'timestamp' },
  });
});

it('імпортує програму схованої ролі агенції без показу під іншою роллю', async () => {
  mockGet.mockResolvedValueOnce({ val: () => ({ role: 'ip', feedDate: '2026-11-01' }) });
  mockGet.mockResolvedValueOnce({ val: () => 'ag' });
  mockGet.mockResolvedValueOnce({ exists: () => false });

  await expect(importAgencyProgram('U1', program)).resolves.toMatchObject({ program, visibleInFeed: false, publication: { hiddenRoles: '' } });
  expect(mockGet).toHaveBeenCalledWith('profileDetails/U1/hiddenRoles');
  expect(mockUpdate).toHaveBeenCalledWith('', {
    'multiData/programs/U1/items/p1': expect.objectContaining(program),
    'multiData/programs/U1/updatedAt': { '.sv': 'timestamp' },
    'matchingCards/U1/programsAt': null,
  });
});

it('підказує, яку роль треба зберегти в неагентській анкеті', async () => {
  mockGet.mockResolvedValueOnce({ val: () => ({ role: 'ip', feedDate: '2026-11-01' }) });
  mockGet.mockResolvedValueOnce({ val: () => null });
  await expect(importAgencyProgram('U1', program)).rejects.toThrow('збережіть в анкеті роль «Агенція»');
  expect(mockUpdate).not.toHaveBeenCalled();
});

it('роль рядком «sm, ag» — агенція: програма імпортується, публікується лише агенція', async () => {
  mockGet.mockResolvedValueOnce({ val: () => ({ role: 'sm, ag' }) });
  mockGet.mockResolvedValueOnce({ val: () => null });
  mockGet.mockResolvedValueOnce({ exists: () => false });

  await expect(importAgencyProgram('U1', program)).resolves.toMatchObject({
    visibleInFeed: false,
    publication: { publish: true, publishAudience: null, hiddenRoles: 'sm' },
  });
  expect(mockUpdate).toHaveBeenCalledWith('', expect.objectContaining({ 'matchingCards/U1/programsAt': { '.sv': 'timestamp' } }));
});
