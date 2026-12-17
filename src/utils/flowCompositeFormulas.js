// Read-only composite Flow calculations (owner request 17.12.2026): steps
// combine groups, other formulas and plain numbers with + − × ÷ and
// percentages. The result is in UAH; USD/EUR equivalents are converted once
// at today's rate by the caller (`resolveFlowFormulaRates`). No payment
// writes and no expression eval: terms are a validated list, not text.
// A missing source, a cycle or division by zero is an error, not a zero.

export const FLOW_FORMULA_OPS = ['+', '-', '*', '/'];
export const FLOW_FORMULA_KINDS = ['group', 'formula', 'number'];
const ADDITIVE = new Set(['+', '-']);

// Older saved formulas used `sign: 1 | -1` and only add/subtract.
export const flowTermOp = term => {
  if (FLOW_FORMULA_OPS.includes(term?.op)) return term.op;
  if (term?.sign === 1) return '+';
  if (term?.sign === -1) return '-';
  return null;
};

export const parseFlowFormulaNumber = value => {
  const text = String(value ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
};

export const isValidFlowFormulaTerm = (term, index) => {
  const op = flowTermOp(term);
  if (!term || !op || !FLOW_FORMULA_KINDS.includes(term.kind)) return false;
  if (index === 0 && !ADDITIVE.has(op)) return false;
  if (term.kind === 'number') return parseFlowFormulaNumber(term.value) !== null;
  return typeof term.ref === 'string' && Boolean(term.ref.trim());
};

// Splits steps into additive chunks: × and ÷ bind to the preceding operand,
// as in ordinary arithmetic. Shared with overlap detection.
export const splitFlowFormulaChunks = terms => {
  const chunks = [];
  terms.forEach((term, index) => {
    const op = flowTermOp(term);
    if (ADDITIVE.has(op) || !chunks.length) {
      chunks.push({ op, items: [{ term, index }] });
    } else {
      chunks[chunks.length - 1].items.push({ term, index, op });
    }
  });
  return chunks;
};

export function evaluateFlowFormulas({ formulas = [], totalsByPath = {}, knownGroups = [] } = {}) {
  const paths = Object.entries(totalsByPath);
  const groups = new Set([...knownGroups, ...paths.map(([path]) => path)]);
  const definitions = new Map();
  const duplicates = new Set();
  const cache = new Map();
  const visiting = new Set();
  const fail = (error, ref) => ({ uah: null, error, ref });
  const isWithin = (path, group) => path === group || path.startsWith(`${group}/`);
  const readGroup = ref => {
    if (![...groups].some(path => isWithin(path, ref))) return fail('missing-group', ref);
    let uah = 0;
    for (const [path, value] of paths) {
      if (!isWithin(path, ref)) continue;
      const amount = value?.uah;
      if (!Number.isFinite(amount)) return fail('unavailable', ref);
      uah += amount;
    }
    return { uah };
  };

  formulas.forEach(formula => {
    if (typeof formula?.id !== 'string' || !formula.id.trim()) return;
    if (definitions.has(formula.id)) duplicates.add(formula.id);
    else definitions.set(formula.id, formula);
  });

  const readOperand = term => {
    if (term.kind === 'number') {
      const number = parseFlowFormulaNumber(term.value);
      return { uah: term.percent ? number / 100 : number };
    }
    // eslint-disable-next-line no-use-before-define
    return term.kind === 'group' ? readGroup(term.ref) : readFormula(term.ref);
  };

  const evaluateTerms = (terms, ref) => {
    if (!Array.isArray(terms) || !terms.length) return fail('empty-formula', ref);
    if (!terms.every(isValidFlowFormulaTerm)) return fail('invalid-term', ref);
    let total = 0;
    for (const [chunkIndex, chunk] of splitFlowFormulaChunks(terms).entries()) {
      const [first, ...factors] = chunk.items;
      // «+ 10%» після інших кроків — відсоток від усього попереднього, як
      // у калькуляторі; у множенні та діленні 10% означає 0,1.
      if (chunkIndex > 0 && !factors.length && first.term.kind === 'number' && first.term.percent) {
        const share = total * (parseFlowFormulaNumber(first.term.value) / 100);
        total += chunk.op === '-' ? -share : share;
        continue;
      }
      const head = readOperand(first.term);
      if (head.error) return head;
      let value = head.uah;
      for (const factor of factors) {
        const operand = readOperand(factor.term);
        if (operand.error) return operand;
        if (factor.op === '/') {
          if (operand.uah === 0) return fail('division-by-zero', ref);
          value /= operand.uah;
        } else {
          value *= operand.uah;
        }
      }
      total += chunk.op === '-' ? -value : value;
    }
    return Number.isFinite(total) ? { uah: total } : fail('unavailable', ref);
  };

  const readFormula = ref => {
    if (duplicates.has(ref)) return fail('duplicate-formula-id', ref);
    if (visiting.has(ref)) return fail('cycle', ref);
    if (cache.has(ref)) return cache.get(ref);
    const formula = definitions.get(ref);
    if (!formula) return fail('missing-formula', ref);
    visiting.add(ref);
    const result = evaluateTerms(formula.terms, ref);
    visiting.delete(ref);
    cache.set(ref, result);
    return result;
  };

  return formulas.map(formula => ({
    id: formula?.id,
    name: formula?.name,
    ...readFormula(formula?.id),
  }));
}
