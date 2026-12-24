// Адмінська черга чернеток нових анкет і доповнень до наявних.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RULES_DEPLOY_HINT } from '../utils/rulesDeployHint';
import toast from 'react-hot-toast';
import styled from 'styled-components';

import {
  buildOverlayFieldEntries,
  listPendingOverlayCards,
  sortOverlaysByAppliedOrder,
} from 'utils/multiAccountEdits';
import { INDEXABLE_DRAFT_STATUSES } from 'utils/profileDraftIndexing';
import { dropEntriesPresentInCard } from 'utils/listOverlayAdditions';
import { draftProposalToRecentCard } from 'utils/recentChangesList';
import { profileProposalService } from 'utils/profileProposalRepository';
import { getFieldLabel, pickerFields } from './formFields';
import { auth, database, fetchMatchingCardsByIds, fetchUsersByIds } from './config';
import { PAGE_SIZE } from './constants';
import { Pagination } from './Pagination';
import { UserCard, cardActionButtonStyle } from './UsersList';
import { btnMore } from './smallCard/btnMore';
import { hasFilledProfileDraftData } from 'utils/profileDraftContent';
import { backfillProfileDraftCards } from 'utils/profileDraftCard';
import { loadAllCreateProfileMutations } from 'utils/profileMutations';
import { ADMIN_UIDS } from 'utils/accessLevel';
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

// `coloredCard` несе зовнішні відступи списку; у рамці черги вони лишали б
// білу смугу над кольоровим блоком.
const CardBody = styled.div`
  & > div > div {
    margin-top: 0 !important;
    margin-bottom: 0 !important;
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

// Ім'я в черзі береться з картки стрічки, а не з анкети: черга показує десятки
// карток, а `matchingCards` — рівно той мінімум, який видно поза стрічкою, і
// коштує він на два порядки менше за повну анкету (docs/matching-feed-traffic.md).
const describeCard = card => {
  if (!card) return '';
  const values = [card.name, card.surname, card.surnameShort]
    .map(value => (Array.isArray(value) ? value[value.length - 1] : value))
    .map(value => String(value ?? '').trim())
    .filter(Boolean);
  return values.join(' ');
};

const getLinkedCreateDraft = (entry, activeDrafts, cards) => {
  if (cards[entry.cardUserId]) return null;
  const draft = activeDrafts.get(entry.cardUserId);
  if (!draft) return null;
  const linkedIds = Object.values(entry.recordsByEditor || {})
    .map(record => record?.proposal?.targetCreateProposalId)
    .filter(Boolean);
  return linkedIds.length === 0 || linkedIds.includes(draft.id) ? draft : null;
};

// Доповнення групуються за карткою, щоб адмін бачив усіх авторів разом.
// Для підписів достатньо карток стрічки. Повну анкету читаємо за запитом.
export const loadProposalReviewQueue = async () => {
  const [drafts, overlays] = await Promise.all([
    profileProposalService.listDrafts({ review: true, operation: 'create' }),
    listPendingOverlayCards({ includeRecords: true }),
  ]);
  // Порожня чернетка (форму відкрили й покинули) — не пропозиція: адмінові в
  // ній нема чого вирішувати. Запис лишається в базі, у черзі його немає.
  const creates = drafts.filter(draft => draft.status === 'pendingReview' && hasFilledProfileDraftData(draft.data));
  const authorIds = [
    ...creates.map(draft => draft.createdBy),
    ...overlays.flatMap(entry => Object.keys(entry.overlaysByEditor || {})),
  ];
  const [{ cards }, { cards: authorCards }] = await Promise.all([
    overlays.length ? fetchMatchingCardsByIds(overlays.map(entry => entry.cardUserId)) : { cards: {} },
    authorIds.length ? fetchMatchingCardsByIds(authorIds).catch(() => ({ cards: {} })) : { cards: {} },
  ]);
  // Автор — людина, а не uid: імʼя з його картки, а без картки — сам uid.
  const authorNames = Object.fromEntries(Object.entries(authorCards || {})
    .map(([uid, card]) => [uid, describeCard(card)])
    .filter(([, name]) => name));
  const activeDrafts = new Map(drafts.filter(draft => INDEXABLE_DRAFT_STATUSES.has(draft.status))
    .map(draft => [draft.reservedCardId, draft]));
  const entries = [
    ...creates.map(entry => ({ operation: 'create', key: entry.id, entry })),
    ...overlays.map(entry => ({
      operation: 'update', key: entry.cardUserId, entry,
      targetDraft: getLinkedCreateDraft(entry, activeDrafts, cards),
    })),
  ].sort((left, right) => (right.entry.updatedAt ?? 0) - (left.entry.updatedAt ?? 0));
  return { entries, cards, authorNames };
};

// Картки чернеток, заведених до появи `cards` (див. `utils/profileDraftCard`),
// дописує повний адмін, відкривши чергу. Раз на вкладку; запис ідемпотентний.
let draftCardsBackfilled = false;
export const backfillDraftCardsOnce = async actorUid => {
  if (draftCardsBackfilled || !ADMIN_UIDS.includes(actorUid)) return 0;
  draftCardsBackfilled = true;
  try {
    return await backfillProfileDraftCards(database, await loadAllCreateProfileMutations());
  } catch (error) {
    draftCardsBackfilled = false;
    console.warn('[ProposalReviewQueue] картки чернеток не дописано', error);
    return 0;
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

// Чернетка вже в памʼяті черги; анкети читаються повністю й повз кеш: рішення
// ухвалюють про чинні значення, а кешована картка могла відстати від бази.
const loadReviewCards = async entries => {
  const cards = {};
  entries.forEach(({ operation, entry, targetDraft }) => {
    const draft = operation === 'create' ? entry : targetDraft;
    const card = draft && draftProposalToRecentCard(draft);
    if (card) cards[card.userId] = card;
  });
  const ids = entries
    .filter(({ operation, entry }) => operation === 'update' && !cards[entry.cardUserId])
    .map(({ entry }) => entry.cardUserId);
  return ids.length ? { ...cards, ...await fetchUsersByIds(ids, { skipCache: true }) } : cards;
};

/** Картка списку з доповненнями — той самий верхній блок, що й усюди в картотеці. */
const ReviewCardBody = ({ card, loading, fields, cardProps }) => {
  const { onOpenMoreActions, ...userCardProps } = cardProps || {};
  const visibleFields = useMemo(() => (card ? dropEntriesPresentInCard(fields, card) : fields), [card, fields]);
  if (!card && loading) return <CardNote role="status">Читаємо анкету…</CardNote>;
  if (!card) {
    return (
      <CardNote role="status">
        <div>Не вдалося прочитати анкету. Запропоновані значення:</div>
        {Object.entries(fields).map(([fieldName, rows]) => (
          <div key={fieldName}>
            {labelForField(fieldName)}: {rows.map(row => (row.isDeleted ? `− ${row.value}` : row.value)).join(' · ')}
          </div>
        ))}
      </CardNote>
    );
  }
  return (
    <>
      <CardBody>
        <UserCard
          {...userCardProps}
          userData={card}
          overlayFieldAdditions={visibleFields}
          describeOtherOverlayField={labelForField}
          actions={btnMore(card, onOpenMoreActions, { ...cardActionButtonStyle, backgroundColor: '#1976d2' })}
        />
      </CardBody>
      {fields !== EMPTY_FIELDS && Object.keys(visibleFields).length === 0 && (
        <CardNote>Усі запропоновані значення вже є в анкеті.</CardNote>
      )}
    </>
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

const CreateCard = ({ entry, card, loading, cardProps, authorNames, busy, readOnly, onOpen, onAccept, onReject }) => {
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
      <ReviewCardBody card={card} loading={loading} fields={EMPTY_FIELDS} cardProps={cardProps} />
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
  entry, projection, card, loading, cardProps, targetDraft, authorNames, busy, readOnly,
  onAcceptAll, onDiscardAll, onOpen,
}) => {
  const fields = useMemo(() => pendingFieldsOf(entry), [entry]);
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
      <ReviewCardBody card={card} loading={loading} fields={fields} cardProps={cardProps} />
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
  const [state, setState] = useState({ status: 'idle', entries: [], cards: {}, error: '' });
  const [busy, setBusy] = useState(false);
  const [reviewCards, setReviewCards] = useState({});
  const [loadedEntries, setLoadedEntries] = useState(null);
  const headerRef = useRef(null);

  const refresh = useCallback(async () => {
    setState(prev => ({ ...prev, status: 'loading', error: '' }));
    try {
      const { entries, cards, authorNames } = await loadProposalReviewQueue();
      setState({ status: 'ready', entries, cards, authorNames, error: '' });
    } catch (error) {
      // Відмова читання — не порожня черга. Найчастіша причина в тому, що
      // `database.rules.json` не викотили руками: код уже вміє читати корінь,
      // база ще ні.
      setState({
        status: 'error',
        entries: [],
        cards: {},
        error: error?.code || error?.message || 'unknown',
      });
    }
  }, []);

  useEffect(() => {
    refresh();
    if (!readOnly) backfillDraftCardsOnce(auth?.currentUser?.uid);
  }, [refresh, readOnly]);

  const runAction = useCallback(async (action, successMessage, failureMessage) => {
    setBusy(true);
    try {
      await action();
      toast.success(successMessage);
      await refresh();
    } catch (error) {
      if (error?.code === 'REVISION_CONFLICT') {
        toast.error('Анкету або пропозицію вже змінено. Перевірте оновлені дані.');
      } else if (error?.code === 'DUPLICATE_PROFILE') {
        toast.error('Анкета з такими контактами вже існує. Перевірте збіг перед публікацією.');
      } else {
        toast.error(`${failureMessage}: ${error?.code || error?.message || 'unknown'}`);
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  const acceptAll = useCallback(entry => runAction(
    () => reviewAllValues(entry, 'accept'),
    'Усі доповнення картки прийнято',
    'Не вдалося прийняти доповнення',
  ), [runAction]);

  const discardAll = useCallback(entry => runAction(
    () => reviewAllValues(entry, 'reject'),
    'Усі доповнення картки видалено',
    'Не вдалося видалити доповнення',
  ), [runAction]);

  const totalPages = Math.max(1, Math.ceil(state.entries.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageEntries = useMemo(
    () => state.entries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [state.entries, currentPage],
  );

  // Повні анкети — лише для показаної сторінки: у черзі понад тисяча карток.
  useEffect(() => {
    if (!pageEntries.length) return undefined;
    let active = true;
    loadReviewCards(pageEntries).catch(error => {
      console.warn('[ProposalReviewQueue] анкети не прочитано', error);
      return {};
    }).then(cards => {
      if (!active) return;
      setReviewCards(cards);
      setLoadedEntries(pageEntries);
    });
    return () => { active = false; };
  }, [pageEntries]);
  const cardsLoading = loadedEntries !== pageEntries;
  const listCardProps = { ...cardProps, setUsers: setReviewCards };

  const changePage = nextPage => {
    onPageChange(nextPage);
    headerRef.current?.scrollIntoView?.({ block: 'start' });
  };

  const reviewCreate = (entry, action, successMessage, failureMessage) => runAction(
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
          {state.status === 'ready' && state.entries.length > 0 && (
            <ToolCount>{state.entries.length}</ToolCount>
          )}
        </QueueTitle>
        <QueueSpacer />
        <ToolButton type="button" onClick={refresh} disabled={busy || state.status === 'loading'}>
          {state.status === 'loading' ? 'Читаємо…' : 'Оновити'}
        </ToolButton>
      </QueueHeader>

      {state.status === 'loading' && <ToolDrawerNote>Читаємо пропозиції…</ToolDrawerNote>}

      {state.status === 'error' && (
        <ToolDrawerNote>
          Не вдалося прочитати чергу: {state.error}. {RULES_DEPLOY_HINT}.
        </ToolDrawerNote>
      )}

      {state.status === 'ready' && state.entries.length === 0 && (
        <ToolDrawerNote>Пропозицій на розгляд немає.</ToolDrawerNote>
      )}

      {pageEntries.map(({ operation, key, entry, targetDraft }) => operation === 'create' ? (
        <CreateCard
          key={`${operation}:${key}`}
          entry={entry}
          card={reviewCards[entry.reservedCardId]}
          loading={cardsLoading}
          cardProps={listCardProps}
          authorNames={state.authorNames}
          busy={busy}
          readOnly={readOnly}
          onOpen={onOpenDraft}
          onAccept={draft => reviewCreate(draft, 'accept', 'Анкету створено', 'Не вдалося створити анкету')}
          onReject={draft => reviewCreate(draft, 'reject', 'Чернетку повернуто автору', 'Не вдалося повернути чернетку')}
        />
      ) : (
        <OverlayCard
          key={`${operation}:${key}`}
          entry={entry}
          projection={state.cards[entry.cardUserId]}
          card={reviewCards[entry.cardUserId]}
          loading={cardsLoading}
          cardProps={listCardProps}
          targetDraft={targetDraft}
          authorNames={state.authorNames}
          busy={busy}
          readOnly={readOnly}
          onAcceptAll={acceptAll}
          onDiscardAll={discardAll}
          onOpen={onOpenCard}
        />
      ))}

      <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={changePage} />
    </Wrap>
  );
};

export default ProposalReviewQueue;
