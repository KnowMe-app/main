import fs from 'fs';
import path from 'path';

import { buildMatchingCardProjection, expandMatchingCard } from '../matchingCardIndex';
import { mergeProfileNodes } from '../profileNodeMerge';
import { mergeProfileNodeCollections } from '../profileNodeCollections';

const configSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'components', 'config.js'),
  'utf8',
);

const sliceFn = (name, until) => {
  const from = configSource.indexOf(name);
  const to = configSource.indexOf(until, from + name.length);
  if (from < 0 || to < 0) throw new Error(`не знайдено межі зрізу: ${name} → ${until}`);
  return configSource.slice(from, to);
};

/**
 * Веб живе без `/users`.
 *
 * Legacy-колекцію закрито й видалено з правил: веб її не читає й не пише. Тут
 * стоїть сторожа на те, щоб дзеркало не повернулось жодним шляхом.
 */
describe('збереження анкети не залежить від legacy-колекції', () => {
  it('updateDataInRealtimeDB пише лише у вузли', () => {
    const writer = sliceFn('export const updateDataInRealtimeDB =', '\nexport const ');

    expect(writer).toContain('await fanOutProfileNodes(userId, cleanedUploadedInfo)');
    expect(writer).not.toContain('mirrorProfileToLegacyUsers');
    expect(writer).toContain('if (!nodesWritten) throwProfileWriteFailure(userId,');
  });

  it('у config.js немає жодного шляху в legacy users', () => {
    expect(configSource).not.toContain('mirrorProfileToLegacyUsers');
    expect(configSource).not.toContain('hasLegacyUsersBody');
    expect(configSource).not.toMatch(/ref2\([a-zA-Z]+, *[`'"]users[/`'"]/);
  });

  it('updateProfileNodesInRTDB не має legacy-тіла, тож пише лише у вузли', () => {
    const writer = sliceFn('export const updateProfileNodesInRTDB =', '\nexport const ');

    expect(writer).toContain('await fanOutProfileNodes(userId, cleanedUploadedInfo)');
    expect(writer).not.toContain('mirrorProfileToLegacyUsers(');
    expect(writer).toContain('if (!nodesWritten) throwProfileWriteFailure(userId,');
  });

  it('анкета пишеться одним записом: відмова одного вузла — відмова всього', () => {
    const fanOut = sliceFn('const fanOutProfileNodes = async', '\n// ---');
    expect(fanOut).toContain("await update(ref2(database, '/'), patch);");
    expect(fanOut.match(/\bupdate\(/g)).toHaveLength(1);
  });

  it('картка стрічки перебудовується з вузлів, а не з legacy', () => {
    // Інакше після зникнення `/users` кожне збереження знімало б картку:
    // перечитування дало б порожньо, і проєкція зібралась би ні з чого.
    const reader = sliceFn('const readProfileForMatchingCard = async', 'const runMatchingCardRefresh');

    expect(reader).toContain('readProfileFromNodes(id, { includeTechnical: true })');
    expect(reader).not.toContain(`\`users/\${id}\``);
  });

  it('щойно збережене перекриває перечитане', () => {
    // `publish` власного вузла не має: у нових вузлах він виражений наявністю
    // `feedDate` у самій картці. Перечитування тому дає *попередній* стан
    // публікації, і без накладання пейлоада зняття публікації не спрацювало б
    // жодного разу.
    const refresh = sliceFn('const runMatchingCardRefresh = async', '// Проєкція стрічки');
    expect(refresh).toContain('{ ...(stored || {}), ...payload }');
    // Перечитується після запису, а не береться зі старшого читання викликача.
    expect(refresh).toContain("const stored = condition === 'update' ? await readProfileForMatchingCard(id) : null;");
  });

  it('попередній стан для звірки індексів читається з вузлів', () => {
    const writer = sliceFn('export const updateProfileNodesInRTDB =', '\nexport const ');
    expect(writer).toContain('await readProfileFromNodes(userId, { includeTechnical: true })');
  });
});

describe('дзеркалення читається і в зворотний бік', () => {
  // Мобільний застосунок пише тільки в `/users`. Якби веб дивився лише у
  // вузли, зміна, зроблена з телефона, не зʼявилась би в ньому ніколи.
  // Дзеркалення лишилось одностороннім: веб пише в legacy заради мобільного
  // застосунку і більше з неї не читає. Читання назад показувало не анкету, а
  // копію — ту саму, у якій ще лежить те, що у вебі вже стерли, — та ще й
  // впиралось у права, яких у звичайного читача на чужий `users/$uid` немає.
  it('анкета читається лише з вузлів', () => {
    const reader = sliceFn('export const fetchUserById =', 'export const loadDuplicateUsers');
    expect(reader).toContain('await fetchUserProfileFields(');
    expect(reader).toContain('readProfileFromNodes(userId, { includeTechnical: true })');
    expect(reader).not.toContain('withLegacy');
    expect(reader).not.toContain(`users/\${userId}`);
  });

  it('читач вузлів сам у legacy не ходить', () => {
    const loader = sliceFn('export const readProfileFromNodes =', 'export const fetchUsersByIds =');
    expect(loader).not.toContain("readProfileNodePart('users', id)");
    expect(loader).not.toContain('withLegacy');
    // Шару «legacy від викликача» теж більше немає: його приносив файл
    // офлайн-міграції `users`/`newUsers`, а з колекцією `users` застосунок
    // більше не працює. Анкета — це пʼять вузлів і нічого понад них.
    expect(loader).toContain('const merged = mergeProfileNodes({ userId: id, ...parts });');
    expect(loader).not.toContain('legacy');
    expect(configSource).not.toContain('legacyFieldsNodesDoNotOwn');
  });
});

describe('стан публікації переживає зникнення legacy', () => {
  const publishedCard = buildMatchingCardProjection('freshPushKey00000000', {
    name: 'Оля',
    publish: true,
    lastLogin2: '2026-08-26',
  });

  it('картка несе стан публікації сама — окремого поля для цього не треба', () => {
    expect(publishedCard.feedDate).toBe('2026-08-26');

    const expanded = expandMatchingCard('freshPushKey00000000', publishedCard);
    expect(expanded.publish).toBe(true);
    expect(expanded.lastLogin2).toBe('2026-08-26');
  });

  it('знята публікація лишає ключ у стані false, і анкета читається як прихована', () => {
    const hiddenCard = buildMatchingCardProjection('freshPushKey00000000', {
      name: 'Оля',
      publish: false,
      lastLogin2: '2026-08-26',
    });

    // `false`, а не відсутність ключа: у стрічку не потрапляє ні те, ні те, але
    // пошук показує ще не опубліковану анкету і мовчить про сховану — тож
    // розрізнити їх картка мусить сама.
    expect(hiddenCard.feedDate).toBe(false);
    expect(expandMatchingCard('freshPushKey00000000', hiddenCard).publish).toBe(false);
  });

  it('анкета, яку ще не публікували, ключа стрічки не має взагалі', () => {
    const neverPublishedCard = buildMatchingCardProjection('freshPushKey00000000', {
      name: 'Оля',
      lastLogin2: '2026-08-26',
    });

    expect(neverPublishedCard).not.toHaveProperty('feedDate');
    expect(expandMatchingCard('freshPushKey00000000', neverPublishedCard).publish).toBeUndefined();
  });

  it('анкета, зібрана лише з вузлів, знає, що вона показана', () => {
    const profile = mergeProfileNodes({
      userId: 'freshPushKey00000000',
      card: publishedCard,
      details: { surname: 'Коваленко' },
    });

    expect(profile.publish).toBe(true);
    expect(profile.surname).toBe('Коваленко');
  });

  it('індексація бере публікацію з картки', () => {
    const { profiles, stats } = mergeProfileNodeCollections({
      matchingCards: { freshPushKey00000000: publishedCard },
      profileDetails: { freshPushKey00000000: { surname: 'Коваленко' } },
    });

    expect(profiles.freshPushKey00000000.publish).toBe(true);
    expect(stats.total).toBe(1);
  });

  it('експорт `users`, підкладений поруч із вузлами, не важить нічого', () => {
    // Колись `users` був останнім словом про `publish` і нижнім шаром для
    // анкет, що ще не переїхали. З цією колекцією застосунок більше не
    // працює: її `publish: false` не ховає картку, а анкета, яка є лише в
    // ній, не зʼявляється в індексі.
    const { profiles, stats } = mergeProfileNodeCollections({
      matchingCards: { freshPushKey00000000: publishedCard },
      users: { freshPushKey00000000: { publish: false }, onlyInUsers00000000: { name: 'Стара' } },
    });

    expect(profiles.freshPushKey00000000.publish).toBe(true);
    expect(profiles).not.toHaveProperty('onlyInUsers00000000');
    expect(stats.total).toBe(1);
  });
});
