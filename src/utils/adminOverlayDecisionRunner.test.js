jest.mock('./multiAccountEdits', () => ({
  readOverlayRecord: (...args) => global.__readOverlayRecord(...args),
  splitOverlayReviewChange: (record, fieldName, value) => ({
    settledChange: record?.fields?.[fieldName]?.to === value ? record.fields[fieldName] : null,
  }),
}));
jest.mock('./profileOverlayReview', () => ({
  previewOverlayApproval: ({ record, fieldName }) => {
    if (!record) throw new Error('REVISION_CONFLICT');
    return record.fields[fieldName].to;
  },
}));
jest.mock('./profileProposalRepository', () => ({
  profileProposalService: { reviewDraft: (...args) => global.__reviewDraft(...args) },
}));

const {
  ADMIN_OVERLAY_DECISION_EVENT, previewOverlayDecisionValue, replayPendingOverlayDecisions, runOverlayDecision,
} = require('./adminOverlayDecisionRunner');
const { listOverlayDecisions, rememberOverlayDecision } = require('./adminOverlayPendingDecisions');

const RECORD = { fields: { name: { from: '', to: 'Lilit' } } };
const decision = {
  cardUserId: 'C1', fieldName: 'name', action: 'accept', signature: 's', editorUserId: 'insp',
  value: 'Lilit', acceptedValue: 'Lilit', expectedCurrent: RECORD,
};

let events;
const onEvent = event => events.push(event.detail);

beforeEach(() => {
  localStorage.clear();
  events = [];
  window.addEventListener(ADMIN_OVERLAY_DECISION_EVENT, onEvent);
  global.__readOverlayRecord = async () => RECORD;
  global.__reviewDraft = async () => ({ value: 'Lilit' });
});
afterEach(() => window.removeEventListener(ADMIN_OVERLAY_DECISION_EVENT, onEvent));

const store = () => ({ ...rememberOverlayDecision('admin', decision), decision });

it('показ «ОК» рахує значення поля без бази', () => {
  expect(previewOverlayDecisionValue(decision, null)).toBe('Lilit');
  expect(previewOverlayDecisionValue({ ...decision, expectedCurrent: undefined }, 'Old')).toBe('Old');
  expect(previewOverlayDecisionValue({ ...decision, action: 'discard' }, 'Old')).toBe('Old');
});

it('прийняте базою рішення знімається з пристрою і повідомляє форму', async () => {
  const calls = [];
  global.__reviewDraft = async args => { calls.push(args); return { value: 'Lilit' }; };
  const outcome = await runOverlayDecision('admin', store());
  expect(outcome.status).toBe('settled');
  expect(calls[0]).toMatchObject({ operation: 'update', action: 'accept', expectedCurrent: RECORD, cardUserId: 'C1' });
  expect(events.map(event => event.status)).toEqual(['settled']);
  expect(listOverlayDecisions('admin')).toEqual([]);
});

it('без звʼязку рішення лишається на пристрої', async () => {
  global.__reviewDraft = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }); };
  const outcome = await runOverlayDecision('admin', store());
  expect(outcome.status).toBe('pending');
  expect(events).toEqual([]);
  expect(listOverlayDecisions('admin')).toHaveLength(1);
});

it('остаточна відмова знімає рішення й повідомляє форму', async () => {
  global.__reviewDraft = async () => { throw Object.assign(new Error('REVISION_CONFLICT'), { code: 'REVISION_CONFLICT' }); };
  const outcome = await runOverlayDecision('admin', store());
  expect(outcome.status).toBe('failed');
  expect(events.map(event => event.status)).toEqual(['failed']);
  expect(listOverlayDecisions('admin')).toEqual([]);
});

it('досилання після перезавантаження бере свіжий шар редактора', async () => {
  const claimed = { ...RECORD, reviewClaim: { fieldName: 'name', value: 'Lilit' } };
  global.__readOverlayRecord = async () => claimed;
  const calls = [];
  global.__reviewDraft = async args => { calls.push(args); return { value: 'Lilit' }; };
  store();
  await replayPendingOverlayDecisions('admin');
  expect(calls[0].expectedCurrent).toBe(claimed);
  expect(listOverlayDecisions('admin')).toEqual([]);
});

it('досилання рішення, яке вже виконано, нічого не пише', async () => {
  global.__readOverlayRecord = async () => null;
  const calls = [];
  global.__reviewDraft = async args => { calls.push(args); return { value: 'Lilit' }; };
  store();
  await replayPendingOverlayDecisions('admin');
  expect(calls).toEqual([]);
  expect(events.map(event => event.status)).toEqual(['gone']);
  expect(listOverlayDecisions('admin')).toEqual([]);
});

it('те саме рішення не запускається двічі паралельно', async () => {
  let resolve;
  let count = 0;
  global.__reviewDraft = () => { count += 1; return new Promise(done => { resolve = done; }); };
  const item = store();
  const first = runOverlayDecision('admin', item);
  const second = runOverlayDecision('admin', item, { fresh: true });
  expect(second).toBe(first);
  await new Promise(done => setTimeout(done, 0));
  resolve({ value: 'Lilit' });
  await first;
  expect(count).toBe(1);
});
