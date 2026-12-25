import { push, set } from 'firebase/database';

jest.mock('firebase/database', () => ({ ref: jest.fn(), push: jest.fn(), set: jest.fn() }));

const base = { cardId: 'card', editorUserId: 'author', actorUid: 'admin', at: 5 };
const load = storage => {
  let mod;
  const previous = process.env.REACT_APP_PROFILE_PROPOSAL_STORAGE;
  process.env.REACT_APP_PROFILE_PROPOSAL_STORAGE = storage;
  jest.isolateModules(() => { mod = require('./proposalDecisions'); });
  process.env.REACT_APP_PROFILE_PROPOSAL_STORAGE = previous;
  return mod;
};

describe('журнал рішень', () => {
  const { buildProposalDecision } = load('unified');

  it('чернетка: опубліковано й повернуто, без вмісту анкети', () => {
    expect(buildProposalDecision({ ...base, operation: 'create', action: 'accept', value: 'x' }))
      .toEqual({ ...base, operation: 'create', action: 'publish' });
    expect(buildProposalDecision({ ...base, operation: 'create', action: 'reject' }).action).toBe('return');
  });

  it('доповнення: поле, значення, виправлене адміном і те, що замінювали', () => {
    expect(buildProposalDecision({
      ...base, operation: 'update', action: 'accept', fieldName: 'phone', value: ' 1 ', acceptedValue: '2', replacement: { from: '0', to: '1' },
    })).toEqual({ ...base, operation: 'update', action: 'accept', fieldName: 'phone', value: '1', acceptedValue: '2', from: '0' });
    // «discard» — та сама відмова з рядка попередньої версії.
    expect(buildProposalDecision({ ...base, operation: 'update', action: 'discard', fieldName: 'phone', value: '1', acceptedValue: '1' }))
      .toEqual({ ...base, operation: 'update', action: 'reject', fieldName: 'phone', value: '1' });
  });

  it('неповне рішення не пишеться', () => {
    expect(buildProposalDecision({ ...base, operation: 'update', action: 'accept' })).toBeNull();
    expect(buildProposalDecision({ ...base, actorUid: '', operation: 'create', action: 'accept' })).toBeNull();
    expect(buildProposalDecision({ ...base, operation: 'other', action: 'accept' })).toBeNull();
  });

  it('збій журналу не кидає, а старе сховище його не має', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const input = { ...base, operation: 'create', action: 'accept' };
    const unified = load('unified');
    const db = require('firebase/database');
    [push, db.push].forEach(mock => mock.mockReturnValue({ key: 'k' }));
    [set, db.set].forEach(mock => mock.mockRejectedValue(new Error('denied')));
    await expect(unified.recordProposalDecision({}, input)).resolves.toBe(false);
    await expect(load('legacy').recordProposalDecision({}, input)).resolves.toBe(false);
    warn.mockRestore();
  });
});
