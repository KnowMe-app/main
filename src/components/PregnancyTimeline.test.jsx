import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PregnancyTimeline from './PregnancyTimeline';
import { SYNTHETIC_PREGNANCY_HISTORY } from '../utils/pregnancyHistory';

jest.mock('./config', () => ({ fetchPregnancyHistory: jest.fn() }));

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
});
