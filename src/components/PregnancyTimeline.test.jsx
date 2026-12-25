import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import PregnancyTimeline from './PregnancyTimeline';
import { SYNTHETIC_PREGNANCY_HISTORY } from '../utils/pregnancyHistory';

jest.mock('./config', () => ({ fetchPregnancyHistory: jest.fn(), savePregnancyHistory: jest.fn() }));

describe('PregnancyTimeline', () => {
  it('draws cycles, a pause with years, hearts for births and crosses for failed transfers', async () => {
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(SYNTHETIC_PREGNANCY_HISTORY)} />);
    expect(await screen.findByTestId('pregnancy-timeline-ready')).toBeTruthy();
    expect(screen.getAllByTestId('pregnancy-cycle-birth')).toHaveLength(3);
    expect(screen.getByTestId('pregnancy-cycle-loss')).toBeTruthy();
    expect(screen.getByTestId('pregnancy-cycle-ongoingPregnant')).toBeTruthy();
    expect(screen.getByText('2008 – 2013 · пауза 5 р.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Розгорнути всі' }));
    expect(screen.getAllByText(/не прижився/).length).toBeGreaterThan(0);
    expect(screen.getByText('пологи у програмах')).toBeTruthy();
    expect(screen.getByText('ускладнення')).toBeTruthy();
    expect(screen.queryByText(/синтетичних даних/)).toBeNull();
  });

  it('colours failed transfers and cycle results so they do not read as births', async () => {
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(SYNTHETIC_PREGNANCY_HISTORY)} />);
    await screen.findByTestId('pregnancy-timeline-ready');
    const program1 = screen.getByRole('button', { name: /Програма 1/ });
    expect(within(program1).getByText('пологи').style.color).toBe('rgb(194, 24, 91)');
    fireEvent.click(screen.getByRole('button', { name: 'Розгорнути всі' }));
    const failed = screen.getAllByText(/Перенос.*не прижився/)[0];
    expect(failed.style.color).toBe('rgb(198, 40, 40)');
    const success = screen.getAllByText(/Перенос.*прижився$/).find(node => !/не прижився/.test(node.textContent));
    expect(success.style.color).toBe('rgb(46, 125, 50)');
  });

  it('shows an undated cycle in its place, marked as undated', async () => {
    const birth = at => ({ e01: { type: 'delivery', ...(at && { at }) } });
    const history = { cycles: {
      c01: { kind: 'own', title: 'Власна', events: birth('2015') },
      c02: { kind: 'surrogacy', title: 'Програма 1', events: birth() },
      c03: { kind: 'surrogacy', title: 'Програма 2', events: birth('2022') },
    } };
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(history)} />);
    await screen.findByTestId('pregnancy-timeline-ready');
    const cycles = screen.getAllByTestId('pregnancy-cycle-birth').map(node => node.textContent);
    expect(cycles.map(text => /без дати/.test(text))).toEqual([false, true, false]);
    expect(cycles[1]).toContain('Програма 1');
    expect(screen.queryByText(/пауза/)).toBeNull();
  });

  it('labels a donation cycle neutrally, not as a missing pregnancy', async () => {
    const history = { cycles: { c1: { kind: 'donation', title: 'Донорство 1', events: { e1: { type: 'stimulation', at: '2024-01' } } } } };
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(history)} />);
    const cycle = await screen.findByRole('button', { name: /Донорство 1/ });
    expect(within(cycle).getByText('донорство').style.color).not.toBe('rgb(198, 40, 40)');
    expect(within(cycle).queryByText('без вагітності')).toBeNull();
  });

  it('collapses every cycle except the ongoing one and toggles each separately', async () => {
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(SYNTHETIC_PREGNANCY_HISTORY)} />);
    await screen.findByTestId('pregnancy-timeline-ready');
    const program1 = screen.getByRole('button', { name: /Програма 1/ });
    const program3 = screen.getByRole('button', { name: /Програма 3/ });
    expect(program1.getAttribute('aria-expanded')).toBe('false');
    expect(program3.getAttribute('aria-expanded')).toBe('true');
    expect(program1.textContent).toContain('02.2019 – 12.2019 · пологи · 5 подій');
    expect(screen.queryByText('ІЦН — шов на 24 тиж.')).toBeNull();
    expect(screen.getByText('серцебиття, 7 тиж.')).toBeTruthy();

    fireEvent.click(program1);
    expect(program1.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('ІЦН — шов на 24 тиж.')).toBeTruthy();
    fireEvent.click(program3);
    expect(screen.queryByText('серцебиття, 7 тиж.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Розгорнути всі' }));
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(5);
    expect(screen.queryAllByRole('button', { expanded: false })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Згорнути всі' }));
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0);
  });

  it('shows an empty state with an explicitly labelled synthetic example', async () => {
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(null)} />);
    expect(await screen.findByTestId('pregnancy-timeline-empty')).toBeTruthy();
    expect(screen.queryByTestId('pregnancy-cycle-birth')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Показати приклад' }));
    expect(screen.getByText(/синтетичних даних/)).toBeTruthy();
    expect(screen.getAllByTestId('pregnancy-cycle-birth').length).toBeGreaterThan(0);
  });

  it('reports a failed read instead of an empty history', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.reject(new Error('PERMISSION_DENIED'))} />);
    expect(await screen.findByTestId('pregnancy-timeline-error')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Показати приклад' })).toBeNull();
    spy.mockRestore();
  });

  it('pastes JSON with live errors and preview, then saves the whole object', async () => {
    const saveHistory = jest.fn(() => Promise.resolve());
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(null)} saveHistory={saveHistory} />);
    await screen.findByTestId('pregnancy-timeline-empty');
    fireEvent.click(screen.getByRole('button', { name: 'Вставити JSON' }));
    const input = screen.getByLabelText(/JSON історії/);
    const save = screen.getByRole('button', { name: 'Зберегти' });
    expect(save.disabled).toBe(true);

    fireEvent.change(input, { target: { value: '{"cycles":{"c01":{"kind":"x","events":{}}}}' } });
    expect(screen.getByTestId('pregnancy-history-errors').textContent).toContain('cycles.c01.kind');
    expect(save.disabled).toBe(true);

    const history = {
      cycles: { c01: { kind: 'own', title: 'Власна вагітність', events: { e01: { type: 'delivery', at: '2010-03', label: 'донька' } } } },
    };
    fireEvent.change(input, { target: { value: JSON.stringify(history) } });
    expect(screen.queryByTestId('pregnancy-history-errors')).toBeNull();
    expect(screen.getByText('Попередній перегляд')).toBeTruthy();
    expect(save.disabled).toBe(false);

    fireEvent.click(save);
    expect(await screen.findByTestId('pregnancy-timeline-ready')).toBeTruthy();
    expect(saveHistory).toHaveBeenCalledTimes(1);
    const [cardId, saved] = saveHistory.mock.calls[0];
    expect(cardId).toBe('card1');
    expect(saved.cycles).toEqual(history.cycles);
    expect(typeof saved.updatedAt).toBe('number');
    expect(screen.getByRole('button', { name: 'Редагувати JSON' })).toBeTruthy();
  });

  it('keeps the editor open and says so when the database refuses the write', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const saveHistory = jest.fn(() => Promise.reject(new Error('PERMISSION_DENIED')));
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(SYNTHETIC_PREGNANCY_HISTORY)} saveHistory={saveHistory} />);
    await screen.findByTestId('pregnancy-timeline-ready');
    fireEvent.click(screen.getByRole('button', { name: 'Редагувати JSON' }));
    expect(screen.getByLabelText(/JSON історії/).value).toContain('"Програма 1"');
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText(/Не вдалося зберегти/)).toBeTruthy();
    expect(screen.getByTestId('pregnancy-timeline-editing')).toBeTruthy();
    spy.mockRestore();
  });

  it('locks the JSON field while a save is pending', async () => {
    let finish;
    const saveHistory = jest.fn(() => new Promise(resolve => { finish = resolve; }));
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(SYNTHETIC_PREGNANCY_HISTORY)} saveHistory={saveHistory} />);
    await screen.findByTestId('pregnancy-timeline-ready');
    fireEvent.click(screen.getByRole('button', { name: 'Редагувати JSON' }));
    const input = screen.getByLabelText(/JSON історії/);
    expect(input.readOnly).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(input.readOnly).toBe(true);
    expect(screen.getByRole('button', { name: 'Збереження…' }).disabled).toBe(true);
    finish();
    expect(await screen.findByTestId('pregnancy-timeline-ready')).toBeTruthy();
  });

  const pickFile = (input, file) => fireEvent.change(input, { target: { files: [file] } });
  const jsonFile = (value, name = 'history.json') => new File([JSON.stringify(value)], name, { type: 'application/json' });

  it('opens the editor with the text of a chosen file and saves only on «Зберегти»', async () => {
    const saveHistory = jest.fn(() => Promise.resolve());
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(null)} saveHistory={saveHistory} />);
    await screen.findByTestId('pregnancy-timeline-empty');
    expect(screen.getByRole('button', { name: 'Вставити файл' })).toBeTruthy();
    pickFile(screen.getByTestId('pregnancy-history-file'), jsonFile(SYNTHETIC_PREGNANCY_HISTORY));

    expect(await screen.findByTestId('pregnancy-timeline-editing')).toBeTruthy();
    expect(screen.getByLabelText(/JSON історії/).value).toContain('"Програма 1"');
    expect(screen.getByTestId('pregnancy-history-file-status').textContent).toBe('Вставлено з файлу «history.json».');
    expect(screen.getByText('Попередній перегляд')).toBeTruthy();
    expect(saveHistory).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByTestId('pregnancy-timeline-ready')).toBeTruthy();
    expect(saveHistory.mock.calls[0][1].cycles).toEqual(SYNTHETIC_PREGNANCY_HISTORY.cycles);
  });

  it('replaces the field text with a file chosen inside the editor and reports bad files', async () => {
    render(<PregnancyTimeline cardId="card1" loadHistory={() => Promise.resolve(null)} saveHistory={jest.fn()} />);
    await screen.findByTestId('pregnancy-timeline-empty');
    fireEvent.click(screen.getByRole('button', { name: 'Вставити JSON' }));
    const input = screen.getByLabelText(/JSON історії/);
    fireEvent.change(input, { target: { value: '{"old": true}' } });

    const broken = new File(['{not json'], 'broken.txt', { type: 'text/plain' });
    pickFile(screen.getByTestId('pregnancy-history-file'), broken);
    expect(await screen.findByText('Вставлено з файлу «broken.txt».')).toBeTruthy();
    expect(input.value).toBe('{not json');
    expect(screen.getByTestId('pregnancy-history-errors').textContent).toMatch(/Це не JSON/);

    const huge = new File(['{}'], 'huge.json', { type: 'application/json' });
    Object.defineProperty(huge, 'size', { value: 2 * 1024 * 1024 });
    pickFile(screen.getByTestId('pregnancy-history-file'), huge);
    expect(await screen.findByText(/«huge\.json» більший за 1 МБ/)).toBeTruthy();
    expect(input.value).toBe('{not json');
  });
});
