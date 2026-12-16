import { evaluateFlowFormulas } from './flowCompositeFormulas';

const group = (ref, sign = 1) => ({ kind: 'group', ref, sign });
const formula = (ref, sign = 1) => ({ kind: 'formula', ref, sign });
const totalsByPath = {
  Income: { uah: 6000, usd: 150, eur: 120 },
  'Costs/A': { uah: 1200, usd: 30, eur: 24 },
  'Costs/B': { uah: 800, usd: 20, eur: 16 },
  Other: { uah: 400, usd: 10, eur: 8 },
};

describe('evaluateFlowFormulas', () => {
  it('combines groups, subgroups and named formulas regardless of order', () => {
    const result = evaluateFlowFormulas({
      totalsByPath,
      formulas: [
        { id: 'net', terms: [group('Income'), formula('expenses', -1)] },
        { id: 'expenses', terms: [group('Costs'), group('Other')] },
      ],
    });
    expect(result[0].totals).toEqual({ uah: 3600, usd: 90, eur: 72 });
    expect(result[1].totals).toEqual({ uah: 2400, usd: 60, eur: 48 });
  });

  it('does not convert all UAH again at a single rate', () => {
    const result = evaluateFlowFormulas({
      totalsByPath: { A: { uah: 4000, usd: 100, eur: 90 }, B: { uah: 4500, usd: 100, eur: 95 } },
      formulas: [{ id: 'both', terms: [group('A'), group('B')] }],
    });
    expect(result[0].totals).toEqual({ uah: 8500, usd: 200, eur: 185 });
  });

  it('returns errors for cycles and broken references, without blocking independent formulas', () => {
    const result = evaluateFlowFormulas({
      totalsByPath,
      formulas: [
        { id: 'a', terms: [formula('b')] },
        { id: 'b', terms: [formula('a')] },
        { id: 'c', terms: [group('Removed')] },
        { id: 'd', terms: [formula('removed')] },
        { id: 'ok', terms: [group('Other')] },
      ],
    });
    expect(result.map(item => item.error)).toEqual(['cycle', 'cycle', 'missing-group', 'missing-formula', undefined]);
    expect(result[4].totals.usd).toBe(10);
  });

  it('keeps known empty groups at zero and unknown currency amounts unavailable', () => {
    const result = evaluateFlowFormulas({
      knownGroups: ['Empty'],
      totalsByPath: { A: { uah: 10, usd: null, eur: 2 } },
      formulas: [
        { id: 'empty', terms: [group('Empty')] },
        { id: 'partial', terms: [group('A'), formula('empty')] },
      ],
    });
    expect(result[0].totals).toEqual({ uah: 0, usd: 0, eur: 0 });
    expect(result[1].totals).toEqual({ uah: 10, usd: null, eur: 2 });
  });

  it('rejects duplicate ids and invalid signs and preserves negative balances', () => {
    const result = evaluateFlowFormulas({
      totalsByPath,
      formulas: [
        { id: 'dup', terms: [group('Other')] },
        { id: 'dup', terms: [group('Income')] },
        { id: 'bad', terms: [group('Other', 2)] },
        { id: 'neg', terms: [group('Other', -1)] },
      ],
    });
    expect(result.map(item => item.error)).toEqual(['duplicate-formula-id', 'duplicate-formula-id', 'invalid-term', undefined]);
    expect(result[3].totals).toEqual({ uah: -400, usd: -10, eur: -8 });
  });
});
