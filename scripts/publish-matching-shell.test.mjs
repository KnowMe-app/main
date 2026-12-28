import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { publishMatchingShell } from './publish-matching-shell.mjs';

test('publishes only the matching directory with the exact built noindex SPA shell', t => {
  const build = mkdtempSync(join(tmpdir(), 'knowme-matching-'));
  t.after(() => rmSync(build, { recursive: true, force: true }));
  const shell = '<meta name="robots" content="noindex, follow"><script src="/static/js/main.abc.js"></script>';
  writeFileSync(join(build, 'index.html'), shell);
  writeFileSync(join(build, '404.html'), 'fallback');
  mkdirSync(join(build, 'about'));
  writeFileSync(join(build, 'about/index.html'), 'public about');
  publishMatchingShell(build);
  assert.equal(readFileSync(join(build, 'matching/index.html'), 'utf8'), shell);
  assert.equal(readFileSync(join(build, 'index.html'), 'utf8'), shell);
  assert.equal(readFileSync(join(build, '404.html'), 'utf8'), 'fallback');
  assert.equal(readFileSync(join(build, 'about/index.html'), 'utf8'), 'public about');
  assert.deepEqual(readdirSync(build).sort(), ['404.html', 'about', 'index.html', 'matching']);
  // Rebuilds must copy new hashed assets, not keep stale HTML.
  writeFileSync(join(build, 'index.html'), 'new shell');
  publishMatchingShell(build);
  assert.equal(readFileSync(join(build, 'matching/index.html'), 'utf8'), 'new shell');
});

test('normalizes only the matching slash and preserves card query and fragment', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const script = html.match(/<script id="matching-canonical-path">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'matching canonical-path script is required');
  for (const [pathname, search, hash, expected] of [
    ['/matching/', '', '', '/matching'],
    ['/matching/', '?card=qa-id&x=a%26b', '#details', '/matching?card=qa-id&x=a%26b#details'],
    ['/matching', '?card=qa-id', '', undefined],
    ['/about/', '', '', undefined],
    ['/matching/create-profile/', '', '', undefined],
  ]) {
    const calls = [];
    runInNewContext(script, { window: { location: { pathname, search, hash }, history: {
      replaceState: (...args) => calls.push(args),
    } } });
    assert.deepEqual(calls, expected === undefined ? [] : [[null, null, expected]]);
  }
});

