import {
  ADMIN_OVERLAY_PENDING_MAX_AGE_MS,
  buildOverlayDecisionKey,
  clearAdminOverlayPending,
  forgetOverlayDecision,
  getOverlayDecisionsVersion,
  listOverlayDecisions,
  rememberOverlayDecision,
} from './adminOverlayPendingDecisions';

const decision = (overrides = {}) => ({
  cardUserId: 'C1',
  fieldName: 'name',
  action: 'accept',
  signature: 'Lilit::insp::0::',
  editorUserId: 'insp',
  value: 'Lilit',
  acceptedValue: 'Lilit',
  ...overrides,
});

beforeEach(() => localStorage.clear());

it('кладе рішення на пристрій і знімає лише своє', () => {
  const first = rememberOverlayDecision('admin', decision());
  expect(first.key).toBe(buildOverlayDecisionKey(decision()));
  expect(listOverlayDecisions('admin', 'C1').map(item => item.decision.value)).toEqual(['Lilit']);

  // Друге натискання на той самий рядок заміняє перше.
  const second = rememberOverlayDecision('admin', decision({ acceptedValue: 'Lilit2' }));
  expect(listOverlayDecisions('admin')).toHaveLength(1);
  forgetOverlayDecision('admin', first.key, first.at);
  expect(listOverlayDecisions('admin')).toHaveLength(1);
  forgetOverlayDecision('admin', second.key, second.at);
  expect(listOverlayDecisions('admin')).toHaveLength(0);
});

it('розділяє картки й читачів', () => {
  rememberOverlayDecision('admin', decision());
  rememberOverlayDecision('admin', decision({ cardUserId: 'C2' }));
  expect(listOverlayDecisions('admin', 'C2').map(item => item.decision.cardUserId)).toEqual(['C2']);
  expect(listOverlayDecisions('other')).toEqual([]);
});

it('не приймає неповне рішення й відкидає застаріле', () => {
  expect(rememberOverlayDecision('admin', decision({ editorUserId: '' }))).toBeNull();
  expect(rememberOverlayDecision('admin', decision({ action: 'other' }))).toBeNull();
  const stored = rememberOverlayDecision('admin', decision());
  const raw = JSON.parse(localStorage.getItem('km.adminOverlayPending.v1:admin'));
  raw[stored.key].at = Date.now() - ADMIN_OVERLAY_PENDING_MAX_AGE_MS - 1;
  localStorage.setItem('km.adminOverlayPending.v1:admin', JSON.stringify(raw));
  expect(listOverlayDecisions('admin')).toEqual([]);
});

it('вихід з акаунта стирає все й повідомляє підписників', () => {
  rememberOverlayDecision('admin', decision());
  const before = getOverlayDecisionsVersion();
  clearAdminOverlayPending();
  expect(listOverlayDecisions('admin')).toEqual([]);
  expect(getOverlayDecisionsVersion()).toBeGreaterThan(before);
});
