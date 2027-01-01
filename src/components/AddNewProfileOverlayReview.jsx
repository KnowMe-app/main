// Адмінська черга чернеток нових анкет і доповнень до наявних.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RULES_DEPLOY_HINT } from '../utils/rulesDeployHint';
import toast from 'react-hot-toast';
import styled from 'styled-components';

import {
  buildOverlayFieldEntries,
  sortOverlaysByAppliedOrder,
} from 'utils/multiAccountEdits';
import { applyPendingCardSave } from 'utils/adminCardPendingSaves';
import { previewOverlayDecisionValue } from 'utils/adminOverlayDecisionRunner';
import { buildOverlayDecisionKey, getOverlayEntrySignature } from 'utils/adminOverlayPendingDecisions';
import { profileProposalService } from 'utils/profileProposalRepository';
import { getFieldLabel, pickerFields } from './formFields';
import {
  describeCard, forgetReviewedCard, openProposalReviewQueue, readUnsentReviewEdits, subscribeSettledReviewEdits,
} from './proposalReviewQueueLoader';
import { Pagination } from './Pagination';
import { UserCard } from './UsersList';
import { quietIconButtonStyle } from './smallCard/cardStyles';
import { btnMore } from './smallCard/btnMore';
import { ToolButton, ToolCount, ToolDrawerNote } from './AddNewProfileAdminPanel.styled';

const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 8px 0;
`;

const QueueHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const QueueTitle = styled.h3`
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--km-font-display);
  font-size: 16px;
  font-weight: 700;
  color: var(--km-text);
`;

const QueueSpacer = styled.span`
  flex: 1;
`;

const CardShell = styled.article`
  border: 1px solid var(--km-border);
  border-radius: var(--km-radius, 14px);
  background: var(--km-card);
  overflow: hidden;
`;

const CardHead = styled.header`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--km-border);
`;

const CardHeadText = styled.div`
  flex: 1;
  min-width: 0;
`;

const CardName = styled.div`
  font-size: 14px;
  font-weight: 700;
  color: var(--km-text);
  overflow-wrap: anywhere;
`;

const CardMeta = styled.div`
  margin-top: 2px;
  font-size: 11px;
  color: var(--km-muted);
  overflow-wrap: anywhere;
`;

// `roleCard` несе власну рамку й відступ списку; картка черги рамку вже має.
const CardBody = styled.div`
  & > div > div {
    margin-bottom: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
  }
`;

const CardNote = styled.div`
  padding: 10px 12px;
  font-size: 12px;
  color: var(--km-muted);
  overflow-wrap: anywhere;
`;

const CardActions = styled.footer`
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border-top: 1px solid var(--km-border);
  background: var(--km-bg);
`;

const fieldsMap = new Map((pickerFields || []).map(field => [field?.name, field]));

const labelForField = fieldName => getFieldLabel(fieldsMap.get(fieldName) || { name: fieldName }) || fieldName;

// Кількість дописувачів пишеться словом, а «2 дописувачів» — не слово: рядок
// стоїть під іменем людини, і граматика там помітна.
const editorCountLabel = count => {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return `${count} дописувачів`;
  if (last === 1) return `${count} дописувач`;
  if (last >= 2 && last <= 4) return `${count} дописувачі`;
  return `${count} дописувачів`;
};

const formatUpdatedAt = updatedAt => {
  if (!updatedAt) return '';
  try {
    return new Date(Number(updatedAt)).toLocaleDateString('uk-UA');
  } catch (error) {
    return '';
  }
};

const reviewValue = async (action, decision) => {
  if (!decision.expectedCurrent) throw Object.assign(new Error('REVISION_CONFLICT'), { code: 'REVISION_CONFLICT' });
  const result = await profileProposalService.reviewDraft({ operation: 'update', action, ...decision });
  if (!result) throw Object.assign(new Error('REVISION_CONFLICT'), { code: 'REVISION_CONFLICT' });
  return result;
};

const reviewAllValues = async (entry, action) => {
  for (const overlay of sortOverlaysByAppliedOrder(entry.overlaysByEditor)) {
    const { editorUserId } = overlay;
    const fields = buildOverlayFieldEntries({ [editorUserId]: overlay }, { recordsByEditor: entry.recordsByEditor });
    let expectedCurrent = entry.recordsByEditor?.[editorUserId];
    for (const [fieldName, rows] of Object.entries(fields)) {
      for (const row of rows) {
        // Наступний рядок спирається на щойно підтверджений залишок того
        // самого автора, а не на нове читання, що могло б прийняти чужу правку.
        // eslint-disable-next-line no-await-in-loop
        const result = await reviewValue(action, {
          cardUserId: entry.cardUserId, fieldName, ...rowDecision(row), expectedCurrent,
        });
        expectedCurrent = result.remainingOverlay;
      }
    }
  }
};

const rowDecision = ({ editorUserId, value, replacement }) => ({
  editorUserId, value, ...(replacement && { replacement }),
});

const proposalMeta = ({ author, authorNames, revision, date }) => [
  author && `Автор ${authorNames?.[author] || author}`,
  Number.isSafeInteger(revision) && `Ревізія ${revision}`,
  date,
].filter(Boolean).join(' · ');

const EMPTY_FIELDS = Object.freeze({});

const pendingFieldsOf = entry => buildOverlayFieldEntries(
  entry.overlaysByEditor, { recordsByEditor: entry.recordsByEditor },
);

const NO_UNSENT_EDITS = Object.freeze({ uid: '', decisions: [], savedCardIds: [] });

// Повернення з картки випереджає її фоновий запис. Черга показує картку такою,
// якою адмін її лишив, а не якою вона ще кілька секунд лежить у базі.
const withoutDecided = (cardId, fields, decisions) => {
  const decided = new Set(decisions.map(({ key }) => key));
  if (!decided.size) return fields;
  return Object.fromEntries(Object.entries(fields).map(([fieldName, rows]) => [
    fieldName,
    rows.filter(row => !decided.has(buildOverlayDecisionKey({
      cardUserId: cardId, fieldName, signature: getOverlayEntrySignature(row),
    }))),
  ]).filter(([, rows]) => rows.length));
};

const withUnsentEdits = (card, { uid, decisions }) => {
  if (!card) return card;
  return decisions.filter(({ decision }) => decision.cardUserId === card.userId && decision.action === 'accept')
    .reduce((next, { decision }) => {
      const { [decision.fieldName]: current, ...rest } = next;
      const shown = previewOverlayDecisionValue(decision, current ?? null) ?? null;
      return shown === null ? rest : { ...rest, [decision.fieldName]: shown };
    }, applyPendingCardSave(uid, card));
};

/** Картка списку з доповненнями — той самий верхній блок, що й усюди в картотеці. */
const ReviewCardBody = ({ card, fields, cardProps }) => {
  const { onOpenMoreActions, ...userCardProps } = cardProps || {};
  if (!card) {
    return (
      <CardNote role="status">
        <div>Не вдалося прочитати анкету. Запропоновані значення:</div>
        {Object.entries(fields).map(([fieldName, rows]) => (
          <div key={fieldName}>
            {labelForField(fieldName)}: {rows.map(row => {
              if (row.isDeleted) return `− ${row.value}`;
              return row.previousValue ? `${row.previousValue} → ${row.value}` : row.value;
            }).join(' · ')}
          </div>
        ))}
      </CardNote>
    );
  }
  return (
    <CardBody>
      {/* Усі рядки без відсіву вже наявних: «Прийняти все» записує саме їх, і
          заміна на наявне значення однаково прибирає старе. */}
      <UserCard
        {...userCardProps}
        userData={card}
        overlayFieldAdditions={fields}
        describeOtherOverlayField={labelForField}
        actions={btnMore(card, onOpenMoreActions, quietIconButtonStyle)}
      />
    </CardBody>
  );
};

// Імʼя показує сама картка; заголовок потрібен, лише поки її немає.
const ProposalCardHeader = ({ title, caption, metadata = [], busy, onOpen }) => (
  <CardHead>
    <CardHeadText>
      {title && <CardName>{title}</CardName>}
      <CardMeta>{caption}</CardMeta>
      {metadata.map(({ key, text }) => <CardMeta key={key}>{text}</CardMeta>)}
    </CardHeadText>
    <ToolButton type="button" onClick={onOpen} disabled={busy}>
      Відкрити
    </ToolButton>
  </CardHead>
);

const CreateCard = ({ entry, card, cardProps, authorNames, busy, readOnly, onOpen, onAccept, onReject }) => {
  const { reservedCardId, createdBy, data, revision, updatedAt } = entry;
  return (
    <CardShell>
      <ProposalCardHeader
        title={card ? '' : describeCard(data) || reservedCardId}
        caption="Нова анкета"
        metadata={[{
          key: createdBy,
          text: proposalMeta({ author: createdBy, authorNames, revision, date: formatUpdatedAt(updatedAt) }),
        }]}
        busy={busy}
        onOpen={() => onOpen(reservedCardId)}
      />
      <ReviewCardBody card={card} fields={EMPTY_FIELDS} cardProps={cardProps} />
      <CardActions>
        <ToolButton type="button" $tone="primary" disabled={busy || readOnly} onClick={() => onAccept(entry)}>
          Створити анкету
        </ToolButton>
        <ToolButton type="button" $tone="danger" disabled={busy || readOnly} onClick={() => onReject(entry)}>
          Повернути автору
        </ToolButton>
      </CardActions>
    </CardShell>
  );
};

const OverlayCard = ({
  entry, fields, projection, card, cardProps, targetDraft, authorNames, busy, readOnly,
  onAcceptAll, onDiscardAll, onOpen,
}) => {
  return (
    <CardShell>
      <ProposalCardHeader
        title={card ? '' : describeCard(projection ?? targetDraft?.data) || entry.cardUserId}
        caption={[
          targetDraft ? 'Доповнення до чернетки' : 'Зміни до анкети',
          editorCountLabel(entry.editorIds.length),
        ].join(' · ')}
        metadata={entry.editorIds.map(editorUserId => ({
          key: editorUserId,
          text: proposalMeta({
            author: editorUserId,
            authorNames,
            revision: entry.recordsByEditor?.[editorUserId]?.proposal?.revision,
            date: formatUpdatedAt(entry.overlaysByEditor?.[editorUserId]?.updatedAt),
          }),
        }))}
        busy={busy}
        onOpen={() => onOpen(entry.cardUserId)}
      />
      <ReviewCardBody card={card} fields={fields} cardProps={cardProps} />
      <CardActions>
        <ToolButton
          type="button"
          $tone="primary"
          disabled={busy || readOnly}
          onClick={() => onAcceptAll(entry)}
          title={`Записати всі запропоновані значення ${targetDraft ? 'в чернетку' : 'в анкету'}`}
        >
          Прийняти все
        </ToolButton>
        <ToolButton type="button" $tone="danger" disabled={busy || readOnly} onClick={() => onDiscardAll(entry)}>
          Видалити все
        </ToolButton>
      </CardActions>
    </CardShell>
  );
};

// `page` тримає екран, а не черга: на час відкритої картки черга зникає, і
// повернення мусить вести на ту саму сторінку, а не на першу.
export const ProposalReviewQueue = ({
  onOpenCard, onOpenDraft, readOnly = false, page = 1, onPageChange = () => {}, cardProps,
}) => {
  const [state, setState] = useState({ status: 'loading', entries: [], cards: {}, count: 0, totalPages: 1, error: '' });
  const [busy, setBusy] = useState(false);
  const headerRef = useRef(null);
  const queueRef = useRef(null);
  // Лише остання відповідь стає на екран: гортання швидше за мережу.
  const requestRef = useRef(0);
  // Рішення триває секунди: за цей час сторінку могли перегорнути.
  const pageRef = useRef(page);
  pageRef.current = page;

  const showPage = useCallback(async ({ fresh = false, quiet = false } = {}) => {
    requestRef.current += 1;
    const request = requestRef.current;
    // Знімок береться до читання: рішення, записане посеред нього, у відповіді
    // могло ще стояти старим.
    const unsent = readUnsentReviewEdits();
    if (!quiet) setState(prev => ({ ...prev, status: 'loading', error: '' }));
    try {
      const queue = await openProposalReviewQueue({ fresh });
      const loaded = await queue.loadPage(pageRef.current);
      if (request !== requestRef.current) return;
      queueRef.current = queue;
      setState({ status: 'ready', error: '', unsent, ...loaded });
    } catch (error) {
      if (request !== requestRef.current) return;
      // Відмова читання — не порожня черга. Найчастіша причина в тому, що
      // `database.rules.json` не викотили руками: код уже вміє читати корінь,
      // база ще ні.
      setState({
        status: 'error', entries: [], cards: {}, count: 0, totalPages: 1,
        error: error?.code || error?.message || 'unknown',
      });
    }
  }, []);

  useEffect(() => {
    showPage();
    return () => { requestRef.current += 1; };
  }, [showPage, page]);

  useEffect(() => subscribeSettledReviewEdits(() => { showPage({ quiet: true }); }), [showPage]);

  const refresh = () => showPage({ fresh: true });

  // Правка просто на картці черги мусить пережити гортання: кеш і екран — одне.
  const setReviewCards = useCallback(updater => {
    setState(prev => {
      const cards = typeof updater === 'function' ? updater(prev.cards) : updater;
      queueRef.current?.rememberCards(cards);
      return { ...prev, cards };
    });
  }, []);

  // Після рішення перечитується лише ця картка, а не вся черга. Відмова так
  // само: конфлікт означає, що показане вже застаріло.
  const runAction = useCallback(async (cardId, action, successMessage, failureMessage) => {
    setBusy(true);
    try {
      await action();
      toast.success(successMessage);
    } catch (error) {
      if (error?.code === 'REVISION_CONFLICT') {
        toast.error('Анкету або пропозицію вже змінено. Перевірте оновлені дані.');
      } else if (error?.code === 'DUPLICATE_PROFILE') {
        toast.error('Анкета з такими контактами вже існує. Перевірте збіг перед публікацією.');
      } else {
        toast.error(`${failureMessage}: ${error?.code || error?.message || 'unknown'}`);
      }
    } finally {
      forgetReviewedCard({ cardId });
      await showPage();
      setBusy(false);
    }
  }, [showPage]);

  // У відкритій картці ухвалюють рішення по полях, тож її запис після
  // повернення читається знову; решта сторінки лишається з кешу.
  const openEntry = (cardId, open) => {
    forgetReviewedCard({ cardId });
    open(cardId);
  };

  const acceptAll = useCallback(entry => runAction(
    entry.cardUserId,
    () => reviewAllValues(entry, 'accept'),
    'Усі доповнення картки прийнято',
    'Не вдалося прийняти доповнення',
  ), [runAction]);

  const discardAll = useCallback(entry => runAction(
    entry.cardUserId,
    () => reviewAllValues(entry, 'reject'),
    'Усі доповнення картки видалено',
    'Не вдалося видалити доповнення',
  ), [runAction]);

  const { entries, totalPages, unsent = NO_UNSENT_EDITS } = state;
  const unsentCardIds = useMemo(() => new Set([
    ...unsent.savedCardIds, ...unsent.decisions.map(({ decision }) => decision.cardUserId),
  ]), [unsent]);
  const cards = useMemo(() => (unsentCardIds.size === 0 ? state.cards : Object.fromEntries(
    Object.entries(state.cards).map(([id, card]) => [id, unsentCardIds.has(id) ? withUnsentEdits(card, unsent) : card]),
  )), [state.cards, unsent, unsentCardIds]);
  const pageEntries = useMemo(() => entries.map(item => (item.operation === 'update'
    ? { ...item, fields: withoutDecided(item.entry.cardUserId, pendingFieldsOf(item.entry), unsent.decisions) }
    : item
  )).filter(({ operation, entry, fields }) => (
    operation === 'create' || !unsentCardIds.has(entry.cardUserId) || Object.keys(fields).length > 0
  )), [entries, unsent, unsentCardIds]);
  const currentPage = Math.min(page, totalPages);
  const loading = state.status === 'loading';
  const actionsBusy = busy || loading;
  const listCardProps = { ...cardProps, setUsers: setReviewCards };

  const changePage = nextPage => {
    onPageChange(nextPage);
    headerRef.current?.scrollIntoView?.({ block: 'start' });
  };

  const reviewCreate = (entry, action, successMessage, failureMessage) => runAction(
    entry.reservedCardId,
    () => profileProposalService.reviewDraft({
      operation: 'create', action, cardId: entry.reservedCardId, creatorUid: entry.createdBy,
      expectedRevision: entry.revision, expected: entry, ...(action === 'accept' && { finalData: entry.data }),
    }),
    successMessage,
    failureMessage,
  );

  return (
    <Wrap>
      <QueueHeader ref={headerRef}>
        <QueueTitle>
          Черга пропозицій
          {state.count > 0 && (
            <ToolCount>{state.count}</ToolCount>
          )}
        </QueueTitle>
        <QueueSpacer />
        <ToolButton type="button" onClick={refresh} disabled={actionsBusy}>
          {state.status === 'loading' ? 'Читаємо…' : 'Оновити'}
        </ToolButton>
      </QueueHeader>

      {loading && <ToolDrawerNote>Читаємо пропозиції…</ToolDrawerNote>}

      {state.status === 'error' && (
        <ToolDrawerNote>
          Не вдалося прочитати чергу: {state.error}. {RULES_DEPLOY_HINT}.
        </ToolDrawerNote>
      )}

      {state.status === 'ready' && pageEntries.length === 0 && (
        <ToolDrawerNote>Пропозицій на розгляд немає.</ToolDrawerNote>
      )}

      {pageEntries.map(({ operation, key, entry, fields, targetDraft, projection }) => operation === 'create' ? (
        <CreateCard
          key={`${operation}:${key}`}
          entry={entry}
          card={cards[entry.reservedCardId]}
          cardProps={listCardProps}
          authorNames={state.authorNames}
          busy={actionsBusy}
          readOnly={readOnly || unsentCardIds.has(entry.reservedCardId)}
          onOpen={cardId => openEntry(cardId, onOpenDraft)}
          onAccept={draft => reviewCreate(draft, 'accept', 'Анкету створено', 'Не вдалося створити анкету')}
          onReject={draft => reviewCreate(draft, 'reject', 'Чернетку повернуто автору', 'Не вдалося повернути чернетку')}
        />
      ) : (
        <OverlayCard
          key={`${operation}:${key}`}
          entry={entry}
          fields={fields}
          projection={projection}
          card={cards[entry.cardUserId]}
          cardProps={listCardProps}
          targetDraft={targetDraft}
          authorNames={state.authorNames}
          busy={actionsBusy}
          readOnly={readOnly || unsentCardIds.has(entry.cardUserId)}
          onAcceptAll={acceptAll}
          onDiscardAll={discardAll}
          onOpen={cardId => openEntry(cardId, onOpenCard)}
        />
      ))}

      <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={changePage} />
    </Wrap>
  );
};

export default ProposalReviewQueue;
