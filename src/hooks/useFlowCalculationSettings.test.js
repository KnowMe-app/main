import { act, renderHook } from '@testing-library/react';
import { useFlowCalculationSettings } from './useFlowCalculationSettings';
import { readFlowCalculationSettings, writeFlowCalculationSettings } from 'utils/flowCalculationSettings';

jest.mock('components/config', () => ({ resolveFlowExchangeRatesForMode: jest.fn() }));

const initial = { groupExchangeRateModes: { Income: 'nbu' }, formulas: [] };

describe('useFlowCalculationSettings', () => {
  beforeEach(() => localStorage.clear());

  it('reads saved values on mount and persists only explicit edits', () => {
    writeFlowCalculationSettings(localStorage, 'a', initial);
    const { result } = renderHook(() => useFlowCalculationSettings('a', { canEdit: true }));
    expect(result.current.settings).toEqual(initial);
    act(() => {
      expect(result.current.saveSettings({ ...initial, groupExchangeRateModes: { Income: 'sell' } })).toBe(true);
    });
    expect(readFlowCalculationSettings(localStorage, 'a').settings.groupExchangeRateModes.Income).toBe('sell');
  });

  it('isolates different owners during owner changes', () => {
    writeFlowCalculationSettings(localStorage, 'a', initial);
    const { result, rerender } = renderHook(({ owner }) => useFlowCalculationSettings(owner, { canEdit: true }), {
      initialProps: { owner: 'a' },
    });
    expect(result.current.settings).toEqual(initial);
    rerender({ owner: 'b' });
    expect(result.current.settings.groupExchangeRateModes).toEqual({});
    act(() => {
      expect(result.current.saveSettings({ groupExchangeRateModes: { Costs: 'buy' }, formulas: [] })).toBe(true);
    });
    expect(readFlowCalculationSettings(localStorage, 'a').settings).toEqual(initial);
    rerender({ owner: 'a' });
    expect(result.current.settings).toEqual(initial);
  });

  it('never overwrites malformed storage automatically or writes for a read-only viewer', () => {
    localStorage.setItem('km.flowCalculationSettings.v1:a', '{');
    const { result, rerender } = renderHook(({ canEdit }) => useFlowCalculationSettings('a', { canEdit }), {
      initialProps: { canEdit: true },
    });
    expect(result.current.status).toBe('invalid');
    act(() => {
      expect(result.current.saveSettings(initial)).toBe(false);
    });
    expect(localStorage.getItem('km.flowCalculationSettings.v1:a')).toBe('{');
    rerender({ canEdit: false });
    act(() => {
      expect(result.current.resetSettings()).toBe(false);
    });
    expect(localStorage.getItem('km.flowCalculationSettings.v1:a')).toBe('{');
  });
});
