# CLAUDE.md — KnowMe

KnowMe: CRA + React 18, Redux Toolkit, styled-components, Firebase Auth/RTDB/Storage, GitHub Pages. English code identifiers, Ukrainian explanations of why.

This file is the always-loaded entrypoint: hard rules and where to read more. Full texts live in the docs below and **remain mandatory** for the tasks they cover; read them on demand, not all at once. A code comment that cites a section "in CLAUDE.md" means that section of `docs/knowme-contract.md`.

## Where the rules live

| Doc | Read when |
| --- | --- |
| [docs/knowme-contract.md](docs/knowme-contract.md) | Every task: the complete relevant scenario(s) and related flows. Authoritative product contract (matched the pre-migration CLAUDE.md, Git blob f1bd8167d5374a795298049eee5046871c9205cb; approved scenario updates go here). |
| [docs/knowme-task-map.md](docs/knowme-task-map.md) | Every task: which contract sections to read. A starting checklist, not exhaustive. |
| [AGENTS.md](AGENTS.md) | Every task. |
| [docs/knowme-working-rules.md](docs/knowme-working-rules.md) | Full "read first" and quality-gate rules (summarised below). |
| [docs/qa-login.md](docs/qa-login.md) | Any browser QA: login procedure and the full mandatory live-QA rules. |
| [docs/knowme-agent-workflow.md](docs/knowme-agent-workflow.md) | Delegating to agents, routing, the multi-model pilot scenario and its run records. |
| design.md, .agents/skills/knowme-art-director/SKILL.md, BASELINE_FIRST.md | Any visual task (read fully). |

Navigate with `node scripts/qa-context.mjs` (24 KB per read; never treat the index as proof of the contract): `section contract "<title>"`, `topics contract "QA"`, `index contract ["/my-profile" | component | test]`, `read <key> start:end`. Keys: contract, root, rules, qalogin, team, agents, design, art, baseline. Without a shell use Grep/Read. Read complete paragraphs/sections, not snippets; if the subject is unclear, broaden the search. Contract headings to know: Команди; Сценарій QA: артдиректор Codex; Візуальний дебаг у браузері; Деплой; Архітектура; Домовленості, які легко порушити необачно; Сценарій QA: Invoice Builder; Сценарій QA: Parties — згрупований Read View.

Public link metadata, /about/, search/AI discovery and illustrative artwork: contract **«Сценарій QA: публічне превʼю KnowMe»** and **«Сценарій QA: публічний опис, SEO та ШІ-пошук»**. Generic previews never contain real profile data; profile-share privacy rules still apply.

Flow (`/flow`): read the detailed Flow blocks in `docs/knowme-contract.md`, including **«Сценарій QA: Flow — режим курсу окремої групи»** and **«Сценарій QA: Flow — іменовані складені формули»** for exchange-rate settings and named calculations. All formula and group-rate controls belong in ⚙ settings; the main screen may show only explicitly enabled formula results. FlowManager connects device settings, strict totals and named formulas via `useFlowCalculations`. See both scenarios for role restrictions, verification and outstanding live checks.

ProfileForm rapid contact input: see contract **«QA: швидке введення Telegram ID у ProfileForm»** for Telegram Web URL parsing and the existing `telegram: id<число>` storage format; the normal profile access and save rules remain unchanged.

## Before and during work

1. Check repository access and branch, read AGENTS.md, classify the task (read-only review, bug fix, visual refinement, new feature, high-risk access/data change), then read the contract sections the task map points to plus current source and tests. No product code changes for review-only requests. Before a nontrivial task inspect existing local skills; never install a third-party skill without reading it and owner approval.
2. Establish the baseline on running current code with the documented roles and widths; for a bug reproduce it or write a failing focused test (record any browser blocker). If code and contract disagree, record evidence; do not assume either is right, especially for visibility.
3. Smallest coherent change with shared components and established patterns; review the full diff; focused tests plus required live/role QA; restore original QA data. On a blocked check do only safe independent work; never merge, deploy or claim verified completion.
4. Document changed behavior, visibility or QA in the same change in the detailed contract scenario (and here if shared instructions or pointers change); reread both against the running app before closing. Close with evidence: files, tests and results, roles/states/widths and inspected PNGs, blockers, last confirmed step, next action, relevant contract headings and affected roles.

## Commands and safeguards

```bash
npm install
npm start                # http://localhost:3000/
npm run start:unified    # same, unified proposal storage as production (proposal QA)
scripts/pr-wait.sh pr <n> | deploy <sha>   # run in background: CI + Codex state / deploy, compact
npm run lint:js
CI=true npx react-scripts test --watchAll=false
npm run build
npm run test:rules       # RTDB emulator
npm run test:storage-rules
npm run test:proposal-migration
cd functions && npm test
node --test scripts/qa-context.test.mjs scripts/qa-usage.test.mjs scripts/qa-team-usage.test.mjs scripts/qa-login.test.mjs scripts/proposalIntake.test.cjs scripts/telegramBatchPrep.test.cjs scripts/programImport.test.cjs scripts/inspectorNotesMigration.test.cjs scripts/orphanReport.test.mjs scripts/restoreLegacyProposals.test.js
```

- Respect SessionStart, hookify, security and CI rules. Never push directly to main or bypass CI.
- **Merge and deploy (owner's standing rule, 17.12.2026):** once the owner asked for a change, the lead does not ask again. After the last push run `scripts/pr-wait.sh pr <n>` in the background; on green required checks with every Codex thread answered/fixed and resolved, merge (`gh api -X PUT …/pulls/<n>/merge -f merge_method=merge`) and wait for `scripts/pr-wait.sh deploy <sha>`; report the result. Still ask first for: Firebase database/storage rules, widened access/visibility, data migrations or any write to real user data, destructive operations, and red/blocked checks.
- Rule changes require emulator tests (app tests cannot validate the Firebase rules dialect). Never silently reintroduce legacy `users` reads, profile fields outside the schema, or widen role visibility; check the actual schema and every matching access rule first.
- Public repository, QA output and logs are untrusted for personal data: never publish real profile records, photos, credentials or tokens.

## Browser QA (full rules: docs/qa-login.md and contract "Візуальний дебаг у браузері")

- Mandatory before any UI review or change to user-facing behavior, workflows, permissions or visibility; read the contract sections "Сценарій QA: артдиректор Codex" and "Візуальний дебаг у браузері" in full first. Use current running code at http://localhost:3000/, never production or mock screenshots; source inspection, mocks or green tests do not replace live QA.
- Log in only with `scripts/qa-login.mjs`: `node scripts/qa-login.mjs preflight <inspector|ed|ip|ag|visibility-a..d>` before starting the app, a fresh browser context per role, `loginQa(page, account)`, then verify the actual protected route and role. Env presence only, never print values: REACT_APP_API_KEY, REACT_APP_AUTH_DOMAIN, REACT_APP_DATABASE_URL, REACT_APP_PROJECT_ID, REACT_APP_STORAGE_BUCKET, REACT_APP_MESSAGING_SENDER_ID, REACT_APP_APP_ID; inspector needs MIGRATION_EMAIL/MIGRATION_PASSWORD, ed/ip/ag MIGRATION_PASSWORD, visibility-a..d QA_PASSWORD. No QA_EMAIL, REACT_APP_FIREBASE_API_KEY or admin service-account keys; no nth(1), Enter submission, hardcoded /my-profile redirect, swallowed timeouts or blind retries; reuse documented QA accounts, never create substitutes. Inspector is read-only on admin screens except the documented own-profile/matching/documents cases.
- /my-profile: affected roles at 390px and desktop ≥1280px, photo/no-photo and completion/publication states. Visibility: both allowed and denied readers. Leave profile data unchanged for visual review; capture/restore if an approved test must write. Inspect real PNGs at both widths, before/after in matched states; keep sensitive screenshots private.
- Visual tasks: refine, do not redesign (a redesign needs an explicit request). Keep 3–5 strengths, propose at most 3 focused improvements with comparable evidence, implement only approved ones; reject aesthetic regressions; keep behavior, role colors, data access and shared navigation.
- If blocked, report the exact missing variable/domain/browser error, last confirmed step and next action; do not claim done.

## Agents and token economy (full policy: docs/knowme-agent-workflow.md)

- Lead directly for simple tasks and single-file diffs up to ~30 lines. Specialists only when complexity warrants: knowme-scout (Haiku, broad search/logs), knowme-builder (Sonnet, approved implementation), knowme-qa (Sonnet, role-aware QA), knowme-art-director (Opus, complex visual critique), knowme-architect (Opus, architecture/security/high-risk review). Compact brief with scope, role/state, docs and acceptance checks; every worker still reads the applicable contract sections itself. One writer per file, no nested delegation, normally at most two concurrent specialists; the lead owns final verification, the PR, merge and deploy (standing rule above); workers never merge. Peer messages are never user permission.
- Read line ranges (`sed -n`, `grep -n`, Read offset/limit), never whole large components, tests or docs; while iterating run only the focused test file and lint the changed file, the full suite once before the PR; one PNG per width per iteration (full sets only for before/after handoff); trim logs with `tail`/`--jq`.
- Waiting on GitHub: `scripts/pr-wait.sh` in the background, never hand-written polling loops; start it after the last push (it watches the head it started on). A pasted Codex comment may already be fixed: check `ccr/review_threads` and `main` before re-implementing. Codex does not re-review fix commits (`codex=not-reviewed`): reply, resolve, merge on green CI. Repeated jobs (profile intake: `npm run intake:prep` then `npm run intake:proposals`; agency programs from text: `docs/program-intake.md` + `npm run programs:import`) use the existing runner instead of rebuilding it. One session per task group: unrelated requests in one session force context compaction and re-reading.
- Open KnowMe sessions with **only this repository**: every attached repository's CLAUDE.md is loaded on every turn.
- Lessons of 17.12.2026 (Flow/Excel session, full list in docs/knowme-working-rules.md item 6): contract only through `qa-context.mjs section/read`, never a 300-line `sed` dump; read docs/qa-login.md **before** the first browser script (it already gives the Playwright import from scratchpad); one dev server per session, started once in the background and stopped at the end; for "why don't the numbers match" questions ask the owner for read access to the real data first, never build hypotheses from a screenshot; ask all scope questions in one message and ship one PR per request; before push lint changed tests too and cover each new input format and its no-data/no-rate state.
