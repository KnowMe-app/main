# KnowMe — full working rules (read first, quality gates)

Moved verbatim from root CLAUDE.md on 03.12.2026 so the always-loaded file stays small (owner: «почистити CLAUDE»). These rules remain mandatory; CLAUDE.md keeps the compact summary and points here.

### Read first — full contract is mandatory

[docs/knowme-contract.md](docs/knowme-contract.md) is the detailed, authoritative KnowMe product contract. At migration it matched the previous main CLAUDE.md byte-for-byte (historical Git blob f1bd8167d5374a795298049eee5046871c9205cb); subsequent approved scenario updates belong in the detailed contract. This compact entrypoint is NOT a replacement for reading the relevant complete sections. Do not auto-import the full document into every agent's context.

Before work, check repository access and current branch, read AGENTS.md, classify the task, then use [docs/knowme-task-map.md](docs/knowme-task-map.md) to locate and read the complete relevant scenario and related workflows in the detailed contract. Inspect current source and tests before editing. Read complete paragraphs/sections, not just search snippets. If the subject is unclear, broaden the search rather than skipping a rule. Document changed behavior, visibility or QA in the same change in the detailed scenario and update this CLAUDE.md when shared instructions or scenario pointers change. Reread both before closing. No pre-migration product contract rule was deleted by this migration.

- `node scripts/qa-context.mjs section contract "Візуальний дебаг у браузері"` — full Markdown section by unique title/prefix; if oversized, read the reported entire range in parts.
- `node scripts/qa-context.mjs topics contract "QA"` — named QA and bold-rule labels; read complete blocks, not just the index.
- `node scripts/qa-context.mjs index contract` — major headings with line numbers.
- `node scripts/qa-context.mjs index contract "/my-profile"` (or route/component/test name, e.g. matching, publication, Invoice Builder, visibility, Firebase).
- `node scripts/qa-context.mjs read contract start:end` — real inclusive line numbers; split long passages. Search by synonyms and relevant shared code. The 24 KB limit is per read, not a limit on required reading.
- For the compact entrypoint use key root; for agent routing use team. Never use the index alone as proof of the contract.
- Before a nontrivial task inspect existing local skills per detailed contract's find-skills instructions. Read any third-party skill before installation and obtain owner approval; do not install automatically.

When shell tools are unavailable, use Grep/Read to find the same sections. The map is a starting checklist, not exhaustive. Report relevant contract headings/files and affected roles in the task handoff.

Detailed sections: Команди; Сценарій QA: артдиректор Codex; Візуальний дебаг у браузері; Деплой; Архітектура (matchingCards/RTDB, privacy, cache, search, feed traffic, agency/clinic programs); Домовленості, які легко порушити необачно (auth, profile, matching, navigation and related product decisions); Сценарій QA: Invoice Builder; Сценарій QA: Parties — згрупований Read View. These are not exclusive; search related flows across the document.

### Execution and quality gates

1. Understand the requested outcome and constraints; classify as read-only review, bug fix, visual refinement, new feature, or high-risk access/data change. Identify success checks, existing behavior to preserve and affected workflows. Do not change product code for review-only requests.
2. Before editing a user-facing flow, establish the baseline on the running current code using the documented roles and widths. For a bug, reproduce it or provide a failing focused test with the browser blocker explicitly recorded; for visual refinement, follow the separate approval gate below. Do not redesign or widen scope on your own. If code and contract disagree, record evidence; do not silently assume the code or stale documentation is correct, especially for visibility.
3. Implement the smallest coherent change using shared components and established patterns. Check the full diff for unintended changes, then run focused regression tests and required live/role QA; confirm original QA data is restored. On a blocked check, continue only safe independent work; do not merge, deploy or claim verified completion.
4. Close with evidence: changed files, tests and results, roles/states/widths and inspected PNGs when relevant, remaining blockers, last confirmed step and next action. Update the detailed scenario and reread it against the running app; rerun discrepancies. Report findings instead of speculative fixes. Avoid repeated broad searches, duplicate tests and repetitive narration.
5. Token economy: read line ranges (`sed -n`, `grep -n`, Read offset/limit), never whole large components or tests already summarized; while iterating run only the focused test file and lint the changed file, the full suite once before the PR; view one representative PNG per width per iteration (full sets only for before/after handoff); do not print long logs, use `tail`/`--jq`; do not spawn agents for single-file changes. Open sessions with only the repositories the task needs: every attached repository's CLAUDE.md is loaded on every turn.
6. Lessons from the 17.12.2026 Flow/Excel session (owner asked for a retrospective; each item cost a wasted round or large output):
   - A 313-line `sed -n` over the contract produced a 33 KB dump that was saved to a file and read again. Use `qa-context.mjs section contract "<title>"` or `read contract a:b` with ranges ≤150 lines.
   - Browser scripts were written before reading docs/qa-login.md and failed twice (`ERR_MODULE_NOT_FOUND`, then a missing scratchpad directory). Read qa-login.md first; it gives the Playwright import for scripts outside the repository. Create the scratchpad directory in the same command that writes the script.
   - The dev server was started three times with a 40–45 s wait each. Start it once in the background, reuse it for every check and stop it at the end.
   - Live QA that could not show the change (empty own Flow, monobank/bank.gov.ua blocked) was repeated per iteration. Record the blocker once and take one PNG pair per PR, not per iteration.
   - A data question («чому цифри не збігаються») was first answered by guessing from a screenshot and Excel; the real records changed the conclusions. Ask the owner at the first step for read-only access to the real data (documented inspector login, output kept in the scratchpad and deleted afterwards), then answer once.
   - Follow-up scope was offered one item at a time (rate under the equivalent → formula option → currency entries → subgroup rates), producing two PRs, two full test runs and two deploys. Ask all open scope questions in one message and ship one PR per request.
   - Two Codex findings (dated `$40000` input, dollar row without a rate) and one lint error in a new test cost an extra commit and CI round. Before push lint every changed file, tests included, and add a focused test for each new input form and its no-data/no-rate state.
   - Final answers repeated long tables already given. Report only what changed since the previous message.
