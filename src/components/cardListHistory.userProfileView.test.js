import { cardUrlSearchFor, planCardUrlWrite, planUserProfileViewToggle, readUserProfileViewId } from './cardListHistory';

describe('«Як бачить користувач» — окрема сторінка історії', () => {
  it('відкриття кладе новий запис з тим самим userId', () => {
    expect(planUserProfileViewToggle({ search: '?userId=AA1', activeUserId: 'AA1' }))
      .toEqual({ action: 'push', search: '?userId=AA1&profileView=user' });
  });

  it('адреса сторінки не змушує перечитувати картку', () => {
    expect(readUserProfileViewId('?userId=AA1&profileView=user')).toBe('AA1');
    expect(planCardUrlWrite({ activeUserId: 'AA1', currentUserIdInUrl: 'AA1', cardReturn: null, locationKey: 'k' }))
      .toEqual({ action: 'skip' });
  });

  it('закриття сторінки, відкритої кнопкою, — крок назад, як «назад» телефона', () => {
    expect(planUserProfileViewToggle({ search: '?userId=AA1&profileView=user', activeUserId: 'AA1', openedByButton: true }))
      .toEqual({ action: 'back' });
  });

  it('відкрита з адреси (без свого запису) — параметр знімається заміною', () => {
    expect(planUserProfileViewToggle({ search: '?userId=AA1&profileView=user', activeUserId: 'AA1' }))
      .toEqual({ action: 'replace', search: '?userId=AA1' });
  });

  it('параметр чужої картки не відкриває «Мій профіль» для поточної', () => {
    expect(readUserProfileViewId('?userId=AA1')).toBe('');
    expect(planUserProfileViewToggle({ search: '?userId=BB2&profileView=user', activeUserId: 'AA1' }).action).toBe('push');
  });

  it('перехід на іншу картку знімає «Мій профіль» попередньої', () => {
    expect(cardUrlSearchFor('?userId=AA1&profileView=user', 'BB2')).toBe('?userId=BB2');
    expect(cardUrlSearchFor('?search=x', 'BB2')).toBe('?search=x&userId=BB2');
    expect(cardUrlSearchFor('?userId=BB2&profileView=user', 'BB2')).toBe('?userId=BB2&profileView=user');
  });
});
