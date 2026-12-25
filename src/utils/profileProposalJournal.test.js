import { push, ref, update } from 'firebase/database';

import { appendProfileProposalJournal } from './profileProposalJournal';

jest.mock('firebase/database', () => ({
  push: jest.fn(), ref: jest.fn(), update: jest.fn(),
}));

afterEach(() => jest.clearAllMocks());

it.each(['create', 'update'])('journals %s events in the proposal history', async operation => {
  const target = { key: 'card' };
  ref.mockReturnValue(target);
  push.mockReturnValue({ key: 'event' });
  const entry = { action: 'edit', fieldName: 'name', change: { from: 'Before', to: 'After' } };

  await appendProfileProposalJournal({}, operation, 'card', [entry]);

  expect(ref).toHaveBeenCalledTimes(1);
  expect(ref).toHaveBeenCalledWith({}, `multiData/profileProposals/live/history/${operation}/card`);
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith(target, {
    event: { ...entry, operation, cardId: 'card' },
  });
});
