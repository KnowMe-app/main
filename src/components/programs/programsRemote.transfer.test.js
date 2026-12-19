import { get, ref, update } from 'firebase/database';
import { transferProgramsBetweenCards } from './programsRemote';

jest.mock('../config', () => ({ database: {}, isReactionPermissionDeniedError: () => false }));
jest.mock('firebase/database', () => ({
  get: jest.fn(),
  ref: jest.fn((db, path) => path || ''),
  remove: jest.fn(),
  serverTimestamp: jest.fn(),
  set: jest.fn(),
  update: jest.fn(async () => undefined),
}));

const sm = (id, location) => ({ id, type: 'sm', location, payments: { final: { amount: 20000, currency: 'USD' } } });
beforeEach(() => {
  ref.mockImplementation((db, path) => path || '');
  update.mockResolvedValue(undefined);
});

const snap = value => ({ exists: () => value != null, val: () => value });

it('зберігає старі програми отримувача з анкети, коли вузла програм у нього ще немає', async () => {
  get.mockImplementation(async path => snap(path.endsWith('/A') ? { updatedAt: 1, items: { p1: sm('p1', 'Грузія') } } : null));
  const { items, added } = await transferProgramsBetweenCards({
    sourceUserId: 'A',
    targetUserId: 'B',
    targetFallbackItems: { p1: sm('p1', 'Київ') },
  });
  expect(added).toHaveLength(1);
  expect(Object.values(items).map(item => item.location).sort()).toEqual(['Грузія', 'Київ']);
  const written = update.mock.calls[0][1]['multiData/programs/B'].items;
  expect(Object.keys(written)).toHaveLength(2);
});
