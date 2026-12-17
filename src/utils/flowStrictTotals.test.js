jest.mock('components/config', () => ({ resolveFlowExchangeRatesForMode: jest.fn() }));
const { resolveFlowExchangeRatesForMode } = require('components/config');
const { sumFlowCategoryTotalsStrict } = require('./flowEntries');
const { evaluateFlowFormulas } = require('./flowCompositeFormulas');

describe('strict category totals for composite Flow formulas', () => {
  const options = {
    exchangeRateMode: 'current',
    exchangeRates: { usd: 40, eur: 50 },
    historicalRatesByDate: { '2026-12-01': { usd: 50, eur: 60 } },
    groupExchangeRateModes: { Historical: 'nbu' },
  };

  beforeEach(() => resolveFlowExchangeRatesForMode.mockReturnValue(options.exchangeRates));

  it('keeps exact paths at their own group rates and combines formulas in UAH', () => {
    const totalsByPath = sumFlowCategoryTotalsStrict({
      ...options,
      rows: [
        { group: 'Historical/Sub', date: '2026-12-01', amount: '6000' },
        { group: 'Current', date: '2026-12-01', amount: '2000' },
      ],
    });
    const result = evaluateFlowFormulas({
      totalsByPath,
      formulas: [{ id: 'difference', terms: [
        { kind: 'group', ref: 'Historical', sign: 1 },
        { kind: 'group', ref: 'Current', sign: -1 },
      ] }],
    });
    expect(totalsByPath['Historical/Sub']).toEqual({ uah: 6000, usd: 120, eur: 100 });
    expect(totalsByPath.Current).toEqual({ uah: 2000, usd: 50, eur: 40 });
    // Еквівалент формули рахується один раз за сьогоднішнім курсом (useFlowCalculations).
    expect(result[0].uah).toBe(4000);
  });

  it('does not use stale currency equivalents or zero for a missing NBU rate', () => {
    const result = sumFlowCategoryTotalsStrict({
      ...options,
      rows: [
        { group: 'Historical', date: '2026-12-01', amount: '6000' },
        { group: 'Historical', date: '2026-12-02', amount: '1000', amountUsd: '25', amountEur: '20' },
        { group: 'Current', date: '2026-12-02', amount: '-1000' },
      ],
    });
    expect(result.Historical).toEqual({ uah: 7000, usd: null, eur: null });
    expect(result.Current).toEqual({ uah: -1000, usd: -25, eur: -20 });
  });

  it('keeps hryvnias unavailable for a dollar row without a rate, but its dollars exact', () => {
    const result = sumFlowCategoryTotalsStrict({
      ...options,
      rows: [
        { group: 'Historical', date: '2026-12-02', amount: '=100*USD' },
        { group: 'Historical', date: '2026-12-01', amount: '1000' },
      ],
    });
    // «=100*USD» — 100 $ рівно, навіть без курсу на дату: невідомі лише гривні
    // та євро (17.12.2026, записи в оригінальній валюті).
    expect(result.Historical).toEqual({ uah: null, usd: 120, eur: null });
  });

  it('honors row rates for the row formula, but group rates for equivalents', () => {
    const result = sumFlowCategoryTotalsStrict({
      ...options,
      customUsdRate: '32',
      rows: [
        { group: 'Historical', date: '2026-12-01', amount: '=100*USD', customUsdRate: '30' },
        { group: 'Current', date: '2026-12-01', amount: '=100*USD' },
      ],
    });
    // Ручний курс рядка дає гривні, а доларів у доларовому записі рівно 100.
    expect(result.Historical).toEqual({ uah: 3000, usd: 100, eur: 50 });
    expect(result.Current).toEqual({ uah: 3200, usd: 100, eur: 64 });
  });

  it('keeps a known currency separate from an unavailable one', () => {
    resolveFlowExchangeRatesForMode.mockReturnValue({ usd: 40, eur: null });
    const result = sumFlowCategoryTotalsStrict({
      ...options,
      rows: [{ group: 'Current', amount: '800' }],
    });
    expect(result.Current).toEqual({ uah: 800, usd: 20, eur: null });
  });
});
