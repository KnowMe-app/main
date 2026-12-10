import { planAgencyProgramsPublication } from './programsPublication';

describe('публікація лише програм агенції', () => {
  it('неопублікована картка СМ + агенції: публікується агенція, СМ схована', () => {
    expect(planAgencyProgramsPublication({ card: { role: 'sm, ag' } }))
      .toEqual({ role: ['sm', 'ag'], publish: true, publishAudience: null, hiddenRoles: 'sm' });
    expect(planAgencyProgramsPublication({ card: { role: ['ed', 'ag'] }, hiddenRoles: 'ip' }))
      .toEqual({ role: ['ed', 'ip', 'ag'], publish: true, publishAudience: null, hiddenRoles: 'ed,ip' });
  });

  it('неопублікована картка лише агенції публікується без схованих ролей', () => {
    expect(planAgencyProgramsPublication({ card: { role: 'ag' } }))
      .toEqual({ role: 'ag', publish: true, publishAudience: null, hiddenRoles: '' });
  });

  it('опублікована картка зі схованою агенцією відкриває лише агенцію', () => {
    expect(planAgencyProgramsPublication({ card: { role: 'sm', feedDate: '2026-12-01' }, hiddenRoles: 'ag,ed' }))
      .toEqual({ role: ['sm', 'ed', 'ag'], hiddenRoles: 'ed' });
  });

  it('видима агенція в стрічці — нічого не пише', () => {
    expect(planAgencyProgramsPublication({ card: { role: ['sm', 'ag'], feedDate: '2026-12-01' }, hiddenRoles: 'sm' })).toBeNull();
  });

  it('картку відкрито лише вподобаним — не публікує', () => {
    expect(planAgencyProgramsPublication({ card: { role: 'ag', feedDate: false, audience: 'liked' } }))
      .toEqual({ blocked: 'liked' });
  });
});

it('без картки не публікує, а ролі анкети теж ховає', () => {
  expect(planAgencyProgramsPublication({ card: null, hiddenRoles: 'ag' })).toEqual({ blocked: 'no-card' });
  expect(planAgencyProgramsPublication({ card: { role: 'ag' }, profile: { userRole: ['ed', 'ag'], role: 'ip' } }))
    .toEqual({ role: ['ed', 'ip', 'ag'], publish: true, publishAudience: null, hiddenRoles: 'ed,ip' });
});
