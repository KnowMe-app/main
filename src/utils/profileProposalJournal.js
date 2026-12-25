import { push, ref, update } from 'firebase/database';

import { profileProposalPaths } from './profileProposalStoragePaths';

export const appendProfileProposalJournal = async (database, operation, cardId, entries) => {
  const root = operation === 'create' ? profileProposalPaths.createHistory : profileProposalPaths.updateHistory;
  const journal = ref(database, `${root}/${cardId}`);
  const changes = Object.fromEntries(entries.flatMap(entry => {
    const key = push(journal).key;
    if (!key) return [];
    return [[key, { ...entry, operation, cardId }]];
  }));
  if (Object.keys(changes).length) await update(journal, changes);
};
