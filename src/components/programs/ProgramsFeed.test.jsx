import '@testing-library/jest-dom';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { listPrograms } from '../../utils/donorPrograms';
import { ProgramsFeed, compactUpdatedAt } from './ProgramsFeed';

const rates = { usd: 41, eur: 48, rateDate: '2026-12-10' };
const owner = (id, name, list, programsAt = 1765400000000) => ({
  id,
  programsAt,
  card: { userId: id, name, role: 'ag' },
  programs: listPrograms(Object.fromEntries(list.map(item => [item.id, item]))),
});
const sm = (id, amount, requirements = {}) => ({ id, type: 'sm', location: 'Київ', requirements, payments: { final: { amount, currency: 'USD' } } });

const owners = [
  owner('agA', 'Агенція A', [sm('p1', 26000), sm('p2', 30000, { ageTo: 30 })]),
  owner('agB', 'Агенція B', [sm('p3', 24000)]),
  owner('agC', 'Агенція C', []),
];
const facts = { age: 31, births: 1, csections: 0 };

const renderFeed = props => render(
  <ProgramsFeed
    owners={owners}
    viewerType="sm"
    facts={facts}
    rates={rates}
    displayCurrency="USD"
    language="uk"
    sort="fit"
    renderOwnerRow={item => <div data-testid="owner-row">{item.card.name}</div>}
    {...props}
  />,
);

describe('ProgramsFeed', () => {
  it('рейка — чотири сортування в одному рядку, типове «Підходять мені»', () => {
    const onSortChange = jest.fn();
    renderFeed({ onSortChange });
    const chips = within(screen.getByRole('group', { name: 'Сортувати' })).getAllByRole('button');
    expect(chips.map(chip => chip.textContent)).toEqual(['Підходять мені', 'Нові', 'З доплатами', 'Гарантовано']);
    expect(chips[0]).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chips[3]);
    expect(onSortChange).toHaveBeenCalledWith('guaranteed');
  });

  it('агенція під програмою — посилання «усі програми», поруч дата оновлення', () => {
    renderFeed({ ownerHref: id => `/agency/${id}` });
    const match = screen.getByTestId('program-feed-group-match');
    const links = within(match).getAllByTestId('program-feed-owner-link');
    expect(links[0]).toHaveAttribute('href', '/agency/agA');
    expect(links[0]).toHaveTextContent('Агенція A· усі програми ›');
    within(match).getAllByTestId('program-feed-owner').forEach(node => {
      expect(within(node).getByTestId('program-feed-updated')).toHaveTextContent(/^оновлено/);
    });
  });

  it('картка стрічки — «Деталі програми ›» розгортає, «Згорнути ▲» згортає', () => {
    renderFeed({ onHideProgram: jest.fn() });
    const row = within(screen.getByTestId('program-feed-group-match')).getAllByTestId('program-list-item')[0];
    const toggle = within(row).getByTestId('program-details-toggle');
    expect(toggle).toHaveTextContent('Деталі програми ›');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent('Згорнути ▲');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(row).getByTestId('program-feed-hide')).toHaveTextContent('Не цікаво');
  });

  it('групи за збігом, «Не підходять» згорнуто, агенція — під назвою програми', () => {
    renderFeed();
    expect(screen.getByTestId('programs-feed-summary')).toHaveTextContent('Вам підходять 2 з 3 програм');
    const match = screen.getByTestId('program-feed-group-match');
    expect(within(match).getAllByTestId('program-feed-owner').map(node => node.textContent)).toEqual([
      expect.stringContaining('Агенція A'),
      expect.stringContaining('Агенція B'),
    ]);
    expect(within(match).getByTestId('program-best')).toBeInTheDocument();
    const mismatch = screen.getByTestId('program-feed-group-mismatch');
    expect(within(mismatch).queryAllByTestId('program-list-item')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('program-feed-mismatch-toggle'));
    expect(within(mismatch).getAllByTestId('program-list-item')).toHaveLength(1);
  });

  it('«Не цікаво» ховає програму, схована — лічильником з поверненням', () => {
    const onHideProgram = jest.fn();
    const onRestorePrograms = jest.fn();
    const { rerender } = renderFeed({ onHideProgram, onRestorePrograms });
    fireEvent.click(screen.getAllByTestId('program-feed-hide')[0]);
    expect(onHideProgram).toHaveBeenCalledWith('agA:p1');
    rerender(
      <ProgramsFeed owners={owners} viewerType="sm" facts={facts} rates={rates} displayCurrency="USD" language="uk" sort="fit"
        hiddenProgramKeys={new Set(['agA:p1'])} onHideProgram={onHideProgram} onRestorePrograms={onRestorePrograms} />,
    );
    fireEvent.click(screen.getByTestId('program-feed-restore'));
    expect(onRestorePrograms).toHaveBeenCalled();
  });

  it('агенції без програм — у кінці, схована агенція зникає лише звідти', () => {
    renderFeed({ hiddenOwnerIds: new Set(['agA']) });
    expect(screen.getByTestId('program-feed-owners')).toHaveTextContent('Агенції без програм для вас');
    expect(screen.getAllByTestId('owner-row').map(node => node.textContent)).toEqual(['Агенція C']);
    // Програми схованої агенції A на місці.
    expect(screen.getAllByTestId('program-feed-owner').some(node => node.textContent.includes('Агенція A'))).toBe(true);
  });

  it('усі агенції порції сховано — «Показати ще агенції» лишається', () => {
    const onShowMoreOwners = jest.fn();
    renderFeed({ hiddenOwnerIds: new Set(['agC']), hasMoreOwners: true, onShowMoreOwners });
    expect(screen.queryAllByTestId('owner-row')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('program-feed-owners-more'));
    expect(onShowMoreOwners).toHaveBeenCalled();
  });

  it('дата оновлення без поточного року — рядок агенції коротший', () => {
    const now = new Date(2026, 11, 11, 12).getTime();
    expect(compactUpdatedAt(new Date(2026, 9, 4).getTime(), 'uk', now)).toBe('оновлено 04.10');
    expect(compactUpdatedAt(new Date(2025, 9, 4).getTime(), 'uk', now)).toBe('оновлено 04.10.2025');
    expect(compactUpdatedAt(now, 'uk', now)).toBe('оновлено сьогодні');
  });
});

describe('плашка «Доповніть анкету»', () => {
  const list = [owner('agA', 'Агенція A', [sm('p1', 26000, { ageTo: 35 }), sm('p2', 30000, { ageTo: 30, rh: '+' })])];
  const renderHint = props => render(
    <MemoryRouter>
      <ProgramsFeed owners={list} viewerType="sm" facts={{ births: 1 }} rates={rates} language="uk" sort="fit" {...props} />
    </MemoryRouter>,
  );
  beforeEach(() => window.localStorage.clear());

  it('називає, чого бракує, і веде до найчастішого поля', () => {
    renderHint();
    const hint = screen.getByTestId('program-profile-hint');
    expect(hint).toHaveTextContent('вік, резус');
    expect(within(hint).getByRole('link')).toHaveAttribute('href', '/my-profile?field=birth');
  });

  it('закрита не повертається, а програми лишаються', () => {
    const { unmount } = renderHint();
    fireEvent.click(screen.getByRole('button', { name: 'Закрити підказку' }));
    expect(screen.queryByTestId('program-profile-hint')).not.toBeInTheDocument();
    unmount();
    renderHint();
    expect(screen.queryByTestId('program-profile-hint')).not.toBeInTheDocument();
    expect(screen.getByTestId('program-feed-group-uncertain')).toBeInTheDocument();
  });

  it('за ІМТ веде до того з двох полів, якого бракує', () => {
    const bmiOwners = [owner('agA', 'Агенція A', [sm('p1', 26000, { bmiMax: 28 })])];
    const { unmount } = renderHint({ owners: bmiOwners, facts: { births: 1 } });
    expect(within(screen.getByTestId('program-profile-hint')).getByRole('link')).toHaveAttribute('href', '/my-profile?field=height');
    unmount();
    renderHint({ owners: bmiOwners, facts: { births: 1, heightCm: 165 } });
    expect(within(screen.getByTestId('program-profile-hint')).getByRole('link')).toHaveAttribute('href', '/my-profile?field=weight');
  });

  it('повної анкети не турбує', () => {
    renderHint({ facts: { age: 29, rh: '+', births: 1 } });
    expect(screen.queryByTestId('program-profile-hint')).not.toBeInTheDocument();
  });
});
