#!/usr/bin/env node
/**
 * Перенос нотаток інспектора з `multiData/comments/{інспектор}/{картка}` у
 * окреме сховище `multiData/inspectorNotes/{картка}` (`src/utils/inspectorNotes.js`).
 *
 *   npm run migrate:inspector-notes            # лише звіт: що і куди ляже
 *   npm run migrate:inspector-notes -- --write # записати
 *
 * Пише від імені інспектора (як раннер чату): власну нотатку він знімає сам,
 * нове сховище правила відкривають йому й повним адмінам. Кожна партія карток —
 * один атомарний `update` від кореня: запис у нове сховище і зняття старої
 * нотатки разом, тож збій посередині не лишає нотатку ні на двох місцях, ні на
 * жодному. Якщо в новому сховищі вже є текст (раннер встиг записати після
 * деплою), тексти зливаються: старий іде першим, без повтору того, що вже є.
 * Повторний запуск безпечний — переносити вже нічого.
 *
 * Запускати **після** деплою правил і клієнта з новим сховищем: до того
 * застосунок шукає нотатки інспектора у старому місці.
 */
const BATCH_SIZE = 100;
const TEXT_LIMIT = 50000; // те саме обмеження, що в database.rules.json

const noteText = value => (typeof value?.text === 'string' ? value.text.trim() : '');

// Як `appendComparisonText` (src/utils/comparisonValues.js), але старий текст
// іде першим: він давніший за те, що раннер встиг дописати в нове сховище.
const mergeTexts = (existing, incoming) => {
  const current = String(existing || '').trim();
  const added = String(incoming || '').trim();
  if (!added || current.includes(added)) return current;
  if (!current || added.includes(current)) return added;
  return `${added}\n\n${current}`;
};

/**
 * План переносу: `{ patch, report }`. `legacy` — піддерево
 * `multiData/comments/{інспектор}`, `existing` — `multiData/inspectorNotes`.
 */
const planInspectorNotesMigration = ({ inspectorUid, legacy = {}, existing = {} }) => {
  const patch = {};
  const report = { moved: 0, merged: 0, alreadyThere: 0, emptyRemoved: 0, tooLong: [] };
  Object.entries(legacy || {}).forEach(([cardId, value]) => {
    const oldPath = `multiData/comments/${inspectorUid}/${cardId}`;
    const newPath = `multiData/inspectorNotes/${cardId}`;
    const oldText = noteText(value);
    if (!oldText) {
      patch[oldPath] = null;
      report.emptyRemoved += 1;
      return;
    }
    const currentText = noteText(existing?.[cardId]);
    const merged = mergeTexts(currentText, oldText);
    if (merged.length > TEXT_LIMIT) {
      report.tooLong.push(cardId);
      return;
    }
    if (merged !== currentText) {
      const updatedAt = Math.max(Number(value?.updatedAt) || 0, Number(existing?.[cardId]?.updatedAt) || 0) || Date.now();
      patch[newPath] = { text: merged, updatedAt };
      report[currentText ? 'merged' : 'moved'] += 1;
    } else {
      report.alreadyThere += 1;
    }
    patch[oldPath] = null;
  });
  return { patch, report };
};

/** Партії по `BATCH_SIZE` карток: шляхи однієї картки завжди в одній партії. */
const chunkPatchByCard = (patch, size = BATCH_SIZE) => {
  const byCard = new Map();
  Object.entries(patch).forEach(([pathKey, value]) => {
    const cardId = pathKey.split('/').pop();
    if (!byCard.has(cardId)) byCard.set(cardId, {});
    byCard.get(cardId)[pathKey] = value;
  });
  const chunks = [];
  let current = {};
  let count = 0;
  byCard.forEach(entries => {
    Object.assign(current, entries);
    count += 1;
    if (count >= size) {
      chunks.push(current);
      current = {};
      count = 0;
    }
  });
  if (count) chunks.push(current);
  return chunks;
};

const main = async () => {
  const write = process.argv.includes('--write');
  const { bootstrap, INSPECTOR_UID } = require('./proposalIntake.cjs');
  const { db, adminDbModule } = bootstrap({ appName: 'inspector-notes-migration' });
  const read = async pathKey => (await adminDbModule.get(adminDbModule.ref(db, pathKey))).val();
  const legacy = await read(`multiData/comments/${INSPECTOR_UID}`);
  const existing = await read('multiData/inspectorNotes').catch(error => {
    if (/permission/i.test(`${error.code} ${error.message}`)) {
      throw new Error('PERMISSION_DENIED на multiData/inspectorNotes — правила з новим сховищем ще не задеплоєно (database.rules.json, CI на main)');
    }
    throw error;
  });
  const { patch, report } = planInspectorNotesMigration({ inspectorUid: INSPECTOR_UID, legacy, existing });
  const cards = Object.keys(legacy || {}).length;
  console.log(`старих нотаток інспектора: ${cards}; у новому сховищі вже: ${Object.keys(existing || {}).length}`);
  console.log(`план: перенести ${report.moved}, злити ${report.merged}, вже на місці ${report.alreadyThere}, порожніх зняти ${report.emptyRemoved}`);
  if (report.tooLong.length) console.log(`пропущено (довше ${TEXT_LIMIT} знаків): ${report.tooLong.join(', ')}`);
  if (!write) {
    console.log('лише звіт; для запису додайте --write');
    return;
  }
  const chunks = chunkPatchByCard(patch);
  for (const [index, chunk] of chunks.entries()) {
    await adminDbModule.update(adminDbModule.ref(db), chunk);
    console.log(`партія ${index + 1}/${chunks.length}: записів ${Object.keys(chunk).length}`);
  }
  const left = await read(`multiData/comments/${INSPECTOR_UID}`);
  const after = await read('multiData/inspectorNotes');
  const missing = Object.entries(patch)
    .filter(([pathKey, value]) => value && noteText(after?.[pathKey.split('/').pop()]) !== value.text)
    .map(([pathKey]) => pathKey.split('/').pop());
  console.log(`готово: у новому сховищі ${Object.keys(after || {}).length}; у старому лишилось ${Object.keys(left || {}).length}${report.tooLong.length ? ' (задовгі)' : ''}; розбіжностей ${missing.length}${missing.length ? `: ${missing.join(', ')}` : ''}`);
  if (missing.length) process.exitCode = 1;
};

if (require.main === module) {
  main().then(() => process.exit(process.exitCode || 0)).catch(error => {
    console.error(`FATAL ${error.code || ''} ${error.message}`.trim());
    process.exit(1);
  });
}

module.exports = { planInspectorNotesMigration, chunkPatchByCard, mergeTexts };
