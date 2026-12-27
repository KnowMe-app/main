/*
 * Черга «у цих карток оновились дані — перескласти історію вагітностей»
 * (`multiData/pregnancyHistoryQueue`). Читає лише чергу, не всю колекцію.
 *
 *   npm run history:queue -- list                 # картки, ключі, чи є історія
 *   npm run history:queue -- done <id> [<id>…]    # історію оновлено — зняти мітку
 *   npm run history:queue -- seed --log <log.json> [--since YYYY-MM-DD] [--source <партія>]
 *                                                 # мітки за журналом уже записаної партії
 *   npm run history:queue -- seed --since YYYY-MM-DD   # …або за датою нотаток, коли журналу немає
 * Мітки пише від імені інспектора за правилами бази; `--dry` нічого не пише.
 */
const fs = require('fs');
const { parseArgs } = require('util');
const { bootstrap, queueKeysOfItem, writeQueueMark } = require('./proposalIntake.cjs');

const QUEUE = 'multiData/pregnancyHistoryQueue';
const CHANGED_NOTES = new Set(['created', 'appended', 'edited', 'edited+appended']);

/** Картки журналу партії, де справді щось додалося: { cardId, keys, updatedAt }. */
const marksFromLog = (log, { since = 0 } = {}) => Object.values(log || {})
  .filter(entry => entry?.cardId && Number(entry.at) >= since && (CHANGED_NOTES.has(entry.note)
    || Object.keys(Array.isArray(entry.added) ? {} : entry.added || {}).some(field => field !== 'telegram')))
  .map(({ cardId, historyKeys = '', at }) => ({ cardId, keys: historyKeys, updatedAt: at }));

/** Без журналу: нотатки, змінені від дати (список може бути ширший за партію). */
const marksFromNotes = (notes, since) => Object.entries(notes || {})
  .filter(([, note]) => Number(note?.updatedAt) >= since)
  .map(([cardId, note]) => ({ cardId, keys: queueKeysOfItem({ note: note.text }).join(','), updatedAt: note.updatedAt }));

const main = async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { log: { type: 'string' }, since: { type: 'string' }, source: { type: 'string' }, dry: { type: 'boolean' } },
  });
  const [command, ...ids] = positionals;
  const ctx = bootstrap({ appName: 'history-queue' });
  const { get, ref, remove } = ctx.adminDbModule;
  const read = async path => (await get(ref(ctx.db, path))).val();

  if (command === 'list') {
    const queue = await read(QUEUE) || {};
    const rows = await Promise.all(Object.entries(queue).map(async ([cardId, mark]) => {
      const historyAt = await read(`multiData/pregnancyHistory/${cardId}/updatedAt`);
      return { cardId, ...mark, historyAt };
    }));
    rows.sort((a, b) => a.updatedAt - b.updatedAt).forEach(({ cardId, updatedAt, keys, source, historyAt }) => console.log(
      `${cardId} | ${new Date(updatedAt).toISOString().slice(0, 10)} | ${keys || '-'} | ${source || '-'} | історія: ${historyAt ? new Date(historyAt).toISOString().slice(0, 10) : 'немає'}`,
    ));
    console.log(`карток у черзі: ${rows.length}`);
    return;
  }
  if (command === 'done' && ids.length) {
    if (!values.dry) await Promise.all(ids.map(cardId => remove(ref(ctx.db, `${QUEUE}/${cardId}`))));
    console.log(`${values.dry ? 'DRY ' : ''}знято міток: ${ids.length}`);
    return;
  }
  if (command === 'seed' && (values.log || values.since)) {
    const since = values.since ? Date.parse(values.since) : 0;
    if (Number.isNaN(since)) throw new Error('--since: YYYY-MM-DD');
    const marks = values.log
      ? marksFromLog(JSON.parse(fs.readFileSync(values.log, 'utf8')), { since })
      : marksFromNotes(await read('multiData/inspectorNotes'), since);
    if (!values.dry) {
      for (const { cardId, ...mark } of marks) {
        // eslint-disable-next-line no-await-in-loop
        await writeQueueMark(ctx, cardId, { ...mark, source: values.source });
      }
    }
    console.log(`${values.dry ? 'DRY ' : ''}міток: ${marks.length}`);
    return;
  }
  throw new Error('Usage: list | done <cardId…> | seed --log <log.json> | seed --since YYYY-MM-DD [--source <партія>] [--dry]');
};

if (require.main === module) {
  main().then(() => process.exit(0), error => { console.error('FATAL', error.message); process.exit(1); });
}

module.exports = { marksFromLog, marksFromNotes };
