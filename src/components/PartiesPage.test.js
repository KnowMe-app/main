// Smoke test for the Parties page: mounts the real component (Firebase mocked out) and drives the
// collapse/expand -> edit -> collapse interaction on the party directory, the reference-checked
// delete confirmation, and the case editor's relation-card bottom-sheet picker (batch 28), to catch
// wiring bugs a pure-logic test can't see.
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import {
  render, screen, within, fireEvent, waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom';

jest.mock('firebase/database', () => ({
  ref: jest.fn(),
  get: jest.fn(),
  set: jest.fn(),
  update: jest.fn(),
}));

jest.mock('./config', () => ({
  auth: { currentUser: { uid: 'test-admin' } },
  database: {},
}));

jest.mock('utils/accessLevel', () => ({ isInvoiceBuilderUid: () => true }));

// eslint-disable-next-line import/first
import { ref, get, set, update } from 'firebase/database';
// eslint-disable-next-line import/first
import PartiesPage, { buildPartiesReadRows } from './PartiesPage';

const buildParties = () => ({
  couples: {
    'couple-1': {
      id: 'couple-1',
      partners: [
        { id: 'p1', role: 'wife', name: { uk: { nominative: 'Тестова Марія' }, en: 'Testova Mariia' } },
        { id: 'p2', role: 'husband', name: { uk: { nominative: 'Тестовий Петро' }, en: 'Testovyi Petro' } },
      ],
    },
  },
  surrogateMothers: {
    'surrogate-1': { id: 'surrogate-1', name: { uk: { nominative: 'Сурогатна Матір' } }, taxId: '1234567890' },
  },
  representatives: {},
  clinics: {
    'clinic-1': { id: 'clinic-1', name: { uk: { nominative: 'Клініка Мрія' } } },
  },
  maternityHospitals: {},
  notaries: {},
});

const buildCases = () => ({
  'case-1': {
    id: 'case-1',
    relations: { coupleId: 'couple-1', clinicId: '', surrogateMotherId: '', representativeIds: [] },
    childbirth: { maternityHospitalId: '', children: [] },
  },
});

beforeEach(() => {
  ref.mockImplementation((_db, path) => path);
  get.mockImplementation(async path => {
    if (path === 'documentsBuilder/parties') return { exists: () => true, val: () => buildParties() };
    if (path === 'documentsBuilder/cases') return { exists: () => true, val: () => buildCases() };
    if (path === 'documentsBuilder/templates') return { exists: () => false, val: () => null };
    if (path === 'documentsBuilder/partiesSettings/recentIds') return { exists: () => false, val: () => null };
    if (path === 'documentsBuilder/partiesSettings/recentCaseIds') return { exists: () => false, val: () => null };
    return { exists: () => false, val: () => null };
  });
  set.mockResolvedValue(undefined);
  update.mockResolvedValue(undefined);
  window.confirm = jest.fn(() => true);
  window.localStorage.clear(); // read/edit mode persists across reloads (spec §10) - not across tests
});

describe('spec: Parties page', () => {
  it('renders every party-type group collapsed by default, with a record count', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));

    expect(await screen.findByText('Couples')).toBeInTheDocument();
    expect(screen.getByText('Surrogate mothers')).toBeInTheDocument();
    expect(screen.getByText('Representatives')).toBeInTheDocument();
    expect(screen.getByText('Clinics')).toBeInTheDocument();
    expect(screen.getByText('Maternity hospitals')).toBeInTheDocument();
    expect(screen.getByText('Notaries')).toBeInTheDocument();

    // The case editor (batch 28) replaces the old flat "Cases" group with a tabbed case editor.
    expect(screen.getByText('Огляд')).toBeInTheDocument();
    expect(screen.getByText('Програма ДРТ')).toBeInTheDocument();
    expect(screen.getByText('РАЦС')).toBeInTheDocument();

    // Couples has 1 record, but its own row/fields in the directory are not rendered until that
    // group (not the case editor's own relation card, which shows the same couple) is expanded.
    expect(screen.queryByLabelText('Name (uk, nominative)')).not.toBeInTheDocument();
  });

  it('expanding a group reveals its records; expanding a record reveals its fields', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));
    await screen.findByText('Clinics');

    fireEvent.click(screen.getByText('Clinics'));
    const clinicRow = await screen.findByText('Клініка Мрія');
    expect(screen.queryByLabelText('Name (uk, nominative)')).not.toBeInTheDocument();

    fireEvent.click(clinicRow);
    expect(await screen.findByLabelText('Name (uk, nominative)')).toHaveValue('Клініка Мрія');
  });

  it('editing a field on blur persists it additively to the record path', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));
    await screen.findByText('Clinics');
    fireEvent.click(screen.getByText('Clinics'));
    fireEvent.click(await screen.findByText('Клініка Мрія'));

    const emailField = await screen.findByLabelText('Email');
    fireEvent.change(emailField, { target: { value: 'info@mriia.example' } });
    fireEvent.blur(emailField);

    await waitFor(() => expect(set).toHaveBeenCalledWith('documentsBuilder/parties/clinics/clinic-1/email', 'info@mriia.example'));
  });

  it('"Add" creates a new blank record and expands it', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));
    await screen.findByText('Notaries');
    fireEvent.click(screen.getByText('Notaries'));

    fireEvent.click(await screen.findByRole('button', { name: /add/i }));

    await waitFor(() => expect(set).toHaveBeenCalled());
    const [path, record] = set.mock.calls[set.mock.calls.length - 1];
    expect(path).toMatch(/^documentsBuilder\/parties\/notaries\/notary-/);
    expect(record.id).toBe(path.split('/').pop());
    expect(await screen.findByLabelText('Title (uk)')).toBeInTheDocument();
  });

  it('deleting a party referenced by a case includes the reference in the confirmation, but still deletes when confirmed', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));
    await screen.findByText('Couples');
    fireEvent.click(screen.getByText('Couples'));
    // Disambiguated by role: the case editor's own relation card (batch 28) also shows the same
    // couple name, but only the directory's collapsed row is a button.
    fireEvent.click(await screen.findByRole('button', { name: /Тестова Марія & Тестовий Петро/ }));

    fireEvent.click(screen.getByRole('button', { name: /delete/i }));

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Used in case'));
    await waitFor(() => expect(set).toHaveBeenCalledWith('documentsBuilder/parties/couples/couple-1', null));
  });

  it('deleting a party skips the delete when the confirmation is declined', async () => {
    window.confirm = jest.fn(() => false);
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));
    await screen.findByText('Notaries');
    fireEvent.click(screen.getByText('Clinics'));
    fireEvent.click(await screen.findByText('Клініка Мрія'));

    fireEvent.click(screen.getByRole('button', { name: /delete/i }));

    expect(window.confirm).toHaveBeenCalled();
    expect(set).not.toHaveBeenCalledWith('documentsBuilder/parties/clinics/clinic-1', null);
  });

  it('a relation card picks from the existing records via the shared bottom sheet, tracks most-recently-used, and the single Save commits it', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));
    await screen.findByText('Огляд');

    fireEvent.click(within(screen.getByRole('group', { name: 'Клініка' })).getByRole('button', { name: 'Змінити' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Клініка Мрія' }));
    fireEvent.click(screen.getByRole('button', { name: 'Застосувати' }));

    await waitFor(() => expect(set).toHaveBeenCalledWith('documentsBuilder/partiesSettings/recentIds/clinics', ['clinic-1']));

    fireEvent.click(screen.getByRole('button', { name: 'Зберегти все' }));

    await waitFor(() => expect(update).toHaveBeenCalledWith('documentsBuilder/cases', expect.objectContaining({
      'case-1/relations': expect.objectContaining({ clinicId: 'clinic-1' }),
    })));
  });

  it('renders the РАЦС tab with the childbirth section inside the selected case', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Edit parties'));
    await screen.findByText('Огляд');

    fireEvent.click(screen.getByRole('button', { name: 'РАЦС' }));

    expect(await screen.findByText('Пологи та дитина')).toBeInTheDocument();
  });
});

describe('spec: Parties page read/edit modes (batch 21 §10, Budget page pattern)', () => {
  it('defaults to read mode, showing only the last-selected case\'s grouped data, with "Create new case" above it', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);

    // Read mode is the default - none of the always-editable directory groups render at all.
    await screen.findByRole('button', { name: /create new case/i });
    expect(screen.queryByText('Couples')).not.toBeInTheDocument();
    expect(screen.queryByText('Notaries')).not.toBeInTheDocument();

    // No last-selected case was ever persisted, so it falls back to the only case in the catalog.
    expect(screen.getByText('Тестова Марія')).toBeInTheDocument();
    expect(screen.getByText('Дружина')).toBeInTheDocument();
    // This case never set a surrogateMotherId - a group with nothing resolved for it is dropped
    // entirely rather than rendering as an empty "No data" block.
    expect(screen.queryByText('Сурогатна мати')).not.toBeInTheDocument();
  });

  it('unlocks the full party directory (all records, all groups) only once switched into Edit mode', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    await screen.findByRole('button', { name: /create new case/i });

    fireEvent.click(screen.getByTitle('Edit parties'));

    expect(await screen.findByText('Couples')).toBeInTheDocument();
    expect(screen.getByText('Surrogate mothers')).toBeInTheDocument();
    expect(screen.getByText('Representatives')).toBeInTheDocument();
    expect(screen.getByText('Clinics')).toBeInTheDocument();
    expect(screen.getByText('Огляд')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create new case/i })).not.toBeInTheDocument();
  });

  it('switching from edit back to read mode does not lose the currently selected case', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    await screen.findByRole('button', { name: /create new case/i });
    expect(screen.getByText('Тестова Марія')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Edit parties'));
    await screen.findByText('Огляд');
    fireEvent.click(screen.getByTitle('Switch to read mode'));

    await screen.findByRole('button', { name: /create new case/i });
    expect(screen.getByText('Тестова Марія')).toBeInTheDocument();
  });

  it('picking a different case in the read view persists it as the last-selected case', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    const casePicker = await screen.findByLabelText('Case');
    fireEvent.change(casePicker, { target: { value: 'case-1' } });

    await waitFor(() => expect(set).toHaveBeenCalledWith('documentsBuilder/partiesSettings/lastCaseId', 'case-1'));
  });
});


describe('approved grouped Parties read concept', () => {
  it('groups variants without dropping values, mixing namespaces, or inventing missing fields', () => {
    const items = [
      { path: 'husband.name.en', value: 'Example Person' },
      { path: 'husband.name.uk.genitive', value: 'Прикладу' },
      { path: 'husband.name.uk.nominative', value: 'Приклад' },
      { path: 'husband.citizenship.code', value: 'UKR' },
      { path: 'husband.citizenship.uk.nominative', value: 'Україна' },
      { path: 'husband.birthDate', value: '1980-01-01' },
      { path: 'husband.birthDateFormatted.uk', value: '01.01.1980' },
      { path: 'husband.passport.type', value: 'P' },
      { path: 'husband.passport.countryCode', value: 'UKR' },
      { path: 'husband.unfamiliarField', value: 'kept' },
      { path: 'wife.name.en', value: 'Other Person' },
    ];
    const rows = buildPartiesReadRows(items);
    const name = rows.find(row => row.id === 'husband.name');
    expect(name.primary.path).toBe('husband.name.uk.nominative');
    expect(name.variants.map(item => item.path)).toEqual(['husband.name.en', 'husband.name.uk.genitive']);
    expect(rows.find(row => row.id === 'husband.citizenship').variants[0].path).toBe('husband.citizenship.code');
    expect(rows.find(row => row.id === 'husband.birthDate').variants[0].path).toBe('husband.birthDateFormatted.uk');
    expect(rows.find(row => row.id === 'husband.passport.type').variants[0].path).toBe('husband.passport.countryCode');
    expect(rows.find(row => row.id === 'wife.name').primary.value).toBe('Other Person');
    expect(rows.flatMap(row => [row.primary, ...row.variants]).map(({ path, value }) => ({ path, value }))
      .sort((left, right) => left.path.localeCompare(right.path)))
      .toEqual([...items].sort((left, right) => left.path.localeCompare(right.path)));
  });

  it('keeps unknown and partial records readable even without a Ukrainian variant', () => {
    const rows = buildPartiesReadRows([
      { path: 'clinic.medicalDirector.name.en', value: 'Example Director' },
      { path: 'clinic.name.en', value: 'Example Clinic' },
      { path: 'clinic.otherValue', value: '0' },
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[0].primary.value).toBe('Example Director');
    expect(rows[1].primary.value).toBe('Example Clinic');
    expect(rows[2].label).toBe('Other Value');
  });

  it('expands individual variants and all keys without writing case data', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    const group = await screen.findByRole('region', { name: 'Дружина' });
    const name = within(group).getByRole('button', { name: /Name.*Тестова Марія/i });
    const getEnglishKey = () => within(group).queryByText('wife.name.en', { exact: true });
    expect(name).toHaveAttribute('aria-expanded', 'false');
    expect(getEnglishKey()).not.toBeInTheDocument();
    const previousWrites = set.mock.calls.length;
    fireEvent.click(name);
    expect(name).toHaveAttribute('aria-expanded', 'true');
    expect(getEnglishKey()).toBeInTheDocument();
    fireEvent.click(name);
    expect(getEnglishKey()).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Показати всі ключі' }));
    expect(screen.getByRole('button', { name: 'Приховати всі ключі' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByText('wife.name.uk.nominative', { exact: true })).toHaveAttribute('data-visible', 'true');
    expect(getEnglishKey()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Приховати всі ключі' }));
    expect(getEnglishKey()).not.toBeInTheDocument();
    expect(set.mock.calls.length).toBe(previousWrites);
  });

  it('lets the admin choose which fields to show, remembered locally and never written to RTDB', async () => {
    window.localStorage.removeItem('knowme.parties.readHiddenFields');
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    const group = await screen.findByRole('region', { name: 'Дружина' });
    const previousWrites = set.mock.calls.length;
    expect(within(group).getByRole('button', { name: /Name.*Тестова Марія/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Вибрати поля' }));
    const nameToggle = within(group).getByRole('checkbox', { name: 'Показувати поле Name' });
    expect(nameToggle).toBeChecked();
    fireEvent.click(nameToggle);
    expect(nameToggle).not.toBeChecked();
    // Still listed (dimmed) while choosing, so it can be switched back on.
    expect(within(group).getByRole('button', { name: /Name.*Тестова Марія/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(within(group).queryByRole('button', { name: /Name.*Тестова Марія/i })).not.toBeInTheDocument();
    expect(screen.getByText('Приховано 1 поле')).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('knowme.parties.readHiddenFields'))).toEqual(['wife.name']);
    expect(set.mock.calls.length).toBe(previousWrites);

    fireEvent.click(screen.getByRole('button', { name: 'Вибрати поля' }));
    fireEvent.click(within(group).getByRole('checkbox', { name: 'Показувати поле Name' }));
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(within(group).getByRole('button', { name: /Name.*Тестова Марія/i })).toBeInTheDocument();
    expect(screen.queryByText(/Приховано/)).not.toBeInTheDocument();
    window.localStorage.removeItem('knowme.parties.readHiddenFields');
  });

  it('collapses and reopens a block from its header', async () => {
    render(<MemoryRouter><PartiesPage isAdmin /></MemoryRouter>);
    const group = await screen.findByRole('region', { name: 'Дружина' });
    const header = within(group).getByRole('button', { name: /^Дружина/ });
    expect(header).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(within(group).queryByRole('button', { name: /Name.*Тестова Марія/i })).not.toBeInTheDocument();
    fireEvent.click(header);
    expect(within(group).getByRole('button', { name: /Name.*Тестова Марія/i })).toBeInTheDocument();
  });
});
