import { evaluateFlowFormulas } from './flowCompositeFormulas';

const group = (ref, op = '+') => ({ kind: 'group', ref, op });
const formula = (ref, op = '+') => ({ kind: 'formula', ref, op });
const number = (value, op = '+', percent = false) => ({ kind: 'number', value, op, percent });
const totalsByPath = {
  Income: { uah: 6000, usd: 150, eur: 120 },
  'Costs/A': { uah: 1200, usd: 30, eur: 24 },
  'Costs/B': { uah: 800, usd: 20, eur: 16 },
  Other: { uah: 400, usd: 10, eur: 8 },
};
const uahOf = (formulas, extra = {}) => evaluateFlowFormulas({ totalsByPath, formulas, ...extra }).map(item => item.uah);

describe('evaluateFlowFormulas', () => {
  it('combines groups, subgroups and named formulas regardless of order', () => {
    expect(uahOf([
      { id: 'net', terms: [group('Income'), formula('expenses', '-')] },
      { id: 'expenses', terms: [group('Costs'), group('Other')] },
    ])).toEqual([3600, 2400]);
  });

  it('reads legacy signed terms saved before multiplication existed', () => {
    expect(uahOf([{ id: 'old', terms: [
      { kind: 'group', ref: 'Income', sign: 1 }, { kind: 'group', ref: 'Other', sign: -1 },
    ] }])).toEqual([5600]);
  });

  it('applies × and ÷ before + and −, with numbers and percentages', () => {
    expect(uahOf([
      { id: 'tax', terms: [group('Income'), group('Income', '-'), group('Income', '+'), number('5', '*', true)] },
      { id: 'yearly', terms: [number('18 500,5'), number('12', '*')] },
      { id: 'share', terms: [group('Costs'), group('Income', '/'), number('100', '*')] },
    ])).toEqual([300, 222006, 2000 / 6000 * 100]);
  });

  it('treats a standalone + or − percentage as a share of everything before it', () => {
    expect(uahOf([
      { id: 'vat', terms: [group('Income'), group('Other', '-'), number('20', '+', true)] },
      { id: 'discount', terms: [group('Income'), number('10', '-', true)] },
      { id: 'alone', terms: [number('10', '+', true)] },
    ])).toEqual([6720, 5400, 0.1]);
  });

  it('reports division by zero, cycles and broken references without blocking independent formulas', () => {
    const result = evaluateFlowFormulas({
      totalsByPath,
      knownGroups: ['Empty'],
      formulas: [
        { id: 'a', terms: [formula('b')] },
        { id: 'b', terms: [formula('a')] },
        { id: 'c', terms: [group('Removed')] },
        { id: 'd', terms: [formula('removed')] },
        { id: 'zero', terms: [group('Income'), group('Empty', '/')] },
        { id: 'ok', terms: [group('Other')] },
      ],
    });
    expect(result.map(item => item.error))
      .toEqual(['cycle', 'cycle', 'missing-group', 'missing-formula', 'division-by-zero', undefined]);
    expect(result[5].uah).toBe(400);
  });

  it('keeps unknown amounts unavailable instead of showing zero', () => {
    const result = evaluateFlowFormulas({
      knownGroups: ['Empty'],
      totalsByPath: { A: { uah: null }, B: { uah: 5 } },
      formulas: [
        { id: 'empty', terms: [group('Empty')] },
        { id: 'partial', terms: [group('B'), group('A')] },
      ],
    });
    expect(result[0].uah).toBe(0);
    expect(result[1]).toMatchObject({ uah: null, error: 'unavailable' });
  });

  it('rejects duplicate ids, invalid steps and a leading × or ÷, preserving negative balances', () => {
    const result = evaluateFlowFormulas({
      totalsByPath,
      formulas: [
        { id: 'dup', terms: [group('Other')] },
        { id: 'dup', terms: [group('Income')] },
        { id: 'bad', terms: [{ kind: 'group', ref: 'Other', sign: 2 }] },
        { id: 'lead', terms: [group('Other', '*')] },
        { id: 'nan', terms: [number('abc')] },
        { id: 'neg', terms: [group('Other', '-')] },
      ],
    });
    expect(result.map(item => item.error))
      .toEqual(['duplicate-formula-id', 'duplicate-formula-id', 'invalid-term', 'invalid-term', 'invalid-term', undefined]);
    expect(result[5].uah).toBe(-400);
  });
});
