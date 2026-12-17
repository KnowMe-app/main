import { act, renderHook } from '@testing-library/react';
import { READONLY_ADMIN_UIDS } from 'utils/accessLevel';
import { useFlowCalculations } from './useFlowCalculations';

jest.mock('components/config', () => ({ resolveFlowExchangeRatesForMode: rates => rates }));

const props = {
  ownerId: 'owner', viewerId: 'owner', canWriteFlow: true,
  exchangeRateMode: 'current', customUsdRate: '45', exchangeRates: { usd: 42, eur: 50 },
  rows: [
    { group: 'Income', amount: '450', date: '2026-01-01' },
    { group: 'Costs/A', amount: '200', date: '2026-01-01' },
  ],
};
const settings = {
  groupExchangeRateModes: { Costs: 'nbu' },
  formulas: [{ id: 'net', name: 'Net', showOnMain: true, terms: [
    { kind: 'group', ref: 'Income', sign: 1 }, { kind: 'group', ref: 'Costs', sign: -1 },
  ] }],
};

beforeEach(() => localStorage.clear());

it('recomputes saved formulas when historical rates arrive, respecting the destination on writes', () => {
  const { result, rerender } = renderHook(useFlowCalculations, { initialProps: props });
  act(() => expect(result.current.saveSettings(settings)).toBe(true));
  expect(result.current.results[0].totals).toEqual({ uah: 250, usd: null, eur: null });
  expect(result.current.writeRates('Costs/B')).toEqual({ exchangeRateMode: 'nbu', customUsdRate: '' });
  expect(result.current.writeRates('Costs/B', '51').customUsdRate).toBe('51');
  expect(result.current.writeRates('Income').customUsdRate).toBe('45');
  rerender({ ...props, historicalRatesByDate: { '2026-01-01': { usd: 40, eur: 50 } } });
  expect(result.current.results[0].totals).toEqual({ uah: 250, usd: 5, eur: 5 });
  rerender({ ...props, ownerId: 'other', canWriteFlow: false });
  expect(result.current.results).toEqual([]);
  expect(result.current.saveSettings(settings)).toBe(false);
});

it('keeps inspector settings read-only even in their own Flow', () => {
  const uid = READONLY_ADMIN_UIDS[0];
  const { result } = renderHook(() => useFlowCalculations({ ...props, viewerId: uid, ownerId: uid }));
  expect(result.current.canEdit).toBe(false);
  expect(result.current.saveSettings(settings)).toBe(false);
});
