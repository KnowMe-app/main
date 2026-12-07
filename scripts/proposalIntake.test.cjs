const test = require('node:test');
const assert = require('node:assert/strict');
const { orderTelegram, missingValues, extendOverlayChanges, mergeProposed } = require('./proposalIntake.cjs');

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
  }, { telegram: 'УК СМ Оля' });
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
