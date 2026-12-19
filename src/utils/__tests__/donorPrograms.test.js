import {
  classifyProgramPaymentTerm,
  isPaymentTermForProgramType,
  DEFAULT_MONTHLY_MONTHS,
  evaluateProgram,
  isMarriedAnswer,
  isProgramPresentable,
  listProgramDifferences,
  extractViewerProgramFacts,
  listPaymentBuckets,
  listProgramBonuses,
  listProgramPayments,
  listPrograms,
  normalizeProgram,
  programBreakdown,
  programGuaranteedUsd,
  programsToRecord,
  resolveCardPrograms,
  setCardProgramsLookup,
  resolveViewerProgramType,
  sortCardsByMode,
  summarizeCardPrograms,
  HIGHLIGHTS_NONE,
  describeProgramCoverage,
  describeProgramRequirements,
  formatProgramPlace,
  resolveProgramHighlights,
  listExcludedOblasts,
  listCoverageOptions,
  isProgramsOwnerRoleHidden,
  resolveProgramsOwnerRole,
  hasVisibleProgramsOwnerRole,
  MAX_PROGRAMS,
} from '../donorPrograms';
import {
  convertProgramAmount,
  describeProgramMoney,
  formatProgramMoneyIn,
  parseProgramAmount,
} from '../programCurrency';

// Курс НБУ: гривень за одиницю.
const rates = { usd: 41, eur: 48, rateDate: '2026-09-30' };

// «Шукаємо донорку яйцеклітин, 2 500 $: вік 21–29, мати власну дитину,
// зріст від 170, резус +» — зразок із чату агенцій.
const donorProgram = {
  id: 'p1',
  type: 'ed',
  title: 'Донорство в Києві',
  requirements: { ageFrom: '21', ageTo: '29', heightFrom: '170', rh: '+', ownKids: 'required' },
  payments: { final: { amount: '2 500', currency: 'USD' } },
  coverage: ['exams', 'legal', 'nonsense'],
};

// «Офіційно незаміжня до 35, можна з 1 КР: 20 000 $, 500 $ щомісяця,
// перенос 400 $, договір 100 $, КС +2 000 $».
const surrogateProgram = {
  id: 'p2',
  type: 'sm',
  requirements: { ageTo: 35, marital: 'unmarried', csectionMax: '1' },
  payments: {
    final: { amount: 20000, currency: 'USD' },
    monthly: { amount: 500, currency: 'USD' },
    transfer: { amount: 400, currency: 'USD' },
    contract: { amount: 100, currency: 'USD' },
    cSection: { amount: 2000, currency: 'USD' },
    twins: { amount: '', currency: 'USD' },
  },
};

describe('модель програми', () => {
  it('зберігає вимоги числами, а порожні виплати не пише зовсім', () => {
    const program = normalizeProgram(surrogateProgram);
    expect(program.requirements).toMatchObject({ ageTo: 35, marital: 'unmarried', csectionMax: '1' });
    expect(program.payments.twins).toBeUndefined();
    expect(program.payments.final).toEqual({ amount: 20000, currency: 'USD' });
  });

  it('лишає тільки відомі пункти покриття', () => {
    expect(normalizeProgram(donorProgram).coverage).toEqual(['exams', 'legal']);
  });

  it('розбирає суми так, як їх пишуть у чатах', () => {
    expect(parseProgramAmount('2 500')).toBe(2500);
    expect(parseProgramAmount('20k')).toBe(20000);
    expect(parseProgramAmount('19.000')).toBe(19000);
    expect(parseProgramAmount('1,600')).toBe(1600);
    expect(parseProgramAmount('18.5k')).toBe(18500);
    expect(parseProgramAmount('')).toBeNull();
    // Діапазон з оголошення не зливається в одне число.
    expect(parseProgramAmount('2000–3000')).toBe(2000);
    expect(parseProgramAmount('1500-10000$')).toBe(1500);
    expect(parseProgramAmount('19 000 – 20 000 €')).toBe(19000);
  });

  it('усе понад головну суму — доплати одним списком', () => {
    const program = normalizeProgram({
      ...surrogateProgram,
      payments: { ...surrogateProgram.payments, firstTry: { amount: 1000, currency: 'USD' } },
      bonuses: [{ label: 'За досвід СМ', amount: 1500, currency: 'USD' }],
      otherPayments: [{ label: 'Компенсація дороги', amount: 200, currency: 'USD' }],
    });
    expect(listProgramPayments(program).map(item => item.key)).toEqual(['final']);
    expect(listProgramBonuses(program).map(item => item.label)).toEqual([
      'Щомісячно', 'Перенос ембріона', 'Підписання договору', 'Кесарів розтин', 'Вагітність з першої спроби', 'Компенсація дороги', 'За досвід СМ',
    ]);
  });

  // Програма зі скріншота: 23 000 фінальна, 500 щомісяця, 200 перенос, 100
  // договір, 500 «за повторну програму», а КС і двійня — можливі доплати.
  // «Загальна сума» показувала 23 800 — без жодного щомісячного платежу.
  const screenshotProgram = {
    type: 'sm',
    payments: {
      final: { amount: 23000, currency: 'USD' },
      monthly: { amount: 500, currency: 'USD' },
      transfer: { amount: 200, currency: 'USD' },
      contract: { amount: 100, currency: 'USD' },
      cSection: { amount: 1500, currency: 'USD' },
      twins: { amount: 3000, currency: 'USD' },
    },
    otherPayments: [{ label: 'Доплата за повторну програму', amount: 500, currency: 'USD' }],
  };

  it('сума програми — основна плюс гарантовані, щомісячна — × місяці; додаткові — лише в максимумі', () => {
    const breakdown = programBreakdown(normalizeProgram(screenshotProgram, 'p2'));
    const monthly = breakdown.bonuses.find(line => line.key === 'monthly');
    expect(monthly).toMatchObject({ months: DEFAULT_MONTHLY_MONTHS, monthsEstimated: true, subtotal: { amount: 4000, currency: 'USD' } });
    // 23 000 + 4 000 + 200 + 100; вісім місяців — наша оцінка, тож сума «≈».
    expect(breakdown.guaranteed).toMatchObject({ amount: 27300, currency: 'USD', approximate: true });
    expect(breakdown.total.amount).toBe(27300);
    // КС, двійня й повторна програма — додаткові.
    expect(breakdown.additional.map(item => item.key)).toEqual(['cSection', 'twins', 'other-0']);
    expect(breakdown.max.amount).toBe(32300);
  });

  it('основна «до …» — верхня межа: позначка лише в основної й лише true', () => {
    const program = normalizeProgram({ type: 'ed', payments: { final: { amount: 70000, currency: 'UAH', upTo: true }, repeat: { amount: 5000, currency: 'UAH', upTo: true } } }, 'e1');
    expect(program.payments.final).toEqual({ amount: 70000, currency: 'UAH', upTo: true });
    expect(program.payments.repeat.upTo).toBeUndefined();
    expect(normalizeProgram({ type: 'ed', payments: { final: { amount: 70000, currency: 'UAH', upTo: 'так' } } }, 'e2').payments.final.upTo).toBeUndefined();
    const breakdown = programBreakdown(program);
    expect(breakdown.upTo).toBe(true);
    expect(breakdown.guaranteed).toMatchObject({ amount: 70000, upTo: true });
    expect(programBreakdown(normalizeProgram(screenshotProgram, 'p2')).upTo).toBe(false);
  });

  it('кількість місяців задає агенція, і вона переживає нормалізацію', () => {
    const program = normalizeProgram({
      ...screenshotProgram,
      payments: { ...screenshotProgram.payments, monthly: { amount: 500, currency: 'USD', months: '10' } },
    }, 'p2');
    expect(program.payments.monthly).toEqual({ amount: 500, currency: 'USD', months: 10 });
    expect(programBreakdown(program).total).toMatchObject({ amount: 28300, approximate: false });
    expect(normalizeProgram({ ...screenshotProgram, payments: { monthly: { amount: 500, currency: 'USD', months: 99 } } }, 'x').payments.monthly.months).toBeUndefined();
  });

  it('відмічені додаткові виплати йдуть у суму, гарантовані — завжди', () => {
    const program = normalizeProgram(screenshotProgram, 'p2');
    expect(programBreakdown(program, { selectedBonusKeys: ['cSection'] }).total.amount).toBe(28800);
    expect(programBreakdown(program, { selectedBonusKeys: ['cSection', 'twins'] }).total.amount).toBe(31800);
    expect(programBreakdown(program, { selectedBonusKeys: [] }).total.amount).toBe(27300);
    // Зняти гарантовану не можна: вона не перемикач.
    expect(programBreakdown(program, { selectedBonusKeys: ['cSection'] }).guaranteed.amount).toBe(27300);
  });

  it('виплата в іншій валюті йде в суму за курсом, а без курсу — окремою частиною', () => {
    const program = normalizeProgram({
      ...donorProgram,
      payments: { final: { amount: 1600, currency: 'USD' } },
      otherPayments: [{ label: 'Компенсація дороги', amount: 4100, currency: 'UAH', guaranteed: true }],
    }, 'p1');
    const withRates = programBreakdown(program, { rates });
    expect(withRates.guaranteed).toMatchObject({ amount: 1700, currency: 'USD', approximate: true });
    const withoutRates = programBreakdown(program, { rates: { usd: null, eur: null } });
    expect(withoutRates.guaranteed.parts).toEqual([{ currency: 'USD', amount: 1600 }, { currency: 'UAH', amount: 4100 }]);
  });

  it('стара програма з самою загальною сумою показує її, а зі складовими — рахує сама', () => {
    expect(programBreakdown(normalizeProgram({ type: 'sm', payments: { total: { amount: 21000, currency: 'USD' } } }, 'x')).guaranteed.amount).toBe(21000);
    const both = normalizeProgram({ ...screenshotProgram, payments: { ...screenshotProgram.payments, total: { amount: 21000, currency: 'USD' } } }, 'p2');
    expect(programBreakdown(both).guaranteed.amount).toBe(27300);
  });

  it('фільтр і сортування рахують ту саму гарантовану суму', () => {
    expect(programGuaranteedUsd(normalizeProgram(screenshotProgram, 'p2'), rates)).toBe(27300);
    expect(listPaymentBuckets({ role: 'ag', programs: { p2: screenshotProgram } }, rates, ['sm'])).toEqual(['sm_26k']);
  });

  it('без повного курсу не фільтрує змішану гарантовану суму як одну виплату', () => {
    const mixed = normalizeProgram({
      ...donorProgram,
      payments: { final: { amount: 20000, currency: 'USD' } },
      otherPayments: [{ label: 'Компенсація', amount: 5000, currency: 'EUR', guaranteed: true }],
    }, 'mixed');
    expect(programGuaranteedUsd(mixed, { usd: null, eur: null })).toBeNull();
    expect(programGuaranteedUsd(mixed, rates)).toBeCloseTo(20000 + (5000 * 48 / 41));
  });

  it('гарантовані типово — щомісячні, перенос і договір; агенція перекладає будь-яку', () => {
    const program = normalizeProgram({
      ...screenshotProgram,
      payments: { ...screenshotProgram.payments, experience: { amount: 1500, currency: 'USD' }, transfer: { amount: 200, currency: 'USD', guaranteed: false }, twins: { amount: 3000, currency: 'USD', guaranteed: true } },
      otherPayments: [{ label: 'Доплата за повторну програму', amount: 500, currency: 'USD', guaranteed: true }],
    }, 'p2');
    expect(listProgramBonuses(program).filter(item => item.guaranteed).map(item => item.key)).toEqual(['monthly', 'contract', 'twins', 'other-0']);
    expect(program.payments.twins.guaranteed).toBe(true);
    // Основна виплата гарантована за означенням — позначку на ній не пишемо.
    expect(normalizeProgram({ type: 'ed', payments: { final: { amount: 1, currency: 'USD', guaranteed: false } } }, 'f').payments.final).toEqual({ amount: 1, currency: 'USD' });
  });

  it('одяг пропонується й показується лише програмі СМ', () => {
    // eslint-disable-next-line global-require
    const { describeProgramCoverage, listCoverageOptions } = require('../donorPrograms');
    expect(listCoverageOptions('ed').map(option => option.key)).not.toContain('clothes');
    expect(listCoverageOptions('sm').map(option => option.key)).toContain('clothes');
    expect(describeProgramCoverage({ type: 'ed', coverage: ['travel', 'clothes'] }).all.map(item => item.key)).toEqual(['travel']);
    expect(describeProgramCoverage({ type: 'sm', coverage: ['travel', 'clothes'] }).all.map(item => item.key)).toEqual(['travel', 'clothes']);
  });

  it('тривалість стала приміткою, а не зникла', () => {
    const program = normalizeProgram({ ...donorProgram, duration: '3–4 тижні', note: 'Житло поруч із клінікою' });
    expect(program.duration).toBeUndefined();
    expect(program.note).toBe('3–4 тижні\nЖитло поруч із клінікою');
  });

  it('приховану програму бачить лише редактор, а порядок задає агенція', () => {
    const record = programsToRecord([
      { ...surrogateProgram, id: 'p2' },
      { ...donorProgram, id: 'p1', hidden: true },
    ]);
    expect(record.p2.order).toBe(0);
    expect(record.p1.order).toBe(1);
    expect(listPrograms(record).map(program => program.id)).toEqual(['p2']);
    expect(listPrograms(record, { includeHidden: true }).map(program => program.id)).toEqual(['p2', 'p1']);
  });

  it('картка без власних програм бере їх зі сховища, а без сховища — «ще не прочитано»', () => {
    setCardProgramsLookup(null);
    expect(resolveCardPrograms({ userId: 'AG1', programsAt: 5 })).toEqual({ programs: [], loaded: false });
    setCardProgramsLookup(card => (card.userId === 'AG1' ? { p1: donorProgram } : {}));
    const resolved = resolveCardPrograms({ userId: 'AG1', programsAt: 5 });
    expect(resolved.loaded).toBe(true);
    expect(resolved.programs[0].payments.final.amount).toBe(2500);
    setCardProgramsLookup(null);
  });
});

describe('гроші в трьох валютах', () => {
  it('показує оригінал без «≈», а еквіваленти — з ним', () => {
    const money = describeProgramMoney({ amount: 1600, currency: 'USD' }, rates);
    expect(money.text).toBe('1 600 $');
    expect(money.equivalents.map(item => item.currency)).toEqual(['EUR', 'UAH']);
    expect(money.equivalents[0].text.startsWith('≈')).toBe(true);
    expect(money.rateDate).toBe('2026-09-30');
  });

  it('без курсу не вигадує еквівалентів', () => {
    const money = describeProgramMoney({ amount: 1600, currency: 'USD' }, null);
    expect(money.equivalents).toEqual([]);
    expect(formatProgramMoneyIn({ amount: 1600, currency: 'USD' }, 'EUR', null)).toBe('1 600 $');
  });

  it('рахує через гривню', () => {
    expect(convertProgramAmount(48, 'EUR', 'USD', rates)).toBeCloseTo(48 * 48 / 41);
    expect(convertProgramAmount(1000, 'UAH', 'UAH', null)).toBe(1000);
  });
});

describe('чи підходить програма читачеві', () => {
  const helpers = {
    age: profile => (profile.birth === '1998-01-01' ? 28 : 37),
    height: value => Number(value) || null,
    bmi: () => 22,
    rh: value => (String(value).includes('-') ? '-' : '+'),
  };

  it('читає анкету донорки', () => {
    const facts = extractViewerProgramFacts({
      birth: '1998-01-01', height: '172', weight: '63', blood: '2+', ownKids: '1', csection: '0', maritalStatus: 'Ні',
    }, helpers);
    expect(facts).toMatchObject({ age: 28, heightCm: 172, bmi: 22, rh: '+', births: 1, csections: 0, marital: 'unmarried' });
  });

  it('підходить, коли жодна вимога не каже «ні»', () => {
    const facts = { age: 28, heightCm: 172, bmi: 22, rh: '+', births: 1 };
    expect(evaluateProgram(normalizeProgram(donorProgram), facts).matches).toBe(true);
  });

  it('не підходить за віком і каже, за чим саме', () => {
    const result = evaluateProgram(normalizeProgram(donorProgram), { age: 31, heightCm: 172, rh: '+', births: 1 });
    expect(result.matches).toBe(false);
    expect(result.checks.find(check => check.key === 'age').ok).toBe(false);
  });

  it('перенос ембріонів: лише СМ, звіряється з побажанням анкети, двійня — лише коли двох переносять', () => {
    const sm = normalizeProgram({ type: 'sm', requirements: { embryos: '2' }, payments: { final: { amount: 20000, currency: 'USD' }, twins: { amount: 3000, currency: 'USD' } } }, 'e1');
    expect(sm.requirements.embryos).toBe('2');
    expect(normalizeProgram({ type: 'ed', requirements: { embryos: '2' } }, 'e2').requirements.embryos).toBeUndefined();
    expect(normalizeProgram({ type: 'sm', requirements: { embryos: 'any' } }, 'e3').requirements.embryos).toBeUndefined();
    const check = facts => evaluateProgram(sm, facts).checks.find(item => item.key === 'embryos')?.ok;
    expect(check({ embryoTransfer: 'one' })).toBe(false);
    expect(check({ embryoTransfer: 'upToTwo' })).toBe(true);
    expect(check({ embryoTransfer: 'discuss' })).toBe(true);
    expect(check({ age: 30 })).toBeNull();
    expect(extractViewerProgramFacts({ embryoTransfer: 'upToTwo' }).embryoTransfer).toBe('upToTwo');
    expect(extractViewerProgramFacts({ embryoTransfer: 'три' }).embryoTransfer).toBe('');
    // «Ні» в «Кесарів розтин» анкета зберігає як «-».
    expect(extractViewerProgramFacts({ csection: '-' }).csections).toBe(0);
    expect(listProgramBonuses(sm).map(item => item.key)).toContain('twins');
    expect(listProgramBonuses(sm, { facts: { embryoTransfer: 'one' } }).map(item => item.key)).not.toContain('twins');
    expect(describeProgramRequirements(sm).map(item => item.text)).toContain('перенос 2 ембріонів');
  });

  it('згода чоловіка: лише СМ, стосується лише заміжньої, «не потрібна» нікого не відсіює', () => {
    const sm = normalizeProgram({ type: 'sm', requirements: { spouseConsent: 'required' }, payments: { final: { amount: 20000, currency: 'USD' } } }, 's1');
    expect(sm.requirements.spouseConsent).toBe('required');
    expect(normalizeProgram({ type: 'ed', requirements: { spouseConsent: 'required' } }, 's2').requirements.spouseConsent).toBeUndefined();
    expect(normalizeProgram({ type: 'sm', requirements: { spouseConsent: 'any' } }, 's3').requirements.spouseConsent).toBeUndefined();
    // Програма лише для незаміжніх: згода чоловіка їй нічого не каже.
    expect(normalizeProgram({ type: 'sm', requirements: { marital: 'unmarried', spouseConsent: 'required' } }, 's4').requirements.spouseConsent).toBeUndefined();
    const check = facts => evaluateProgram(sm, facts).checks.find(item => item.key === 'spouseConsent')?.ok;
    expect(check({ marital: 'unmarried' })).toBeUndefined();
    expect(check({ marital: 'married', spouseConsent: 'yes' })).toBe(true);
    expect(check({ marital: 'married', spouseConsent: 'no' })).toBe(false);
    expect(check({ marital: 'married' })).toBeNull();
    expect(check({})).toBeNull();
    expect(evaluateProgram(sm, {}).checks.find(item => item.key === 'spouseConsent').missing).toBe('marital');
    const notRequired = normalizeProgram({ type: 'sm', requirements: { spouseConsent: 'notRequired' } }, 's5');
    expect(evaluateProgram(notRequired, { marital: 'married', spouseConsent: 'no' }).matches).toBe(true);
    expect(extractViewerProgramFacts({ maritalStatus: 'Yes', spouseConsent: 'no' })).toMatchObject({ marital: 'married', spouseConsent: 'no' });
    expect(extractViewerProgramFacts({ spouseConsent: 'так' }).spouseConsent).toBe('');
    expect(isMarriedAnswer('Yes')).toBe(true);
    expect(isMarriedAnswer('No')).toBe(false);
    expect(isMarriedAnswer('')).toBeNull();
    expect(describeProgramRequirements(sm).map(item => item.text)).toContain('у шлюбі — згода чоловіка');
    expect(describeProgramRequirements(notRequired).map(item => item.text)).toContain('згода чоловіка не потрібна');
    expect(isProgramPresentable(notRequired)).toBe(true);
  });

  it('виплати без суми: лише осмислені назви, без повторів і без тих, що вже мають суму; у суму не входять', () => {
    const program = normalizeProgram({
      type: 'sm',
      payments: { final: { amount: 18000, currency: 'USD' }, transfer: { amount: 300, currency: 'USD' } },
      otherPayments: [{ label: 'Одяг', amount: 400, currency: 'USD', guaranteed: true }],
      unpricedPayments: [{ label: 'Старт програми' }, 'Добові до переносу', { label: 'старт  програми' }, { label: '12' }, { label: 'ок' }, { label: 'Перенос ембріона' }, { label: 'одяг' }, { label: '' }],
    }, 'u1');
    expect(program.unpricedPayments).toEqual([{ label: 'Старт програми' }, { label: 'Добові до переносу' }]);
    expect(programBreakdown(program).guaranteed.amount).toBe(18400 + 300);
    expect(isProgramPresentable(normalizeProgram({ type: 'sm', unpricedPayments: [{ label: 'Добові' }] }, 'u2'))).toBe(true);
    expect(normalizeProgram({ type: 'sm', unpricedPayments: Array.from({ length: 10 }, (_, i) => ({ label: `Виплата ${i}` })) }, 'u3').unpricedPayments).toHaveLength(8);
  });

  it('невідоме в анкеті не ховає програму, а позначає її непевною', () => {
    const result = evaluateProgram(normalizeProgram(donorProgram), { age: 25 });
    expect(result.matches).toBe(true);
    expect(result.uncertain).toBe(true);
  });

  it('показує всі програми, а «вам підходить N з M» рахує лише серед свого типу', () => {
    const card = { programs: { p1: donorProgram, p2: surrogateProgram, p3: { ...donorProgram, id: 'p3', requirements: { ageTo: 25 } } } };
    const summary = summarizeCardPrograms(card, { viewerType: 'ed', facts: { age: 28, heightCm: 172, rh: '+', births: 1 } });
    expect(summary.total).toBe(3);
    expect(summary.allTotal).toBe(3);
    expect(summary.ownTotal).toBe(2);
    expect(summary.matched).toBe(1);
    // Свого типу — першими; програму СМ донорці не звіряють.
    expect(summary.evaluated.map(item => item.program.type)).toEqual(['ed', 'ed', 'sm']);
    expect(summary.evaluated[2].result).toBeNull();
  });

  it('роль читача — остання в історії', () => {
    expect(resolveViewerProgramType(['ag', 'ed'])).toBe('ed');
    expect(resolveViewerProgramType('ag,ed')).toBe('ed');
    expect(resolveViewerProgramType('egg donor')).toBe('ed');
    expect(resolveViewerProgramType('surrogate mother')).toBe('sm');
    expect(resolveViewerProgramType('ag')).toBe('');
  });

  it('програми лише іншої аудиторії показує, але не каже «підходить 0 з 0»', () => {
    const summary = summarizeCardPrograms({ programs: { p2: surrogateProgram } }, { viewerType: 'ed', facts: {} });
    expect(summary).toMatchObject({ total: 1, allTotal: 1, ownTotal: 0, matched: null });
    expect(summary.evaluated[0].result).toBeNull();
  });
});

describe('фільтр і сортування за виплатою', () => {
  it('кладе картку в бакети кожної програми', () => {
    const card = { programs: { p1: donorProgram, p4: { ...donorProgram, id: 'p4', payments: { final: { amount: 1400, currency: 'USD' } } } } };
    expect(listPaymentBuckets(card, rates).sort()).toEqual(['ed_2000', 'ed_lt1500']);
    expect(listPaymentBuckets({}, rates)).toEqual(['none']);
  });

  it('валютна програма без курсу бакета не має', () => {
    const card = { programs: { p1: { ...donorProgram, payments: { final: { amount: 1500, currency: 'EUR' } } } } };
    expect(listPaymentBuckets(card, null)).toEqual(['none']);
  });

  it('за релевантністю піднімає ту, що підходить, і не чіпає решти порядку', () => {
    const cards = [
      { userId: 'a' },
      { userId: 'b', programs: { p1: { ...donorProgram, requirements: { ageTo: 20 } } } },
      { userId: 'c', programs: { p1: donorProgram } },
      { userId: 'd' },
    ];
    const sorted = sortCardsByMode(cards, 'relevance', { viewerType: 'ed', facts: { age: 25, heightCm: 172, rh: '+', births: 1 } });
    expect(sorted.map(card => card.userId)).toEqual(['c', 'a', 'd', 'b']);
  });

  it('для читача без типу програм релевантність порядку не змінює', () => {
    const cards = [{ userId: 'a' }, { userId: 'c', programs: { p1: donorProgram } }];
    expect(sortCardsByMode(cards, 'relevance', {})).toBe(cards);
  });

  it('за виплатою — від найбільшої, у доларовому еквіваленті', () => {
    const cards = [
      { userId: 'usd', programs: { p1: donorProgram } },
      { userId: 'eur', programs: { p1: { ...donorProgram, payments: { final: { amount: 2400, currency: 'EUR' } } } } },
      { userId: 'none' },
    ];
    expect(sortCardsByMode(cards, 'payment', { rates }).map(card => card.userId)).toEqual(['eur', 'usd', 'none']);
  });

  it('не сортує за виплатою іншої ролі або схованої агенції', () => {
    const opposite = { userId: 'opposite', role: 'ag', programs: { p2: surrogateProgram } };
    const applicable = { userId: 'applicable', role: 'ag', programs: { p1: donorProgram } };
    expect(sortCardsByMode([opposite, applicable], 'payment', { viewerType: 'ed', rates }).map(card => card.userId))
      .toEqual(['applicable', 'opposite']);
    expect(listPaymentBuckets({ role: 'ed', programs: { p1: donorProgram } }, rates)).toEqual(['none']);
  });

  // Програми веде й батьківська картка — і фільтр, і сортування мусять бачити
  // їх так само, як рядок стрічки, а не відкидати картку без агенції.
  it('батьки з програмою — у бакеті й у сортуванні, як агенція', () => {
    const parents = { userId: 'parents', role: 'ip', programs: { p1: donorProgram } };
    expect(listPaymentBuckets(parents, rates)).toEqual(['ed_2000']);
    const cards = [{ userId: 'none', role: 'ip' }, parents];
    expect(sortCardsByMode(cards, 'payment', { viewerType: 'ed', rates }).map(card => card.userId)).toEqual(['parents', 'none']);
    expect(sortCardsByMode(cards, 'relevance', { viewerType: 'ed', facts: { age: 25, heightCm: 172, rh: '+', births: 1 } })
      .map(card => card.userId)).toEqual(['parents', 'none']);
  });

  it('список програм сталий і обмежений', () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${String(i).padStart(2, '0')}`, donorProgram]));
    expect(listPrograms(many)).toHaveLength(MAX_PROGRAMS);
    expect(MAX_PROGRAMS).toBe(24);
  });
});

describe('чернетки й порівняння програм', () => {
  it('порожня програма — чернетка: редактор її бачить, читачі ні', () => {
    const record = { a: { id: 'a', type: 'ed', requirements: { rh: 'any', marital: 'any' } }, b: { id: 'b', type: 'ed', note: 'Візити до клініки' } };
    expect(isProgramPresentable(normalizeProgram(record.a, 'a'))).toBe(false);
    expect(listPrograms(record).map(program => program.id)).toEqual(['b']);
    expect(listPrograms(record, { includeHidden: true }).map(program => program.id)).toEqual(['a', 'b']);
  });

  it('відмінності рахує лише між програмами одного типу', () => {
    const list = listPrograms({
      a: { id: 'a', type: 'ed', location: 'Київ', requirements: { ageTo: 30 }, payments: { final: { amount: 1500, currency: 'USD' } } },
      b: { id: 'b', type: 'ed', location: 'Грузія', requirements: { ageTo: 30 }, payments: { final: { amount: 1800, currency: 'USD' } } },
      c: { id: 'c', type: 'sm', location: 'Київ', payments: { final: { amount: 20000, currency: 'USD' } } },
    });
    const differences = listProgramDifferences(list);
    expect([...differences.get('a')].sort()).toEqual(['location', 'pay']);
    expect(differences.has('c')).toBe(false);
  });
});

describe('програми з оголошень: що зберігається', () => {
  const surrogacy = {
    id: 's1',
    type: 'sm',
    name: 'Програма в Києві',
    payKind: 'final',
    startNow: true,
    payments: {
      final: { amount: '15 000', currency: 'USD' },
      monthly: { amount: 900, currency: 'USD', months: 9, includes: { label: 'одяг', amount: 400, currency: 'USD' } },
      transfer: { amount: 300, currency: 'USD', when: 'після переносу', condition: '' },
    },
    otherPayments: [{ label: '20 тиждень', amount: 500, currency: 'USD', when: 'на 20 тижні', condition: 'якщо вагітність триває' }],
    bonuses: [{ label: 'Кесарів', amount: 1000, currency: 'USD', condition: 'якщо пологи кесаревим' }],
    requirements: { csectionMax: '1', ageTo: 37 },
    requirementMeta: { csection: { level: 'individual', note: 'через 2 роки після КР' }, rh: { level: 'free' }, bogus: { level: 'free' } },
    stages: [{ stage: 'screening', place: 'Київ' }, { stage: 'delivery', place: 'Львів' }, { stage: 'nope', place: 'Одеса' }, { stage: 'transfer', place: '' }],
    relocation: { when: 'з 12 тижня', family: 'yes', note: 'квартира' },
    coverage: ['housing', 'food'],
    coverageDetails: { housing: { mode: 'paid' }, food: { mode: 'allowance', limit: { amount: 10, currency: 'USD' }, per: 'day', note: 'готівкою' }, travel: { mode: 'paid' } },
    highlights: ['startNow', 'csection'],
  };

  it('показує індивідуальний допуск після КР без автоматичного відсіювання', () => {
    const program = normalizeProgram({ ...surrogacy, requirements: { ageTo: 36, csectionMax: 'individual' } });
    expect(program.requirements.csectionMax).toBe('individual');
    expect(describeProgramRequirements(program)).toContainEqual({ key: 'csection', text: 'Можна з КР' });
    expect(evaluateProgram(program, { age: 35, csections: 3 })).toEqual({
      matches: true, uncertain: false, later: null, checks: [{ key: 'age', ok: true }],
    });
    expect(evaluateProgram(program, { age: 37, csections: 0 }).matches).toBe(false);
  });

  it('нормалізація зберігає графік з умовами, переїзд, покриття й головне, а рівні вимог і етапи знімає', () => {
    const program = normalizeProgram(surrogacy);
    expect(program.name).toBe('Програма в Києві');
    // Типовий вид суми не пишеться: «final» для СМ і так за замовчуванням.
    expect(program.payKind).toBeUndefined();
    expect(program.startNow).toBe(true);
    expect(program.payments.monthly).toEqual({ amount: 900, currency: 'USD', months: 9, includes: { label: 'одяг', amount: 400, currency: 'USD' } });
    expect(program.payments.transfer).toEqual({ amount: 300, currency: 'USD', when: 'після переносу' });
    expect(program.otherPayments[0]).toEqual(expect.objectContaining({ when: 'на 20 тижні', condition: 'якщо вагітність триває' }));
    expect(program.bonuses[0]).toEqual(expect.objectContaining({ condition: 'якщо пологи кесаревим' }));
    // Рівнів вимог і етапів з місцями більше немає: перший запис їх знімає.
    expect(program.requirementMeta).toBeUndefined();
    expect(program.stages).toBeUndefined();
    expect(program.relocation).toEqual({ when: 'з 12 тижня', family: 'yes', note: 'квартира' });
    // Подробиці лише для відміченого покриття.
    expect(program.coverageDetails).toEqual({ housing: { mode: 'paid' }, food: { mode: 'allowance', limit: { amount: 10, currency: 'USD' }, per: 'day', note: 'готівкою' } });
    expect(program.highlights).toEqual(['startNow', 'csection']);
    expect(resolveProgramHighlights(program).map(item => item.key)).toEqual(['startNow']);
    // Друга нормалізація — та сама програма: збереження й повторне редагування нічого не губить.
    expect(normalizeProgram(program)).toEqual(program);
  });

  it('вкладена сума не додається, а виплати рахуються повністю', () => {
    const breakdown = programBreakdown(normalizeProgram(surrogacy));
    // 15 000 + 900 × 9 + 300 гарантовано; 500 і 1 000 — додаткові.
    expect(breakdown.total.amount).toBe(23400);
    expect(breakdown.max.amount).toBe(24900);
    expect(breakdown.reliable).toBe(true);
  });

  it('вид суми й «до …» більше не читаються: основна виплата одна', () => {
    const old = normalizeProgram({ id: 'g', type: 'ed', payKind: 'guaranteed', payments: { final: { amount: 55000, currency: 'UAH' } }, payMax: { amount: 70000, currency: 'UAH', condition: 'залежно від результату' } });
    expect(old.payKind).toBeUndefined();
    expect(old.payMax).toBeUndefined();
    expect(programBreakdown(old).guaranteed.amount).toBe(55000);
  });

  it('старий рівень вимоги більше нічого не міняє: вимога — саме значення', () => {
    const program = normalizeProgram({ id: 'r', type: 'ed', requirements: { ageTo: 30 }, requirementMeta: { age: { level: 'preferred' }, marital: { level: 'free' } } });
    expect(evaluateProgram(program, { age: 33 }).matches).toBe(false);
    expect(describeProgramRequirements(program).map(item => item.key)).toEqual(['age']);
  });

  it('головне без вибору агенції — типові ознаки; зняте все — порожньо', () => {
    const base = normalizeProgram({ ...surrogacy, highlights: undefined });
    // Вимог серед ознак немає: згорнута картка показує їх усі окремо.
    // Грошей серед ознак немає: суму несе заголовок програми.
    expect(resolveProgramHighlights(base).map(item => item.key)).toEqual(['startNow', 'family']);
    expect(resolveProgramHighlights({ ...base, highlights: [HIGHLIGHTS_NONE] })).toEqual([]);
  });

  it('місце показується з великої літери', () => {
    expect(formatProgramPlace('київ; пологи в грузії')).toBe('Київ; Пологи в грузії');
  });
});

describe('доплати рахуються просто', () => {
  const usd = amount => ({ amount, currency: 'USD' });

  it('старе «уже входить» і «за окрему процедуру» — така сама додаткова виплата, як решта', () => {
    const program = normalizeProgram({
      type: 'ed',
      payKind: 'total',
      payments: { final: usd(1500), repeat: usd(1200) },
      otherPayments: [{ label: 'Після обстеження', ...usd(500), counting: 'included' }, { label: 'Повторна пункція', ...usd(300), counting: 'separate' }],
    }, 't1');
    const breakdown = programBreakdown(program);
    expect(breakdown.bonuses.map(item => item.label)).toEqual(['Повторна донація', 'Після обстеження', 'Повторна пункція']);
    expect(breakdown.total.amount).toBe(1500);
    expect(breakdown.max.amount).toBe(3500);
    expect(programBreakdown(program, { selectedBonusKeys: ['repeat'] }).total.amount).toBe(2700);
    expect(programGuaranteedUsd(program, rates)).toBe(1500);
  });

  it('СМ: 23 000 + 600 × 8 + 300, двійня 3 000 — на вибір', () => {
    const program = normalizeProgram({
      type: 'sm',
      payments: {
        final: usd(23000),
        monthly: { ...usd(600), months: 8 },
        transfer: usd(300),
        twins: usd(3000),
      },
    }, 't4');
    const breakdown = programBreakdown(program);
    expect(breakdown.total.amount).toBe(28100);
    expect(breakdown.max.amount).toBe(31100);
    expect(breakdown.reliable).toBe(true);
    expect(breakdown.bonuses.find(line => line.key === 'monthly').subtotal.amount).toBe(4800);
    expect(programBreakdown(program, { selectedBonusKeys: ['twins'] }).total.amount).toBe(31100);
  });

  it('вибір головної суми й місце виплати більше не зберігаються', () => {
    const program = normalizeProgram({
      type: 'sm',
      featured: 'monthly',
      payments: { final: { ...usd(1), counting: 'included' }, monthly: { ...usd(2), counting: 'separate' } },
      otherPayments: [{ label: 'x', ...usd(3), counting: 'added' }],
    }, 't8');
    expect(program.featured).toBeUndefined();
    expect(program.payments.final.counting).toBeUndefined();
    expect(program.payments.monthly.counting).toBeUndefined();
    expect(program.otherPayments[0].counting).toBeUndefined();
  });
});

describe('власні вимоги агенції', () => {
  it('тримає сам текст: порожні не пише, рівня немає', () => {
    const program = normalizeProgram({
      type: 'ed',
      customRequirements: [{ text: ' Без татуювань ' }, { text: '' }, { text: 'Закордонний паспорт', level: 'preferred' }, { text: 'Не курить', level: 'required' }],
    }, 'p1');
    expect(program.customRequirements).toEqual([
      { text: 'Без татуювань' },
      { text: 'Закордонний паспорт' },
      { text: 'Не курить' },
    ]);
  });

  it('стоять у вимогах картки чіпами, а фігурні дужки лишаються текстом', () => {
    const program = normalizeProgram({ type: 'ed', customRequirements: [{ text: 'без {value}', level: 'individual' }] }, 'p1');
    expect(describeProgramRequirements(program)).toEqual([
      { key: 'custom-0', text: '{value}', variables: { value: 'без {value}' } },
    ]);
  });
});

describe('що ще дає програма — своє агенції', () => {
  it('тримає текст як є, без порожніх і повторів, не більше восьми', () => {
    const program = normalizeProgram({
      type: 'sm',
      customCoverage: [' Подарунок після пологів ', '', 'Аванс 500 $', 'Аванс 500 $', ...Array.from({ length: 10 }, (_, i) => `Пункт ${i}`)],
    }, 'p1');
    expect(program.customCoverage.slice(0, 2)).toEqual(['Подарунок після пологів', 'Аванс 500 $']);
    expect(program.customCoverage).toHaveLength(8);
    expect(isProgramPresentable(normalizeProgram({ type: 'sm', customCoverage: ['Подарунок'] }, 'p2'))).toBe(true);
  });

  it('стоїть у покритті після переліку, позначене своїм', () => {
    const coverage = describeProgramCoverage(normalizeProgram({ type: 'sm', coverage: ['housing'], customCoverage: ['Подарунок'] }, 'p1'));
    expect(coverage.all.map(item => item.label)).toEqual(['Житло', 'Подарунок']);
    expect(coverage.custom).toEqual([{ key: 'custom-0', label: 'Подарунок', custom: true }]);
  });
});

// Вимоги з реальних оголошень: «бажано кров 2, 3, 4 (+)», «АМГ від 4»,
// «Дніпро, Суми, Харків — одразу ні».
describe('група крові, АМГ і звідки не беруть', () => {
  const program = normalizeProgram({
    type: 'sm',
    requirements: { rh: '+', bloodGroups: '4,2,3', amhFrom: '4', regionsExcluded: 'Дніпро, Суми, Харків і все таке' },
    payments: { final: { amount: 20000, currency: 'USD' } },
  }, 'p1');

  it('лежать у вимогах і показуються чіпами', () => {
    expect(program.requirements).toMatchObject({ bloodGroups: '2,3,4', amhFrom: 4, regionsExcluded: 'Дніпро, Суми, Харків і все таке' });
    const chips = describeProgramRequirements(program).map(item => item.key);
    expect(chips).toEqual(expect.arrayContaining(['bloodGroups', 'amh', 'regions']));
  });

  it('усі чотири групи — це «будь-яка», тобто вимоги немає', () => {
    expect(normalizeProgram({ type: 'sm', requirements: { bloodGroups: '1,2,3,4' } }, 'p2').requirements.bloodGroups).toBeUndefined();
    expect(normalizeProgram({ type: 'sm', requirements: { bloodGroups: '7' } }, 'p2').requirements.bloodGroups).toBeUndefined();
  });

  it('міста з оголошення стають областями, незнайоме лишається текстом', () => {
    expect(listExcludedOblasts('Дніпро, Суми, Харків і все таке')).toEqual(['Дніпропетровська', 'Сумська', 'Харківська']);
    expect(listExcludedOblasts('схід')).toEqual([]);
    expect(listExcludedOblasts('Дніпро, Суми, Харків — одразу ні')).toEqual(['Дніпропетровська', 'Сумська', 'Харківська']);
  });

  it('відсіює за групою крові й областю, АМГ не рахує', () => {
    expect(evaluateProgram(program, { rh: '+', bloodGroup: '2', oblast: 'Київська' }).matches).toBe(true);
    expect(evaluateProgram(program, { rh: '+', bloodGroup: '1', oblast: 'Київська' }).matches).toBe(false);
    expect(evaluateProgram(program, { rh: '+', bloodGroup: '2', oblast: 'Харківська' }).matches).toBe(false);
    const unknown = evaluateProgram(program, { rh: '+' });
    expect(unknown).toMatchObject({ matches: true, uncertain: true });
    expect(unknown.checks.map(check => check.key)).not.toContain('amh');
  });

  it('читає групу крові й область з анкети', () => {
    const facts = extractViewerProgramFacts({ blood: '3+', region: 'Харьковская обл.' }, { abo: () => 'B', rh: () => '+' });
    expect(facts).toMatchObject({ bloodGroup: '3', oblast: 'Харківська' });
  });

  it('«переїзд із сімʼєю» в покритті переходить у блок переїзду', () => {
    const migrated = normalizeProgram({ type: 'sm', coverage: ['housing', 'family'] }, 'p3');
    expect(migrated.coverage).toEqual(['housing']);
    expect(migrated.relocation).toEqual({ family: 'yes' });
    expect(listCoverageOptions('sm').map(option => option.key)).not.toContain('family');
  });

  it('коментар вміщає до 1000 знаків', () => {
    expect(normalizeProgram({ type: 'sm', note: 'x'.repeat(1200) }, 'p4').note).toHaveLength(1000);
  });
});

describe('classifyProgramPaymentTerm', () => {
  it('розводить назви доплат за типом програми', () => {
    expect(classifyProgramPaymentTerm('Повторна пункція')).toBe('ed');
    expect(classifyProgramPaymentTerm('За кількість і якість ооцитів')).toBe('ed');
    expect(classifyProgramPaymentTerm('Повторна донація')).toBe('ed');
    expect(classifyProgramPaymentTerm('Двійня')).toBe('sm');
    expect(classifyProgramPaymentTerm('Доплата за досвід СМ')).toBe('sm');
    expect(classifyProgramPaymentTerm('Одяг')).toBe('sm');
    expect(classifyProgramPaymentTerm('За досвід')).toBeNull();
    expect(classifyProgramPaymentTerm('Після обстеження')).toBeNull();
    expect(isPaymentTermForProgramType('Повторна пункція', 'sm')).toBe(false);
    expect(isPaymentTermForProgramType('Повторна пункція', 'ed')).toBe(true);
    expect(isPaymentTermForProgramType('Доплата за повторну програму', 'sm')).toBe(true);
  });
});

describe('кому належать програми картки', () => {
  it('організації, якщо вона є, інакше батькам', () => {
    expect(resolveProgramsOwnerRole(['ip', 'ag'])).toBe('ag');
    expect(resolveProgramsOwnerRole(['ed', 'cl'])).toBe('cl');
    expect(resolveProgramsOwnerRole(['ed', 'ip'])).toBe('ip');
    expect(resolveProgramsOwnerRole(['ed', 'sm'])).toBe('');
    // `pp` — старі анкети батьків: їхні програми теж мусять доїхати до стрічки.
    expect(resolveProgramsOwnerRole(['pp'])).toBe('pp');
    expect(resolveProgramsOwnerRole(['pp', 'ag'])).toBe('ag');
    expect(hasVisibleProgramsOwnerRole({ role: 'pp', programsAt: 5 })).toBe(true);
    expect(resolveProgramsOwnerRole(undefined)).toBe('');
  });

  // Агенція, яка ще й батьки, ховає агентську анкету: програми агенції не
  // переходять до батьків, а ховаються разом з нею.
  it('сховано, коли схована саме роль-власниця', () => {
    expect(isProgramsOwnerRoleHidden(['ag', 'ip'], ['ag'])).toBe(true);
    expect(isProgramsOwnerRoleHidden(['ag', 'ip'], ['ip'])).toBe(false);
    expect(isProgramsOwnerRoleHidden(['ed', 'ip'], ['ip'])).toBe(true);
    expect(isProgramsOwnerRoleHidden(['ed', 'ag'], ['ed'])).toBe(false);
    expect(isProgramsOwnerRoleHidden(['ag', 'ip'], [])).toBe(false);
  });

  it('сховати всі ролі не можна — тоді картка лишає й програми', () => {
    expect(isProgramsOwnerRoleHidden(['ag', 'ip'], ['ag', 'ip'])).toBe(false);
    expect(isProgramsOwnerRoleHidden(['ag'], ['ag'])).toBe(false);
  });
});

describe('перерва після пологів', () => {
  const now = new Date(2026, 11, 10);
  const program = normalizeProgram({
    id: 'sm-kyiv',
    type: 'sm',
    requirements: { afterBirthMonths: '9', afterCsectionMonths: 24.4, csectionMax: '1' },
    payments: { final: { amount: 21000, currency: 'USD' } },
  });

  it('зберігає місяці цілими й лише в межах 1–36', () => {
    expect(program.requirements).toMatchObject({ afterBirthMonths: 9, afterCsectionMonths: 24 });
    const outside = normalizeProgram({ id: 'x', type: 'sm', requirements: { afterBirthMonths: 0, afterCsectionMonths: 40 } });
    expect(outside.requirements.afterBirthMonths).toBeUndefined();
    expect(outside.requirements.afterCsectionMonths).toBeUndefined();
    expect(describeProgramRequirements(program)).toContainEqual({
      key: 'recovery',
      text: 'після пологів від {birth} міс., після КР від {csection} міс.',
      variables: { birth: 9, csection: 24 },
    });
  });

  it('після КР ще рано — підходить, але пізніше, з датою й залишком місяців', () => {
    const result = evaluateProgram(program, { csections: 1, births: 1, lastDelivery: '15.05.2025' }, { now });
    expect(result.matches).toBe(true);
    expect(result.later).toMatchObject({ monthsLeft: 6, required: 24, reason: 'csection' });
    expect(result.later.availableFrom).toEqual(new Date(2027, 4, 15));
  });

  it('після звичайних пологів рахує свою перерву, а минула — підходить', () => {
    expect(evaluateProgram(program, { csections: 0, births: 1, lastDelivery: '2026-06-01' }, { now }).later)
      .toMatchObject({ monthsLeft: 3, required: 9, reason: 'birth' });
    const passed = evaluateProgram(program, { csections: 0, births: 2, lastDelivery: '01.01.2026' }, { now });
    expect(passed.later).toBeNull();
    expect(passed.checks).toContainEqual({ key: 'recovery', ok: true });
  });

  it('без дати пологів просить її, а без пологів чекати нема чого', () => {
    expect(evaluateProgram(program, { csections: 0, births: 1 }, { now })).toMatchObject({
      matches: true, uncertain: true, later: null,
    });
    expect(evaluateProgram(program, { csections: 0, births: 0 }, { now }).uncertain).toBe(false);
  });

  it('невідома кількість КР: «рано» лише за перервою після будь-яких пологів', () => {
    const early = evaluateProgram(program, { births: 1, lastDelivery: '2026-06-01' }, { now });
    expect(early.later).toMatchObject({ monthsLeft: 3, reason: 'birth' });
    const unclear = evaluateProgram(program, { births: 1, lastDelivery: '01.01.2026' }, { now });
    expect(unclear.later).toBeNull();
    expect(unclear.checks).toContainEqual({ key: 'recovery', ok: null, missing: 'csection' });
  });

  it('програма з самою лише перервою — не чернетка, її видно', () => {
    const only = normalizeProgram({ id: 'z', type: 'sm', requirements: { afterBirthMonths: 6 } });
    expect(isProgramPresentable(only)).toBe(true);
  });

  it('ще рано, а віку немає — це «може підходити», а не «підійде пізніше»', () => {
    const withAge = normalizeProgram({ id: 'a', type: 'sm', requirements: { ageTo: 33, afterBirthMonths: 9 }, payments: { final: { amount: 1, currency: 'USD' } } });
    const lastMonth = new Date();
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    const lastDelivery = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}`;
    const summary = summarizeCardPrograms({ programs: { a: withAge } }, { viewerType: 'sm', facts: { csections: 0, births: 1, lastDelivery } });
    expect(summary).toMatchObject({ matched: 0, later: 0, uncertain: 1 });
  });

  it('перерва лише після КР не стосується кандидатки без КР', () => {
    const onlyCsection = normalizeProgram({ id: 'y', type: 'sm', requirements: { afterCsectionMonths: 24 } });
    expect(evaluateProgram(onlyCsection, { csections: 0, births: 1, lastDelivery: '2026-11-01' }, { now }).later).toBeNull();
  });

  it('у стрічці рахується окремо від тих, що підходять уже', () => {
    const card = { programs: { 'sm-kyiv': program } };
    const lastMonth = new Date();
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    const lastDelivery = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}`;
    const summary = summarizeCardPrograms(card, { viewerType: 'sm', facts: { csections: 1, births: 1, lastDelivery } });
    expect(summary).toMatchObject({ matched: 0, later: 1, uncertain: 0 });
  });
});
