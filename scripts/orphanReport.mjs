#!/usr/bin/env node
/**
 * Етап 2 перебудови даних (`docs/data-layer-rebuild-plan.md`): скільки записів
 * лишилось у базі після видалених раніше акаунтів, карток і чернеток.
 *
 * Лише читає вивантажені файли й друкує кількості. Журнал GitHub Actions
 * публічного репозиторію читає будь-хто, тож ні id, ні імен тут бути не може.
 *
 * Сумнів трактуємо на користь запису: невідома форма чи відсутній файл
 * зупиняють звіт, а не роблять запис сиротою.
 *
 * Запуск: node scripts/orphanReport.mjs <тека з вивантаженням>
 *         node scripts/orphanReport.mjs --auth-ids <файл> (потрібні PROJECT_ID і ACCESS_TOKEN)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CANONICAL_NODES = ['matchingCards', 'profileDetails', 'profileContacts', 'profileWorkflow', 'profileTechnical'];
export const CARD_NODES = ['inspectorNotes', 'pregnancyHistory'];
export const OWNER_NODES = ['utilities', 'ownerMarksAt', 'likedAudienceAt', 'latencyProbes'];

const keysOf = value => Object.keys(value ?? {});
const nestedKeys = value => Object.values(value ?? {}).flatMap(keysOf);

export const findOrphans = data => {
  const live = data.live ?? {};
  const accounts = new Set(data.authIds);
  // Порожній перелік — це збій читання, а не база без людей.
  if (!accounts.size) throw new Error('Перелік акаунтів порожній');
  const canonical = new Set(CANONICAL_NODES.flatMap(node => keysOf(data[node])));
  if (!canonical.size) throw new Error('Перелік анкет порожній');

  const drafts = new Set(nestedKeys(live.heads?.create));
  const cardAlive = new Set([
    ...canonical, ...accounts, ...drafts, ...nestedKeys(data.profileMutations),
    ...keysOf(live.heads?.update), ...keysOf(data.edits),
  ]);
  // Акаунт із черги ще чекає очищення: його записи зніме воно, це не сироти.
  const queued = new Set(keysOf(data.accountDeletions));
  const collect = (ids, isAlive, isQueued = id => queued.has(id)) => {
    const lost = ids.filter(id => !isAlive(id));
    return { total: ids.length, orphans: lost.filter(id => !isQueued(id)), queued: lost.filter(isQueued).length };
  };
  return {
    // Картку чернетки очищення знімає за автором (`buildDraftCardUpdates`).
    'live/cards': collect(keysOf(live.cards), id => drafts.has(id), id => queued.has(id) || queued.has(live.cards[id]?.createdBy)),
    ...Object.fromEntries(CARD_NODES.map(node => [node, collect(keysOf(data[node]), id => cardAlive.has(id))])),
    ...Object.fromEntries(OWNER_NODES.map(node => [
      node, collect(keysOf(data[node]), id => accounts.has(id) || canonical.has(id)),
    ])),
  };
};

const DRAFT_STATUSES = new Set(['pendingReview', 'private', 'publishing', 'accepting']);

/**
 * Цифри для рішень про етапи 5 і 6: що лишилось у старому сховищі й скільки
 * пропозицій тримається за акаунтами, які вже влито в інший.
 */
export const countPendingWork = data => {
  const live = data.live ?? {};
  const canonical = new Set(CANONICAL_NODES.flatMap(node => keysOf(data[node])));
  const liveDrafts = new Set(nestedKeys(live.heads?.create));
  const oldDrafts = Object.values(data.profileMutations ?? {}).flatMap(cards => Object.entries(cards ?? {}));
  const openDrafts = oldDrafts.filter(([, record]) => DRAFT_STATUSES.has(record?.status));
  const oldOverlays = Object.entries(data.edits ?? {}).flatMap(([card, editors]) => keysOf(editors).map(editor => [card, editor]));
  const lostOverlays = oldOverlays.filter(([card, editor]) => !live.heads?.update?.[card]?.[editor]);
  const merged = Object.entries(data.accountAliases ?? {}).filter(([, alias]) => alias?.primary).map(([uid]) => uid);
  const mergedSet = new Set(merged);
  const mergedOverlays = Object.values(live.heads?.update ?? {}).flatMap(keysOf).filter(editor => mergedSet.has(editor));
  return [
    ['Старі чернетки: усього', oldDrafts.length],
    ['— не завершені', openDrafts.length],
    ['— не завершені, яких немає ні в новому сховищі, ні серед анкет', openDrafts.filter(([id]) => !liveDrafts.has(id) && !canonical.has(id)).length],
    ['Старі доповнення: усього', oldOverlays.length],
    ['— яких немає в новому сховищі, а картка є', lostOverlays.filter(([card]) => canonical.has(card) || liveDrafts.has(card)).length],
    ['Архів: записів', keysOf(data.archiveRecords).length],
    ['Архів: нерозпізнаних', keysOf(data.archiveUnmapped).length],
    ['Злиті акаунти: усього', merged.length],
    ['— чернеток за ними', merged.reduce((sum, uid) => sum + keysOf(live.heads?.create?.[uid]).length, 0)],
    ['— доповнень за ними', mergedOverlays.length],
  ];
};

export const formatPendingWork = rows => ['| Що | Кількість |', '|---|---|', ...rows.map(([label, count]) => `| ${label} | ${count} |`)].join('\n');

const LABELS = {
  'live/cards': 'картки чернеток',
  inspectorNotes: 'нотатки інспектора',
  pregnancyHistory: 'історії вагітностей',
  utilities: 'комуналка',
  ownerMarksAt: 'версії позначок',
  likedAudienceAt: 'версії «лише для вподобаних»',
  latencyProbes: 'заміри швидкості',
};

export const formatReport = result => [
  '| Вузол | Усього | Сироти | Чекають очищення в черзі |',
  '|---|---|---|---|',
  ...Object.entries(result).map(([node, { total, orphans, queued }]) => (
    `| \`${node}\` — ${LABELS[node]} | ${total} | ${orphans.length} | ${queued} |`
  )),
].join('\n');

const FILES = [...CANONICAL_NODES, ...CARD_NODES, ...OWNER_NODES, 'live', 'profileMutations', 'edits', 'accountDeletions', 'authIds',
  'accountAliases', 'archiveRecords', 'archiveUnmapped'];

export const loadExport = dir => Object.fromEntries(FILES.map(name => {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  } catch {
    // Текст помилки JSON.parse цитує вміст файлу, а журнал публічний.
    throw new Error(`${name}: вивантаження не прочитано`);
  }
  if (value !== null && typeof value !== 'object') throw new Error(`${name}: неочікувана форма вивантаження`);
  return [name, value];
}));

/** Усі uid акаунтів. Просимо лише `localId`: пошта й хеші паролів сюди не потрапляють. */
export const fetchAuthIds = async ({ projectId, token, fetchImpl = fetch }) => {
  const ids = [];
  let pageToken = '';
  do {
    const query = new URLSearchParams({ maxResults: '1000', fields: 'users.localId,nextPageToken' });
    if (pageToken) query.set('nextPageToken', pageToken);
    // eslint-disable-next-line no-await-in-loop
    const response = await fetchImpl(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:batchGet?${query}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': projectId },
    });
    if (!response.ok) throw new Error(`Перелік акаунтів не прочитано: HTTP ${response.status}`);
    // eslint-disable-next-line no-await-in-loop
    const page = await response.json();
    ids.push(...(page.users ?? []).map(user => user.localId));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return ids;
};

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [mode, file] = process.argv.slice(2);
  if (mode === '--auth-ids' && file) {
    const ids = await fetchAuthIds({ projectId: process.env.PROJECT_ID, token: process.env.ACCESS_TOKEN });
    fs.writeFileSync(file, JSON.stringify(ids));
  } else if (mode && !mode.startsWith('--')) {
    const data = loadExport(mode);
    console.log(`${formatReport(findOrphans(data))}\n\n#### Для етапів 5 і 6\n\n${formatPendingWork(countPendingWork(data))}`);
  } else {
    console.error('Usage: node scripts/orphanReport.mjs <export dir> | --auth-ids <file>');
    process.exit(2);
  }
}
