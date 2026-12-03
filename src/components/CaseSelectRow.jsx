// Спільний вигляд вибору кейсу для Parties, Documents Builder та Invoice Builder.
// Лише представлення: кожна сторінка й далі сама вирішує, які кейси показати, у якому порядку,
// що зберегти після вибору і які дії (створити, видалити) поставити поруч. Дані не змінюються.
import React, { useId } from 'react';
import styled from 'styled-components';

const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
`;

const Label = styled.label`
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 800;
  color: var(--km-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

const Select = styled.select`
  /* flex-basis 0 + width 100%: a select's intrinsic width is its longest option, which on a
     phone is wider than the screen; the browser ellipsizes the chosen option instead. */
  flex: 1 1 0%;
  min-width: 0;
  width: 100%;
  min-height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--km-border);
  border-radius: 7px;
  background: var(--km-bg);
  color: var(--km-text);
  font-family: var(--km-font);
  font-size: 13px;
  font-weight: 700;
  text-overflow: ellipsis;
  cursor: pointer;

  &:hover { border-color: var(--km-accent); }
  &:focus { outline: none; border-color: var(--km-accent); background: var(--km-card); }
  &:focus-visible { outline: 2px solid var(--km-accent); outline-offset: 1px; }
  &:disabled { cursor: default; opacity: 0.7; }
`;

const Actions = styled.div`
  display: flex;
  flex-shrink: 0;
  gap: 6px;
  &:empty { display: none; }
`;

const SelectWrap = styled.div`
  display: flex;
  flex: 1 1 14rem;
  min-width: 0;
`;

/**
 * options: [{ value, label }]. placeholder adds an empty option (shown only when nothing is
 * selected, or when there are no options at all). ariaLabel overrides the accessible name when
 * the visible label alone is ambiguous (Invoice Builder keeps "Active case").
 */
const CaseSelectRow = ({
  label = 'Case',
  ariaLabel,
  value,
  onChange,
  options,
  placeholder,
  emptyText,
  disabled,
  children,
  style,
}) => {
  const id = useId();
  const hasSelected = options.some(option => String(option.value) === String(value));
  return (
    <Row style={style}>
      <Label htmlFor={id}>{label}</Label>
      <SelectWrap>
        <Select
          id={id}
          aria-label={ariaLabel}
          value={hasSelected ? String(value) : ''}
          onChange={event => onChange(event.target.value)}
          disabled={disabled || !options.length}
        >
          {!options.length ? <option value="">{emptyText || placeholder || 'No cases yet'}</option> : null}
          {options.length && !hasSelected ? <option value="">{placeholder || 'Select a case…'}</option> : null}
          {options.map(option => (
            <option key={option.value} value={String(option.value)}>{option.label}</option>
          ))}
        </Select>
      </SelectWrap>
      <Actions>{children}</Actions>
    </Row>
  );
};

export default CaseSelectRow;
