import { CSECTION_REPEAT_KEY, normalizeProgram, programBreakdown } from '../donorPrograms';

const program = normalizeProgram({
  id: 'sm-ua',
  type: 'sm',
  payments: {
    final: { amount: 19500, currency: 'EUR' },
    cSection: { amount: 1500, currency: 'EUR', repeatAmount: '1000' },
  },
});

const additionalOf = (options = {}) => programBreakdown(program, options).additional
  .map(item => [item.key, item.money.amount]);

// Перший КС і повторний — два варіанти однієї виплати: відмічається один,
// а що відомо з анкети читачки, те й лишається.
describe('кесарів розтин: перший або повторний', () => {
  it('нормалізація тримає суму повторного КС числом', () => {
    expect(program.payments.cSection).toEqual({ amount: 1500, currency: 'EUR', repeatAmount: 1000 });
  });

  it('КС невідомо — обидва варіанти, взаємовиключні', () => {
    const { additional } = programBreakdown(program);
    expect(additional.map(item => [item.key, item.money.amount])).toEqual([['cSection', 1500], [CSECTION_REPEAT_KEY, 1000]]);
    expect(additional.every(item => item.exclusive?.length === 2)).toBe(true);
  });

  it('без КС у анкеті — лише повна сума, з КС — лише повторна', () => {
    expect(additionalOf({ facts: { csections: 0 } })).toEqual([['cSection', 1500]]);
    expect(additionalOf({ facts: { csections: 1 } })).toEqual([[CSECTION_REPEAT_KEY, 1000]]);
    expect(additionalOf({ facts: { csections: null } })).toHaveLength(2);
  });

  it('відмічено обидва — рахується останній; «до …» бере більший варіант', () => {
    const both = programBreakdown(program, { selectedBonusKeys: ['cSection', CSECTION_REPEAT_KEY] });
    expect(both.total.amount).toBe(20500);
    expect(both.max.amount).toBe(21000);
  });

  it('КС без повторної суми — одна виплата, як раніше', () => {
    const plain = normalizeProgram({ id: 'p', type: 'sm', payments: { final: { amount: 1, currency: 'USD' }, cSection: { amount: 1000, currency: 'USD' } } });
    expect(programBreakdown(plain).additional.map(item => item.key)).toEqual(['cSection']);
    expect(programBreakdown(plain).additional[0].exclusive).toBeUndefined();
  });
});
