import '@testing-library/jest-dom';
import { render, waitFor } from '@testing-library/react';

/**
 * Верхній блок картки (`TopBlock`) зводить важливі дані з усіх джерел, тож
 * пропозиції редакторів мають стояти й там. Їх читає форма; сторінка бере
 * той самий набір через `onOverlayEntriesChange`, без другого читання бази.
 */
jest.mock('./config', () => ({
  auth: { currentUser: { uid: '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2' } },
  database: {},
}));

jest.mock('firebase/database', () => ({
  get: jest.fn(async () => ({ exists: () => false, val: () => null })),
  ref: jest.fn(() => ({})),
}));

jest.mock('./smallCard/actions', () => ({ removeField: jest.fn() }));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('utils/profileMutations', () => ({
  loadProfileMutationHistory: jest.fn(async () => []),
}));

const { ProfileForm } = require('./ProfileForm');

const CARD = { userId: 'AA9110', name: 'Людмила' };
const ADDITIONS = {
  blood: [{ value: '+', editorUserId: 'inspector-1' }],
  birth: [
    { value: '1985-05-01', editorUserId: 'inspector-1' },
    { value: '1985-03-01', editorUserId: 'inspector-1', superseded: true },
  ],
};

const renderForm = props => render(
  <ProfileForm
    state={CARD}
    overlayFieldAdditions={ADDITIONS}
    setState={jest.fn()}
    handleBlur={jest.fn()}
    handleSubmit={jest.fn()}
    handleClear={jest.fn()}
    handleDelKeyValue={jest.fn()}
    isAdmin
    {...props}
  />,
);

it('віддає сторінці чинні пропозиції для верхнього блоку, без попередніх версій', async () => {
  const onOverlayEntriesChange = jest.fn();
  renderForm({ onOverlayEntriesChange });

  await waitFor(() => expect(onOverlayEntriesChange).toHaveBeenCalled());
  const { cardId, fields } = onOverlayEntriesChange.mock.calls.at(-1)[0];
  expect(cardId).toBe('AA9110');
  expect(fields.blood.map(entry => entry.value)).toEqual(['+']);
  expect(fields.birth.map(entry => entry.value)).toEqual(['1985-05-01']);
});

it('не повідомляє той самий набір повторно на кожен рендер', async () => {
  const onOverlayEntriesChange = jest.fn();
  const { rerender } = renderForm({ onOverlayEntriesChange });
  await waitFor(() => expect(onOverlayEntriesChange).toHaveBeenCalled());
  const calls = onOverlayEntriesChange.mock.calls.length;

  rerender(
    <ProfileForm
      state={CARD}
      overlayFieldAdditions={ADDITIONS}
      setState={jest.fn()}
      handleBlur={jest.fn()}
      handleSubmit={jest.fn()}
      handleClear={jest.fn()}
      handleDelKeyValue={jest.fn()}
      isAdmin
      onOverlayEntriesChange={onOverlayEntriesChange}
    />,
  );
  expect(onOverlayEntriesChange.mock.calls.length).toBe(calls);
});

it('звичайному читачеві не віддає нічого', async () => {
  const onOverlayEntriesChange = jest.fn();
  renderForm({ onOverlayEntriesChange, isAdmin: false });
  await waitFor(() => expect(onOverlayEntriesChange).toHaveBeenCalled());
  expect(onOverlayEntriesChange.mock.calls.at(-1)[0].fields).toEqual({});
});

it('у формі пропозиція іншого користувача позначена своїм кольором', async () => {
  const { FOREIGN_OVERLAY_COLORS } = require('./ProfileForm');
  const { screen } = require('@testing-library/react');
  renderForm({ onOverlayEntriesChange: jest.fn() });
  const foreign = await screen.findAllByTitle('Пропозиція іншого користувача — «ОК» прийме її в картку');
  expect(foreign.length).toBeGreaterThan(0);
  expect(FOREIGN_OVERLAY_COLORS.text).toBe('var(--km-proposal-foreign)');
});

it('хрестик пропозиції спершу зберігає незакінчену правку поля (blur)', async () => {
  const { screen, fireEvent } = require('@testing-library/react');
  const handleSubmit = jest.fn();
  renderForm({ onOverlayEntriesChange: jest.fn(), handleSubmit, state: { ...CARD, blood: '' } });
  const dismiss = await screen.findByRole('button', { name: /Відхилити пропозицію: .*крові/i });
  const mainInput = screen.getAllByRole('textbox', { name: /крові/i })
    .find(input => !/^Пропозиція/.test(input.getAttribute('aria-label') || ''));
  mainInput.focus();
  fireEvent.change(mainInput, { target: { value: '+' } });
  fireEvent.mouseDown(dismiss);
  fireEvent.click(dismiss);
  await waitFor(() => expect(handleSubmit).toHaveBeenCalled());
});

it('«ОК» пропозиції чекає, поки завершиться збереження, запущене втратою фокуса', async () => {
  const { screen, fireEvent, act } = require('@testing-library/react');
  const toast = require('react-hot-toast').default;
  let finishSave;
  const handleSubmit = jest.fn(() => new Promise(resolve => { finishSave = resolve; }));
  renderForm({ onOverlayEntriesChange: jest.fn(), handleSubmit, state: { ...CARD, blood: '' } });
  const mainInput = (await screen.findAllByRole('textbox', { name: /крові/i }))
    .find(input => !/^Пропозиція/.test(input.getAttribute('aria-label') || ''));
  mainInput.focus();
  fireEvent.change(mainInput, { target: { value: '+' } });
  const okButtons = screen.getAllByRole('button', { name: 'ОК' });
  fireEvent.click(okButtons[okButtons.length - 1]);
  await waitFor(() => expect(handleSubmit).toHaveBeenCalled());
  // Пропозиція без `expectedCurrent` дає відмову «вже змінено» — але лише
  // після того, як збереження поля завершилось.
  await act(async () => { await Promise.resolve(); });
  expect(toast.error).not.toHaveBeenCalled();
  await act(async () => { finishSave(); });
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
});
