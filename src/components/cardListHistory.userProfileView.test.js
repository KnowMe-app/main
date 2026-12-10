import { planCardUrlWrite, planUserProfileViewToggle, readUserProfileViewId } from './cardListHistory';

describe('«Як бачить користувач» — окрема сторінка історії', () => {
  it('відкриття кладе новий запис з тим самим userId', () => {
    expect(planUserProfileViewToggle({ search: '?userId=AA1', activeUserId: 'AA1', historyIdx: 3 }))
      .toEqual({ action: 'push', search: '?userId=AA1&profileView=user' });
  });

  it('адреса сторінки не змушує перечитувати картку', () => {
    expect(readUserProfileViewId('?userId=AA1&profileView=user')).toBe('AA1');
    expect(planCardUrlWrite({ activeUserId: 'AA1', currentUserIdInUrl: 'AA1', cardReturn: null, locationKey: 'k' }))
      .toEqual({ action: 'skip' });
  });

  it('закриття після дотику — крок назад, як «назад» телефона', () => {
    expect(planUserProfileViewToggle({ search: '?userId=AA1&profileView=user', activeUserId: 'AA1', historyIdx: 4 }))
      .toEqual({ action: 'back' });
  });

  it('відкрита з адреси (без історії) — параметр знімається заміною', () => {
    expect(planUserProfileViewToggle({ search: '?userId=AA1&profileView=user', activeUserId: 'AA1', historyIdx: 0 }))
      .toEqual({ action: 'replace', search: '?userId=AA1' });
  });

  it('параметр чужої картки не відкриває «Мій профіль» для поточної', () => {
    expect(readUserProfileViewId('?userId=AA1')).toBe('');
    expect(planUserProfileViewToggle({ search: '?userId=BB2&profileView=user', activeUserId: 'AA1' }).action).toBe('push');
  });
});
