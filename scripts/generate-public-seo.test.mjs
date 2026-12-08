import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePublicSeo, lastModified } from './generate-public-seo.mjs';

test('public sitemap excludes profiles and keeps lastmod on unrelated app changes', t => {
  const root = mkdtempSync(join(tmpdir(), 'knowme-seo-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (args, date) => execFileSync('git', args, { cwd: root, env: {
    ...process.env, GIT_AUTHOR_NAME: 'QA', GIT_AUTHOR_EMAIL: 'qa@example.com',
    GIT_COMMITTER_NAME: 'QA', GIT_COMMITTER_EMAIL: 'qa@example.com',
    ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}),
  }, stdio: 'pipe' });
  mkdirSync(join(root, 'public/about'), { recursive: true });
  writeFileSync(join(root, 'public/about/index.html'), '<main>KnowMe</main>');
  writeFileSync(join(root, 'public/og-knowme-profiles-v1.png'), 'illustrative image');
  git(['init']); git(['add', '.']); git(['commit', '-m', 'Public page'], '2026-12-01T10:00:00Z');
  generatePublicSeo(root);
  const initial = readFileSync(join(root, 'public/sitemap-0.xml'), 'utf8');
  assert.match(initial, /<loc>https:\/\/knowme.pp.ua\/about\/<\/loc>/);
  assert.match(initial, /<lastmod>2026-12-01<\/lastmod>/);
  assert.equal((initial.match(/<url>/g) || []).length, 1);
  assert.doesNotMatch(initial, /matching|\/p\/|my-profile|login|token/);
  writeFileSync(join(root, 'app.js'), '// unrelated app change');
  git(['add', 'app.js']); git(['commit', '-m', 'App change'], '2026-12-02T10:00:00Z');
  generatePublicSeo(root);
  assert.equal(readFileSync(join(root, 'public/sitemap-0.xml'), 'utf8'), initial);
  writeFileSync(join(root, 'public/og-knowme-profiles-v1.png'), 'updated illustration');
  git(['add', 'public/og-knowme-profiles-v1.png']); git(['commit', '-m', 'Image change'], '2026-12-03T10:00:00Z');
  generatePublicSeo(root);
  assert.match(readFileSync(join(root, 'public/sitemap-0.xml'), 'utf8'), /<lastmod>2026-12-03<\/lastmod>/);
  assert.match(readFileSync(join(root, 'public/sitemap-index.xml'), 'utf8'), /https:\/\/knowme.pp.ua\/sitemap-0.xml/);
});

test('shallow history omits lastmod instead of inventing a deployment date', t => {
  const root = mkdtempSync(join(tmpdir(), 'knowme-seo-shallow-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init'], { cwd: root, stdio: 'pipe' });
  // Git uses this marker to report a shallow repository; no content is read.
  writeFileSync(join(root, '.git/shallow'), '0000000000000000000000000000000000000000\n');
  assert.equal(lastModified(root, ['public/about/index.html']), null);
});
