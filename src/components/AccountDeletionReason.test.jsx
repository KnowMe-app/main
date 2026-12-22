import React, { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AccountDeletionReason, { AccountDeletionAlternative, AccountDeletionWarning } from './AccountDeletionReason';
import { ACCOUNT_DELETION_REASON_OPTIONS } from 'utils/accountDeletion';

// 21.12 (кейс 20.12: видалила акаунт за хвилину, без причини): відповідь
// обовʼязкова, але «Не хочу вказувати» серед варіантів; перед видаленням —
// «сховати» або «вийти» і попередження, що це назавжди.
const Harness = () => {
  const valueRef = useRef({ reason: '', reasonText: '' });
  const [chosen, setChosen] = useState(false);
  return (
    <>
      <AccountDeletionReason language="uk" valueRef={valueRef} required onChosen={() => setChosen(true)} />
      <button type="button" disabled={!chosen} data-testid="submit" onClick={() => {}}>go</button>
      <output data-testid="ref">{JSON.stringify(valueRef.current)}</output>
    </>
  );
};

describe('AccountDeletionReason', () => {
  it('без відповіді кнопка неактивна й підказка видна; вибір її вмикає', () => {
    render(<Harness />);
    expect(screen.getByText('Чому ви йдете?')).toBeTruthy();
    expect(screen.getByTestId('delete-account-reason-hint')).toBeTruthy();
    expect(screen.getByTestId('submit').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Не хочу вказувати'));
    expect(screen.getByTestId('submit').disabled).toBe(false);
    expect(screen.queryByTestId('delete-account-reason-hint')).toBeNull();
  });

  it('має «Хотіла, щоб зі мною звʼязались» і «Не хочу вказувати»', () => {
    const values = ACCOUNT_DELETION_REASON_OPTIONS.map(option => option.value);
    expect(values).toEqual(expect.arrayContaining(['wanted_contact', 'prefer_not']));
  });

  // 22.12 (рев'ю PR #3572): написаний раніше текст не мусить піти на сервер.
  it('«Не хочу вказувати» стирає написане й прибирає поле; інша причина повертає його порожнім', () => {
    const valueRef = { current: { reason: '', reasonText: '' } };
    const { unmount } = render(<AccountDeletionReason language="uk" valueRef={valueRef} required />);
    fireEvent.click(screen.getByLabelText('Інше'));
    fireEvent.change(screen.getByLabelText('Кілька слів, якщо хочете'), { target: { value: 'мій текст' } });
    expect(valueRef.current).toEqual({ reason: 'other', reasonText: 'мій текст' });

    fireEvent.click(screen.getByLabelText('Не хочу вказувати'));
    expect(valueRef.current).toEqual({ reason: 'prefer_not', reasonText: '' });
    expect(screen.queryByLabelText('Кілька слів, якщо хочете')).toBeNull();

    // Збій видалення може перемонтувати питання — стан береться з ref.
    unmount();
    render(<AccountDeletionReason language="uk" valueRef={valueRef} required />);
    expect(screen.getByLabelText('Не хочу вказувати').checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Інше'));
    expect(screen.getByLabelText('Кілька слів, якщо хочете').value).toBe('');
    expect(valueRef.current).toEqual({ reason: 'other', reasonText: '' });
  });

  it('необовʼязковий режим лишає старий підпис', () => {
    render(<AccountDeletionReason language="uk" valueRef={{ current: {} }} />);
    expect(screen.getByText('Чому ви йдете? (необовʼязково)')).toBeTruthy();
    expect(screen.queryByTestId('delete-account-reason-hint')).toBeNull();
  });
});

describe('AccountDeletionAlternative', () => {
  it('опублікованій анкеті пропонує сховати', () => {
    const onHide = jest.fn();
    render(<AccountDeletionAlternative language="uk" isPublished onHide={onHide} onExit={jest.fn()} />);
    fireEvent.click(screen.getByTestId('delete-account-hide'));
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('delete-account-exit')).toBeNull();
  });

  it('неопублікованій — пояснює, що її не видно, і пропонує вийти', () => {
    const onExit = jest.fn();
    render(<AccountDeletionAlternative language="uk" isPublished={false} onHide={jest.fn()} onExit={onExit} />);
    expect(screen.getByText('Ваша анкета не опублікована')).toBeTruthy();
    fireEvent.click(screen.getByTestId('delete-account-exit'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('попередження: видалення не скасувати', () => {
    render(<AccountDeletionWarning language="en" />);
    expect(screen.getByTestId('delete-account-warning').textContent).toContain("can't be undone");
  });
});
