import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { formatOverlayEntryValue, getOverlayEntryStyle } from './renderTopBlock';

jest.mock('../config', () => ({ auth: { currentUser: null }, database: {}, storage: {} }));

/**
 * Доповнення у верхньому блоці стоять у тому самому форматі, що й значення
 * картки; відрізняє їх лише колір тексту: сторонні — жовтим, власні — мʼятним.
 */
describe('getOverlayEntryStyle', () => {
  it('стороння пропозиція — лише інший колір тексту, без плашки', () => {
    expect(getOverlayEntryStyle({ editorUserId: 'other', value: '+' }, 'me')).toEqual({ color: 'var(--km-proposal-foreign)' });
  });

  it('власна пропозиція — зелений колір', () => {
    expect(getOverlayEntryStyle({ editorUserId: 'me', value: '+' }, 'me')).toEqual({ color: 'var(--km-proposal-own)' });
  });

  it('стороннє видалення — червоний закреслений текст', () => {
    expect(getOverlayEntryStyle({ editorUserId: 'other', isDeleted: true }, 'me'))
      .toEqual({ color: 'var(--km-danger)', textDecoration: 'line-through' });
  });
});

describe('formatOverlayEntryValue', () => {
  const text = entry => {
    const { container } = render(<div>{formatOverlayEntryValue(entry)}</div>);
    return container.textContent;
  };

  it('дата народження — крапками і з віком, як у картці', () => {
    expect(text({ fieldName: 'birth', value: '1985-05-01' })).toMatch(/^01\.05\.1985 \d+р$/);
  });

  it('пологи, діти й кесарів — тими самими словами, що й рядок пологів', () => {
    expect(text({ fieldName: 'lastDelivery', value: '2024-03-01' })).toBe('01.03.2024 пологи');
    expect(text({ fieldName: 'ownKids', value: '2' })).toBe('всього 2');
    expect(text({ fieldName: 'csection', value: '-' })).toBe('кс -');
  });

  it('група крові й сімейний стан — текстом, без плашок картки, що перебили б колір', () => {
    expect(text({ fieldName: 'blood', value: '+' })).toBe('РК +');
    expect(formatOverlayEntryValue({ fieldName: 'blood', value: '+' })).toBe('РК +');
    expect(formatOverlayEntryValue({ fieldName: 'maritalStatus', value: 'no' })).toBe('Незаміжня');
  });

  it('контакт — як контакт картки, з посиланням', () => {
    render(<div>{formatOverlayEntryValue({ fieldName: 'telegram', value: 'id5103869132' })}</div>);
    expect(screen.getByRole('link', { name: /id5103869132/ })).toHaveAttribute('href', 'tg://user?id=5103869132');
  });
});
