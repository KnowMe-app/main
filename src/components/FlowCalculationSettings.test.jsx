import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { FlowCalculationSettings, FlowFormulaSettings, FlowGroupRateSettings, FlowSelectedFormulaResults } from './FlowCalculationSettings';

jest.mock('components/config', () => ({ resolveFlowExchangeRatesForMode: jest.fn() }));

const group = (ref, sign = 1) => ({ kind: 'group', ref, sign });
const settings = { groupExchangeRateModes: {}, formulas: [] };
const totalsByPath = { Income: { uah: 6000, usd: 150, eur: 120 }, 'Costs/A': { uah: 2000, usd: 50, eur: 40 } };
const formula = (id, showOnMain, terms = [group('Income')]) => ({ id, name: id, showOnMain, terms });

describe('detached Flow calculation settings', () => {
  it('selects an individual group mode and restores inheritance without payment writes', () => {
    const save = jest.fn(() => true);
    const { rerender } = render(<FlowGroupRateSettings groups={['Income']} settings={settings} canEdit onSaveSettings={save} />);
    fireEvent.change(screen.getByLabelText('Курс групи Income'), { target: { value: 'nbu' } });
    expect(save).toHaveBeenLastCalledWith({ ...settings, groupExchangeRateModes: { Income: 'nbu' } });
    rerender(<FlowGroupRateSettings groups={['Income']} settings={{ ...settings, groupExchangeRateModes: { Income: 'nbu' } }} canEdit onSaveSettings={save} />);
    fireEvent.change(screen.getByLabelText('Курс групи Income'), { target: { value: '' } });
    expect(save).toHaveBeenLastCalledWith(settings);
  });

  it('builds a formula from steps with × ÷, numbers and percentages and a live result', () => {
    const save = jest.fn(() => true);
    render(<FlowFormulaSettings settings={settings} totalsByPath={totalsByPath} canEdit onSaveSettings={save} createFormulaId={() => 'net'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Додати формулу' }));
    expect(screen.getByLabelText('Показувати на головному екрані')).not.toBeChecked();
    // Перший крок може лише додати чи відняти.
    const firstStep = screen.getByTestId('flow-formula-step-1');
    expect(within(firstStep).queryByRole('radio', { name: 'Помножити' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Назва формули'), { target: { value: 'Чистий дохід' } });
    fireEvent.change(screen.getByLabelText('Джерело 1'), { target: { value: 'group:Income' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Додати крок' }));
    fireEvent.click(within(screen.getByTestId('flow-formula-step-2')).getByRole('radio', { name: 'Відняти' }));
    fireEvent.change(screen.getByLabelText('Джерело 2'), { target: { value: 'group:Costs' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Додати крок' }));
    fireEvent.click(within(screen.getByTestId('flow-formula-step-3')).getByRole('radio', { name: 'Помножити' }));
    fireEvent.change(screen.getByLabelText('Джерело 3'), { target: { value: 'number' } });
    fireEvent.change(screen.getByLabelText('Число 3'), { target: { value: '50' } });
    fireEvent.click(screen.getByLabelText('Відсоток 3'));
    expect(screen.getByTestId('flow-formula-expression')).toHaveTextContent('Income − Costs × 50%');
    expect(screen.getByTestId('flow-formula-preview')).toHaveTextContent('5 000 грн');
    fireEvent.click(screen.getByLabelText('Показувати на головному екрані'));
    fireEvent.change(screen.getByLabelText('Курс формули'), { target: { value: 'nbu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(save).toHaveBeenCalledWith({ ...settings, formulas: [{
      id: 'net', name: 'Чистий дохід', showOnMain: true, rateMode: 'nbu', terms: [
        { kind: 'group', op: '+', ref: 'Income' },
        { kind: 'group', op: '-', ref: 'Costs' },
        { kind: 'number', op: '*', value: '50', percent: true },
      ],
    }] });
  });

  it('shows a division by zero instead of a number', () => {
    render(<FlowFormulaSettings settings={settings} totalsByPath={totalsByPath} knownGroups={['Empty']} canEdit
      onSaveSettings={jest.fn()} createFormulaId={() => 'z'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Додати формулу' }));
    fireEvent.change(screen.getByLabelText('Назва формули'), { target: { value: 'Z' } });
    fireEvent.change(screen.getByLabelText('Джерело 1'), { target: { value: 'group:Income' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Додати крок' }));
    fireEvent.click(within(screen.getByTestId('flow-formula-step-2')).getByRole('radio', { name: 'Поділити' }));
    fireEvent.change(screen.getByLabelText('Джерело 2'), { target: { value: 'group:Empty' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Ділення на нуль.');
    expect(screen.getByRole('button', { name: 'Зберегти' })).toBeDisabled();
  });

  it('requires deliberate confirmation of overlapping group operands', () => {
    const save = jest.fn(() => true);
    render(<FlowFormulaSettings settings={settings} totalsByPath={totalsByPath} canEdit onSaveSettings={save} createFormulaId={() => 'overlap'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Додати формулу' }));
    fireEvent.change(screen.getByLabelText('Назва формули'), { target: { value: 'Overlap' } });
    fireEvent.change(screen.getByLabelText('Джерело 1'), { target: { value: 'group:Costs' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Додати крок' }));
    fireEvent.change(screen.getByLabelText('Джерело 2'), { target: { value: 'group:Costs/A' } });
    expect(screen.getByRole('button', { name: 'Зберегти' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/суму буде враховано двічі/));
    expect(screen.getByRole('button', { name: 'Зберегти' })).toBeEnabled();
  });

  it('shows each saved formula as a readable expression with its result and rate', () => {
    const saved = { ...settings, formulas: [formula('Net', true, [group('Income'), group('Costs/A', -1)])] };
    const results = [{ id: 'Net', uah: 4000, totals: { uah: 4000, usd: 100, eur: 80 },
      rates: { mode: 'current', source: 'global', usd: 40, eur: 50, manualUsd: false } }];
    render(<FlowFormulaSettings settings={saved} totalsByPath={totalsByPath} results={results} />);
    const card = screen.getByTestId('flow-formula-card');
    expect(card).toHaveTextContent('Income − Costs, A');
    expect(card).toHaveTextContent('4 000 грн');
    expect(card).toHaveTextContent('≈ 100 $ · 80 €');
    expect(card).toHaveTextContent('Курс сьогодні: Поточний (загальний) · $ 40 · € 50');
    expect(card).toHaveTextContent('На головному');
  });

  it('renders only opted-in results with today\'s equivalents and no configuration controls', () => {
    const formulas = [formula('Hidden', false), formula('Visible', true)];
    const results = [{ id: 'Visible', uah: 6000, totals: { uah: 6000, usd: null, eur: 120 } }];
    const { rerender } = render(<FlowSelectedFormulaResults formulas={formulas} results={results} />);
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();
    expect(screen.getByTestId('flow-selected-formula-results')).toHaveTextContent('Visible6 000 грн≈ — $ · 120 €');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<FlowSelectedFormulaResults formulas={[formulas[0]]} results={results} />);
    expect(screen.queryByTestId('flow-selected-formula-results')).not.toBeInTheDocument();
  });

  it('shows today\'s rate under the main equivalent in the chosen label currency', () => {
    const formulas = [formula('ПТ', true)];
    const results = [{
      id: 'ПТ', uah: 453300,
      totals: { uah: 453300, usd: 10000, eur: 9334.85 },
      rates: { usd: 45.33, eur: 48.56, mode: 'current', source: 'global' },
    }];
    const { rerender } = render(<FlowSelectedFormulaResults formulas={formulas} results={results} currencies={['usd']} />);
    const block = screen.getByTestId('flow-selected-formula-results');
    expect(block).toHaveTextContent('≈ 10 000 $');
    expect(block).not.toHaveTextContent('€');
    expect(screen.getByTestId('flow-formula-rate')).toHaveTextContent('курс 1 $ = 45,33 грн');
    rerender(<FlowSelectedFormulaResults formulas={formulas} results={results} currencies={['eur']} />);
    expect(screen.getByTestId('flow-formula-rate')).toHaveTextContent('курс 1 € = 48,56 грн');
    expect(screen.getByTestId('flow-formula-rate')).not.toHaveTextContent('$');
    rerender(<FlowSelectedFormulaResults formulas={formulas} results={[{ ...results[0], rates: { usd: null, eur: null } }]} />);
    expect(screen.queryByTestId('flow-formula-rate')).not.toBeInTheDocument();
  });

  it('disables settings writes for a read-only viewer', () => {
    const save = jest.fn();
    render(<>
      <FlowGroupRateSettings groups={['Income']} settings={settings} onSaveSettings={save} />
      <FlowFormulaSettings settings={{ ...settings, formulas: [formula('Existing', true)] }} totalsByPath={totalsByPath} onSaveSettings={save} />
    </>);
    expect(screen.getByLabelText('Курс групи Income')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Додати формулу' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Змінити' })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });
});

it('opens only the selected calculation section and keeps inspector controls read-only', () => {
  render(<FlowCalculationSettings groups={['Income']} calculations={{ status: 'ok', settings, canEdit: false }} />);
  expect(screen.queryByTestId('flow-group-rate-settings')).toBeNull();
  fireEvent.click(screen.getByText('Курси груп'));
  expect(screen.getByLabelText('Курс групи Income')).toBeDisabled();
  fireEvent.click(screen.getByText('Формули'));
  expect(screen.queryByTestId('flow-group-rate-settings')).toBeNull();
  expect(screen.getByTestId('flow-formula-settings')).toBeInTheDocument();
  expect(screen.queryByText('Додати формулу')).toBeNull();
});

it('requires confirmation before clearing corrupt device data', () => {
  const resetSettings = jest.fn(() => false);
  render(<FlowCalculationSettings calculations={{ status: 'invalid', canEdit: true, resetSettings }} />);
  fireEvent.click(screen.getByText('Скинути налаштування розрахунків'));
  fireEvent.click(screen.getByText('Скасувати'));
  expect(resetSettings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Скинути налаштування розрахунків'));
  fireEvent.click(screen.getByText('Підтвердити скидання'));
  expect(resetSettings).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Не вдалося скинути налаштування.')).toBeInTheDocument();
});
