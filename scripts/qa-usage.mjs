import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const fields = ['uncachedInput', 'cacheRead', 'cacheWrite', 'output', 'calls', 'elapsedMs'];
const safe = value => Number.isSafeInteger(value) && value >= 0;
function validateRun(run) {
  if (!run || typeof run !== 'object' || !fields.every(key => safe(run[key]))) {
    throw Error('Every run needs nonnegative integer uncachedInput, cacheRead, cacheWrite, output, calls, elapsedMs. Missing is not zero.');
  }
  if (typeof run.qaPassed !== 'boolean') throw Error('qaPassed must be boolean');
  return run;
}
function totals(runs) {
  const result = Object.fromEntries(fields.map(key => [key, runs.reduce((n,r) => n+r[key], 0)]));
  result.totalInput = result.uncachedInput + result.cacheRead + result.cacheWrite;
  result.totalTokens = result.totalInput + result.output;
  if (!Object.values(result).every(safe)) throw Error('Totals exceed safe integer range');
  result.qaPassed = runs.every(r => r.qaPassed);
  return result;
}
const reduction = (before, after) => before === 0 ? null : Math.round((1-after/before)*10000)/100;

// Each pair must use the same task, model, settings (except the tested optimization), and cache policy.
export function comparePairs(input) {
  if (!Array.isArray(input) || input.length < 3 || input.length > 100) throw Error('Supply 3–100 paired runs');
  const ids = new Set();
  for (const pair of input) {
    if (!pair || typeof pair.id !== 'string' || !pair.id.trim() || ids.has(pair.id)) throw Error('Unique task id required');
    ids.add(pair.id);
    if (typeof pair.model !== 'string' || !pair.model.trim() || pair.sameConditions !== true) throw Error('Record model and attest matched conditions');
    validateRun(pair.baseline);validateRun(pair.pilot);
  }
  if (new Set(input.map(p => p.model)).size !== 1) throw Error('Compare one model at a time');
  const baseline = totals(input.map(p => p.baseline)), pilot = totals(input.map(p => p.pilot));
  return {pairs:input.length,model:input[0].model,baseline,pilot,
    reductionPct:Object.fromEntries([...fields,'totalInput','totalTokens'].map(key => [key,reduction(baseline[key],pilot[key])])),
    eligible:baseline.qaPassed && pilot.qaPassed,
    caveat:'Totals are reported usage, not price or proof of causality. Failed QA invalidates the savings claim.'};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: node scripts/qa-usage.mjs private-pairs.json');
    const result = comparePairs(JSON.parse(readFileSync(process.argv[2],'utf8')));
    console.log(JSON.stringify(result,null,2));
    if (!result.eligible) process.exitCode = 2;
  } catch (error) {console.error(error.message);process.exitCode=1;}
}
