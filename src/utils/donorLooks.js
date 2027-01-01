import { eyeColorOptions, getOptionLabel, hairColorOptions } from '../components/formFields';

/*
 * Колір очей і волосся: як читати записане й порівнювати з анкетою донорки.
 *
 * Тими самими значеннями довідників користуються і побажання
 * (`utils/parentWishes`), і обовʼязкова вимога програми
 * (`evaluateProgram` у `utils/donorPrograms`). Файл окремий, бо побажання самі
 * читають програми, і спільне в будь-якому з двох замикало б імпорт у коло.
 */

export const norm = value => String(value ?? '').trim().toLowerCase();

export const pickText = value => String((Array.isArray(value) ? value[value.length - 1] : value) ?? '').trim();

// Значення, які довідник тримає окремими записами, хоча людина вкладає в них
// те саме: «Карі» й «Hazel», «Брюнетка» й «Темне». Без цього донорка з
// записаним колись «Темним» волоссям не впізнала б себе в «брюнетці».
const EYE_FAMILIES = Object.freeze({ Hazel: 'Brown' });
const HAIR_FAMILIES = Object.freeze({
  Dark: 'Brunette',
  'Dark Brunette': 'Brunette',
  Brown: 'Shoten',
  'Dark Brown': 'Shoten',
  'Dark Chestnut': 'Chestnut',
});

export const PARENT_DONOR_WISH_FIELDS = Object.freeze([
  { key: 'eyeColor', label: 'Колір очей', short: 'Очі', options: eyeColorOptions, families: EYE_FAMILIES, mixed: true },
  { key: 'hairColor', label: 'Колір волосся', short: 'Волосся', options: hairColorOptions, families: HAIR_FAMILIES },
]);

/** Рядок через кому (або вже масив) — список без порожніх і повторів. */
export const parseWishList = value => {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[,;]+/);
  const seen = new Set();
  return raw
    .map(item => String(item ?? '').trim())
    .filter(item => {
      const key = norm(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

const findOption = (token, options) => {
  const key = norm(token);
  if (!key) return null;
  return options.find(option => norm(option.placeholder) === key && !option.legacy)
    || options.find(option => norm(option.placeholder) === key)
    || options.find(option => norm(option.ukrainian) === key && !option.legacy)
    || options.find(option => norm(option.ukrainian) === key)
    || null;
};

// Ключ порівняння: значення довідника зводиться до своєї «родини», незнайоме
// слово — до самого себе.
export const wishKey = (token, field) => {
  const option = findOption(token, field.options);
  if (!option) return norm(token);
  return norm(field.families?.[option.placeholder] || option.placeholder);
};

export const describeWishTokens = (value, field, language) => parseWishList(value)
  .map(token => {
    const option = findOption(token, field.options);
    return option ? norm(getOptionLabel(option, language)) : token;
  })
  .join(', ');

// Збіг із анкетою читачки — лише «так»: «ні» тут не кажемо, бо побажання не
// відсіюють, а незаповнене поле в анкеті донорки — не відмова.
export const matchesViewer = (value, field, viewerValue) => {
  const own = pickText(viewerValue);
  if (!own) return false;
  const ownKey = wishKey(own, field);
  return parseWishList(value).some(token => wishKey(token, field) === ownKey);
};

// Мішаний колір очей («Сіро-голубі», «Голубі» = Sky-Blue) збігається з кожною
// своєю частиною: побажання через це нічого не втрачало, а обовʼязкова вимога
// відсіяла б сіро-голубооку донорку з програми «блакитні або сірі».
const lookParts = (token, field) => (field.mixed ? wishKey(token, field).split('-') : [wishKey(token, field)]);

/** Вимога до кольору проти анкети: так, ні чи `null` — в анкеті не сказано або не впізнано. */
export const evaluateRequiredLook = (value, field, viewerValue) => {
  const own = pickText(viewerValue);
  if (!own) return null;
  const ownParts = lookParts(own, field);
  if (parseWishList(value).some(token => lookParts(token, field).some(part => ownParts.includes(part)))) return true;
  return findOption(own, field.options) ? false : null;
};
