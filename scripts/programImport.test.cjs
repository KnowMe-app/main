const test = require('node:test');
const assert = require('node:assert/strict');
const { planProblems, moveContactPhoneLast } = require('./programImport.cjs');

test('план імпорту програм: правильний пункт без помилок', () => {
  assert.deepEqual(planProblems([{ cardId: 'AA1', programs: [{ id: 'sm-ukraine', type: 'sm' }] }]), []);
});

test('план імпорту програм: ловить помилки до запису', () => {
  assert.deepEqual(planProblems({}), ['план має бути масивом']);
  const problems = planProblems([
    { programs: [] },
    { cardId: 'AA1', programs: [{ id: 'sm ukraine', type: 'sm' }, { id: 'p1', type: 'xx' }, { id: 'p1', type: 'ed' }] },
  ]);
  assert.ok(problems.some(item => item.includes('немає cardId')));
  assert.ok(problems.some(item => item.includes('немає programs')));
  assert.ok(problems.some(item => item.includes('латиницею')));
  assert.ok(problems.some(item => item.includes('type sm або ed')));
  assert.ok(problems.some(item => item.includes('повтор id p1')));
});

test('телефон з оголошення переїжджає в кінець масиву', () => {
  assert.deepEqual(moveContactPhoneLast(['380501112233', '380635933793', '380671112233'], '0635933793'),
    { found: true, changed: true, value: ['380501112233', '380671112233', '380635933793'] });
  assert.deepEqual(moveContactPhoneLast(['380501112233', '380635933793'], '+38 063 593 37 93'),
    { found: true, changed: false, value: ['380501112233', '380635933793'] });
  assert.deepEqual(moveContactPhoneLast(['380635933793', '380501112233', '+380635933793'], '0635933793'),
    { found: true, changed: true, value: ['380501112233', '+380635933793'] });
  assert.deepEqual(moveContactPhoneLast('380635933793', '0635933793'),
    { found: true, changed: false, value: '380635933793' });
  assert.deepEqual(moveContactPhoneLast(['380501112233'], '0635933793'),
    { found: false, changed: false, value: ['380501112233'] });
});
