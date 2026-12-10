import { LIKED_AUDIENCE, MATCHING_CARD_AUDIENCE_FIELD } from './likedAudience';
import { MATCHING_CARD_FEED_FIELD, parseHiddenRoles } from './matchingCardIndex';
import { listProfileRoles } from './matchingPeerVisibility';

export const PROGRAMS_PUBLICATION_ROLE = 'ag';

/**
 * Що записати в анкету, щоб імпортовані програми агенції зʼявились у стрічці.
 *
 * Публікуються **лише програми**, тобто анкета агенції (до неї програми й
 * прикріплені). Інші анкети тієї самої людини (СМ, донорка, батьки) адмін не
 * публікує: їх публікує сама людина (рішення власниці продукту, 10.12).
 * Модель та сама, що в `publishRole` «Мого профілю»: `publish` — картка в
 * стрічці, `hiddenRoles` — ролі, яких вона не несе.
 *
 * - картка в стрічці й агенція видима — `null`, писати нічого;
 * - картка в стрічці, агенцію сховано — відкриваємо лише її;
 * - картку не опубліковано — публікуємо, сховавши всі ролі, крім агенції;
 * - картку відкрито лише вподобаним — `{ blocked: 'liked' }`: опублікувати
 *   агенцію для всіх, не зачепивши вибору людини щодо інших анкет, не можна;
 * - картки немає — `{ blocked: 'no-card' }`.
 * `profile` — повна анкета, коли вона є (форма адміна): її ролі теж ховаються.
 */
export const planAgencyProgramsPublication = ({ card, hiddenRoles, profile = null } = {}) => {
  const role = PROGRAMS_PUBLICATION_ROLE;
  // Без картки не знати, які анкети людини вже в стрічці, а які — ні:
  // публікація навмання могла б відкрити сховане.
  if (!card || typeof card !== 'object') return { blocked: 'no-card' };
  const hidden = parseHiddenRoles(hiddenRoles);
  // Усі ролі людини кодами — з картки, схованих і самої анкети (форма адміна
  // дає її цілком). Сховану роль картка не несе, тож без запису `role` разом
  // із публікацією відкрита агенція не повернулась би в картку, а стара
  // назва ролі («surrogate mother») могла б пройти повз `hiddenRoles`.
  const allRoles = [...new Set([...listProfileRoles(card), ...hidden, ...listProfileRoles(profile), role])];
  const others = allRoles.filter(item => item !== role);
  // Поточна роль у масиві — остання (`updateProfileRole`): агенція.
  const roleValue = others.length ? [...others, role] : role;
  const feedDate = card?.[MATCHING_CARD_FEED_FIELD];
  if (typeof feedDate === 'string' && feedDate) {
    if (!hidden.includes(role)) return null;
    return { role: roleValue, hiddenRoles: hidden.filter(item => item !== role).join(',') };
  }
  if (card?.[MATCHING_CARD_AUDIENCE_FIELD] === LIKED_AUDIENCE) return { blocked: 'liked' };
  return { role: roleValue, publish: true, publishAudience: null, hiddenRoles: others.join(',') };
};
