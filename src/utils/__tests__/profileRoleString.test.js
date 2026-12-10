import { normalizeStoredRoleValue, splitProfileRoleValue } from '../profileRole';
import { listProfileRoles } from '../matchingPeerVisibility';
import { deriveRole } from '../profileFieldDerive';
import { buildMatchingCardProjection } from '../matchingCardIndex';
import { mergeProfileNodes } from '../profileNodeMerge';
import { hasVisibleProgramsOwnerRole } from '../donorPrograms';

// Старий запис кількох ролей одним рядком (`'sm, ag'`) — та сама пара ролей,
// що й масив: дія не губиться, а збереження кладе масив.
describe('ролі рядком через кому', () => {
  it('розбирає рядок, масив і обʼєкт однаково', () => {
    expect(splitProfileRoleValue('sm, ag')).toEqual(['sm', 'ag']);
    expect(splitProfileRoleValue(['sm', 'ag'])).toEqual(['sm', 'ag']);
    expect(splitProfileRoleValue({ 0: 'sm', 1: 'ag' })).toEqual(['sm', 'ag']);
    expect(splitProfileRoleValue('ag')).toEqual(['ag']);
    expect(splitProfileRoleValue('')).toEqual([]);
  });

  it('нормалізує для запису лише рядок із кількома ролями', () => {
    expect(normalizeStoredRoleValue('sm, ag')).toEqual(['sm', 'ag']);
    expect(normalizeStoredRoleValue('SM,AG,sm')).toEqual(['sm', 'ag']);
    expect(normalizeStoredRoleValue('ag')).toBe('ag');
    expect(normalizeStoredRoleValue(['ed', 'ag'])).toEqual(['ed', 'ag']);
    expect(normalizeStoredRoleValue('ag,')).toBe('ag');
    expect(normalizeStoredRoleValue(undefined)).toBeUndefined();
  });

  it('картка з рядком має обидві ролі, і програми агенції видно', () => {
    const card = { role: 'sm, ag' };
    expect(listProfileRoles(card)).toEqual(['sm', 'ag']);
    expect(hasVisibleProgramsOwnerRole(card)).toBe(true);
  });

  it('збереження перебудовує картку з масивом ролей', () => {
    expect(deriveRole({ role: 'sm, ag' }).value).toEqual(['sm', 'ag']);
    expect(buildMatchingCardProjection('AA1', { role: 'sm, ag' }).role).toEqual(['sm', 'ag']);
    expect(buildMatchingCardProjection('AA1', { role: 'sm, ag', hiddenRoles: 'sm' }).role).toBe('ag');
  });

  it('анкета з вузлів приходить у застосунок з масивом ролей', () => {
    const merged = mergeProfileNodes({ userId: 'AA1', card: { name: 'N', role: 'sm, ag' }, details: { userRole: 'ag' } });
    expect(merged.role).toEqual(['sm', 'ag']);
    expect(merged.userRole).toBe('ag');
  });
});
