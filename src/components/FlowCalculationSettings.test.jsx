import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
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

  it('creates a named formula with opt-in visibility and signed operands', () => {
    const save = jest.fn(() => true);
    render(<FlowFormulaSettings settings={settings} totalsByPath={totalsByPath} canEdit onSaveSettings={save} createFormulaId={() => 'net'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Додати формулу' }));
    expect(screen.getByLabelText('Показувати на головному екрані')).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('Назва формули'), { target: { value: 'Чистий дохід' } });
    fireEvent.change(screen.getByLabelText('Джерело 1'), { target: { value: 'Income' } });
    fireEvent.click(screen.getByRole('button', { name: 'Додати операнд' }));
    fireEvent.change(screen.getByLabelText('Джерело 2'), { target: { value: 'Costs' } });
    fireEvent.change(screen.getByLabelText('Знак 2'), { target: { value: '-1' } });
    fireEvent.click(screen.getByLabelText('Показувати на головному екрані'));
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(save).toHaveBeenCalledWith({ ...settings, formulas: [
      { id: 'net', name: 'Чистий дохід', showOnMain: true, terms: [group('Income'), group('Costs', -1)] },
    ] });
  });

  it('requires deliberate confirmation of overlapping group operands', () => {
    const save = jest.fn(() => true);
    render(<FlowFormulaSettings settings={settings} totalsByPath={totalsByPath} canEdit onSaveSettings={save} createFormulaId={() => 'overlap'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Додати формулу' }));
    fireEvent.change(screen.getByLabelText('Назва формули'), { target: { value: 'Overlap' } });
    fireEvent.change(screen.getByLabelText('Джерело 1'), { target: { value: 'Costs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Додати операнд' }));
    fireEvent.change(screen.getByLabelText('Джерело 2'), { target: { value: 'Costs/A' } });
    expect(screen.getByRole('button', { name: 'Зберегти' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Я розумію, що операнди перетинаються/));
    expect(screen.getByRole('button', { name: 'Зберегти' })).toBeEnabled();
  });

  it('renders only opted-in results without configuration controls', () => {
    const formulas = [formula('Hidden', false), formula('Visible', true)];
    const results = [{ id: 'Visible', totals: { uah: 6000, usd: null, eur: 120 } }];
    const { rerender } = render(<FlowSelectedFormulaResults formulas={formulas} results={results} />);
    expect(screen.queryByText('Hidden:')).not.toBeInTheDocument();
    expect(screen.getByTestId('flow-selected-formula-results')).toHaveTextContent('— $');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<FlowSelectedFormulaResults formulas={[formulas[0]]} results={results} />);
    expect(screen.queryByTestId('flow-selected-formula-results')).not.toBeInTheDocument();
  });

  it('disables settings writes for a read-only viewer', () => {
    const save = jest.fn();
    render(<>
      <FlowGroupRateSettings groups={['Income']} settings={settings} onSaveSettings={save} />
      <FlowFormulaSettings settings={{ ...settings, formulas: [formula('Existing', true)] }} totalsByPath={totalsByPath} onSaveSettings={save} />
    </>);
    expect(screen.getByLabelText('Курс групи Income')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Додати формулу' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Редагувати' })).not.toBeInTheDocument();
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
