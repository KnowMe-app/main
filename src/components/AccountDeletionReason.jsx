import React, { useState } from 'react';
import styled from 'styled-components';
import { uiText } from 'utils/uiTranslations';
import {
  ACCOUNT_DELETION_REASON_OPTIONS,
  ACCOUNT_DELETION_REASON_TEXT_MAX,
} from 'utils/accountDeletion';
import { CoordinatorContactButtons } from './CoordinatorRequest';

/*
 * 21.12 (кейс 20.12: сурогатна мати видалила акаунт за хвилину після
 * реєстрації, без причини): відповідь тепер обовʼязкова (`required`), але
 * серед варіантів є «Не хочу вказувати» — людина не застрягає, а адмін
 * відрізняє «не захотіла казати» від «пропустила». Над питанням —
 * `AccountDeletionAlternative` (сховати або просто вийти) і
 * `AccountDeletionWarning` (видалення не скасувати).
 *
 * Одне питання перед видаленням акаунта і пропозиція допомогти.
 *
 * Кейс 14.11: людина шукала сурогатну маму, побачила порожню видачу й
 * видалила акаунт, а черга видалень знала лише час. Причина (код + кілька слів)
 * лягає в `accountDeletions/{uid}`, і адмін бачить її поруч з останніми
 * запитами людини.
 *
 * Стан живе тут і в `valueRef` викликача, а не в стані «Мого профілю»:
 * модалка (`InfoModal`) малює підтвердження новою функцією на кожен рендер
 * сторінки, і поле, кероване станом сторінки, перемонтовувалось би й губило
 * фокус на кожній літері.
 */

const Fieldset = styled.fieldset`
  margin: 12px 0 0;
  padding: 0;
  border: 0;
  display: grid;
  gap: 6px;
  text-align: left;
`;

const Legend = styled.legend`
  margin-bottom: 6px;
  padding: 0;
  font-size: 14px;
  font-weight: 600;
`;

const Option = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  font-size: 14px;
  cursor: pointer;

  input { width: 18px; height: 18px; margin: 0; accent-color: var(--km-accent, #C9600F); }
`;

const Text = styled.textarea`
  width: 100%;
  min-height: 64px;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 0;
  border-radius: 10px;
  background: var(--km-fill, rgba(0, 0, 0, 0.05));
  color: inherit;
  font: inherit;
  font-size: 14px;
  resize: vertical;

  &:focus { outline: 2px solid var(--km-accent, #C9600F); outline-offset: 1px; }
`;

const Counter = styled.span`
  justify-self: end;
  font-size: 12px;
  color: var(--km-muted, #6b6b6b);
`;

const Help = styled.section`
  margin-top: 14px;
  padding: 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--km-accent, #C9600F) 8%, transparent);
  text-align: left;
`;

const HelpTitle = styled.p`
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 700;
`;

const HelpText = styled.p`
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--km-muted, #6b6b6b);
`;

const Warning = styled.p`
  margin: 10px 0 0;
  padding: 10px 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--km-danger, #C62828) 10%, transparent);
  color: var(--km-danger, #C62828);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
  text-align: left;
`;

const AltButton = styled.button`
  margin-top: 10px;
  min-height: 40px;
  padding: 8px 16px;
  border: 0;
  border-radius: 999px;
  background: var(--km-accent, #C9600F);
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;

  &:disabled { opacity: 0.5; cursor: default; }
`;

const Hint = styled.span`
  font-size: 12px;
  color: var(--km-muted, #6b6b6b);
`;

/** Видалення не скасувати — окремим, помітним рядком. */
export const AccountDeletionWarning = ({ language }) => (
  <Warning role="note" data-testid="delete-account-warning">
    {uiText('Видалення не можна скасувати: відновити акаунт, анкету й фото не вийде.', language)}
  </Warning>
);

/**
 * Тихіший вихід замість видалення. Опублікована анкета (і «лише для
 * вподобаних») — «Сховати анкету»: та сама дія, що «Зняти з публікації».
 * Неопублікована — пояснення, що в стрічці її не видно, і «Вийти з акаунта».
 */
export const AccountDeletionAlternative = ({ language, isPublished, disabled = false, onHide, onExit }) => (
  <Help data-testid="delete-account-alternative">
    {isPublished ? (
      <>
        <HelpTitle>{uiText('Можна просто сховати анкету', language)}</HelpTitle>
        <HelpText>{uiText('Її не бачитимуть у стрічці й пошуку, а повернути можна будь-коли одним дотиком.', language)}</HelpText>
        <AltButton type="button" data-testid="delete-account-hide" disabled={disabled} onClick={onHide}>
          {uiText('Сховати анкету', language)}
        </AltButton>
      </>
    ) : (
      <>
        <HelpTitle>{uiText('Ваша анкета не опублікована', language)}</HelpTitle>
        <HelpText>{uiText('Її не видно в стрічці, а подробиці й контакти закриті для інших. Можна просто вийти й повернутися, коли буде зручно, — дані збережуться.', language)}</HelpText>
        <AltButton type="button" data-testid="delete-account-exit" disabled={disabled} onClick={onExit}>
          {uiText('Вийти з акаунта', language)}
        </AltButton>
      </>
    )}
  </Help>
);

const AccountDeletionReason = ({ language, valueRef, disabled = false, required = false, onChosen }) => {
  const [reason, setReason] = useState(() => valueRef?.current?.reason || '');
  const [reasonText, setReasonText] = useState(() => valueRef?.current?.reasonText || '');

  const update = next => {
    if (valueRef) valueRef.current = { ...(valueRef.current || {}), ...next };
  };

  // «Не хочу вказувати» стирає вже написане й прибирає поле: відмовившись
  // пояснювати, людина не мусить лишити текст, якого потім не бачить.
  const declined = reason === 'prefer_not';
  const chooseReason = value => {
    setReason(value);
    if (value === 'prefer_not') setReasonText('');
    update({ reason: value, ...(value === 'prefer_not' ? { reasonText: '' } : {}) });
    if (onChosen) onChosen(value);
  };

  return (
    <>
      <Fieldset disabled={disabled} data-testid="delete-account-reason">
        <Legend>{uiText(required ? 'Чому ви йдете?' : 'Чому ви йдете? (необовʼязково)', language)}</Legend>
        {ACCOUNT_DELETION_REASON_OPTIONS.map(option => (
          <Option key={option.value}>
            <input
              type="radio"
              name="delete-account-reason"
              value={option.value}
              checked={reason === option.value}
              onChange={() => chooseReason(option.value)}
            />
            {uiText(option.label, language)}
          </Option>
        ))}
        {!declined && (
          <Text
            aria-label={uiText('Кілька слів, якщо хочете', language)}
            placeholder={uiText('Кілька слів, якщо хочете', language)}
            maxLength={ACCOUNT_DELETION_REASON_TEXT_MAX}
            value={reasonText}
            onChange={event => {
              const value = event.target.value.slice(0, ACCOUNT_DELETION_REASON_TEXT_MAX);
              setReasonText(value);
              update({ reasonText: value });
            }}
          />
        )}
        {required && !reason && <Hint data-testid="delete-account-reason-hint">{uiText('Оберіть відповідь, щоб продовжити', language)}</Hint>}
        {!declined && <Counter aria-hidden="true">{reasonText.length}/{ACCOUNT_DELETION_REASON_TEXT_MAX}</Counter>}
      </Fieldset>
      <Help data-testid="delete-account-help">
        <HelpTitle>{uiText('Можемо допомогти особисто', language)}</HelpTitle>
        <HelpText>{uiText('Не знайшли потрібне чи щось незрозуміло — напишіть координаторові, підберемо анкети разом.', language)}</HelpText>
        <CoordinatorContactButtons language={language} />
      </Help>
    </>
  );
};

export default AccountDeletionReason;
