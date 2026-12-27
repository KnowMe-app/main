import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { INSPECTOR_NOTE_AUTHOR_UID } from 'utils/inspectorNotes';
import { auth, fetchInspectorNote } from '../config';
import { TopBlock } from './renderTopBlock';

const mockNote = {
  text: [
    '01.03.2026 | https://t.me/c/1/11 | delivery | «31 липня народила» | at=2026-07-31',
    '02.03.2026 | https://t.me/c/1/12 | city | «я з Одеси»',
    '03.03.2026 | https://t.me/c/1/13 | city | «Одеса, центр»',
  ].join('\n'),
  updatedAt: 1,
};
jest.mock('../config', () => ({
  auth: { currentUser: { uid: '' } },
  database: {},
  storage: {},
  getAllUserPhotos: async () => [],
  getUserStorageAvatarPhotoFiles: async () => [],
  fetchUserById: async () => null,
  fetchAllCommentsByCardId: async () => [],
  fetchInspectorNote: jest.fn(),
  fetchUserComment: async () => null,
  fetchPublicProfileCommentsStrict: async () => ({}),
}));

const entry = (value, editorUserId = INSPECTOR_NOTE_AUTHOR_UID) => [{ value, editorUserId }];
const block = props => render(<TopBlock userData={{ userId: 'CARD1', name: 'Оксана' }} isFromListOfUsers {...props} />);

const sourceTitle = fieldName => new RegExp(`^${fieldName}:.*першоджерело`);

describe('першоджерело значення бота', () => {
  beforeEach(() => {
    auth.currentUser = { uid: INSPECTOR_NOTE_AUTHOR_UID };
    fetchInspectorNote.mockImplementation(async () => mockNote);
    window.open = jest.fn();
  });

  it('одне повідомлення Telegram відкривається одразу', async () => {
    block({ overlayFieldAdditions: { lastDelivery: entry('2026-07-31') } });
    fireEvent.click(await screen.findByTitle(sourceTitle('lastDelivery')));
    expect(window.open).toHaveBeenCalledWith('https://t.me/c/1/11', '_blank', expect.any(String));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('кілька джерел — вікно з цитатами й посиланнями; без рядка — уся нотатка', async () => {
    block({ overlayFieldAdditions: { region: entry('Одеська'), blood: entry('4+') } });
    fireEvent.click(await screen.findByTitle(sourceTitle('region')));
    expect(screen.getByRole('dialog')).toHaveTextContent('«я з Одеси»');
    expect(screen.getAllByText('Відкрити в Telegram')[1]).toHaveAttribute('href', 'https://t.me/c/1/13');
    fireEvent.click(screen.getByText('Закрити'));
    fireEvent.click(screen.getByTitle(sourceTitle('blood')));
    expect(screen.getByRole('dialog')).toHaveTextContent('Окремого рядка про це значення немає');
  });

  it('на чернетці бота натискаються її власні значення', async () => {
    block({
      userData: {
        userId: 'CARD1', name: 'Оксана', region: 'Одеська',
        __profileMutationOperation: 'create', __profileMutationCreatedBy: INSPECTOR_NOTE_AUTHOR_UID,
      },
    });
    const values = await screen.findAllByTitle('Відкрити першоджерело');
    expect(values.map(item => item.textContent)).toEqual(expect.arrayContaining(['Оксана']));
    expect(values.length).toBeGreaterThan(1);
  });

  it('чужа пропозиція, контакт і не-адмін джерела не мають', async () => {
    const overlayFieldAdditions = { ownKids: entry('2', 'other'), phone: entry('380501112233') };
    const { unmount } = block({ overlayFieldAdditions });
    await screen.findByText(/я з Одеси/);
    expect(screen.queryByTitle(/першоджерело/)).toBeNull();
    unmount();
    auth.currentUser = { uid: 'someone' };
    block({ overlayFieldAdditions: { ownKids: entry('2') } });
    await screen.findByText('всього 2');
    expect(screen.queryByTitle(/першоджерело/)).toBeNull();
  });
});
