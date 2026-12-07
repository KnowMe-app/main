const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeFreshChanges, orderTelegram, missingValues, extendOverlayChanges, mergeProposed, proposedFromHistory } = require('./proposalIntake.cjs');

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
