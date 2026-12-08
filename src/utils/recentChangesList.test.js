import {
  buildRecentChanges,
  draftProposalToRecentCard,
  sortIdsByRecentChange,
} from './recentChangesList';

const draft = (cardId, overrides = {}) => ({
  id: `p-${cardId}`,
  operation: 'create',
  status: 'private',
  reservedCardId: cardId,
  createdBy: 'author-1',
  revision: 3,
  createdAt: 1000,
  updatedAt: 2000,
  data: { name: 'Анна', __internal: 'x' },
  ...overrides,
});

describe('recentChangesList', () => {
  it('turns an active draft into a card that keeps its draft address', () => {
    expect(draftProposalToRecentCard(draft('d1'))).toEqual({
      name: 'Анна',
      userId: 'd1',
      __profileMutationOperation: 'create',
      __profileMutationStatus: 'private',
      __profileMutationCreatedBy: 'author-1',
      __profileMutationRevision: 3,
      __profileMutationProposalId: 'p-d1',
    });
  });

  it('skips accepted, empty and non-create drafts', () => {
    expect(draftProposalToRecentCard(draft('d1', { status: 'accepted' }))).toBeNull();
    expect(draftProposalToRecentCard(draft('d1', { data: { name: '' } }))).toBeNull();
    expect(draftProposalToRecentCard(draft('d1', { operation: 'update' }))).toBeNull();
  });

  it('merges cards and drafts newest first, the card winning over its own draft', () => {
    const list = buildRecentChanges({
      cards: [
        { userId: 'c-old', lastAction: 500 },
        { userId: 'c-new', lastAction: 9000 },
        { userId: 'published', lastAction: 100 },
      ],
      drafts: [
        draft('d-edited', { updatedAt: 5000 }),
        draft('d-created', { updatedAt: undefined, createdAt: 7000 }),
        draft('published', { updatedAt: 8000 }),
      ],
    });
    expect(list.map(item => [item.card.userId, item.changedAt])).toEqual([
      ['c-new', 9000],
      ['d-created', 7000],
      ['d-edited', 5000],
      ['c-old', 500],
      ['published', 100],
    ]);
    expect(list.find(item => item.card.userId === 'published').card.__profileMutationOperation).toBeUndefined();
    // Час зміни — поруч із карткою, а не в ній.
    expect(Object.keys(list[0].card)).toEqual(['userId', 'lastAction']);
  });

  it('sorts ids by change time with a stable id tie-break', () => {
    const times = { a: 10, b: 30, c: 10, d: undefined };
    expect(sortIdsByRecentChange(['c', 'd', 'a', 'b'], id => times[id])).toEqual(['b', 'a', 'c', 'd']);
  });
});
