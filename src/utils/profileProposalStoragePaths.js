export const PROFILE_PROPOSAL_CONTROL = 'profileProposalControl';
export const PROFILE_PROPOSAL_LIVE = 'multiData/profileProposals/live';

// Єдине сховище пропозицій. Старі вузли `multiData/edits…` і
// `multiData/profileMutation…` видалено 25.12.2026 (`docs/data-layer-rebuild-plan.md`, етап 6).
export const profileProposalPaths = Object.freeze({
  create: `${PROFILE_PROPOSAL_LIVE}/heads/create`,
  update: `${PROFILE_PROPOSAL_LIVE}/heads/update`,
  createHistory: `${PROFILE_PROPOSAL_LIVE}/history/create`,
  updateHistory: `${PROFILE_PROPOSAL_LIVE}/history/update`,
  owners: `${PROFILE_PROPOSAL_LIVE}/owners`,
  identityClaims: `${PROFILE_PROPOSAL_LIVE}/identityClaims`,
  byEditor: `${PROFILE_PROPOSAL_LIVE}/targetsByEditor`,
  contributors: `${PROFILE_PROPOSAL_LIVE}/contributors`,
});
