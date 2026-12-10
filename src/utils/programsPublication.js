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
 *   агенцію для всіх, не зачепивши вибору людини щодо інших анкет, не можна.
 */
export const planAgencyProgramsPublication = ({ card, hiddenRoles } = {}) => {
  const role = PROGRAMS_PUBLICATION_ROLE;
  const hidden = parseHiddenRoles(hiddenRoles);
  const feedDate = card?.[MATCHING_CARD_FEED_FIELD];
  if (typeof feedDate === 'string' && feedDate) {
    if (!hidden.includes(role)) return null;
    return { hiddenRoles: hidden.filter(item => item !== role).join(',') };
  }
  if (card?.[MATCHING_CARD_AUDIENCE_FIELD] === LIKED_AUDIENCE) return { blocked: 'liked' };
  const others = [...new Set([...listProfileRoles(card), ...hidden])].filter(item => item !== role);
  return { publish: true, publishAudience: null, hiddenRoles: others.join(',') };
};
