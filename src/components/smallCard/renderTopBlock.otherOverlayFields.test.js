import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { TopBlock } from './renderTopBlock';

jest.mock('../config', () => ({
  auth: { currentUser: { uid: 'me' } },
  database: {},
  storage: {},
  getAllUserPhotos: async () => [],
  getUserStorageAvatarPhotoFiles: async () => [],
  fetchUserById: async () => null,
  fetchAllCommentsByCardId: async () => [],
  fetchInspectorNote: async () => null,
  fetchUserComment: async () => null,
  fetchPublicProfileCommentsStrict: async () => ({}),
}));

const overlay = {
  profession: [{ value: 'лікарка', editorUserId: 'other', isDeleted: false }],
  ownKids: [{ value: '2', editorUserId: 'other', isDeleted: false }],
};

const renderBlock = props => render(
  <TopBlock userData={{ userId: 'CARD1', name: 'Оксана' }} isFromListOfUsers overlayFieldAdditions={overlay} {...props} />,
);

describe('доповнення полів без власного рядка в блоці', () => {
  it('черга бачить їх із назвою поля й кольором пропозиції', async () => {
    renderBlock({ describeOtherOverlayField: name => (name === 'profession' ? 'Професія' : name) });
    expect(await screen.findByText('Професія:')).toBeInTheDocument();
    expect(screen.getByText('лікарка')).toHaveStyle({ color: '#ffe27a' });
    // Поле з власним рядком удруге не повторюється.
    expect(screen.getAllByText('всього 2')).toHaveLength(1);
  });

  it('показує чинне значення й те, що прибирає заміна', async () => {
    renderBlock({
      userData: { userId: 'CARD1', city: 'Київ' },
      overlayFieldAdditions: {
        city: [{ value: 'Львів', editorUserId: 'other' }],
        phone: [{ value: '380501112233', previousValue: '380501110000', editorUserId: 'other' }],
      },
      describeOtherOverlayField: name => name,
    });
    expect(await screen.findByText('Київ')).toBeInTheDocument();
    expect(screen.getByText('Львів')).toBeInTheDocument();
    expect(screen.getByText('380501110000').tagName).toBe('S');
  });

  it('чернетка вся стоїть кольором пропозиції, а доповнення до неї підкреслене', async () => {
    const data = { userId: 'CARD1', name: 'Оксана', maritalStatus: 'Yes', blood: '4+' };
    const { rerender } = renderBlock({
      userData: { ...data, __profileMutationOperation: 'create', __profileMutationCreatedBy: 'other' },
    });
    expect(await screen.findByText('Оксана')).toHaveStyle({ color: '#ffe27a' });
    // Плашка групи крові мала б власний чорний колір; тут це текст, що успадковує колір блоку.
    const bio = screen.getByText(/РК 4\+/).closest('[data-draft-values]');
    expect(bio).toHaveStyle({ color: '#ffe27a' });
    expect(screen.getByText('всього 2').style.borderBottom).toContain('dotted');
    rerender(<TopBlock userData={data} isFromListOfUsers overlayFieldAdditions={{}} />);
    expect(screen.getByText('Оксана')).not.toHaveStyle({ color: '#ffe27a' });
  });

  it('звичайна картка лишається без них', async () => {
    renderBlock();
    expect(await screen.findByText('всього 2')).toBeInTheDocument();
    expect(screen.queryByText('лікарка')).toBeNull();
  });
});
