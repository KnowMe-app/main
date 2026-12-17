jest.mock('components/config', () => ({
  resolveFlowExchangeRatesForMode: jest.fn(),
}));

const {
  calculateFlowRowCurrencyAmount,
  flattenFlowEntriesFromBackend,
  getFlowRowDisplayCurrency,
  parseFlowEntryLine,
  sumFlowCategoryTotals,
  resolveFlowGroupRateOptions,
  resolveFlowDisplayAmount,
  formatFlowEntryCount,
  formatFlowAmountForInput,
  parseFlowOriginalCurrencyAmount,
  resolveFlowGroupRateMode,
  sumFlowCategoryTotalsStrict,
} = require('./flowEntries');

describe('parseFlowEntryLine', () => {
  it('keeps dollar-only formulas as a persistable USD formula amount', () => {
    expect(parseFlowEntryLine('=$ lunch', '2026-07-07')).toMatchObject({
      amount: '=USD',
      description: 'lunch',
    });
  });

  it('keeps division operators inside formula amounts while parsing a line', () => {
    expect(parseFlowEntryLine('08.07.2026 =(86000-(86000*6/100)-100) Лена', '2026-07-07')).toMatchObject({
      date: '2026-07-08',
      amount: '=(86000-(86000*6/100)-100)',
      description: 'Лена',
    });
  });

  it('keeps division operators inside persisted object formula amounts', () => {
    expect(
      flattenFlowEntriesFromBackend({
        general: {
          '2026-07-08': {
            abc: {
              amount: '=(86000-(86000*6/100)-100)',
              description: 'Лена',
            },
          },
        },
      })[0]
    ).toMatchObject({
      date: '2026-07-08',
      amount: '=(86000-(86000*6/100)-100)',
      description: 'Лена',
    });
  });

  it('accepts currency tokens after localized formula operators', () => {
    expect(parseFlowEntryLine('=100×USD rent', '2026-07-07')).toMatchObject({
      amount: '=100×USD',
      description: 'rent',
    });
    expect(parseFlowEntryLine('=100÷EUR coffee', '2026-07-07')).toMatchObject({
      amount: '=100÷EUR',
      description: 'coffee',
    });
  });
});

describe('calculateFlowRowCurrencyAmount', () => {
  const { resolveFlowExchangeRatesForMode } = require('components/config');

  it('converts negative amounts the same way as positive ones', () => {
    resolveFlowExchangeRatesForMode.mockReturnValue({ usd: 40, eur: 44 });
    const options = {
      currency: 'usd',
      exchangeRateMode: 'mono',
      exchangeRates: { usd: 40, eur: 44 },
      historicalRatesByDate: {},
      customUsdRate: '',
    };
    expect(calculateFlowRowCurrencyAmount({ ...options, row: { amount: '500' } })).toBe(12.5);
    expect(calculateFlowRowCurrencyAmount({ ...options, row: { amount: '-500' } })).toBe(-12.5);
  });

  it('keeps stored negative currency amounts when no rate is available', () => {
    resolveFlowExchangeRatesForMode.mockReturnValue(null);
    const options = {
      currency: 'usd',
      exchangeRateMode: 'mono',
      exchangeRates: null,
      historicalRatesByDate: {},
      customUsdRate: '',
    };
    expect(calculateFlowRowCurrencyAmount({ ...options, row: { amount: '-500', amountUsd: '-12.5' } })).toBe(-12.5);
    expect(calculateFlowRowCurrencyAmount({ ...options, row: { amount: '500', amountUsd: '12.5' } })).toBe(12.5);
  });
});

describe('per-row exchange rate currency', () => {
  const { resolveFlowExchangeRatesForMode } = require('components/config');

  it('reads a trailing rate as dollars unless EUR or € follows the number', () => {
    expect(parseFlowEntryLine('07.10.2026 27981.29 кавоварка курс 50.75', '2026-10-07')).toMatchObject({
      amount: '27981.29',
      description: 'кавоварка',
      customUsdRate: '50.75',
      customEurRate: '',
    });
    ['курс 50.75 EUR', 'курс 50.75€', 'курс 50,75 €', 'курс EUR 50.75', 'курс євро 50.75', '€ 50.75', '1€=50.75', '50.75 грн/€'].forEach(
      suffix => {
        expect(parseFlowEntryLine(`07.10.2026 27981.29 кавоварка ${suffix}`, '2026-10-07')).toMatchObject({
          description: 'кавоварка',
          customUsdRate: '',
          customEurRate: '50.75',
        });
      }
    );
    expect(parseFlowEntryLine('07.10.2026 100 кава курс 41 $', '2026-10-07')).toMatchObject({
      customUsdRate: '41',
      customEurRate: '',
    });
  });

  it('applies a EUR rate only to euros and counts every currency from the raw UAH amount', () => {
    resolveFlowExchangeRatesForMode.mockReturnValue({ usd: 40, eur: 50 });
    const options = {
      exchangeRateMode: 'mono',
      exchangeRates: { usd: 40, eur: 50 },
      historicalRatesByDate: {},
      customUsdRate: '',
    };
    const eurRow = { amount: '1015', customEurRate: '50.75' };
    const usdRow = { amount: '1015', customUsdRate: '40.6' };

    expect(getFlowRowDisplayCurrency(eurRow)).toBe('eur');
    expect(getFlowRowDisplayCurrency(usdRow)).toBe('usd');
    // Курс, вписаний у рядок, — свідомий вибір валюти, і перемикач угорі його не перебиває.
    expect(getFlowRowDisplayCurrency(eurRow, 'usd')).toBe('eur');
    expect(getFlowRowDisplayCurrency(usdRow, 'eur')).toBe('usd');
    expect(getFlowRowDisplayCurrency({ amount: '1015' }, 'eur')).toBe('eur');
    expect(getFlowRowDisplayCurrency({ amount: '1015' }, 'usd')).toBe('usd');
    expect(getFlowRowDisplayCurrency({ amount: '1015' })).toBe('usd');
    expect(calculateFlowRowCurrencyAmount({ ...options, row: eurRow, currency: 'eur' })).toBe(20);
    expect(calculateFlowRowCurrencyAmount({ ...options, row: eurRow, currency: 'usd' })).toBe(25.375);
    expect(calculateFlowRowCurrencyAmount({ ...options, row: usdRow, currency: 'usd' })).toBe(25);
    expect(calculateFlowRowCurrencyAmount({ ...options, row: usdRow, currency: 'eur' })).toBe(20.3);
  });

  it('restores the EUR rate marker from the stored amount', () => {
    const rows = flattenFlowEntriesFromBackend({
      general: {
        '2026-10-07': {
          a: '1015 25.38 20.00 50.75EUR_кава',
          b: '1015 25.00 20.30 40.60_чай',
        },
      },
    });
    expect(rows.find(row => row.entryId === 'a')).toMatchObject({ customUsdRate: '', customEurRate: '50.75' });
    expect(rows.find(row => row.entryId === 'b')).toMatchObject({ customUsdRate: '40.6', customEurRate: '' });
  });
});

describe('sumFlowCategoryTotals', () => {
  const { resolveFlowExchangeRatesForMode } = require('components/config');

  // Група «Мама» на проді: 0 грн, 0 $ і водночас 2.48 €, бо рядок 07.10 мав
  // власний курс 50.75 €, а решта йшли за поточним 50.98.
  it('keeps a per-row rate out of the group total', () => {
    resolveFlowExchangeRatesForMode.mockReturnValue({ usd: 41.6, eur: 50.98 });
    const rows = [
      { group: 'Мама', date: '2026-10-01', amount: '2221.73' },
      { group: 'Мама', date: '2026-10-02', amount: '48439' },
      { group: 'Мама', date: '2026-10-07', amount: '27981.29', customEurRate: '50.75' },
      { group: 'Мама', date: '2026-10-08', amount: '20000' },
      { group: 'Мама', date: '2026-10-24', amount: '3104' },
      { group: 'Мама', date: '2026-10-29', amount: '-101746.02' },
    ];
    const options = { exchangeRateMode: 'current', exchangeRates: { usd: 41.6, eur: 50.98 }, historicalRatesByDate: {}, customUsdRate: '' };
    const totals = sumFlowCategoryTotals({ ...options, rows }).Мама;
    expect(totals.uah).toBeCloseTo(0, 6);
    expect(totals.usd).toBeCloseTo(0, 6);
    expect(totals.eur).toBeCloseTo(0, 6);
    // Еквівалент самого рядка курс і далі тримає.
    expect(calculateFlowRowCurrencyAmount({ ...options, row: rows[2], currency: 'eur' })).toBeCloseTo(551.36, 2);
  });

  it('still totals at the global dollar rate', () => {
    resolveFlowExchangeRatesForMode.mockReturnValue({ usd: 40, eur: 50 });
    const totals = sumFlowCategoryTotals({
      rows: [{ group: 'g', date: '2026-10-01', amount: '1000' }, { group: 'g', date: '2026-10-02', amount: '600', customUsdRate: '30' }],
      exchangeRateMode: 'current',
      exchangeRates: { usd: 40, eur: 50 },
      historicalRatesByDate: {},
      customUsdRate: '32',
    }).g;
    expect(totals.uah).toBe(1600);
    expect(totals.usd).toBeCloseTo(50, 6);
    expect(totals.eur).toBeCloseTo(32, 6);
  });
});

describe('group exchange rate overrides', () => {
  const { resolveFlowExchangeRatesForMode } = require('components/config');
  const options = {
    exchangeRateMode: 'current',
    exchangeRates: { usd: 45, eur: 50 },
    historicalRatesByDate: {
      '2025-01-01': { usd: 40, eur: 44 },
      '2026-01-01': { usd: 42, eur: 46 },
    },
    customUsdRate: '45',
    groupExchangeRateModes: { Renovation: 'nbu', Other: 'buy' },
  };
  const historic = { group: 'Renovation/Materials', date: '2025-01-01', amount: '4000' };

  beforeEach(() => {
    resolveFlowExchangeRatesForMode.mockImplementation((rates, mode) =>
      mode === 'buy' ? { usd: 44, eur: 49 } : rates);
  });
  afterEach(() => resolveFlowExchangeRatesForMode.mockReset());

  it('keeps missing historical rates unavailable even with an older stored equivalent', () => {
    expect(calculateFlowRowCurrencyAmount({
      ...options, historicalRatesByDate: {}, currency: 'usd', row: { ...historic, amountUsd: '99' },
    })).toBeNull();
  });

  it('uses a top-level override for its subgroups without changing other groups', () => {
    const totals = sumFlowCategoryTotals({
      ...options,
      rows: [historic,
        { group: 'Renovation/Materials', date: '2026-01-01', amount: '4200' },
        { group: 'Other', date: '2025-01-01', amount: '4400' },
        { group: 'Ordinary', date: '2025-01-01', amount: '4500' }],
    });
    expect(totals['Renovation/Materials'].usd).toBeCloseTo(200, 6);
    expect(totals.Other.usd).toBeCloseTo(100, 6);
    expect(totals.Ordinary.usd).toBeCloseTo(100, 6);
    expect(totals['Renovation/Materials'].uah).toBe(8200);
    expect(totals['Renovation/Materials'].eur).toBeCloseTo(4000 / 44 + 4200 / 46, 6);
  });

  it('keeps a row rate for its display and formula, not for the group total', () => {
    const row = { ...historic, customUsdRate: '50' };
    expect(calculateFlowRowCurrencyAmount({ ...options, row })).toBe(80);
    expect(sumFlowCategoryTotals({ ...options, rows: [row] })['Renovation/Materials'].usd).toBe(100);
    const formula = { ...row, amount: '=100*USD' };
    expect(resolveFlowDisplayAmount({ ...options, row: formula, amount: formula.amount })).toBe('5000');
    // «=100*USD» — запис в оригінальній валюті: у $ він рівно 100, без
    // конвертації туди й назад (17.12.2026, рішення власниці продукту).
    expect(sumFlowCategoryTotals({ ...options, rows: [formula] })['Renovation/Materials'].usd).toBe(100);
    expect(resolveFlowDisplayAmount({ ...options, row: historic, amount: '=100*USD' })).toBe('4000');
  });

  it('inherits the existing global mode and manual rate for absent or invalid overrides', () => {
    expect(resolveFlowGroupRateOptions({ ...options, groupPath: 'Ordinary' }))
      .toEqual({ exchangeRateMode: 'current', customUsdRate: '45' });
    expect(resolveFlowGroupRateOptions({ ...options, groupPath: 'Ordinary', groupExchangeRateModes: { Ordinary: 'invalid' } }))
      .toEqual({ exchangeRateMode: 'current', customUsdRate: '45' });
    expect(resolveFlowGroupRateOptions({ ...options, groupPath: 'Renovation/Materials' }))
      .toEqual({ exchangeRateMode: 'nbu', customUsdRate: '' });
  });
});

describe('formatFlowEntryCount', () => {
  it('agrees the noun with the number', () => {
    expect([1, 2, 4, 5, 11, 12, 21, 22, 25, 101, 111].map(formatFlowEntryCount)).toEqual([
      '1 запис', '2 записи', '4 записи', '5 записів', '11 записів', '12 записів',
      '21 запис', '22 записи', '25 записів', '101 запис', '111 записів',
    ]);
  });
});

describe('original-currency rows and subgroup rates (17.12.2026)', () => {
  const { resolveFlowExchangeRatesForMode } = require('components/config');
  beforeEach(() => resolveFlowExchangeRatesForMode.mockImplementation(rates => rates));
  afterEach(() => resolveFlowExchangeRatesForMode.mockReset());
  const options = {
    exchangeRateMode: 'current',
    exchangeRates: { usd: 45, eur: 50 },
    historicalRatesByDate: { '2026-01-01': { usd: 42, eur: 48 } },
    customUsdRate: '',
    groupExchangeRateModes: { PerfectTown: 'nbu' },
  };

  it('parses «40000 USD», «$40000», «500 €», «300 дол» as an amount in that currency', () => {
    expect(parseFlowEntryLine('01.01.2026 40000 USD Додаткова сума', '2026-01-01')).toMatchObject({
      date: '2026-01-01', amount: '=40000*USD', description: 'Додаткова сума',
    });
    expect(parseFlowEntryLine('$40000 аванс', '2026-01-01')).toMatchObject({ amount: '=40000*USD', description: 'аванс' });
    expect(parseFlowEntryLine('500,5 € штори', '2026-01-01')).toMatchObject({ amount: '=500.5*EUR', description: 'штори' });
    expect(parseFlowEntryLine('17.12.2026 $40000 аванс', '2026-01-01'))
      .toMatchObject({ date: '2026-12-17', amount: '=40000*USD', description: 'аванс' });
    expect(parseFlowEntryLine('17.12.2026 €500 штори', '2026-01-01')).toMatchObject({ amount: '=500*EUR' });
    expect(parseFlowEntryLine('300 дол', '2026-01-01')).toMatchObject({ amount: '=300*USD', description: '' });
    expect(parseFlowEntryLine('1200 доставка', '2026-01-01')).toMatchObject({ amount: '1200', description: 'доставка' });
    expect(parseFlowEntryLine('1200 оренда курс 41', '2026-01-01')).toMatchObject({ amount: '1200', customUsdRate: '41' });
    expect(formatFlowAmountForInput('=40000*USD')).toBe('40000 USD');
    expect(formatFlowAmountForInput('=2*3')).toBe('=2*3');
    expect(parseFlowOriginalCurrencyAmount('=80.37*USD')).toEqual({ currency: 'usd', value: 80.37 });
    expect(parseFlowOriginalCurrencyAmount('=80*USD+1')).toBeNull();
  });

  it('counts a dollar row as exactly its dollars, with hryvnias only for display', () => {
    const rows = [
      { group: 'PerfectTown', date: '2026-01-01', amount: '=40000*USD' },
      { group: 'PerfectTown', date: '2026-01-01', amount: '4200' },
    ];
    const totals = sumFlowCategoryTotalsStrict({ ...options, rows }).PerfectTown;
    expect(totals.uah).toBe(40000 * 42 + 4200);
    expect(totals.usd).toBeCloseTo(40000 + 100, 6);
    expect(totals.eur).toBeCloseTo((40000 * 42) / 48 + 4200 / 48, 6);
    // Ручний курс рядка міняє гривні, але не долари.
    const fixed = sumFlowCategoryTotalsStrict({ ...options, rows: [{ ...rows[0], customUsdRate: '41' }] }).PerfectTown;
    expect(fixed).toMatchObject({ uah: 1640000, usd: 40000 });
    expect(calculateFlowRowCurrencyAmount({
      ...options, currency: 'usd', row: { ...rows[0], amount: '1680000', originalAmount: '=40000*USD' },
    })).toBe(40000);
    expect(getFlowRowDisplayCurrency({ amount: '=500*EUR' }, 'usd')).toBe('eur');
    // Немає курсу на дату — гривні невідомі, долари все одно точні.
    const future = sumFlowCategoryTotalsStrict({ ...options, rows: [{ ...rows[0], date: '2026-12-21' }] }).PerfectTown;
    expect(future).toMatchObject({ uah: null, usd: 40000, eur: null });
  });

  it('a subgroup can have its own rate mode, otherwise inherits its group', () => {
    const modes = { Надходження: 'current', 'Надходження/PTTotal': 'nbu' };
    expect(resolveFlowGroupRateMode('Надходження/PTTotal', modes)).toBe('nbu');
    expect(resolveFlowGroupRateMode('Надходження/Інше', modes)).toBe('current');
    expect(resolveFlowGroupRateMode('Надходження', modes)).toBe('current');
    expect(resolveFlowGroupRateMode('Інше/PTTotal', modes)).toBeUndefined();
    expect(resolveFlowGroupRateOptions({
      groupPath: 'Надходження/PTTotal', groupExchangeRateModes: modes, exchangeRateMode: 'sell', customUsdRate: '41',
    })).toEqual({ exchangeRateMode: 'nbu', customUsdRate: '' });
    const totals = sumFlowCategoryTotalsStrict({
      ...options, groupExchangeRateModes: modes,
      rows: [{ group: 'Надходження/PTTotal', date: '2026-01-01', amount: '42000' }],
    });
    expect(totals['Надходження/PTTotal'].usd).toBeCloseTo(1000, 6);
  });
});
