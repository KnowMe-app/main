import { findValueSources } from './noteSources';

const NOTE = [
  '01.02.2026 | https://t.me/c/1/10 | delivery | «народила у 2024» | at=2024; program=surrogacy',
  '01.03.2026 | https://t.me/c/1/11 | delivery#2 | «31 липня народила» | at=2026-07-31; weeks=37',
  '01.12.2026 | https://t.me/c/1/12 | pregnancy | «17 тиждень» | weeks=17; at=2026-12-01',
  '02.12.2026 | https://t.me/c/1/13 | weight | «З 83кг. Але я 174см»',
  '03.12.2026 | #55 | city | «Біла Церква»',
  '[чернетка-аналіз 27.12.2026, batch]',
  '- 17 тиж. → очікувані пологи ≈11.05.2027.',
  '- Фото аналізу (https://t.me/c/1/14): Тестова Олена, 1998 р.н.',
].join('\n');
const ids = (field, value) => findValueSources(NOTE, field, value, '2026-12-27').map(row => row.url || row.text.slice(0, 8));

describe('findValueSources', () => {
  it('дата пологів — саме той рядок, а не всі пологи', () => {
    expect(ids('lastDelivery', '31.07.2026')).toEqual(['https://t.me/c/1/11']);
    expect(ids('lastDelivery', '2024-01-01')).toEqual(['https://t.me/c/1/10']);
  });
  it('розрахункова дата — висновок і вагітність, з якої його зроблено', () => {
    expect(ids('lastDelivery', '2027-05-11')).toEqual(['17 тиж. ', 'https://t.me/c/1/12']);
  });
  it('коротке число — рядки поля, а не будь-який збіг', () => {
    expect(ids('ownKids', '2')).toEqual(['https://t.me/c/1/10', 'https://t.me/c/1/11']);
    expect(ids('height', '174')).toEqual(['https://t.me/c/1/13']);
  });
  it('кількість дітей — рядок із цим числом, а не старіший з іншим', () => {
    const note = [
      '01.02.2026 | https://t.me/c/1/30 | ownKids | «У меня 2 детей»',
      '02.02.2026 | https://t.me/c/1/31 | delivery | «3 роды, 3 двойня» | mode=vaginal; what=усього 3 пологів',
    ].join('\n');
    expect(findValueSources(note, 'ownKids', '3')).toMatchObject([
      { url: 'https://t.me/c/1/31', quote: '«3 роды, 3 двойня»', what: 'усього 3 пологів' },
    ]);
    expect(findValueSources(note, 'ownKids', '2').map(row => row.url)).toEqual(['https://t.me/c/1/30']);
  });
  it('кесарів — лише пологи, де його названо', () => {
    const note = [
      '01.02.2026 | https://t.me/c/1/20 | delivery | «сама народила»',
      '02.02.2026 | https://t.me/c/1/21 | delivery | «було кс»',
    ].join('\n');
    expect(findValueSources(note, 'csection', '1').map(row => row.url)).toEqual(['https://t.me/c/1/21']);
  });
  it('текст знаходить і у висновку; джерело без лінка лишається текстом', () => {
    expect(ids('surname', 'Тестова')).toEqual(['https://t.me/c/1/14']);
    expect(ids('city', 'Біла Церква')).toEqual(['«Біла Це']);
  });
  it('посиланням стає лише цілий http(s)-адрес', () => {
    const note = '01.02.2026 | javascript:alert(1)//https://t.me/c/1/9 | city | «Київ»';
    expect(findValueSources(note, 'city', 'Київ')).toMatchObject([{ url: '', quote: '«Київ»' }]);
  });
  it('немає рядка чи нотатки — порожньо', () => {
    expect(ids('blood', '4+')).toEqual([]);
    expect(findValueSources('', 'city', 'Київ')).toEqual([]);
  });
});
