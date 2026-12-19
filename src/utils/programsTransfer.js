/**
 * Програми в таблиці порівняння ⇆ (`btnCompare`).
 *
 * Програми — не поле анкети, а окремий вузол `multiData/programs/{uid}`, тож
 * при злитті дубліката вони в таблицю не потрапляли й лишались на картці,
 * яку далі видаляють. Тут — чиста частина: як програму підписати в клітинці,
 * коли дві програми «та сама», і як дописати програми дубліката до
 * отримувача, нічого в нього не стерши.
 */

import {
  listPrograms,
  MAX_PROGRAMS,
  normalizeProgram,
  PROGRAM_TYPE_LABELS,
  programHeadlinePay,
  programsToRecord,
} from './donorPrograms';

const PROGRAM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;

/** Усі програми картки, разом зі схованими й незаповненими. */
export const listComparisonPrograms = items => listPrograms(items, { includeHidden: true });

/**
 * Зміст програми без її місця: `id` і `order` у двох картках різняться, хоча
 * програма та сама (дубліката завели тим самим текстом).
 */
export const programSignature = program => {
  const normalized = normalizeProgram(program, program?.id || 'p');
  if (!normalized) return '';
  const { id, order, ...content } = normalized;
  return JSON.stringify(content);
};

export const describeComparisonProgram = program => {
  const type = PROGRAM_TYPE_LABELS[program?.type] || program?.type || '';
  const pay = programHeadlinePay(program);
  const amount = pay?.amount ? `${pay.amount} ${pay.currency || ''}`.trim() : '';
  return [type, program?.name, program?.location, amount]
    .map(part => String(part || '').trim())
    .filter(Boolean)
    .join(' · ') + (program?.hidden ? ' (схована)' : '');
};

const uniqueProgramId = (id, taken) => {
  const base = PROGRAM_ID_PATTERN.test(String(id || '')) ? String(id) : 'p';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, 40 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
};

/**
 * Дописує програми дубліката після програм отримувача.
 *
 * Отримувач нічого не втрачає: його програми лишаються першими й незмінними,
 * а з дубліката додаються лише ті, яких у нього ще немає за змістом. Збіг
 * `id` з іншою програмою отримувача дає новий `id`, а не перезапис. Понад
 * `MAX_PROGRAMS` не пишемо частково — кидаємо, щоб адмін вирішив сам.
 */
export const mergeProgramsForTransfer = (sourceItems, targetItems) => {
  const target = listComparisonPrograms(targetItems);
  const source = listComparisonPrograms(sourceItems);
  const signatures = new Set(target.map(programSignature));
  const taken = new Set(target.map(program => program.id));
  const added = [];
  source.forEach(program => {
    const signature = programSignature(program);
    if (signatures.has(signature)) return;
    signatures.add(signature);
    const id = uniqueProgramId(program.id, taken);
    taken.add(id);
    added.push({ ...program, id });
  });
  const total = target.length + added.length;
  if (total > MAX_PROGRAMS) {
    throw new Error(`разом було б ${total} програм, а на картці може бути не більше ${MAX_PROGRAMS}`);
  }
  return { items: programsToRecord([...target, ...added]), added };
};
