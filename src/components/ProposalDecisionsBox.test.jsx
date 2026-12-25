import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';

jest.mock('./config', () => ({ auth: {}, database: {}, fetchMatchingCardsByIds: jest.fn() }));
jest.mock('utils/proposalDecisions', () => ({
  PROPOSAL_DECISION_RECORDED_EVENT: 'km:proposal-decision-recorded', loadProposalDecisions: jest.fn(),
}));

const { fetchMatchingCardsByIds } = require('./config');
const { loadProposalDecisions } = require('utils/proposalDecisions');
const { ProposalDecisionsBox } = require('./ProposalDecisionsBox');

const base = { actorUid: '3LiD7JGCJTSJoVMU7fdR1ZrcIZH2', editorUserId: 'author', at: 1 };

beforeEach(() => {
  jest.clearAllMocks();
  fetchMatchingCardsByIds.mockResolvedValue({ cards: { author: { name: 'Олена', surnameShort: 'К.' } } });
});

it('показує дію, поле, правку адміна, замінене значення й автора', async () => {
  loadProposalDecisions.mockResolvedValue([
    { ...base, id: 'a', action: 'accept', fieldName: 'city', value: 'м. Киів', acceptedValue: 'Київ', from: 'Львів' },
    { ...base, id: 'b', action: 'return', editorUserId: 'unknown' },
  ]);
  render(<ProposalDecisionsBox cardId="card" />);
  expect(await screen.findByText('Рішення (2)')).toBeInTheDocument();
  expect(screen.getByTestId('proposal-decisions')).not.toHaveAttribute('open');
  const [accepted, returned] = screen.getAllByTestId('proposal-decision');
  ['Прийнято з правкою', 'Київ', 'пропонували «м. Киів»', 'замість Львів', 'адмін · автор: Олена К.']
    .forEach(text => expect(accepted).toHaveTextContent(text));
  expect(returned).toHaveTextContent('Повернуто автору');
  expect(returned).toHaveTextContent('автор: unknown');
});

it('без рішень блоку немає, а нове рішення зʼявляється без перевідкриття картки', async () => {
  loadProposalDecisions.mockResolvedValue([]);
  render(<ProposalDecisionsBox cardId="card" />);
  await waitFor(() => expect(loadProposalDecisions).toHaveBeenCalledTimes(1));
  expect(screen.queryByTestId('proposal-decisions')).not.toBeInTheDocument();

  loadProposalDecisions.mockResolvedValue([{ ...base, id: 'a', action: 'publish' }]);
  const notify = cardId => act(async () => {
    window.dispatchEvent(new CustomEvent('km:proposal-decision-recorded', { detail: { cardId } }));
  });
  await notify('other');
  expect(loadProposalDecisions).toHaveBeenCalledTimes(1);
  await notify('card');
  expect(await screen.findByText('Опубліковано')).toBeInTheDocument();
});

it('відмову читання називає, рішення попередньої картки не лишає', async () => {
  loadProposalDecisions.mockResolvedValueOnce([{ ...base, id: 'a', action: 'publish' }]);
  const { rerender } = render(<ProposalDecisionsBox cardId="card" />);
  await screen.findByText('Опубліковано');
  loadProposalDecisions.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }));
  rerender(<ProposalDecisionsBox cardId="next" />);
  expect(screen.queryByText('Опубліковано')).not.toBeInTheDocument();
  expect(await screen.findByText(/не прочитано: PERMISSION_DENIED/)).toBeInTheDocument();
});
