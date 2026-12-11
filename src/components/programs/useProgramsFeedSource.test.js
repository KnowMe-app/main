import { act, renderHook, waitFor } from '@testing-library/react';
import { useProgramsFeedSource } from './useProgramsFeedSource';

jest.mock('../../utils/publishedFeedIndex', () => ({
  readPublishedFeedIndex: jest.fn(),
}));
jest.mock('../../utils/programsStore', () => {
  const actual = jest.requireActual('../../utils/programsStore');
  return { ...actual, ensureProgramsForCards: jest.fn(() => Promise.resolve()) };
});

const { readPublishedFeedIndex } = jest.requireMock('../../utils/publishedFeedIndex');

describe('useProgramsFeedSource', () => {
  it('картку, якої нема, не просить по колу', async () => {
    readPublishedFeedIndex.mockResolvedValue({ entries: new Map([
      ['agGone', { roles: ['ag'], date: '2026-12-10', programsAt: 0 }],
      ['agWith', { roles: ['ag'], date: '2026-12-09', programsAt: 5 }],
    ]) });
    const hydrateCards = jest.fn(async ids => (ids.includes('agWith') ? { agWith: { userId: 'agWith', role: 'ag' } } : {}));
    renderHook(() => useProgramsFeedSource({ enabled: true, hydrateCards }));
    await waitFor(() => expect(hydrateCards).toHaveBeenCalledWith(['agGone']));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(hydrateCards.mock.calls.filter(([ids]) => ids.includes('agGone'))).toHaveLength(1);
  });
});
