import '@testing-library/jest-dom';
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * «ОК» пропозиції — оптимістично й з памʼяттю на пристрої. Ланцюжок запису
 * довгий, і на телефоні «ОК» секунд десять нічого не показував. Тепер
 * значення стоїть у полі одразу, рішення лежить на пристрої до відповіді
 * бази, а після перезавантаження — і далі в полі, без рядка пропозиції.
 */
jest.mock('./config', () => ({ auth: { currentUser: { uid: 'admin-1' } }, database: {} }));
// Шар редактора в базі — для перечитування пропозицій після рішення.
jest.mock('firebase/database', () => ({
  get: async ref => {
    const value = ref?.path?.endsWith('/C1') && global.__overlayInBackend ? { insp: global.__overlayRecord } : null;
    return { exists: () => Boolean(value), val: () => value };
  },
  ref: (db, path) => ({ path }),
}));
jest.mock('./smallCard/actions', () => ({ removeField: jest.fn() }));
jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { __esModule: true, default: toast };
});
jest.mock('utils/profileMutations', () => ({ loadProfileMutationHistory: async () => [] }));
jest.mock('utils/multiAccountEdits', () => ({
  ...jest.requireActual('utils/multiAccountEdits'),
  getOverlayHistoryForCard: async () => [],
  readOverlayRecord: async () => global.__overlayRecord ?? null,
  getCanonicalCard: async () => global.__canonical ?? null,
}));
jest.mock('utils/profileProposalRepository', () => ({
  profileProposalService: { reviewDraft: (...args) => global.__reviewDraft(...args) },
}));

const { ProfileForm } = require('./ProfileForm');
const { listOverlayDecisions, rememberOverlayDecision } = require('utils/adminOverlayPendingDecisions');
const { replayPendingOverlayDecisions } = require('utils/adminOverlayDecisionRunner');

const RECORD = { fields: { name: { from: '', to: 'Lilit' } } };
const ADDITIONS = { name: [{ value: 'Lilit', editorUserId: 'insp', expectedCurrent: RECORD }] };

const CARDS = { C1: { userId: 'C1', surname: 'Veyra', role: 'ag' }, C2: { userId: 'C2', surname: 'Other', role: 'ag' } };
const Host = ({ additions = ADDITIONS }) => {
  const [state, setState] = useState(CARDS.C1);
  global.__openCard = id => setState(CARDS[id]);
  return (
    <ProfileForm
      state={state}
      setState={setState}
      overlayFieldAdditions={additions}
      handleBlur={jest.fn()}
      handleSubmit={jest.fn()}
      handleClear={jest.fn()}
      handleDelKeyValue={jest.fn()}
      isAdmin
    />
  );
};

const nameInput = () => screen.getByRole('textbox', { name: 'Ім’я' });

beforeEach(() => {
  localStorage.clear();
  global.__overlayRecord = RECORD;
  global.__overlayInBackend = false;
  global.__canonical = null;
});

it('«ОК» ставить значення й ховає рядок одразу, ще до відповіді бази', async () => {
  let finish;
  global.__reviewDraft = () => new Promise(resolve => { finish = resolve; });
  render(<Host />);
  fireEvent.click(await screen.findByRole('button', { name: 'ОК' }));

  expect(nameInput()).toHaveValue('Lilit');
  expect(screen.queryByRole('button', { name: 'ОК' })).not.toBeInTheDocument();
  expect(listOverlayDecisions('admin-1', 'C1')).toHaveLength(1);

  await waitFor(() => expect(finish).toEqual(expect.any(Function)));
  await act(async () => { finish({ value: 'Lilit' }); });
  await waitFor(() => expect(listOverlayDecisions('admin-1')).toEqual([]));
  expect(nameInput()).toHaveValue('Lilit');
  expect(screen.queryByRole('button', { name: 'ОК' })).not.toBeInTheDocument();
});

it('остаточна відмова бази повертає поле й рядок пропозиції', async () => {
  const toast = require('react-hot-toast').default;
  global.__reviewDraft = async () => { throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' }); };
  global.__overlayInBackend = true;
  render(<Host />);
  fireEvent.click(await screen.findByRole('button', { name: 'ОК' }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Не вдалося прийняти пропозицію'));
  expect(nameInput()).toHaveValue('');
  expect(await screen.findByRole('button', { name: 'ОК' })).toBeInTheDocument();
  expect(listOverlayDecisions('admin-1')).toEqual([]);
});

it('без звʼязку рішення лишається на пристрої, а значення — в полі', async () => {
  const toast = require('react-hot-toast').default;
  global.__reviewDraft = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }); };
  render(<Host />);
  fireEvent.click(await screen.findByRole('button', { name: 'ОК' }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith(
    expect.stringContaining('Немає звʼязку'), expect.anything(),
  ));
  expect(nameInput()).toHaveValue('Lilit');
  expect(listOverlayDecisions('admin-1', 'C1')).toHaveLength(1);
});

it('після перезавантаження недосланий «ОК» уже в полі, а досилання його записує', async () => {
  const decision = {
    cardUserId: 'C1', fieldName: 'name', action: 'accept', signature: 'Lilit::insp::0::',
    editorUserId: 'insp', value: 'Lilit', acceptedValue: 'Lilit', expectedCurrent: RECORD,
    isDeleted: false, previousValue: null, optimisticValue: 'Lilit',
  };
  rememberOverlayDecision('admin-1', decision);
  const calls = [];
  global.__reviewDraft = async args => { calls.push(args); return { value: 'Lilit' }; };

  render(<Host />);
  await waitFor(() => expect(nameInput()).toHaveValue('Lilit'));
  expect(screen.queryByRole('button', { name: 'ОК' })).not.toBeInTheDocument();

  await act(async () => { await replayPendingOverlayDecisions('admin-1'); });
  expect(calls).toHaveLength(1);
  expect(listOverlayDecisions('admin-1')).toEqual([]);
  expect(nameInput()).toHaveValue('Lilit');
});

const PENDING = {
  cardUserId: 'C1', fieldName: 'name', action: 'accept', signature: 'Lilit::insp::0::',
  editorUserId: 'insp', value: 'Lilit', acceptedValue: 'Lilit', expectedCurrent: RECORD,
  isDeleted: false, previousValue: null, optimisticValue: 'Lilit',
};

it('повернення до картки знову показує недосланий «ОК»', async () => {
  rememberOverlayDecision('admin-1', PENDING);
  render(<Host />);
  await waitFor(() => expect(nameInput()).toHaveValue('Lilit'));
  act(() => global.__openCard('C2'));
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Прізвище' })).toHaveValue('Other'));
  act(() => global.__openCard('C1'));
  await waitFor(() => expect(nameInput()).toHaveValue('Lilit'));
});

it('рішення, якого вже немає в шарі, показує поле як в анкеті', async () => {
  rememberOverlayDecision('admin-1', PENDING);
  global.__overlayRecord = null;
  global.__canonical = { userId: 'C1', name: 'Марія' };
  render(<Host />);
  await waitFor(() => expect(nameInput()).toHaveValue('Lilit'));
  await act(async () => { await replayPendingOverlayDecisions('admin-1'); });
  await waitFor(() => expect(nameInput()).toHaveValue('Марія'));
  expect(listOverlayDecisions('admin-1')).toEqual([]);
});
