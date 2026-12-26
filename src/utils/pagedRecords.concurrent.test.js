import { createPagedRecords } from './pagedRecords';

const setup = () => {
  let reads = 0;
  const waiting = [];
  const pages = createPagedRecords({
    refs: [{ key: 'a' }], pageSize: 10,
    readRecords: () => {
      reads += 1;
      if (reads > 5) return new Promise(() => {}); // цикл не має вішати сам тест
      return new Promise((resolve, reject) => { waiting.push({ resolve: value => resolve([value]), reject }); });
    },
  });
  const flush = () => new Promise(resolve => { setTimeout(resolve, 0); });
  return { pages, waiting, flush, reads: () => reads };
};

it('two simultaneous loads share one read instead of restarting each other forever', async () => {
  const { pages, waiting, flush, reads } = setup();
  const done = [];
  pages.loadPage(1).then(page => done.push(page.records));
  pages.loadPage(1).then(page => done.push(page.records));
  for (let turn = 0; turn < 4; turn += 1) {
    waiting.shift()?.resolve('value');
    // eslint-disable-next-line no-await-in-loop
    await flush();
  }
  expect(done).toEqual([['value'], ['value']]);
  expect(reads()).toBe(1);
});

it('a record forgotten mid-read is read again for everyone waiting for it', async () => {
  const { pages, waiting, flush, reads } = setup();
  const first = pages.loadPage(1);
  pages.forget(() => true);
  const second = pages.loadPage(1);
  waiting[0].resolve('old');
  await flush();
  waiting[1].resolve('new');
  expect((await first).records).toEqual(['new']);
  expect((await second).records).toEqual(['new']);
  expect(reads()).toBe(2);
});

it('a failed read is reported and does not block the next attempt', async () => {
  const { pages, waiting } = setup();
  const failed = pages.loadPage(1);
  waiting[0].reject(new Error('offline'));
  await expect(failed).rejects.toThrow('offline');
  const retry = pages.loadPage(1);
  waiting[1].resolve('value');
  expect((await retry).records).toEqual(['value']);
});
