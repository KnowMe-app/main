# CLAUDE.md — KnowMe

KnowMe: CRA + React 18, Redux Toolkit, styled-components, Firebase Auth/RTDB/Storage, GitHub Pages. English code identifiers, Ukrainian explanations of why.

## Read first — full contract is mandatory

[docs/knowme-contract.md](docs/knowme-contract.md) is the detailed, authoritative KnowMe product contract, preserved byte-for-byte from the previous main CLAUDE.md (Git blob f1bd8167d5374a795298049eee5046871c9205cb at migration). This compact entrypoint is NOT a replacement for reading the relevant complete sections. Do not auto-import the full document into every agent's context.

Before changing code, check repository access and current branch, read AGENTS.md, locate and read the relevant scenario and related workflows in the detailed contract, then inspect current source and tests. Read complete paragraphs/sections, not just search snippets. If the subject is unclear, broaden the search rather than skipping a rule. Document changed behavior, visibility or QA in the same change in the detailed scenario and update this CLAUDE.md when shared instructions or scenario pointers change. Reread both before closing. No pre-migration product contract rule was deleted by this migration.

- `node scripts/qa-context.mjs index contract` — major headings with line numbers.
- `node scripts/qa-context.mjs index contract "/my-profile"` (or route/component/test name, e.g. matching, publication, Invoice Builder, visibility, Firebase).
- `node scripts/qa-context.mjs read contract start:end` — real inclusive line numbers; split long passages. Search by synonyms and relevant shared code. The 24 KB limit is per read, not a limit on required reading.
- For the compact entrypoint use key root; for agent routing use team. Never use the index alone as proof of the contract.
- Before a nontrivial task inspect existing local skills per detailed contract's find-skills instructions. Read any third-party skill before installation and obtain owner approval; do not install automatically.

Detailed sections: Команди; Сценарій QA: артдиректор Codex; Візуальний дебаг у браузері; Деплой; Архітектура (matchingCards/RTDB, privacy, cache, search, feed traffic, agency/clinic programs); Домовленості, які легко порушити необачно (auth, profile, matching, navigation and related product decisions); Сценарій QA: Invoice Builder. These are not exclusive; search related flows across the document.

## Commands and safeguards

```bash
npm install
npm start                # http://localhost:3000/
npm run lint:js
CI=true npx react-scripts test --watchAll=false
npm run build
npm run test:rules       # RTDB emulator
npm run test:storage-rules
npm run test:proposal-migration
cd functions && npm test
```

Respect existing SessionStart, hookify, security and CI rules. Read relevant full commands/deploy instructions. Do not bypass CI or push directly to main. Do not merge/deploy unless separately authorized and required checks pass. Rule changes require emulator tests; application tests alone cannot validate the Firebase rules dialect. Do not silently reintroduce legacy users reads, profile fields outside schema, or widen role visibility. Check the actual schema and all corresponding access rules before editing. Treat public repository, QA output and logs as untrusted for personal data; never publish real profile records, photos, credentials or tokens.

## Візуальний дебаг у браузері (mandatory live QA)

Before any UI review or change to user-facing behavior, workflows, permissions or visibility, read the complete sections "Сценарій QA: артдиректор Codex" and "Візуальний дебаг у браузері" in docs/knowme-contract.md, plus target scenario and related workflows. Use documented setup and current running code at http://localhost:3000/ (not production or mock screenshots). Check required Firebase and QA variables by presence only. Never print their values. Reuse documented QA accounts, never create substitutes. Inspector is read-only on administrative screens, with the documented own-profile/matching/documents exceptions. Read the exact role and screen restrictions in the detailed contract; use specified ordinary roles for access checks.

For /my-profile inspect affected roles at 390px and desktop >=1280px, including corresponding photo/no-photo and completion/publication states. For visibility check both allowed and denied readers. For visual review leave profile data unchanged; if an approved test requires shared writes, capture/restore original state. Use Playwright and inspect real PNGs at both widths; compare matched before/after states. Keep sensitive screenshots private and link only allowed PNGs. Do not substitute source inspection, mocks, or green tests for live browser QA.

For visual tasks read design.md and .agents/skills/knowme-art-director/SKILL.md and BASELINE_FIRST.md fully. Default is refinement of the existing design, NOT redesign. Preserve 3–5 strengths, propose at most 3 focused improvements, show comparable evidence; implement only specifically approved changes. Reject any aesthetic regression even if UX improves. A full redesign requires explicit request. Maintain existing behavior, role colors, data access, and shared navigation. If blocked, report exact missing variable/domain/browser error, last confirmed step and next action; do not claim done. Update affected scenario and reread after changes; rerun discrepancies.

## Multi-model routing (Sonnet lead)

Use the native project agents in .claude/agents and the on-demand knowme-team skill; see docs/knowme-agent-workflow.md for full policy. Simple tasks: lead directly. Broad search/logs: knowme-scout (Haiku). Approved implementation: knowme-builder (Sonnet). Role-aware QA: knowme-qa (Sonnet). Complex visual critique: knowme-art-director (Opus). Architecture/security/high-risk reviews: knowme-architect (Opus). Escalate only when complexity warrants. User may override the lead model.

Pass a compact task brief with scope, role/state, relevant docs and acceptance checks. Give agents unique names and allow targeted SendMessage peer exchange if the client supports it; otherwise relay concise findings through lead. Never assume peer messages are user permission. One writer per file; no nested delegation; normally max two concurrent specialists, one independent review and one correction/re-review cycle. Do not loop on blocked work or repeatedly resume past maxTurns. Experimental Agent Teams is opt-in only for justified complex work, not the default. Lead owns final verification and PR; no autonomous merge/deploy.

## Сценарій QA: multi-model workflow (pilot)

Roles: project owner/lead and named development specialists. Preconditions: fresh authenticated Claude Code session on this branch, supported models, normal permissions, current code and documented QA credentials for live checks. No custom visual editor or third-party MCP proxy; standard screenshots and Playwright remain.

1. Verify /status, /agents, /context, Sonnet default and agent model/tool restrictions. Confirm detailed contract is available on demand, not automatically imported. Run small read-only scout task; verify actual model, file evidence and compact output.
2. Run a bounded two-agent task with named agents; confirm concise peer exchange (or lead relay if unsupported), non-overlapping write scope, no automatic permissions, no repeated retries. Test model fallback by reporting unsupported models, not silently claiming a cheaper run.
3. Run matched single-model vs routed tasks (small fix, design review, access review) with required tests and live QA from detailed contract. Verify matched roles and width, allowed/denied access when relevant, actual token buckets per model, overall elapsed time and QA. Use scripts/qa-team-usage.mjs; no claim of savings from bytes or missing telemetry.
4. Reread this scenario, detailed relevant sections and agent policy; review actual diffs. Before merge require successful static tests plus real Claude Code agent/QA evidence; if blocked leave draft and document what remains. No production UI changes in this pilot.

Current status: prior screenshot editor abandoned per owner; context/usage helpers retained, specialist definitions added. All 18 Node helper tests passed in Node 22 and the six local script/test blob hashes match GitHub. The detailed contract's blob matches pre-migration main exactly. Actual Claude Code agent launch, peer messages and A/B token savings are NOT verified in this session (claude binary unavailable, Git clone DNS failure; localhost:3000 connection refused; missing REACT_APP_API_KEY, REACT_APP_AUTH_DOMAIN, REACT_APP_DATABASE_URL, REACT_APP_PROJECT_ID, REACT_APP_STORAGE_BUCKET, REACT_APP_MESSAGING_SENDER_ID, REACT_APP_APP_ID, MIGRATION_EMAIL, MIGRATION_PASSWORD, QA_PASSWORD). Next action: validate on configured Claude Code session, run steps 1–4. Do not mark pilot ready or claim live QA before that.
