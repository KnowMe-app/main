import React, { useEffect, useState } from 'react';
import styled from 'styled-components';

import { PROFILE_BACKEND_REFRESH_EVENT } from 'utils/profileBackendRefresh';
import { PROPOSAL_DECISION_RECORDED_EVENT, loadProposalDecisions } from 'utils/proposalDecisions';
import { isAdminUid } from 'utils/accessLevel';
import { database, fetchMatchingCardsByIds } from './config';
import { getFieldLabel, pickerFields } from './formFields';
import { DraftHistoryBox, DraftHistoryNote, DraftHistoryRow } from './DraftHistoryBox';

const ACTIONS = {
  accept: { label: 'Прийнято', tone: 'success' },
  reject: { label: 'Відхилено', tone: 'danger' },
  publish: { label: 'Опубліковано', tone: 'success' },
  return: { label: 'Повернуто автору', tone: 'danger' },
};

const EMPTY = { cardId: '', entries: [], names: {}, error: '' };
const fields = new Map(pickerFields.map(field => [field.name, field]));

const describeAuthor = card => [card?.name, card?.surnameShort]
  .map(value => String((Array.isArray(value) ? value[value.length - 1] : value) ?? '').trim())
  .filter(Boolean)
  .join(' ');

const loadNames = async uids => {
  if (!uids.length) return {};
  // Без імені лишається uid: журнал важливіший за підпис.
  const { cards } = await fetchMatchingCardsByIds(uids).catch(() => ({ cards: {} }));
  return Object.fromEntries(Object.entries(cards || {}).map(([uid, card]) => [uid, describeAuthor(card)]));
};

const DecisionRow = ({ decision, authorName }) => {
  const { label, tone } = ACTIONS[decision.action] || { label: decision.action };
  const corrected = decision.action === 'accept' && decision.acceptedValue;
  const details = [
    corrected && decision.value && `пропонували «${decision.value}»`,
    decision.from && `замість ${decision.from}`,
    `${isAdminUid(decision.actorUid) ? 'адмін' : decision.actorUid} · автор: ${authorName || decision.editorUserId}`,
  ].filter(Boolean);
  return (
    <DraftHistoryRow data-testid="proposal-decision">
      <span>{new Date(decision.at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' })}</span>
      <Action $tone={tone}>{corrected ? 'Прийнято з правкою' : label}</Action>
      {decision.fieldName && <strong>{getFieldLabel(fields.get(decision.fieldName)) || decision.fieldName}</strong>}
      {decision.fieldName && <span>{decision.acceptedValue || decision.value || 'порожнє значення'}</span>}
      {details.map(text => <Detail key={text}>{text}</Detail>)}
    </DraftHistoryRow>
  );
};

/**
 * Хто з адмінів, коли й що вирішив про цю картку (`live/decisions`). Читають
 * повні адміни та інспектор. Картка без рішень блоку не показує.
 */
export const ProposalDecisionsBox = ({ cardId }) => {
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    if (!cardId) return undefined;
    let sequence = 0;
    const load = async () => {
      sequence += 1;
      const current = sequence;
      let next;
      try {
        const entries = await loadProposalDecisions(database, cardId);
        const names = await loadNames([...new Set(entries.map(entry => entry.editorUserId).filter(Boolean))]);
        next = { cardId, entries, names, error: '' };
      } catch (error) {
        next = { ...EMPTY, cardId, error: error?.code || error?.message || 'unknown' };
      }
      if (current === sequence) setState(next);
    };
    const reload = event => {
      const eventCardId = event?.detail?.userId || event?.detail?.cardId;
      if (!eventCardId || eventCardId === cardId) load();
    };
    load();
    window.addEventListener(PROFILE_BACKEND_REFRESH_EVENT, reload);
    window.addEventListener(PROPOSAL_DECISION_RECORDED_EVENT, reload);
    return () => {
      sequence = -1;
      window.removeEventListener(PROFILE_BACKEND_REFRESH_EVENT, reload);
      window.removeEventListener(PROPOSAL_DECISION_RECORDED_EVENT, reload);
    };
  }, [cardId]);

  // Стан попередньої картки не показуємо під новою.
  if (state.cardId !== cardId || (!state.entries.length && !state.error)) return null;
  return (
    <DraftHistoryBox data-testid="proposal-decisions">
      <summary>Рішення{state.error ? '' : ` (${state.entries.length})`}</summary>
      {state.error && <DraftHistoryNote>Журнал рішень не прочитано: {state.error}</DraftHistoryNote>}
      {state.entries.map(entry => (
        <DecisionRow key={entry.id} decision={entry} authorName={state.names[entry.editorUserId]} />
      ))}
    </DraftHistoryBox>
  );
};

const Action = styled.b`
  color: ${({ $tone }) => ({ success: 'var(--km-success-text)', danger: 'var(--km-danger)' }[$tone] || 'inherit')};
`;

const Detail = styled.span`
  color: var(--km-muted);
  font-size: 12px;
`;
