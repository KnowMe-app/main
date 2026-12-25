'use strict';

const PROFILE_PROPOSAL_CONTROL = 'profileProposalControl';
const PROFILE_PROPOSAL_LIVE = 'multiData/profileProposals/live';
// Той самий шлях, що `PROFILE_DRAFT_CARDS_ROOT` у `src/utils/profileDraftCard.js`.
const PROFILE_DRAFT_CARDS = `${PROFILE_PROPOSAL_LIVE}/cards`;
// Те саме, що `PROPOSAL_DECISIONS_ROOT` у `src/utils/proposalDecisions.js`.
const PROFILE_PROPOSAL_DECISIONS = `${PROFILE_PROPOSAL_LIVE}/decisions`;

const UNIFIED_PROFILE_PROPOSAL_PATHS = Object.freeze({
  create: `${PROFILE_PROPOSAL_LIVE}/heads/create`,
  update: `${PROFILE_PROPOSAL_LIVE}/heads/update`,
  createHistory: `${PROFILE_PROPOSAL_LIVE}/history/create`,
  updateHistory: `${PROFILE_PROPOSAL_LIVE}/history/update`,
  owners: `${PROFILE_PROPOSAL_LIVE}/owners`,
  identityClaims: `${PROFILE_PROPOSAL_LIVE}/identityClaims`,
  byEditor: `${PROFILE_PROPOSAL_LIVE}/targetsByEditor`,
  contributors: `${PROFILE_PROPOSAL_LIVE}/contributors`,
});

const isMap = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const proposalWriter = control => {
  return isMap(control) && control.activeWriter === 'unified' ? 'unified' : null;
};

const shouldRecordProposalWrite = (control, eventTime) => {
  if (!proposalWriter(control)) return false;
  const writtenAt = Date.parse(eventTime);
  return Number.isFinite(writtenAt) && Number.isSafeInteger(control.activatedAt) && writtenAt > control.activatedAt;
};

// Виклик очищення працює щонайбільше 5 хвилин. Запас дає змогу повторити
// виклик після аварійного завершення, зберігаючи мітку для перевірки під час
// міграції. Заморожений режим нових міток не приймає.
const PROPOSAL_CLEANUP_LEASE_MS = 10 * 60 * 1000;

// Перший виклик транзакції RTDB отримує `null`, бо кеш порожній. `undefined`
// скасував би її ще до звірки із сервером, тож `null` повертаємо як є: SDK
// повторить виклик зі справжнім значенням. Чи мітку взято, каже `hasProposalCleanup`.
const claimProposalCleanup = (control, token, now) => {
  if (control === null) return null;
  if (!proposalWriter(control)) return undefined;
  const lease = control?.cleanupLease;
  if (lease && (!Number.isSafeInteger(lease.expiresAt) || lease.expiresAt > now)) return undefined;
  return {
    ...control,
    cleanupLease: { token, startedAt: now, expiresAt: now + PROPOSAL_CLEANUP_LEASE_MS },
  };
};

const releaseProposalCleanup = (control, token) => {
  if (control === null) return null;
  return control?.cleanupLease?.token === token ? { ...control, cleanupLease: null } : undefined;
};

const hasProposalCleanup = (control, token) => control?.cleanupLease?.token === token;

module.exports = {
  PROFILE_PROPOSAL_CONTROL,
  PROFILE_PROPOSAL_LIVE,
  PROFILE_DRAFT_CARDS,
  PROFILE_PROPOSAL_DECISIONS,
  UNIFIED_PROFILE_PROPOSAL_PATHS,
  claimProposalCleanup,
  hasProposalCleanup,
  proposalWriter,
  releaseProposalCleanup,
  shouldRecordProposalWrite,
};
