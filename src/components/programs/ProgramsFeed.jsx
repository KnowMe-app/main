import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { listProgramDifferences } from '../../utils/donorPrograms';
import {
  buildProgramFeed,
  PROGRAM_FEED_SORTS,
  PROGRAM_FEED_SORT_LABELS,
} from '../../utils/programFeed';
import { uiText } from '../../utils/uiTranslations';
import { ProgramCurrencySwitch, ProgramListItem, describeProgramsUpdatedAt } from './ProgramsView';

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
  max-width: 760px;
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

const List = styled.ol`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

const Meta = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  font-size: 13px;
  color: ${MUTED};
  > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  a { color: inherit; font-weight: 600; text-decoration: none; }
`;

const QuietButton = styled.button`
  flex: 0 0 auto;
  min-height: 32px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: ${MUTED};
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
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

// «оновлено 04.10» замість «оновлено 04.10.2026»: рядок агенції під
// програмою мусить влазити в один рядок поруч із «Не цікаво». Рік лишається,
// коли він не поточний.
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

// Шириною з колонку програм (760px): на десктопі на всю ширину перемикач
// двох слів розтягувався до 1200px і не стояв над списком.
const Tabs = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  width: 100%;
  max-width: 760px;
  box-sizing: border-box;
  gap: 4px;
  padding: 4px;
  margin-bottom: 12px;
  border-radius: 14px;
  background: color-mix(in srgb, ${TEXT} 7%, ${CARD_BG});
`;

const Tab = styled.button`
  min-height: 40px;
  border: 0;
  border-radius: 11px;
  background: ${({ $active }) => ($active ? CARD_BG : 'transparent')};
  box-shadow: ${({ $active }) => ($active ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none')};
  color: ${({ $active }) => ($active ? TEXT : MUTED)};
  font: inherit;
  font-size: 15px;
  font-weight: ${({ $active }) => ($active ? 600 : 500)};
  cursor: pointer;
`;

/** «Програми | Агенції» над стрічкою донорки й СМ. */
export const MatchingFeedTabs = ({ value, onChange, language }) => (
  <Tabs role="tablist" aria-label={uiText('Що показати', language)} data-testid="matching-feed-tabs">
    {[['programs', 'Програми'], ['agencies', 'Агенції']].map(([key, label]) => (
      <Tab
        key={key}
        type="button"
        role="tab"
        aria-selected={value === key}
        $active={value === key}
        data-testid={`matching-feed-tab-${key}`}
        onClick={() => onChange?.(key)}
      >
        {uiText(label, language)}
      </Tab>
    ))}
  </Tabs>
);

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
  const feed = useMemo(() => buildProgramFeed({
    owners, viewerType, facts, rates, sort, hiddenProgramKeys, hiddenOwnerIds,
  }), [facts, hiddenOwnerIds, hiddenProgramKeys, owners, rates, sort, viewerType]);
  // Назва програми — чим вона відрізняється від сусідніх того ж типу в своїй
  // агенції, як і в картці агенції (`programRowTitle`).
  const differencesByOwner = useMemo(() => new Map(owners.map(owner => [
    owner.id,
    listProgramDifferences((owner.programs || []).filter(program => !viewerType || program.type === viewerType)),
  ])), [owners, viewerType]);

  const toggle = item => {
    const next = openKey === item.key ? '' : item.key;
    setOpenKey(next);
    if (next && item.card) onRequestContacts?.(item.card);
  };

  const renderItem = item => {
    const updated = compactUpdatedAt(item.updatedAt, language);
    const name = ownerName(item.card);
    const href = ownerHref?.(item.ownerId) || '';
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
        meta={(
          <Meta data-testid="program-feed-owner">
            <span>
              {href && name ? <a href={href}>{name}</a> : name}
              {name && updated ? ' · ' : ''}
              {updated}
            </span>
            {onHideProgram ? (
              <QuietButton
                type="button"
                data-testid="program-feed-hide"
                aria-label={uiText('Сховати цю програму', language)}
                onClick={event => { event.stopPropagation(); onHideProgram(item.key); }}
              >
                ✕ {uiText('Не цікаво', language)}
              </QuietButton>
            ) : null}
          </Meta>
        )}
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
