import { getOverlayEntryStyle } from './renderTopBlock';

jest.mock('../config', () => ({ auth: { currentUser: null }, database: {}, storage: {} }));

/**
 * Пропозиції сторонніх редакторів у верхньому блоці мають окрему плашку, щоб
 * адмін бачив, що дані внесені не ним і їх ще треба прийняти у формі картки.
 */
describe('getOverlayEntryStyle', () => {
  it('стороння пропозиція — плашка з фоном', () => {
    const style = getOverlayEntryStyle({ editorUserId: 'other', value: '+' }, 'me');
    expect(style.backgroundColor).toBe('#fff1d6');
    expect(style.borderLeft).toContain('#e08a00');
  });

  it('стороннє видалення — червона закреслена плашка', () => {
    const style = getOverlayEntryStyle({ editorUserId: 'other', isDeleted: true }, 'me');
    expect(style.textDecoration).toBe('line-through');
    expect(style.backgroundColor).toBe('#ffe3e3');
  });

  it('власна пропозиція лишається звичайним зеленим рядком без фону', () => {
    const style = getOverlayEntryStyle({ editorUserId: 'me', value: '+' }, 'me');
    expect(style.color).toBe('#2e7d32');
    expect(style.backgroundColor).toBeUndefined();
  });
});
