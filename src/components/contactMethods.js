import { getCurrentValue } from './getCurrentValue';
import { isEmptyPlaceholder } from '../utils/emptyValues';

export const CONTACT_FIELDS = [
  'phone',
  'email',
  'telegram',
  'whatsapp',
  'viber',
  'facebook',
  'instagram',
  'ameblo',
  'tiktok',
  'vk',
  'linkedin',
  'youtube',
  'twitter',
  'website',
  'otherLink',
];

const hasProtocol = value => /^[a-z][a-z\d+\-.]*:/i.test(value);
const stripAt = value => String(value || '').trim().replace(/^@/, '');
const compactPhone = value => String(value || '').replace(/[\s()\-.]/g, '');
const digitsOnlyPhone = value => compactPhone(value).replace(/^\+/, '');
const buildPlatformUrl = (value, domain, pathPrefix = '') => {
  const rawValue = String(value ?? '').trim();
  if (!rawValue) return '';
  if (hasProtocol(rawValue)) return rawValue;
  const withoutAt = stripAt(rawValue);
  if (withoutAt.startsWith(`${domain}/`) || withoutAt.startsWith(`www.${domain}/`)) {
    return normalizeExternalUrl(withoutAt);
  }
  return normalizeExternalUrl(`${domain}/${pathPrefix}${withoutAt}`);
};

export const normalizeExternalUrl = value => {
  const rawValue = String(value ?? '').trim();
  if (!rawValue) return '';
  if (hasProtocol(rawValue)) return rawValue;
  return `https://${rawValue}`;
};

export const buildLinkedinUrl = value => {
  const rawValue = String(value ?? '').trim();
  if (!rawValue) return '';
  if (hasProtocol(rawValue)) return rawValue;
  const normalizedValue = rawValue.replace(/^\/+/, '');
  if (normalizedValue.startsWith('in/') || normalizedValue.startsWith('company/')) {
    return `https://www.linkedin.com/${normalizedValue}`;
  }
  return `https://www.linkedin.com/in/${normalizedValue}`;
};

export const buildTwitterUrl = value => {
  const rawValue = String(value ?? '').trim();
  if (!rawValue) return '';
  if (hasProtocol(rawValue)) return rawValue;
  return `https://x.com/${stripAt(rawValue)}`;
};

export const buildYoutubeUrl = value => {
  const rawValue = String(value ?? '').trim();
  if (!rawValue) return '';
  if (hasProtocol(rawValue)) return rawValue;

  const normalizedValue = stripAt(rawValue).replace(/^\/+/, '');
  if (/^(?:(?:m\.|www\.)?youtube\.com|youtu\.be)\//i.test(normalizedValue)) {
    return normalizeExternalUrl(normalizedValue);
  }

  if (/^(?:channel|c|user)\//i.test(normalizedValue)) {
    return `https://www.youtube.com/${normalizedValue}`;
  }

  return `https://www.youtube.com/@${normalizedValue}`;
};

// Some records store a phone number in the telegram field instead of a
// username (copy/paste mistakes at intake). Detect that shape and build a
// phone-based deep link instead of a garbage https://t.me/+380... username.
const isPhoneLikeValue = value => {
  const digits = compactPhone(value).replace(/^\+/, '');
  return /^\d{7,15}$/.test(digits);
};

const isAndroidClient = () => (
  typeof navigator !== 'undefined' && /android/i.test(String(navigator.userAgent || ''))
);

const buildTelegramUrl = value => {
  const rawValue = String(value ?? '').trim();
  if (!rawValue) return '';
  if (hasProtocol(rawValue)) return rawValue;
  // Числовий Telegram ID зберігаємо міткою `id<число>`: голе число сплуталось
  // би з телефоном, а t.me за id не відкриває. Мітку знімаємо й ведемо в
  // застосунок Telegram за id. Перевірка йде до телефонної, бо цифри з мітки
  // пройшли б як номер.
  // Android-клієнт Telegram схеми `tg://user?id=` не знає (посилання там
  // просто нічого не відкривало) — йому потрібна `tg://openmessage?user_id=`;
  // iOS і десктоп відкривають `tg://user?id=`. В обох випадках Telegram
  // покаже людину, лише якщо вона вже відома цьому акаунту.
  const telegramIdMatch = rawValue.match(/^id(\d{5,15})$/i);
  if (telegramIdMatch) {
    return isAndroidClient()
      ? `tg://openmessage?user_id=${telegramIdMatch[1]}`
      : `tg://user?id=${telegramIdMatch[1]}`;
  }
  if (isPhoneLikeValue(rawValue)) return `https://t.me/+${compactPhone(rawValue).replace(/^\+/, '')}`;
  return `https://t.me/${stripAt(rawValue)}`;
};

// Посилання з контакту веде лише туди, куди веде контакт: веб, пошта,
// телефон, месенджери. Значення пише людина (а доповнення — будь-який
// редактор), і `javascript:` чи `data:` у полі «інше посилання» інакше
// виконувались би в адмінці від дотику. Решта схем — порожня адреса, і
// контакт показується текстом.
const SAFE_LINK_SCHEMES = new Set(['http', 'https', 'mailto', 'tel', 'sms', 'tg', 'viber', 'whatsapp']);

export const isSafeContactHref = href => {
  const value = String(href ?? '').trim();
  if (!value) return false;
  const scheme = value.match(/^([a-z][a-z\d+\-.]*):/i);
  return Boolean(scheme) && SAFE_LINK_SCHEMES.has(scheme[1].toLowerCase());
};

const withSafeHref = builder => value => {
  const href = builder(value);
  return isSafeContactHref(href) ? href : '';
};

const RAW_CONTACT_LINK_BUILDERS = {
  phone: value => `tel:${compactPhone(value)}`,
  email: value => `mailto:${String(value || '').trim()}`,
  telegram: buildTelegramUrl,
  whatsapp: value => `https://wa.me/${digitsOnlyPhone(value) || stripAt(value)}`,
  viber: value => `viber://chat?number=%2B${digitsOnlyPhone(value)}`,
  facebook: value => buildPlatformUrl(value, 'facebook.com'),
  instagram: value => buildPlatformUrl(value, 'instagram.com'),
  ameblo: value => buildPlatformUrl(value, 'ameblo.jp'),
  tiktok: value => buildPlatformUrl(value, 'www.tiktok.com', '@'),
  vk: value => buildPlatformUrl(value, 'vk.com'),
  linkedin: buildLinkedinUrl,
  youtube: buildYoutubeUrl,
  twitter: buildTwitterUrl,
  website: normalizeExternalUrl,
  otherLink: normalizeExternalUrl,
  // Номер у посиланні Telegram мусить іти з «+»: `t.me/380…` Telegram читає як
  // юзернейм і відкриває «такого користувача немає», а `t.me/+380…` — як номер.
  telegramFromPhone: value => `https://t.me/+${digitsOnlyPhone(value)}`,
  viberFromPhone: value => `viber://chat?number=%2B${digitsOnlyPhone(value)}`,
  whatsappFromPhone: value => `https://wa.me/${digitsOnlyPhone(value)}`,
};

export const CONTACT_LINK_BUILDERS = Object.fromEntries(
  Object.entries(RAW_CONTACT_LINK_BUILDERS).map(([key, builder]) => [key, withSafeHref(builder)]),
);

export const isHiddenTelegramValue = value => String(value ?? '').trim().startsWith('УК СМ');

// Поточне значення контакту — те саме, що й для будь-якого іншого поля:
// останній запис у полі. Резолвер сюди більше не передається: другого правила
// «яке значення показати» в застосунку немає, а параметр створював враження, що
// воно буває.
const valueList = value => {
  const current = getCurrentValue(value);
  if (Array.isArray(current)) return current;
  return current ? [current] : [];
};

export const getContactValues = (data, key) => {
  // «нема», «немає», «-» — це порожнє поле, а не контакт. Досі такий рядок
  // проходив як значення, і в анкеті стояло «LinkedIn: Нема» поруч зі
  // значком каналу, у який нема куди писати.
  const values = valueList(data?.[key])
    .map(value => (typeof value === 'string' ? value.trim() : value))
    .filter(value => value !== null && value !== undefined && !isEmptyPlaceholder(value));

  if (key === 'telegram') {
    return values.filter(value => !isHiddenTelegramValue(value));
  }

  return values;
};

export const getAvailableContactFields = data =>
  CONTACT_FIELDS.filter(key => getContactValues(data, key).length > 0);

export const getContactEntries = data =>
  CONTACT_FIELDS.flatMap(key =>
    getContactValues(data, key).map((value, index) => ({
      key,
      value,
      href: CONTACT_LINK_BUILDERS[key]?.(value) || '',
      index,
    }))
  );
