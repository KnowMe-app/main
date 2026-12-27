import { mergeQueueMark, planQueueMarkTransfer, pregnancyHistoryQueuePath } from './pregnancyHistoryQueue';

describe('мітка «перескласти історію вагітностей»', () => {
  it('додає ключі й джерела без повторів, лишає новішу дату', () => {
    expect(mergeQueueMark({ updatedAt: 5, keys: 'loss', source: 'tg1' }, { updatedAt: 3, keys: 'loss,delivery', source: 'tg2' }))
      .toEqual({ updatedAt: 5, keys: 'loss,delivery', source: 'tg1,tg2' });
    expect(mergeQueueMark(null, { updatedAt: 3 })).toEqual({ updatedAt: 3 });
  });

  it('не перевищує межі правил', () => {
    const long = Array.from({ length: 200 }, (_, index) => `batch${index}`).join(',');
    const { source } = mergeQueueMark({ updatedAt: 1, source: long }, { updatedAt: 2, source: 'last' });
    expect(source.length).toBeLessThanOrEqual(500);
    expect(source.endsWith('last')).toBe(true);
  });

  it('переходить з дубля на отримувача; без мітки нічого не пише', () => {
    expect(planQueueMarkTransfer({ sourceCardId: 'a', targetCardId: 'b', source: { updatedAt: 2, keys: 'loss' }, target: null }))
      .toEqual({ [pregnancyHistoryQueuePath('b')]: { updatedAt: 2, keys: 'loss' }, [pregnancyHistoryQueuePath('a')]: null });
    expect(planQueueMarkTransfer({ sourceCardId: 'a', targetCardId: 'b', source: null, target: { updatedAt: 1 } })).toEqual({});
  });
});
