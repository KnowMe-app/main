import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// GitHub Pages has no SPA rewrite. Publish only this exact route as a directory
// index, copying the already-built shell (with its hashed assets and noindex).
// No profile content is generated and all other routes keep their 404 fallback.
export function publishMatchingShell(buildDir) {
  const route = resolve(buildDir, 'matching');
  mkdirSync(route, { recursive: true });
  copyFileSync(resolve(buildDir, 'index.html'), resolve(route, 'index.html'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  publishMatchingShell(resolve(fileURLToPath(new URL('../', import.meta.url)), process.env.BUILD_PATH || 'build'));
}

