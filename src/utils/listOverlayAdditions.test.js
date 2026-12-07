import { get, ref } from 'firebase/database';
import {
  clearListOverlayAdditionsCache,
  dropEntriesPresentInCard,
  loadListOverlayAdditions,
} from './listOverlayAdditions';

jest.mock('components/config', () => ({ database: {}, auth: { currentUser: null } }));
jest.mock('firebase/database', () => ({
  get: jest.fn(),
  ref: jest.fn((db, path) => ({ path })),
}));
jest.mock('utils/multiAccountEdits', () => ({
  buildOverlayFieldEntries: raw => ({ blood: [{ value: raw.editor1.blood, editorUserId: 'editor1' }] }),
}));

/** Картки списку читають доповнення раз на хвилину і не пишуть нічого. */
describe('loadListOverlayAdditions', () => {
  beforeEach(() => {
    clearListOverlayAdditionsCache();
    get.mockReset();
    get.mockResolvedValue({ exists: () => true, val: () => ({ editor1: { blood: '+' } }) });
  });

  it('читає вузол пропозицій картки і розкладає по полях', async () => {
    const fields = await loadListOverlayAdditions('AA9110', { now: 1000 });
    expect(fields.blood[0].value).toBe('+');
    expect(ref.mock.calls[0][1]).toMatch(/\/AA9110$/);
  });

  it('повтор у межах хвилини — без другого читання, після — читає знову', async () => {
    await loadListOverlayAdditions('AA9110', { now: 1000 });
    await loadListOverlayAdditions('AA9110', { now: 30000 });
    expect(get).toHaveBeenCalledTimes(1);
    await loadListOverlayAdditions('AA9110', { now: 62000 });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('відмову не кешує', async () => {
    get.mockRejectedValueOnce(new Error('Permission denied'));
    await expect(loadListOverlayAdditions('AA9110', { now: 1000 })).rejects.toThrow('Permission denied');
    await expect(loadListOverlayAdditions('AA9110', { now: 2000 })).resolves.toBeTruthy();
  });
});

describe('dropEntriesPresentInCard', () => {
  it('ховає те, що картка вже містить, і попередні версії', () => {
    const result = dropEntriesPresentInCard({
      telegram: [{ value: 'id51', editorUserId: 'e' }, { value: '@Old', editorUserId: 'e' }],
      blood: [{ value: '+', editorUserId: 'e', superseded: true }],
      phone: [{ value: '380671', editorUserId: 'e', isDeleted: true }, { value: '380999', editorUserId: 'e', isDeleted: true }],
    }, { telegram: ['@old'], phone: '380671' });
    expect(result).toEqual({
      telegram: [{ value: 'id51', editorUserId: 'e' }],
      phone: [{ value: '380671', editorUserId: 'e', isDeleted: true }],
    });
  });
});
