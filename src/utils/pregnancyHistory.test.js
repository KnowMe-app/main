import {
  SYNTHETIC_PREGNANCY_HISTORY,
  buildTimelineRows,
  describePregnancyHistory,
  isPregnancyHistoryEmpty,
  normalizePregnancyHistory,
  parseAt,
  planPregnancyHistoryTransfer,
  pregnancyHistoryToEditorText,
  pregnancyHistoryPath,
  summarizePregnancyHistory,
  validatePregnancyHistoryInput,
} from './pregnancyHistory';

describe('pregnancyHistory', () => {
  it('stores the history under one key next to inspector notes', () => {
    expect(pregnancyHistoryPath('card1')).toBe('multiData/pregnancyHistory/card1');
  });

  it('parses full, month, year and approximate dates', () => {
    expect(parseAt('2025-06-05')).toMatchObject({ sortKey: 20250605, text: '05.06.2025', approx: false });
    expect(parseAt('2025-06')).toMatchObject({ sortKey: 20250600, text: '06.2025' });
    expect(parseAt('~2023')).toMatchObject({ sortKey: 20230000, text: '≈2023', approx: true });
    expect(parseAt('червень')).toBeNull();
    expect(parseAt('')).toBeNull();
  });

  it('treats missing or broken data as an empty history', () => {
    expect(isPregnancyHistoryEmpty(normalizePregnancyHistory(null))).toBe(true);
    expect(isPregnancyHistoryEmpty(normalizePregnancyHistory('текст'))).toBe(true);
    expect(isPregnancyHistoryEmpty(normalizePregnancyHistory({ cycles: { c1: 'x' } }))).toBe(true);
  });

  it('orders cycles by start and events chronologically, keeping undated events in place', () => {
    const history = normalizePregnancyHistory({
      cycles: {
        b: { kind: 'surrogacy', events: { e1: { type: 'delivery', at: '2025-06' }, e0: { type: 'transfer', at: '2024-09', outcome: 'pregnancy' }, e2: { type: 'complication', label: 'без дати' } } },
        a: { kind: 'own', events: { e1: { type: 'delivery', at: '2003' } } },
        z: { kind: 'other', events: { e1: { type: 'loss', kind: 'ectopic' } } },
      },
    });
    expect(history.cycles.map(cycle => cycle.key)).toEqual(['a', 'b', 'z']);
    expect(history.cycles[1].events.map(event => event.key)).toEqual(['e0', 'e1', 'e2']);
  });

  it('places undated cycles by their position in the record, not at the end', () => {
    const cycle = at => ({ kind: 'surrogacy', events: { e1: { type: 'delivery', ...(at && { at }) } } });
    const order = cycles => normalizePregnancyHistory({ cycles }).cycles.map(item => item.key);
    expect(order({ c1: cycle('2015'), c2: cycle(), c3: cycle(), c4: cycle('2022'), c5: cycle(), c6: cycle('2025') }))
      .toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
    expect(order({ c1: cycle(), c2: cycle(), c3: cycle('2022'), c4: cycle('2019') })).toEqual(['c1', 'c2', 'c4', 'c3']);
    expect(order({ c1: cycle(), c2: cycle() })).toEqual(['c1', 'c2']);
  });

  it('shows no pause next to an undated cycle', () => {
    const cycle = at => ({ kind: 'surrogacy', events: { e1: { type: 'delivery', ...(at && { at }) } } });
    const types = cycles => buildTimelineRows(normalizePregnancyHistory({ cycles })).map(row => row.type);
    expect(types({ c1: cycle('2015'), c2: cycle('2022') })).toEqual(['cycle', 'pause', 'cycle']);
    expect(types({ c1: cycle('2015'), c2: cycle(), c3: cycle('2022') })).toEqual(['cycle', 'cycle', 'cycle']);
  });

  it('marks the pregnant phase from a successful transfer to the delivery', () => {
    const [cycle] = normalizePregnancyHistory({
      cycles: {
        c: {
          kind: 'surrogacy',
          events: {
            e1: { type: 'transfer', at: '2021-01', outcome: 'negative' },
            e2: { type: 'transfer', at: '2021-03', outcome: 'pregnancy' },
            e3: { type: 'complication', at: '2021-05' },
            e4: { type: 'delivery', at: '2021-12' },
          },
        },
      },
    }).cycles;
    expect(cycle.events.map(event => event.phase)).toEqual(['prep', 'pregnant', 'pregnant', 'pregnant']);
    expect(cycle.outcome).toBe('birth');
  });

  it('starts a new attempt after a loss instead of continuing the lost pregnancy', () => {
    const [cycle] = normalizePregnancyHistory({
      cycles: {
        c: {
          kind: 'surrogacy',
          events: {
            e1: { type: 'transfer', at: '2021-03', outcome: 'pregnancy' },
            e2: { type: 'loss', at: '2021-05', kind: 'missed' },
            e3: { type: 'transfer', at: '2021-09', outcome: 'negative' },
          },
        },
      },
    }).cycles;
    expect(cycle.events.map(event => event.phase)).toEqual(['pregnant', 'pregnant', 'prep']);
    expect(cycle.events.map(event => event.phaseAfter)).toEqual(['pregnant', 'prep', 'prep']);
  });

  it('distinguishes ongoing, lost and never-pregnant cycles', () => {
    const { cycles } = normalizePregnancyHistory({
      cycles: {
        c1: { kind: 'surrogacy', events: { e1: { type: 'transfer', at: '2020-01', outcome: 'negative' } } },
        c2: { kind: 'surrogacy', events: { e1: { type: 'transfer', at: '2021-01', outcome: 'pregnancy' }, e2: { type: 'loss', at: '2021-03', kind: 'missed' } } },
        c3: { kind: 'surrogacy', events: { e1: { type: 'delivery', at: '2022-02', outcome: 'neonatalDeath', weight: '680' } } },
        c4: { kind: 'surrogacy', status: 'ongoing', events: { e1: { type: 'transfer', at: '2026-04', outcome: 'pregnancy' } } },
      },
    });
    expect(cycles.map(cycle => cycle.outcome)).toEqual(['noPregnancy', 'loss', 'loss', 'ongoingPregnant']);
  });

  it('does not read a donation cycle as a failed pregnancy', () => {
    const outcomeOf = cycle => normalizePregnancyHistory({ cycles: { c1: cycle } }).cycles[0].outcome;
    const stimulation = { e1: { type: 'stimulation', at: '2024-01' } };
    expect(outcomeOf({ kind: 'donation', events: stimulation })).toBe('donation');
    expect(outcomeOf({ kind: 'donation', status: 'ongoing', events: stimulation })).toBe('ongoing');
    expect(outcomeOf({ kind: 'surrogacy', events: stimulation })).toBe('noPregnancy');
  });

  it('inserts a pause row with years only for a long gap', () => {
    const rows = buildTimelineRows(normalizePregnancyHistory(SYNTHETIC_PREGNANCY_HISTORY));
    const pauses = rows.filter(row => row.type === 'pause');
    expect(pauses.map(row => [row.fromYear, row.toYear])).toEqual([[2008, 2013], [2013, 2019], [2021, 2025]]);
    expect(rows.filter(row => row.type === 'cycle')).toHaveLength(5);
  });

  it('summarizes births, transfers, losses and complications', () => {
    const summary = summarizePregnancyHistory(normalizePregnancyHistory(SYNTHETIC_PREGNANCY_HISTORY));
    expect(summary).toMatchObject({
      surrogacyBirths: 1,
      ownBirths: 2,
      transfers: 6,
      successfulTransfers: 3,
      failedTransfers: 3,
      cancelledTransfers: 1,
      losses: 1,
      complications: 3,
      surrogacyPrograms: 3,
    });
    expect(summary.ongoing.key).toBe('c05');
  });

  describe('validatePregnancyHistoryInput', () => {
    it('accepts the synthetic example and stamps updatedAt', () => {
      const result = validatePregnancyHistoryInput(JSON.stringify(SYNTHETIC_PREGNANCY_HISTORY), 123);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.value.updatedAt).toBe(123);
      expect(result.value.cycles).toEqual(SYNTHETIC_PREGNANCY_HISTORY.cycles);
    });

    it('rejects what the database rules reject', () => {
      expect(validatePregnancyHistoryInput('{oops').errors[0]).toMatch(/^Це не JSON/);
      expect(validatePregnancyHistoryInput('[]').errors).toEqual(['Очікується обʼєкт { … }.']);
      const { value, errors } = validatePregnancyHistoryInput(JSON.stringify({
        name: 'x',
        source: 'a'.repeat(501),
        cycles: {
          'c.1': { kind: 'own', events: { e01: { type: 'birth' } } },
          c02: { kind: 'surrogacy', events: {} },
        },
        verify: { v01: '' },
      }));
      expect(value).toBeNull();
      expect(errors).toEqual(expect.arrayContaining([
        expect.stringContaining('«name»'),
        'source — рядок до 500 знаків.',
        expect.stringContaining('cycles.c.1: ключ'),
        expect.stringContaining('cycles.c.1.events.e01.type'),
        'cycles.c02.events — обʼєкт з хоча б однією подією.',
        'verify.v01: непорожній рядок до 2000 знаків.',
      ]));
      expect(validatePregnancyHistoryInput('{"cycles":{}}').errors).toEqual([
        'cycles — обʼєкт з хоча б одним циклом ({ "c01": { … } }).',
      ]);
    });

    it('warns, without blocking, about fields and dates the timeline cannot show', () => {
      const { value, warnings } = validatePregnancyHistoryInput(JSON.stringify({
        cycles: { c01: { kind: 'own', clinik: 'A', events: { e01: { type: 'delivery', at: '05.2010', weigth: '3000' } } } },
      }));
      expect(value).not.toBeNull();
      expect(warnings).toEqual([
        'cycles.c01.clinik: лінія це поле не показує.',
        'cycles.c01.events.e01.weigth: лінія це поле не показує.',
        'cycles.c01.events.e01.at: «05.2010» — не YYYY-MM-DD, YYYY-MM чи YYYY (з ~ для оцінки).',
      ]);
    });
  });

  it('rejects numeric keys that the database would turn into arrays', () => {
    const { value, errors } = validatePregnancyHistoryInput(JSON.stringify({
      cycles: { 0: { kind: 'own', events: { 1: { type: 'delivery' } } } },
      verify: { 0: 'x' },
    }));
    expect(value).toBeNull();
    expect(errors).toEqual([
      expect.stringMatching(/^cycles\.0: .*лише числом/),
      expect.stringMatching(/^cycles\.0\.events\.1: .*лише числом/),
      expect.stringMatching(/^verify\.0: .*лише числом/),
    ]);
  });

  it('reopens arrays returned by the database as objects the editor accepts', () => {
    const fromDatabase = {
      updatedAt: 1,
      cycles: [{ kind: 'own', events: [null, { type: 'delivery', at: '2010' }] }],
      verify: ['перевірити'],
    };
    const text = pregnancyHistoryToEditorText(fromDatabase);
    expect(JSON.parse(text)).toEqual({
      updatedAt: 1,
      cycles: { 0: { kind: 'own', events: { 1: { type: 'delivery', at: '2010' } } } },
      verify: { 0: 'перевірити' },
    });
    expect(pregnancyHistoryToEditorText(null)).toBe('');
  });
});

describe('перенос історії вагітностей з дубля', () => {
  const cycle = (title, at) => ({ kind: 'surrogacy', title, events: { e01: { type: 'transfer', at } } });
  const plan = (source, target) => planPregnancyHistoryTransfer({ sourceCardId: 'dup', targetCardId: 'main', source, target });
  const DUP = pregnancyHistoryPath('dup');
  const MAIN = pregnancyHistoryPath('main');

  it('на порожню картку переїжджає вся й знімається з дубля', () => {
    const { patch, moved } = plan({ updatedAt: 5, source: 'нотатка', cycles: { c01: cycle('А', '2024') }, verify: { v01: 'дата?' } }, null);
    expect(moved).toBe(2);
    expect(patch).toEqual({
      [MAIN]: { updatedAt: 5, source: 'нотатка', cycles: { c01: cycle('А', '2024') }, verify: { v01: 'дата?' } },
      [DUP]: null,
    });
  });

  it('цикли отримувача лишаються під своїми ключами, чужі додаються під вільними', () => {
    const { patch, moved } = plan(
      { updatedAt: 9, cycles: { c01: cycle('Б', '2025'), c02: cycle('А', '2024') }, verify: { v01: 'нове' } },
      { updatedAt: 5, source: 'своє', cycles: { c01: cycle('А', '2024'), c03: cycle('В', '2023') }, verify: { v01: 'старе' } },
    );
    expect(moved).toBe(2);
    expect(patch[MAIN]).toEqual({
      updatedAt: 9,
      source: 'своє',
      cycles: { c01: cycle('А', '2024'), c02: cycle('Б', '2025'), c03: cycle('В', '2023') },
      verify: { v01: 'старе', v02: 'нове' },
    });
    expect(patch[DUP]).toBeNull();
  });

  it('те саме з іншим порядком полів чи масивом замість обʼєкта — не дублюється', () => {
    const { patch, moved } = plan(
      { updatedAt: 9, cycles: [{ title: 'А', events: [{ at: '2024', type: 'transfer' }], kind: 'own' }] },
      { updatedAt: 5, cycles: { c01: { kind: 'own', title: 'А', events: { 0: { type: 'transfer', at: '2024' } } } } },
    );
    expect(moved).toBe(0);
    expect(patch).toEqual({ [DUP]: null });
  });

  it('немає історії або та сама картка — нічого не пише', () => {
    expect(plan(null, { cycles: { c01: cycle('А', '2024') } })).toEqual({ patch: {}, moved: 0 });
    expect(planPregnancyHistoryTransfer({ sourceCardId: 'x', targetCardId: 'x', source: { cycles: {} } }).patch).toEqual({});
  });

  it('опис для таблиці: цикл, кількість подій, скільки перевірити', () => {
    expect(describePregnancyHistory({ cycles: { c01: cycle('А', '2024'), c02: { kind: 'own', events: {} } }, verify: { v01: 'x' } }))
      .toEqual(['А · подій: 1', 'c02 · подій: 0', 'Перевірити: 1']);
    expect(describePregnancyHistory(null)).toEqual([]);
  });
});
