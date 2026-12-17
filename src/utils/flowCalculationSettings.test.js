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
  resolveFlowFormulaRates,
  convertFlowFormulaResult,
  convertFlowFormulaResultByRows,
  isFlowFormulaLinearInGroups,
  listFlowFormulaGroups,
} = require('./flowCalculationSettings');

const makeStorage = () => {
  const data = new Map();
  return {
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
};
const group = (ref, sign = 1) => ({ kind: 'group', ref, op: sign === -1 ? '-' : '+' });
const link = ref => ({ kind: 'formula', ref, op: '+' });
const definition = (id, terms, showOnMain = false) => ({ id, name: id, terms, showOnMain, rateMode: '' });

describe('Flow calculation settings on device', () => {
  it('persists only valid group and subgroup modes and explicitly enabled visibility per owner', () => {
    const storage = makeStorage();
    const settings = {
      groupExchangeRateModes: { A: 'nbu', B: 'sell', C: 'unknown', 'A/Sub': 'buy', 'A/Sub/Deep': 'buy' },
      formulas: [definition('one', [group('A')], true), { ...definition('two', [link('one')]), showOnMain: 'true' }],
    };
    expect(writeFlowCalculationSettings(storage, 'owner-a', settings)).toBe(true);
    expect(readFlowCalculationSettings(storage, 'owner-a')).toEqual({
      status: 'ok',
      settings: {
        groupExchangeRateModes: { A: 'nbu', B: 'sell', 'A/Sub': 'buy' },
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
    expect(normalizeFlowCalculationSettings({ groupExchangeRateModes: {}, formulas: [a] }).formulas).toEqual([
      { id: 'a', name: 'a', showOnMain: false, rateMode: '', terms: [{ kind: 'group', op: '+', ref: 'Removed' }] },
    ]);
    expect(normalizeFlowCalculationSettings({ groupExchangeRateModes: {}, formulas: [
      { ...a, rateMode: 'bogus' },
    ] })).toBeNull();
  });

  it('stores numbers canonically and keeps percent and rate choices', () => {
    const saved = normalizeFlowCalculationSettings({ groupExchangeRateModes: {}, formulas: [{
      id: 'n', name: ' Податок ', rateMode: 'nbu', terms: [
        { kind: 'number', op: '+', value: '1 000,50' }, { kind: 'number', op: '*', value: '5', percent: true },
      ],
    }] });
    expect(saved.formulas[0]).toEqual({ id: 'n', name: 'Податок', showOnMain: false, rateMode: 'nbu', terms: [
      { kind: 'number', op: '+', value: '1000.5', percent: false }, { kind: 'number', op: '*', value: '5', percent: true },
    ] });
  });

  it('warns about repeated operands or ancestor/child overlap but not neighboring group names', () => {
    expect(findFlowFormulaOverlaps([group('A'), group('A/Sub', -1), group('AB'), link('x'), link('x')]))
      .toEqual([[0, 1], [3, 4]]);
  });

  it('does not warn when an overlapping group is scaled on purpose', () => {
    expect(findFlowFormulaOverlaps([
      group('Income'), { kind: 'group', ref: 'Income', op: '-' }, { kind: 'number', value: '10', op: '*', percent: true },
    ])).toEqual([]);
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

describe('formula equivalents at today\'s rate', () => {
  const rates = { current: { usd: 41.5, eur: 48 }, nbu: { usd: 42, eur: 49 }, sell: { usd: 43, eur: 50 } };
  const ratesForMode = mode => rates[mode] || null;
  const base = { exchangeRateMode: 'current', ratesForMode, customUsdRate: '' };
  const formulas = [definition('x', [group('A/One'), group('B', -1)]), definition('y', [link('x')])];

  it('uses the global rate and manual USD/UAH unless groups or the formula choose a rate', () => {
    expect(resolveFlowFormulaRates({ ...base, formula: formulas[1], formulas, customUsdRate: '40' }))
      .toMatchObject({ mode: 'current', source: 'global', usd: 40, eur: 48, manualUsd: true });
    expect(resolveFlowFormulaRates({
      ...base, formula: formulas[1], formulas, groupExchangeRateModes: { A: 'sell', B: 'sell' }, customUsdRate: '40',
    })).toMatchObject({ mode: 'sell', source: 'group', usd: 43, eur: 50, manualUsd: false });
    expect(resolveFlowFormulaRates({
      ...base, formula: formulas[0], formulas, groupExchangeRateModes: { A: 'sell' },
    })).toMatchObject({ mode: 'current', source: 'global' });
    expect(resolveFlowFormulaRates({
      ...base, formula: { ...formulas[0], rateMode: 'nbu' }, formulas, groupExchangeRateModes: { A: 'sell', B: 'sell' },
    })).toMatchObject({ mode: 'nbu', source: 'formula', usd: 42, eur: 49 });
  });

  it('converts once and leaves a missing rate unavailable', () => {
    expect(convertFlowFormulaResult({ uah: 840 }, { usd: 42, eur: null })).toEqual({ uah: 840, usd: 20, eur: null });
    expect(convertFlowFormulaResult({ uah: null, error: 'cycle' }, { usd: 42, eur: 49 }))
      .toEqual({ uah: null, usd: null, eur: null });
  });

  it('rows rate: $ is the same arithmetic over group dollar totals, like a per-row Excel sheet', () => {
    // Витрати: 41 000 грн за 41 + 43 000 грн за 43 = 2000 $; платежі 41 500 грн за 41,5 = 1000 $.
    const totalsByPath = {
      Costs: { uah: 84000, usd: 2000, eur: 1700 },
      Paid: { uah: 41500, usd: 1000, eur: 850 },
    };
    const formula = { ...definition('Rest', [group('Costs'), group('Paid', -1)]), rateMode: 'rows' };
    const { totals, rates } = convertFlowFormulaResultByRows({
      result: { id: 'Rest', uah: 42500 }, formula, formulas: [formula], knownGroups: ['Costs', 'Paid'], totalsByPath,
    });
    expect(totals).toEqual({ uah: 42500, usd: 1000, eur: 850 });
    expect(rates).toMatchObject({ mode: 'rows', average: true, linear: true, usd: 42.5, eur: 50 });
    expect(normalizeFlowCalculationSettings({ groupExchangeRateModes: {}, formulas: [formula] }).formulas[0].rateMode)
      .toBe('rows');
  });

  it('rows rate: a missing row rate or a non-linear formula gives no dollar value, not zero', () => {
    const totalsByPath = { Costs: { uah: 100, usd: null, eur: 2 }, Paid: { uah: 50, usd: 1, eur: 1 } };
    const formula = { ...definition('Rest', [group('Costs'), group('Paid', -1)]), rateMode: 'rows' };
    const byRows = convertFlowFormulaResultByRows({
      result: { uah: 50 }, formula, formulas: [formula], knownGroups: ['Costs', 'Paid'], totalsByPath,
    });
    expect(byRows.totals).toEqual({ uah: 50, usd: null, eur: 1 });
    const percent = { kind: 'number', value: '10', percent: true, op: '+' };
    const number = { kind: 'number', value: '1000', percent: false, op: '+' };
    const scaled = { kind: 'number', value: '5', percent: true, op: '*' };
    expect(isFlowFormulaLinearInGroups(definition('A', [group('Costs'), scaled, percent]), [])).toBe(true);
    expect(isFlowFormulaLinearInGroups(definition('B', [group('Costs'), number]), [])).toBe(false);
    expect(isFlowFormulaLinearInGroups(definition('C', [group('Costs'), { ...group('Paid'), op: '/' }]), [])).toBe(false);
    const inner = definition('Inner', [group('Costs'), group('Paid', -1)]);
    expect(isFlowFormulaLinearInGroups(definition('Outer', [link('Inner'), group('Paid')]), [inner])).toBe(true);
  });

  it('moving a group into the income group as a subgroup carries its rate and formula references', () => {
    const before = {
      groupExchangeRateModes: { PTTotal: 'nbu', PerfectTown: 'nbu', 'Old/Sub': 'buy' },
      formulas: [{ ...definition('ПТ', [group('PerfectTown'), group('PTTotal', -1)]), rateMode: 'rows' }],
    };
    const { after } = planFlowGroupChange(before, { from: 'PTTotal', to: 'Надходження/PTTotal' });
    expect(after.groupExchangeRateModes).toEqual({ PerfectTown: 'nbu', 'Old/Sub': 'buy', 'Надходження/PTTotal': 'nbu' });
    expect(after.formulas[0].terms[1]).toMatchObject({ ref: 'Надходження/PTTotal', op: '-' });
    const renamed = planFlowGroupChange(before, { from: 'Old', to: 'New' }).after;
    expect(renamed.groupExchangeRateModes).toEqual({ PTTotal: 'nbu', PerfectTown: 'nbu', 'New/Sub': 'buy' });
    const removed = planFlowGroupChange(before, { from: 'Old' }).after;
    expect(removed.groupExchangeRateModes).toEqual({ PTTotal: 'nbu', PerfectTown: 'nbu' });
    expect(listFlowFormulaGroups(after.formulas[0], after.formulas)).toEqual(['PerfectTown', 'Надходження/PTTotal']);
    expect(resolveFlowFormulaRates({
      formula: after.formulas[0], formulas: after.formulas, groupExchangeRateModes: after.groupExchangeRateModes,
    })).toMatchObject({ mode: 'nbu', source: 'group' });
  });
});
