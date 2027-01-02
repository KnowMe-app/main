import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

/**
 * Форма анкети малює поля блоками — по вузлу бекенду, у якому вони лежать.
 *
 * Перевіряється тут те, що видно на екрані, а не текст модуля: блок згортається,
 * підписаний він адресою вузла (без id анкети — він однаковий у всіх блоків),
 * той самий вузол не з'являється двічі, а прізвище стоїть під імʼям.
 */
jest.mock('./config', () => ({
  auth: { currentUser: { uid: 'admin-uid' } },
  database: {},
  fetchNbuUahExchangeRatesByDate: async () => ({ usd: 41, eur: 48 }),
}));

jest.mock('firebase/database', () => ({
  get: jest.fn(async () => ({ exists: () => false, val: () => null })),
  ref: jest.fn(() => ({})),
}));

jest.mock('./smallCard/actions', () => ({ removeField: jest.fn() }));
jest.mock('./programs/programsRemote', () => ({ importAgencyProgram: jest.fn(), isAgencyCardInFeed: jest.fn() }));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

const { ProfileForm } = require('./ProfileForm');
const { importAgencyProgram, isAgencyCardInFeed } = require('./programs/programsRemote');
const { default: toast } = require('react-hot-toast');

// Форма скидає стан оверлеїв ефектом, залежним від самого обʼєкта правок, тож
// новий `{}` на кожен рендер зациклив би її. Тут він один на всі рендери.
const NO_OVERLAY_ADDITIONS = {};

const renderForm = (props = {}) => render(
  <ProfileForm
    state={{ userId: 'AC00042', name: 'Анна', surname: 'Коваленко', ...props.state }}
    overlayFieldAdditions={NO_OVERLAY_ADDITIONS}
    setState={jest.fn()}
    handleBlur={jest.fn()}
    handleSubmit={jest.fn()}
    handleClear={jest.fn()}
    handleDelKeyValue={jest.fn()}
    isAdmin
    {...props}
  />,
);

const blockToggles = () => screen.getAllByRole('button', { expanded: true })
  .concat(screen.getAllByRole('button', { expanded: false }));

// Лічильник блоку — «N» або «заповнено з усіх» («2 з 19»), коли є чіпи.
const blockNames = () => blockToggles().map(toggle => toggle.textContent.replace(/(\d+ з )?\d+$/, ''));

const fieldNames = () => screen.getAllByRole('textbox').map(input => input.getAttribute('name'));

const hasField = name => fieldNames().includes(name);

it.each([
  ['обʼєкт програми', program => program],
  ['обʼєкт з ключем program', program => ({ program })],
  ['обʼєкт з ключем program після іншого ключа', program => ({ version: 1, program })],
])('імпортує %s до неопублікованої картки та показує превʼю', async (_format, wrap) => {
  const handleSubmit = jest.fn();
  renderForm({ handleSubmit });
  const input = screen.getByRole('textbox', { name: 'Швидке введення контактів і технічних даних' });
  const program = { id: 'test-sm', type: 'sm', location: 'Україна', requirements: { csectionMax: 'individual' } };
  const publication = { publish: true, publishAudience: null, hiddenRoles: 'sm' };
  importAgencyProgram.mockResolvedValueOnce({ program, visibleInFeed: false, publication });
  isAgencyCardInFeed.mockResolvedValueOnce(true);
  fireEvent.change(input, { target: { value: JSON.stringify(wrap(program), null, 2) } });
  expect(screen.queryByTestId('programs-summary')).toBeNull();
  fireEvent.blur(input);
  await waitFor(() => expect(input.value).toBe(''));
  expect(importAgencyProgram).toHaveBeenCalledWith('AC00042', program, { profile: expect.objectContaining({ userId: 'AC00042' }) });
  // Публікуються лише програми: анкета агенції, інші ролі сховані.
  expect(handleSubmit).toHaveBeenCalledWith(
    expect.objectContaining({ userId: 'AC00042', ...publication }),
    ['publish', 'publishAudience', 'hiddenRoles'],
  );
  expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('лише анкета агенції'));
  expect(screen.getByTestId('program-requirements').textContent).toContain('Можна з КР');
  fireEvent.click(screen.getByTestId('program-head'));
  expect(screen.getByTestId('program-head').getAttribute('aria-expanded')).toBe('true');
});

it('не оголошує успіх, якщо публікація не лягла', async () => {
  const handleSubmit = jest.fn().mockResolvedValue(undefined);
  renderForm({ handleSubmit });
  const input = screen.getByRole('textbox', { name: 'Швидке введення контактів і технічних даних' });
  const program = { id: 'test-sm', type: 'sm', location: 'Україна' };
  importAgencyProgram.mockResolvedValueOnce({ program, visibleInFeed: false, publication: { publish: true, publishAudience: null, hiddenRoles: '', role: 'ag' } });
  isAgencyCardInFeed.mockResolvedValueOnce(false);
  fireEvent.change(input, { target: { value: JSON.stringify(program) } });
  fireEvent.blur(input);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('опублікувати її вручну')));
  expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining('лише анкета агенції'));
});

it('не публікує агенцію, відкриту лише вподобаним', async () => {
  const handleSubmit = jest.fn();
  renderForm({ handleSubmit });
  const input = screen.getByRole('textbox', { name: 'Швидке введення контактів і технічних даних' });
  const program = { id: 'test-sm', type: 'sm', location: 'Україна' };
  importAgencyProgram.mockResolvedValueOnce({ program, visibleInFeed: false, publication: { blocked: 'liked' } });
  fireEvent.change(input, { target: { value: JSON.stringify(program) } });
  fireEvent.blur(input);
  await waitFor(() => expect(input.value).toBe(''));
  expect(handleSubmit).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('лише вподобаним'));
});

it('залишає пошкоджений JSON у полі для виправлення', () => {
  const handleSubmit = jest.fn();
  renderForm({ handleSubmit });
  const input = screen.getByRole('textbox', { name: 'Швидке введення контактів і технічних даних' });
  const invalidJson = '{"id":"test-sm","type":}';
  fireEvent.change(input, { target: { value: invalidJson } });
  fireEvent.blur(input);
  expect(toast.error).toHaveBeenCalledWith('Перевірте синтаксис JSON програми.');
  expect(input.value).toBe(invalidJson);
  expect(importAgencyProgram).not.toHaveBeenCalled();
  expect(handleSubmit).not.toHaveBeenCalled();
});

describe('блоки форми анкети', () => {
  beforeEach(() => localStorage.clear());

  it('доступні кнопки додавання й очищення зберігають поведінку поля', () => {
    const setState = jest.fn();
    const handleClear = jest.fn();
    renderForm({ setState, handleClear });

    const nameInput = screen.getByRole('textbox', { name: "Ім’я" });
    expect(nameInput.value).toBe('Анна');
    fireEvent.click(screen.getByRole('button', { name: "Додати значення: Ім’я" }));
    const updater = setState.mock.calls[setState.mock.calls.length - 1][0];
    expect(updater({ name: 'Анна' }).name).toEqual(['Анна', undefined]);

    fireEvent.click(screen.getByRole('button', { name: "Очистити Ім’я" }));
    expect(handleClear).toHaveBeenCalledWith('name');
  });

  it('порожній рядок після «+», з якого вийшли, записується як стирання', () => {
    const handleSubmit = jest.fn();
    const handleBlur = jest.fn();
    renderForm({ state: { userId: 'AC00042', instagram: ['surrohelp', undefined] }, handleSubmit, handleBlur });
    const emptyRow = screen.getByRole('textbox', { name: 'Instagram — 2' });
    fireEvent.focus(emptyRow);
    fireEvent.blur(emptyRow);
    expect(handleBlur).not.toHaveBeenCalled();
    expect(handleSubmit).toHaveBeenCalled();
    expect(handleSubmit.mock.calls[0][0].instagram).toEqual(['surrohelp', '']);
  });

  it('вихід із заповненого рядка лишається звичайним blur', () => {
    const handleSubmit = jest.fn();
    const handleBlur = jest.fn();
    renderForm({ state: { userId: 'AC00042', instagram: ['surrohelp', 'newnick'] }, handleSubmit, handleBlur });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Instagram — 2' }));
    expect(handleBlur).toHaveBeenCalledWith('instagram-1');
    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it('позначає окремі значення масиву й очищає саме вибраний рядок', () => {
    const handleClear = jest.fn();
    renderForm({ state: { userId: 'AC00042', name: ['Анна', 'Марія'] }, handleClear });
    expect(screen.getByRole('textbox', { name: 'Ім’я — 2' }).value).toBe('Марія');
    fireEvent.click(screen.getByRole('button', { name: 'Прибрати Ім’я — 2' }));
    expect(handleClear).toHaveBeenCalledWith('name', 1);
  });

  it('підписує блок вузлом без id анкети', () => {
    renderForm();

    const names = blockNames();
    expect(names).toContain('▾Картка стрічкиmatchingCards');
    // Блок без жодного поля в картці не малюється: усе з нього — чіпи.
    expect(names.some(name => name.includes('profileContacts'))).toBe(false);
    expect(names.some(name => name.includes('AC00042'))).toBe(false);
    expect(screen.queryByText('Контакти')).toBeNull();
  });

  it('не малює profileTechnical двічі — права доступу живуть у тому самому вузлі', () => {
    renderForm({ canManageAccessLevel: true });

    const technicalBlocks = blockNames().filter(name => name.includes('profileTechnical'));
    expect(technicalBlocks).toHaveLength(1);
  });

  it('ставить прізвище під імʼям, а не в іншому блоці', () => {
    renderForm();

    expect(fieldNames().filter(name => ['name', 'surname'].includes(name)))
      .toEqual(['name', 'surname']);
    // Підпису вузла над полем адмінові більше немає (22.11): шлях видно в
    // «Усі дані картки в базі».
    expect(screen.queryByText('profileDetails', { selector: 'p' })).toBeNull();
  });

  it('згортає блок і лишає вибір на наступне відкриття форми', () => {
    // Телефон у картці є: відсутнє поле стоїть чіпом «Додати поле», а не полем.
    const withPhone = { state: { userId: 'AC00042', name: 'Анна', phone: '+380501110011' } };
    const { unmount } = renderForm(withPhone);

    const contactsToggle = blockToggles().find(toggle => toggle.textContent.includes('profileContacts'));
    expect(hasField('phone')).toBe(true);

    fireEvent.click(contactsToggle);
    expect(hasField('phone')).toBe(false);

    unmount();
    renderForm(withPhone);
    expect(hasField('phone')).toBe(false);
  });

  it('відсутнє поле — чіп «Додати поле», а стерте (порожній рядок) — поле', () => {
    renderForm({ state: { userId: 'AC00042', name: 'Анна', surname: ['Коваленко', ''] } });

    // Рядки масиву версій звуться `поле-індекс`: стерта остання версія — теж рядок.
    expect(fieldNames()).toEqual(expect.arrayContaining(['surname-0', 'surname-1']));
    expect(hasField('phone')).toBe(false);
    // Чіпи всієї форми — одним переліком: видно 15, решта — за «Ще N».
    const findPhoneChip = () => screen.getAllByRole('button').find(button => button.textContent === '+Телефон');
    if (!findPhoneChip()) {
      fireEvent.click(screen.getAllByRole('button').find(button => /^Ще \d+/.test(button.textContent)));
    }
    const phoneChip = findPhoneChip();
    expect(phoneChip).toBeTruthy();

    fireEvent.click(phoneChip);
    expect(hasField('phone')).toBe(true);
  });

  it('останній обраний чіп стоїть першим у наступній картці', () => {
    const chips = () => within(screen.getByTestId('profile-field-chips')).getAllByRole('button');
    const { unmount } = renderForm({ state: { userId: 'AC00042', name: 'Анна' } });
    const picked = chips().slice(3, 5).map(chip => chip.textContent);
    picked.forEach(label => fireEvent.click(chips().find(chip => chip.textContent === label)));
    unmount();

    renderForm({ state: { userId: 'AC00043', name: 'Оля' } });
    expect(chips().slice(0, 2).map(chip => chip.textContent)).toEqual([...picked].reverse());
    expect(screen.getByText('останні обрані першими')).toBeTruthy();
  });

  it('чіп поля зі згорнутого блоку відкриває й сам блок', () => {
    const withPhone = { state: { userId: 'AC00042', name: 'Анна', phone: '+380501110011' } };
    const { unmount } = renderForm(withPhone);
    fireEvent.click(blockToggles().find(toggle => toggle.textContent.includes('profileContacts')));
    expect(hasField('phone')).toBe(false);
    unmount();

    renderForm(withPhone);
    const findChip = () => screen.getAllByRole('button').find(button => button.textContent === '+Email');
    if (!findChip()) {
      fireEvent.click(screen.getAllByRole('button').find(button => /^Ще \d+/.test(button.textContent)));
    }
    fireEvent.click(findChip());
    expect(hasField('email')).toBe(true);
    expect(hasField('phone')).toBe(true);
  });

  it('розгортає згорнутий блок, коли в ньому є чужа пропозиція', () => {
    renderForm({ state: { userId: 'AC00042', name: 'Анна', telegram: 'anna' } });
    fireEvent.click(blockToggles().find(toggle => toggle.textContent.includes('profileContacts')));
    expect(hasField('phone')).toBe(false);

    renderForm({ overlayFieldAdditions: { phone: '+380671112233' } });
    expect(hasField('phone')).toBe(true);
  });

  it('показує один лейбл для канонічного поля та його оверлеїв', () => {
    renderForm({
      state: { userId: 'AC00042', phone: '+380501110011' },
      overlayFieldAdditions: {
        phone: [{ value: '+380671112233', editorUserId: 'editor-a', isDeleted: false }],
      },
    });

    expect(screen.getAllByText('Телефон')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Пропозиція: Телефон' })).toBeTruthy();
  });

  it('публікація — вибір Так/Ні: «false» видно, повторний дотик нічого не пише', () => {
    const handleSubmit = jest.fn();
    renderForm({ state: { userId: 'AC00042', name: 'Анна', publish: false }, handleSubmit });
    const group = within(screen.getByRole('group', { name: 'Опубліковано' }));
    const no = group.getByRole('button', { name: 'Ні' });
    expect(no.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(no);
    expect(handleSubmit).not.toHaveBeenCalled();

    fireEvent.click(group.getByRole('button', { name: 'Так' }));
    expect(handleSubmit).toHaveBeenCalledTimes(1);
    expect(handleSubmit.mock.calls[0][0]).toMatchObject({ userId: 'AC00042', name: 'Анна', publish: true });
  });

  it('анкета для вподобаних не виглядає схованою, а «Ні» закриває і їхнє коло', () => {
    const handleSubmit = jest.fn();
    renderForm({ state: { userId: 'AC00042', publish: false, publishAudience: 'liked' }, handleSubmit });
    const group = within(screen.getByRole('group', { name: 'Опубліковано' }));
    expect(group.getByRole('button', { name: 'Вподобаним' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(group.getByRole('button', { name: 'Ні' }));
    expect(handleSubmit.mock.calls[0][0]).toMatchObject({ publish: false, publishAudience: null });
    expect(handleSubmit.mock.calls[0][1]).toEqual(['publish', 'publishAudience']);
  });

  it('значення читаються без ключів бази: дата програм, назва ролі, порожнє поле', () => {
    renderForm({ state: { userId: 'AC00042', role: 'ag', programsAt: new Date(2026, 11, 27, 12).getTime(), hiddenRoles: '' } });
    const programsAt = screen.getByRole('textbox', { name: 'Програми оновлено' });
    expect(programsAt.value).toBe('27.12.2026');
    expect(programsAt.readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Додати значення: Програми оновлено' })).toBeNull();
    expect(screen.getByText('Агенція')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Сховані анкети' }).placeholder).toBe('Порожньо');
  });

  it('розділи анкети стають у бічну колонку й розгортають згорнутий блок', () => {
    const sideNode = document.createElement('aside');
    document.body.appendChild(sideNode);
    renderForm({ state: { userId: 'AC00042', name: 'Анна', lastLogin: '2026-12-12' }, sideNode });
    const nav = within(screen.getByLabelText('Розділи анкети'));
    expect(hasField('lastLogin')).toBe(false);
    fireEvent.click(nav.getByRole('button', { name: /Технічне/, hidden: true }));
    expect(hasField('lastLogin')).toBe(true);
    sideNode.remove();
  });

  it('позначає поточну відповідь серед «Так / Ні / Інше»', () => {
    renderForm({ state: { userId: 'AC00042', allergy: ['No', 'Yes'] } });
    const pressed = screen.getAllByRole('button', { pressed: true }).map(button => button.textContent);
    expect(pressed).toEqual(['Так']);
  });
});
