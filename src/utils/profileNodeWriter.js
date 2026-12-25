/**
 * Роутер записів: куди лягає поле після розділення вузлів.
 *
 * Рішення «яке значення прийняте» тут не ухвалюється — його вже ухвалила
 * існуюча логіка редагування з її мутаціями, історією і показом старого й
 * нового значення. Роутер відповідає лише на друге питання: у який вузол це
 * значення записати.
 *
 * `matchingCards` цей роутер не чіпає: картка збирається не копіюванням полів,
 * а `buildMatchingCardProjection` — з похідними (`surnameShort`, `rh`,
 * `bloodGroup`, `feedDate`). Її оновлює `syncMatchingCardIndex`, і саме тому
 * правила бази не приймають у картку сирих полів.
 */

import {
  PROFILE_NODES,
  resolveCanonicalFieldName,
  resolveFieldOwnerNode,
  twinSourceRank,
} from './profileNodeSchema';

/** Вузли, які наповнює роутер. Картку стрічки пише проєкція, а не копія полів. */
const ROUTED_NODES = new Set([
  PROFILE_NODES.profileDetails,
  PROFILE_NODES.profileContacts,
  PROFILE_NODES.profileWorkflow,
  PROFILE_NODES.profileTechnical,
]);

/**
 * Службові ключі писача, які не є даними анкети.
 *
 * `__`-префікс ставить сам застосунок (позначки джерела, кешу, гідратації), а
 * `undefined` у RTDB означає «не чіпати», а не «видалити».
 */
const isRoutableEntry = ([field, value]) => (
  Boolean(field)
  && !field.startsWith('__')
  && value !== undefined
  && ROUTED_NODES.has(resolveFieldOwnerNode(field))
);

/**
 * `createdAt` правила приймають лише рядком, а зведення дублів складає масив
 * з дат обох карток. Запис атомарний, тож така дата зупинила б усю анкету:
 * лишаємо найпершу дату запису, а нерозпізнану не пишемо.
 */
const toStorableValue = (canonical, value) => {
  if (canonical !== 'createdAt' || value === null || typeof value === 'string') return value;
  const list = Array.isArray(value) ? value : Object.values(Object(value));
  return list.find(item => typeof item === 'string' && item);
};

/**
 * Мультилокаційний патч від кореня бази.
 *
 * Один `update` замість чотирьох записів: RTDB застосовує такий патч атомарно,
 * тож анкета не зберігається наполовину. `null` лишається `null` — це
 * видалення ключа.
 *
 * Близнюки дорогою зводяться в один ключ. Застосунок має обидві копії дати
 * (`lastLogin` крапками, `lastLogin2` в ISO), а у вузлі копія одна, ISO, під
 * коротким ім'ям. Виграє вона незалежно від
 * того, в якому порядку ключі лежать у payload, — інакше результат залежав би
 * від порядку властивостей обʼєкта, тобто ні від чого.
 */
export const buildProfileNodePatch = (profileId, payload = {}) => {
  const id = String(profileId || '').trim();
  if (!id || !payload || typeof payload !== 'object') return {};

  const ranks = {};

  return Object.entries(payload)
    .filter(isRoutableEntry)
    .reduce((patch, [field, rawValue]) => {
      const canonical = resolveCanonicalFieldName(field);
      const value = toStorableValue(canonical, rawValue);
      if (value === undefined) return patch;
      const path = `${resolveFieldOwnerNode(field)}/${id}/${canonical}`;
      const rank = twinSourceRank(field);

      if (path in patch && ranks[path] <= rank) return patch;

      ranks[path] = rank;
      patch[path] = value;
      return patch;
    }, {});
};

/**
 * Які саме вузли зачепить цей патч — для логів і тестів.
 */
export const listTouchedProfileNodes = patch => (
  [...new Set(Object.keys(patch || {}).map(path => path.split('/')[0]))].sort()
);
