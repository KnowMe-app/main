// Картка на `AddNewProfile`, відкрита зі списку чи видачі пошуку, — окремий
// крок історії. Поки адреса картки (`?userId=`) лише заміняла адресу списку,
// «назад» телефона вів повз список на попередній екран, а то й на інший сайт.
// `cardReturn` — `{ listKey, restoring }`: `location.key` запису списку, поверх
// якого відкрито картку, і позначка, що «назад» уже до нього дійшов.

/** «Назад» дійшов до запису списку, а картка ще в стані — час вертати список. */
export const isBackToCardList = ({ cardReturn, locationKey, urlUserId, activeUserId }) =>
  Boolean(cardReturn && cardReturn.listKey === locationKey && !urlUserId && activeUserId);

/**
 * Що робити з адресою, коли змінилась відкрита картка:
 * `skip` — нічого (адреса вже та, або список саме вертається),
 * `push` — новий крок історії, `replace` — заміна поточного.
 * `clearReturn` — картку закрито, запис списку більше не потрібен.
 */
export const planCardUrlWrite = ({
  activeUserId,
  currentUserIdInUrl,
  cardReturn,
  locationKey,
  ownHistoryEntry = false,
}) => {
  if (!activeUserId && !currentUserIdInUrl) return { action: 'skip', clearReturn: true };
  // Поки знімок списку ще не зняв картку зі стану, адресу картки назад не пишемо.
  if (cardReturn?.restoring && cardReturn.listKey === locationKey && !currentUserIdInUrl) {
    return { action: 'skip' };
  }
  if (!activeUserId) return { action: 'remove' };
  if (currentUserIdInUrl === activeUserId) return { action: 'skip' };
  // Відкриття поверх уже відкритої картки лишається заміною: «назад» веде до
  // списку, а не до попередньої картки. Дублікати й «Like/Dislike» кладуть
  // свій запис історії самі (`ownHistoryEntry`).
  const push = !currentUserIdInUrl && !cardReturn && !ownHistoryEntry;
  return { action: push ? 'push' : 'replace' };
};

/** Кнопка «Назад до попереднього списку» робить те саме, що «назад» телефона. */
export const shouldGoBackInHistory = ({ cardReturn, locationKey }) =>
  Boolean(cardReturn && !cardReturn.restoring && cardReturn.listKey !== locationKey);

/*
 * «Як бачить користувач» — редактор «Мій профіль» для відкритої картки
 * адміна як окрема сторінка історії: `?userId=…&profileView=user`. Дотик
 * кладе новий запис, «назад» телефона знімає параметр і повертає технічну
 * форму тієї ж картки. Адреса з тим самим `userId` картку не перечитує
 * (`planCardUrlWrite` → `skip`).
 */
export const USER_PROFILE_VIEW_PARAM = 'profileView';
const USER_PROFILE_VIEW_VALUE = 'user';

/** Id картки, відкритої як «Мій профіль», або `''`. */
export const readUserProfileViewId = search => {
  const params = new URLSearchParams(search || '');
  return params.get(USER_PROFILE_VIEW_PARAM) === USER_PROFILE_VIEW_VALUE ? params.get('userId') || '' : '';
};

/**
 * Дотик кнопки: відкрити (`push`) або закрити. Закриття, коли сторінку
 * відкрили дотиком (`openedByButton` — позначка в `location.state` її
 * запису), — крок назад (`back`), як і «назад» телефона; відкрита з адреси
 * історії назад не має — тоді параметр знімається заміною (`replace`).
 * `history.state.idx` тут не годиться: react-router 6.4 його не пише.
 */
export const USER_PROFILE_VIEW_STATE = 'userProfileViewPushed';

export const planUserProfileViewToggle = ({ search, activeUserId, openedByButton = false }) => {
  const params = new URLSearchParams(search || '');
  if (activeUserId && readUserProfileViewId(search) === activeUserId) {
    if (openedByButton) return { action: 'back' };
    params.delete(USER_PROFILE_VIEW_PARAM);
    return { action: 'replace', search: `?${params.toString()}` };
  }
  params.set('userId', activeUserId);
  params.set(USER_PROFILE_VIEW_PARAM, USER_PROFILE_VIEW_VALUE);
  return { action: 'push', search: `?${params.toString()}` };
};

/**
 * Адреса іншої картки: «Мій профіль» попередньої не переходить на нову —
 * параметр знімається, і нова відкривається технічною формою.
 */
export const cardUrlSearchFor = (search, activeUserId) => {
  const params = new URLSearchParams(search || '');
  if (params.get('userId') !== activeUserId) params.delete(USER_PROFILE_VIEW_PARAM);
  params.set('userId', activeUserId);
  return `?${params.toString()}`;
};
