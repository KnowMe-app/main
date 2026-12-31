import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { writeUtilitiesCache } from 'utils/utilitiesOfflineWrites';

const mockEnqueue = jest.fn();
const mockFetch = jest.fn();

jest.mock('./config', () => ({ auth: { currentUser: { uid: 'owner-1' } } }));
jest.mock('./ProfileDotsMenu', () => ({ ProfileDotsMenu: () => null }));
jest.mock('./utilitiesRemote', () => ({
  enqueueUtilitiesPatch: (...args) => mockEnqueue(...args),
  fetchUtilitiesData: (...args) => mockFetch(...args),
  listUtilitiesOwners: () => Promise.resolve([]),
}));
jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { __esModule: true, default: toast };
});

// eslint-disable-next-line import/first
import { UtilitiesManager } from './UtilitiesPage';
// eslint-disable-next-line import/first
import { placeBar } from './UtilitiesFormulaKeys';

const DATA = {
  apartments: {
    a1: {
      name: 'кв. 645',
      payDay: 19,
      order: 1,
      cats: {
        light: { name: 'Світло', type: 'meter2', unit: 'кВт·год', order: 1 },
        water: { name: 'Вода', type: 'meter', unit: 'м³', order: 2 },
        zhek: { name: 'ЖЕК', type: 'sum', order: 3 },
      },
      init: { date: '2026-09-01', vals: { light: { day: { cur: 2120 }, night: { cur: 937 } }, water: { cur: 74 } } },
    },
  },
  months: {
    a1: {
      '2026-10': {
        date: '2026-10-31',
        closed: true,
        budget: '3500',
        carry: false,
        vals: {
          light: { day: { cur: '2456' }, night: { cur: '1059' }, tDay: '4.32', tNight: '2.16' },
          water: { cur: '84', t: '63.792' },
          zhek: { e: '1340-571.13' },
        },
      },
    },
  },
};

const renderPage = () => render(
  <MemoryRouter>
    <UtilitiesManager ownerId="owner-1" viewerId="owner-1" />
  </MemoryRouter>,
);

describe('UtilitiesPage', () => {
  beforeEach(() => {
    localStorage.clear();
    // CRA скидає реалізації моків перед кожним тестом (`resetMocks`).
    mockEnqueue.mockReset();
    mockEnqueue.mockImplementation(() => ({ patch: {}, delivered: Promise.resolve() }));
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(JSON.parse(JSON.stringify(DATA)));
    writeUtilitiesCache('owner-1', JSON.parse(JSON.stringify(DATA)));
  });

  it('показує підсумок закритого місяця й наступний — із «Закрити», без вибору, куди перенести залишок', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(screen.getByTestId('utilities-summary').textContent).toContain('жовтень 2026');
    expect(screen.getByTestId('utilities-summary').textContent).toContain('Переплата — зменшує платіж 19.12');
    expect(screen.getByTestId('utilities-open-month').textContent).toContain('Листопад 2026');
    expect(screen.getByTestId('utilities-close-month').disabled).toBe(true);
    expect(screen.queryByTestId('utilities-carry-balance-yes')).toBeNull();
    expect(screen.queryByTestId('utilities-carry-balance-no')).toBeNull();
  });

  it('текст для орендаря править власниця: шаблон з тегами на квартиру', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const open = screen.getByTestId('utilities-open-month');
    expect(within(open).getByTestId('utilities-tenant-text').textContent).toContain('кв. 645 · листопад 2026');
    fireEvent.click(within(open).getByTestId('utilities-tenant-edit'));
    const area = within(open).getByTestId('utilities-tenant-template');
    expect(area.value).toContain('{{нарахування}}');
    fireEvent.change(area, { target: { value: 'Привіт! Разом {{разом}} ₴' } });
    fireEvent.click(within(open).getByTestId('utilities-tenant-save'));
    expect(Object.entries(mockEnqueue.mock.calls.at(-1)[1]).some(([path, value]) => path.endsWith('/apartments/a1/tenantTemplate') && value === 'Привіт! Разом {{разом}} ₴')).toBe(true);
    expect(within(open).getByTestId('utilities-tenant-text').textContent).toBe('Привіт! Разом 0,00 ₴');
  });

  it('оренда дає розрахунок платежу, а текст шаблону править власниця', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-history-2026-10'));
    const october = await screen.findByTestId('utilities-month-2026-10');
    expect(within(october).getByTestId('utilities-payment').textContent).toContain('Впишіть прихід за оренду');
    fireEvent.click(within(october).getByTestId('utilities-edit-month'));
    const rent = within(october).getByTestId('utilities-field-rent');
    fireEvent.change(rent, { target: { value: '21000' } });
    const text = within(october).getByTestId('utilities-payment-text').textContent;
    expect(text).toContain('+21000 (оренда)');
    expect(text).toContain('+3500 (приблизна комуналка)');
    expect(text).toMatch(/= \d+(,\d\d)? грн платіж на IBAN\./);
    fireEvent.blur(rent);
    expect(mockEnqueue).toHaveBeenCalled();
    expect(Object.entries(mockEnqueue.mock.calls.at(-1)[1]).some(([path, value]) => path.endsWith('/months/a1/2026-10/rent') && value === '21000')).toBe(true);

    fireEvent.click(within(october).getByTestId('utilities-payment-edit'));
    fireEvent.change(within(october).getByTestId('utilities-payment-template'), { target: { value: 'До сплати {{платіж}}' } });
    fireEvent.click(within(october).getByTestId('utilities-payment-save'));
    expect(Object.entries(mockEnqueue.mock.calls.at(-1)[1]).some(([path, value]) => path.endsWith('/apartments/a1/payTemplate') && value === 'До сплати {{платіж}}')).toBe(true);
  });

  it('розрахунок платежу стоїть над текстом для орендаря: по таймлайну спершу платіж', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-history-2026-10'));
    const october = await screen.findByTestId('utilities-month-2026-10');
    const payment = within(october).getByTestId('utilities-payment');
    const tenant = within(october).getByTestId('utilities-tenant');
    expect(payment.compareDocumentPosition(tenant) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('переносить незмінне з минулого місяця одним тапом і пише через чергу', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-carry-all'));
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    const [owner, patch] = mockEnqueue.mock.calls[0];
    expect(owner).toBe('owner-1');
    expect(patch).toMatchObject({
      'multiData/utilities/owner-1/months/a1/2026-11/vals/light/tDay': '4.32',
      'multiData/utilities/owner-1/months/a1/2026-11/vals/zhek/e': '1340-571.13',
      'multiData/utilities/owner-1/months/a1/2026-11/budget': '3500',
    });
    expect(Object.keys(patch)).not.toContain('multiData/utilities/owner-1/months/a1/2026-11/closed');
    expect(screen.getAllByText('без змін').length).toBeGreaterThan(0);
  });

  it('перенесення тапом знімає набране в полі, і blur його не затирає', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const tariff = screen.getByTestId('utilities-field-vals.light.tDay');
    fireEvent.change(tariff, { target: { value: '5' } });
    fireEvent.change(tariff, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('utilities-carry-vals.light.tDay'));
    fireEvent.blur(tariff);
    const writes = mockEnqueue.mock.calls.map(([, patch]) => patch['multiData/utilities/owner-1/months/a1/2026-11/vals/light/tDay']);
    expect(writes).toEqual(['4.32']);
  });

  it('правка закритого місяця пише лише саму правку, а неповний позначено', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-history-2026-10'));
    fireEvent.click(screen.getByTestId('utilities-edit-month'));
    const zhek = screen.getAllByTestId('utilities-field-vals.zhek.e').pop();
    fireEvent.change(zhek, { target: { value: '250+' } });
    fireEvent.blur(zhek);
    const patch = mockEnqueue.mock.calls.pop()[1];
    expect(patch).toEqual({ 'multiData/utilities/owner-1/months/a1/2026-10/vals/zhek/e': '250+' });
    expect(screen.getByTestId('utilities-history-2026-10').textContent).toContain('не все заповнено');
    expect(screen.getByTestId('utilities-open-month').textContent).toContain('Листопад 2026');
  });

  it('правка попереднього місяця пише лише саму правку', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-history-2026-10'));
    fireEvent.click(screen.getByTestId('utilities-edit-month'));
    const zhek = screen.getAllByTestId('utilities-field-vals.zhek.e').pop();
    fireEvent.change(zhek, { target: { value: '800' } });
    fireEvent.blur(zhek);
    const patch = mockEnqueue.mock.calls.pop()[1];
    expect(Object.keys(patch)).not.toContain('multiData/utilities/owner-1/months/a1/2026-10/closed');
  });

  it('«Закрити» кладе місяць у попередні, а новий відкривається з порожніми показниками', async () => {
    const data = JSON.parse(JSON.stringify(DATA));
    data.months.a1['2026-11'] = {
      ...JSON.parse(JSON.stringify(data.months.a1['2026-10'])),
      closed: false,
      date: '2026-11-30',
      vals: { ...data.months.a1['2026-10'].vals, light: { ...data.months.a1['2026-10'].vals.light, day: { cur: '2500' }, night: { cur: '1100' } }, water: { cur: '90', t: '63.792' } },
    };
    mockFetch.mockResolvedValue(data);
    writeUtilitiesCache('owner-1', data);
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const close = screen.getByTestId('utilities-close-month');
    expect(close.disabled).toBe(false);
    fireEvent.click(close);
    expect(mockEnqueue.mock.calls.at(-1)[1]['multiData/utilities/owner-1/months/a1/2026-11/closed']).toBe(true);
    const open = await screen.findByTestId('utilities-open-month');
    expect(open.textContent).toContain('Грудень 2026');
    expect(within(open).getByTestId('utilities-field-vals.light.day.cur').value).toBe('');
    expect(screen.getByTestId('utilities-history-2026-11')).toBeTruthy();
  });

  it('рахує набране одразу, а пише на blur', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const day = screen.getByTestId('utilities-field-vals.light.day.cur');
    fireEvent.change(day, { target: { value: '2500' } });
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(screen.getByTestId('utilities-open-month').textContent.replace(/ /g, ' ')).toContain('44 кВт·год · чекає тарифу');
    fireEvent.blur(day);
    await waitFor(() => expect(mockEnqueue).toHaveBeenCalledWith('owner-1', expect.objectContaining({
      'multiData/utilities/owner-1/months/a1/2026-11/vals/light/day/cur': '2500',
    })));
  });

  it('той, хто лише читає, бачить відкритий місяць учасника без правки', async () => {
    const data = JSON.parse(JSON.stringify(DATA));
    data.months.a1['2026-11'] = { date: '2026-11-17', closed: false, budget: '3500', vals: { zhek: { e: '700' } } };
    mockFetch.mockResolvedValue(data);
    writeUtilitiesCache('owner-1', data);
    render(
      <MemoryRouter>
        <UtilitiesManager ownerId="owner-1" viewerId="inspector" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(screen.getByTestId('utilities-open-month')).toBeTruthy();
    expect(screen.getByTestId('utilities-field-vals.zhek.e').readOnly).toBe(true);
    expect(screen.queryByTestId('utilities-tenant-edit')).toBeNull();
  });

  it('імпорт JSON: файл → підтвердження → один запис у чергу', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-settings-open'));
    const json = JSON.stringify({ apartments: [{ name: 'кв. 645', months: [{ month: '2026-11', budget: 3600 }] }] });
    const file = new File([json], 'komunalka.json', { type: 'application/json' });
    if (!file.text) file.text = () => Promise.resolve(json);
    fireEvent.change(screen.getByTestId('utilities-import-input'), { target: { files: [file] } });
    const dialog = await screen.findByTestId('utilities-import-dialog');
    expect(dialog.textContent).toContain('кв. 645: місяців 1');
    fireEvent.click(screen.getByTestId('utilities-import-confirm'));
    expect(mockEnqueue).toHaveBeenCalledWith('owner-1', {
      'multiData/utilities/owner-1/months/a1/2026-11': { budget: '3600', closed: false },
    });
  });

  it('імпорт місяця — одним обʼєктом, без шляху-предка поруч з нащадком', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-settings-open'));
    const json = JSON.stringify({ apartments: [{ name: 'кв. 645', months: [{ month: '2026-11', closed: true, budget: 3600 }] }] });
    const file = new File([json], 'k.json', { type: 'application/json' });
    if (!file.text) file.text = () => Promise.resolve(json);
    fireEvent.change(screen.getByTestId('utilities-import-input'), { target: { files: [file] } });
    await screen.findByTestId('utilities-import-dialog');
    fireEvent.click(screen.getByTestId('utilities-import-confirm'));
    const patch = mockEnqueue.mock.calls.pop()[1];
    const keys = Object.keys(patch);
    keys.forEach(key => keys.forEach(other => expect(other.startsWith(`${key}/`)).toBe(false)));
    expect(patch['multiData/utilities/owner-1/months/a1/2026-11']).toMatchObject({ budget: '3600' });
  });

  it('знаки формули під полем: вставляють у місце курсора й показують результат', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const zhek = screen.getByTestId('utilities-field-vals.zhek.e');
    fireEvent.focus(zhek);
    fireEvent.change(zhek, { target: { value: '1340' } });
    zhek.setSelectionRange(4, 4);
    const minus = screen.getByRole('button', { name: 'Вставити −' });
    fireEvent.click(minus);
    expect(zhek.value).toBe('1340-');
    fireEvent.change(zhek, { target: { value: '1340-571.13' } });
    expect(screen.getByTestId('utilities-formula-result').textContent.replace(/\u00a0/g, ' ')).toBe('= 768,87');
    expect(mockEnqueue).not.toHaveBeenCalled();
    fireEvent.blur(zhek);
    await waitFor(() => expect(screen.queryByTestId('utilities-formula-keys')).toBeNull());
    expect(mockEnqueue).toHaveBeenCalledWith('owner-1', expect.objectContaining({
      'multiData/utilities/owner-1/months/a1/2026-11/vals/zhek/e': '1340-571.13',
    }));
  });

  it('рядок знаків — під полем, а без місця внизу (клавіатура) — над ним', () => {
    const viewport = { top: 0, left: 0, width: 390, height: 500 };
    expect(placeBar({ top: 100, bottom: 140, left: 20 }, viewport)).toEqual({ top: 146, left: 20 });
    expect(placeBar({ top: 440, bottom: 480, left: 20 }, viewport)).toEqual({ top: 390, left: 20 });
    expect(placeBar({ top: 100, bottom: 140, left: 300 }, viewport).left).toBe(82);
  });

  it('знаки формули в шторці налаштувань: результат оновлюється від набору', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-settings-open'));
    const initial = within(screen.getByTestId('utilities-settings')).getByLabelText(/Світло · день/);
    fireEvent.focus(initial);
    fireEvent.change(initial, { target: { value: '100+2' } });
    expect(screen.getByTestId('utilities-formula-result').textContent.replace(/\u00a0/g, ' ')).toBe('= 102,00');
  });

  it('прибране з екрана поле забирає з собою й рядок знаків', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getAllByText('змінити')[0]);
    const manual = await screen.findByLabelText('Було, вручну');
    fireEvent.focus(manual);
    expect(screen.getByTestId('utilities-formula-keys')).toBeTruthy();
    fireEvent.mouseDown(screen.getByText('як було'));
    fireEvent.click(screen.getByText('як було'));
    await waitFor(() => expect(screen.queryByLabelText('Було, вручну')).toBeNull());
    await waitFor(() => expect(screen.queryByTestId('utilities-formula-keys')).toBeNull());
  });

  it('блоки в ⚙: назва, стрілки порядку й галочка ночі', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-settings-open'));
    const base = 'multiData/utilities/owner-1/apartments/a1';
    const name = screen.getByLabelText('Назва блоку «ЖЕК»');
    fireEvent.change(name, { target: { value: 'ОСББ' } });
    fireEvent.blur(name);
    expect(mockEnqueue).toHaveBeenLastCalledWith('owner-1', { [`${base}/cats/zhek/name`]: 'ОСББ' });
    fireEvent.click(screen.getByLabelText('Вище: ОСББ'));
    expect(mockEnqueue).toHaveBeenLastCalledWith('owner-1', { [`${base}/cats/zhek/order`]: 2, [`${base}/cats/water/order`]: 3 });
    expect(screen.getByLabelText('Вище: Світло').disabled).toBe(true);
    expect(screen.getByLabelText('Нижче: Вода').disabled).toBe(true);
    const open = screen.getByTestId('utilities-open-month');
    expect(within(open).getByTestId('utilities-field-vals.light.night.cur')).toBeTruthy();
    fireEvent.click(screen.getByTestId('utilities-night-light'));
    expect(mockEnqueue).toHaveBeenLastCalledWith('owner-1', { [`${base}/cats/light/night`]: { '2026-11': false } });
    expect(within(open).queryByTestId('utilities-field-vals.light.night.cur')).toBeNull();
    expect(within(open).queryByTestId('utilities-field-vals.light.tNight')).toBeNull();
    fireEvent.click(screen.getByTestId('utilities-undo'));
    expect(within(open).getByTestId('utilities-field-vals.light.night.cur')).toBeTruthy();
  });

  it('нова квартира на основі наявної бере її блоки й порядок, без показників', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-settings-open'));
    fireEvent.click(screen.getByLabelText('Вище: ЖЕК'));
    mockEnqueue.mockClear();
    fireEvent.click(screen.getByTestId('utilities-add-apartment'));
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(screen.getByTestId('utilities-add-from-a1').textContent).toContain('Світло · ЖЕК · Вода');
    fireEvent.click(screen.getByTestId('utilities-add-from-a1'));
    expect(screen.queryByTestId('utilities-add-dialog')).toBeNull();
    const [[, patch]] = mockEnqueue.mock.calls;
    const [created] = Object.values(patch);
    expect(created).toMatchObject({ name: 'Квартира 2', order: 2 });
    expect(Object.entries(created.cats).map(([key, cat]) => [key, cat.order])).toEqual([['light', 1], ['zhek', 2], ['water', 3]]);
    expect(created.init.vals).toEqual({ light: { day: { cur: 0 }, night: { cur: 0 } }, water: { cur: 0 } });
    expect(screen.getByLabelText('Назва квартири').value).toBe('Квартира 2');
    fireEvent.click(screen.getByTestId('utilities-undo'));
    expect(screen.getByLabelText('Назва квартири').value).toBe('кв. 645');
  });

  it('нова квартира зі звичайним набором; «Скасувати» нічого не пише', async () => {
    renderPage();
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('utilities-add-apartment'));
    fireEvent.click(screen.getByText('Скасувати'));
    expect(mockEnqueue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('utilities-add-apartment'));
    fireEvent.click(screen.getByTestId('utilities-add-default'));
    expect(Object.keys(Object.values(mockEnqueue.mock.calls[0][1])[0].cats)).toEqual(['light', 'water', 'zhek', 'inet']);
  });

  it('перша квартира створюється одразу, без вікна', async () => {
    mockFetch.mockResolvedValue({});
    writeUtilitiesCache('owner-1', {});
    renderPage();
    fireEvent.click(await screen.findByTestId('utilities-add-first'));
    expect(screen.queryByTestId('utilities-add-dialog')).toBeNull();
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });
});
