const test = require('node:test');
const assert = require('node:assert/strict');
const { planInspectorNotesMigration, chunkPatchByCard, mergeTexts } = require('./inspectorNotesMigration.cjs');

const UID = 'inspector';

test('переносить нотатку з датою і знімає стару', () => {
  const { patch, report } = planInspectorNotesMigration({
    inspectorUid: UID,
    legacy: { AA1: { text: ' аналіз ', updatedAt: 5 } },
    existing: {},
  });
  assert.deepEqual(patch, {
    'multiData/inspectorNotes/AA1': { text: 'аналіз', updatedAt: 5 },
    'multiData/comments/inspector/AA1': null,
  });
  assert.equal(report.moved, 1);
});

test('зливає зі вже записаною: старе першим, без повторів', () => {
  const { patch, report } = planInspectorNotesMigration({
    inspectorUid: UID,
    legacy: { AA1: { text: 'старе', updatedAt: 5 }, AA2: { text: 'те саме', updatedAt: 1 } },
    existing: { AA1: { text: 'нове', updatedAt: 9 }, AA2: { text: 'те саме\n\nще', updatedAt: 2 } },
  });
  assert.deepEqual(patch['multiData/inspectorNotes/AA1'], { text: 'старе\n\nнове', updatedAt: 9 });
  assert.equal(patch['multiData/inspectorNotes/AA2'], undefined);
  assert.equal(patch['multiData/comments/inspector/AA2'], null);
  assert.equal(report.merged, 1);
  assert.equal(report.alreadyThere, 1);
});

test('порожню стару нотатку лише знімає; задовгу не чіпає', () => {
  const { patch, report } = planInspectorNotesMigration({
    inspectorUid: UID,
    legacy: { E: { text: '  ', updatedAt: 1 }, L: { text: 'x'.repeat(50001), updatedAt: 1 } },
  });
  assert.deepEqual(patch, { 'multiData/comments/inspector/E': null });
  assert.deepEqual(report.tooLong, ['L']);
});

test('повторний запуск нічого не переносить', () => {
  const { patch } = planInspectorNotesMigration({ inspectorUid: UID, legacy: null, existing: { AA1: { text: 'a', updatedAt: 1 } } });
  assert.deepEqual(patch, {});
});

test('шляхи однієї картки — в одній партії', () => {
  const { patch } = planInspectorNotesMigration({
    inspectorUid: UID,
    legacy: Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`C${i}`, { text: `t${i}`, updatedAt: 1 }])),
  });
  const chunks = chunkPatchByCard(patch, 2);
  assert.equal(chunks.length, 3);
  chunks.forEach(chunk => {
    const cards = new Set(Object.keys(chunk).map(key => key.split('/').pop()));
    cards.forEach(card => {
      assert.ok(`multiData/comments/inspector/${card}` in chunk);
      assert.ok(`multiData/inspectorNotes/${card}` in chunk);
    });
  });
});

test('mergeTexts поглинає вкладене', () => {
  assert.equal(mergeTexts('abc', 'b'), 'abc');
  assert.equal(mergeTexts('b', 'abc'), 'abc');
  assert.equal(mergeTexts('', 'x'), 'x');
});
