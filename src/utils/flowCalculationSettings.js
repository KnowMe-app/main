// Налаштування розрахунків Flow на пристрої, окремо від платежів.
import { FLOW_CALCULATION_KEY_PREFIX } from './flowCalculationStorageKey';
import { FLOW_EXCHANGE_RATE_OPTIONS, normalizeCategoryPath } from './flowEntries';
import { evaluateFlowFormulas } from './flowCompositeFormulas';

const VERSION = 1;
const MODES = new Set(FLOW_EXCHANGE_RATE_OPTIONS.map(option => option.value));
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && Boolean(value.trim());
const emptySettings = () => ({ groupExchangeRateModes: {}, formulas: [] });
const storageKey = ownerId => FLOW_CALCULATION_KEY_PREFIX + ownerId;

const normalizeFormula = formula => {
  if (!isRecord(formula) || !isText(formula.id) || formula.id !== formula.id.trim()
      || !isText(formula.name) || !Array.isArray(formula.terms) || !formula.terms.length) return null;
  if (formula.terms.some(term => !isRecord(term) || !['group', 'formula'].includes(term.kind)
      || !isText(term.ref) || ![1, -1].includes(term.sign))) return null;
  return {
    id: formula.id,
    name: formula.name.trim(),
    showOnMain: formula.showOnMain === true,
    terms: formula.terms.map(({ kind, ref, sign }) => ({ kind, ref, sign })),
  };
};

// Невідомий режим успадковує глобальний. Пошкоджені формули не
// відкидаємо поодинці: читач має повідомити помилку, не стерти дані.
export const normalizeFlowCalculationSettings = value => {
  if (!isRecord(value) || !isRecord(value.groupExchangeRateModes) || !Array.isArray(value.formulas)) return null;
  const groupExchangeRateModes = Object.fromEntries(
    Object.entries(value.groupExchangeRateModes).filter(([path, mode]) =>
      isText(path) && normalizeCategoryPath(path) === path && !path.includes('/') && MODES.has(mode))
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
export const findFlowFormulaOverlaps = (terms, formulas = []) => {
  const definitions = new Map(formulas.map(formula => [formula.id, formula]));
  const groupSources = (term, seen = new Set()) => {
    if (term.kind === 'group') return [term.ref];
    if (seen.has(term.ref)) return [];
    const definition = definitions.get(term.ref);
    if (!definition) return [];
    const nextSeen = new Set([...seen, term.ref]);
    return definition.terms.flatMap(source => groupSources(source, nextSeen));
  };
  const sources = terms.map(term => groupSources(term));
  const overlaps = [];
  terms.forEach((left, index) => {
    terms.slice(index + 1).forEach((right, offset) => {
      const rightIndex = index + offset + 1;
      const duplicate = left.kind === right.kind && left.ref === right.ref;
      const intersects = sources[index].some(a =>
        sources[rightIndex].some(b => isWithin(a, b) || isWithin(b, a)));
      if (duplicate || intersects) overlaps.push([index, rightIndex]);
    });
  });
  return overlaps;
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
  } else if (Object.prototype.hasOwnProperty.call(rates, from)) {
    if (to && !merge && !Object.prototype.hasOwnProperty.call(rates, to)) {
      Object.defineProperty(rates, to, { value: rates[from], enumerable: true });
    }
    delete rates[from];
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
