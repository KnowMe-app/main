import { MAX_PROGRAMS } from './donorPrograms';
import { describeComparisonProgram, listComparisonPrograms, mergeProgramsForTransfer, programSignature } from './programsTransfer';

const program = (id, title, extra = {}) => ({ id, type: 'sm', location: title, payments: { final: { amount: 20000, currency: 'USD' } }, ...extra });

describe('mergeProgramsForTransfer', () => {
  it('дописує програми дубліката після програм отримувача', () => {
    const { items, added } = mergeProgramsForTransfer(
      { a: program('a', 'Грузія') },
      { b: program('b', 'Київ') },
    );
    expect(added.map(item => item.id)).toEqual(['a']);
    expect(Object.values(items).sort((x, y) => x.order - y.order).map(item => item.location)).toEqual(['Київ', 'Грузія']);
  });

  it('не дублює ту саму програму з іншим id чи місцем', () => {
    const { added } = mergeProgramsForTransfer(
      { x: program('x', 'Київ', { order: 3 }) },
      { b: program('b', 'Київ', { order: 0 }) },
    );
    expect(added).toEqual([]);
  });

  it('при збігу id з іншою програмою дає новий id, а не перезаписує', () => {
    const { items, added } = mergeProgramsForTransfer(
      { p1: program('p1', 'Грузія') },
      { p1: program('p1', 'Київ') },
    );
    expect(added[0].id).toBe('p1_2');
    expect(items.p1.location).toBe('Київ');
    expect(items.p1_2.location).toBe('Грузія');
  });

  it('переносить і сховані програми', () => {
    const { added } = mergeProgramsForTransfer({ h: program('h', 'Чернетка', { hidden: true }) }, null);
    expect(added).toHaveLength(1);
    expect(describeComparisonProgram(added[0])).toBe('Сурогатна мати · Чернетка · 20000 USD (схована)');
  });

  it('не пише частково понад ліміт програм', () => {
    const target = Object.fromEntries(Array.from({ length: MAX_PROGRAMS }, (_, i) => [`t${i}`, program(`t${i}`, `T${i}`)]));
    expect(() => mergeProgramsForTransfer({ s: program('s', 'Нова') }, target)).toThrow(String(MAX_PROGRAMS));
  });

  it('підпис не залежить від id і порядку', () => {
    const [one] = listComparisonPrograms({ a: program('a', 'Київ', { order: 1 }) });
    const [two] = listComparisonPrograms({ z: program('z', 'Київ', { order: 5 }) });
    expect(programSignature(one)).toBe(programSignature(two));
  });
});
