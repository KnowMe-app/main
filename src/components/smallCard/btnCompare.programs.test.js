import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { btnCompare } from './btnCompare';
import { readProgramsFromDb, transferProgramsBetweenCards } from '../programs/programsRemote';

jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));
jest.mock('../config', () => ({
  auth: { currentUser: { uid: '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2' } },
  getAllUserPhotos: jest.fn(async () => []),
  photoComparisonKey: jest.fn(url => url),
  fetchPublicProfileComments: jest.fn(async () => ({})),
  fetchUserComment: jest.fn(async () => null),
  fetchInspectorNote: jest.fn(async () => null),
  fetchPregnancyHistory: jest.fn(async () => null),
  resolveOwnerMarkOwnerIds: jest.fn(async () => []),
  readOwnerMarksForCards: jest.fn(async () => ({})),
}));
jest.mock('../../utils/cache', () => ({ updateCachedUser: jest.fn() }));
jest.mock('../../utils/legacyImportCommentMigration', () => ({ copyPublicCommentsBetweenCards: jest.fn() }));
jest.mock('../programs/programsRemote', () => ({
  readProgramsFromDb: jest.fn(),
  transferProgramsBetweenCards: jest.fn(),
}));

const sm = (id, title) => ({ id, type: 'sm', location: title, payments: { final: { amount: 20000, currency: 'USD' } } });

const open = async (users) => {
  const usersRef = { current: users };
  const setUsers = jest.fn();
  const setCompare = jest.fn();
  render(btnCompare(0, users, setUsers, jest.fn(), setCompare, usersRef));
  fireEvent.click(screen.getByTitle('Порівняти'));
  await waitFor(() => expect(setCompare).toHaveBeenCalledTimes(2));
  render(setCompare.mock.calls[1][0]);
  return { usersRef, setUsers, setCompare };
};

beforeEach(() => jest.clearAllMocks());

it('показує програми рядком і переносить їх на другу картку', async () => {
  readProgramsFromDb.mockImplementation(async uid => (uid === 'A' ? { updatedAt: 1, items: { p1: sm('p1', 'Грузія') } } : null));
  transferProgramsBetweenCards.mockResolvedValue({ added: [sm('p1', 'Грузія')], at: 123 });
  const { usersRef } = await open({
    A: { userId: 'A', userRole: 'ag' },
    B: { userId: 'B', userRole: 'ag' },
  });

  expect(screen.getByText('Програми')).toBeTruthy();
  fireEvent.click(screen.getByTitle('Перенести 1 програм(и) в B'));

  await waitFor(() => expect(transferProgramsBetweenCards).toHaveBeenCalledWith({
    sourceUserId: 'A', targetUserId: 'B', advertise: true, sourceFallbackItems: undefined, targetFallbackItems: undefined,
  }));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Програми: перенесено 1 в B', expect.anything()));
  expect(usersRef.current.B.programsAt).toBe(123);
});

it('не ставить версію програм, коли анкета агенції в отримувача схована', async () => {
  readProgramsFromDb.mockImplementation(async uid => (uid === 'A' ? { updatedAt: 1, items: { p1: sm('p1', 'Грузія') } } : null));
  transferProgramsBetweenCards.mockResolvedValue({ added: [sm('p1', 'Грузія')], at: 123 });
  await open({
    A: { userId: 'A', userRole: 'ag' },
    B: { userId: 'B', userRole: ['ag', 'ip'], hiddenRoles: 'ag' },
  });
  fireEvent.click(screen.getByTitle('Перенести 1 програм(и) в B'));
  await waitFor(() => expect(transferProgramsBetweenCards).toHaveBeenCalledWith(expect.objectContaining({ advertise: false })));
});

it('однакові програми різницею не вважає', async () => {
  readProgramsFromDb.mockImplementation(async uid => ({ updatedAt: 1, items: { [`x${uid}`]: sm(`x${uid}`, 'Київ') } }));
  await open({ A: { userId: 'A', userRole: 'ag' }, B: { userId: 'B', userRole: 'ag' } });
  expect(screen.queryByText('Програми')).toBeNull();
});

it('у чернетку програми не пише', async () => {
  readProgramsFromDb.mockImplementation(async uid => (uid === 'A' ? { updatedAt: 1, items: { p1: sm('p1', 'Грузія') } } : null));
  await open({
    A: { userId: 'A', userRole: 'ag' },
    B: { userId: 'B', __profileMutationOperation: 'create', __profileMutationCreatedBy: 'someone' },
  });
  fireEvent.click(screen.getByTitle('Перенести 1 програм(и) в B'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('чернетка')));
  expect(transferProgramsBetweenCards).not.toHaveBeenCalled();
});
