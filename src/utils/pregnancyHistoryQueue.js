/**
 * Мітка «дані картки оновились — перескласти історію вагітностей».
 *
 * Навіщо: історію (`multiData/pregnancyHistory`) складають з нотаток, а нові
 * факти приходять партіями (Telegram, Viber). Без мітки довелось би читати всю
 * колекцію, щоб знайти кілька десятків змінених карток. Мітка лежить окремим
 * вузлом, бо правила історії й нотатки не приймають зайвих полів. Ставить її
 * `scripts/proposalIntake.cjs`, знімає `npm run history:queue -- done <id>`
 * після оновлення історії. Видимість — та сама, що в історії.
 *
 *   { updatedAt: 1797600000000, keys: 'delivery,loss', source: 'tg27_…' }
 */
export const PREGNANCY_HISTORY_QUEUE_ROOT = 'multiData/pregnancyHistoryQueue';
export const pregnancyHistoryQueuePath = cardId => `${PREGNANCY_HISTORY_QUEUE_ROOT}/${cardId}`;

const listOf = value => String(value ?? '').split(',').map(item => item.trim()).filter(Boolean);
const union = (left, right, limit) => {
  const all = [...new Set([...listOf(left), ...listOf(right)])];
  while (all.join(',').length > limit) all.shift();
  return all.join(',');
};

/** Нова мітка поверх наявної: ключі й джерела додаються, дата — новіша. */
export const mergeQueueMark = (current, next) => {
  const keys = union(current?.keys, next?.keys, 500);
  const source = union(current?.source, next?.source, 500);
  return {
    updatedAt: Math.max(Number(current?.updatedAt) || 0, Number(next?.updatedAt) || 0) || Date.now(),
    ...(keys ? { keys } : {}),
    ...(source ? { source } : {}),
  };
};

/** Дубль закривають: його мітка переходить на отримувача разом з нотаткою. */
export const planQueueMarkTransfer = ({ sourceCardId, targetCardId, source, target }) => (
  source && sourceCardId && targetCardId && sourceCardId !== targetCardId
    ? { [pregnancyHistoryQueuePath(targetCardId)]: mergeQueueMark(target, source), [pregnancyHistoryQueuePath(sourceCardId)]: null }
    : {}
);
