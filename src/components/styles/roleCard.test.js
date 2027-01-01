import { getAdminRoleColor, roleCard } from './index';
import { ROLE_STRIPE_COLORS } from '../matchingRoleColors';

describe('roleCard', () => {
  it('смужка — колір ролі, той самий, що в матчингу, і для сурмам теж', () => {
    Object.entries(ROLE_STRIPE_COLORS).forEach(([role, color]) => {
      expect(roleCard(role).backgroundImage).toContain(color);
    });
    expect(getAdminRoleColor('pp')).toBe('#8e24aa');
  });

  it('роль з історією версій бере поточну', () => {
    expect(getAdminRoleColor(['ed', 'sm'])).toBe(ROLE_STRIPE_COLORS.sm);
  });

  it('без ролі картка нейтральна й щоразу однакова', () => {
    expect(roleCard()).toEqual(roleCard(undefined));
    expect(roleCard().backgroundImage).toContain('var(--km-border)');
    expect(roleCard('невідома')).toEqual(roleCard());
  });
});
