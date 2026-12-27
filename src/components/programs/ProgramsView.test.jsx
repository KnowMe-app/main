import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ProgramCard, ProgramsSummary, describeProgramFit, describeProgramOffer, describeProgramsUpdatedAt } from './ProgramsView';
import { CardRoleBlock, isCounterpartyCard } from './CardRoleBlock';
import { ProgramCandidateNote } from './ProgramCandidateFilter';
import { buildProgramFilter } from '../../utils/programCandidateFilter';
import {
  loadOwnPrograms,
  peekOwnPrograms,
  PROGRAMS_CACHE_PREFIX,
  resetProgramsStoreForTests,
  saveCardPrograms,
  setProgramsTransport,
} from '../../utils/programsStore';
import { applyUkrainianInterface } from '../../testUtils/interfaceLanguage';

applyUkrainianInterface();

const rates = { usd: 41, eur: 48, rateDate: '2026-09-30' };

const programs = {
  p1: { id: 'p1', type: 'ed', title: 'Київ', requirements: { ageFrom: 21, ageTo: 29 }, payments: { final: { amount: 2500, currency: 'USD' } } },
  p2: { id: 'p2', type: 'ed', title: 'Кріобанк', requirements: { ageTo: 25 }, payments: { final: { amount: 1600, currency: 'USD' } } },
  p3: { id: 'p3', type: 'sm', payments: { final: { amount: 20000, currency: 'USD' } } },
};

const donorFacts = { age: 27 };

// Деталі програми розгортає дотик до її рядка (`program-head`).
const openDetails = row => fireEvent.click(within(row).getByTestId('program-head'));

describe('програми в рядку стрічки', () => {
  it('каже донорці, скільки програм їй підходить, під заголовком групи', () => {
    render(<ProgramsSummary card={{ programs }} viewerType="ed" facts={donorFacts} rates={rates} displayCurrency="USD" onDisplayCurrencyChange={jest.fn()} language="uk" />);
    const summary = screen.getByTestId('programs-summary');
    expect(summary).toHaveTextContent('Програми · 3');
    expect(summary).toHaveTextContent('Вам підходить 1 з 2 програм');
    // Зведення під назвою групи немає: суму й місце каже кожна програма.
    expect(screen.queryByTestId('program-group-facts')).not.toBeInTheDocument();
    // Програма СМ донорці — згорнутою групою з діапазоном, а не прихована.
    const foreign = screen.getByTestId('program-group-foreign');
    expect(foreign).toHaveTextContent('Також програми для сурогатних мам: 1');
    expect(foreign).toHaveTextContent('20 000 $');
    fireEvent.click(foreign);
    expect(screen.getAllByTestId('program-group')).toHaveLength(2);
    expect(screen.getAllByTestId('program-group-title')[1]).toHaveTextContent('Шукаємо сурогатну маму');
  });

  it('дотик до рядка програми розгортає її деталі', () => {
    render(<ProgramsSummary card={{ programs }} viewerType="ed" facts={donorFacts} rates={rates} displayCurrency="USD" onDisplayCurrencyChange={jest.fn()} language="uk" />);
    const head = screen.getAllByTestId('program-head')[0];
    expect(head).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'true');
  });

  it('програма — один рядок з висновком; найкраща перша, відкрита одна', () => {
    render(<ProgramsSummary card={{ programs }} viewerType="ed" facts={donorFacts} rates={rates} displayCurrency="USD" onDisplayCurrencyChange={jest.fn()} language="uk" />);
    const rows = screen.getAllByTestId('program-list-item');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByTestId('program-best')).toHaveTextContent('Найкраща для вас');
    expect(within(rows[0]).getByTestId('program-verdict')).toHaveTextContent('✓ Підходите за всіма вимогами');
    // Причина відмови — словами й числом з анкети.
    expect(within(rows[1]).getByTestId('program-verdict')).toHaveTextContent('✕ до 25 років включно — вам 27');
    expect(within(rows[1]).queryByTestId('program-best')).not.toBeInTheDocument();
    expect(screen.queryByTestId('program-card')).not.toBeInTheDocument();
    openDetails(rows[0]);
    expect(within(rows[0]).getByTestId('program-card')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Вам підходить')).toBeInTheDocument();
    // Відкрита одна: друга програма згортає першу.
    openDetails(rows[1]);
    expect(screen.getAllByTestId('program-card')).toHaveLength(1);
    expect(within(rows[1]).getByTestId('program-card')).toBeInTheDocument();
  });

  it('програми, що підходять, стоять першими, незалежно від порядку агенції', () => {
    const ordered = {
      a: { id: 'a', type: 'ed', order: 0, location: 'Тбілісі', requirements: { ageTo: 25 }, payments: { final: { amount: 2800, currency: 'USD' } } },
      b: { id: 'b', type: 'ed', order: 1, location: 'Харків', requirements: { ageTo: 32 }, payments: { final: { amount: 1200, currency: 'USD' } } },
      c: { id: 'c', type: 'ed', order: 2, location: 'Київ', requirements: { ageTo: 30 }, payments: { final: { amount: 1500, currency: 'USD' } } },
    };
    render(<ProgramsSummary card={{ programs: ordered }} viewerType="ed" facts={donorFacts} rates={rates} displayCurrency="USD" language="uk" />);
    // Найвища винагорода серед тих, що підходять, — перша; що не підходить — у кінці.
    expect(screen.getAllByTestId('program-title').map(item => item.textContent)).toEqual([
      'Київ · до 30 років включноНайкраща для вас',
      'Харків · до 32 років включно',
      'Тбілісі · до 25 років включно',
    ]);
  });

  it('прихованої програми не видно, а винагорода — основна велика, максимальна — «до … з доплатами»', () => {
    const withBonus = {
      p1: { ...programs.p1, bonuses: [{ label: 'Вагітність з першої спроби', amount: 500, currency: 'USD' }] },
      p2: { ...programs.p2, hidden: true },
    };
    render(<ProgramsSummary card={{ programs: withBonus }} viewerType="ed" facts={donorFacts} rates={rates} displayCurrency="USD" onDisplayCurrencyChange={jest.fn()} language="uk" />);
    expect(screen.getByTestId('programs-summary')).toHaveTextContent('Вам підходить 1 з 1 програми');
    const row = screen.getByTestId('program-list-item');
    expect(screen.getByTestId('program-group-title')).toHaveTextContent(/^Шукаємо донора ооцитів$/);
    expect(within(row).getByTestId('program-reward')).toHaveTextContent(/^2 500 \$$/);
    expect(within(row).getByTestId('program-pay-max')).toHaveTextContent('до 3 000 $ з доплатами');
    // Одна програма свого типу — «найкращою» її не називаємо.
    expect(within(row).queryByTestId('program-best')).not.toBeInTheDocument();
    expect(within(row).queryByText(/\+\d+ доплат/)).not.toBeInTheDocument();
    openDetails(row);
    expect(screen.getByText('Може додатися — відмітьте, що про вас')).toBeInTheDocument();
    const firstTry = screen.getByRole('checkbox', { name: /Вагітність з першої спроби/ });
    expect(firstTry).toHaveAttribute('aria-checked', 'false');
    expect(within(row).queryByTestId('program-selected-total')).not.toBeInTheDocument();
    fireEvent.click(firstTry);
    expect(within(row).getByTestId('program-selected-total')).toHaveTextContent('3 000 $');
    expect(within(row).getByTestId('program-reward')).toHaveTextContent(/^2 500 \$$/);
  });

  it('сума у валюті читача — лише вона, без оригіналу агенції', () => {
    const withBonus = { p1: { ...programs.p1, bonuses: [{ label: 'Досвід', amount: 500, currency: 'USD' }] } };
    render(<ProgramsSummary card={{ programs: withBonus }} rates={rates} displayCurrency="UAH" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(within(row).getByTestId('program-reward')).toHaveTextContent('≈ 102 500 ₴');
    expect(within(row).getByTestId('program-pay-max')).toHaveTextContent('до 123 000 ₴ з доплатами');
    expect(row).not.toHaveTextContent('2 500 $');
  });

  it('без власної назви й `title`: рядок називає програму місцем і відмінністю', () => {
    render(<ProgramsSummary card={{ programs: { p1: { ...programs.p1, name: 'Донорство в Грузії' } } }} viewerType="ed" facts={donorFacts} rates={rates} displayCurrency="USD" onDisplayCurrencyChange={jest.fn()} language="uk" defaultOpenId="p1" />);
    expect(screen.getByTestId('program-group-title')).toHaveTextContent(/Шукаємо донора ооцитів$/);
    expect(screen.getByTestId('program-reward')).toHaveTextContent(/^2 500 \$$/);
    expect(screen.queryByText('Київ')).not.toBeInTheDocument();
    expect(screen.queryByText('Донорство в Грузії')).not.toBeInTheDocument();
    // Ні місця, ні відмінностей — рядок називає тип програми.
    expect(screen.getByTestId('program-title')).toHaveTextContent('Донор ооцитів');
  });

  it('місце — у назві рядка з великої літери; одна програма зведення групи не повторює', () => {
    const placed = { p1: { id: 'p1', type: 'ed', location: 'київ', payments: { final: { amount: 2500, currency: 'USD' } } } };
    render(<ProgramsSummary card={{ programs: placed }} rates={rates} displayCurrency="USD" language="uk" />);
    expect(within(screen.getByTestId('program-list-item')).getByTestId('program-title')).toHaveTextContent(/^Київ$/);
    expect(screen.queryByTestId('program-group-facts')).not.toBeInTheDocument();
  });

  it('«Що ви отримаєте» починається з основної виплати, навіть коли вона одна', () => {
    const program = { id: 'o', type: 'ed', location: 'Київ', payments: { final: { amount: 10000, currency: 'USD' } }, coverage: ['travel'] };
    render(<ProgramCard program={program} rates={rates} language="uk" displayCurrency="USD" />);
    expect(screen.getByTestId('program-payments')).toHaveTextContent('Основна виплата');
    expect(screen.getByTestId('program-payments')).toHaveTextContent('10 000 $');
  });

  it('виплати без суми — окремим блоком «суму уточніть в агенції», у суму не входять', () => {
    const program = { id: 'u', type: 'sm', payments: { final: { amount: 18000, currency: 'USD' } }, unpricedPayments: [{ label: 'Старт програми' }, { label: 'Добові до переносу' }] };
    render(<ProgramCard program={program} rates={rates} language="uk" displayCurrency="USD" />);
    const block = screen.getByTestId('program-unpriced-payments');
    expect(block).toHaveTextContent('Ще оплачується — суму уточніть в агенції');
    expect(block).toHaveTextContent('Старт програми');
    expect(block).toHaveTextContent('Добові до переносу');
    expect(block).toHaveTextContent('сума в агенції');
    expect(screen.getByTestId('program-payments')).toHaveTextContent('18 000 $');
  });

  it('обрана валюта — сума в рядку й у доплатах, без оригіналу', () => {
    const uah = { p1: { id: 'p1', type: 'sm', payments: { final: { amount: 20000, currency: 'USD' }, monthly: { amount: 500, currency: 'USD', months: 9 } } } };
    render(<ProgramsSummary card={{ programs: uah }} rates={rates} displayCurrency="UAH" onDisplayCurrencyChange={jest.fn()} language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(row).toHaveTextContent('≈ 1 004 500 ₴');
    expect(row).not.toHaveTextContent('24 500 $');
    openDetails(row);
    expect(within(row).getByTestId('program-payments')).toHaveTextContent('≈ +184 500 ₴');
    expect(screen.getAllByText(/курсом НБУ на 30\.09\.2026/)).toHaveLength(1);
  });

  it('згорнута програма без анкети читача — коротко вимоги, а покриття — лише в деталях', () => {
    const covered = { p1: { ...programs.p1, requirements: { ageFrom: 21, ageTo: 29, rh: '+', bmiMax: 28, heightFrom: 165, maxBirths: 3 }, coverage: ['travel', 'housing', 'food', 'exams'] } };
    render(<ProgramsSummary card={{ programs: covered }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(within(row).getByTestId('program-requirements')).toHaveTextContent('Вимоги: 21–29 років · ІМТ до 28 · зріст від 165 см · лише Rh+ · ще 1 вимога');
    expect(row).not.toHaveTextContent('Проїзд');
    openDetails(row);
    expect(within(row).getByText('Додатково покривається')).toBeInTheDocument();
  });

  it('невідоме в анкеті читачки — «може підходити» з переліком того, чого не вказано', () => {
    const covered = { p1: { ...programs.p1, requirements: { ageFrom: 21, ageTo: 29, rh: '+' } } };
    render(<ProgramsSummary card={{ programs: covered }} viewerType="ed" facts={donorFacts} rates={rates} displayCurrency="USD" language="uk" />);
    expect(screen.getByTestId('program-verdict')).toHaveTextContent('? Може підходити · у вашій анкеті не вказано: резус');
    openDetails(screen.getByTestId('program-list-item'));
    // Один рядок замість «Вкажіть … в анкеті» на кожну вимогу.
    expect(screen.getByTestId('program-fill-profile')).toHaveTextContent(/^Доповніть анкету: резус$/);
  });

  it('коментар організатора — у деталях', () => {
    const noted = { p1: { ...programs.p1, note: 'Житло біля клініки на весь час програми' } };
    render(<ProgramsSummary card={{ programs: noted }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(within(row).queryByTestId('program-organizer-note')).not.toBeInTheDocument();
    openDetails(row);
    expect(within(row).getByText('Коментар організатора')).toBeInTheDocument();
    expect(within(row).getByTestId('program-organizer-note')).toHaveTextContent('Житло біля клініки на весь час програми');
  });

  it('читачеві, якому програми не адресовані, — усі групи відкриті, без «Вам підходить»', () => {
    render(<ProgramsSummary card={{ programs }} rates={rates} displayCurrency="USD" onDisplayCurrencyChange={jest.fn()} language="uk" />);
    expect(screen.getByTestId('programs-summary')).toHaveTextContent('Програми · 3');
    expect(screen.getByTestId('programs-summary')).not.toHaveTextContent('Вам підходить');
    expect(screen.queryByTestId('program-group-foreign')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('program-list-item')).toHaveLength(3);
  });

  it('дата оновлення програм стоїть у шапці; без дати рядка немає', () => {
    const now = new Date(2026, 10, 15, 12).getTime();
    expect(describeProgramsUpdatedAt(now - 3600 * 1000, 'uk', now)).toBe('оновлено сьогодні');
    expect(describeProgramsUpdatedAt(now - 24 * 3600 * 1000, 'uk', now)).toBe('оновлено вчора');
    expect(describeProgramsUpdatedAt(now - 3 * 24 * 3600 * 1000, 'uk', now)).toBe('оновлено 3 дн. тому');
    expect(describeProgramsUpdatedAt(new Date(2026, 9, 2).getTime(), 'uk', now)).toBe('оновлено 02.10.2026');
    const { rerender } = render(<ProgramsSummary card={{ programs, programsAt: Date.now() }} rates={rates} displayCurrency="USD" language="uk" />);
    expect(screen.getByTestId('programs-updated')).toHaveTextContent('оновлено сьогодні');
    rerender(<ProgramsSummary card={{ programs }} rates={rates} displayCurrency="USD" language="uk" />);
    expect(screen.queryByTestId('programs-updated')).not.toBeInTheDocument();
  });
});

describe('картка програми — калькулятор заробітку', () => {
  // Програма зі скріншота користувачки: «загальна сума» там була 23 800 $ —
  // без жодного з девʼяти щомісячних платежів.
  const surrogate = {
    id: 'p2',
    type: 'sm',
    location: 'Київ',
    payments: {
      final: { amount: 23000, currency: 'USD' },
      monthly: { amount: 500, currency: 'USD', months: 9 },
      transfer: { amount: 200, currency: 'USD' },
      contract: { amount: 100, currency: 'USD' },
      cSection: { amount: 1500, currency: 'USD' },
      twins: { amount: 3000, currency: 'USD' },
    },
    otherPayments: [{ label: 'Доплата за повторну програму', amount: 500, currency: 'USD' }],
  };

  it('сума — основна плюс гарантовані, щомісячна — × місяці; додаткові окремо', () => {
    render(<ProgramsSummary card={{ programs: { p2: surrogate } }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(screen.getByTestId('program-group-title')).toHaveTextContent('Шукаємо сурогатну маму');
    expect(within(row).getByTestId('program-reward')).toHaveTextContent(/^27 800 \$$/);
    openDetails(row);
    const paid = within(row).getByTestId('program-payments');
    expect(paid).toHaveTextContent('Основна виплата');
    expect(paid).toHaveTextContent('23 000 $');
    expect(paid).toHaveTextContent('500 $/міс × 9 міс');
    expect(paid).toHaveTextContent('+4 500 $');
    expect(within(paid).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(row).getByTestId('program-bonuses')).toHaveTextContent('Кесарів розтин');
  });

  it('без кількості місяців сума приблизна, а доплата каже чому', () => {
    const { monthly, ...rest } = surrogate.payments;
    const program = { ...surrogate, payments: { ...rest, monthly: { amount: monthly.amount, currency: 'USD' } } };
    render(<ProgramCard program={program} rates={rates} language="uk" />);
    expect(screen.getByText(/скільки місяців — уточніть в агенції/)).toBeInTheDocument();
    expect(describeProgramOffer(program).money.approximate).toBe(true);
  });

  it('основна «до …»: рядок і деталі кажуть «до», діапазону з неї немає', () => {
    const program = { id: 'e9', type: 'ed', location: 'Україна', payments: { final: { amount: 70000, currency: 'UAH', upTo: true } } };
    render(<ProgramsSummary card={{ programs: { e9: program } }} rates={rates} displayCurrency="UAH" language="uk" />);
    expect(screen.getByTestId('program-reward')).toHaveTextContent('до 70 000 ₴');
    expect(screen.queryByTestId('program-pay-max')).not.toBeInTheDocument();
  });

  it('основна «до …»: «Разом із відміченими» теж верхня межа', () => {
    const program = { id: 'e8', type: 'ed', location: 'Україна', payments: { final: { amount: 70000, currency: 'UAH', upTo: true }, repeat: { amount: 5000, currency: 'UAH' } } };
    render(<ProgramsSummary card={{ programs: { e8: program } }} rates={rates} displayCurrency="UAH" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    fireEvent.click(screen.getByRole('checkbox', { name: /Повторна донація/ }));
    expect(within(row).getByTestId('program-selected-total')).toHaveTextContent('до 75 000 ₴');
  });

  it('відмічені додаткові виплати рахуються під перемикачами, а рядок лишається діапазоном', () => {
    render(<ProgramsSummary card={{ programs: { p2: surrogate } }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    fireEvent.click(screen.getByRole('checkbox', { name: /Кесарів розтин/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Двійня/ }));
    expect(within(row).getByTestId('program-selected-total')).toHaveTextContent('32 300 $');
    expect(within(row).getByTestId('program-reward')).toHaveTextContent(/^27 800 \$$/);
    expect(screen.getByRole('checkbox', { name: /Кесарів розтин/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByTestId('program-bonus-total')).not.toBeInTheDocument();
  });

  it('повторна донація — додаткова виплата з перемикачем', () => {
    const program = { id: 'r', type: 'ed', payments: { final: { amount: 1500, currency: 'USD' }, repeat: { amount: 1200, currency: 'USD' } } };
    render(<ProgramCard program={program} rates={rates} language="uk" />);
    expect(screen.getByRole('checkbox', { name: /Повторна донація/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByTestId('program-separate')).not.toBeInTheDocument();
    expect(describeProgramOffer(program).money.amount).toBe(1500);
    expect(describeProgramOffer(program, { selectedBonusKeys: ['repeat'] }).money.amount).toBe(2700);
  });

  it('деталі — три питання: що отримаєте, що потрібно, як відбувається', () => {
    const program = {
      ...surrogate,
      requirements: { ageTo: 35 },
      coverage: ['travel'],
      steps: [{ text: 'Знайомство й обстеження', duration: '1–2 дні' }, { text: 'Перенос ембріона' }],
    };
    render(<ProgramCard program={program} rates={rates} language="uk" />);
    expect(screen.getByText('Що ви отримаєте')).toBeInTheDocument();
    expect(screen.getByText('Додатково покривається')).toBeInTheDocument();
    expect(screen.getByText('Що від вас потрібно')).toBeInTheDocument();
    expect(screen.getByText('Як це відбувається')).toBeInTheDocument();
    expect(within(screen.getByTestId('program-steps')).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      '1Знайомство й обстеження1–2 дні',
      '2Перенос ембріона',
    ]);
  });

  it('«Написати про цю програму» — лист уже називає програму', () => {
    const onContactAction = jest.fn();
    const entries = [{ key: 'phone', value: '+380 50 123 45 67', href: 'tel:+380501234567' }];
    const writeText = jest.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<ProgramCard program={surrogate} rates={rates} language="uk" displayCurrency="USD" contact={{ entries, onContactAction }} />);
    const link = screen.getByRole('link', { name: 'Написати про цю програму' });
    // Першим — Viber з телефону картки; готового тексту Viber не бере, тож
    // текст копіюється.
    expect(link.getAttribute('href')).toBe('viber://chat?number=%2B380501234567');
    fireEvent.click(link);
    expect(onContactAction).toHaveBeenCalledWith('phone-viber');
    expect(writeText.mock.calls[0][0].replace(/\s/g, ' ')).toBe('Вітаю! Мене цікавить ваша програма: Сурогатна мати · Київ · 27 800–32 800 $. Пишу з KnowMe.');
    delete navigator.clipboard;
  });

  it('лист розрізняє програми, що відрізняються лише вимогами', () => {
    // Пошта кладе текст у лист — так видно, що саме буде написано.
    const entries = [{ key: 'email', value: 'a@b.ua', href: 'mailto:a@b.ua' }];
    const pair = {
      a: { id: 'a', type: 'ed', location: 'Київ', requirements: { ageTo: 30 }, payments: { final: { amount: 1500, currency: 'USD' } } },
      b: { id: 'b', type: 'ed', location: 'Київ', requirements: { ageTo: 35 }, payments: { final: { amount: 1500, currency: 'USD' } } },
    };
    render(<ProgramsSummary card={{ programs: pair }} rates={rates} displayCurrency="USD" language="uk" contact={{ entries }} />);
    const rows = screen.getAllByTestId('program-list-item');
    openDetails(rows[1]);
    const text = decodeURIComponent(within(rows[1]).getByRole('link', { name: 'Написати про цю програму' }).getAttribute('href').split('body=')[1]);
    expect(text).toContain('Київ · до 35 років включно');
  });

  it('без контактів кнопки звернення немає', () => {
    render(<ProgramCard program={surrogate} rates={rates} language="uk" contact={{ entries: [] }} />);
    expect(screen.queryByTestId('program-inquiry')).not.toBeInTheDocument();
  });

  it('читачеві без свого типу програми донорок і СМ — кожна своєю групою й контейнером', () => {
    render(<ProgramsSummary card={{ programs: { p1: programs.p1, p2: surrogate } }} rates={rates} displayCurrency="USD" onDisplayCurrencyChange={jest.fn()} language="uk" />);
    const [donor, sm] = screen.getAllByTestId('program-group');
    expect(within(donor).getByTestId('program-group-title')).toHaveTextContent(/^Шукаємо донора ооцитів$/);
    expect(within(donor).getByTestId('program-reward')).toHaveTextContent('2 500 $');
    expect(within(sm).getByTestId('program-group-title')).toHaveTextContent(/^Шукаємо сурогатну маму$/);
    expect(within(sm).getByTestId('program-reward')).toHaveTextContent(/^27 800 \$$/);
    expect(screen.queryByTestId('program-verdict')).not.toBeInTheDocument();
  });

  it('«Шукаємо …» стоїть раз на тип, навіть коли агенція перемежувала типи', () => {
    const pay = amount => ({ final: { amount, currency: 'USD' } });
    const mixed = {
      a: { id: 'a', type: 'ed', order: 0, location: 'Київ', payments: pay(1500) },
      b: { id: 'b', type: 'sm', order: 1, location: 'Київ', payments: pay(20000) },
      c: { id: 'c', type: 'ed', order: 2, location: 'Тбілісі', payments: pay(2200) },
    };
    render(<ProgramsSummary card={{ programs: mixed }} rates={rates} displayCurrency="USD" language="uk" />);
    const groups = screen.getAllByTestId('program-group');
    expect(groups.map(group => within(group).getByTestId('program-group-title').textContent)).toEqual(['Шукаємо донора ооцитів· 2', 'Шукаємо сурогатну маму']);
    expect(within(groups[0]).getAllByTestId('program-title').map(item => item.textContent)).toEqual(['Київ', 'Тбілісі']);
    expect(within(groups[0]).queryByTestId('program-group-facts')).not.toBeInTheDocument();
  });
});

describe('програми з оголошень агенцій', () => {
  it('фіксована донорська: сума в заголовку, деталей сум немає', () => {
    const program = { id: 'a', type: 'ed', payKind: 'cycle', payments: { final: { amount: 40000, currency: 'UAH' } }, requirements: { ageFrom: 20, ageTo: 30 } };
    render(<ProgramsSummary card={{ programs: { a: program } }} rates={rates} displayCurrency="UAH" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(row).toHaveTextContent('40 000 ₴');
    openDetails(row);
    expect(within(row).queryByTestId('program-bonuses')).not.toBeInTheDocument();
  });

  it('старий вид суми «гарантовано + до …» більше не показується: основна виплата одна', () => {
    const program = {
      id: 'b',
      type: 'ed',
      payKind: 'guaranteed',
      payments: { final: { amount: 55000, currency: 'UAH' } },
      payMax: { amount: 70000, currency: 'UAH', condition: 'залежно від результату' },
    };
    render(<ProgramsSummary card={{ programs: { b: program } }} rates={rates} displayCurrency="UAH" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(row).toHaveTextContent('55 000 ₴');
    expect(row).not.toHaveTextContent('70 000');
  });

  it('доплата з умовами й часом каже їх під назвою', () => {
    const program = {
      id: 'c',
      type: 'sm',
      payments: {
        final: { amount: 15000, currency: 'USD' },
        monthly: { amount: 900, currency: 'USD', months: 9 },
        transfer: { amount: 300, currency: 'USD', when: 'після переносу' },
      },
      otherPayments: [{ label: 'Підтвердження вагітності', amount: 500, currency: 'USD', when: 'на 6 тижні', condition: 'після УЗД' }],
    };
    render(<ProgramCard program={program} rates={rates} language="uk" />);
    // 15 000 + 900 × 9 + 300; дописана агенцією виплата типово додаткова.
    expect(describeProgramOffer(program).money.amount).toBe(23400);
    expect(screen.getByText('на 6 тижні · після УЗД')).toBeInTheDocument();
    expect(screen.getByText('після переносу')).toBeInTheDocument();
  });

  it('одяг у донорській програмі не показується', () => {
    const program = { id: 'o', type: 'ed', payments: { final: { amount: 1500, currency: 'USD' } }, coverage: ['travel', 'clothes'] };
    render(<ProgramsSummary card={{ programs: { o: program } }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    expect(row).toHaveTextContent('Проїзд');
    expect(row).not.toHaveTextContent('Одяг');
  });

  it('етапів з місцями більше не показує, переїзд із сімʼєю — показує', () => {
    const program = {
      id: 'e',
      type: 'ed',
      location: 'Київ',
      payments: { final: { amount: 1500, currency: 'USD' } },
      stages: [{ stage: 'stimulation', place: 'Київ' }, { stage: 'retrieval', place: 'Грузія, Тбілісі' }],
      relocation: { when: 'на 5 днів', family: 'yes' },
    };
    render(<ProgramsSummary card={{ programs: { e: program } }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(row).not.toHaveTextContent('2 етапи');
    openDetails(row);
    expect(within(row).queryByText('Пункція')).not.toBeInTheDocument();
    expect(within(row).queryByText('Грузія, Тбілісі')).not.toBeInTheDocument();
    expect(within(row).getByText('Можна з сімʼєю')).toBeInTheDocument();
  });

  it('рівнів вимог і пояснень до них картка не показує', () => {
    const program = {
      id: 'f',
      type: 'sm',
      payments: { final: { amount: 20000, currency: 'USD' } },
      requirements: { csectionMax: '1', ageTo: 35 },
      requirementMeta: { csection: { note: 'через 2 роки після операції' }, age: { level: 'preferred' }, marital: { level: 'free' } },
    };
    render(<ProgramsSummary card={{ programs: { f: program } }} viewerType="sm" facts={{ age: 38, csections: 1 }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(within(row).getByTestId('program-verdict')).toHaveTextContent('✕ до 35 років включно — вам 38');
    openDetails(row);
    expect(row).not.toHaveTextContent('через 2 роки після операції');
    expect(row).not.toHaveTextContent('без обмежень');
    expect(row).not.toHaveTextContent('бажано');
  });

  it('свій варіант агенції стоїть у «Додатково покривається» як написано', () => {
    const program = { id: 'c', type: 'sm', payments: { final: { amount: 20000, currency: 'USD' } }, coverage: ['housing'], customCoverage: ['Подарунок після пологів'] };
    render(<ProgramsSummary card={{ programs: { c: program } }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    const list = within(row).getByLabelText('Додатково покривається');
    expect(list).toHaveTextContent('Житло');
    expect(list).toHaveTextContent('Подарунок після пологів');
  });

  it('у програмі СМ є приблизний графік від місячних читачки до пологів, і нова дата пишеться в анкету', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 9, 9));
    const onLastCycleChange = jest.fn();
    const program = { id: 't', type: 'sm', payments: { final: { amount: 20000, currency: 'USD' } } };
    render(<ProgramsSummary card={{ programs: { t: program } }} rates={rates} displayCurrency="USD" language="uk" timeline={{ lastCycle: '2026-10-05', onLastCycleChange }} />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    fireEvent.click(within(row).getByRole('button', { name: 'Приблизний графік програми' }));
    const timeline = within(row).getByTestId('program-timeline');
    expect(within(timeline).getByLabelText('Перший день останньої менструації')).toHaveValue('05.10.2026');
    const lines = within(timeline).getAllByRole('listitem').map(item => item.textContent);
    // 05.10 — 1-й день; 23.10 — пʼятниця, 19-й день; ХГЧ на 14-й день після.
    expect(lines[0]).toBe('05.10 пнМісячні');
    expect(lines[1]).toBe('23.10 пт (19 день)Перенос ембріона');
    expect(lines[2]).toBe('05.11 чт (4 тиж.)ХГЧ');
    // Новий рік — окремим рядком перед першою подією 2027-го.
    expect(lines).toContain('2027');
    const yearRow = lines.indexOf('2027');
    expect(lines[yearRow - 1]).toBe('28.12 пн (12 тиж.)Скринінг');
    expect(lines[yearRow + 1]).toBe('08.02 пн (18 тиж.)Скринінг');
    expect(lines[lines.length - 1]).toBe('12.07 пн (40 тиж.)Пологи');
    expect(onLastCycleChange).not.toHaveBeenCalled();
    fireEvent.click(within(timeline).getByLabelText('Стимуляція з дифереліном'));
    expect(within(timeline).getByText(/Диферелін/)).toBeInTheDocument();
    fireEvent.change(within(timeline).getByLabelText('Перший день останньої менструації'), { target: { value: '07102026' } });
    jest.advanceTimersByTime(1000);
    expect(onLastCycleChange).toHaveBeenCalledWith('2026-10-07');
    // Обране за мить до згортання деталей не губиться: запис іде одразу.
    fireEvent.change(within(timeline).getByLabelText('Перший день останньої менструації'), { target: { value: '08.10.2026' } });
    openDetails(row);
    expect(onLastCycleChange).toHaveBeenLastCalledWith('2026-10-08');
    jest.useRealTimers();
  });

  it('дату місячних можна вибрати в календарі — і вона пишеться одразу', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 9, 9));
    const onLastCycleChange = jest.fn();
    const program = { id: 't', type: 'sm', payments: { final: { amount: 20000, currency: 'USD' } } };
    render(<ProgramsSummary card={{ programs: { t: program } }} rates={rates} displayCurrency="USD" language="uk" timeline={{ lastCycle: '', onLastCycleChange }} />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    fireEvent.click(within(row).getByRole('button', { name: 'Приблизний графік програми' }));
    const timeline = within(row).getByTestId('program-timeline');
    // Дати ще немає — календар відкритий одразу, на поточному місяці.
    const calendar = within(timeline).getByTestId('calendar-picker');
    expect(calendar).toHaveTextContent('Жовтень 2026');
    fireEvent.click(within(calendar).getByRole('button', { name: '1 Жовтень 2026' }));
    expect(onLastCycleChange).toHaveBeenCalledWith('2026-10-01');
    expect(within(timeline).getByLabelText('Перший день останньої менструації')).toHaveValue('01.10.2026');
    expect(within(timeline).queryByTestId('calendar-picker')).not.toBeInTheDocument();
    // Перевідкритий календар стоїть на вибраній даті; гортається місяцями.
    fireEvent.click(within(timeline).getByRole('button', { name: 'Вибрати дату в календарі' }));
    const reopened = within(timeline).getByTestId('calendar-picker');
    expect(within(reopened).getByRole('button', { name: '1 Жовтень 2026' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(reopened).getByRole('button', { name: 'Попередній місяць' }));
    fireEvent.click(within(reopened).getByRole('button', { name: '28 Вересень 2026' }));
    expect(onLastCycleChange).toHaveBeenLastCalledWith('2026-09-28');
    jest.useRealTimers();
  });

  it('неіснуючу дату («00.10.2026») графік не рахує й не пише', () => {
    jest.useFakeTimers();
    const onLastCycleChange = jest.fn();
    const program = { id: 't', type: 'sm', payments: { final: { amount: 20000, currency: 'USD' } } };
    render(<ProgramsSummary card={{ programs: { t: program } }} rates={rates} displayCurrency="USD" language="uk" timeline={{ lastCycle: '2026-10-05', onLastCycleChange }} />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    fireEvent.click(within(row).getByRole('button', { name: 'Приблизний графік програми' }));
    const timeline = within(row).getByTestId('program-timeline');
    fireEvent.change(within(timeline).getByLabelText('Перший день останньої менструації'), { target: { value: '00.10.2026' } });
    jest.advanceTimersByTime(1000);
    expect(onLastCycleChange).not.toHaveBeenCalled();
    expect(within(timeline).getByText('Вкажіть дату — і графік складеться сам.')).toBeInTheDocument();
    jest.useRealTimers();
  });

  it('донорській програмі графіка СМ не пропонує', () => {
    const program = { id: 'd', type: 'ed', payments: { final: { amount: 1500, currency: 'USD' } } };
    render(<ProgramsSummary card={{ programs: { d: program } }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    openDetails(row);
    expect(within(row).queryByRole('button', { name: 'Приблизний графік програми' })).not.toBeInTheDocument();
  });

  it('згорнутий рядок без ознак і грошових чипів: вимоги — одним рядком', () => {
    const program = {
      id: 'g',
      type: 'sm',
      startNow: true,
      payments: { final: { amount: 20000, currency: 'USD' }, monthly: { amount: 500, currency: 'USD' } },
      requirements: { ageTo: 35, csectionMax: '1' },
      highlights: ['monthly', 'csection', 'startNow'],
    };
    render(<ProgramsSummary card={{ programs: { g: program } }} rates={rates} displayCurrency="USD" language="uk" />);
    const row = screen.getByTestId('program-list-item');
    expect(within(row).queryByLabelText('Головне')).not.toBeInTheDocument();
    expect(row).not.toHaveTextContent('щомісяця');
    expect(within(row).getByTestId('program-requirements')).toHaveTextContent('Вимоги: до 35 років включно · можна з 1 КР');
  });
});

describe('картка агенції й батьків', () => {
  const context = { viewerType: 'ed', facts: donorFacts, rates, displayCurrency: 'USD', onDisplayCurrencyChange: jest.fn() };

  beforeEach(() => {
    resetProgramsStoreForTests();
    window.localStorage.clear();
  });

  afterEach(() => setProgramsTransport(null));

  it('порожню програму читачам не показує — це чернетка', () => {
    const withDraft = { ...programs, p4: { id: 'p4', type: 'ed', requirements: { rh: 'any' } } };
    render(<CardRoleBlock card={{ userId: 'AG1', role: 'ag', programs: withDraft }} programsContext={{ ...context, viewerType: '' }} language="uk" />);
    expect(screen.getAllByTestId('program-list-item')).toHaveLength(3);
  });

  it('батьки ведуть програми так само, як агенція', () => {
    render(<CardRoleBlock card={{ userId: 'IP1', role: 'ip', seeking: 'ed', programs }} programsContext={context} language="uk" />);
    expect(screen.getByTestId('programs-summary')).toHaveTextContent('Вам підходить 1 з 2 програм');
    // Донорці програма СМ батьків — згорнутою групою.
    expect(screen.getAllByTestId('program-list-item')).toHaveLength(2);
    expect(screen.getByTestId('program-group-foreign')).toBeInTheDocument();
  });

  it('у програм одного типу назва рядка — те, чим вони різняться', () => {
    const pair = {
      a: { id: 'a', type: 'ed', location: 'Київ', requirements: { ageTo: 30, rh: '+' }, payments: { final: { amount: 1500, currency: 'USD' } } },
      b: { id: 'b', type: 'ed', location: 'Київ', requirements: { ageTo: 35, rh: '+' }, payments: { final: { amount: 1500, currency: 'USD' } } },
    };
    render(<CardRoleBlock card={{ userId: 'AG3', role: 'ag', programs: pair }} programsContext={{ ...context, viewerType: '' }} language="uk" />);
    expect(screen.getAllByTestId('program-title').map(item => item.textContent)).toEqual(['Київ · до 30 років включно', 'Київ · до 35 років включно']);
  });

  it('показує перші п’ять програм, решту — на прохання', () => {
    const many = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => [id, { ...programs.p1, id }]));
    render(<CardRoleBlock card={{ userId: 'AG4', role: 'ag', programs: many }} programsContext={{ ...context, viewerType: '' }} language="uk" />);
    expect(screen.getAllByTestId('program-list-item')).toHaveLength(5);
    // Лічильник групи — усі програми типу, а не лише видимі.
    expect(screen.getByTestId('program-group-title')).toHaveTextContent('· 7');
    fireEvent.click(screen.getByText('Показати ще 2'));
    expect(screen.getAllByTestId('program-list-item')).toHaveLength(7);
  });

  it('суми донорських і сурогатних програм не зливає в один діапазон', () => {
    const pay = amount => ({ final: { amount, currency: 'USD' } });
    const mixed = {
      a: { id: 'a', type: 'ed', location: 'Київ', payments: pay(1500) },
      b: { id: 'b', type: 'ed', location: 'Львів', payments: pay(1700) },
      c: { id: 'c', type: 'sm', location: 'Київ', payments: pay(20000) },
      d: { id: 'd', type: 'sm', location: 'Львів', payments: pay(28000) },
    };
    render(<CardRoleBlock card={{ userId: 'AG5', role: 'ag', programs: mixed }} programsContext={{ ...context, viewerType: '' }} language="uk" />);
    expect(screen.queryByTestId('program-group-facts')).not.toBeInTheDocument();
    expect(screen.getByTestId('programs-summary')).not.toHaveTextContent('1 500–28 000 $');
  });

  it('ознаки організації — чипами під назвою', () => {
    render(<CardRoleBlock card={{ userId: 'CL1', role: 'cl', orgFeatures: 'ownLab,direct,unknown' }} language="uk" />);
    expect(within(screen.getByTestId('org-feature-chips')).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Власна лабораторія', 'Без посередників']);
  });

  it('батьки: «Про нас» одразу й що з побажань збіглось з анкетою донорки', () => {
    const wishes = { w: { id: 'w', type: 'ed', requirements: { eyeColors: 'Brown', education: 'higher' }, payments: { final: { amount: 2000, currency: 'USD' } } } };
    render(<CardRoleBlock
      card={{ userId: 'IP2', role: 'ip', seeking: 'ed', aboutShort: 'Ми разом 9 років', programs: wishes }}
      programsContext={{ ...context, facts: { ...donorFacts, eyeColor: 'Brown', education: 'Higher' } }}
      language="uk"
    />);
    expect(screen.getByTestId('parent-about-short')).toHaveTextContent('«Ми разом 9 років»');
    expect(screen.getByTestId('parent-wish-matches')).toHaveTextContent('Що збігається з вами');
    expect(within(screen.getByTestId('parent-wish-matches')).getAllByRole('listitem').length).toBeGreaterThan(0);
  });

  it('програми картки бере спершу з браузера — без запиту', () => {
    const read = jest.fn();
    setProgramsTransport({ read });
    window.localStorage.setItem(`${PROGRAMS_CACHE_PREFIX}AG1`, JSON.stringify({ at: 10, items: programs }));
    render(<CardRoleBlock card={{ userId: 'AG1', role: 'ag', programsAt: 10 }} programsContext={context} language="uk" />);
    expect(screen.getByTestId('programs-summary')).toHaveTextContent('Вам підходить 1 з 2 програм');
    expect(read).not.toHaveBeenCalled();
  });

  it('застарілу копію перечитує один раз, коли картка вже в списку', async () => {
    const read = jest.fn().mockResolvedValue({ updatedAt: 20, items: { p1: programs.p1 } });
    setProgramsTransport({ read });
    window.localStorage.setItem(`${PROGRAMS_CACHE_PREFIX}AG1`, JSON.stringify({ at: 10, items: programs }));
    render(<CardRoleBlock card={{ userId: 'AG1', role: 'ag', programsAt: 20 }} programsContext={context} language="uk" />);
    expect(await screen.findByText('Вам підходить 1 з 1 програми')).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
    expect(JSON.parse(window.localStorage.getItem(`${PROGRAMS_CACHE_PREFIX}AG1`)).at).toBe(20);
  });

  it('картка без версії програм не питає нічого', () => {
    const read = jest.fn();
    setProgramsTransport({ read });
    const { container } = render(<CardRoleBlock card={{ userId: 'AG2', role: 'ag' }} programsContext={context} language="uk" />);
    expect(container).toBeEmptyDOMElement();
    expect(read).not.toHaveBeenCalled();
  });

  it('дві ролі — друга анкета підписана роллю', () => {
    window.localStorage.setItem(`${PROGRAMS_CACHE_PREFIX}ED1`, JSON.stringify({ at: 10, items: programs }));
    render(<CardRoleBlock card={{ userId: 'ED1', role: ['ed', 'ag'], programsAt: 10 }} programsContext={context} language="uk" />);
    expect(screen.getByText('Агенція')).toBeInTheDocument();
  });

  it('батьки кажуть, кого шукають', () => {
    render(<CardRoleBlock card={{ role: 'ip', seeking: 'both' }} language="uk" />);
    expect(screen.getByText(/донорку ооцитів та сурогатну маму/)).toBeInTheDocument();
  });

  it('батьки шукають кількох — і агенцію з клінікою теж', () => {
    render(<CardRoleBlock card={{ role: 'ip', seeking: 'ed,ag,cl' }} language="uk" />);
    expect(screen.getByTestId('parent-seeking')).toHaveTextContent('Шукають донорку ооцитів, агенцію та клініку');
  });

  it('рядок організації зберігає зміст анкети батьків', () => {
    // Назву організації в такому рядку несе шапка (`ProfileRow`), тож блок її
    // не повторює — але «кого шукають» батьків лишається.
    render(<CardRoleBlock card={{ role: ['ag', 'ip'], agencyName: 'Мрія', seeking: 'sm' }} language="uk" />);
    expect(screen.queryByText(/Мрія/)).not.toBeInTheDocument();
    expect(screen.getByText(/сурогатну маму/)).toBeInTheDocument();
  });

  it('донорку блок не чіпає', () => {
    expect(isCounterpartyCard({ role: 'ed' })).toBe(false);
    expect(isCounterpartyCard({ role: ['ag', 'ed'] })).toBe(false);
    const { container } = render(<CardRoleBlock card={{ role: 'ed' }} language="uk" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('конкурентне читання власних програм', () => {
  beforeEach(() => {
    resetProgramsStoreForTests();
    window.localStorage.clear();
  });

  afterEach(() => setProgramsTransport(null));

  it('порожня стара відповідь не стирає нові pending-програми', async () => {
    let finishRead;
    const read = jest.fn(() => new Promise(resolve => { finishRead = resolve; }));
    const writeError = new Error('offline');
    setProgramsTransport({ read, write: jest.fn().mockRejectedValue(writeError) });

    const loading = loadOwnPrograms('OWNER1');
    const saving = saveCardPrograms('OWNER1', { p1: programs.p1 }).catch(error => error);
    finishRead(null);

    await expect(loading).resolves.toEqual(expect.objectContaining({ pending: true }));
    await expect(saving).resolves.toBe(writeError);
    const pending = peekOwnPrograms('OWNER1');
    expect(pending?.pending).toBe(true);
    expect(pending?.items?.p1).toEqual(expect.objectContaining({
      id: programs.p1.id,
      type: programs.p1.type,
    }));
    expect(pending?.items?.p1.title).toBeUndefined();
  });
});

describe('кесарів розтин: перший або повторний', () => {
  const surrogate = {
    id: 'cs', type: 'sm', location: 'Україна',
    payments: { final: { amount: 19500, currency: 'EUR' }, cSection: { amount: 1500, currency: 'EUR', repeatAmount: 1000 } },
  };

  it('без даних про КС — два варіанти, відмітка одного знімає інший', () => {
    render(<ProgramCard program={surrogate} rates={rates} language="uk" />);
    const first = screen.getByRole('checkbox', { name: /Кесарів розтин — перший/ });
    const repeat = screen.getByRole('checkbox', { name: /Повторний кесарів розтин/ });
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(repeat);
    expect(repeat).toHaveAttribute('aria-checked', 'true');
    expect(first).toHaveAttribute('aria-checked', 'false');
  });

  it('КС з анкети відомий — лише свій варіант', () => {
    const { unmount } = render(<ProgramCard program={surrogate} facts={{ csections: 0 }} rates={rates} language="uk" />);
    expect(screen.getAllByRole('checkbox').map(item => item.textContent)).toEqual([expect.stringMatching(/^Кесарів розтин/)]);
    expect(screen.queryByText(/Повторний/)).not.toBeInTheDocument();
    unmount();
    render(<ProgramCard program={surrogate} facts={{ csections: 1 }} rates={rates} language="uk" />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: /Повторний кесарів розтин/ })).toBeInTheDocument();
  });
});

describe('перерва після пологів у картці агенції', () => {
  const kyiv = {
    id: 'sm-kyiv',
    type: 'sm',
    location: 'Київ',
    requirements: { ageTo: 33, csectionMax: '1', afterBirthMonths: 9, afterCsectionMonths: 24 },
    payments: { final: { amount: 21000, currency: 'USD' } },
  };

  beforeEach(() => {
    resetProgramsStoreForTests();
    window.localStorage.clear();
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 10));
  });

  afterEach(() => {
    jest.useRealTimers();
    setProgramsTransport(null);
  });

  it('недавнє КР: «підійде через N міс.», а не «не підходить»', () => {
    const facts = { age: 30, births: 1, csections: 1, lastDelivery: '15.05.2025' };
    render(<CardRoleBlock card={{ userId: 'AG1', role: 'ag', programs: { 'sm-kyiv': kyiv } }} programsContext={{ viewerType: 'sm', facts, rates, displayCurrency: 'USD', onDisplayCurrencyChange: jest.fn() }} language="uk" />);
    expect(screen.getByTestId('programs-summary')).toHaveTextContent('Вам підходить 0 з 1 програми · ще 1 підійде пізніше');
    const row = screen.getByTestId('program-list-item');
    expect(within(row).getByTestId('program-verdict')).toHaveTextContent('◷ Підійде через 6 міс. (травень 2027) · після КР');
    openDetails(row);
    expect(screen.getByTestId('program-details-verdict')).toHaveTextContent('Підійде через 6 міс. (травень 2027): після КР має минути 24 міс.');
    expect(row).toHaveTextContent('після пологів від 9 міс., після КР від 24 міс.');
  });

  it('ще рано, а віку в анкеті немає — просить вік і каже про перерву', () => {
    const facts = { births: 1, csections: 1, lastDelivery: '15.05.2025' };
    render(<CardRoleBlock card={{ userId: 'AG1', role: 'ag', programs: { 'sm-kyiv': kyiv } }} programsContext={{ viewerType: 'sm', facts, rates, displayCurrency: 'USD', onDisplayCurrencyChange: jest.fn() }} language="uk" />);
    expect(screen.getByTestId('program-verdict')).toHaveTextContent('? Може підходити · у вашій анкеті не вказано: вік · Підійде через 6 міс. (травень 2027) · після КР');
    expect(screen.getByTestId('programs-summary')).toHaveTextContent('ще 1 може підходити');
    expect(screen.getByTestId('programs-summary')).not.toHaveTextContent('підійде пізніше');
  });

  it('агенції в стрічці кандидаток: не «✓ підходить», а коли підійде', () => {
    const filter = buildProgramFilter(kyiv, 'Київ');
    render(<ProgramCandidateNote card={{ userId: 'SM1', role: 'sm', birth: '01.01.1995', ownKids: '1', csection: '1', lastDelivery: '15.05.2025' }} filter={filter} language="uk" />);
    expect(screen.getByTestId('program-candidate-note')).toHaveTextContent('◷ Підійде через 6 міс. (травень 2027) · після КР');
  });

  it('без дати пологів просить її в анкеті', () => {
    const facts = { age: 30, births: 1, csections: 0 };
    render(<CardRoleBlock card={{ userId: 'AG1', role: 'ag', programs: { 'sm-kyiv': kyiv } }} programsContext={{ viewerType: 'sm', facts, rates, displayCurrency: 'USD', onDisplayCurrencyChange: jest.fn() }} language="uk" />);
    expect(screen.getByTestId('program-verdict')).toHaveTextContent('? Може підходити · у вашій анкеті не вказано: дата останніх пологів');
  });
});

describe('покриття в картці програми', () => {
  it('витрати й гарантії — двома підзаголовками', () => {
    const program = {
      id: 'c1',
      type: 'sm',
      payments: { final: { amount: 20000, currency: 'USD' } },
      coverage: ['travel', 'notary', 'support'],
      coverageDetails: { notary: { note: 'ризики прописані' } },
      customCoverage: ['Подарунок на 28-му тижні'],
    };
    render(<ProgramCard program={program} rates={rates} displayCurrency="USD" language="uk" />);
    const expenses = screen.getByTestId('program-coverage-expenses');
    expect(expenses).toHaveTextContent('Проїзд');
    expect(expenses).toHaveTextContent('Подарунок на 28-му тижні');
    expect(expenses).not.toHaveTextContent('Нотаріальний');
    const support = screen.getByTestId('program-coverage-support');
    expect(support).toHaveTextContent('Нотаріальний договір');
    expect(support).toHaveTextContent('ризики прописані');
    expect(support).toHaveTextContent('Супровід');
    expect(support).not.toHaveTextContent('24/7');
    expect(screen.getByText('Гарантії й супровід')).toBeInTheDocument();
  });
});

describe('деталі програми: старт і «коли платять»', () => {
  it('«без очікування» стоїть у «Як це відбувається», а «коли» не повторює назву виплати', () => {
    const program = {
      id: 's1',
      type: 'sm',
      startNow: true,
      requirements: { ageTo: 33 },
      payments: {
        final: { amount: 21000, currency: 'USD', when: 'після пологів' },
        contract: { amount: 100, currency: 'USD', when: 'підписання договору' },
      },
    };
    render(<ProgramCard program={program} rates={rates} displayCurrency="USD" language="uk" />);
    expect(screen.getByTestId('program-process-facts')).toHaveTextContent('Стартодразу, без очікування');
    const payments = screen.getByTestId('program-payments');
    expect(payments).toHaveTextContent('Підписання договору');
    expect(payments.textContent.match(/підписання договору/gi)).toHaveLength(1);
    expect(payments).toHaveTextContent('після пологів');
    expect(screen.getByText('до 33 років включно')).toBeInTheDocument();
  });
});


test('collapsed requirements name what is left: «ще N вимога/вимоги/вимог»', () => {
  const requirements = count => Array.from({ length: 4 + count }, (_, index) => ({ key: `r${index}`, text: `в${index}` }));
  expect(describeProgramFit(null, requirements(1), {}, 'uk')).toMatch(/ · ще 1 вимога$/);
  expect(describeProgramFit(null, requirements(3), {}, 'uk')).toMatch(/ · ще 3 вимоги$/);
  expect(describeProgramFit(null, requirements(5), {}, 'uk')).toMatch(/ · ще 5 вимог$/);
  expect(describeProgramFit(null, requirements(11), {}, 'uk')).toMatch(/ · ще 11 вимог$/);
  expect(describeProgramFit(null, requirements(1), {}, 'en')).toMatch(/ · 1 more requirement$/);
});
