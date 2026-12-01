import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const buckets = ['uncachedInput', 'cacheRead', 'cacheWrite', 'output', 'calls'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const label = s => typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= 160;
const zero = () => Object.fromEntries(buckets.map(k => [k, 0]));
function add(a, b) {
  for (const k of buckets) {
    a[k] += b[k];
    if (!count(a[k])) throw Error('Unsafe aggregate counter');
  }
}
function decorate(a) {
  const totalInput = a.uncachedInput + a.cacheRead + a.cacheWrite;
  const totalTokens = totalInput + a.output;
  if (!count(totalInput) || !count(totalTokens)) throw Error('Unsafe aggregate token count');
  return { ...a, totalInput, totalTokens };
}
function arm(run, leadModel, baseline) {
  if (!run || typeof run.qaPassed !== 'boolean' || !count(run.elapsedMs) || !Array.isArray(run.models) || run.models.length < 1 || run.models.length > 30) throw Error('Each arm requires QA result, wall time and all model usage');
  const names = new Set();
  for (const m of run.models) {
    if (!m || !label(m.model) || names.has(m.model) || !buckets.every(k => count(m[k])) || m.calls === 0) throw Error('Unique exact model IDs, positive calls and all token counters required');
    names.add(m.model);
  }
  if (!names.has(leadModel) || (baseline && names.size !== 1)) throw Error('Baseline must be single-model; both arms must include the same lead model');
  return run;
}
function summarize(runs) {
  const byModel = new Map(), total = zero();
  let elapsedMs = 0;
  for (const r of runs) {
    elapsedMs += r.elapsedMs;
    if (!count(elapsedMs)) throw Error('Unsafe aggregate elapsed time');
    for (const m of r.models) {
      if (!byModel.has(m.model)) byModel.set(m.model, zero());
      add(byModel.get(m.model), m);
      add(total, m);
    }
  }
  return { ...decorate(total), elapsedMs, qaPassed: runs.every(r => r.qaPassed), models: [...byModel.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([model, usage]) => ({model, ...decorate(usage)})) };
}
const change = (before, after) => before === 0 ? null : Math.round((1 - after / before) * 10000) / 100;

export function compareTeamPairs(input) {
  if (!Array.isArray(input) || input.length < 3 || input.length > 100) throw Error('Supply 3–100 matched tasks');
  const ids = new Set();
  for (const p of input) {
    if (!p || !label(p.id) || ids.has(p.id) || !label(p.leadModel) || p.sameConditions !== true || p.completeUsage !== true) throw Error('Unique task ID, exact lead model, matched conditions and complete usage attestations required');
    ids.add(p.id);
    arm(p.baseline, p.leadModel, true);
    arm(p.pilot, p.leadModel, false);
  }
  if (new Set(input.map(p => p.leadModel)).size !== 1) throw Error('Use one lead model/version across the comparison');
  const baseline = summarize(input.map(p => p.baseline)), pilot = summarize(input.map(p => p.pilot));
  return { pairs: input.length, leadModel: input[0].leadModel, baseline, pilot,
    reductionPct: Object.fromEntries([...buckets, 'totalInput', 'totalTokens', 'elapsedMs'].map(k => [k, change(baseline[k], pilot[k])])),
    eligible: baseline.qaPassed && pilot.qaPassed,
    caveat: 'Reported usage includes all lead and worker requests. Token counts are not subscription cost or causal proof; any failed QA invalidates a savings claim.' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: node scripts/qa-team-usage.mjs private-pairs.json');
    const result = compareTeamPairs(JSON.parse(readFileSync(process.argv[2], 'utf8')));
    console.log(JSON.stringify(result, null, 2));
    if (!result.eligible) process.exitCode = 2;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
