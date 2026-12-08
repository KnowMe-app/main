#!/usr/bin/env node
// Explicit, read-only context retrieval. Never loads .env, profiles, or logs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const MAX_BYTES = 24000;
const root = fileURLToPath(new URL('../', import.meta.url));
const docs = Object.freeze({
  contract: 'docs/knowme-contract.md',
  root: 'CLAUDE.md',
  team: 'docs/knowme-agent-workflow.md',
  rules: 'docs/knowme-working-rules.md',
  qalogin: 'docs/qa-login.md',
  agents: 'AGENTS.md',
  design: 'design.md',
  art: '.agents/skills/knowme-art-director/SKILL.md',
  baseline: '.agents/skills/knowme-art-director/BASELINE_FIRST.md',
});
const linesOf = text => text.split(/\r?\n/);
const bytes = text => Buffer.byteLength(text, 'utf8');

export function indexText(text, query = '') {
  const q = query.trim().toLowerCase();
  const matches = [];
  let fenced = false;
  linesOf(text).forEach((line, i) => {
    if (/^\s*```/.test(line)) { fenced = !fenced; return; }
    if (fenced) return;
    const heading = /^#{1,6}\s/.test(line);
    if ((!q && heading) || (q && line.toLowerCase().includes(q))) {
      matches.push((i + 1) + ': ' + line.trim().slice(0, 240));
    }
  });
  return matches.slice(0, 60).join('\n') + (matches.length > 60 ? '\n[More matches: refine query]' : '');
}

export function selectText(text, ranges) {
  const lines = linesOf(text);
  if (!ranges.length || ranges.length > 8) throw Error('Supply 1–8 explicit start:end line ranges.');
  const parsed = ranges.map(range => {
    if (!/^\d+:\d+$/.test(range)) throw Error('Invalid range: ' + range);
    const [start, end] = range.split(':').map(Number);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > lines.length) {
      throw Error('Range outside document: ' + range);
    }
    return [start, end];
  }).sort((a,b) => a[0]-b[0]);
  const merged = [];
  for (const [start,end] of parsed) {
    const last = merged[merged.length-1];
    if (last && start <= last[1]+1) last[1] = Math.max(end,last[1]);
    else merged.push([start,end]);
  }
  const output = merged.map(([start,end]) =>
    '[lines '+start+'–'+end+']\n'+lines.slice(start-1,end).join('\n')
  ).join('\n\n');
  if (bytes(output) > MAX_BYTES) throw Error('Selection exceeds '+MAX_BYTES+' UTF-8 bytes. Split into relevant ranges; nothing was silently truncated.');
  return output;
}

// Search navigational headings and bold paragraph labels, not code fences.
export function topicIndex(text, query = '') {
  const q = query.trim().toLowerCase();
  const matches = [];
  let fenced = false;
  for (const [i, line] of linesOf(text).entries()) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    const title = line.match(/^#{1,6}\s+(.+)$/)?.[1] ||
      line.match(/^(?:- )?\*\*([^*]+)\*\*/)?.[1];
    if (!title || (q && !title.toLowerCase().includes(q))) continue;
    matches.push((i + 1) + ': ' + title.slice(0, 240));
  }
  return matches.slice(0, 60).join('\n') + (matches.length > 60 ? '\n[More topics: refine query]' : '');
}

export function sectionText(text, query) {
  const q = query.trim().toLowerCase();
  if (!q) throw Error('Supply a unique Markdown heading or heading prefix');
  const lines = linesOf(text);
  const headings = [];
  let fenced = false;
  for (const [i, line] of lines.entries()) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) headings.push({ line: i + 1, level: match[1].length, title: match[2].trim().toLowerCase() });
  }
  const exact = headings.filter(h => h.title === q);
  const matches = exact.length ? exact : headings.filter(h => h.title.startsWith(q));
  if (matches.length !== 1) throw Error('Heading not unique or missing; use index or topics to locate it');
  const h = matches[0];
  const next = headings.find(x => x.line > h.line && x.level <= h.level);
  const end = next ? next.line - 1 : lines.length;
  try { return selectText(text, [h.line + ':' + end]); }
  catch (error) {
    if (error.message.includes('exceeds')) throw Error('Section lines ' + h.line + ':' + end + ' exceeds ' + MAX_BYTES + ' UTF-8 bytes; read that entire range in smaller parts');
    throw error;
  }
}

export function run(args, load = key => readFileSync(resolve(root, docs[key]), 'utf8')) {
  const [mode,key,...rest] = args;
  if (!['index','topics','section','read'].includes(mode) || !Object.hasOwn(docs,key)) {
    throw Error('Usage: node scripts/qa-context.mjs index|topics|section|read contract|root|team|agents|design|art|baseline [query or start:end ...]');
  }
  const text = load(key);
  const query = rest.join(' ');
  const output = mode === 'index' ? indexText(text,query) : mode === 'topics' ? topicIndex(text,query) : mode === 'section' ? sectionText(text,query) : selectText(text,rest);
  return { output, source: docs[key], outputBytes: bytes(output), sourceBytes: bytes(text) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = run(process.argv.slice(2));
    console.log(result.output);
    console.error(result.source + ': ' + result.outputBytes + '/' + result.sourceBytes + ' UTF-8 bytes; not a token count. Read all mandatory relevant sections before acting.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
