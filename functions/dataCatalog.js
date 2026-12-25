'use strict';

/**
 * Каталог вузлів бази: чий вузол, хто його читає і що з ним робиться при
 * видаленні акаунта чи картки, злитті акаунтів і закритті дубля.
 *
 * Навіщо. Переліки жили окремо в кожному модулі, і новий вузол легко
 * лишався поза ними: видалення акаунта не знало про історію вагітностей,
 * нотатку інспектора, картку чернетки й комуналку. Тепер вузол із правил без
 * запису тут зупиняє CI (`test/dataCatalog.test.js`), а те, що обіцяє каталог
 * про видалення, перевіряє справжнє очищення на базі в памʼяті.
 *
 * Плейсхолдери: `{accountId}` — uid акаунта, `{cardId}` — id картки (в
 * анкети акаунта це той самий uid). `readers` — опис для людини: доступ
 * визначають лише `database.rules.json` і його тести.
 *
 * `onAccountDelete`:
 * - `remove` — `buildOwnedPaths` знімає гілку людини сам, за цим каталогом;
 *   чужі записи про неї в тому ж вузлі прибирає обхід в `accountDeletion.js`;
 * - `sweep` — знімає лише окремий обхід (спільні ключі, порядок, журнал);
 * - `last` — запис черги, знімається після чистого прогону;
 * - `trigger` — вузол веде тригер бази;
 * - `expire` — короткий строк дії, прибирає власник вузла;
 * - `keep` — лишається, і `reason` каже чому.
 *
 * `onCardDelete` (`removeCardAndSearchId` у застосунку): `removeKeyed` —
 * гілка картки цілком (`CARD_KEYED_ADMIN_NODES`), `sweep` — власний код,
 * `notCovered` — відома прогалина, запис лишається.
 */
const DATA_CATALOG = require('./dataCatalog.json');

const PLACEHOLDER = /\{(\w+)\}/;

/** Гілка людини: шлях до першого плейсхолдера включно, коли це акаунт чи картка. */
const resolveOwnedBranch = path => {
  const match = path.match(PLACEHOLDER);
  if (!match || !['accountId', 'cardId'].includes(match[1])) return null;
  return { prefix: path.slice(0, match.index), key: match[1] };
};

/** Гілки, які очищення акаунта знімає цілком: `{prefix, key}`. */
const OWNED_BRANCHES = Object.freeze(DATA_CATALOG
  .filter(entry => entry.onAccountDelete === 'remove')
  .map(entry => {
    const branch = resolveOwnedBranch(entry.path);
    if (!branch) throw new Error(`dataCatalog: ${entry.path} has no account or card key to remove`);
    return Object.freeze(branch);
  }));

module.exports = { DATA_CATALOG, OWNED_BRANCHES, resolveOwnedBranch };
