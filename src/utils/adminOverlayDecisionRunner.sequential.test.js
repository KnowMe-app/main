/**
 * Кілька швидких «×» / «ОК» поспіль про той самий шар редактора.
 *
 * Кожне рішення переписує запис шару (ревізія, залишок поля), а база приймає
 * запис лише проти поточного запису (`replaceOverlayIfUnchanged`). Рішення
 * несли знімок з відкриття картки, тож друге й третє падали конфліктом
 * «Анкету або пропозицію вже змінено». Тепер кожне пишеться проти свіжого шару.
 */
jest.mock('./multiAccountEdits', () => {
  const actual = jest.requireActual('./multiAccountEdits');
  return {
    splitOverlayReviewChange: actual.splitOverlayReviewChange,
    getCanonicalCard: async () => null,
    readOverlayRecord: async () => global.__db.record,
  };
});
jest.mock('./profileOverlayReview', () => ({ previewOverlayApproval: () => null }));
jest.mock('./profileProposalRepository', () => ({
  profileProposalService: { reviewDraft: (...args) => global.__reviewDraft(...args) },
}));

const { areProposalValuesEqual } = require('./profileProposals');
const { runOverlayDecision } = require('./adminOverlayDecisionRunner');
const { listOverlayDecisions, rememberOverlayDecision } = require('./adminOverlayPendingDecisions');

const LOADED = {
  fields: { phone: { added: ['111', '222', '333'] }, city: { from: '', to: 'Kyiv' } },
  proposal: { revision: 1 },
};

beforeEach(() => {
  localStorage.clear();
  global.__db = { record: JSON.parse(JSON.stringify(LOADED)) };
  // Як база: запис лише проти поточного шару; рішення знімає значення й
  // піднімає ревізію.
  global.__reviewDraft = async ({ expectedCurrent, fieldName, value }) => {
    const current = global.__db.record;
    if (!areProposalValuesEqual(expectedCurrent, current)) {
      throw Object.assign(new Error('REVISION_CONFLICT'), { code: 'REVISION_CONFLICT' });
    }
    const fields = { ...current.fields };
    const change = fields[fieldName];
    if (change.added) {
      const rest = change.added.filter(item => item !== value);
      if (rest.length) fields[fieldName] = { added: rest };
      else delete fields[fieldName];
    } else delete fields[fieldName];
    global.__db.record = { fields, proposal: { revision: current.proposal.revision + 1 } };
    return { value: null };
  };
});

const decide = (fieldName, value, action = 'discard') => {
  const decision = {
    cardUserId: 'C1', fieldName, value, action, signature: `${fieldName}:${value}`,
    editorUserId: 'insp', expectedCurrent: LOADED,
  };
  return runOverlayDecision('admin', { ...rememberOverlayDecision('admin', decision), decision });
};

it('три швидкі рішення поспіль про той самий шар проходять усі', async () => {
  const outcomes = await Promise.all([
    decide('phone', '111'),
    decide('phone', '222'),
    decide('city', 'Kyiv', 'accept'),
  ]);
  expect(outcomes.map(outcome => outcome.status)).toEqual(['settled', 'settled', 'settled']);
  expect(global.__db.record.fields).toEqual({ phone: { added: ['333'] } });
  expect(listOverlayDecisions('admin')).toEqual([]);
});
