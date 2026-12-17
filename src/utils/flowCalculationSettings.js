// Налаштування розрахунків Flow на пристрої, окремо від платежів.
import { FLOW_CALCULATION_KEY_PREFIX } from './flowCalculationStorageKey';
import { FLOW_EXCHANGE_RATE_OPTIONS, normalizeCategoryPath, resolveFlowGroupRateMode } from './flowEntries';
import {
  evaluateFlowFormulas, flowTermOp, isValidFlowFormulaTerm, parseFlowFormulaNumber, splitFlowFormulaChunks,
} from './flowCompositeFormulas';

const VERSION = 1;
const MODES = new Set(FLOW_EXCHANGE_RATE_OPTIONS.map(option => option.value));
// Курс лише для формули: $ і € — та сама арифметика над доларовими й
// євровими підсумками груп (кожен рядок за курсом своєї групи й дати), як
// у таблиці, де кожен рядок ділять на курс свого дня (17.12.2026, на
// прохання власниці продукту: ПТ у $ має сходитися з Excel, а не з
// сьогоднішнім курсом).
export const FLOW_FORMULA_ROWS_RATE_MODE = 'rows';
export const FLOW_FORMULA_ROWS_RATE_LABEL = 'За курсом кожного рядка';
const FORMULA_MODES = new Set([...MODES, FLOW_FORMULA_ROWS_RATE_MODE]);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && Boolean(value.trim());
const emptySettings = () => ({ groupExchangeRateModes: {}, formulas: [] });
const storageKey = ownerId => FLOW_CALCULATION_KEY_PREFIX + ownerId;

const normalizeTerm = term => {
  const op = flowTermOp(term);
  if (term.kind === 'number') {
    return { kind: 'number', op, value: String(parseFlowFormulaNumber(term.value)), percent: term.percent === true };
  }
  return { kind: term.kind, op, ref: term.ref };
};

// `rateMode` — курс еквівалента формули: порожній = як у її груп або загальний.
const normalizeFormula = formula => {
  if (!isRecord(formula) || !isText(formula.id) || formula.id !== formula.id.trim()
      || !isText(formula.name) || !Array.isArray(formula.terms) || !formula.terms.length) return null;
  if (formula.terms.some((term, index) => !isRecord(term) || !isValidFlowFormulaTerm(term, index))) return null;
  if (formula.rateMode !== undefined && formula.rateMode !== '' && !FORMULA_MODES.has(formula.rateMode)) return null;
  return {
    id: formula.id,
    name: formula.name.trim(),
    showOnMain: formula.showOnMain === true,
    rateMode: formula.rateMode || '',
    terms: formula.terms.map(normalizeTerm),
  };
};

// Невідомий режим успадковує глобальний. Пошкоджені формули не
// відкидаємо поодинці: читач має повідомити помилку, не стерти дані.
export const normalizeFlowCalculationSettings = value => {
  if (!isRecord(value) || !isRecord(value.groupExchangeRateModes) || !Array.isArray(value.formulas)) return null;
  const groupExchangeRateModes = Object.fromEntries(
    Object.entries(value.groupExchangeRateModes).filter(([path, mode]) =>
      isText(path) && normalizeCategoryPath(path) === path && path.split('/').length <= 2 && MODES.has(mode))
  );
  const formulas = value.formulas.map(normalizeFormula);
  if (formulas.some(item => !item) || new Set(formulas.map(item => item.id)).size !== formulas.length) return null;
  return { groupExchangeRateModes, formulas };
};

export const readFlowCalculationSettings = (storage, ownerId) => {
  if (!isText(ownerId)) return { status: 'unavailable', settings: emptySettings() };
  try {
    const raw = storage.getItem(storageKey(ownerId));
    if (raw === null) return { status: 'empty', settings: emptySettings() };
    const saved = JSON.parse(raw);
    const settings = saved?.version === VERSION ? normalizeFlowCalculationSettings(saved.settings) : null;
    return settings ? { status: 'ok', settings } : { status: 'invalid', settings: emptySettings() };
  } catch (error) {
    return { status: error instanceof SyntaxError ? 'invalid' : 'unavailable', settings: emptySettings() };
  }
};

// Викликати після явної дії людини, не автоматично після невдалого читання.
export const writeFlowCalculationSettings = (storage, ownerId, value) => {
  if (!isText(ownerId)) return false;
  const settings = normalizeFlowCalculationSettings(value);
  if (!settings) return false;
  try {
    storage.setItem(storageKey(ownerId), JSON.stringify({ version: VERSION, settings }));
    return true;
  } catch {
    return false;
  }
};

export const clearFlowCalculationSettings = (storage, ownerId) => {
  if (!isText(ownerId)) return false;
  try {
    storage.removeItem(storageKey(ownerId));
    return true;
  } catch {
    return false;
  }
};

const isWithin = (path, parent) => path === parent || path.startsWith(parent + '/');

// Повертаємо пари індексів операндів для попередження, а не змінюємо арифметику.
// Лише доданки без множення й ділення: «Доходи − Доходи × 10%» — свідомий
// розрахунок, а не подвійне врахування.
export const findFlowFormulaOverlaps = (terms, formulas = []) => {
  const definitions = new Map(formulas.map(formula => [formula.id, formula]));
  const groupSources = (term, seen = new Set()) => {
    if (term.kind === 'group') return [term.ref];
    if (term.kind !== 'formula' || seen.has(term.ref)) return [];
    const definition = definitions.get(term.ref);
    if (!definition) return [];
    const nextSeen = new Set([...seen, term.ref]);
    return definition.terms.flatMap(source => groupSources(source, nextSeen));
  };
  const additive = new Set(splitFlowFormulaChunks(terms)
    .filter(chunk => chunk.items.length === 1)
    .map(chunk => chunk.items[0].index));
  const sources = terms.map((term, index) => (additive.has(index) ? groupSources(term) : []));
  const overlaps = [];
  terms.forEach((left, index) => {
    terms.slice(index + 1).forEach((right, offset) => {
      const rightIndex = index + offset + 1;
      if (!additive.has(index) || !additive.has(rightIndex)) return;
      const duplicate = left.kind !== 'number' && left.kind === right.kind && left.ref === right.ref;
      const intersects = sources[index].some(a =>
        sources[rightIndex].some(b => isWithin(a, b) || isWithin(b, a)));
      if (duplicate || intersects) overlaps.push([index, rightIndex]);
    });
  });
  return overlaps;
};

// Групи й підгрупи, з яких формула бере суми, з урахуванням вкладених формул.
export const listFlowFormulaGroups = (formula, formulas = []) => {
  const definitions = new Map(formulas.map(item => [item.id, item]));
  const groups = new Set();
  const visit = (item, seen) => {
    (item?.terms || []).forEach(term => {
      if (term.kind === 'group') groups.add(term.ref);
      if (term.kind === 'formula' && !seen.has(term.ref)) {
        visit(definitions.get(term.ref), new Set([...seen, term.ref]));
      }
    });
  };
  visit(formula, new Set([formula?.id]));
  return [...groups];
};

// Еквівалент формули — за курсом на сьогодні: власний курс формули, інакше
// спільний власний курс усіх її груп, інакше загальний (з ручним USD/UAH).
export const resolveFlowFormulaRates = ({
  formula, formulas = [], groupExchangeRateModes = {}, exchangeRateMode = 'current',
  customUsdRate = '', ratesForMode = () => null,
}) => {
  const groupModes = listFlowFormulaGroups(formula, formulas).map(group =>
    resolveFlowGroupRateMode(group, groupExchangeRateModes) || '');
  let mode = exchangeRateMode || 'current';
  let source = 'global';
  if (MODES.has(formula?.rateMode)) {
    mode = formula.rateMode;
    source = 'formula';
  } else if (groupModes.length && groupModes[0] && groupModes.every(item => item === groupModes[0])) {
    mode = groupModes[0];
    source = 'group';
  }
  const rates = ratesForMode(mode) || {};
  const positive = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null);
  const manualUsd = source === 'global' ? positive(String(customUsdRate || '').replace(',', '.')) : null;
  return { mode, source, usd: manualUsd || positive(rates.usd), eur: positive(rates.eur), manualUsd: Boolean(manualUsd) };
};

// «За курсом кожного рядка» має сенс, лише коли формула лінійна в сумах груп:
// у кожному доданку рівно одна група чи формула, і вона не стоїть у знаменнику.
// Окреме число («+ 1000») — гривні без дати, тож його $ невідомий; «+ 10%»
// після інших кроків — частка, її можна.
export const isFlowFormulaLinearInGroups = (formula, formulas = [], seen = new Set()) => {
  if (!formula || seen.has(formula.id)) return false;
  const nextSeen = new Set([...seen, formula.id]);
  const definitions = new Map(formulas.map(item => [item.id, item]));
  return splitFlowFormulaChunks(formula.terms || []).every((chunk, chunkIndex) => {
    const items = chunk.items;
    if (chunkIndex > 0 && items.length === 1 && items[0].term.kind === 'number' && items[0].term.percent) return true;
    const sources = items.filter(item => item.term.kind !== 'number');
    if (sources.length !== 1 || sources[0].op === '/') return false;
    const { term } = sources[0];
    return term.kind === 'group' || isFlowFormulaLinearInGroups(definitions.get(term.ref), formulas, nextSeen);
  });
};

const currencyTotalsByPath = (totalsByPath, currency) => Object.fromEntries(
  Object.entries(totalsByPath).map(([path, totals]) => [path, { uah: totals?.[currency] ?? null }])
);

// Результат у $ і € з доларових/єврових підсумків груп. Курс — середній:
// гривні результату, поділені на його еквівалент.
export const convertFlowFormulaResultByRows = ({ result, formula, formulas = [], knownGroups = [], totalsByPath = {} }) => {
  const uah = Number.isFinite(result?.uah) ? result.uah : null;
  const linear = isFlowFormulaLinearInGroups(formula, formulas);
  const evaluate = currency => {
    if (uah === null || !linear) return null;
    const value = evaluateFlowFormulas({
      formulas, knownGroups, totalsByPath: currencyTotalsByPath(totalsByPath, currency),
    }).find(item => item.id === formula.id);
    return Number.isFinite(value?.uah) ? value.uah : null;
  };
  const totals = { uah, usd: evaluate('usd'), eur: evaluate('eur') };
  const rateOf = currency => (uah && totals[currency] && uah / totals[currency] > 0 ? uah / totals[currency] : null);
  return {
    totals,
    rates: {
      mode: FLOW_FORMULA_ROWS_RATE_MODE, source: 'formula', average: true, linear,
      usd: rateOf('usd'), eur: rateOf('eur'), manualUsd: false,
    },
  };
};

export const convertFlowFormulaResult = (result, rates) => {
  const uah = Number.isFinite(result?.uah) ? result.uah : null;
  const convert = rate => (uah === null || !rate ? null : uah / rate);
  return { uah, usd: convert(rates?.usd), eur: convert(rates?.eur) };
};

export const validateFlowFormulaDraft = ({ draft, formulas = [], knownGroups = [], totalsByPath = {} }) => {
  const normalized = normalizeFormula(draft);
  if (!normalized) return { error: 'invalid-definition', overlaps: [] };
  const definitions = [...formulas.filter(item => item.id !== normalized.id), normalized];
  const result = evaluateFlowFormulas({ formulas: definitions, knownGroups, totalsByPath })
    .find(item => item.id === normalized.id);
  return { ...result, overlaps: findFlowFormulaOverlaps(normalized.terms, definitions), formula: normalized };
};

// Прямі й непрямі залежності: потрібні перед підтвердженням видалення.
export const findFlowFormulaDependents = (formulas, id) => {
  const affected = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const formula of formulas) {
      if (!affected.has(formula.id) && formula.terms.some(term =>
        term.kind === 'formula' && affected.has(term.ref))) {
        affected.add(formula.id);
        changed = true;
      }
    }
  }
  return formulas.filter(formula => formula.id !== id && affected.has(formula.id));
};

// Злиття зберігає вибір групи призначення, навіть якщо це загальний курс.
// Видалені джерела залишаються у формулах як відсутні до виправлення чи відміни.
export const planFlowGroupChange = (before, { from, to, merge = false, clear = false }) => {
  const rates = { ...before.groupExchangeRateModes };
  if (clear) {
    Object.keys(rates).forEach(key => delete rates[key]);
  } else {
    // Курс групи й курси її підгруп ідуть за нею: «PTTotal» → «Надходження/PTTotal».
    // Ключ глибше за підгрупу не зберігається (див. normalize), тож такий курс губиться.
    Object.keys(rates).filter(key => isWithin(key, from)).forEach(key => {
      const target = to ? to + key.slice(from.length) : '';
      if (target && target.split('/').length <= 2 && !merge && !Object.prototype.hasOwnProperty.call(rates, target)) {
        Object.defineProperty(rates, target, { value: rates[key], enumerable: true, configurable: true, writable: true });
      }
      delete rates[key];
    });
  }
  const formulas = !to ? before.formulas : before.formulas.map(formula => ({
    ...formula,
    terms: formula.terms.map(term => term.kind === 'group' && isWithin(term.ref, from)
      ? { ...term, ref: to + term.ref.slice(from.length) } : term),
  }));
  const after = { groupExchangeRateModes: rates, formulas };
  if (JSON.stringify(before) === JSON.stringify(after)) return null;
  // Прямий або вкладений операнд може вперше перетнутися з іншим.
  const conflict = to && formulas.some((formula, index) => {
    const old = new Set(findFlowFormulaOverlaps(before.formulas[index].terms, before.formulas).map(String));
    return findFlowFormulaOverlaps(formula.terms, formulas).some(pair => !old.has(String(pair)));
  });
  return conflict ? { conflict: true } : { before, after };
};
