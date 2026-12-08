import {
  clearLiveSearchMemo,
  invalidatingLiveSearchMemo,
  liveSearchMemoGeneration,
  readLiveSearchMemo,
  rememberLiveSearch,
  LIVE_SEARCH_MEMO_ADMIN_TTL_MS,
} from '../liveSearchMemo';

beforeEach(() => clearLiveSearchMemo());

describe('памʼять пошуку за контактом', () => {
  it('віддає запамʼятоване протягом 10 хвилин і забуває після', () => {
    const now = 1_000_000;
    rememberLiveSearch('k', { a: { userId: 'a' } }, liveSearchMemoGeneration(), now);
    expect(readLiveSearchMemo('k', LIVE_SEARCH_MEMO_ADMIN_TTL_MS, now + LIVE_SEARCH_MEMO_ADMIN_TTL_MS))
      .toEqual({ hit: true, value: { a: { userId: 'a' } } });
    expect(readLiveSearchMemo('k', LIVE_SEARCH_MEMO_ADMIN_TTL_MS, now + LIVE_SEARCH_MEMO_ADMIN_TTL_MS + 1).hit).toBe(false);
  });

  it('без дозволеного часу нічого не віддає', () => {
    rememberLiveSearch('k', {}, liveSearchMemoGeneration());
    expect(readLiveSearchMemo('k', 0).hit).toBe(false);
  });

  it('видає копію: зміна видачі на екрані памʼять не псує', () => {
    rememberLiveSearch('k', { a: { userId: 'a', name: 'Анна' } }, liveSearchMemoGeneration());
    readLiveSearchMemo('k', 1000).value.a.name = 'змінено';
    expect(readLiveSearchMemo('k', 1000).value.a.name).toBe('Анна');
  });

  it('запис скидає памʼять, і відповідь пошуку, що йшов під час запису, не запамʼятовується', async () => {
    rememberLiveSearch('old', {}, liveSearchMemoGeneration());
    let finishWrite;
    const write = invalidatingLiveSearchMemo(() => new Promise(resolve => { finishWrite = resolve; }));

    const started = liveSearchMemoGeneration();
    const writing = write();
    expect(readLiveSearchMemo('old', 1000).hit).toBe(false);
    // Пошук почався й закінчився, поки запис летить.
    expect(rememberLiveSearch('during', {}, liveSearchMemoGeneration())).toBe(false);
    finishWrite('ok');
    await expect(writing).resolves.toBe('ok');
    // Пошук, що почався до запису, теж не лягає.
    expect(rememberLiveSearch('before', {}, started)).toBe(false);
    expect(rememberLiveSearch('after', {}, liveSearchMemoGeneration())).toBe(true);
  });

  it('невдалий запис теж скидає памʼять', async () => {
    const write = invalidatingLiveSearchMemo(async () => { throw new Error('boom'); });
    rememberLiveSearch('k', {}, liveSearchMemoGeneration());
    await expect(write()).rejects.toThrow('boom');
    expect(readLiveSearchMemo('k', 1000).hit).toBe(false);
  });
});

describe('які записи скидають памʼять', () => {
  // Пошук віддає й позначки власника, тож записи всіх цих місць мусять її скидати.
  const fs = require('fs');
  const path = require('path');
  const config = fs.readFileSync(path.join(__dirname, '../../components/config.js'), 'utf8');

  it.each([
    'updateDataInRealtimeDB', 'updateProfileNodesInRTDB', 'updateSearchId',
    'removeSearchId', 'removeSpecificSearchId', 'removeCardAndSearchId',
  ])('%s', name => {
    expect(config).toContain(`export const ${name} = invalidatingLiveSearchMemo(async `);
  });

  it('позначки власника (зокрема перенесені з таблиці порівняння)', () => {
    expect(config).toContain('invalidatingLiveSearchMemo(writeOwnerValue)');
  });
});
