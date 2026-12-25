import { normalizePregnancyHistory } from './pregnancyHistory';
import { describeCycle, describeEvent } from './pregnancyHistoryView';

const cycleOf = cycle => normalizePregnancyHistory({ cycles: { c01: { kind: 'surrogacy', ...cycle } } }).cycles[0];
const show = cycle => {
  const { name, years, result, details, place } = describeCycle(cycleOf(cycle));
  return [name, years, result, [...details, ...place].join(' · ')];
};
const events = (...list) => Object.fromEntries(list.map((event, index) => [`e0${index + 1}`, event]));
const birth = at => ({ type: 'delivery', ...(at && { at }) });

describe('describeCycle', () => {
  it('says clinic, years and result once', () => {
    expect(show({ title: 'Програма 5 — «Альфа», 2024–2025', clinic: 'Альфа', agency: 'Бета', events: events({ type: 'transfer', at: '2024-09', outcome: 'pregnancy' }, birth('2025-05-20')) }))
      .toEqual(['Програма 5', '2024–2025', 'Пологи, 20 травня', 'Альфа · Бета']);
    expect(show({ title: 'Програма 2 — «Альфа», без вагітності', clinic: 'Клініка «Альфа»', events: events({ type: 'transfer', outcome: 'negative' }) }))
      .toEqual(['Програма 2', '', 'Без вагітності', 'Клініка «Альфа»']);
    expect(show({ kind: 'own', title: 'Власна вагітність, 2026 — завмерла на 9 тижнях', events: events({ type: 'loss', kind: 'missed', weeks: '9', at: '2026-06' }) }))
      .toEqual(['Власна вагітність', '2026', 'Завмерла на 9 тиж., червень', '']);
  });

  it('keeps what is not a repeat', () => {
    expect(show({ kind: 'donation', title: 'Донорство ооцитів — Греція, Афіни', country: 'Греція', events: events({ type: 'stimulation' }) }))
      .toEqual(['Донорство ооцитів', '', '', 'Афіни · Греція']);
    expect(show({ title: 'Програма 1 — до 2024', events: events(birth()) })[1]).toBe('до 2024');
    expect(show({ kind: 'donation', title: 'Донорство — весна 2024', events: events({ type: 'stimulation', at: '2024-04' }) })[1]).toBe('весна 2024');
    expect(show({ kind: 'own', title: 'Власні вагітності — син і донька', events: events(birth(), birth()) }))
      .toEqual(['Власні вагітності', '', '2 пологи', 'син і донька']);
  });

  it('keeps loss facts that only the title knows', () => {
    const own = (title, loss) => show({ kind: 'own', title, events: events({ type: 'loss', ...loss }) }).slice(2);
    expect(own('Власна вагітність — завмерла на 9 тижнях', { kind: 'missed' })).toEqual(['Завмерла', 'на 9 тижнях']);
    expect(own('Власна вагітність — завмерла на 9 тижнях', { kind: 'missed', weeks: '9' })).toEqual(['Завмерла на 9 тиж.', '']);
    expect(own('Власна вагітність — викидень', {})).toEqual(['Втрата', 'викидень']);
  });

  it('does not contradict a count said in words', () => {
    expect(show({ kind: 'own', title: 'Попередні пологи — шість', events: events(birth(), birth()) }))
      .toEqual(['Попередні пологи', '', '', 'власна вагітність · шість']);
  });

  it('names the kind when the title is only a clinic', () => {
    expect(show({ title: '«Альфа», 2019', clinic: 'Альфа', events: events(birth('2019')) }))
      .toEqual(['Програма', '2019', 'Пологи', 'Альфа']);
  });

  it('does not call an unstated result a missing pregnancy', () => {
    const cycle = { title: 'Програма 1', events: events({ type: 'program', label: 'Програму завершила' }) };
    expect(show(cycle)[2]).toBe('Результат не вказано');
    expect(cycleOf(cycle).outcome).toBe('unclear');
    expect(cycleOf({ events: events({ type: 'transfer', outcome: 'negative' }, { type: 'transfer', outcome: 'unknown' }) }).outcome).toBe('unclear');
  });
});

describe('describeEvent', () => {
  const eventOf = event => describeEvent(cycleOf({ events: events(event) }).events[0]);

  it('uses the label as the title when it already names the event', () => {
    expect(eventOf({ type: 'transfer', outcome: 'pregnancy', embryos: '1', label: 'Перший перенос, 1 ембріон — вдалий; ХГЧ 60' }))
      .toEqual({ title: 'Перший перенос, 1 ембріон — вдалий', text: 'ХГЧ 60', details: [], plain: false });
    expect(eventOf({ type: 'loss', kind: 'missed', weeks: '9', label: 'Завмерла на 9 тижнях' }))
      .toMatchObject({ title: 'Завмерла на 9 тижнях', text: '', details: [] });
    expect(eventOf({ type: 'delivery', label: 'Старший син; природні' }).title).toBe('Пологи — старший син');
    expect(eventOf({ type: 'delivery', label: 'Син; природні пологи', weeks: '40' }))
      .toMatchObject({ title: 'Пологи — син', text: 'Природні пологи', details: ['40 тиж.'] });
  });

  it('adds the outcome when the label does not say it', () => {
    expect(eventOf({ type: 'transfer', outcome: 'negative', label: 'другий перенос' }).title).toBe('Другий перенос — не прижився');
    expect(eventOf({ type: 'transfer', outcome: 'negative', label: 'ХГЧ 0,1' })).toMatchObject({ title: 'Перенос — не прижився', text: 'ХГЧ 0,1' });
    expect(eventOf({ type: 'loss', kind: 'miscarriage' }).title).toBe('Втрата — викидень');
  });

  it('shows a complication without a generic heading', () => {
    expect(eventOf({ type: 'complication', label: 'Токсикоз' })).toMatchObject({ title: '', text: 'Токсикоз', plain: true, type: 'Ускладнення' });
  });
});
