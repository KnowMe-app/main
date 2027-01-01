import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fetchInspectorNote, readOwnerMarksForCards, resolveOwnerMarkOwnerIds, transferInspectorNoteBetweenCards, transferOwnerMarksBetweenCards } from '../config';
import { useCardSideDataVersion } from '../../utils/cardSideDataEvents';
import { btnCompare } from './btnCompare';

jest.mock('../config', () => ({
  auth: { currentUser: { uid: '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2' } },
  getAllUserPhotos: jest.fn(),
  photoComparisonKey: url => url,
  fetchPublicProfileComments: jest.fn(),
  fetchUserComment: jest.fn(),
  fetchInspectorNote: jest.fn(),
  readOwnerMarksForCards: jest.fn(),
  resolveOwnerMarkOwnerIds: jest.fn(),
  transferInspectorNoteBetweenCards: jest.fn(),
  transferOwnerMarksBetweenCards: jest.fn(),
}));
jest.mock('../../utils/cache', () => ({ updateCachedUser: jest.fn() }));

const ADMIN = '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2';
const Card = ({ id }) => <span data-testid={id}>{useCardSideDataVersion(id)}</span>;

const open = async onReactionsMoved => {
  const users = { AA: { userId: 'AA' }, BB: { userId: 'BB', getInTouch: '2027-02-02' } };
  const usersRef = { current: users };
  const setCompare = jest.fn();
  render(<>
    {['AA', 'BB', 'CC'].map(id => <Card key={id} id={id} />)}
    {btnCompare(0, users, jest.fn(), jest.fn(), setCompare, usersRef, {}, '⇆', undefined, onReactionsMoved)}
  </>);
  fireEvent.click(screen.getByTitle('Порівняти'));
  await waitFor(() => expect(setCompare).toHaveBeenCalledTimes(2));
  render(setCompare.mock.calls[1][0]);
  return usersRef;
};

beforeEach(() => {
  resolveOwnerMarkOwnerIds.mockResolvedValue([ADMIN]);
  readOwnerMarksForCards.mockResolvedValue({});
  fetchInspectorNote.mockResolvedValue(null);
});

it('перенесена нотатка інспектора перемальовує обидві картки, а не інші', async () => {
  fetchInspectorNote.mockImplementation(async id => (id === 'BB' ? { text: 'аналіз' } : null));
  transferInspectorNoteBetweenCards.mockResolvedValue({ moved: true, cleared: true });
  await open();
  fireEvent.click(screen.getByText('→ перенести й зняти тут'));
  await waitFor(() => expect(screen.getByTestId('AA').textContent).toBe('1'));
  expect(screen.getByTestId('BB').textContent).toBe('1');
  expect(screen.getByTestId('CC').textContent).toBe('0');
});

it('перенесені позначки одразу стоять на отримувачі й зняті з дубля', async () => {
  const marks = { comments: { text: 'нотатка', updatedAt: 1 }, favorites: 5, getInTouch: '2027-02-02' };
  readOwnerMarksForCards.mockResolvedValue({ [ADMIN]: { BB: marks } });
  transferOwnerMarksBetweenCards.mockImplementation(async () => {
    readOwnerMarksForCards.mockResolvedValue({ [ADMIN]: { AA: marks } });
    return { moved: [], cleared: 3 };
  });
  const comments = {};
  const listen = event => { comments[event.detail.cardId] = event.detail.text; };
  window.addEventListener('comments:updated', listen);
  const onReactionsMoved = jest.fn();
  const usersRef = await open(onReactionsMoved);
  fireEvent.click(screen.getByText('→ перенести й зняти тут'));
  await waitFor(() => expect(screen.getByTestId('AA').textContent).toBe('1'));
  window.removeEventListener('comments:updated', listen);

  expect(comments).toEqual({ AA: 'нотатка', BB: '' });
  expect(usersRef.current.AA.getInTouch).toBe('2027-02-02');
  expect(usersRef.current.BB.getInTouch).toBe('');
  expect(onReactionsMoved).toHaveBeenCalledWith({
    AA: { favorites: 5, dislikes: undefined }, BB: { favorites: undefined, dislikes: undefined },
  });
});
