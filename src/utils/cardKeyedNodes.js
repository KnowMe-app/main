import { inspectorNotePath } from './inspectorNotes';
import { pregnancyHistoryPath } from './pregnancyHistory';
import { pregnancyHistoryQueuePath } from './pregnancyHistoryQueue';
import { proposalDecisionsPath } from './proposalDecisions';

/**
 * Адмінські вузли, гілка яких лежить цілком під id картки й іде разом з нею.
 * Перелік мусить збігатись із `onCardDelete: "removeKeyed"` у каталозі вузлів
 * `functions/dataCatalog.json` — це стереже `cardKeyedNodes.test.js`. Сам
 * каталог у збірку сайту не потрапляє.
 */
export const cardKeyedAdminNodes = cardId => [
  { path: inspectorNotePath(cardId), label: 'нотатка інспектора' },
  { path: pregnancyHistoryPath(cardId), label: 'історія вагітностей' },
  { path: pregnancyHistoryQueuePath(cardId), label: 'мітка оновлення історії' },
  { path: proposalDecisionsPath(cardId), label: 'журнал рішень' },
];
