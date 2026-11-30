// Спільний перемикач кейсів для Invoice Builder і Documents Builder (30.11, за мокапом власниці
// продукту). Звичайний стан - компактна картка активного кейса; дотик відкриває список із
// пошуком (поповер на широкому екрані, шторка знизу на телефоні). Компонент нічого не зберігає й
// не знає моделі даних: сторінка дає вже впорядковані `items` і сама вирішує, що робить вибір.
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import { Link, useInRouterContext } from 'react-router-dom';

// Українські форми множини: 1 інвойс, 2 інвойси, 5 інвойсів (11-14 - завжди «багато»).
export const pluralUk = (count, [one, few, many]) => {
  const n = Math.abs(Number(count) || 0);
  const lastTwo = n % 100;
  const last = n % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
};

// Ініціали з перших літер перших двох слів назви кейса. Слово - те, що починається з літери чи
// цифри: «MediBridge (Katsura case)» дає «MK», а не «M(».
const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
export const buildInitials = name => (String(name || '').match(WORD_RE) || [])
  .slice(0, 2)
  .map(word => word.charAt(0).toUpperCase())
  .join('');

// Підпис швидкого чіпа - останнє слово назви (прізвище платника). Уточнення в дужках
// («MediBridge (Katsura case)») пропускаємо: «case)» нічого не каже.
const lastWord = text => {
  const plain = String(text || '').replace(/\([^)]*\)?/g, ' ');
  const words = plain.match(WORD_RE) || String(text || '').match(WORD_RE) || [];
  return words[words.length - 1] || '';
};

const Wrap = styled.div`
  position: relative;
  display: grid;
  gap: 8px;
`;

const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

const Label = styled.div`
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--km-muted);
  span { font-weight: 500; letter-spacing: 0; text-transform: none; margin-left: 6px; }
`;

const IconButton = styled.button`
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--km-text);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  &:hover, &[aria-expanded='true'] { background: var(--km-fill); }
  &:focus-visible { outline: 2px solid var(--km-accent); outline-offset: 1px; }
`;

const Avatar = styled.span`
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  border-radius: 50%;
  background: var(--km-accent-light);
  color: var(--km-accent-text);
  font-size: ${({ $size }) => ($size >= 40 ? 14 : 12)}px;
  font-weight: 700;
`;

const Card = styled.button`
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--km-border);
  border-radius: 12px;
  background: var(--km-card, #fff);
  color: var(--km-text);
  text-align: left;
  cursor: pointer;
  font: inherit;
  &:hover { background: var(--km-fill); }
  &:focus-visible { outline: 2px solid var(--km-accent); outline-offset: 1px; }
`;

const CardText = styled.span`
  flex: 1 1 auto;
  min-width: 0;
  display: grid;
  gap: 2px;
`;

const Title = styled.span`
  font-size: ${({ $small }) => ($small ? 13 : 15)}px;
  font-weight: ${({ $small }) => ($small ? 600 : 700)};
  overflow-wrap: anywhere;
  ${({ $draft }) => $draft && css`font-style: italic; color: var(--km-muted);`}
`;

const Subtitle = styled.span`
  font-size: ${({ $small }) => ($small ? 11 : 12)}px;
  color: var(--km-muted);
  overflow-wrap: anywhere;
`;

const Chevron = styled.span`
  flex: 0 0 auto;
  color: var(--km-muted);
  transition: transform 0.15s ease;
  transform: rotate(${({ $open }) => ($open ? 180 : 0)}deg);
  @media (prefers-reduced-motion: reduce) { transition: none; }
`;

const ChipRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const Chip = styled.button`
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 4px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  background: var(--km-fill);
  color: var(--km-text);
  ${({ $active }) => $active && css`background: var(--km-text); color: #fff;`}
  ${({ $dashed }) => $dashed && css`
    background: transparent;
    border: 1px dashed var(--km-accent);
    color: var(--km-accent-text);
  `}
  &:focus-visible { outline: 2px solid var(--km-accent); outline-offset: 1px; }
`;

const Backdrop = styled.div`
  display: none;
  @media (max-width: 600px) {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 1000;
    background: rgba(0, 0, 0, 0.32);
  }
`;

const panelSurface = css`
  background: var(--km-card, #fff);
  color: var(--km-text);
  border: 1px solid var(--km-border);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
`;

const Panel = styled.div`
  ${panelSurface}
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 50;
  display: grid;
  gap: 8px;
  padding: 10px;
  border-radius: 12px;
  max-height: min(70vh, 520px);
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  @media (max-width: 600px) {
    position: fixed;
    top: auto;
    bottom: 0;
    z-index: 1001;
    max-height: 80vh;
    border-radius: 16px 16px 0 0;
    padding: 12px 12px calc(12px + env(safe-area-inset-bottom, 0px));
  }
`;

// Поповер прив'язаний до картки, а не до всього блоку: інакше він відкривався б під
// children/footer і відривався від того, що його відкрило.
const CardAnchor = styled.div`
  position: relative;
`;

const SearchInput = styled.input`
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--km-fill);
  color: var(--km-text);
  font: inherit;
  font-size: 13px;
  &:focus { outline: none; border-color: var(--km-accent); }
`;

const List = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  min-height: 0;
  &:focus { outline: none; }
`;

const Option = styled.li`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px;
  border-radius: 8px;
  cursor: pointer;
  ${({ $selected }) => $selected && css`background: var(--km-accent-light);`}
  ${({ $highlighted }) => $highlighted && css`box-shadow: inset 0 0 0 2px var(--km-accent);`}
  &:hover { background: ${({ $selected }) => ($selected ? 'var(--km-accent-light)' : 'var(--km-fill)')}; }
`;

const Empty = styled.li`
  padding: 12px 8px;
  font-size: 13px;
  color: var(--km-muted);
`;

const IssuesBadge = styled.span`
  flex: 0 0 auto;
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--km-danger, #c0392b);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  text-align: center;
`;

const OkMark = styled.span`
  flex: 0 0 auto;
  color: var(--km-success, #2e7d4f);
  font-weight: 700;
`;

const SelectedMark = styled.span`
  flex: 0 0 auto;
  color: var(--km-accent-text);
  font-weight: 700;
`;

const primaryActionCss = css`
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 0;
  border-radius: 10px;
  background: var(--km-action, var(--km-accent));
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  text-align: center;
  text-decoration: none;
  cursor: pointer;
  &:focus-visible { outline: 2px solid var(--km-text); outline-offset: 2px; }
`;

const PrimaryButton = styled.button`${primaryActionCss}`;
const PrimaryLink = styled(Link)`${primaryActionCss}`;
const PrimaryAnchor = styled.a`${primaryActionCss}`;

const Menu = styled.div`
  ${panelSurface}
  position: absolute;
  top: 36px;
  right: 0;
  z-index: 60;
  min-width: 200px;
  padding: 4px;
  border-radius: 10px;
  display: grid;
`;

const menuItemCss = css`
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: ${({ $danger }) => ($danger ? 'var(--km-danger, #c0392b)' : 'var(--km-text)')};
  font: inherit;
  font-size: 13px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  &:hover, &:focus-visible { background: var(--km-fill); outline: none; }
`;

const MenuButton = styled.button`${menuItemCss}`;
const MenuLink = styled(Link)`${menuItemCss}`;
const MenuAnchor = styled.a`${menuItemCss}`;

const MenuSeparator = styled.div`
  height: 1px;
  margin: 4px 0;
  background: var(--km-border);
`;

// Посилання всередині роутера - Link (без перезавантаження сторінки), поза ним (тести Invoice
// Builder монтують сторінку без роутера) - звичайний <a>.
const ActionLink = ({ href, inRouter, LinkComponent, AnchorComponent, ...rest }) => (inRouter
  ? <LinkComponent to={href} {...rest} />
  : <AnchorComponent href={href} {...rest} />);

const CaseSwitcher = ({
  label,
  counterText,
  items = [],
  activeId,
  onSelect,
  searchPlaceholder = 'Пошук кейса…',
  filters,
  primaryAction,
  menuActions = [],
  quickChips = false,
  children,
  footer,
}) => {
  const inRouter = useInRouterContext();
  const baseId = useId();
  const listId = `${baseId}-list`;
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filterId, setFilterId] = useState(filters?.[0]?.id || '');
  const [highlighted, setHighlighted] = useState(0);
  const cardRef = useRef(null);
  const panelRef = useRef(null);
  const searchRef = useRef(null);
  const menuRef = useRef(null);
  const menuButtonRef = useRef(null);

  const activeItem = items.find(item => String(item.id) === String(activeId)) || null;

  const activeFilter = filters?.find(filter => filter.id === filterId) || null;
  const needle = query.trim().toLowerCase();
  const visibleItems = useMemo(() => items.filter(item => {
    if (activeFilter?.predicate && !activeFilter.predicate(item)) return false;
    if (!needle) return true;
    return `${item.title || ''} ${item.subtitle || ''}`.toLowerCase().includes(needle);
  }), [items, activeFilter, needle]);

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery('');
    if (returnFocus) cardRef.current?.focus();
  }, []);

  const openList = () => {
    setMenuOpen(false);
    const activeIndex = items.findIndex(item => String(item.id) === String(activeId));
    setHighlighted(Math.max(0, activeIndex));
    setOpen(true);
  };

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    setHighlighted(current => Math.min(current, Math.max(0, visibleItems.length - 1)));
  }, [visibleItems.length]);

  // Закриття кліком поза списком / меню. Слухаємо mousedown, щоб клік по картці, який список
  // відкриває, не закривав його тією самою подією.
  useEffect(() => {
    if (!open && !menuOpen) return undefined;
    const handlePointer = event => {
      if (open && !panelRef.current?.contains(event.target) && !cardRef.current?.contains(event.target)) close();
      if (menuOpen && !menuRef.current?.contains(event.target) && !menuButtonRef.current?.contains(event.target)) setMenuOpen(false);
    };
    const handleKey = event => {
      if (event.key !== 'Escape') return;
      if (menuOpen) {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      } else if (open) {
        close(true);
      }
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, menuOpen, close]);

  const selectItem = item => {
    if (!item) return;
    close(true);
    if (String(item.id) !== String(activeId)) onSelect?.(item.id);
  };

  const handleListKeyDown = event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlighted(current => Math.min(current + 1, visibleItems.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlighted(current => Math.max(current - 1, 0));
    } else if (event.key === 'Home' && event.currentTarget !== searchRef.current) {
      event.preventDefault();
      setHighlighted(0);
    } else if (event.key === 'End' && event.currentTarget !== searchRef.current) {
      event.preventDefault();
      setHighlighted(Math.max(0, visibleItems.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      selectItem(visibleItems[highlighted]);
    }
  };

  useEffect(() => {
    if (!open) return;
    const node = document.getElementById(`${baseId}-opt-${highlighted}`);
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' });
  }, [open, highlighted, baseId]);

  // Небезпечна дія завжди остання, щоб до неї не потрапляли одним промахом.
  const orderedMenuActions = useMemo(() => [
    ...menuActions.filter(action => !action.danger),
    ...menuActions.filter(action => action.danger),
  ], [menuActions]);

  const runMenuAction = action => {
    setMenuOpen(false);
    action.onClick?.();
  };

  const renderStatus = item => {
    if (item.issuesCount === undefined || item.issuesCount === null) return null;
    if (item.issuesCount > 0) {
      return (
        <IssuesBadge aria-label={`Незаповнених полів: ${item.issuesCount}`}>{item.issuesCount}</IssuesBadge>
      );
    }
    return <OkMark aria-label="Заповнено">✓</OkMark>;
  };

  const renderPrimaryAction = () => {
    if (!primaryAction) return null;
    if (primaryAction.href) {
      return (
        <ActionLink
          href={primaryAction.href}
          inRouter={inRouter}
          LinkComponent={PrimaryLink}
          AnchorComponent={PrimaryAnchor}
          onClick={() => close()}
        >
          {primaryAction.label}
        </ActionLink>
      );
    }
    return (
      <PrimaryButton type="button" onClick={() => { close(); primaryAction.onClick?.(); }}>
        {primaryAction.label}
      </PrimaryButton>
    );
  };

  const displayTitle = item => (item?.isDraft ? 'Без імені' : (item?.title || ''));
  const quickItems = quickChips ? items.slice(0, 3) : [];

  return (
    <Wrap>
      <HeaderRow>
        <Label>
          {label}
          {counterText ? <span>{counterText}</span> : null}
        </Label>
        {orderedMenuActions.length ? (
          <div style={{ position: 'relative' }}>
            <IconButton
              ref={menuButtonRef}
              type="button"
              aria-label="Дії з кейсом"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => { close(); setMenuOpen(current => !current); }}
            >
              ⋯
            </IconButton>
            {menuOpen ? (
              <Menu ref={menuRef} role="menu" aria-label="Дії з кейсом">
                {orderedMenuActions.map((action, index) => {
                  const separator = action.danger && index > 0 && !orderedMenuActions[index - 1].danger
                    ? <MenuSeparator role="separator" /> : null;
                  const common = { role: 'menuitem', $danger: Boolean(action.danger) };
                  return (
                    <React.Fragment key={action.id}>
                      {separator}
                      {action.href ? (
                        <ActionLink
                          href={action.href}
                          inRouter={inRouter}
                          LinkComponent={MenuLink}
                          AnchorComponent={MenuAnchor}
                          onClick={() => setMenuOpen(false)}
                          {...common}
                        >
                          {action.label}
                        </ActionLink>
                      ) : (
                        <MenuButton type="button" onClick={() => runMenuAction(action)} {...common}>
                          {action.label}
                        </MenuButton>
                      )}
                    </React.Fragment>
                  );
                })}
              </Menu>
            ) : null}
          </div>
        ) : null}
      </HeaderRow>

      <CardAnchor>
        <Card
          ref={cardRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => (open ? close() : openList())}
        >
          <Avatar $size={40} aria-hidden="true">{activeItem?.initials || '—'}</Avatar>
          <CardText>
            <Title $draft={activeItem?.isDraft}>{activeItem ? displayTitle(activeItem) : 'Немає кейсів'}</Title>
            {activeItem?.subtitle ? <Subtitle>{activeItem.subtitle}</Subtitle> : null}
          </CardText>
          <Chevron $open={open} aria-hidden="true">▾</Chevron>
        </Card>

        {open ? (
          <>
            <Backdrop aria-hidden="true" />
            <Panel ref={panelRef} role="dialog" aria-label={`${label}: вибір`}>
              <SearchInput
                ref={searchRef}
                type="search"
                value={query}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                aria-controls={listId}
                aria-activedescendant={visibleItems.length ? `${baseId}-opt-${highlighted}` : undefined}
                onChange={event => { setQuery(event.target.value); setHighlighted(0); }}
                onKeyDown={handleListKeyDown}
              />
              {filters?.length ? (
                <ChipRow>
                  {filters.map(filter => {
                    const count = filter.predicate ? items.filter(filter.predicate).length : items.length;
                    return (
                      <Chip
                        key={filter.id}
                        type="button"
                        aria-pressed={filter.id === filterId}
                        $active={filter.id === filterId}
                        onClick={() => { setFilterId(filter.id); setHighlighted(0); }}
                      >
                        {`${filter.label} · ${count}`}
                      </Chip>
                    );
                  })}
                </ChipRow>
              ) : <div />}
              <List
                id={listId}
                role="listbox"
                tabIndex={-1}
                aria-label={label}
                aria-activedescendant={visibleItems.length ? `${baseId}-opt-${highlighted}` : undefined}
                onKeyDown={handleListKeyDown}
              >
                {visibleItems.length ? visibleItems.map((item, index) => {
                  const selected = String(item.id) === String(activeId);
                  return (
                    <Option
                      key={item.id}
                      id={`${baseId}-opt-${index}`}
                      role="option"
                      aria-selected={selected}
                      $selected={selected}
                      $highlighted={index === highlighted}
                      onMouseEnter={() => setHighlighted(index)}
                      onClick={() => selectItem(item)}
                    >
                      <Avatar $size={32} aria-hidden="true">{item.initials || '—'}</Avatar>
                      <CardText>
                        <Title $small $draft={item.isDraft}>{displayTitle(item)}</Title>
                        {item.subtitle ? <Subtitle $small>{item.subtitle}</Subtitle> : null}
                      </CardText>
                      {renderStatus(item)}
                      {selected ? <SelectedMark aria-hidden="true">✓</SelectedMark> : null}
                    </Option>
                  );
                }) : <Empty>Нічого не знайдено</Empty>}
              </List>
              {renderPrimaryAction()}
            </Panel>
          </>
        ) : null}
      </CardAnchor>

      {quickItems.length ? (
        <ChipRow aria-label="Останні кейси">
          {quickItems.map(item => {
            const active = String(item.id) === String(activeId);
            return (
              <Chip
                key={item.id}
                type="button"
                aria-pressed={active}
                $active={active}
                title={displayTitle(item)}
                onClick={() => { if (!active) onSelect?.(item.id); }}
              >
                {item.chipLabel || (item.isDraft ? 'Без імені' : lastWord(item.title)) || '—'}
              </Chip>
            );
          })}
          {primaryAction?.onClick ? (
            <Chip type="button" $dashed onClick={primaryAction.onClick}>+ Новий</Chip>
          ) : null}
        </ChipRow>
      ) : null}

      {children}
      {footer}
    </Wrap>
  );
};

export default CaseSwitcher;
