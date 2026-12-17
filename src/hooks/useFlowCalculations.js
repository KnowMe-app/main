import { useMemo } from 'react';
import { useFlowCalculationSettings } from './useFlowCalculationSettings';
import { resolveFlowGroupRateOptions, sumFlowCategoryTotalsStrict, todayYmd } from 'utils/flowEntries';
import { evaluateFlowFormulas } from 'utils/flowCompositeFormulas';
import {
  FLOW_FORMULA_ROWS_RATE_MODE, convertFlowFormulaResult, convertFlowFormulaResultByRows, resolveFlowFormulaRates,
} from 'utils/flowCalculationSettings';
import { resolveFlowExchangeRatesForMode } from 'components/config';
import { isReadOnlyAdminUid } from 'utils/accessLevel';

// Результати формул з еквівалентом за курсом на сьогодні. НБУ «сьогодні»
// береться з тієї ж мапи історичних курсів, що й для рядків.
export const buildFlowFormulaResults = ({
  formulas, knownGroups, totalsByPath, groupExchangeRateModes, exchangeRateMode,
  exchangeRates, historicalRatesByDate = {}, customUsdRate, today = todayYmd(),
}) => {
  const ratesForMode = mode => (mode === 'nbu'
    ? historicalRatesByDate[today] || null
    : resolveFlowExchangeRatesForMode(exchangeRates, mode));
  return evaluateFlowFormulas({ formulas, knownGroups, totalsByPath }).map((result, index) => {
    if (formulas[index]?.rateMode === FLOW_FORMULA_ROWS_RATE_MODE) {
      if (result.error) return { ...result, rates: null, totals: null };
      return { ...result, ...convertFlowFormulaResultByRows({
        result, formula: formulas[index], formulas, knownGroups, totalsByPath,
      }) };
    }
    const rates = resolveFlowFormulaRates({
      formula: formulas[index], formulas, groupExchangeRateModes, exchangeRateMode, customUsdRate, ratesForMode,
    });
    return { ...result, rates, totals: result.error ? null : convertFlowFormulaResult(result, rates) };
  });
};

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
  const results = useMemo(() => buildFlowFormulaResults({
    formulas, knownGroups, totalsByPath, ...rateOptions,
  }), [formulas, knownGroups, totalsByPath, rateOptions]);
  // Чернетка в ⚙ рахується тим самим шляхом, що й збережені формули.
  const evaluateFormulas = list => buildFlowFormulaResults({
    formulas: list, knownGroups, totalsByPath, ...rateOptions,
  });
  // Еквівалент у режимі НБУ — за сьогоднішнім курсом НБУ; вантажимо його,
  // щойно є формули, щоб і чернетка з НБУ одразу мала курс (кеш на день).
  const needsTodayNbuRate = formulas.length > 0;

  // Під час перенесення курс визначає шлях призначення, а не попередній шлях.
  const writeRates = (groupPath, rowCustomUsdRate) => {
    const effective = resolveFlowGroupRateOptions({ ...rateOptions, groupPath });
    return { ...effective, customUsdRate: rowCustomUsdRate || effective.customUsdRate };
  };
  return { ...device, canEdit, rateOptions, totalsByPath, results, evaluateFormulas, writeRates, needsTodayNbuRate };
};
