import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  readOwnerMarksForCards,
  resolveOwnerMarkOwnerIds,
  saveComparisonField,
  transferOwnerMarksBetweenCards,
  updateProfileRole,
} from '../config';
import { btnCompare } from './btnCompare';

jest.mock('../config', () => ({
  auth: { currentUser: { uid: '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2' } },
  getAllUserPhotos: jest.fn(async () => []),
  photoComparisonKey: jest.fn(url => url),
  copyProfilePhotosBetweenCards: jest.fn(async () => []),
  fetchPublicProfileComments: jest.fn(async () => ({})),
  fetchUserComment: jest.fn(async () => null),
  readOwnerMarksForCards: jest.fn(async () => ({})),
  resolveOwnerMarkOwnerIds: jest.fn(async () => ['3LiD7JGCJTSJoVMU7fdR1ZrcIZH2']),
  transferOwnerMarksBetweenCards: jest.fn(async () => ({ moved: [], cleared: 0 })),
  saveComparisonField: jest.fn(),
  saveMyCardComment: jest.fn(),
  updateProfileRole: jest.fn(async () => undefined),
}));
jest.mock('../../utils/cache', () => ({ updateCachedUser: jest.fn() }));
jest.mock('../../utils/legacyImportCommentMigration', () => ({ copyPublicCommentsBetweenCards: jest.fn() }));

const ADMIN = '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2';
const INSPECTOR = 'inspector-uid';

const open = async (canonical, draft) => {
  const users = { AA: { userId: 'AA', ...canonical }, DR: { userId: 'DR', ...draft } };
  const usersRef = { current: users };
  const setCompare = jest.fn();
  render(btnCompare(0, users, jest.fn(), jest.fn(), setCompare, usersRef));
  fireEvent.click(screen.getByTitle('Порівняти'));
  await waitFor(() => expect(setCompare).toHaveBeenCalledTimes(2));
  render(setCompare.mock.calls[1][0]);
  return { setCompare };
};

const draftOf = fields => ({
  __profileMutationOperation: 'create',
  __profileMutationCreatedBy: INSPECTOR,
  ...fields,
});

beforeEach(() => {
  jest.clearAllMocks();
  resolveOwnerMarkOwnerIds.mockResolvedValue([ADMIN]);
  readOwnerMarksForCards.mockResolvedValue({});
});

it('показує нотатку автора чернетки й переносить її в готову анкету', async () => {
  readOwnerMarksForCards.mockResolvedValue({
    [INSPECTOR]: { DR: { comments: { text: '[чернетка-аналіз] збіг перевірити', updatedAt: 1 } } },
  });
  await open({}, draftOf({}));

  expect(readOwnerMarksForCards).toHaveBeenCalledWith(['AA', 'DR'], [ADMIN, INSPECTOR]);
  expect(screen.getByText(`Позначки: ${INSPECTOR} (автор чернетки)`)).toBeTruthy();
  fireEvent.click(screen.getByText('→ перенести й зняти тут'));
  await waitFor(() => expect(transferOwnerMarksBetweenCards).toHaveBeenCalledWith({
    sourceCardId: 'DR', targetCardId: 'AA', ownerIds: [ADMIN, INSPECTOR],
  }));
});

it('переносить роль з чернетки через updateProfileRole, а не як поле вузла', async () => {
  await open({}, draftOf({ userRole: 'ip' }));
  fireEvent.click(screen.getByText('ip'));
  await waitFor(() => expect(updateProfileRole).toHaveBeenCalledWith('AA', ['ip']));
  expect(saveComparisonField).not.toHaveBeenCalled();
});

it('не пише поля анкети за id чернетки', async () => {
  await open({ city: 'Київ' }, draftOf({}));
  fireEvent.click(screen.getByText('Київ'));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(saveComparisonField).not.toHaveBeenCalled();
});

it('показує всі поля анкети, ховає лише технічні ключі кешу', async () => {
  await open(
    { profession: 'лікарка', eyeColor: 'карі', street: 'Шевченка', cachedAt: 179, cacheVersion: 8 },
    draftOf({ accessLevel: 'x' }),
  );
  expect(screen.getByText('profession')).toBeTruthy();
  expect(screen.getByText('eyeColor')).toBeTruthy();
  expect(screen.getByText('street')).toBeTruthy();
  expect(screen.queryByText('cachedAt')).toBeNull();
  expect(screen.queryByText('cacheVersion')).toBeNull();
  // Права доступу видно, але з дубля вони не переносяться.
  expect(screen.getByText('accessLevel').getAttribute('title')).toBe('Це поле порівняння не переносить');
  fireEvent.click(screen.getByText('x'));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(saveComparisonField).not.toHaveBeenCalled();
});
