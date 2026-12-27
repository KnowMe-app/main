const test = require('node:test');
const assert = require('node:assert/strict');
const { capTelegramLinks, mergeFreshChanges, orderTelegram, missingValues, extendOverlayChanges, mergeProposed, proposedFromHistory } = require('./proposalIntake.cjs');

test('telegram: лінки першими, tg://user → idN, без дублів', () => {
  assert.deepEqual(
    orderTelegram(['tg://user?id=5103869132', 'Оля', 'https://t.me/c/1/2', 'id5103869132', 'https://t.me/c/1/3']),
    ['https://t.me/c/1/2', 'https://t.me/c/1/3', 'id5103869132', 'Оля'],
  );
});

test('missingValues — лише те, чого ще немає', () => {
  assert.deepEqual(missingValues(['a', 'b', 'c'], ['a'], 'c'), ['b']);
});

test('допис у наявний оверлей не повертає розібране адміном поле', () => {
  const current = { telegram: { added: ['id5'] }, ownKids: { added: ['2'] } };
  const { changes, added, skipped } = extendOverlayChanges(current, {
    telegram: ['https://t.me/c/1/2', 'id5'],
    blood: ['+'],
  }, { telegram: 'УК СМ Оля' }, { blood: ['+'] });
  assert.deepEqual(changes.telegram.added, ['https://t.me/c/1/2', 'id5']);
  assert.equal(changes.blood, undefined);
  assert.deepEqual(changes.ownKids, current.ownKids);
  assert.deepEqual(added, { telegram: 1 });
  assert.deepEqual(skipped, ['blood']);
});

test('відхилене адміном окреме значення не повертається', () => {
  const current = { phone: { added: ['222'] } };
  const { changes, added, proposed } = extendOverlayChanges(current, { phone: ['111', '222', '333'] }, {}, { phone: ['111', '222'] });
  assert.deepEqual(changes.phone.added, ['222', '333']);
  assert.deepEqual(added, { phone: 1 });
  assert.deepEqual(mergeProposed({ phone: ['111', '222'] }, proposed), { phone: ['111', '222', '333'] });
});

test('скалярна заміна лишається, нове значення звітується як pending', () => {
  const current = { city: { from: 'Kyiv', to: 'Lviv' } };
  const { changes, added, pending } = extendOverlayChanges(current, { city: 'Odesa' }, { city: 'Kyiv' });
  assert.deepEqual(changes.city, current.city);
  assert.deepEqual(added, {});
  assert.deepEqual(pending, ['city']);
});

test('нове поле з нової партії додається, навіть якщо його немає в оверлеї', () => {
  const current = { telegram: { added: ['id5'] } };
  const { changes, fresh, skipped } = extendOverlayChanges(current, {
    city: 'Київ', region: 'Київська', ownKids: '2',
  }, { ownKids: '2' }, { region: ['Київська'] });
  assert.deepEqual(fresh, { city: ['Київ'] });
  assert.deepEqual(skipped, ['region', 'ownKids']);
  assert.equal(changes.city, undefined);
});

test('proposedFromHistory — лише значення інспектора', () => {
  assert.deepEqual(proposedFromHistory({
    a: { actorUid: 'i', fieldName: 'telegram', change: { added: ['id1', 'L'] } },
    b: { editorUserId: 'i', fieldName: 'birth', change: { from: 'x', to: '1990-01-01' } },
    c: { actorUid: 'admin', fieldName: 'city', change: { added: ['Київ'] } },
  }, 'i'), { telegram: ['id1', 'L'], birth: ['1990-01-01'] });
});

test('нове поле в наявному оверлеї зберігає свою базу originalValues', () => {
  const changes = { telegram: { added: ['id5'] } };
  const built = {
    changes: { city: { added: ['Київ'] } },
    originalValues: { city: { present: false } },
  };
  const { originalValues, added } = mergeFreshChanges(changes, { telegram: { present: true, value: 'Оля' } }, built, { city: ['Київ'] });
  assert.deepEqual(changes.city, { added: ['Київ'] });
  assert.deepEqual(originalValues, { telegram: { present: true, value: 'Оля' }, city: { present: false } });
  assert.deepEqual(added, { city: 1 });
});

const links = (from, count) => Array.from({ length: count }, (_, index) => `https://t.me/c/1/${from + index}`);

test('capTelegramLinks — не більше 10 лінків, решта значень без ліміту', () => {
  const { values, dropped } = capTelegramLinks([...links(100, 3), 'id5', '@nick'], links(1, 8));
  assert.deepEqual(values, [...links(100, 2), 'id5', '@nick']);
  assert.equal(dropped, 1);
  assert.deepEqual(capTelegramLinks([...links(100, 2), 'id5'], links(1, 12)), { values: ['id5'], dropped: 2 });
  assert.deepEqual(capTelegramLinks(links(1, 2), links(1, 12)).dropped, 0);
});

test('extendOverlayChanges рахує лінки картки й оверлея разом', () => {
  const current = { telegram: { added: links(1, 4) } };
  const { changes, added, linksDropped } = extendOverlayChanges(current, { telegram: [...links(50, 3), 'id7'] }, { telegram: links(20, 5) });
  assert.equal(added.telegram, 2);
  assert.equal(linksDropped, 2);
  assert.equal(changes.telegram.added.filter(value => value.includes('t.me/c/')).length, 5);
  const fresh = extendOverlayChanges({}, { telegram: links(50, 3) }, { telegram: links(20, 10) });
  assert.deepEqual(fresh.fresh, {});
  assert.deepEqual(fresh.skipped, []);
  assert.equal(fresh.linksDropped, 3);
});

test('план: службові та вигадані ключі зупиняють запуск, поля анкети — ні', () => {
  const { planFieldProblems } = require('./proposalIntake.cjs');
  const owners = { name: 'matchingCards', blood: 'profileDetails', telegram: 'profileContacts', lastCycle: 'profileWorkflow', lastAction: 'profileWorkflow', lastLogin: 'profileTechnical', photos: 'profileDetails' };
  const ownerOf = field => owners[field] || null;
  assert.deepEqual(planFieldProblems([
    { key: 'a', changes: { name: 'Оля', blood: '2+', telegram: ['x'], lastCycle: '2026-01-01', userRole: 'sm' } },
  ], ownerOf), []);
  assert.deepEqual(planFieldProblems([
    { key: 'b', changes: { publish: true, getInTouch: '2026-01-01', lastLogin: 'x', lastAction: 'x', photos: [], myComment: 't', foo: 1 } },
  ], ownerOf).map(({ field }) => field), ['publish', 'getInTouch', 'lastLogin', 'lastAction', 'photos', 'myComment', 'foo']);
});

test('нотатка: вже записане джерело (лінк + поле) і повтор «- …» не дублюються', () => {
  const { freshNoteText } = require('./proposalIntake.cjs');
  const previous = [
    '01.02.2025 | https://t.me/c/1/10 | birth | «мені 30»',
    '[чернетка-аналіз 01.02.2025, batch_001]',
    '- Хоче програму СМ.',
  ].join('\n');
  const note = [
    '01.02.2025 | https://t.me/c/1/10 | birth | «мені 30»',
    '05.03.2025 | https://t.me/c/1/10 | city | «я з Полтави»',
    '06.03.2025 | https://t.me/c/1/44 | weight | «зараз 64 кг»',
    '[чернетка-аналіз 09.12.2026, batch_002]',
    '- Хоче програму СМ.',
    '- Вага змінилась: 64 кг на 06.03.2025.',
  ].join('\n');
  assert.equal(freshNoteText(previous, note), [
    '05.03.2025 | https://t.me/c/1/10 | city | «я з Полтави»',
    '06.03.2025 | https://t.me/c/1/44 | weight | «зараз 64 кг»',
    '[чернетка-аналіз 09.12.2026, batch_002]',
    '- Вага змінилась: 64 кг на 06.03.2025.',
  ].join('\n'));
  assert.equal(freshNoteText(previous, '01.02.2025 | https://t.me/c/1/10 | birth | «мені 30»\n[чернетка-аналіз 09.12.2026, batch_002]\n- Хоче програму СМ.'), '');
  assert.equal(freshNoteText('', 'новий текст'), 'новий текст');
});

test('нотатка: рядок репродуктивної події з атрибутами й суфіксом #2 — окреме джерело', () => {
  const { freshNoteText } = require('./proposalIntake.cjs');
  const previous = '10.05.2024 | https://t.me/c/1/70 | transfer | «два невдалих переноси» | at=2022; attempt=1; outcome=negative';
  const note = [
    '10.05.2024 | https://t.me/c/1/70 | transfer | «два невдалих переноси» | at=2022; attempt=1; outcome=negative',
    '10.05.2024 | https://t.me/c/1/70 | transfer#2 | «два невдалих переноси» | at=2022; attempt=2; outcome=negative',
    '12.05.2024 | https://t.me/c/1/75 | complication | «пологи без ускладнень» | none',
  ].join('\n');
  assert.equal(freshNoteText(previous, note), note.split('\n').slice(1).join('\n'));
});

test('applyNoteEdits rewrites or drops exact lines of the inspector note and refuses ambiguity', () => {
  const { applyNoteEdits } = require('./proposalIntake.cjs');
  const note = [
    '[чернетка-аналіз 01.12.2026, batch_001]',
    '- Ймовірно, СМ — перевірити.',
    '01.02.2025 | https://t.me/c/1/10 | userRole | «я сурмама»',
    '',
    '',
    '- Дубль.',
  ].join('\n');
  assert.equal(applyNoteEdits(note, [
    { from: '- Ймовірно, СМ — перевірити.', to: '' },
    { from: '- Дубль.', to: '- Один рядок.' },
  ]), [
    '[чернетка-аналіз 01.12.2026, batch_001]',
    '01.02.2025 | https://t.me/c/1/10 | userRole | «я сурмама»',
    '',
    '- Один рядок.',
  ].join('\n'));
  assert.equal(applyNoteEdits(note, undefined), note.replace(/\n{3,}/g, '\n\n'));
  assert.throws(() => applyNoteEdits(note, [{ from: '- Немає такого.', to: '' }]), /not found/);
  assert.throws(() => applyNoteEdits('- a\n- a', [{ from: '- a', to: '' }]), /repeats/);
});

test('appendNote знімає нотатку інспектора, коли правки прибрали всі рядки', async () => {
  const { appendNote, inspectorNotePath } = require('./proposalIntake.cjs');
  const store = { [inspectorNotePath('AA1')]: { text: '- застаріле', updatedAt: 1 } };
  const calls = [];
  const adminDbModule = {
    ref: (db, key) => key,
    get: async key => ({ val: () => store[key] ?? null }),
    set: async (key, value) => { calls.push(['set', key, value]); store[key] = value; },
    remove: async key => { calls.push(['remove', key]); delete store[key]; },
  };
  const result = await appendNote({ db: null, adminDbModule }, 'AA1', '', [{ from: '- застаріле', to: '' }]);
  assert.equal(result, 'removed');
  assert.deepEqual(calls, [['remove', 'multiData/inspectorNotes/AA1']]);
});

test('мітка історії: репродуктивні ключі нотатки й поля, інше — без ключів', () => {
  const { queueKeysOfItem, needsQueueMark } = require('./proposalIntake.cjs');
  const note = [
    '24.12.2026 | https://t.me/c/1/2 | transfer#2 | «перенос» | at=2026-12-24',
    '24.12.2026 | https://t.me/c/1/3 | city | «Рівне»',
    '- рядок аналізу',
  ].join('\n');
  assert.deepEqual(queueKeysOfItem({ note, changes: { lastDelivery: ['2027-01-07'], city: ['Рівне'] } }), ['transfer', 'lastDelivery']);
  assert.equal(needsQueueMark({ note: 'appended' }), true);
  assert.equal(needsQueueMark({ note: 'present', added: { telegram: 1 } }), false);
  assert.equal(needsQueueMark({ note: 'none', added: { lastDelivery: 1 } }), true);
  assert.equal(needsQueueMark({ note: 'none', action: 'card-has-all' }), false);
});

test('мітки за журналом партії — лише картки, де щось додалося', () => {
  const { marksFromLog, marksFromNotes } = require('./pregnancyHistoryQueue.cjs');
  assert.deepEqual(marksFromLog({
    id1: { cardId: 'A', note: 'appended', at: 10, historyKeys: 'loss' },
    id2: { cardId: 'B', note: 'present', added: { telegram: 1 }, at: 10 },
    id3: { cardId: 'C', note: 'present', added: { ownKids: 1 }, at: 10 },
    id4: { cardId: 'D' },
  }, { since: 5 }), [{ cardId: 'A', keys: 'loss', updatedAt: 10 }, { cardId: 'C', keys: '', updatedAt: 10 }]);
  assert.deepEqual(marksFromNotes({ A: { text: '- x', updatedAt: 9 }, B: { text: '- y', updatedAt: 3 } }, 5), [{ cardId: 'A', keys: '', updatedAt: 9 }]);
});
