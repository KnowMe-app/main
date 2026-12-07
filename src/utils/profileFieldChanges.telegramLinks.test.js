import { applyOverlayToCard, isTelegramMessageLink } from './profileFieldChanges';

/**
 * Лінк на повідомлення групи — довідка, а не контакт: прийнятий, він стає на
 * початок масиву `telegram`, і видимим (останнім) лишається нік чи id<N>.
 */
it('розпізнає лише лінки на повідомлення групи', () => {
  expect(isTelegramMessageLink('https://t.me/c/1502983792/832')).toBe(true);
  expect(isTelegramMessageLink('https://t.me/someone')).toBe(false);
  expect(isTelegramMessageLink('id5103869132')).toBe(false);
});

it('прийнятий лінк іде на початок, звичайне значення — в кінець', () => {
  const card = { telegram: ['УК СМ Оля 02.09.24', '@olya'] };
  const merged = applyOverlayToCard(card, {
    telegram: { added: ['https://t.me/c/1502983792/832', 'id5103869132', 'https://t.me/c/1502983792/854'] },
  });
  expect(merged.telegram).toEqual([
    'https://t.me/c/1502983792/832',
    'https://t.me/c/1502983792/854',
    'УК СМ Оля 02.09.24',
    '@olya',
    'id5103869132',
  ]);
});

it('в інших полях порядок не змінюється', () => {
  const merged = applyOverlayToCard({ otherLink: ['a'] }, { otherLink: { added: ['https://t.me/c/1/2'] } });
  expect(merged.otherLink).toEqual(['a', 'https://t.me/c/1/2']);
});
