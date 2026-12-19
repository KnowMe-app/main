/**
 * Доводить до бази рішення адміна про пропозицію редактора («ОК» / «×»),
 * покладене на пристрій (`utils/adminOverlayPendingDecisions`).
 *
 * Одна черга на вкладку: рішення про той самий шар редактора йдуть
 * транзакціями по одному й тому самому запису, і паралельні запити
 * перебивали б одне одного конфліктом ревізії. Живе «ОК» з форми й досилання
 * після перезавантаження стають у ту саму чергу.
 *
 * Досилання (`fresh`) перечитує шар редактора: знімок, з яким адмін натискав
 * «ОК», міг уже змінитись — зокрема через перерване захоплення пропозиції
 * (`reviewClaim`) тим самим рішенням до перезавантаження. Якщо значення в шарі
 * вже немає, рішення вважається виконаним (`gone`): його прийняла чи зняла
 * попередня спроба або інший адмін.
 *
 * Результат кожного рішення форма дізнається з події
 * `ADMIN_OVERLAY_DECISION_EVENT`: відкрита картка ставить записане значення
 * (і ревізію чернетки), а при відмові повертає поле й рядок пропозиції.
 */
import { readOverlayRecord, splitOverlayReviewChange } from './multiAccountEdits';
import { previewOverlayApproval } from './profileOverlayReview';
import { profileProposalService } from './profileProposalRepository';
import { isRetryableOutboxError } from './writeOutbox';
import { forgetOverlayDecision, listOverlayDecisions } from './adminOverlayPendingDecisions';

export const ADMIN_OVERLAY_DECISION_EVENT = 'knowme:admin-overlay-decision';

let queue = Promise.resolve();
const inFlight = new Map();

/**
 * Поставити задачу в спільну чергу рішень. Попередня відмова чергу не
 * зупиняє.
 */
export const enqueueOverlayTask = task => {
  const run = queue.catch(() => {}).then(task);
  queue = run.catch(() => {});
  return run;
};

const errorText = error => `${error?.code || ''} ${error?.message || ''}`.toLowerCase();

/**
 * Збій, після якого рішення треба дослати пізніше: немає звʼязку, запит
 * обірвано. Відмова правил чи конфлікт ревізії — остаточні.
 */
export const isTransientOverlayDecisionError = error => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (error?.code === 'NETWORK_ERROR') return true;
  if (isRetryableOutboxError(error) || (error?.cause && isRetryableOutboxError(error.cause))) return true;
  const text = `${errorText(error)} ${errorText(error?.cause)}`;
  return text.includes('failed to fetch') || text.includes('timeout') || text.includes('timed out');
};

/**
 * Значення поля, яке форма показує одразу після «ОК». Без знімка шару (стара
 * пропозиція) — поточне значення: запис однаково відмовить конфліктом.
 */
export const previewOverlayDecisionValue = (decision, current) => {
  if (!decision || decision.action !== 'accept') return current;
  try {
    return previewOverlayApproval({
      record: decision.expectedCurrent,
      fieldName: decision.fieldName,
      value: decision.value,
      acceptedValue: decision.acceptedValue,
      replacement: decision.replacement,
      current,
    });
  } catch {
    return current;
  }
};

const dispatch = detail => {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(ADMIN_OVERLAY_DECISION_EVENT, { detail }));
  } catch (error) {
    console.warn('[adminOverlayDecisionRunner] decision event failed', error);
  }
};

const conflict = () => Object.assign(new Error('REVISION_CONFLICT'), { code: 'REVISION_CONFLICT' });

const settleInBackend = async (decision, { fresh }) => {
  let expectedCurrent = decision.expectedCurrent;
  if (fresh) {
    const record = await readOverlayRecord({ editorUserId: decision.editorUserId, cardUserId: decision.cardUserId });
    const { settledChange } = record
      ? splitOverlayReviewChange(record, decision.fieldName, decision.value, decision.replacement)
      : { settledChange: null };
    if (!settledChange) return { status: 'gone' };
    expectedCurrent = record;
  }
  if (!expectedCurrent) throw conflict();
  const result = await profileProposalService.reviewDraft({
    operation: 'update',
    editorUserId: decision.editorUserId,
    cardUserId: decision.cardUserId,
    fieldName: decision.fieldName,
    value: decision.value,
    acceptedValue: decision.acceptedValue,
    replacement: decision.replacement,
    expectedCurrent,
    action: decision.action === 'accept' ? 'accept' : 'reject',
  });
  if (!result) throw conflict();
  return { status: 'settled', result };
};

/**
 * Виконати рішення з пристрою: `{ key, at, decision }` з
 * `rememberOverlayDecision` / `listOverlayDecisions`. Повертає
 * `{ status: 'settled' | 'gone' | 'failed' | 'pending', result?, error? }`.
 * Знімає рішення з пристрою на всьому, крім `pending`.
 */
export const runOverlayDecision = (uid, item, { fresh = false } = {}) => {
  const flightKey = `${item.key}@${item.at}`;
  if (inFlight.has(flightKey)) return inFlight.get(flightKey);

  const run = enqueueOverlayTask(async () => {
    const { decision } = item;
    try {
      const outcome = await settleInBackend(decision, { fresh });
      // Спершу подія, потім знімання з пристрою: форма ховає рядок пропозиції
      // ще до того, як фільтр «рішення чекає» перестане його ховати.
      dispatch({ ...outcome, decision });
      forgetOverlayDecision(uid, item.key, item.at);
      return outcome;
    } catch (error) {
      if (isTransientOverlayDecisionError(error)) {
        return { status: 'pending', error };
      }
      console.error('[adminOverlayDecisionRunner] decision failed', error);
      dispatch({ status: 'failed', decision, error });
      forgetOverlayDecision(uid, item.key, item.at);
      return { status: 'failed', error };
    }
  });
  inFlight.set(flightKey, run);
  run.finally(() => inFlight.delete(flightKey)).catch(() => {});
  return run;
};

/**
 * Дослати все, що лежить на пристрої: на відкритті картотеки (минула вкладка
 * могла закритись посеред ланцюжка) і щойно повернувся звʼязок.
 */
export const replayPendingOverlayDecisions = uid => {
  if (!uid) return Promise.resolve([]);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve([]);
  return Promise.all(listOverlayDecisions(uid).map(item => runOverlayDecision(uid, item, { fresh: true })));
};
