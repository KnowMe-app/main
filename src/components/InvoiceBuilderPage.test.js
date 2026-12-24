import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import InvoiceBuilderPage from './InvoiceBuilderPage';
import { fetchNbuUahExchangeRatesByDate } from './config';
import { get, set } from 'firebase/database';
import expectedExpensesSeed from '../data/expectedExpensesSeed.json';
import { applyPaymentPurposePlaceholders, generateInvoiceIdentifiers, getTodayYmd } from './invoiceCatalogUtils';

global.IS_REACT_ACT_ENVIRONMENT = true;

const fixtureItems = [
  { id: '10', name: 'Baby care in hospital per day', price: 200, description: 'Daily care in hospital.' },
  { id: '11', name: 'Airport transfer', price: 90, description: 'Transfer from the airport.' },
];

const fixturePackages = [
  {
    id: 'p1', name: 'Full program', listedPrice: 250, description: 'Everything included.', children: ['10', '11'], paymentScheduleId: 'ps-1',
  },
  // Special Offer, initial payment: hidden from the public catalog, no payment schedule at all -
  // a single lump-sum package (spec §2.2).
  {
    id: 'p6', name: 'Special Offer — Initial Payment', listedPrice: 7580, description: '', children: ['10'], hidden: true,
  },
  // Special Offer, programme fee: hidden, with a percent-based schedule (spec §2.3, ps-6 format).
  {
    id: 'p7', name: 'Special Offer — Programme Fee', listedPrice: 29700, description: '', children: ['11'], hidden: true, paymentScheduleId: 'ps-6',
  },
];

const fixtureTechnical = {
  paymentSchedules: [
    { id: 'ps-1', payments: [{ title: 'To start the program', amount: 150 }, { title: 'Final payment', amount: 100 }] },
    {
      id: 'ps-6',
      payments: [
        { percent: 25, title: 'On confirmation of pregnancy by ultrasound' },
        { percent: 25, title: 'Milestone 2' },
        { percent: 25, title: 'Milestone 3' },
        { percent: 25, title: 'Milestone 4' },
      ],
    },
  ],
  wireTransferSurchargeRate: 0.14,
};

const fixtureInvoiceData = {
  beneficiaries: [{ id: 'b1', title: 'PE KOVAL OLEKSANDR', address: 'Kyiv', iban: 'UA1', bankName: 'Bank', swiftCode: 'SWIFT', paymentPurpose: '' }],
  beneficiaryIds: ['b1'],
  customers: [{ name: 'Anna Example', address: 'Netherlands' }],
  recentServices: [],
  invoiceServices: ['id10'],
  notes: [],
  taxPercent: 0,
};

jest.mock('./config', () => ({
  auth: { currentUser: { uid: 'admin-uid' } },
  database: {},
  fetchNbuUahExchangeRatesByDate: jest.fn(),
}));

jest.mock('firebase/database', () => ({
  ref: (_database, path) => path,
  get: jest.fn(),
  set: jest.fn(),
}));

jest.mock('utils/accessLevel', () => ({
  isInvoiceBuilderUid: () => true,
}));

// The shared "⋮" page switcher needs a react-router context these page-level tests don't set up.
jest.mock('./PageNavMenu', () => () => null);

describe('InvoiceBuilderPage', () => {
  let container;

  beforeEach(() => {
    fetchNbuUahExchangeRatesByDate.mockImplementation(() => Promise.resolve({ eur: 46, usd: 42 }));
    get.mockImplementation(path => {
      if (path === 'invoiceBuilder') return Promise.resolve({ exists: () => true, val: () => fixtureInvoiceData });
      if (path === 'budget/items') return Promise.resolve({ exists: () => true, val: () => fixtureItems });
      if (path === 'budget/packages') return Promise.resolve({ exists: () => true, val: () => fixturePackages });
      if (path === 'budget/technical') return Promise.resolve({ exists: () => true, val: () => fixtureTechnical });
      return Promise.resolve({ exists: () => false, val: () => null });
    });
    set.mockImplementation(() => Promise.resolve());
    window.confirm = jest.fn(() => true);
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.removeChild(container);
    container = null;
    jest.clearAllMocks();
  });

  const flush = () => act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  const mount = () => {
    const root = createRoot(container);
    // eslint-disable-next-line testing-library/no-unnecessary-act -- createRoot.render must be wrapped in act to flush the initial React 18 render in this test harness.
    act(() => {
      root.render(<InvoiceBuilderPage isAdmin />);
    });
    return root;
  };

  const findButton = (text, exact = false) => Array.from(container.querySelectorAll('button'))
    .find(btn => (exact ? btn.textContent.trim() === text : btn.textContent.includes(text)));

  const nativeTextareaValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  const setFieldValue = (field, value) => {
    const setter = field instanceof window.HTMLInputElement ? nativeInputValueSetter : nativeTextareaValueSetter;
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const nativeSelectValueSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  const selectOption = (select, value) => {
    nativeSelectValueSetter.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('renders the catalog-linked service from budget/items without touching the shared catalog', async () => {
    const root = mount();
    await flush();

    expect(container.innerHTML).toContain('Baby care in hospital per day');
    expect(container.innerHTML).toContain('200');

    await act(async () => { root.unmount(); });
  });

  // Regression: opening a description just to read the full text (then clicking away without
  // typing anything) used to unconditionally commit it on blur, which flipped `customized: true`
  // and detached the row from the shared catalog - merely viewing a description should never do that.
  it('opening and closing a description without editing it does not mark the item customized', async () => {
    const root = mount();
    await flush();

    const descriptionToggle = findButton('Daily care in hospital.', true);
    expect(descriptionToggle).toBeTruthy();
    await act(async () => { descriptionToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const descriptionField = container.querySelector('textarea[aria-label="Description"]');
    expect(descriptionField).toBeTruthy();
    await act(async () => {
      descriptionField.focus();
      descriptionField.blur();
    });
    await flush();

    expect(set.mock.calls.some(([path]) => path === 'invoiceBuilder/invoiceServices')).toBe(false);
    expect(container.innerHTML).not.toContain('Custom<');
    expect(findButton('Daily care in hospital.', true)).toBeTruthy();

    await act(async () => { root.unmount(); });
  });

  it('overriding a catalog item price only writes invoiceBuilder/invoiceServices, never budget/items', async () => {
    const root = mount();
    await flush();

    const priceField = container.querySelector('textarea[aria-label="Price (EUR)"]');
    expect(priceField).toBeTruthy();
    expect(priceField.value).toBe('200');

    await act(async () => {
      priceField.focus();
      setFieldValue(priceField, '350');
      priceField.blur();
    });
    await flush();

    const persistedCalls = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices');
    expect(persistedCalls).toHaveLength(1);
    const [, persistedValue] = persistedCalls[0];
    expect(persistedValue[0]).toMatchObject({ kind: 'item', catalogId: '10', price: 350, customized: true });
    expect(set.mock.calls.some(([path]) => path.startsWith('budget/'))).toBe(false);

    await act(async () => { root.unmount(); });
  });

  // design-tasks-7 §5 (verification): a "=..." formula typed into an Other Expenses price field
  // must persist as the formula and display as the computed amount, never turn into a free-text
  // price label or a zero.
  it('computes a "=500/1,16" formula typed into an Other Expenses price field', async () => {
    const root = mount();
    await flush();

    const priceField = container.querySelector('textarea[aria-label="Price (EUR)"]');
    expect(priceField).toBeTruthy();
    await act(async () => {
      priceField.focus();
      setFieldValue(priceField, '=500/1,16');
      priceField.blur();
    });
    await flush();

    const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    expect(lastServicesCall[1][0]).toMatchObject({ kind: 'item', catalogId: '10', price: '=500/1,16', customized: true });
    expect(priceField.value).toBe('431.03');

    await act(async () => { root.unmount(); });
  });

  // design-tasks-7 §6/§7: the Other Expenses catalog picker shows every not-yet-added service
  // with its catalog price next to the name.
  it('lists catalog services with their prices in the Other Expenses picker', async () => {
    const root = mount();
    await flush();

    await act(async () => { findButton('From catalog').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const pickerButton = findButton('Airport transfer');
    expect(pickerButton).toBeTruthy();
    expect(pickerButton.textContent).toContain('€90');

    await act(async () => { root.unmount(); });
  });

  it('adds a whole package from the catalog, then removing one of its services makes it a custom package', async () => {
    const root = mount();
    await flush();

    const packageSelect = container.querySelector('select[aria-label="Choose package from catalog"]');
    expect(packageSelect).toBeTruthy();
    await act(async () => { selectOption(packageSelect, 'p1'); });
    await flush();

    expect(container.innerHTML).toContain('Airport transfer');
    let lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    expect(lastServicesCall[1][1]).toMatchObject({ kind: 'package', catalogId: 'p1' });
    expect(lastServicesCall[1][1].children).toHaveLength(2);

    const removeFromPackageButton = Array.from(container.querySelectorAll('button'))
      .find(btn => btn.title === 'Remove from package');
    expect(removeFromPackageButton).toBeTruthy();
    await act(async () => { removeFromPackageButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    const packageEntry = lastServicesCall[1].find(entry => entry.kind === 'package');
    expect(packageEntry.children).toHaveLength(1);
    expect(packageEntry.customized).toBe(true);
    expect(container.innerHTML).toContain('Custom package');

    await act(async () => { root.unmount(); });
  });

  // P0 (round4 #2): a package with no Budget catalog entry must be creatable straight from the
  // invoice - it should never claim to be "missing from the catalog" (it was never in one), and
  // its own children/name/price must persist on the invoice itself.
  it('adds a custom package with no Budget catalog entry, storing its full contents on the invoice', async () => {
    const root = mount();
    await flush();

    const nameField = container.querySelector('textarea[placeholder="New custom package name"]');
    expect(nameField).toBeTruthy();
    await act(async () => {
      nameField.focus();
      setFieldValue(nameField, 'Bespoke concierge programme');
    });
    await act(async () => { findButton('Add custom package').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    const packageEntry = lastServicesCall[1].find(entry => entry.kind === 'package' && entry.name === 'Bespoke concierge programme');
    expect(packageEntry).toMatchObject({ catalogId: '', customized: true, children: [] });

    expect(container.innerHTML).toContain('Bespoke concierge programme');
    expect(container.innerHTML).toContain('Custom package');
    expect(container.innerHTML).not.toContain('Missing');

    await act(async () => { root.unmount(); });
  });

  // Special Offer packages (hidden: true) are deliberately excluded from the public Program
  // Budget PDF, but an admin must still be able to pick them here - labeled so they're never
  // mistaken for one of the public programs.
  it('lists hidden "Special Offer" packages in the catalog picker, and adds one with no payment schedule at its full listed price', async () => {
    const root = mount();
    await flush();

    expect(container.innerHTML).toContain('Special Offer — Initial Payment');
    expect(container.innerHTML).toContain('Special offer');

    const packageSelect = container.querySelector('select[aria-label="Choose package from catalog"]');
    expect(packageSelect).toBeTruthy();
    await act(async () => { selectOption(packageSelect, 'p6'); });
    await flush();

    const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    const packageEntry = lastServicesCall[1].find(entry => entry.kind === 'package' && entry.catalogId === 'p6');
    expect(packageEntry).toBeTruthy();
    // No payment schedule on this package (spec §2.2) - the whole package is billed as a single
    // payment at its full listed price, with no milestone/percent breakdown to pick from.
    expect(container.innerHTML).toContain('7580');

    await act(async () => { root.unmount(); });
  });

  // Regression: "% of package" used to always default to 0% (previously always 100%) with no
  // link to the catalog's own Payment Schedule - an admin had to know the right number by heart.
  // It should now seed the first click from the package's first unbilled schedule milestone
  // (150/250 = 60% here), not a hardcoded constant.
  it('"% of package" defaults to the package\'s next unused Payment Schedule share, not 0% or 100%', async () => {
    const root = mount();
    await flush();

    const packageSelect = container.querySelector('select[aria-label="Choose package from catalog"]');
    await act(async () => { selectOption(packageSelect, 'p1'); });
    await flush();

    const percentButton = findButton('% From package');
    expect(percentButton).toBeTruthy();
    await act(async () => { percentButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    let lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    let percentEntry = lastServicesCall[1].find(entry => entry.kind === 'percent');
    expect(percentEntry.percent).toBe(60);

    // A second click should seed from the schedule's next step (Final payment: 100/250 = 40%),
    // not repeat 0%/100% or the same 60% again.
    await act(async () => { percentButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    const percentEntries = lastServicesCall[1].filter(entry => entry.kind === 'percent');
    expect(percentEntries).toHaveLength(2);
    expect(percentEntries[1].percent).toBe(40);

    await act(async () => { root.unmount(); });
  });

  // Bug report: ps-6-style schedules (Special Offer - Programme Fee, p7) have several equal-percent
  // milestones (25%, 25%, 25%, 25%) - clicking "% of package" a second time used to be rejected as
  // "already on the invoice" because the two resulting rows shared the same (packageId, percent)
  // identity, even though they represent two distinct schedule milestones.
  it('allows two equal-percent schedule milestones from the same package on one invoice', async () => {
    const root = mount();
    await flush();

    const packageSelect = container.querySelector('select[aria-label="Choose package from catalog"]');
    await act(async () => { selectOption(packageSelect, 'p7'); });
    await flush();

    const percentButton = findButton('% From package');
    expect(percentButton).toBeTruthy();
    await act(async () => { percentButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();
    await act(async () => { percentButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    const percentEntries = lastServicesCall[1].filter(entry => entry.kind === 'percent');
    expect(percentEntries).toHaveLength(2);
    expect(percentEntries[0].percent).toBe(25);
    expect(percentEntries[1].percent).toBe(25);

    await act(async () => { root.unmount(); });
  });

  // Bug report: adding a package used to only offer the full listed price, with no way to bill
  // just a share of it (e.g. the first Payment Schedule milestone) - the only route to a percent
  // row required adding the whole package first, then deleting it again. The catalog picker's
  // package entry now offers a "% of package" action directly, with no full package row involved.
  it('adds a "% of package" share straight from the catalog picker, without adding the full package first', async () => {
    const root = mount();
    await flush();

    await act(async () => { findButton('From catalog').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();
    await act(async () => { findButton('% of package', true).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const percentButton = findButton('Full program');
    expect(percentButton).toBeTruthy();
    await act(async () => { percentButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    const services = lastServicesCall[1];
    expect(services.some(entry => entry.kind === 'package')).toBe(false);
    const percentEntry = services.find(entry => entry.kind === 'percent');
    expect(percentEntry).toMatchObject({ packageId: 'p1', percent: 60 });

    await act(async () => { root.unmount(); });
  });

  // design-tasks-2 §5: clicking a package under "Recent (click to add)" swaps it with the active
  // package - the clicked one becomes the package in Package & PDF components, and the previously
  // active one drops back into Recent - instead of invisibly appending a second package entry.
  it('clicking a Recent package swaps it with the active package', async () => {
    const activePackage = { id: 'entry-pkg-1', kind: 'package', catalogId: 'p1', children: [{ id: 'child-1', kind: 'item', catalogId: '10' }] };
    const recentPackage = { id: 'recent-pkg-6', kind: 'package', catalogId: 'p6', children: [{ id: 'child-2', kind: 'item', catalogId: '10' }] };
    get.mockImplementation(path => {
      if (path === 'invoiceBuilder') {
        return Promise.resolve({
          exists: () => true,
          val: () => ({ ...fixtureInvoiceData, invoiceServices: [activePackage], recentServices: [recentPackage] }),
        });
      }
      if (path === 'budget/items') return Promise.resolve({ exists: () => true, val: () => fixtureItems });
      if (path === 'budget/packages') return Promise.resolve({ exists: () => true, val: () => fixturePackages });
      if (path === 'budget/technical') return Promise.resolve({ exists: () => true, val: () => fixtureTechnical });
      return Promise.resolve({ exists: () => false, val: () => null });
    });

    const root = mount();
    await flush();

    const recentChip = findButton('Special Offer — Initial Payment');
    expect(recentChip).toBeTruthy();
    await act(async () => { recentChip.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    const packageEntries = lastServicesCall[1].filter(entry => entry.kind === 'package');
    expect(packageEntries).toHaveLength(1);
    expect(packageEntries[0].catalogId).toBe('p6');

    const lastRecentCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/recentServices').pop();
    expect(lastRecentCall[1].some(entry => entry.kind === 'package' && entry.catalogId === 'p1')).toBe(true);

    await act(async () => { root.unmount(); });
  });

  it('deletes a custom service from the invoice', async () => {
    const root = mount();
    await flush();

    const nameField = container.querySelector('textarea[placeholder="Add a custom line…"]');
    const priceField = container.querySelector('textarea[aria-label="New custom line price"]');
    await act(async () => {
      nameField.focus();
      setFieldValue(nameField, 'Courier fee');
    });
    await act(async () => {
      priceField.focus();
      setFieldValue(priceField, '25');
      priceField.blur();
    });
    await flush();

    expect(container.innerHTML).toContain('Courier fee');

    const removeButtons = Array.from(container.querySelectorAll('button[title="Remove"]'));
    expect(removeButtons.length).toBeGreaterThan(0);
    await act(async () => { removeButtons[removeButtons.length - 1].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    expect(container.innerHTML).not.toContain('Courier fee');
    const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
    expect(lastServicesCall[1].some(entry => entry.name === 'Courier fee')).toBe(false);

    await act(async () => { root.unmount(); });
  });

  // Bug report: after editing a service's description, the field stayed permanently expanded
  // (full multi-line textarea) instead of collapsing back to the single-line toggle like every
  // sibling row - descriptionOpen never reset to false on blur.
  it('collapses a service description back to the single-line toggle after editing it', async () => {
    const root = mount();
    await flush();

    const nameField = container.querySelector('textarea[placeholder="Add a custom line…"]');
    const priceField = container.querySelector('textarea[aria-label="New custom line price"]');
    await act(async () => {
      nameField.focus();
      setFieldValue(nameField, 'Courier fee');
    });
    await act(async () => {
      priceField.focus();
      setFieldValue(priceField, '25');
      priceField.blur();
    });
    await flush();

    const descriptionToggle = findButton('+ Add description', true);
    expect(descriptionToggle).toBeTruthy();
    await act(async () => { descriptionToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const descriptionField = container.querySelector('textarea[aria-label="Description"]');
    expect(descriptionField).toBeTruthy();
    await act(async () => {
      descriptionField.focus();
      setFieldValue(descriptionField, 'Same-day courier from the clinic.');
      descriptionField.blur();
    });
    await flush();

    expect(container.querySelector('textarea[aria-label="Description"]')).toBeFalsy();
    expect(findButton('Same-day courier from the clinic.', true)).toBeTruthy();

    await act(async () => { root.unmount(); });
  });

  // Regression (P0, round4 #1): selecting/starting a different client used to have no dedicated
  // affordance at all, so admins fell back to "Add customer", which appended the new client's
  // name onto the previous one instead of replacing it - two unrelated cases then rendered as one
  // merged payer. "New case" must start a blank payer while keeping the old one selectable again.
  it('starting a new payer case replaces the active payer instead of merging with the previous client', async () => {
    const root = mount();
    await flush();

    const payerToggle = Array.from(container.querySelectorAll('[role="button"]')).find(el => el.textContent.includes('Payer'));
    await act(async () => { payerToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const activeNameFieldValues = () => Array.from(container.querySelectorAll('textarea[placeholder="Name"]')).map(field => field.value);
    expect(activeNameFieldValues()).toEqual(['Anna Example']);

    await act(async () => { findButton('New case').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    // The previous client's name field must be gone from the active payer, not merged alongside a
    // second, blank one - "New case" replaces the active payer, it never appends to it.
    expect(activeNameFieldValues()).toEqual(['']);

    const nameField = container.querySelector('textarea[placeholder="Name"]');
    await act(async () => {
      nameField.focus();
      setFieldValue(nameField, 'Testov');
      nameField.blur();
    });
    await flush();

    expect(activeNameFieldValues()).toEqual(['Testov']);

    // Switching back to the previous case must restore it exactly, still with no merging.
    const caseSelect = Array.from(container.querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.text.includes('Anna Example')));
    expect(caseSelect).toBeTruthy();
    const originalCaseOption = Array.from(caseSelect.options).find(option => option.text.includes('Anna Example'));
    await act(async () => {
      caseSelect.value = originalCaseOption.value;
      caseSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();

    expect(activeNameFieldValues()).toEqual(['Anna Example']);

    await act(async () => { root.unmount(); });
  });

  // Round4 #7: Beneficiary/Payer fields should show only the value (or a placeholder when empty),
  // never a "TITLE"/"IBAN"/"CUSTOMER 1"-style label above every field.
  it('shows no field labels above Beneficiary/Payer values, only placeholders', async () => {
    const root = mount();
    await flush();

    const beneficiaryToggle = Array.from(container.querySelectorAll('[role="button"]')).find(el => el.textContent.includes('Beneficiary'));
    const payerToggle = Array.from(container.querySelectorAll('[role="button"]')).find(el => el.textContent.includes('Payer'));
    await act(async () => { beneficiaryToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { payerToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const removedLabels = ['Title', 'IBAN', 'Bank name', 'SWIFT code', 'Customer 1'];
    const spanTexts = Array.from(container.querySelectorAll('span')).map(span => span.textContent.trim());
    removedLabels.forEach(label => expect(spanTexts).not.toContain(label));

    expect(container.querySelector('textarea[placeholder="Title"]')).toBeTruthy();
    expect(container.querySelector('textarea[placeholder="IBAN"]')).toBeTruthy();
    expect(container.querySelector('textarea[placeholder="Name"]')).toBeTruthy();

    await act(async () => { root.unmount(); });
  });

  // Unification with documentsBuilder's Template/Data toggle: the beneficiary's payment-purpose
  // template (with {{invoiceNumber}}/{{invoiceDate}} placeholders) can be viewed either as the raw
  // template being edited, or as a live preview of what it currently resolves to - without needing
  // a separate "Purpose of the payment" field elsewhere (that field was removed from Summary).
  it('switches the payment purpose field between the raw template and its resolved preview', async () => {
    const root = mount();
    await flush();

    const beneficiaryToggle = Array.from(container.querySelectorAll('[role="button"]')).find(el => el.textContent.includes('Beneficiary'));
    await act(async () => { beneficiaryToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    const purposeField = container.querySelector('textarea[aria-label="Payment purpose"]');
    expect(purposeField).toBeTruthy();
    const template = 'Payment for invoice {{invoiceNumber}} dated {{invoiceDate}}.';
    await act(async () => {
      purposeField.focus();
      setFieldValue(purposeField, template);
      purposeField.blur();
    });
    await flush();

    // Template mode (the default) shows the raw placeholders, unresolved.
    expect(container.querySelector('textarea[aria-label="Payment purpose"]').value).toBe(template);
    expect(container.querySelector('[aria-label="Payment purpose (resolved preview)"]')).toBeNull();

    const dataToggle = findButton('Data', true);
    expect(dataToggle).toBeTruthy();
    await act(async () => { dataToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    // Data mode shows the resolved preview instead of the editable template field.
    expect(container.querySelector('textarea[aria-label="Payment purpose"]')).toBeNull();
    const preview = container.querySelector('[aria-label="Payment purpose (resolved preview)"]');
    expect(preview).toBeTruthy();
    const { invoiceNumber, invoiceDate } = generateInvoiceIdentifiers(getTodayYmd());
    expect(preview.textContent).toBe(applyPaymentPurposePlaceholders(template, { invoiceNumber, invoiceDate }));

    // Switching back to Template restores the editable raw field with the same text.
    const templateToggle = findButton('Template', true);
    await act(async () => { templateToggle.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();
    expect(container.querySelector('textarea[aria-label="Payment purpose"]').value).toBe(template);

    await act(async () => { root.unmount(); });
  });

  // round4 #5/#6: a committed tax rate joins a shared recent-rates list (comma or period decimal),
  // offered as a one-click quick-pick with its own delete, the same pattern used for services.
  it('remembers a committed tax rate for one-click reuse, with a trash icon to forget it', async () => {
    const root = mount();
    await flush();

    const taxField = container.querySelector('textarea[aria-label="Taxes (%)"]');
    expect(taxField).toBeTruthy();
    await act(async () => {
      taxField.focus();
      setFieldValue(taxField, '8,5');
      taxField.blur();
    });
    await flush();

    let persistedTaxPercent = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/taxPercent').pop();
    expect(persistedTaxPercent[1]).toBe(8.5);
    let persistedRates = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/recentTaxRates').pop();
    expect(persistedRates[1]).toEqual([{ id: expect.any(String), value: 8.5 }]);
    expect(findButton('8.5%')).toBeTruthy();

    // Change the field away, then click the saved 8.5% chip to reapply it in one click.
    await act(async () => {
      taxField.focus();
      setFieldValue(taxField, '0');
      taxField.blur();
    });
    await flush();
    await act(async () => { findButton('8.5%').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    persistedTaxPercent = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/taxPercent').pop();
    expect(persistedTaxPercent[1]).toBe(8.5);

    // Delete it from recent - it disappears from the quick-pick list without touching the invoice's own tax field.
    const deleteButton = Array.from(container.querySelectorAll('button')).find(btn => btn.title === 'Remove this rate from recent');
    expect(deleteButton).toBeTruthy();
    await act(async () => { deleteButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();

    expect(findButton('8.5%')).toBeFalsy();
    persistedRates = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/recentTaxRates').pop();
    expect(persistedRates[1]).toEqual([]);

    await act(async () => { root.unmount(); });
  });

  // Batch 14: the calculation rows (Taxes, Debt/Deposit, Subtotal, Amount to be paid) moved out of
  // Summary and now live at the tail of Other Expenses, behind a single "Total" divider.
  it('moves Taxes/Debt-Deposit/Subtotal/Amount-to-be-paid into the tail of Other expenses, out of Summary', async () => {
    const root = mount();
    await flush();

    const otherExpensesHeading = Array.from(container.querySelectorAll('h2')).find(h2 => h2.textContent === 'Other expenses');
    expect(otherExpensesHeading).toBeTruthy();

    const otherExpensesPanel = otherExpensesHeading.closest('section');

    // The totals tail (and its "Total" divider) now lives inside the Other expenses panel.
    expect(otherExpensesPanel.textContent).toContain('Total');
    expect(otherExpensesPanel.querySelector('textarea[aria-label="Taxes (%)"]')).toBeTruthy();
    expect(otherExpensesPanel.textContent).toContain('Subtotal');
    expect(otherExpensesPanel.textContent).toContain('Amount to be paid');
    const debtField = Array.from(otherExpensesPanel.querySelectorAll('span')).find(span => span.textContent === 'Debt/Deposit');
    expect(debtField).toBeTruthy();

    // Batch 15: Summary is gone entirely - no heading left anywhere on the page.
    const summaryHeading = Array.from(container.querySelectorAll('h2')).find(h2 => h2.textContent === 'Summary');
    expect(summaryHeading).toBeFalsy();

    await act(async () => { root.unmount(); });
  });

  // Batch 15: Invoice date/Due date relocated out of the (now-removed) Summary block into a slim
  // inline row at the tail of Other Expenses, directly above the "Total" divider.
  it('shows the Invoice/Due dates as an inline row in Other expenses, with an "upon receipt" placeholder when Due date is empty', async () => {
    const root = mount();
    await flush();

    const otherExpensesHeading = Array.from(container.querySelectorAll('h2')).find(h2 => h2.textContent === 'Other expenses');
    const otherExpensesPanel = otherExpensesHeading.closest('section');

    const invoiceDateInput = otherExpensesPanel.querySelector('input[type="date"]:not([aria-label])');
    const dueDateInput = otherExpensesPanel.querySelector('input[aria-label="Due date (empty = payable upon receipt)"]');
    expect(invoiceDateInput).toBeTruthy();
    expect(dueDateInput).toBeTruthy();
    expect(otherExpensesPanel.textContent).toContain('→');

    // Empty Due date renders the "upon receipt" placeholder text, matching the PDF default.
    expect(dueDateInput.value).toBe('');
    expect(otherExpensesPanel.textContent).toContain('upon receipt');

    await act(async () => { setFieldValue(dueDateInput, '2026-07-25'); });
    expect(otherExpensesPanel.textContent).not.toContain('upon receipt');

    await act(async () => { setFieldValue(dueDateInput, ''); });
    expect(otherExpensesPanel.textContent).toContain('upon receipt');

    await act(async () => { root.unmount(); });
  });

  describe('expected expenses', () => {
    // round7 spec D: Expected Expenses lives behind its own top-level tab, structurally separate
    // from the regular invoice-creation flow - every test below must switch to it first.
    const switchToExpectedExpensesTab = async () => {
      await act(async () => { findButton('Expected expenses', true).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
    };

    const createPlan = async () => {
      await act(async () => { findButton('Choose a package').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
      const packageButton = findButton('Full program');
      expect(packageButton).toBeTruthy();
      await act(async () => { packageButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
    };

    it('builds a template from a package, auto-calculating package-percent rows from its catalog schedule', async () => {
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      await createPlan();

      expect(container.innerHTML).toContain('To start the program');
      expect(container.innerHTML).toContain('Final payment');
      expect(container.innerHTML).toContain('Due: €171');
      expect(container.innerHTML).toContain('Due: €114');

      const persistedCalls = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy');
      expect(persistedCalls.length).toBeGreaterThan(0);
      const plan = persistedCalls[persistedCalls.length - 1][1];
      expect(plan.packageId).toBe('p1');
      expect(plan.milestones).toHaveLength(2);
      expect(plan.milestones[0]).toMatchObject({ title: 'To start the program', taxPercent: 14, showPackageOverview: true });
      expect(plan.milestones[0].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 60 });
      expect(plan.milestones[1]).toMatchObject({ title: 'Final payment', showPackageOverview: false });
      expect(plan.milestones[1].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 40 });

      await act(async () => { root.unmount(); });
    });

    // Special Offer — Programme Fee (ps-6): its payment schedule uses { percent: 25 } entries
    // instead of { amount }, so building the plan must resolve them the same way an amount-based
    // schedule (like ps-1) is resolved.
    it('builds an Expected Expenses plan from a percent-based schedule (ps-6 format)', async () => {
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      await act(async () => { findButton('Choose a package').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
      const packageButton = findButton('Special Offer — Programme Fee');
      expect(packageButton).toBeTruthy();
      await act(async () => { packageButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const persistedCalls = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy');
      expect(persistedCalls.length).toBeGreaterThan(0);
      const plan = persistedCalls[persistedCalls.length - 1][1];
      expect(plan.packageId).toBe('p7');
      // 06.11: the Programme Fee is one half of a two-part offer - its Initial Payment (p6) is
      // billed first and separately, then the four 25% payments of ps-6.
      expect(plan.milestones).toHaveLength(5);
      expect(plan.milestones[0].services[0]).toMatchObject({ kind: 'percent', packageId: 'p6', percent: 100 });
      plan.milestones.slice(1).forEach(milestone => {
        expect(milestone.services[0]).toMatchObject({ kind: 'percent', packageId: 'p7', percent: 25 });
      });
      // 29,700 EUR x 25% = 7,425 EUR per milestone (checklist item in the import spec), before tax -
      // plus the Special Offer template's SM deposits (2 x 300) on the first programme payment.
      expect(container.innerHTML).toContain('Subtotal: €8,025');
      expect(plan.milestones[1].services.slice(1).map(entry => entry.name)).toEqual([
        'Deposit for transportation of SM',
        'Deposit for medications of SM',
      ]);
      // No template on the backend yet -> the bundled sample is written there, under the
      // Initial Payment package, for the admin to edit later.
      const templateCall = set.mock.calls.find(([path]) => path === 'invoiceBuilder/expectedExpensesTemplates/p6');
      expect(templateCall).toBeTruthy();
      expect(templateCall[1].milestones).toHaveLength(5);

      await act(async () => { root.unmount(); });
    });

    it('adding a service to a schedule group updates its due amount and is persisted on that group only', async () => {
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      await createPlan();

      const milestoneNameFields = Array.from(container.querySelectorAll('textarea[placeholder="Add a custom line…"]'));
      expect(milestoneNameFields).toHaveLength(2);
      const milestoneAddRow = milestoneNameFields[0].parentElement;
      const priceField = milestoneAddRow.querySelector('textarea[aria-label="New custom line price"]');
      const addButton = Array.from(milestoneAddRow.querySelectorAll('button')).find(btn => btn.textContent.trim() === 'Add');

      await act(async () => {
        milestoneNameFields[0].focus();
        setFieldValue(milestoneNameFields[0], 'Deposit for transportation of SM');
        setFieldValue(priceField, '300');
      });
      await act(async () => { addButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      expect(container.innerHTML).toContain('Deposit for transportation of SM');
      expect(container.innerHTML).toContain('Due: €513');

      const plan = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy').pop()[1];
      expect(plan.milestones[0].services).toHaveLength(2);
      expect(plan.milestones[0].services[1]).toMatchObject({ name: 'Deposit for transportation of SM', price: 300 });
      expect(plan.milestones[1].services).toHaveLength(1);

      await act(async () => { root.unmount(); });
    });

    it('recalculates scheduled package rows while preserving extra services', async () => {
      const savedPlan = {
        packageId: 'p1',
        packageSnapshot: { name: 'Full program', listedPrice: 250, currency: 'EUR', children: [] },
        milestones: [
          {
            id: 'm1', title: 'Old title 1', taxPercent: 14, showPackageOverview: true,
            services: [
              { id: 'stale-1', kind: 'percent', packageId: 'p1', percent: 10, expectedExpenseRole: 'scheduled' },
              { id: 'custom-1', kind: 'custom', name: 'Deposit for transportation of SM', price: 300 },
            ],
          },
          {
            id: 'm2', title: 'Old title 2', taxPercent: 14, showPackageOverview: false,
            services: [{ id: 'stale-2', kind: 'percent', packageId: 'p1', percent: 10, expectedExpenseRole: 'scheduled' }],
          },
        ],
      };
      get.mockImplementation(path => {
        if (path === 'invoiceBuilder') return Promise.resolve({ exists: () => true, val: () => ({ ...fixtureInvoiceData, expectedExpensesByCase: { legacy: savedPlan } }) });
        if (path === 'budget/items') return Promise.resolve({ exists: () => true, val: () => fixtureItems });
        if (path === 'budget/packages') return Promise.resolve({ exists: () => true, val: () => fixturePackages });
        if (path === 'budget/technical') return Promise.resolve({ exists: () => true, val: () => fixtureTechnical });
        return Promise.resolve({ exists: () => false, val: () => null });
      });
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      const recalculateButton = findButton('Recalculate');
      expect(recalculateButton).toBeTruthy();
      await act(async () => { recalculateButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const plan = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy').pop()[1];
      expect(plan.milestones[0].services).toHaveLength(2);
      expect(plan.milestones[0].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 60, expectedExpenseRole: 'scheduled' });
      expect(plan.milestones[0].services[1]).toMatchObject({ name: 'Deposit for transportation of SM', price: 300 });
      expect(plan.milestones[1].services).toHaveLength(1);
      expect(plan.milestones[1].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 40, expectedExpenseRole: 'scheduled' });

      await act(async () => { root.unmount(); });
    });

    it('replaces legacy unmarked scheduled package rows while preserving extra services', async () => {
      const savedPlan = {
        packageId: 'p1',
        milestones: [
          { id: 'm1', title: 'Old title 1', taxPercent: 14, showPackageOverview: true, services: ['idp1 || 10%', 'Deposit for transportation of SM || 300'] },
          { id: 'm2', title: 'Old title 2', taxPercent: 14, showPackageOverview: false, services: ['idp1 || 10%'] },
        ],
      };
      get.mockImplementation(path => {
        if (path === 'invoiceBuilder') return Promise.resolve({ exists: () => true, val: () => ({ ...fixtureInvoiceData, expectedExpensesByCase: { legacy: savedPlan } }) });
        if (path === 'budget/items') return Promise.resolve({ exists: () => true, val: () => fixtureItems });
        if (path === 'budget/packages') return Promise.resolve({ exists: () => true, val: () => fixturePackages });
        if (path === 'budget/technical') return Promise.resolve({ exists: () => true, val: () => fixtureTechnical });
        return Promise.resolve({ exists: () => false, val: () => null });
      });
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      const recalculateButton = findButton('Recalculate');
      expect(recalculateButton).toBeTruthy();
      await act(async () => { recalculateButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const plan = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy').pop()[1];
      expect(plan.milestones[0].services).toHaveLength(2);
      expect(plan.milestones[0].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 60, expectedExpenseRole: 'scheduled' });
      expect(plan.milestones[0].services[1]).toMatchObject({ kind: 'custom', name: 'Deposit for transportation of SM', price: 300 });
      expect(plan.milestones[1].services).toHaveLength(1);
      expect(plan.milestones[1].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 40, expectedExpenseRole: 'scheduled' });

      await act(async () => { root.unmount(); });
    });

    it('preserves user-added package percent rows when recalculating', async () => {
      const savedPlan = {
        packageId: 'p1',
        milestones: [
          { id: 'm1', title: 'Old title 1', taxPercent: 14, showPackageOverview: true, services: [{ id: 'manual-percent', kind: 'percent', packageId: 'p1', percent: 10 }] },
          { id: 'm2', title: 'Old title 2', taxPercent: 14, showPackageOverview: false, services: [] },
        ],
      };
      get.mockImplementation(path => {
        if (path === 'invoiceBuilder') return Promise.resolve({ exists: () => true, val: () => ({ ...fixtureInvoiceData, expectedExpensesByCase: { legacy: savedPlan } }) });
        if (path === 'budget/items') return Promise.resolve({ exists: () => true, val: () => fixtureItems });
        if (path === 'budget/packages') return Promise.resolve({ exists: () => true, val: () => fixturePackages });
        if (path === 'budget/technical') return Promise.resolve({ exists: () => true, val: () => fixtureTechnical });
        return Promise.resolve({ exists: () => false, val: () => null });
      });
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      const recalculateButton = findButton('Recalculate');
      expect(recalculateButton).toBeTruthy();
      await act(async () => { recalculateButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const plan = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy').pop()[1];
      expect(plan.milestones[0].services).toHaveLength(2);
      expect(plan.milestones[0].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 60, expectedExpenseRole: 'scheduled' });
      expect(plan.milestones[0].services[1]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 10 });
      expect(plan.milestones[0].services[1].expectedExpenseRole).toBeUndefined();
      expect(plan.milestones[1].services).toHaveLength(1);
      expect(plan.milestones[1].services[0]).toMatchObject({ kind: 'percent', packageId: 'p1', percent: 40, expectedExpenseRole: 'scheduled' });

      await act(async () => { root.unmount(); });
    });


    it('deletes the whole plan', async () => {
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      await createPlan();
      expect(container.innerHTML).toContain('To start the program');

      const deleteButton = findButton('Delete plan');
      expect(deleteButton).toBeTruthy();
      await act(async () => { deleteButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      expect(container.innerHTML).not.toContain('To start the program');
      expect(container.innerHTML).toContain('Choose a package');
      const plan = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy').pop()[1];
      expect(plan).toBeNull();

      await act(async () => { root.unmount(); });
    });

    describe('plans by payer case', () => {
      const plan = (name, price) => ({
        packageId: 'p1',
        packageSnapshot: { name, listedPrice: 250, currency: 'EUR', children: [] },
        milestones: [{ id: 'm1', title: 'Stage', taxPercent: 0, showPackageOverview: true, services: [{ id: 's1', kind: 'custom', name: `${name} service`, price }] }],
      });
      const seed = overrides => {
        const base = get.getMockImplementation();
        const invoice = {
          ...fixtureInvoiceData,
          payerCases: [{ id: 'c1', customers: [{ name: 'Anna Example' }] }, { id: 'c2', customers: [{ name: 'Berta Example' }] }],
          payerCaseIds: ['c1', 'c2'],
          ...overrides,
        };
        get.mockImplementation(path => (path === 'invoiceBuilder'
          ? Promise.resolve({ exists: () => true, val: () => invoice })
          : base(path)));
      };
      const planWrites = () => set.mock.calls.filter(([path]) => path.startsWith('invoiceBuilder/expectedExpenses') && !path.includes('Templates'));
      const pick = async (label, value) => {
        await act(async () => { selectOption(container.querySelector(`select[aria-label="${label}"]`), value); });
        await flush();
      };

      it('shows the plan of the selected case and saves edits only to that case', async () => {
        seed({ expectedExpensesByCase: { c1: plan('Alpha', 100), c2: plan('Beta', 200) } });
        const root = mount();
        await flush();
        await switchToExpectedExpensesTab();
        expect(container.innerHTML).toContain('Alpha service');
        expect(container.innerHTML).not.toContain('Beta service');

        await pick('Active case', 'c2');
        expect(container.innerHTML).toContain('Beta service');
        expect(container.innerHTML).not.toContain('Alpha service');

        await act(async () => { findButton('Delete plan').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        await flush();
        expect(planWrites()).toEqual([['invoiceBuilder/expectedExpensesByCase/c2', null]]);

        await pick('Active case', 'c1');
        expect(container.innerHTML).toContain('Alpha service');
        await act(async () => { root.unmount(); });
      });

      it('copies another case\'s plan as a base with fresh ids, leaving the source untouched', async () => {
        seed({ expectedExpensesByCase: { c2: plan('Beta', 200) } });
        const root = mount();
        await flush();
        await switchToExpectedExpensesTab();
        await pick('Copy a plan from another case', 'case:c2');

        expect(window.confirm).not.toHaveBeenCalled();
        const writes = planWrites();
        expect(writes).toHaveLength(1);
        expect(writes[0][0]).toBe('invoiceBuilder/expectedExpensesByCase/c1');
        expect(writes[0][1].milestones[0].services[0]).toMatchObject({ name: 'Beta service', price: 200 });
        expect(writes[0][1].milestones[0].id).not.toBe('m1');
        expect(writes[0][1].milestones[0].services[0].id).not.toBe('s1');
        await act(async () => { root.unmount(); });
      });

      it('keeps the case\'s own plan when replacing it with a copy is not confirmed', async () => {
        window.confirm = jest.fn(() => false);
        seed({ expectedExpensesByCase: { c1: plan('Alpha', 100), c2: plan('Beta', 200) } });
        const root = mount();
        await flush();
        await switchToExpectedExpensesTab();
        await pick('Copy a plan from another case', 'case:c2');
        expect(window.confirm).toHaveBeenCalledTimes(1);
        expect(planWrites()).toHaveLength(0);
        expect(container.innerHTML).toContain('Alpha service');
        await act(async () => { root.unmount(); });
      });

      it('offers the old shared plan as a base without assigning it to any case', async () => {
        seed({});
        const base = get.getMockImplementation();
        get.mockImplementation(path => (path === 'invoiceBuilder/expectedExpenses'
          ? Promise.resolve({ exists: () => true, val: () => plan('Old', 300) })
          : base(path)));
        const root = mount();
        await flush();
        await switchToExpectedExpensesTab();
        expect(container.innerHTML).not.toContain('Old service');
        await pick('Copy a plan from another case', 'legacy-plan');
        expect(container.innerHTML).toContain('Old service');
        expect(planWrites().map(([path]) => path)).toEqual(['invoiceBuilder/expectedExpensesByCase/c1']);
        await act(async () => { root.unmount(); });
      });

      it('deletes the plan together with its case', async () => {
        seed({ expectedExpensesByCase: { c1: plan('Alpha', 100), c2: plan('Beta', 200) } });
        const root = mount();
        await flush();
        const payer = Array.from(container.querySelectorAll('[role="button"]')).find(node => node.textContent.includes('Payer'));
        await act(async () => { payer.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        await act(async () => { findButton('Delete case').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        await flush();
        expect(window.confirm.mock.calls[0][0]).toContain('expected expenses plan');
        expect(planWrites()).toEqual([['invoiceBuilder/expectedExpensesByCase/c1', null]]);
        await act(async () => { root.unmount(); });
      });

      it('adds a Recent service to a milestone, offering neither packages nor services already there', async () => {
        seed({
          expectedExpensesByCase: { c1: plan('Alpha', 100) },
          recentServices: [
            { id: 'r1', kind: 'custom', name: 'Recent gift', price: 55 },
            { id: 'r2', kind: 'package', catalogId: 'p1', children: [] },
            { id: 'r3', kind: 'percent', packageId: 'p1', percent: 10 },
            { id: 'r4', kind: 'custom', name: 'Alpha service', price: 100 },
            { id: 'r5', kind: 'item', catalogId: '11' },
          ],
        });
        const root = mount();
        await flush();
        await switchToExpectedExpensesTab();
        const chips = () => Array.from(container.querySelectorAll('details button')).map(b => b.textContent.trim()).filter(text => text.includes(' · '));
        expect(chips()).toEqual(['Recent gift · €55', 'Airport transfer · €90']);
        await act(async () => { findButton('Recent gift').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        await flush();
        const [path, saved] = planWrites().pop();
        expect(path).toBe('invoiceBuilder/expectedExpensesByCase/c1');
        expect(saved.milestones[0].services[1]).toMatchObject({ kind: 'custom', name: 'Recent gift', price: 55 });
        expect(saved.milestones[0].services[1].id).not.toBe('r1');
        expect(chips()).toEqual(['Airport transfer · €90']);
        await act(async () => { root.unmount(); });
      });
    });

    it('uploads a standalone expected-expenses JSON straight into the active case', async () => {
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      const heading = Array.from(container.querySelectorAll('h2')).find(h => h.textContent === 'Expected expenses');
      const panel = heading.closest('section');
      const uploadButton = Array.from(panel.querySelectorAll('button')).find(btn => btn.textContent.includes('Upload'));
      const fileInput = panel.querySelector('input[type="file"]');
      expect(uploadButton).toBeTruthy();
      expect(fileInput).toBeTruthy();

      const fileText = JSON.stringify(expectedExpensesSeed);
      const file = new File([fileText], 'expected-expenses.json', { type: 'application/json' });
      // jsdom's File/Blob doesn't implement .text() - the component relies on it, so stub it here.
      file.text = () => Promise.resolve(fileText);
      Object.defineProperty(fileInput, 'files', { value: [file] });
      await act(async () => { fileInput.dispatchEvent(new Event('change', { bubbles: true })); });
      await flush();

      expect(container.innerHTML).toContain('To start the program');
      expect(container.innerHTML).toContain('On the 36th week of pregnancy');

      const plan = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy').pop()[1];
      expect(plan.packageId).toBe('3');
      expect(plan.milestones).toHaveLength(6);
      expect(plan.milestones[1].services[1]).toMatchObject({ name: 'Deposit for transportation of SM', price: 300 });

      await act(async () => { root.unmount(); });
    });

    // round4 #4: a package with no Budget catalog entry has no catalog schedule to build a plan
    // from, so the admin builds one by hand - each row is a fixed amount, not a live percent share.
    it('builds an Expected Expenses plan from a hand-built custom schedule, and saves it to Recent for reuse', async () => {
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      await act(async () => { findButton('Custom package/schedule').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const nameField = container.querySelector('textarea[placeholder="Package name"]');
      const priceField = container.querySelector('textarea[placeholder="Total price"]');
      await act(async () => {
        nameField.focus();
        setFieldValue(nameField, 'Bespoke concierge programme');
        priceField.focus();
        setFieldValue(priceField, '10000');
      });

      const titleField = container.querySelector('textarea[placeholder="Payment title"]');
      const amountField = container.querySelector('textarea[placeholder="Amount"]');
      await act(async () => {
        titleField.focus();
        setFieldValue(titleField, 'Deposit');
        amountField.focus();
        setFieldValue(amountField, '4000');
      });

      await act(async () => { findButton('Add row').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
      const titleFields = container.querySelectorAll('textarea[placeholder="Payment title"]');
      const amountFields = container.querySelectorAll('textarea[placeholder="Amount"]');
      await act(async () => {
        titleFields[1].focus();
        setFieldValue(titleFields[1], 'Final payment');
        amountFields[1].focus();
        setFieldValue(amountFields[1], '6000');
      });

      await act(async () => { findButton('Create plan').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const plan = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/expectedExpensesByCase/legacy').pop()[1];
      expect(plan.packageId).toBe('');
      expect(plan.packageSnapshot).toMatchObject({ name: 'Bespoke concierge programme', listedPrice: 10000 });
      expect(plan.milestones).toHaveLength(2);
      expect(plan.milestones[0]).toMatchObject({ title: 'Deposit' });
      expect(plan.milestones[0].services[0]).toMatchObject({ kind: 'custom', name: 'Deposit', price: 4000 });
      expect(plan.milestones[1].services[0]).toMatchObject({ kind: 'custom', name: 'Final payment', price: 6000 });

      // A catalog-schedule-only action must not appear for a plan with no catalog package behind it.
      expect(findButton('Recalculate')).toBeFalsy();

      const savedSchedules = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/recentPaymentSchedules').pop();
      // `price` rides along so reloading the schedule from Recent restores the package total too
      // (see loadRecentSchedule).
      expect(savedSchedules[1]).toEqual([{
        id: expect.any(String),
        name: 'Bespoke concierge programme',
        price: 10000,
        payments: [{ title: 'Deposit', amount: 4000 }, { title: 'Final payment', amount: 6000 }],
      }]);

      await act(async () => { root.unmount(); });
    });

    it('reloads a saved custom schedule from Recent, and deleting it removes it from the list', async () => {
      const root = mount();
      await flush();
      await switchToExpectedExpensesTab();

      // Seed one recent schedule the way createExpectedExpensesPlanFromCustomSchedule would.
      await act(async () => { findButton('Custom package/schedule').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
      await act(async () => {
        setFieldValue(container.querySelector('textarea[placeholder="Package name"]'), 'Saved plan');
        setFieldValue(container.querySelector('textarea[placeholder="Total price"]'), '5000');
        setFieldValue(container.querySelector('textarea[placeholder="Payment title"]'), 'Only payment');
        setFieldValue(container.querySelector('textarea[placeholder="Amount"]'), '5000');
      });
      await act(async () => { findButton('Create plan').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
      await act(async () => { findButton('Delete plan').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      await act(async () => { findButton('Custom package/schedule').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const savedChip = findButton('Saved plan');
      expect(savedChip).toBeTruthy();
      await act(async () => { savedChip.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      expect(container.querySelector('textarea[placeholder="Payment title"]').value).toBe('Only payment');
      expect(container.querySelector('textarea[placeholder="Amount"]').value).toBe('5000');

      const deleteButton = Array.from(container.querySelectorAll('button')).find(btn => btn.title === 'Remove this schedule from recent');
      expect(deleteButton).toBeTruthy();
      await act(async () => { deleteButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      expect(findButton('Saved plan')).toBeFalsy();
      const savedSchedules = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/recentPaymentSchedules').pop();
      expect(savedSchedules[1]).toEqual([]);

      await act(async () => { root.unmount(); });
    });
  });

  // design-tasks-3 §5/§6/§7: per-payer saved services, copying them across payers, and the
  // read-only Issued Invoices history with payment tracking and the Reissue flow.
  describe('payer saved services and issued invoices', () => {
    const activeCase = { id: 'case-a', customers: [{ name: 'Anna Example', address: 'Netherlands' }] };
    const otherCase = {
      id: 'case-b',
      customers: [{ name: 'Carl Tester', address: 'Israel' }],
      savedServices: [
        { id: 'saved-1', kind: 'item', catalogId: '11' },
        { id: 'saved-2', kind: 'custom', name: 'Saved one-off', price: 500 },
      ],
    };
    const issuedInvoice = {
      id: 'issued-1',
      payerCaseId: 'case-a',
      invoiceNumber: '01/07/2026',
      invoiceDate: '2026-07-01',
      rows: [{ name: 'Baby care in hospital per day', price: 200, kind: 'item' }],
      entries: [{ id: 'issued-entry-1', kind: 'item', catalogId: '10' }],
      taxPercent: 0,
      debtOrDeposit: 0,
      amountDue: 200,
      payment: { receivedOn: '', amount: '', currency: 'EUR' },
    };

    const mockInvoiceData = overrides => {
      get.mockImplementation(path => {
        if (path === 'invoiceBuilder') {
          return Promise.resolve({
            exists: () => true,
            val: () => ({
              ...fixtureInvoiceData,
              payerCases: [activeCase, otherCase],
              payerCaseIds: ['case-a', 'case-b'],
              ...overrides,
            }),
          });
        }
        if (path === 'budget/items') return Promise.resolve({ exists: () => true, val: () => fixtureItems });
        if (path === 'budget/packages') return Promise.resolve({ exists: () => true, val: () => fixturePackages });
        if (path === 'budget/technical') return Promise.resolve({ exists: () => true, val: () => fixtureTechnical });
        return Promise.resolve({ exists: () => false, val: () => null });
      });
    };

    it('appends all entries from an issued invoice into the current editor without replacing existing items', async () => {
      mockInvoiceData({ issuedInvoices: [issuedInvoice] });
      const root = mount();
      await flush();

      // The past-invoice chip for the issued invoice should be visible.
      const appendChip = Array.from(container.querySelectorAll('button'))
        .find(btn => btn.textContent.includes(`No. ${issuedInvoice.invoiceNumber}`));
      expect(appendChip).toBeTruthy();

      await act(async () => { appendChip.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
      // Started with 1 existing item (catalogId '10') + appended 1 from issued invoice.
      expect(lastServicesCall[1].length).toBeGreaterThan(1);
      // Cloned: appended ids must not collide with the original issued-invoice entry ids.
      const appendedIds = lastServicesCall[1].map(e => e.id);
      expect(appendedIds).not.toContain(issuedInvoice.entries[0]?.id);

      await act(async () => { root.unmount(); });
    });

    it('shows the payer\'s issued invoices read-only and persists the payment tracking fields', async () => {
      mockInvoiceData({ issuedInvoices: [issuedInvoice] });
      const root = mount();
      await flush();

      // Collapsed by default - the reveal button shows the count for the active payer.
      expect(container.innerHTML).toContain('1 invoice');
      const revealButton = Array.from(container.querySelectorAll('[role="button"]'))
        .find(node => node.textContent.includes('Issued invoices'));
      expect(revealButton).toBeTruthy();
      await act(async () => { revealButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      expect(container.innerHTML).toContain('Invoice No. 01/07/2026');

      const amountField = container.querySelector('textarea[aria-label="Amount received"]');
      expect(amountField).toBeTruthy();
      await act(async () => {
        amountField.focus();
        setFieldValue(amountField, '150');
        amountField.blur();
      });
      await flush();

      const currencySelect = container.querySelector('select[aria-label="Currency of the received amount"]');
      expect(currencySelect.value).toBe('EUR');
      await act(async () => { selectOption(currencySelect, 'USD'); });
      await flush();

      const lastIssuedCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/issuedInvoices').pop();
      expect(lastIssuedCall[1][0].payment).toMatchObject({ amount: '150', currency: 'USD' });
      // The static record itself is never rewritten by payment tracking.
      expect(lastIssuedCall[1][0].rows).toEqual(issuedInvoice.rows);

      await act(async () => { root.unmount(); });
    });

    it('reissuing an invoice moves its contents into the editor and the editor content into Recent', async () => {
      mockInvoiceData({
        issuedInvoices: [{
          ...issuedInvoice,
          entries: [{ id: 'issued-entry-2', kind: 'custom', name: 'Reissued line', price: 750 }],
        }],
      });
      const root = mount();
      await flush();

      const revealButton = Array.from(container.querySelectorAll('[role="button"]'))
        .find(node => node.textContent.includes('Issued invoices'));
      await act(async () => { revealButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      await act(async () => { findButton('Reissue invoice').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      // The issued invoice's contents are back in the editor (cloned, fresh ids)...
      const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
      expect(lastServicesCall[1]).toHaveLength(1);
      expect(lastServicesCall[1][0]).toMatchObject({ kind: 'custom', name: 'Reissued line', price: 750 });
      expect(lastServicesCall[1][0].id).not.toBe('issued-entry-2');

      // ...and what the editor previously held (the id10 catalog service) dropped into Recent.
      const lastRecentCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/recentServices').pop();
      expect(lastRecentCall[1].some(entry => entry.kind === 'item' && entry.catalogId === '10')).toBe(true);

      await act(async () => { root.unmount(); });
    });

    const openIssuedInvoices = async () => {
      const revealButton = Array.from(container.querySelectorAll('[role="button"]'))
        .find(node => node.textContent.includes('Issued invoices'));
      await act(async () => { revealButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();
    };

    // design-tasks-4 §3: one package header line (duplicates collapsed), the scheduled share reads
    // "Scheduled payment", and one-off services keep their own lines.
    it('renders an issued invoice as package header + scheduled payment + one-off lines, deduping package rows', async () => {
      mockInvoiceData({
        issuedInvoices: [{
          ...issuedInvoice,
          rows: [
            { name: 'IVF + ED + SM', price: 46000, kind: 'package' },
            { name: 'IVF + ED + SM', price: 46000, kind: 'package' },
            { name: 'IVF + ED + SM', price: 46000, kind: 'package' },
            { name: '16000 EUR of IVF + ED + SM', price: 16000, kind: 'percent' },
            { name: 'Deposit for medical expenses of SM', price: 300, kind: 'custom' },
          ],
          amountDue: 17686,
        }],
      });
      const root = mount();
      await flush();
      await openIssuedInvoices();

      // Scope the existing history contract to the actual issued invoice, not the
      // separate Past invoices append preview that now shows service names too.
      const historyCard = Array.from(container.querySelectorAll('details'))
        .find(node => node.querySelector('summary')?.textContent.includes(`Invoice No. ${issuedInvoice.invoiceNumber}`));
      expect(historyCard).toBeTruthy();
      expect(historyCard.textContent.split('IVF + ED + SM').length - 1).toBe(1);
      expect(historyCard.textContent).toContain('Scheduled payment');
      expect(historyCard.textContent).not.toContain('16000 EUR of');
      expect(historyCard.textContent).toContain('Deposit for medical expenses of SM');
      expect(historyCard.querySelector('summary').textContent).toContain('2 items');

      // Past invoices is independently useful: one package header, actual payment
      // description and one-off line, without repeated legacy package headers.
      const preview = Array.from(container.querySelectorAll('button'))
        .find(node => node.title === `Add all items from invoice No. ${issuedInvoice.invoiceNumber} to the current invoice`);
      expect(preview).toBeTruthy();
      expect(Array.from(preview.querySelectorAll('span'))
        .filter(node => node.textContent === 'IVF + ED + SM')).toHaveLength(1);
      expect(preview.textContent).toContain('16000 EUR of IVF + ED + SM');
      expect(preview.textContent).toContain('Deposit for medical expenses of SM');

      await act(async () => { root.unmount(); });
    });

    // design-tasks-4 §2: an issued invoice can be deleted from the history.
    it('deletes an issued invoice from the history after confirmation', async () => {
      mockInvoiceData({ issuedInvoices: [issuedInvoice] });
      const root = mount();
      await flush();
      await openIssuedInvoices();

      const deleteButton = Array.from(container.querySelectorAll('button'))
        .find(btn => btn.title === 'Delete this invoice from Issued Invoices');
      expect(deleteButton).toBeTruthy();
      await act(async () => { deleteButton.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      expect(window.confirm).toHaveBeenCalled();
      const lastIssuedCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/issuedInvoices').pop();
      expect(lastIssuedCall[1]).toEqual([]);

      await act(async () => { root.unmount(); });
    });

    // design-tasks-4 §4/§6: a non-EUR receipt shows its EUR equivalent at the NBU rate, and the
    // header amount goes green once the (converted) amount covers the Amount Due.
    it('shows the NBU EUR conversion for a USD receipt and colors a fully-paid invoice green', async () => {
      mockInvoiceData({
        issuedInvoices: [{
          ...issuedInvoice,
          amountDue: 18011,
          // 20000 USD -> 20000 * 42 / 46 = 18,260.87 EUR at the mocked NBU rates - full coverage.
          payment: { receivedOn: '', amount: '20000', currency: 'USD' },
        }],
      });
      const root = mount();
      await flush();
      await openIssuedInvoices();

      expect(container.innerHTML).toContain('18,260.87');
      expect(container.innerHTML).toContain('at the NBU rate');
      // #3E7C4F -> jsdom serializes inline styles as rgb().
      expect(container.innerHTML).toContain('rgb(62, 124, 79)');

      await act(async () => { root.unmount(); });
    });

    it('colors a partially-paid invoice yellow', async () => {
      mockInvoiceData({
        issuedInvoices: [{
          ...issuedInvoice,
          amountDue: 18011,
          payment: { receivedOn: '', amount: '5000', currency: 'EUR' },
        }],
      });
      const root = mount();
      await flush();
      await openIssuedInvoices();

      // #C08A2D -> rgb(192, 138, 45); no conversion line for a EUR receipt.
      expect(container.innerHTML).toContain('rgb(192, 138, 45)');
      expect(container.innerHTML).not.toContain('at the NBU rate');

      await act(async () => { root.unmount(); });
    });

    // design-tasks-4 §3: duplicate package entries accumulated in older data collapse on load, so
    // a reissue puts one package back into the editor, not several invisible copies.
    it('reissuing a record with duplicated package entries restores a single package', async () => {
      mockInvoiceData({
        issuedInvoices: [{
          ...issuedInvoice,
          entries: [
            { id: 'dup-1', kind: 'package', catalogId: 'p1', children: [] },
            { id: 'dup-2', kind: 'package', catalogId: 'p1', children: [] },
            { id: 'dup-3', kind: 'percent', packageId: 'p1', percent: 25 },
          ],
        }],
      });
      const root = mount();
      await flush();
      await openIssuedInvoices();

      await act(async () => { findButton('Reissue invoice').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await flush();

      const lastServicesCall = set.mock.calls.filter(([path]) => path === 'invoiceBuilder/invoiceServices').pop();
      expect(lastServicesCall[1].filter(entry => entry.kind === 'package')).toHaveLength(1);
      expect(lastServicesCall[1].some(entry => entry.kind === 'percent')).toBe(true);

      await act(async () => { root.unmount(); });
    });
  });
});
