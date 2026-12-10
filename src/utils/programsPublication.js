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
  const feedDate = card?.[MATCHING_CARD_FEED_FIELD];
  if (typeof feedDate === 'string' && feedDate) {
    if (!hidden.includes(role)) return null;
    return { hiddenRoles: hidden.filter(item => item !== role).join(',') };
  }
  if (card?.[MATCHING_CARD_AUDIENCE_FIELD] === LIKED_AUDIENCE) return { blocked: 'liked' };
  // Ролі — з усіх джерел: картка, сховані й сама анкета (форма адміна дає її
  // цілком). Жодна роль, крім агенції, не лишається поза `hiddenRoles`.
  const others = [...new Set([...listProfileRoles(card), ...hidden, ...listProfileRoles(profile)])]
    .filter(item => item !== role);
  return { publish: true, publishAudience: null, hiddenRoles: others.join(',') };
};
