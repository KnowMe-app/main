jest.mock('components/config', () => ({ resolveFlowExchangeRatesForMode: jest.fn() }));

const {
  planFlowGroupChange,
  normalizeFlowCalculationSettings,
  readFlowCalculationSettings,
  writeFlowCalculationSettings,
  clearFlowCalculationSettings,
  findFlowFormulaOverlaps,
  validateFlowFormulaDraft,
  findFlowFormulaDependents,
} = require('./flowCalculationSettings');

const makeStorage = () => {
  const data = new Map();
  return {
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
};
const group = (ref, sign = 1) => ({ kind: 'group', ref, sign });
const link = ref => ({ kind: 'formula', ref, sign: 1 });
const definition = (id, terms, showOnMain = false) => ({ id, name: id, terms, showOnMain });

describe('Flow calculation settings on device', () => {
  it('persists only valid top-level modes and explicitly enabled visibility per owner', () => {
    const storage = makeStorage();
    const settings = {
      groupExchangeRateModes: { A: 'nbu', B: 'sell', C: 'unknown', 'A/Sub': 'buy' },
      formulas: [definition('one', [group('A')], true), { ...definition('two', [link('one')]), showOnMain: 'true' }],
    };
    expect(writeFlowCalculationSettings(storage, 'owner-a', settings)).toBe(true);
    expect(readFlowCalculationSettings(storage, 'owner-a')).toEqual({
      status: 'ok',
      settings: {
        groupExchangeRateModes: { A: 'nbu', B: 'sell' },
        formulas: [settings.formulas[0], definition('two', [link('one')])],
      },
    });
    expect(readFlowCalculationSettings(storage, 'owner-b').status).toBe('empty');
    expect(writeFlowCalculationSettings(storage, '', settings)).toBe(false);
    expect(clearFlowCalculationSettings(storage, 'owner-a')).toBe(true);
    expect(readFlowCalculationSettings(storage, 'owner-a').status).toBe('empty');
  });

  it('distinguishes malformed data from empty or inaccessible storage', () => {
    const storage = makeStorage();
    storage.setItem('km.flowCalculationSettings.v1:owner', '{');
    expect(readFlowCalculationSettings(storage, 'owner').status).toBe('invalid');
    const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    expect(readFlowCalculationSettings(blocked, 'owner').status).toBe('unavailable');
    expect(writeFlowCalculationSettings(blocked, 'owner', { groupExchangeRateModes: {}, formulas: [] })).toBe(false);
  });

  it('rejects duplicate ids and malformed definitions, preserving broken source references for repair', () => {
    const a = definition('a', [group('Removed')]);
    expect(normalizeFlowCalculationSettings({ groupExchangeRateModes: {}, formulas: [a, a] })).toBeNull();
    expect(normalizeFlowCalculationSettings({ groupExchangeRateModes: {}, formulas: [definition('a', [])] })).toBeNull();
    expect(normalizeFlowCalculationSettings({ groupExchangeRateModes: {}, formulas: [a] }).formulas).toEqual([a]);
  });

  it('warns about repeated operands or ancestor/child overlap but not neighboring group names', () => {
    expect(findFlowFormulaOverlaps([group('A'), group('A/Sub', -1), group('AB'), link('x'), link('x')]))
      .toEqual([[0, 1], [3, 4]]);
  });

  it('validates the draft against existing dependencies and known groups', () => {
    const a = definition('a', [link('b')]);
    expect(validateFlowFormulaDraft({ draft: definition('b', [link('a')]), formulas: [a] }).error).toBe('cycle');
    expect(validateFlowFormulaDraft({ draft: definition('b', [group('Missing')]) }).error).toBe('missing-group');
    expect(validateFlowFormulaDraft({
      draft: definition('b', [group('A'), group('A/Sub')]), knownGroups: ['A/Sub'],
    }).overlaps).toEqual([[0, 1]]);
  });

  it('warns when a formula operand includes a directly selected group', () => {
    const formulas = [definition('expenses', [group('Costs')])];
    expect(validateFlowFormulaDraft({
      draft: definition('balance', [link('expenses'), group('Costs/A')]),
      formulas, knownGroups: ['Costs/A'],
    }).overlaps).toEqual([[0, 1]]);
  });

  it('reports dependent formulas transitively even with a circular dependency', () => {
    const formulas = [definition('a', [link('c')]), definition('b', [link('a')]),
      definition('c', [link('b')]), definition('independent', [group('A')])];
    expect(findFlowFormulaDependents(formulas, 'a').map(item => item.id)).toEqual(['b', 'c']);
  });
});

describe('planFlowGroupChange', () => {
  const before = {
    groupExchangeRateModes: { A: 'nbu', B: 'sell' },
    formulas: [definition('sub', [group('A/One')]), definition('net', [link('sub'), group('B', -1)])],
  };
  it('moves nested references and rates on rename without mutating history', () => {
    const plan = planFlowGroupChange(before, { from: 'A', to: 'New' });
    expect(plan.after.groupExchangeRateModes).toEqual({ New: 'nbu', B: 'sell' });
    expect(plan.after.formulas[0].terms[0].ref).toBe('New/One');
    expect(plan.before.formulas[0].terms[0].ref).toBe('A/One');
  });
  it('blocks indirect double counting and preserves the destination mode on safe merges', () => {
    const change = { from: 'A', to: 'B', merge: true };
    expect(planFlowGroupChange(before, change)).toEqual({ conflict: true });
    const plan = planFlowGroupChange({ ...before, formulas: before.formulas.slice(0, 1) }, change);
    expect(plan.after.groupExchangeRateModes).toEqual({ B: 'sell' });
  });
  it('drops deleted rates but keeps missing formula sources repairable', () => {
    const plan = planFlowGroupChange(before, { from: 'A' });
    expect(plan.after.groupExchangeRateModes).toEqual({ B: 'sell' });
    expect(plan.after.formulas).toEqual(before.formulas);
  });
});
