import React from 'react';
import '@testing-library/jest-dom';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('./config', () => ({
  fetchMatchingCardsByIds: jest.fn(async () => ({ cards: {}, missingIds: [] })),
  fetchUsersByIds: jest.fn(async () => ({})),
  auth: { currentUser: null }, database: {}, storage: {},
}));

// Черга відповідає за те, які дані доїжджають до картки; саму картку
// перевіряють тести `smallCard`.
jest.mock('./UsersList', () => ({
  cardActionButtonStyle: {},
  UserCard: ({ userData, overlayFieldAdditions, describeOtherOverlayField, setUsers }) => (
    <div data-testid="user-card" data-operation={userData.__profileMutationOperation || ''}>
      <span>{[userData.name, userData.surname].join(' ')}</span>
      {Object.entries(overlayFieldAdditions).map(([field, rows]) => (
        <p key={field}>{describeOtherOverlayField(field)}: {rows.map(row => row.value).join(', ')}</p>
      ))}
      <button type="button" onClick={() => setUsers(prev => ({
        ...prev, [userData.userId]: { ...userData, name: 'Змінене' },
      }))}>правка</button>
    </div>
  ),
}));

jest.mock('utils/profileProposalRepository', () => ({
  profileProposalService: { getDraft: jest.fn(), reviewDraft: jest.fn() },
}));

jest.mock('utils/multiAccountEdits', () => ({
  ...jest.requireActual('utils/multiAccountEdits'),
  readPendingOverlayCard: jest.fn(),
}));

jest.mock('./flowOwnersRemote', () => ({ listNodeKeys: jest.fn() }));
jest.mock('firebase/database', () => ({ ...jest.requireActual('firebase/database'), get: jest.fn(), ref: jest.fn() }));

const { get, ref } = require('firebase/database');
const { listNodeKeys } = require('./flowOwnersRemote');
const { readPendingOverlayCard } = require('utils/multiAccountEdits');
const { profileProposalService: { getDraft, reviewDraft } } = require('utils/profileProposalRepository');
const { default: toast } = require('react-hot-toast');
const { fetchMatchingCardsByIds, fetchUsersByIds } = require('./config');
const { getOverlayEntrySignature, listOverlayDecisions, forgetOverlayDecision, rememberOverlayDecision } = require('utils/adminOverlayPendingDecisions');
const { rememberPendingCardSave, settlePendingCardSave } = require('utils/adminCardPendingSaves');
const config = require('./config');
const { ProposalReviewQueue } = require('./AddNewProfileOverlayReview');
const { PROPOSAL_QUEUE_TTL_MS, resetProposalReviewQueue } = require('./proposalReviewQueueLoader');
const { profileProposalPaths } = require('utils/profileProposalStoragePaths');

// База за чергою: ключі вузлів, час правок і самі записи — окремими читаннями.
const ADMIN_UID = require('utils/accessLevel').ADMIN_UIDS[0];
let drafts;
let overlays;
const setDrafts = value => { drafts = value; };
const setOverlays = value => { overlays = value; };

const LAYER = {
  cardUserId: 'CARD1',
  editorUserId: 'editorA',
  updatedAt: 1764000000000,
  fields: { phone: { added: ['380501112233'] } },
};

const QUEUE_ENTRY = {
  cardUserId: 'CARD1',
  editorIds: ['editorA'],
  fieldNames: ['phone'],
  updatedAt: 1764000000000,
  overlaysByEditor: { editorA: LAYER },
  recordsByEditor: { editorA: LAYER },
};

const CREATE = {
  id: 'create-1', operation: 'create', status: 'pendingReview', reservedCardId: 'DRAFT1',
  createdBy: 'authorA', revision: 3, updatedAt: 1764000000001,
  data: { name: 'Лада', surname: 'Коваль', city: 'Київ' },
};

describe('ProposalReviewQueue', () => {
  beforeEach(() => {
    // CRA вмикає `resetMocks`, тож реалізації з фабрики `jest.mock` не
    // доживають до тесту — кожен мок ставиться тут заново.
    jest.clearAllMocks();
    resetProposalReviewQueue();
    ref.mockImplementation((db, path) => path);
    listNodeKeys.mockImplementation(async path => {
      if (path === profileProposalPaths.update) return overlays.map(entry => entry.cardUserId);
      if (path === profileProposalPaths.create) return [...new Set(drafts.map(draft => draft.createdBy))];
      return drafts.filter(draft => path.endsWith(`/${draft.createdBy}`)).map(draft => draft.reservedCardId);
    });
    get.mockImplementation(async path => {
      const isAdminTargets = path === `${profileProposalPaths.byEditor}/${ADMIN_UID}`;
      const [field, cardId] = String(path).split('/').reverse();
      const draft = String(path).startsWith(`${profileProposalPaths.create}/`)
        && drafts.find(item => item.reservedCardId === cardId);
      const value = isAdminTargets
        ? Object.fromEntries(overlays.map(entry => [entry.cardUserId, entry.updatedAt]))
        : (draft && draft[field]) || null;
      return { exists: () => value !== null, val: () => value };
    });
    readPendingOverlayCard.mockImplementation(async id => overlays.find(entry => entry.cardUserId === id) || null);
    getDraft.mockImplementation(async ({ cardId }) => drafts.find(draft => draft.reservedCardId === cardId) || null);
    setOverlays([QUEUE_ENTRY]);
    setDrafts([]);
    reviewDraft.mockResolvedValue({ value: '380501112233', remainingOverlay: null });
    fetchUsersByIds.mockResolvedValue({
      CARD1: { userId: 'CARD1', name: 'Оксана', surname: 'Коваленко', phone: ['380671111122'] },
    });
    fetchMatchingCardsByIds.mockResolvedValue({
      cards: { CARD1: { userId: 'CARD1', name: 'Оксана', surname: 'Коваленко' } },
      missingIds: [],
    });
  });

  it('shows the full card with its pending values and leaves per-field decisions to the opened card', async () => {
    const onOpenCard = jest.fn();
    render(<ProposalReviewQueue onOpenCard={onOpenCard} />);

    const card = await screen.findByTestId('user-card');
    expect(card).toHaveTextContent('Оксана Коваленко');
    expect(card).toHaveTextContent('380501112233');
    expect(fetchUsersByIds).toHaveBeenCalledWith(['CARD1'], { skipCache: true });
    expect(screen.queryByRole('button', { name: 'Прийняти' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Видалити' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Відкрити' }));
    expect(onOpenCard).toHaveBeenCalledWith('CARD1');
  });

  it('keeps an edit made on the queue card on screen', async () => {
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'правка' }));
    expect(screen.getByTestId('user-card')).toHaveTextContent('Змінене');
  });

  it('does not hide a proposed value the card already holds, since accepting all submits it too', async () => {
    fetchUsersByIds.mockResolvedValue({ CARD1: { userId: 'CARD1', phone: '380501112233' } });
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    expect(await screen.findByTestId('user-card')).toHaveTextContent('380501112233');
  });

  it('still names the proposed values when the profile cannot be read', async () => {
    fetchUsersByIds.mockResolvedValue({});
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    expect(await screen.findByText(/Не вдалося прочитати анкету/)).toBeInTheDocument();
    expect(screen.getByText(/380501112233/)).toBeInTheDocument();
    expect(screen.getByText('Оксана Коваленко')).toBeInTheDocument();
  });

  const manyCards = count => Array.from({ length: count }, (_, index) => ({
    ...QUEUE_ENTRY, cardUserId: `C${String(index).padStart(2, '0')}`, updatedAt: 1000 - index,
  }));
  const readIds = () => readPendingOverlayCard.mock.calls.map(([id]) => id);

  it('reads ten newest records, then the next ten, and takes a visited page from memory', async () => {
    setOverlays(manyCards(25).reverse());
    fetchUsersByIds.mockImplementation(async ids => Object.fromEntries(ids.map(id => [id, { userId: id, name: id }])));
    const onPageChange = jest.fn();
    const queue = page => <ProposalReviewQueue onOpenCard={jest.fn()} onPageChange={onPageChange} page={page} />;
    const { rerender } = render(queue(1));
    await waitFor(() => expect(screen.getAllByTestId('user-card')).toHaveLength(10));
    const firstTen = manyCards(10).map(entry => entry.cardUserId);
    expect(readIds()).toEqual(firstTen);
    expect(fetchUsersByIds).toHaveBeenCalledWith(firstTen, { skipCache: true });
    expect(screen.getByText('25')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Наступна сторінка' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    rerender(queue(2));
    await screen.findByText('C10');
    expect(readIds()).toHaveLength(20);

    rerender(queue(1));
    await screen.findByText('C00');
    expect(readIds()).toHaveLength(20);
    expect(fetchUsersByIds).toHaveBeenCalledTimes(2);
  });

  it('rereads only the opened card on return, and everything after «Оновити» or the time limit', async () => {
    setOverlays(manyCards(12));
    const view = render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Відкрити' }))[3]);
    view.unmount();
    readPendingOverlayCard.mockClear();
    listNodeKeys.mockClear();

    const { unmount } = render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(10));
    expect(readIds()).toEqual(['C03']);
    expect(listNodeKeys).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Оновити' }));
    await waitFor(() => expect(readIds()).toHaveLength(11));
    unmount();
    readPendingOverlayCard.mockClear();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + PROPOSAL_QUEUE_TTL_MS + 1000);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    await waitFor(() => expect(readIds()).toHaveLength(10));
    clock.mockRestore();
  });

  describe('returning from the form before its background writes land', () => {
    const TWO_PHONES = { ...LAYER, fields: { phone: { added: ['380501112233', '380509998877'] } } };
    const decide = (action, value) => rememberOverlayDecision(ADMIN_UID, {
      cardUserId: 'CARD1', fieldName: 'phone', editorUserId: 'editorA', action, value, expectedCurrent: TWO_PHONES,
      ...(action === 'accept' && { acceptedValue: value }),
      signature: getOverlayEntrySignature({ value, editorUserId: 'editorA', isDeleted: false }),
    });
    const setLayer = layer => setOverlays([{ ...QUEUE_ENTRY, overlaysByEditor: { editorA: layer }, recordsByEditor: { editorA: layer } }]);
    const settle = ({ key, at }) => act(async () => { forgetOverlayDecision(ADMIN_UID, key, at); });

    beforeEach(() => { config.auth.currentUser = { uid: ADMIN_UID }; setLayer(TWO_PHONES); });
    afterEach(() => { config.auth.currentUser = null; localStorage.clear(); });

    it('hides a rejected value at once and rereads the card when the rejection is stored', async () => {
      const item = decide('discard', '380501112233');
      render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
      const card = await screen.findByTestId('user-card');
      expect(card).not.toHaveTextContent('380501112233');
      expect(card).toHaveTextContent('380509998877');
      expect(screen.getByRole('button', { name: 'Прийняти все' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Відкрити' })).toBeEnabled();

      readPendingOverlayCard.mockClear();
      setLayer({ ...LAYER, fields: { phone: { added: ['380509998877'] } } });
      await settle(item);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Прийняти все' })).toBeEnabled());
      expect(readIds()).toEqual(['CARD1']);
      expect(listOverlayDecisions(ADMIN_UID)).toEqual([]);
      expect(screen.getByTestId('user-card')).not.toHaveTextContent('380501112233');
    });

    it('drops a fully decided card, and brings the value back when the base refuses', async () => {
      const items = ['380501112233', '380509998877'].map(value => decide('discard', value));
      render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
      expect(await screen.findByText('Пропозицій на розгляд немає.')).toBeInTheDocument();
      await settle(items[0]);
      await settle(items[1]);
      expect(await screen.findByTestId('user-card')).toHaveTextContent('380501112233');
    });

    it('rereads a card whose write lands while another screen is open', async () => {
      const item = decide('discard', '380501112233');
      const view = render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
      await screen.findByTestId('user-card');
      view.unmount();
      await settle(item);
      readPendingOverlayCard.mockClear();
      render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
      await screen.findByTestId('user-card');
      expect(readIds()).toEqual(['CARD1']);
    });

    it('shows profile fields as the admin left them until the save lands, then rereads', async () => {
      const at = rememberPendingCardSave(ADMIN_UID, {
        syncedState: { userId: 'CARD1', name: 'Нове', surname: '' }, removeKeys: ['surname'],
      });
      render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
      const card = await screen.findByTestId('user-card');
      expect(card).toHaveTextContent('Нове');
      expect(card).not.toHaveTextContent('Коваленко');
      fetchUsersByIds.mockResolvedValue({ CARD1: { userId: 'CARD1', name: 'Збережене' } });
      await act(async () => { settlePendingCardSave(ADMIN_UID, 'CARD1', at); });
      expect(await screen.findByText(/Збережене/)).toBeInTheDocument();
    });
  });

  it('after a decision drops that card and tops the page up without rereading the rest', async () => {
    setOverlays(manyCards(12));
    reviewDraft.mockImplementation(async ({ cardUserId }) => {
      setOverlays(overlays.filter(entry => entry.cardUserId !== cardUserId));
      return { remainingOverlay: null };
    });
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    const accept = await screen.findAllByRole('button', { name: 'Прийняти все' });
    readPendingOverlayCard.mockClear();
    listNodeKeys.mockClear();
    fireEvent.click(accept[0]);

    expect(await screen.findByText('11')).toBeInTheDocument();
    expect(readIds()).toEqual(['C00', 'C10']);
    expect(listNodeKeys).not.toHaveBeenCalled();
    expect(screen.getAllByRole('article')).toHaveLength(10);
  });

  it('orders drafts by their own edit time and never reads published ones', async () => {
    setOverlays(manyCards(12));
    setDrafts([
      { ...CREATE, id: 'old', reservedCardId: 'OLD', updatedAt: 1 },
      { ...CREATE, id: 'new', reservedCardId: 'NEW', updatedAt: 5000 },
      { ...CREATE, id: 'published', reservedCardId: 'PUBLISHED', status: 'accepted', updatedAt: 9000 },
    ]);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} onOpenDraft={jest.fn()} />);
    await screen.findAllByRole('article');
    expect(getDraft.mock.calls.map(([locator]) => locator.cardId)).toEqual(['NEW']);
    expect(readIds()).toHaveLength(9);
    expect(screen.getByText('14')).toBeInTheDocument();
  });

  it('puts a contribution by an unlisted editor first instead of losing it at the end', async () => {
    setOverlays([...manyCards(12), { ...QUEUE_ENTRY, cardUserId: 'UNLISTED', updatedAt: 0 }]);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    await screen.findAllByRole('article');
    expect(readIds()[0]).toBe('UNLISTED');
  });

  it('discards all the displayed values through guarded per-value settlement', async () => {
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Видалити все' }));

    await waitFor(() => expect(reviewDraft).toHaveBeenCalledWith(expect.objectContaining({
      cardUserId: 'CARD1', action: 'reject', expectedCurrent: LAYER,
    })));
  });

  it('uses only the confirmed remainder when bulk approval moves to a second value', async () => {
    const secondPhone = '380671112233';
    const original = { ...LAYER, fields: { phone: { added: ['380501112233', secondPhone] } } };
    const remaining = { ...LAYER, fields: { phone: { added: [secondPhone] } } };
    setOverlays([{
      ...QUEUE_ENTRY,
      overlaysByEditor: { editorA: original },
      recordsByEditor: { editorA: original },
    }]);
    reviewDraft.mockResolvedValueOnce({ remainingOverlay: remaining });
    reviewDraft.mockRejectedValueOnce(Object.assign(new Error('stale'), { code: 'REVISION_CONFLICT' }));

    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Прийняти все' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/вже змінено/)));
    expect(reviewDraft).toHaveBeenNthCalledWith(1, expect.objectContaining({
      expectedCurrent: original, value: '380501112233',
    }));
    expect(reviewDraft).toHaveBeenNthCalledWith(2, expect.objectContaining({
      expectedCurrent: remaining, value: secondPhone,
    }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('names the reason when the queue cannot be read instead of showing it empty', async () => {
    listNodeKeys.mockRejectedValue(
      Object.assign(new Error('denied'), { code: 'PERMISSION_DENIED' }),
    );

    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);

    expect(await screen.findByText(/PERMISSION_DENIED/)).toBeTruthy();
    expect(screen.queryByText('Пропозицій на розгляд немає.')).toBeNull();
  });

  it('says plainly when there is nothing to review', async () => {
    setOverlays([]);

    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);

    expect(await screen.findByText('Пропозицій на розгляд немає.')).toBeTruthy();
  });

  it('shows pending create and update proposals in the same queue and opens the draft editor', async () => {
    setDrafts([CREATE, { ...CREATE, id: 'returned', reservedCardId: 'DRAFT2', status: 'private', data: { name: 'Повернута' } }]);
    const onOpenDraft = jest.fn();
    render(<ProposalReviewQueue onOpenCard={jest.fn()} onOpenDraft={onOpenDraft} />);

    expect(await screen.findByRole('heading', { name: /Черга пропозицій/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId('user-card')).toHaveLength(2));
    const [createCard] = await screen.findAllByRole('article');
    expect(within(createCard).getByText('Лада Коваль')).toBeInTheDocument();
    expect(within(createCard).getByText(/Нова анкета/)).toBeInTheDocument();
    expect(within(createCard).getByText(/Автор authorA · Ревізія 3/)).toBeInTheDocument();
    expect(screen.getByText(/Зміни до анкети/)).toBeInTheDocument();
    expect(screen.queryByText('Повернута')).not.toBeInTheDocument();
    fireEvent.click(within(createCard).getByRole('button', { name: 'Відкрити' }));
    expect(onOpenDraft).toHaveBeenCalledWith('DRAFT1');
  });

  it('names the author from their card and leaves abandoned empty drafts out of the queue', async () => {
    setOverlays([]);
    setDrafts([CREATE, { ...CREATE, id: 'empty', reservedCardId: 'EMPTY1', data: { userId: 'EMPTY1' } }]);
    fetchMatchingCardsByIds.mockImplementation(async ids => ({
      cards: ids.includes('authorA') ? { authorA: { name: 'Ірина' } } : {}, missingIds: [],
    }));
    render(<ProposalReviewQueue onOpenCard={jest.fn()} onOpenDraft={jest.fn()} />);

    const cards = await screen.findAllByRole('article');
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByText(/Автор Ірина · Ревізія 3/)).toBeInTheDocument();
    expect(screen.queryByText(/EMPTY1/)).not.toBeInTheDocument();
  });

  it.each([CREATE.id, undefined])('identifies an active create draft as the target of a contribution (%s)', async linkedId => {
    const record = {
      ...LAYER,
      cardUserId: CREATE.reservedCardId,
      ...(linkedId && { proposal: { targetCreateProposalId: linkedId } }),
    };
    setDrafts([{ ...CREATE, status: 'private' }]);
    setOverlays([{
      ...QUEUE_ENTRY,
      cardUserId: CREATE.reservedCardId,
      recordsByEditor: { editorA: record },
      overlaysByEditor: { editorA: record },
    }]);
    fetchMatchingCardsByIds.mockResolvedValue({ cards: {}, missingIds: [CREATE.reservedCardId] });
    const onOpenCard = jest.fn();
    render(<ProposalReviewQueue onOpenCard={onOpenCard} />);

    expect(await screen.findByText(/Доповнення до чернетки/)).toBeInTheDocument();
    expect(await screen.findByTestId('user-card')).toHaveAttribute('data-operation', 'create');
    expect(screen.getByText('Лада Коваль')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Прийняти все' })).toHaveAttribute(
      'title', 'Записати всі запропоновані значення в чернетку',
    );
    expect(screen.queryByRole('button', { name: 'Створити анкету' })).toBeNull();
    expect(fetchUsersByIds).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Відкрити' }));
    expect(onOpenCard).toHaveBeenCalledWith(CREATE.reservedCardId);
  });

  it('shows an existing canonical projection for an update even when its old draft is present', async () => {
    setDrafts([{ ...CREATE, reservedCardId: 'CARD1', status: 'publishing' }]);

    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);

    expect(await screen.findByTestId('user-card')).toHaveTextContent('Оксана Коваленко');
    expect(screen.getByText(/Зміни до анкети/)).toBeInTheDocument();
    expect(screen.queryByText(/Доповнення до чернетки/)).toBeNull();
  });

  it('publishes a new card through the shared service with the displayed revision', async () => {
    setDrafts([CREATE]);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} onOpenDraft={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Створити анкету' }));
    await waitFor(() => expect(reviewDraft).toHaveBeenCalledWith({
      operation: 'create', action: 'accept', cardId: 'DRAFT1', creatorUid: 'authorA',
      expectedRevision: 3, expected: CREATE, finalData: CREATE.data,
    }));
  });

  it('returns a new card proposal to its author through the shared service', async () => {
    setDrafts([CREATE]);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} onOpenDraft={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Повернути автору' }));
    await waitFor(() => expect(reviewDraft).toHaveBeenCalledWith({
      operation: 'create', action: 'reject', cardId: 'DRAFT1', creatorUid: 'authorA',
      expectedRevision: 3, expected: CREATE,
    }));
  });

  it('leaves a duplicate pending and tells the admin to review the match', async () => {
    setDrafts([CREATE]);
    reviewDraft.mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: 'DUPLICATE_PROFILE' }));
    render(<ProposalReviewQueue onOpenCard={jest.fn()} onOpenDraft={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Створити анкету' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Перевірте збіг/)));
    expect(screen.getByText('Лада Коваль')).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('names every proposal author with the revision', async () => {
    const record = { ...LAYER, proposal: { revision: 7 } };
    const otherRecord = { ...LAYER, editorUserId: 'editorB', fields: { phone: { added: ['380501113344'] } } };
    setOverlays([{
      ...QUEUE_ENTRY, editorIds: ['editorA', 'editorB'],
      recordsByEditor: { editorA: record, editorB: otherRecord },
      overlaysByEditor: { editorA: record, editorB: otherRecord },
    }]);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);
    expect(await screen.findByText(/Автор editorA · Ревізія 7/)).toBeInTheDocument();
    expect(screen.getByText(/Автор editorB/)).toBeInTheDocument();
  });

  it('lets the inspector read both operations with review actions disabled', async () => {
    setDrafts([CREATE]);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} onOpenDraft={jest.fn()} readOnly />);
    expect(await screen.findByRole('button', { name: 'Створити анкету' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Повернути автору' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Прийняти все' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Видалити все' })).toBeDisabled();
    screen.getAllByRole('button', { name: 'Відкрити' }).forEach(button => expect(button).toBeEnabled());
    expect(reviewDraft).not.toHaveBeenCalled();
  });

  it('submits a list replacement as a pair', async () => {
    const replacement = { from: '380501110000', to: '380501112233' };
    const record = {
      ...LAYER,
      fields: { phone: { removed: [replacement.from], added: [replacement.to] } },
      proposal: { replacements: JSON.stringify({ phone: [replacement] }) },
    };
    setOverlays([{
      ...QUEUE_ENTRY,
      recordsByEditor: { editorA: record },
      overlaysByEditor: { editorA: record },
    }]);
    render(<ProposalReviewQueue onOpenCard={jest.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Прийняти все' }));
    await waitFor(() => expect(reviewDraft).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'update', action: 'accept', expectedCurrent: record, value: replacement.to, replacement,
    })));
  });
});
