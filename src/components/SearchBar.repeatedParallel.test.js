import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import SearchBar from './SearchBar';
import { clearLiveSearchMemo, LIVE_SEARCH_MEMO_ADMIN_TTL_MS } from 'utils/liveSearchMemo';

jest.mock('./config', () => ({
  ...jest.requireActual('./config'),
  auth: { currentUser: { uid: 'admin-1' } },
  fetchOwnSearchQueries: jest.fn(async () => []),
}));

beforeAll(() => {
  window.IS_REACT_ACT_ENVIRONMENT = true;
});

const flush = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

const mount = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    root,
    cleanup: async () => {
      // eslint-disable-next-line testing-library/no-unnecessary-act
      await act(async () => root.unmount());
      document.body.removeChild(container);
    },
  };
};

// Картка, яку «база» віддає на запит: значення лежить у тому полі, яке питали.
const cardFor = params => {
  const [key, value] = Object.entries(params)[0];
  return { userId: `card_${value}`, [key]: value, name: `Name ${value}` };
};

const runSearch = async (root, container, props, query) => {
  // eslint-disable-next-line testing-library/no-unnecessary-act
  await act(async () => {
    root.render(React.createElement(SearchBar, { ...props, search: query }));
  });
  if (!query) return;
  const field = container.querySelector('textarea');
  // eslint-disable-next-line testing-library/no-unnecessary-act
  await act(async () => {
    field.focus();
    field.blur();
    await flush();
  });
};

beforeEach(() => {
  localStorage.clear();
  clearLiveSearchMemo();
});

describe('список id у пошуку', () => {
  it('шукає значення паралельно, а видачу складає в порядку списку', async () => {
    const pending = [];
    const searchFunc = jest.fn(params => new Promise(resolve => {
      pending.push({ params, resolve });
    }));
    const props = {
      setSearch: jest.fn(),
      setUsers: jest.fn(),
      setState: jest.fn(),
      setUserNotFound: jest.fn(),
      searchFunc,
      searchOptions: { searchIdPrefixScan: true },
    };
    const { container, root, cleanup } = mount();
    await runSearch(root, container, props, '[id111, id222, id333]');

    // Усі три значення вже в дорозі, хоч жодна відповідь ще не прийшла.
    const askedValues = pending.map(({ params }) => Object.values(params)[0]);
    expect(askedValues).toEqual(expect.arrayContaining(['id111', 'id222', 'id333']));

    // Відповіді приходять у зворотному порядку.
    // eslint-disable-next-line testing-library/no-unnecessary-act
    await act(async () => {
      for (const { params, resolve } of [...pending].reverse()) {
        resolve(cardFor(params));
        // eslint-disable-next-line no-await-in-loop
        await flush();
      }
      await flush();
    });

    const lastUsers = props.setUsers.mock.calls[props.setUsers.mock.calls.length - 1][0];
    expect(Object.keys(lastUsers)).toEqual(['card_id111', 'card_id222', 'card_id333']);
    await cleanup();
  });

  it('адмін повторює той самий список — відповідь з памʼяті вкладки, без бази', async () => {
    const searchFunc = jest.fn(async params => cardFor(params));
    const props = {
      setSearch: jest.fn(),
      setUsers: jest.fn(),
      setState: jest.fn(),
      setUserNotFound: jest.fn(),
      searchFunc,
      searchOptions: { searchIdPrefixScan: true, liveLookupMemoMs: LIVE_SEARCH_MEMO_ADMIN_TTL_MS },
    };
    const { container, root, cleanup } = mount();
    await runSearch(root, container, props, '[id111, id222]');
    const firstRunCalls = searchFunc.mock.calls.length;
    expect(firstRunCalls).toBeGreaterThan(0);

    await runSearch(root, container, props, '');
    await runSearch(root, container, props, '[id111, id222]');
    expect(searchFunc).toHaveBeenCalledTimes(firstRunCalls);
    const lastUsers = props.setUsers.mock.calls[props.setUsers.mock.calls.length - 1][0];
    expect(Object.keys(lastUsers)).toEqual(['card_id111', 'card_id222']);

    // Будь-який запис скидає памʼять — наступний повтор іде в базу.
    clearLiveSearchMemo();
    await runSearch(root, container, props, '');
    await runSearch(root, container, props, '[id111, id222]');
    expect(searchFunc.mock.calls.length).toBeGreaterThan(firstRunCalls);
    await cleanup();
  });

  it('без дозволу екрана пошук за контактом щоразу йде в базу', async () => {
    const searchFunc = jest.fn(async params => cardFor(params));
    const props = {
      setSearch: jest.fn(),
      setUsers: jest.fn(),
      setState: jest.fn(),
      setUserNotFound: jest.fn(),
      searchFunc,
      searchOptions: { searchIdPrefixScan: true },
    };
    const { container, root, cleanup } = mount();
    await runSearch(root, container, props, '[id111, id222]');
    const firstRunCalls = searchFunc.mock.calls.length;
    await runSearch(root, container, props, '');
    await runSearch(root, container, props, '[id111, id222]');
    expect(searchFunc.mock.calls.length).toBeGreaterThan(firstRunCalls);
    await cleanup();
  });

  it('збій одного значення не пускає решту відповідей на екран поштучно', async () => {
    const pending = [];
    const searchFunc = jest.fn(params => new Promise((resolve, reject) => {
      pending.push({ params, resolve, reject });
    }));
    const props = {
      setSearch: jest.fn(),
      setUsers: jest.fn(),
      setState: jest.fn(),
      setUserNotFound: jest.fn(),
      searchFunc,
      searchOptions: { searchIdPrefixScan: true },
    };
    const { container, root, cleanup } = mount();
    await runSearch(root, container, props, '[id111, id222, id333]');
    props.setUsers.mockClear();
    props.setState.mockClear();

    // eslint-disable-next-line testing-library/no-unnecessary-act
    await act(async () => {
      const [first, ...rest] = pending;
      first.reject(new Error('boom'));
      await flush();
      rest.forEach(({ params, resolve }) => resolve(cardFor(params)));
      await flush();
    });

    const published = [...props.setUsers.mock.calls, ...props.setState.mock.calls]
      .map(([value]) => value)
      .filter(value => value && typeof value === 'object' && (value.userId || Object.keys(value).length));
    published.forEach(value => {
      expect(value.userId).toBeUndefined();
    });
    await cleanup();
  });
});
