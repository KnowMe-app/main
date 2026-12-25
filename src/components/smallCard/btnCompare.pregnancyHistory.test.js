import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { btnCompare } from './btnCompare';
import { auth, fetchPregnancyHistory, transferPregnancyHistoryBetweenCards } from '../config';

const mockAdmin = '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2';
const mockInspector = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';

jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));
jest.mock('../config', () => ({
  auth: { currentUser: {} },
  getAllUserPhotos: jest.fn(),
  photoComparisonKey: jest.fn(),
  fetchPublicProfileComments: jest.fn(),
  fetchUserComment: jest.fn(),
  fetchInspectorNote: jest.fn(),
  fetchPregnancyHistory: jest.fn(),
  resolveOwnerMarkOwnerIds: jest.fn(),
  readOwnerMarksForCards: jest.fn(),
  transferPregnancyHistoryBetweenCards: jest.fn(),
}));
jest.mock('../../utils/cache', () => ({ updateCachedUser: jest.fn() }));
jest.mock('../../utils/legacyImportCommentMigration', () => ({ copyPublicCommentsBetweenCards: jest.fn() }));
jest.mock('../programs/programsRemote', () => ({ readProgramsFromDb: jest.fn(), transferProgramsBetweenCards: jest.fn() }));

const HISTORY = { cycles: { c01: { kind: 'own', title: 'Програма 1', events: { e01: { type: 'transfer' } } } } };
const USERS = { A: { userId: 'A' }, B: { userId: 'B' } };

const open = async () => {
  const setCompare = jest.fn();
  render(btnCompare(0, USERS, jest.fn(), jest.fn(), setCompare, { current: USERS }));
  fireEvent.click(screen.getByTitle('Порівняти'));
  await waitFor(() => expect(setCompare).toHaveBeenCalledTimes(2));
  render(setCompare.mock.calls[1][0]);
};

beforeEach(() => {
  auth.currentUser.uid = mockAdmin;
  fetchPregnancyHistory.mockImplementation(async id => (id === 'A' ? HISTORY : null));
});

it('повний адмін переносить історію вагітностей з дубля', async () => {
  transferPregnancyHistoryBetweenCards.mockResolvedValue({ moved: 1, cleared: true });
  await open();
  expect(screen.getByText('Історія вагітностей')).toBeTruthy();
  fireEvent.click(screen.getByTitle('Перенести історію вагітностей в B і зняти з A'));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Історія вагітностей: перенесена в B, знята з A', expect.anything()));
  expect(transferPregnancyHistoryBetweenCards).toHaveBeenCalledWith({ sourceCardId: 'A', targetCardId: 'B' });
});

it('інспектор бачить рядок, але не переносить', async () => {
  auth.currentUser.uid = mockInspector;
  await open();
  expect(screen.getByText('Програма 1 · подій: 1')).toBeTruthy();
  expect(screen.queryByText('→ перенести й зняти тут')).toBeNull();
});

it('без історії рядка немає, збій читання названо', async () => {
  fetchPregnancyHistory.mockResolvedValue(null);
  await open();
  expect(screen.queryByText('Історія вагітностей')).toBeNull();
  fetchPregnancyHistory.mockRejectedValue(new Error('denied'));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  document.body.innerHTML = '';
  await open();
  expect(screen.getByText('Історію вагітностей не прочитано')).toBeTruthy();
});
