import React, { useMemo, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import styled from 'styled-components';
import { listProgramDifferences } from '../../utils/donorPrograms';
import {
  buildProgramFeed,
  closeProfileHint,
  isProfileHintClosed,
  PROGRAM_FEED_SORTS,
  PROGRAM_FEED_SORT_LABELS,
  summarizeFeedGaps,
} from '../../utils/programFeed';
import { uiText } from '../../utils/uiTranslations';
import { ProgramCurrencySwitch, ProgramListItem, describeProgramsUpdatedAt, describeUnknownRequirements } from './ProgramsView';

/**
 * Вкладка «Програми» на `/matching` (11.12, на прохання власниці продукту):
 * програми всіх агенцій одним списком для донорки й сурогатної мами.
 * Алгоритм — `utils/programFeed` (один на обидві ролі); тут лише показ.
 *
 * Порядок екрана: рейка сортування в один рядок → «Вам підходять N з M» →
 * групи («Підходять вам», «Можуть підходити», «Підійдуть пізніше»; «Не
 * підходять» згорнуто) → «Ви сховали програм: N · Показати» → «Агенції без
 * опублікованих програм» (рядки стрічки зі звичайними контактами й «Не
 * цікаво» агенції — `renderOwnerRow`). Програма розгортається тими самими
 * деталями, що в картці агенції, разом із «Написати про цю програму».
 */

const ACCENT = 'var(--matching-accent, var(--km-accent, #C9600F))';
const BORDER = 'var(--matching-card-border, var(--km-border, #E8E8E2))';
const TEXT = 'var(--matching-header-text, var(--km-text, #1A1A1A))';
const CARD_BG = 'var(--matching-card-bg, var(--km-surface, #FFFFFF))';
const MUTED = `color-mix(in srgb, ${TEXT} 66%, ${CARD_BG})`;

const Wrap = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: ${TEXT};
`;

// Програми — однією колонкою, яку зручно читати: на десктопі рядок на всю
// ширину відносив суму на 1 100 px від назви, а кнопку «Написати» — на 1 200.
const ProgramsColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
`;

// Агенції без програм — сіткою, як стрічка «Агенцій» на десктопі.
const OwnersGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  gap: 12px;
  align-items: start;
`;

const SortRail = styled.div`
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
`;

const SortChip = styled.button`
  flex: 0 0 auto;
  min-height: 36px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid ${({ $active }) => ($active ? ACCENT : BORDER)};
  background: ${({ $active }) => ($active ? ACCENT : CARD_BG)};
  color: ${({ $active }) => ($active ? '#FFFFFF' : TEXT)};
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
`;

const Toolbar = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

// М'яке нагадування, а не вимога: тихе тло, одна дія й «✕», після якого
// плашка не повертається (`closeProfileHint`).
const ProfileHint = styled.aside`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 4px 10px 14px;
  border: 1px solid ${BORDER};
  border-radius: 14px;
  background: ${CARD_BG};
  font-size: 13.5px;
  line-height: 1.45;
  div { flex: 1 1 auto; min-width: 0; padding: 4px 0; }
  a { display: inline-block; margin-top: 4px; color: var(--km-accent-text, #9A470A); font-weight: 600; text-decoration: none; }
  a:hover, a:focus-visible { text-decoration: underline; }
  button {
    flex: 0 0 auto;
    width: 40px;
    height: 40px;
    border: 0;
    background: transparent;
    color: ${MUTED};
    font: inherit;
    font-size: 15px;
    cursor: pointer;
  }
`;

const PROFILE_HINT_FIELDS = 4;

const Summary = styled.p`
  margin: 0;
  font-size: 14px;
  line-height: 1.4;
`;

const GroupHead = styled.h3`
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 0 0;
  font-size: 15px;
  font-weight: 600;
  &::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${({ $dot }) => $dot};
  }
  span { color: ${MUTED}; font-weight: 500; }
`;

// Програми — тією ж сіткою, що й агенції без програм під ними (11.12, огляд
// наживо на 1280 px): колонка до 760 px стояла ліворуч, а пошук і агенції
// йшли на всю ширину — краї не збігались, праворуч було порожньо. Картка
// ~400 px — та сама, що на телефоні й у мокапі: сума поруч із назвою.
const List = styled.ol`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  align-items: start;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

// Агенція під програмою — помітне посилання, а не сірий підпис: читачка
// має бачити, що дотик відкриє картку агенції з усіма її програмами
// (11.12, на прохання власниці продукту). Дату оновлення тут поки не
// показуємо — програм мало, вона лише займала рядок.
const OwnerLink = styled.a`
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  max-width: 100%;
  padding: 2px 0;
  color: var(--km-accent-text, #9A470A);
  text-decoration: none;
  white-space: nowrap;
  b { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
  span { flex: 0 0 auto; font-weight: 500; }
  &:hover b, &:focus-visible b { text-decoration: underline; }
`;

const OwnerLine = styled.span`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 8px;
  min-width: 0;
  small { font-size: 12px; font-weight: 400; color: ${MUTED}; white-space: nowrap; }
`;

const GroupToggle = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  margin: 6px 0 0;
  padding: 0 12px;
  border: 1px dashed ${BORDER};
  border-radius: 14px;
  background: transparent;
  color: ${TEXT};
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  &::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${({ $dot }) => $dot};
  }
  span { color: ${MUTED}; font-weight: 500; }
  small { margin-left: auto; color: ${MUTED}; font-size: 13px; font-weight: 500; }
`;

const DashedButton = styled.button`
  min-height: 44px;
  border: 1px dashed ${BORDER};
  border-radius: 14px;
  background: transparent;
  color: ${TEXT};
  font: inherit;
  font-size: 14px;
  cursor: pointer;
`;

const Notice = styled.p`
  margin: 0;
  font-size: 13px;
  line-height: 1.4;
  color: ${MUTED};
`;

const OwnersBlock = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  padding-top: 14px;
  border-top: 1px solid ${BORDER};
`;

const GROUP_TITLES = Object.freeze({
  match: 'Підходять вам',
  uncertain: 'Можуть підходити',
  later: 'Підійдуть пізніше',
  mismatch: 'Не підходять',
});

const GROUP_DOTS = Object.freeze({
  match: 'var(--km-success, #2E9B55)',
  uncertain: '#7A8494',
  later: '#B7791F',
  mismatch: '#C8483E',
});

const ownerName = card => String(
  (Array.isArray(card?.agencyName) ? card.agencyName[card.agencyName.length - 1] : card?.agencyName)
  || (Array.isArray(card?.name) ? card.name[card.name.length - 1] : card?.name)
  || '',
).trim();

// «оновлено 04.10» замість «оновлено 04.10.2026»: у рядку стрічки тісно.
// Дата — коли агенція востаннє змінила свої програми (`programsAt`), а не
// коли додано саме цю: дати на кожну програму база не тримає.
export const compactUpdatedAt = (at, language, now = Date.now()) => {
  const text = describeProgramsUpdatedAt(at, language, now);
  const year = new Date(now).getFullYear();
  return text.replace(new RegExp(`(\\d{2}\\.\\d{2})\\.${year}\\b`), '$1');
};

const programsWord = (count, language) => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return uiText('програми', language);
  return uiText('програм', language);
};

export const ProgramsFeed = ({
  owners = [],
  status = 'ready',
  viewerType = '',
  facts = null,
  rates = null,
  displayCurrency,
  onDisplayCurrencyChange,
  timeline = null,
  language,
  sort,
  onSortChange,
  hiddenProgramKeys = null,
  onHideProgram,
  onRestorePrograms,
  hiddenOwnerIds = null,
  renderOwnerRow,
  contactFor,
  onRequestContacts,
  ownerHref,
  hasMoreOwners = false,
  onShowMoreOwners,
}) => {
  const [openKey, setOpenKey] = useState('');
  const [showMismatch, setShowMismatch] = useState(false);
  const [hintClosed, setHintClosed] = useState(isProfileHintClosed);
  const inRouter = useInRouterContext();
  const feed = useMemo(() => buildProgramFeed({
    owners, viewerType, facts, rates, sort, hiddenProgramKeys, hiddenOwnerIds,
  }), [facts, hiddenOwnerIds, hiddenProgramKeys, owners, rates, sort, viewerType]);
  // Назва програми — чим вона відрізняється від сусідніх того ж типу в своїй
  // агенції, як і в картці агенції (`programRowTitle`).
  const differencesByOwner = useMemo(() => new Map(owners.map(owner => [
    owner.id,
    listProgramDifferences((owner.programs || []).filter(program => !viewerType || program.type === viewerType)),
  ])), [owners, viewerType]);

  // Чого анкета не каже — лише те, про що питають ці програми.
  const gaps = useMemo(() => (facts && !hintClosed ? summarizeFeedGaps(feed.items, facts) : { checks: [], field: '' }), [facts, feed.items, hintClosed]);
  const gapLabels = describeUnknownRequirements(gaps.checks, language).slice(0, PROFILE_HINT_FIELDS);

  const toggle = item => {
    const next = openKey === item.key ? '' : item.key;
    setOpenKey(next);
    if (next && item.card) onRequestContacts?.(item.card);
  };

  const renderItem = item => {
    const name = ownerName(item.card);
    const href = ownerHref?.(item.ownerId) || '';
    const updated = compactUpdatedAt(item.updatedAt, language);
    return (
      <ProgramListItem
        key={item.key}
        program={item.program}
        open={openKey === item.key}
        onToggle={() => toggle(item)}
        facts={facts}
        rates={rates}
        language={language}
        differs={differencesByOwner.get(item.ownerId)?.get(item.program.id)}
        displayCurrency={displayCurrency}
        timeline={viewerType === 'ed' ? timeline : null}
        heading={false}
        best={feed.bestKey === item.key}
        contact={item.card ? contactFor?.(item.card) || null : null}
        feedCard
        onHide={onHideProgram ? () => onHideProgram(item.key) : null}
        subtitle={name || updated ? (
          <OwnerLine data-testid="program-feed-owner">
            {name && href ? (
              <OwnerLink href={href} data-testid="program-feed-owner-link">
                <b>{name}</b>
                <span>· {uiText('усі програми', language)} ›</span>
              </OwnerLink>
            ) : null}
            {name && !href ? <span>{name}</span> : null}
            {updated ? <small data-testid="program-feed-updated">{updated}</small> : null}
          </OwnerLine>
        ) : null}
      />
    );
  };

  const summary = feed.matched !== null
    ? uiText('Вам підходять {matched} з {total} {programs}', language, {
      matched: feed.matched,
      total: feed.total,
      programs: programsWord(feed.total, language),
    })
    : '';

  return (
    <Wrap data-testid="programs-feed">
      <ProgramsColumn>
      <SortRail role="group" aria-label={uiText('Сортувати', language)}>
        {PROGRAM_FEED_SORTS.map(key => (
          <SortChip
            key={key}
            type="button"
            $active={feed.sort === key}
            aria-pressed={feed.sort === key}
            data-testid={`program-feed-sort-${key}`}
            onClick={() => onSortChange?.(key)}
          >
            {uiText(PROGRAM_FEED_SORT_LABELS[key], language)}
          </SortChip>
        ))}
      </SortRail>

      {status === 'loading' && !feed.total ? <Notice data-testid="programs-feed-loading">{uiText('Збираємо програми агенцій…', language)}</Notice> : null}
      {status === 'unavailable' ? <Notice data-testid="programs-feed-unavailable">{uiText('Не вдалося зібрати програми. Подивіться вкладку «Агенції».', language)}</Notice> : null}
      {feed.total ? (
        <Toolbar>
          {summary ? <Summary data-testid="programs-feed-summary">{summary}</Summary> : <span />}
          {onDisplayCurrencyChange ? (
            <ProgramCurrencySwitch value={displayCurrency} onChange={onDisplayCurrencyChange} language={language} />
          ) : null}
        </Toolbar>
      ) : null}
      {status === 'ready' && gapLabels.length && inRouter ? (
        <ProfileHint data-testid="program-profile-hint">
          <div>
            {uiText('Доповніть анкету, щоб ми точніше показували програми, які вам підходять: {fields}.', language, { fields: gapLabels.join(', ') })}{' '}
            <Link to={gaps.field ? `/my-profile?field=${gaps.field}` : '/my-profile'}>{uiText('До анкети', language)} ›</Link>
          </div>
          <button type="button" aria-label={uiText('Закрити підказку', language)} onClick={() => { closeProfileHint(); setHintClosed(true); }}>✕</button>
        </ProfileHint>
      ) : null}
      {status === 'ready' && !feed.total ? <Notice>{uiText('Програм для вас поки немає — запитайте в агенцій нижче.', language)}</Notice> : null}

      {feed.groups.map(group => {
        if (!group.items.length) return null;
        const collapsed = group.key === 'mismatch' && !showMismatch;
        // «Не підходять» — сам заголовок і є перемикачем: окрема кнопка
        // «Показати ті, що не підходять» під ним повторювала його словами.
        let head = null;
        if (group.key === 'mismatch') {
          head = (
            <GroupToggle
              type="button"
              $dot={GROUP_DOTS.mismatch}
              aria-expanded={!collapsed}
              data-testid="program-feed-mismatch-toggle"
              onClick={() => setShowMismatch(value => !value)}
            >
              {uiText(GROUP_TITLES.mismatch, language)} <span>· {group.items.length}</span>
              <small>{collapsed ? uiText('Показати', language) : uiText('Сховати', language)}</small>
            </GroupToggle>
          );
        } else if (group.key !== 'all') {
          head = (
            <GroupHead $dot={GROUP_DOTS[group.key]}>
              {uiText(GROUP_TITLES[group.key], language)} <span>· {group.items.length}</span>
            </GroupHead>
          );
        }
        return (
          <section key={group.key} data-testid={`program-feed-group-${group.key}`}>
            {head}
            {collapsed ? null : <List style={{ marginTop: 10 }}>{group.items.map(renderItem)}</List>}
          </section>
        );
      })}

      {feed.hiddenPrograms > 0 && onRestorePrograms ? (
        <DashedButton type="button" data-testid="program-feed-restore" onClick={onRestorePrograms}>
          {uiText('Ви сховали програм: {count} · Показати', language, { count: feed.hiddenPrograms })}
        </DashedButton>
      ) : null}
      </ProgramsColumn>

      {/* Блок лишається, поки є що дочитати: коли всі агенції завантаженої
          порції приховано, «Показати ще» мусить вести до решти. */}
      {feed.ownersWithoutPrograms.length || (hasMoreOwners && onShowMoreOwners) ? (
        <OwnersBlock data-testid="program-feed-owners">
          <GroupHead $dot="#4A7BD0">
            {uiText('Агенції без програм для вас', language)}
          </GroupHead>
          <Notice>{uiText('Програм для вас вони в KnowMe не опублікували — запитайте актуальні напряму.', language)}</Notice>
          {renderOwnerRow ? (
            <OwnersGrid>
              {feed.ownersWithoutPrograms.map(owner => (
                <React.Fragment key={owner.id}>{renderOwnerRow(owner)}</React.Fragment>
              ))}
            </OwnersGrid>
          ) : null}
          {hasMoreOwners && onShowMoreOwners ? (
            <DashedButton type="button" data-testid="program-feed-owners-more" onClick={onShowMoreOwners}>
              {uiText('Показати ще агенції', language)}
            </DashedButton>
          ) : null}
        </OwnersBlock>
      ) : null}
    </Wrap>
  );
};

export default ProgramsFeed;
