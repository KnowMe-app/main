import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import CaseSwitcher, { buildInitials, pluralUk } from './CaseSwitcher';

const ITEMS = [
  { id: 'a', title: 'Anna Example', subtitle: 'Dublin · 2 інвойси', initials: 'AE', issuesCount: 0 },
  { id: 'b', title: 'Boris Testov', subtitle: 'Tokyo', initials: 'BT', issuesCount: 3 },
  { id: 'c', title: 'Без імені', subtitle: '', initials: '?', isDraft: true },
  { id: 'd', title: 'MediBridge (Katsura case)', subtitle: 'Japan', initials: 'MK' },
];

const renderSwitcher = (props = {}) => {
  const onSelect = jest.fn();
  const onNew = jest.fn();
  const onDelete = jest.fn();
  const onEdit = jest.fn();
  render(
    <MemoryRouter>
      <CaseSwitcher
        label="Кейс"
        counterText="1 з 4"
        items={ITEMS}
        activeId="a"
        onSelect={onSelect}
        searchPlaceholder="Пошук кейса…"
        primaryAction={{ label: '+ Новий кейс', onClick: onNew }}
        menuActions={[
          { id: 'delete', label: 'Видалити кейс…', danger: true, onClick: onDelete },
          { id: 'edit', label: 'Редагувати платників', onClick: onEdit },
        ]}
        {...props}
      />
    </MemoryRouter>,
  );
  return { onSelect, onNew, onDelete, onEdit };
};

const card = () => screen.getByRole('button', { name: /Anna Example/ });

describe('CaseSwitcher', () => {
  it('renders the active case as a compact card with label and counter', () => {
    renderSwitcher();
    expect(screen.getByText('Кейс')).toBeInTheDocument();
    expect(screen.getByText('1 з 4')).toBeInTheDocument();
    const button = card();
    expect(button).toHaveAttribute('aria-haspopup', 'listbox');
    expect(button).toHaveTextContent('Dublin · 2 інвойси');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('opens the list on click, focuses the search and marks the active option', () => {
    renderSwitcher();
    fireEvent.click(card());
    const list = screen.getByRole('listbox');
    expect(within(list).getAllByRole('option')).toHaveLength(4);
    expect(within(list).getByRole('option', { name: /Anna Example/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('searchbox', { name: 'Пошук кейса…' })).toHaveFocus();
    // Issues badge vs check vs nothing.
    expect(within(list).getByLabelText('Незаповнених полів: 3')).toBeInTheDocument();
    expect(within(list).getByLabelText('Заповнено')).toBeInTheDocument();
  });

  it('filters by title and subtitle, case-insensitively', () => {
    renderSwitcher();
    fireEvent.click(card());
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'TOKYO' } });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /Boris Testov/ })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(within(screen.getByRole('listbox')).queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Нічого не знайдено')).toBeInTheDocument();
  });

  it('applies filter chips with their counts', () => {
    renderSwitcher({
      filters: [
        { id: 'all', label: 'Усі' },
        { id: 'incomplete', label: 'Неповні', predicate: item => item.issuesCount > 0 },
      ],
    });
    fireEvent.click(card());
    expect(screen.getByRole('button', { name: 'Усі · 4' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Неповні · 1' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
  });

  it('selecting an option calls onSelect and closes the list', () => {
    const { onSelect } = renderSwitcher();
    fireEvent.click(card());
    fireEvent.click(screen.getByRole('option', { name: /Boris Testov/ }));
    expect(onSelect).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('supports arrow keys and Enter', () => {
    const { onSelect } = renderSwitcher();
    fireEvent.click(card());
    const search = screen.getByRole('searchbox');
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes on Escape and returns focus to the card', () => {
    const { onSelect } = renderSwitcher();
    fireEvent.click(card());
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(card()).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('closes on an outside click', () => {
    renderSwitcher();
    fireEvent.click(card());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('shows a draft case as «Без імені» in italics', () => {
    renderSwitcher();
    fireEvent.click(card());
    const draft = within(screen.getByRole('option', { name: /Без імені/ })).getByText('Без імені');
    expect(draft).toHaveStyle('font-style: italic');
  });

  it('runs the primary action from the list (button and link)', () => {
    const { onNew } = renderSwitcher();
    fireEvent.click(card());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '+ Новий кейс' }));
    expect(onNew).toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('renders an href primary action as a link', () => {
    renderSwitcher({ primaryAction: { label: '+ Новий кейс на сторінці Parties', href: '/parties?new=case' } });
    fireEvent.click(card());
    expect(screen.getByRole('link', { name: '+ Новий кейс на сторінці Parties' })).toHaveAttribute('href', '/parties?new=case');
  });

  it('puts the danger action last in the ⋯ menu', () => {
    const { onDelete } = renderSwitcher();
    fireEvent.click(screen.getByRole('button', { name: 'Дії з кейсом' }));
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual(['Редагувати платників', 'Видалити кейс…']);
    fireEvent.click(items[1]);
    expect(onDelete).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes the ⋯ menu on Escape', () => {
    renderSwitcher();
    fireEvent.click(screen.getByRole('button', { name: 'Дії з кейсом' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('shows quick chips for the three most recent cases plus «+ Новий»', () => {
    const { onSelect, onNew } = renderSwitcher({ quickChips: true });
    const chips = within(screen.getByLabelText('Останні кейси')).getAllByRole('button');
    expect(chips.map(chip => chip.textContent)).toEqual(['Example', 'Testov', 'Без імені', '+ Новий']);
    expect(chips[0]).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chips[1]);
    expect(onSelect).toHaveBeenCalledWith('b');
    fireEvent.click(chips[3]);
    expect(onNew).toHaveBeenCalled();
  });

  it('skips a bracketed note when naming a quick chip', () => {
    renderSwitcher({ quickChips: true, items: [ITEMS[3], ...ITEMS.slice(0, 2)], activeId: 'd' });
    const chips = within(screen.getByLabelText('Останні кейси')).getAllByRole('button');
    expect(chips[0]).toHaveTextContent('MediBridge');
  });

  it('renders children and footer under the card', () => {
    renderSwitcher({ children: <div>Плитки кейса</div>, footer: <div>Платники: Anna</div> });
    expect(screen.getByText('Плитки кейса')).toBeInTheDocument();
    expect(screen.getByText('Платники: Anna')).toBeInTheDocument();
  });

  it('works outside a router (href falls back to a plain anchor)', () => {
    render(
      <CaseSwitcher
        label="Кейс"
        items={ITEMS}
        activeId="a"
        onSelect={() => {}}
        primaryAction={{ label: 'Parties', href: '/parties' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Anna Example/ }));
    expect(screen.getByRole('link', { name: 'Parties' })).toHaveAttribute('href', '/parties');
  });
});

describe('CaseSwitcher helpers', () => {
  it('builds initials from the first two words', () => {
    expect(buildInitials('anna maria example')).toBe('AM');
    expect(buildInitials('')).toBe('');
    expect(buildInitials('MediBridge (Katsura case)')).toBe('MK');
  });

  it('picks Ukrainian plural forms', () => {
    const forms = ['інвойс', 'інвойси', 'інвойсів'];
    expect(pluralUk(1, forms)).toBe('інвойс');
    expect(pluralUk(3, forms)).toBe('інвойси');
    expect(pluralUk(5, forms)).toBe('інвойсів');
    expect(pluralUk(11, forms)).toBe('інвойсів');
    expect(pluralUk(21, forms)).toBe('інвойс');
    expect(pluralUk(24, forms)).toBe('інвойси');
  });
});
