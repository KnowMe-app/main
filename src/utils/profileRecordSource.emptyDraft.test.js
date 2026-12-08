import { saveDraftProfileRecord } from './profileRecordSource';
import { profileProposalService } from 'utils/profileProposalRepository';

const ADMIN = '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2';
const AUTHOR = 'author-uid';

jest.mock('components/config', () => ({
  auth: { currentUser: { uid: '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2' } },
  fetchProfileDraftById: jest.fn(),
  fetchUserById: jest.fn(),
  setOwnerGetInTouch: jest.fn(),
  setOwnerStimulationSchedule: jest.fn(),
  setOwnerWriter: jest.fn(),
}));

jest.mock('utils/profileProposalRepository', () => ({
  profileProposalService: { getDraft: jest.fn(), saveDraft: jest.fn(), deleteDraft: jest.fn() },
}));

/**
 * Адмін стер останнє значення чужої чернетки — чернетка видаляється, а не
 * лишається порожнім записом у базі. Поки щось лишилось — звичайний запис.
 */
const current = data => ({ operation: 'create', cardId: 'AA1', createdBy: AUTHOR, revision: 3, status: 'pendingReview', data });
const submitted = extra => ({ userId: 'AA1', __profileMutationCreatedBy: AUTHOR, __profileMutationRevision: 3, ...extra });

beforeEach(() => {
  profileProposalService.saveDraft.mockImplementation(async draft => ({ ...draft, revision: 4 }));
  profileProposalService.deleteDraft.mockResolvedValue(true);
});

it('порожня після правки адміна чужа чернетка видаляється', async () => {
  profileProposalService.getDraft.mockResolvedValue(current({ userId: 'AA1', telegram: 'id51' }));
  const result = await saveDraftProfileRecord({
    submitted: submitted({}), deletedKeys: ['telegram'], actorUid: ADMIN,
  });
  expect(result).toEqual({ cardId: 'AA1', deleted: true });
  expect(profileProposalService.deleteDraft).toHaveBeenCalledWith(
    { operation: 'create', cardId: 'AA1', createdBy: AUTHOR },
    { expected: expect.objectContaining({ revision: 3 }) },
  );
  expect(profileProposalService.saveDraft).not.toHaveBeenCalled();
});

it('поки в чернетці лишилось значення — звичайне збереження', async () => {
  profileProposalService.getDraft.mockResolvedValue(current({ userId: 'AA1', telegram: 'id51', name: 'Оля' }));
  const result = await saveDraftProfileRecord({
    submitted: submitted({ name: 'Оля' }), deletedKeys: ['telegram'], actorUid: ADMIN,
  });
  expect(result.deleted).toBeUndefined();
  expect(profileProposalService.deleteDraft).not.toHaveBeenCalled();
  expect(profileProposalService.saveDraft).toHaveBeenCalled();
});
