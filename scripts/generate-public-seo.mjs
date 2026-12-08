import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ORIGIN = 'https://knowme.pp.ua';
// Лише публічні інформаційні сторінки. Не виводити маршрути з Firebase чи анкет.
export const PUBLIC_PAGES = [{
  path: '/about/',
  sources: ['public/about/index.html', 'public/og-knowme-profiles-v1.png'],
}];

export function lastModified(root, sources) {
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  // Shallow checkout може видати дату стороннього коміту як дату будь-якого файлу.
  // Краще не надсилати optional lastmod, ніж назвати дату кожного деплою.
  if (git(['rev-parse', '--is-shallow-repository']) === 'true') return null;
  const value = git(['log', '-1', '--format=%cI', '--', ...sources]);
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid source modification date');
  return date.toISOString().slice(0, 10);
}

export function generatePublicSeo(root) {
  const entries = PUBLIC_PAGES.map(page => {
    const lastmod = lastModified(root, page.sources);
    return `  <url><loc>${ORIGIN}${page.path}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
  });
  const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
  writeFileSync(resolve(root, 'public/sitemap-0.xml'), `${header}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`);
  writeFileSync(resolve(root, 'public/sitemap-index.xml'), `${header}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <sitemap><loc>${ORIGIN}/sitemap-0.xml</loc></sitemap>\n</sitemapindex>\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generatePublicSeo(fileURLToPath(new URL('../', import.meta.url)));
  console.log('Public sitemap generated: /about/ only.');
}
