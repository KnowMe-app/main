import { get, push, ref, set } from 'firebase/database';

import { PROFILE_PROPOSAL_LIVE, usesUnifiedProposalStorage } from './profileProposalStoragePaths';

/**
 * Журнал рішень: хто з адмінів, коли й що прийняв, відхилив, опублікував чи
 * повернув авторові.
 *
 * Вузол окремий від журналу правок (`history`) навмисно. Той тримає лише
 * нерозсуджене: розглянута правка з нього зникає, а все, що лишилось, форма
 * показує як «попередню версію». Рішення поруч із правками повертались би в
 * чергу або стирались наступним рішенням про те саме поле.
 *
 * Читають і пишуть повні адміни, читає ще інспектор; запис незмінний. Іде геть
 * разом з карткою (`cardKeyedAdminNodes`) й акаунтом автора.
 */
export const PROPOSAL_DECISIONS_ROOT = `${PROFILE_PROPOSAL_LIVE}/decisions`;
export const proposalDecisionsPath = cardId => `${PROPOSAL_DECISIONS_ROOT}/${cardId}`;

// Форма адміна перечитує журнал, коли рішення з цієї вкладки справді записано.
export const PROPOSAL_DECISION_RECORDED_EVENT = 'km:proposal-decision-recorded';

const MAX_VALUE_LENGTH = 2000;
const toText = value => {
  if (value === undefined || value === null) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.trim().slice(0, MAX_VALUE_LENGTH);
};

const ACTIONS = {
  create: { accept: 'publish', reject: 'return' },
  update: { accept: 'accept', reject: 'reject', discard: 'reject' },
};

/** Запис журналу або `null`, коли рішення неповне. */
export const buildProposalDecision = ({
  operation, action, cardId, editorUserId, actorUid, fieldName, value, acceptedValue, replacement, at = Date.now(),
}) => {
  const recorded = ACTIONS[operation]?.[action];
  if (!recorded || !cardId || !editorUserId || !actorUid || (operation === 'update' && !fieldName)) return null;
  const decision = { cardId, operation, action: recorded, editorUserId, actorUid, at };
  if (operation === 'create') return decision;
  const submitted = toText(value);
  const accepted = action === 'accept' ? toText(acceptedValue) : '';
  const from = toText(replacement?.from);
  return {
    ...decision,
    fieldName,
    ...(submitted && { value: submitted }),
    // Адмін виправив пропозицію перед тим, як прийняти.
    ...(accepted && accepted !== submitted && { acceptedValue: accepted }),
    ...(from && { from }),
  };
};

/**
 * Рішення вже виконано, тож збій журналу його не скасовує й адмінові помилкою
 * не показується: повтор дії розсудив би правку вдруге.
 */
export const recordProposalDecision = async (database, input) => {
  const decision = buildProposalDecision(input);
  if (!decision || !usesUnifiedProposalStorage) return false;
  try {
    const root = proposalDecisionsPath(decision.cardId);
    await set(ref(database, `${root}/${push(ref(database, root)).key}`), decision);
    window.dispatchEvent(new CustomEvent(PROPOSAL_DECISION_RECORDED_EVENT, { detail: { cardId: decision.cardId } }));
    return true;
  } catch (error) {
    console.warn('[proposalDecisions] рішення не записано в журнал', { cardId: decision.cardId, action: decision.action, error });
    return false;
  }
};

/** Рішення про картку, найновіші першими. У старому сховищі журналу немає. */
export const loadProposalDecisions = async (database, cardId) => {
  if (!usesUnifiedProposalStorage || !cardId) return [];
  const snapshot = await get(ref(database, proposalDecisionsPath(cardId)));
  return Object.entries(snapshot.val() || {})
    .map(([id, decision]) => ({ id, ...decision }))
    .sort((a, b) => (b.at || 0) - (a.at || 0));
};
