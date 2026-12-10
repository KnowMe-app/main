const test = require('node:test');
const assert = require('node:assert/strict');
const { planProblems } = require('./programImport.cjs');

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
