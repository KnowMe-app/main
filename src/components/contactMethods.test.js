import {
  CONTACT_FIELDS,
  CONTACT_LINK_BUILDERS,
  isSafeContactHref,
  getAvailableContactFields,
  getContactEntries,
} from './contactMethods';

describe('contactMethods', () => {
  it('builds a Telegram app link from an id<number> label, not a phone link', () => {
    expect(CONTACT_LINK_BUILDERS.telegram('id928529981')).toBe('tg://user?id=928529981');
    expect(getContactEntries({ telegram: 'id928529981' }))
      .toEqual([expect.objectContaining({ key: 'telegram', href: 'tg://user?id=928529981' })]);
    // Мітка першою версією, нік останньою: показується нік.
    expect(getContactEntries({ telegram: ['id928529981', 'Anna_FlyArt'] }))
      .toEqual([expect.objectContaining({ value: 'Anna_FlyArt', href: 'https://t.me/Anna_FlyArt' })]);
  });

  it('filters internal УК СМ telegram values', () => {
    expect(getContactEntries({ telegram: ['УК СМ internal', '@public'] }))
      .toEqual(expect.arrayContaining([expect.objectContaining({ key: 'telegram', value: '@public' })]));
    expect(getContactEntries({ telegram: ['УК СМ internal'] })).toEqual([]);
  });

  it('builds actionable links for core contact methods', () => {
    const entries = getContactEntries({
      phone: '380 50 111 22 33',
      email: 'mail@example.com',
      telegram: '@agency',
      whatsapp: '+380501112233',
      viber: '+380501112233',
      website: 'example.com',
    });

    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'phone', href: 'tel:380501112233' }),
      expect.objectContaining({ key: 'email', href: 'mailto:mail@example.com' }),
      expect.objectContaining({ key: 'telegram', href: 'https://t.me/agency' }),
      expect.objectContaining({ key: 'whatsapp', href: 'https://wa.me/380501112233' }),
      expect.objectContaining({ key: 'viber', href: 'viber://chat?number=%2B380501112233' }),
      expect.objectContaining({ key: 'website', href: 'https://example.com' }),
    ]));
  });

  it('builds YouTube channel links without converting them to handles', () => {
    expect(getContactEntries({ youtube: 'channel/UC4LwxzuzRqwSpa1A64eziDQ' })).toEqual([
      expect.objectContaining({
        key: 'youtube',
        href: 'https://www.youtube.com/channel/UC4LwxzuzRqwSpa1A64eziDQ',
      }),
    ]);
  });

  it('preserves scheme-less YouTube URLs instead of treating the domain as a handle', () => {
    expect(getContactEntries({ youtube: 'www.youtube.com/channel/UC4LwxzuzRqwSpa1A64eziDQ' })).toEqual([
      expect.objectContaining({
        key: 'youtube',
        href: 'https://www.youtube.com/channel/UC4LwxzuzRqwSpa1A64eziDQ',
      }),
    ]);
  });

  it('keeps all previously supported social and link contacts', () => {
    const user = {
      facebook: 'fb-page',
      tiktok: 'creator',
      linkedin: 'in/person',
      youtube: 'channel',
      twitter: '@handle',
      otherLink: 'other.example',
    };

    expect(CONTACT_FIELDS).toEqual(expect.arrayContaining([
      'facebook', 'tiktok', 'linkedin', 'youtube', 'twitter', 'otherLink',
    ]));
    expect(getAvailableContactFields(user)).toEqual(expect.arrayContaining([
      'facebook', 'tiktok', 'linkedin', 'youtube', 'twitter', 'otherLink',
    ]));
    expect(getContactEntries(user).map(entry => entry.href)).toEqual(expect.arrayContaining([
      'https://facebook.com/fb-page',
      'https://www.tiktok.com/@creator',
      'https://www.linkedin.com/in/person',
      'https://www.youtube.com/@channel',
      'https://x.com/handle',
      'https://other.example',
    ]));
  });
});

// `t.me/380…` Telegram читає як юзернейм; номер — лише з «+».
it('builds a Telegram deep link from a phone with a leading plus', () => {
  expect(CONTACT_LINK_BUILDERS.telegramFromPhone('380 50 111 22 33')).toBe('https://t.me/+380501112233');
  expect(CONTACT_LINK_BUILDERS.telegramFromPhone('+380501112233')).toBe('https://t.me/+380501112233');
});

/* eslint-disable no-script-url */
describe('безпечні схеми посилань контактів', () => {
  it('javascript: і data: не стають посиланням', () => {
    expect(CONTACT_LINK_BUILDERS.otherLink('javascript:alert(1)')).toBe('');
    expect(CONTACT_LINK_BUILDERS.telegram('data:text/html,<b>x</b>')).toBe('');
    expect(isSafeContactHref('JavaScript:alert(1)')).toBe(false);
  });

  it('звичайні контакти лишаються посиланнями', () => {
    expect(CONTACT_LINK_BUILDERS.telegram('id5103869132')).toBe('tg://user?id=5103869132');
    expect(CONTACT_LINK_BUILDERS.otherLink('https://example.com')).toBe('https://example.com');
    expect(CONTACT_LINK_BUILDERS.phone('+380 67 000')).toMatch(/^tel:/);
  });
});
/* eslint-enable no-script-url */

describe('Telegram ID на Android', () => {
  const originalUserAgent = navigator.userAgent;
  afterEach(() => {
    Object.defineProperty(window.navigator, 'userAgent', { value: originalUserAgent, configurable: true });
  });

  it('веде на openmessage, бо Android не знає tg://user?id=', () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36',
      configurable: true,
    });
    expect(CONTACT_LINK_BUILDERS.telegram('id5103869132')).toBe('tg://openmessage?user_id=5103869132');
  });
});
