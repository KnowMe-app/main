import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  readOwnerMarksForCards,
  resolveOwnerMarkOwnerIds,
  saveComparisonField,
  transferOwnerMarksBetweenCards,
  updateProfileRole,
} from '../config';
import { saveDraftProfileFields } from '../../utils/profileRecordSource';
import { loadCardProposals, transferProposalsBetweenCards } from '../../utils/cardProposalsTransfer';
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

jest.mock('../../utils/profileRecordSource', () => ({
  ...jest.requireActual('../../utils/profileRecordSource'),
  saveDraftProfileFields: jest.fn(),
}));
jest.mock('../../utils/cardProposalsTransfer', () => ({
  ...jest.requireActual('../../utils/cardProposalsTransfer'),
  loadCardProposals: jest.fn(async () => ({})),
  transferProposalsBetweenCards: jest.fn(async () => ({ moved: 1, cleared: 1 })),
}));

const ADMIN = '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2';
const INSPECTOR = 'vtDxkDMjCwYuTDqTUnZsO29bpQr1';

const open = async (canonical, draft) => {
  const users = { AA: { userId: 'AA', ...canonical }, DR: { userId: 'DR', ...draft } };
  const usersRef = { current: users };
  const setCompare = jest.fn();
  render(btnCompare(0, users, jest.fn(), jest.fn(), setCompare, usersRef));
  fireEvent.click(screen.getByTitle('Порівняти'));
  await waitFor(() => expect(setCompare).toHaveBeenCalledTimes(2));
  render(setCompare.mock.calls[1][0]);
  return { setCompare, usersRef };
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

const saveOver = stored => saveDraftProfileFields.mockImplementation(async ({ fields }) => ({
  revision: 8, data: { ...stored, ...fields(stored) },
}));

it('поле готової анкети пише в саму чернетку поверх її свіжих даних, а не у вузли', async () => {
  saveOver({ phone: '380500000002' });
  const { usersRef } = await open({ phone: '380500000001', city: 'Київ' }, draftOf({ __profileMutationRevision: 7 }));

  fireEvent.click(screen.getByText('380500000001'));
  await waitFor(() => expect(usersRef.current.DR.phone).toEqual(['380500000001', '380500000002']));
  expect(usersRef.current.DR.__profileMutationRevision).toBe(8);

  fireEvent.click(screen.getByText('Київ'));
  await waitFor(() => expect(usersRef.current.DR.city).toBe('Київ'));
  expect(saveComparisonField).not.toHaveBeenCalled();
});

it('роль у чернетку лягає обома ключами, без проєкції стрічки', async () => {
  saveOver({});
  const { usersRef } = await open({ userRole: 'sm' }, draftOf({}));
  fireEvent.click(screen.getByText('sm'));
  await waitFor(() => expect(usersRef.current.DR).toMatchObject({ userRole: 'sm', role: 'sm' }));
  expect(updateProfileRole).not.toHaveBeenCalled();
});

it('попереджає, коли перенесене побачить автор-користувач', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  await open({ city: 'Київ' }, { ...draftOf({}), __profileMutationCreatedBy: 'ordinary-user' });
  fireEvent.click(screen.getByText('Київ'));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(saveDraftProfileFields).not.toHaveBeenCalled();
  confirm.mockRestore();
});

it('показує доповнення обох карток, яких у самій картці ще немає, і переносить їх', async () => {
  loadCardProposals.mockImplementation(async cardId => (cardId === 'AA' ? {
    [INSPECTOR]: { fields: { height: { added: ['168'] }, weight: { added: ['80', '100'] } } },
  } : {}));
  await open({ weight: '100' }, draftOf({}));
  const cell = screen.getByTitle('Перенести доповнення в DR і зняти з AA');
  expect(cell.textContent).toBe('height: 168\nweight: 80→ перенести й зняти тут');
  fireEvent.click(cell);
  await waitFor(() => expect(transferProposalsBetweenCards).toHaveBeenCalledWith(expect.objectContaining({
    sourceCardId: 'AA', targetCard: expect.objectContaining({ userId: 'DR' }), actorUid: ADMIN,
  })));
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
