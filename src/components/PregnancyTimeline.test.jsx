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
    expect(screen.getAllByText(/не прижився/).length).toBeGreaterThan(0);
    expect(screen.getByText('пологи у програмах')).toBeTruthy();
    expect(screen.getByText('ускладнення')).toBeTruthy();
    expect(screen.queryByText(/синтетичних даних/)).toBeNull();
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
