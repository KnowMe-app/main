const PROFILE_ROLE_ALIASES = Object.freeze(Object.assign(Object.create(null), {
  ed: 'ed',
  'egg donor': 'ed',
  egg_donor: 'ed',
  sm: 'sm',
  'surrogate mother': 'sm',
  surrogate_mother: 'sm',
  ag: 'ag',
  agency: 'ag',
  ip: 'ip',
  'intended parents': 'ip',
  intended_parent: 'ip',
  pp: 'pp',
  cl: 'cl',
  client: 'cl',
  clinic: 'cl',
}));

export const normalizeProfileRole = value => {
  const key = String(value || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(PROFILE_ROLE_ALIASES, key)
    ? PROFILE_ROLE_ALIASES[key]
    : '';
};

/*
 * Кілька ролей бувають записані двома способами: масивом (`['sm', 'ag']`, так
 * пише застосунок) і старим рядком через кому (`'sm, ag'`). Рядок — та сама
 * пара ролей, а не невідома роль: досі `normalizeProfileRole('sm, ag')`
 * давав порожнечу, і картка не мала жодної ролі — ні СМ, ні агенції (імпорт
 * програм її відкидав, стрічка не показувала програм). Читання приймає обидва
 * способи, а збереження завжди кладе масив (`normalizeStoredRoleValue`).
 */
const ROLE_LIST_SEPARATOR = /[,;|]/;

/** Ролі значення як окремі рядки: з масиву, з обʼєкта і з рядка через кому. */
export const splitProfileRoleValue = value => {
  if (Array.isArray(value)) return value.flatMap(splitProfileRoleValue);
  if (value && typeof value === 'object') return Object.values(value).flatMap(splitProfileRoleValue);
  if (typeof value === 'number') return [String(value)];
  if (typeof value !== 'string') return [];
  return value.split(ROLE_LIST_SEPARATOR).map(item => item.trim()).filter(Boolean);
};

/**
 * Значення ролі у формі для запису: рядок із кількома ролями стає масивом
 * (`'sm, ag'` → `['sm', 'ag']`). Одна роль, масив і будь-що інше лишаються
 * як є: перетворюється лише те, що інакше читалось би як невідома роль.
 */
export const normalizeStoredRoleValue = value => {
  if (typeof value !== 'string' || !ROLE_LIST_SEPARATOR.test(value)) return value;
  const roles = [...new Set(splitProfileRoleValue(value).map(item => item.toLowerCase()))];
  if (!roles.length) return value;
  return roles.length === 1 ? roles[0] : roles;
};
