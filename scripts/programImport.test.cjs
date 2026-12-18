const test = require('node:test');
const assert = require('node:assert/strict');
const { planProblems, moveContactPhoneLast, recordFormGaps, findProgramDuplicates } = require('./programImport.cjs');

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

test('нетипові вимоги рахуються, а на порозі пропонується зміна форми', () => {
  const gap = { key: 'transfer-tiers', title: 'Ступінчасті виплати за перенос', example: '300/400/500 $' };
  let { ledger, ready } = recordFormGaps({}, [{ cardId: 'A1', gaps: [gap, gap] }], '2026-12-10');
  assert.equal(ledger.gaps['transfer-tiers'].count, 1);
  assert.deepEqual(ready, []);
  ({ ledger, ready } = recordFormGaps(ledger, [{ cardId: 'A2', gaps: [gap] }, { cardId: 'A3', gaps: [{ ...gap, example: '200/300 €' }] }], '2026-12-11'));
  assert.equal(ledger.gaps['transfer-tiers'].count, 3);
  assert.deepEqual(ledger.gaps['transfer-tiers'].cards, ['A1', 'A2', 'A3']);
  assert.deepEqual(ledger.gaps['transfer-tiers'].examples, ['300/400/500 $', '200/300 €']);
  assert.deepEqual(ready, ['transfer-tiers']);
  ledger.gaps['transfer-tiers'].status = 'proposed';
  assert.deepEqual(recordFormGaps(ledger, [{ cardId: 'A4', gaps: [gap] }], '2026-12-12').ready, []);
  assert.equal(recordFormGaps({}, [{ cardId: 'A1', gaps: [{ key: 'Bad Key' }] }], 'd').ledger.gaps['Bad Key'], undefined);
  const deferred = { threshold: 3, gaps: { tiers: { title: 't', status: 'open', threshold: 6, count: 4, cards: [], examples: [] } } };
  assert.deepEqual(recordFormGaps(deferred, [{ cardId: 'A1', gaps: [{ key: 'tiers' }] }], 'd').ready, []);
  assert.deepEqual(recordFormGaps({ ...deferred, gaps: { tiers: { ...deferred.gaps.tiers, count: 5 } } }, [{ cardId: 'A1', gaps: [{ key: 'tiers' }] }], 'd').ready, ['tiers']);
});

test('дублікати програм: той самий тип і сума плюс місце чи щомісячна', () => {
  const sm = { id: 'sm-kyiv', type: 'sm', location: 'Київ', payments: { final: { amount: 19500, currency: 'EUR' }, monthly: { amount: 550, currency: 'EUR' } } };
  const known = [
    { cardId: 'A1', program: sm },
    { cardId: 'B1', program: { ...sm, id: 'sm-ukraine', location: 'київ ' } },
    { cardId: 'C1', program: { ...sm, id: 'sm-other', location: 'Грузія', payments: { final: { amount: 19500, currency: 'EUR' } } } },
    { cardId: 'D1', program: { ...sm, id: 'sm-usd', payments: { ...sm.payments, final: { amount: 19500, currency: 'USD' } } } },
    { cardId: 'E1', program: { ...sm, id: 'ed-kyiv', type: 'ed' } },
  ];
  assert.deepEqual(findProgramDuplicates('A1', sm, known), [{ cardId: 'B1', id: 'sm-ukraine', matches: ['final', 'location', 'monthly'] }]);
  assert.deepEqual(findProgramDuplicates('Z9', { ...sm, id: 'x', location: 'Львів' }, known).map(match => match.cardId), ['A1', 'B1']);
});
