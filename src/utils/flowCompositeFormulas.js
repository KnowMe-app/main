// Read-only composite Flow calculations. Operands use existing group currency
// totals; no payment writes, exchange-rate reconversion, or expression eval.
// A missing source is an error, not an implicit zero.
export function evaluateFlowFormulas({ formulas = [], totalsByPath = {}, knownGroups = [] } = {}) {
  const currencies = ['uah', 'usd', 'eur'];
  const zero = () => ({ uah: 0, usd: 0, eur: 0 });
  const paths = Object.entries(totalsByPath);
  const groups = new Set([...knownGroups, ...paths.map(([path]) => path)]);
  const definitions = new Map();
  const duplicates = new Set();
  const cache = new Map();
  const visiting = new Set();
  const fail = (error, ref) => ({ totals: null, error, ref });
  const add = (target, source, sign) => {
    currencies.forEach(currency => {
      const value = source[currency];
      if (target[currency] === null || !Number.isFinite(value)) {
        target[currency] = null;
      } else {
        const next = target[currency] + sign * value;
        target[currency] = Number.isFinite(next) ? next : null;
      }
    });
  };
  const isWithin = (path, group) => path === group || path.startsWith(`${group}/`);
  const readGroup = ref => {
    if (![...groups].some(path => isWithin(path, ref))) return fail('missing-group', ref);
    const totals = zero();
    paths.forEach(([path, value]) => {
      if (isWithin(path, ref)) add(totals, value || {}, 1);
    });
    return { totals };
  };

  formulas.forEach(formula => {
    if (typeof formula?.id !== 'string' || !formula.id.trim()) return;
    if (definitions.has(formula.id)) duplicates.add(formula.id);
    else definitions.set(formula.id, formula);
  });

  const readFormula = ref => {
    if (duplicates.has(ref)) return fail('duplicate-formula-id', ref);
    if (visiting.has(ref)) return fail('cycle', ref);
    if (cache.has(ref)) return cache.get(ref);
    const formula = definitions.get(ref);
    if (!formula) return fail('missing-formula', ref);
    if (!Array.isArray(formula.terms) || !formula.terms.length) return fail('empty-formula', ref);
    visiting.add(ref);
    let result = { totals: zero() };
    for (const term of formula.terms) {
      if (!term || ![1, -1].includes(term.sign) || !['group', 'formula'].includes(term.kind)
          || typeof term.ref !== 'string' || !term.ref.trim()) {
        result = fail('invalid-term', ref);
        break;
      }
      const operand = term.kind === 'group' ? readGroup(term.ref) : readFormula(term.ref);
      if (operand.error) {
        result = operand;
        break;
      }
      add(result.totals, operand.totals, term.sign);
    }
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
