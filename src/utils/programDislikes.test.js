const mockSet = jest.fn(() => Promise.resolve());
const mockRemove = jest.fn(() => Promise.resolve());
const mockUpdate = jest.fn(() => Promise.resolve());
jest.mock('firebase/database', () => ({
  get: jest.fn(),
  ref: (database, path = '') => path,
  set: (...args) => mockSet(...args),
  remove: (...args) => mockRemove(...args),
  update: (...args) => mockUpdate(...args),
}));
jest.mock('../components/config', () => ({ database: {} }));

// eslint-disable-next-line import/first
import { clearProgramDislikes, parseProgramDislikes, setProgramDisliked } from './programDislikes';

describe('programDislikes', () => {
  beforeEach(() => { mockSet.mockClear(); mockRemove.mockClear(); mockUpdate.mockClear(); });

  it('вузол → ключі власник:програма, лише з часом', () => {
    expect([...parseProgramDislikes({ agA: { p1: 5, p2: 0 }, agB: { p3: 7 }, bad: true })]).toEqual(['agA:p1', 'agB:p3']);
  });

  it('ховає й повертає програму за ключем', async () => {
    await setProgramDisliked('me', 'agA:p1', true, 10);
    expect(mockSet).toHaveBeenCalledWith('multiData/programDislikes/me/agA/p1', 10);
    await setProgramDisliked('me', 'agA:p1', false);
    expect(mockRemove).toHaveBeenCalledWith('multiData/programDislikes/me/agA/p1');
    expect(await setProgramDisliked('me', 'bad/key', true)).toBe(false);
  });

  it('повернути всі — по картці, бо правила пишуть на рівні картки', async () => {
    await clearProgramDislikes('me', new Set(['agA:p1', 'agA:p2', 'agB:p3']));
    expect(mockUpdate).toHaveBeenCalledWith('', {
      'multiData/programDislikes/me/agA': null,
      'multiData/programDislikes/me/agB': null,
    });
  });
});
