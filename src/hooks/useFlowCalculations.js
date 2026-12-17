import { useMemo } from 'react';
import { useFlowCalculationSettings } from './useFlowCalculationSettings';
import { resolveFlowGroupRateOptions, sumFlowCategoryTotalsStrict } from 'utils/flowEntries';
import { evaluateFlowFormulas } from 'utils/flowCompositeFormulas';
import { isReadOnlyAdminUid } from 'utils/accessLevel';

export const useFlowCalculations = ({
  ownerId, viewerId, canWriteFlow, rows, knownGroups, defaultCategory,
  exchangeRateMode, exchangeRates, historicalRatesByDate, customUsdRate,
}) => {
  const canEdit = Boolean(canWriteFlow && !isReadOnlyAdminUid(viewerId || ownerId));
  const device = useFlowCalculationSettings(ownerId, { canEdit });
  const { groupExchangeRateModes, formulas } = device.settings;
  const rateOptions = useMemo(() => ({
    exchangeRateMode, exchangeRates, historicalRatesByDate, customUsdRate, groupExchangeRateModes,
  }), [exchangeRateMode, exchangeRates, historicalRatesByDate, customUsdRate, groupExchangeRateModes]);
  const totalsByPath = useMemo(() => sumFlowCategoryTotalsStrict({
    rows, defaultCategory, ...rateOptions,
  }), [rows, defaultCategory, rateOptions]);
  const results = useMemo(() => evaluateFlowFormulas({
    formulas, knownGroups, totalsByPath,
  }), [formulas, knownGroups, totalsByPath]);

  // Під час перенесення курс визначає шлях призначення, а не попередній шлях.
  const writeRates = (groupPath, rowCustomUsdRate) => {
    const effective = resolveFlowGroupRateOptions({ ...rateOptions, groupPath });
    return { ...effective, customUsdRate: rowCustomUsdRate || effective.customUsdRate };
  };
  return { ...device, canEdit, rateOptions, totalsByPath, results, writeRates };
};
