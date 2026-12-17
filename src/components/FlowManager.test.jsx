// Сценарії екрана Flow, які вже ламались (20.11). Чисті функції розбору й
// сум перевіряє `utils/flowEntries.test.js`; тут — рендер і дотики.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { writeFlowCache } from 'utils/flowOfflineWrites';

const CONFIG_FNS = [
  'deleteFlowEntry',
  'deleteFlowCategory',
  'renameFlowCategory',
  'applyFlowRawPatch',
  'clearFlowData',
  'fetchFlowData',
  'fetchMonobankUahExchangeRates',
  'fetchNbuUahExchangeRatesByDate',
  'resolveFlowExchangeRatesForMode',
  'saveFlowEntry',
  'updateFlowEntry',
];

// Фабрика моку піднімається над імпортами, тож функції створює вона сама,
// а тест бере їх з модуля.
jest.mock('./config', () => {
  const fns = {};
  [
    'deleteFlowEntry', 'deleteFlowCategory', 'renameFlowCategory', 'applyFlowRawPatch', 'clearFlowData',
    'fetchFlowData', 'fetchMonobankUahExchangeRates', 'fetchNbuUahExchangeRatesByDate',
    'resolveFlowExchangeRatesForMode', 'saveFlowEntry', 'updateFlowEntry',
  ].forEach(name => {
    fns[name] = jest.fn();
  });
  return { auth: { currentUser: { uid: 'owner-1' } }, ...fns };
});
jest.mock('./flowOwnersRemote', () => ({ listFlowOwners: () => Promise.resolve([]) }));
jest.mock('./ProfileDotsMenu', () => ({ ProfileDotsMenu: () => null }));
jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { __esModule: true, default: toast };
});

// eslint-disable-next-line import/first
import { FlowManager } from './FlowManager';
// eslint-disable-next-line import/first
import * as config from './config';

const mockConfig = Object.fromEntries(CONFIG_FNS.map(name => [name, config[name]]));

const OWNER = 'owner-1';
// «Дім» має записи лише в підгрупах — саме таку групу колись не вдавалось обрати.
const DATA = {
  'Дім': {
    'Оренда': { '2026-11-03': { e1: '16500_оренда листопад' } },
    'Комуналка': { '2026-11-12': { e2: '2910_опалення' } },
  },
  'Продукти': { '2026-11-02': { e3: '1240_Сільпо' }, '2026-11-06': { e4: '860_ринок' } },
};

const renderFlow = () => render(
  <MemoryRouter>
    <FlowManager ownerId={OWNER} viewerId={OWNER} />
  </MemoryRouter>,
);

const openPicker = () => fireEvent.click(screen.getByTestId('flow-entry-group'));
const picker = () => screen.getByTestId('flow-group-picker');

describe('FlowManager', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.values(mockConfig).forEach(fn => fn.mockReset());
    mockConfig.fetchFlowData.mockResolvedValue(JSON.parse(JSON.stringify(DATA)));
    mockConfig.fetchMonobankUahExchangeRates.mockResolvedValue(null);
    mockConfig.resolveFlowExchangeRatesForMode.mockReturnValue(null);
    mockConfig.saveFlowEntry.mockResolvedValue({ patch: {}, delivered: Promise.resolve() });
    mockConfig.renameFlowCategory.mockResolvedValue({ patch: {}, delivered: Promise.resolve() });
    writeFlowCache(OWNER, JSON.parse(JSON.stringify(DATA)));
    jest.spyOn(window, 'confirm').mockImplementation(() => true);
  });

  afterEach(() => {
    window.confirm.mockRestore();
  });

  it('persists rates and opt-in formulas in settings, with no payment writes', async () => {
    const { unmount } = renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    expect(screen.queryByText('Формули')).toBeNull();
    fireEvent.click(screen.getByTestId('flow-settings'));
    const sheet = within(screen.getByTestId('flow-settings-sheet'));
    fireEvent.click(sheet.getByText('Курси груп'));
    fireEvent.change(sheet.getByLabelText('Курс групи Дім'), { target: { value: 'nbu' } });
    fireEvent.click(sheet.getByText('Формули'));
    fireEvent.click(sheet.getByText('Додати формулу'));
    fireEvent.change(sheet.getByLabelText('Назва формули'), { target: { value: 'Разом' } });
    fireEvent.change(sheet.getByLabelText('Джерело 1'), { target: { value: 'group:Дім' } });
    fireEvent.click(sheet.getByLabelText('Показувати на головному екрані'));
    fireEvent.click(sheet.getByText('Зберегти'));
    fireEvent.click(sheet.getByText('Готово'));
    expect(screen.getByTestId('flow-selected-formula-results').textContent).toMatch(/Разом19\s410 грн/);
    unmount();
    renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('flow-selected-formula-results').textContent).toContain('Разом');
    expect(screen.queryByText('Курси груп')).toBeNull();
    fireEvent.click(screen.getByTestId('flow-settings'));
    fireEvent.click(screen.getByText('Курси груп'));
    expect(screen.getByLabelText('Курс групи Дім').value).toBe('nbu');
    expect(mockConfig.saveFlowEntry).not.toHaveBeenCalled();
    expect(mockConfig.updateFlowEntry).not.toHaveBeenCalled();
  });

  it('restores group modes on undo and redo of a rename', async () => {
    const key = 'km.flowCalculationSettings.v1:' + OWNER;
    const modes = () => JSON.parse(localStorage.getItem(key)).settings.groupExchangeRateModes;
    localStorage.setItem(key, JSON.stringify({ version: 1, settings: {
      groupExchangeRateModes: { Продукти: 'sell' }, formulas: [],
    } }));
    const root = 'multiData/flow/' + OWNER + '/';
    mockConfig.renameFlowCategory.mockResolvedValue({
      patch: { [root + 'Продукти']: null, [root + 'Їжа']: DATA.Продукти }, delivered: Promise.resolve(),
    });
    mockConfig.applyFlowRawPatch.mockImplementation((id, patch) => ({ patch, delivered: Promise.resolve() }));
    renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    openPicker();
    fireEvent.click(within(picker()).getByText('Керувати'));
    fireEvent.click(within(picker()).getByLabelText('Перейменувати групу Продукти'));
    const input = within(picker()).getByDisplayValue('Продукти');
    fireEvent.change(input, { target: { value: 'Їжа' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(modes()).toEqual({ Їжа: 'sell' }));
    fireEvent.click(screen.getByTestId('flow-undo'));
    expect(modes()).toEqual({ Продукти: 'sell' });
    fireEvent.click(screen.getByTestId('flow-redo'));
    expect(modes()).toEqual({ Їжа: 'sell' });
  });

  it('asks about merging groups in its own dialog with the count, not window.confirm', async () => {
    renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    openPicker();
    fireEvent.click(within(picker()).getByText('Керувати'));
    fireEvent.click(within(picker()).getByLabelText('Перейменувати групу Продукти'));
    const input = within(picker()).getByDisplayValue('Продукти');
    fireEvent.change(input, { target: { value: 'Дім' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const summary = await screen.findByTestId('flow-category-merge-summary');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(summary.textContent).toContain('2 записи');
    expect(summary.textContent).toMatch(/2\s100 грн/);
    expect(mockConfig.renameFlowCategory).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('flow-category-merge-confirm'));
    await waitFor(() => expect(mockConfig.renameFlowCategory).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: OWNER,
      fromGroupPath: 'Продукти',
      toGroupPath: 'Дім',
    })));
  });

  it('closes the merge question first on Escape and leaves the group sheet open', async () => {
    renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    openPicker();
    fireEvent.click(within(picker()).getByText('Керувати'));
    fireEvent.click(within(picker()).getByLabelText('Перейменувати групу Продукти'));
    const input = within(picker()).getByDisplayValue('Продукти');
    fireEvent.change(input, { target: { value: 'Дім' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('flow-category-merge-summary');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('flow-category-merge-summary')).toBeNull();
    expect(screen.getByTestId('flow-group-picker')).toBeTruthy();
    expect(mockConfig.renameFlowCategory).not.toHaveBeenCalled();
  });

  it('does not save the typed entry into the old group when the group chip is tapped', async () => {
    localStorage.setItem('km.flowCalculationSettings.v1:' + OWNER, JSON.stringify({ version: 1, settings: {
      groupExchangeRateModes: { Продукти: 'sell', Дім: 'nbu' }, formulas: [],
    } }));
    localStorage.setItem(`flow-last-category:${OWNER}`, 'Дім/Оренда');
    renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    const entry = screen.getByTestId('flow-entry-input');
    fireEvent.focus(entry);
    fireEvent.change(entry, { target: { value: '450 хліб' } });

    const chip = screen.getByTestId('flow-entry-group');
    fireEvent.pointerDown(chip);
    fireEvent.blur(entry);
    fireEvent.click(chip);
    await screen.findByTestId('flow-group-picker');
    expect(mockConfig.saveFlowEntry).not.toHaveBeenCalled();

    // «Продукти» без підгруп: вибір завершено, шторка закривається й запис іде вже туди.
    fireEvent.click(within(picker()).getByText('Продукти'));
    await waitFor(() => expect(mockConfig.saveFlowEntry).toHaveBeenCalledTimes(1));
    expect(mockConfig.saveFlowEntry.mock.calls[0][0]).toMatchObject({ groupPath: 'Продукти', amount: '450', exchangeRateMode: 'sell' });
  });

  it('lets a group whose entries all sit in subgroups be chosen and kept', async () => {
    localStorage.setItem(`flow-last-category:${OWNER}`, 'Продукти');
    renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    openPicker();
    fireEvent.click(within(picker()).getByText('Дім'));
    fireEvent.click(within(picker()).getByText('Готово'));
    await waitFor(() => expect(screen.queryByTestId('flow-group-picker')).toBeNull());
    expect(screen.getByTestId('flow-entry-group').textContent).toContain('Дім');
    expect(screen.getByTestId('flow-entry-group').textContent).not.toContain('Продукти');
  });

  it('restores the text scale and currency labels from the device on the first render', async () => {
    localStorage.setItem(`flow-text-scale:${OWNER}`, '1.3');
    localStorage.setItem(`flow-display-currency:${OWNER}`, 'eur');
    renderFlow();
    expect(screen.getByTestId('flow-scaled-content').style.zoom).toBe('1.3');
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    expect(localStorage.getItem(`flow-display-currency:${OWNER}`)).toBe('eur');
  });

  it('shows the exact dollars of a dollar entry even when its hryvnia rate is unknown', async () => {
    const data = { 'Аванс': { '2026-12-21': { e9: '=40000*USD_Додаткова сума' } } };
    mockConfig.fetchFlowData.mockResolvedValue(JSON.parse(JSON.stringify(data)));
    writeFlowCache(OWNER, JSON.parse(JSON.stringify(data)));
    renderFlow();
    await waitFor(() => expect(mockConfig.fetchFlowData).toHaveBeenCalled());
    const toggle = screen.getAllByTestId('flow-group-toggle').find(item => item.textContent.includes('Аванс'));
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
    await screen.findByText('Додаткова сума');
    const row = screen.getAllByTestId('flow-row').find(item => item.textContent.includes('Додаткова сума'));
    expect(row.textContent).toMatch(/40\s000 \$/);
  });
});
