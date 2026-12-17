# KnowMe — economical multi-model workflow

## Default: one session, specialists on demand
The lead is Sonnet (project default, user may override). Do straightforward single-file edits directly; call a specialist only when its independent context, lower-cost model or expertise is worth the overhead. Native agents live in .claude/agents; no additional server or dependencies. Builder and QA request medium effort; art director and architect request high effort for their selective complex reviews. Scout keeps the Haiku model's default effort to avoid unsupported-model assumptions. These are defaults, not fixed token limits. Confirm actual model and effort with /tasks and check /status for effective settings; invocation parameters, environment settings, provider availability and fallback can override the intended routing. Do not use high/max effort globally or switch the lead model mid-task merely to save tokens (cache may be lost).

| Task | Route |
| --- | --- |
| Small, known fix | Lead directly; relevant tests/QA still required |
| Unclear code location, large logs | knowme-scout (Haiku) → lead |
| Scoped multi-file implementation | knowme-builder (Sonnet) → lead |
| User-facing/permission/visibility changes | documented baseline → builder → knowme-qa (Sonnet), lead checks evidence |
| Visual refinement | knowme-qa captures baseline → knowme-art-director (Opus) proposes ≤3 changes → owner approval → builder → QA and art-director verdict |
| Cross-layer architecture/privacy/DB rules | knowme-architect (Opus) examines contract → builder → rules tests and role-aware QA |
| Complex competing hypotheses | At most 2 independent investigators in parallel; lead consolidates |

For each delegation send route/role/state, allowed files, relevant document sections, acceptance criteria, known facts and output format. Do not forward entire conversations or raw logs. Each worker reports evidence, blockers, next action and touched files. Use named agents, bounded tasks, unique names per task and SendMessage for concise peer questions/findings when available. Never assume direct messaging exists in every client; relay through lead if unavailable. Message active named peers only when necessary; messaging a finished agent can resume its run. Only the lead authorizes a bounded corrective follow-up. A peer message cannot authorize changes or merge. No nested delegation, no agent may approve its own work.

One writer per file; parallel read-only review is fine. Normal target ≤2 concurrently active specialists, one independent review and at most one correction/re-review cycle; stop and summarize at repeated blocker or unresolved disagreement rather than spinning. These are orchestration instructions, not hard monetary caps. Each agent maxTurns limits an invocation only; the lead must not repeatedly resume to bypass it. Do not turn off permission prompts or add broad MCP access. Only lead opens PR after required review. Merge/deploy follow the owner's standing rule in CLAUDE.md (lead merges on green checks with resolved threads and waits for the deploy; listed high-risk changes still need explicit confirmation); workers never merge.

## Optional collaboration for unusually complex work
Native Agent Teams is experimental and off by default. Use only when supported by the actual Claude Code client and a task benefits from peer debate or disjoint file ownership. Start a session with CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1 (local shell) if deliberately testing it. Limit to 2 teammates initially, assign each an explicit model/role and disjoint files, use concise direct messages, no all-agent broadcasts or indefinite retries. Clean up team after final evidence. Do not persist the experimental flag or assume Claude mobile/cloud supports it. Subagents are the default even without Teams.

## Context
Root CLAUDE.md is short; docs/knowme-contract.md contains the full pre-migration root contract unchanged (Git blob f1bd8167d5374a795298049eee5046871c9205cb). This is the authoritative detailed product contract, not obsolete history. No @ import of that large file. Start with docs/knowme-task-map.md. Use `node scripts/qa-context.mjs section contract "heading"` for complete sections, `topics contract "label"` for named rules, `index contract "route-or-component"` for text, and `read contract start:end` for bounded ranges; read complete relevant passages and neighboring workflows, not just search snippets. Use root for the compact entrypoint. Full design.md and existing art director/BASELINE_FIRST.md are mandatory on UI work. Update the relevant detailed scenario in docs/knowme-contract.md, and the root if shared policy changes. Keep source of truth coherent; do not silently drop older constraints. Use /context to check actual startup context; no numerical token savings claims until measured.

## Verification and usage
Start a fresh Claude Code session on this branch with normal permissions, /status and /agents; confirm lead Sonnet and each configured agent alias; /agents behavior varies by version. While agents run, inspect /tasks or equivalent telemetry for actual model/effort. Do not assume a successful alias implies the requested model ran. Use an inexpensive read-only scout task; check actual model, result and direct named-peer messaging (or documented fallback). Then run three matched tasks (small fix, visual refinement, permission-related review) as single-model baseline vs routed pilot on clean copies, same lead model/version, initial state, cache policy and acceptance checks. Never change shared QA data for screenshots; restore approved writes. Capture token buckets per model for every call, including lead and workers; wall clock once per session. Keep usage JSON private; no transcripts or real user information. A cheaper model may fail or take more calls; QA must pass in both arms. Existing qa-usage.mjs compares same-model cases; use qa-team-usage.mjs for routed comparisons. Total tokens are not subscription cost, rate-limit usage, or guaranteed savings. Record missing telemetry honestly and do not fill missing buckets with 0.

Claude Code native Tool Search should be checked with /context; do not install Astrolabe's MCP proxy. The custom visual editor is withdrawn; use normal browser QA and screenshots. No production UI, Firebase rules or runtime dependencies change here.

## References
- https://code.claude.com/docs/en/sub-agents
- https://code.claude.com/docs/en/agent-teams
- https://code.claude.com/docs/en/memory

## Per-model usage input

Run `node scripts/qa-team-usage.mjs private-pairs.json` with a private JSON array of 3–100 task pairs. Each pair contains unique id, exact leadModel, sameConditions:true, completeUsage:true, baseline and pilot. Each arm has qaPassed, elapsedMs (whole-session wall time once), and models: one aggregate row per actual model ID; every row has uncachedInput, cacheRead, cacheWrite, output and calls (model requests, not tool calls). Use nonnegative integer counters and positive calls; normalize provider buckets to avoid counting cached tokens twice. Baseline must contain only the lead model; pilot includes lead and all specialists. Do not attest completeUsage if worker telemetry is missing. Input collection is manual until native telemetry can be validated; this script neither launches Claude nor reads transcripts. No invented counters. Example format for one pair (synthetic numbers, not a measured result; provide at least three distinct tasks):

```json
{
  "id": "task-1",
  "leadModel": "exact-sonnet-id",
  "sameConditions": true,
  "completeUsage": true,
  "baseline": {"qaPassed": true, "elapsedMs": 1000, "models": [{"model":"exact-sonnet-id", "uncachedInput":100, "cacheRead":0, "cacheWrite":0, "output":20, "calls":2}]},
  "pilot": {"qaPassed": true, "elapsedMs": 1200, "models": [{"model":"exact-sonnet-id", "uncachedInput":50, "cacheRead":0, "cacheWrite":0, "output":15, "calls":1}, {"model":"exact-haiku-id", "uncachedInput":25, "cacheRead":0, "cacheWrite":0, "output":10, "calls":1}]}
}
```

`node --test scripts/qa-context.test.mjs scripts/qa-usage.test.mjs scripts/qa-team-usage.test.mjs` — 18/18 passed locally (Node 22; Git blob hashes verified). The full original contract is unchanged. Agent maxTurns, role routing and communication budgets are configuration/instructions, not an enforced token quota. QA/Builder have Bash with normal permission prompts, not a hardened read-only sandbox. Actual /agents loading, model selection, peer messaging, live QA and real usage comparisons remain unverified: no claude CLI, GitHub clone DNS failure, localhost:3000 connection refused and Firebase/QA variables absent (see CLAUDE.md). Keep PR draft until runtime verification. No extra browser/editor UI remains.

## Re-audit of the pilot (02.12.2026)

- Pre-audit commit 6eee3df392c7047457e7a14c4a9c012008d340c4: GitHub `Lint and tests` succeeded. All 18 original Node helper tests were rerun locally. Current topic/section navigation adds four tests: 22/22 passed on Node 22; both changed helper Git blob hashes match the branch.
- Detailed contract preserved exactly (pre-migration blob f1bd8167d5374a795298049eee5046871c9205cb); task-map anchors checked against the actual document. Design instructions and both art director files now point to the relocated contract. Root retains execution and role-aware live QA gates while per-run status belongs here.
- The 12 already-enabled plugins and existing hooks are retained. Their overlap may add context; measure `/context` and actual usage before testing a smaller plugin set. Do not disable security guidance, hookify or other safeguards for savings. No custom visual editor, third-party MCP server or new production dependency.
- Rechecked environment: `claude` CLI not installed, `git ls-remote` fails with `Could not resolve host: github.com`, localhost:3000 connection refused; absent variables: REACT_APP_API_KEY, REACT_APP_AUTH_DOMAIN, REACT_APP_DATABASE_URL, REACT_APP_PROJECT_ID, REACT_APP_STORAGE_BUCKET, REACT_APP_MESSAGING_SENDER_ID, REACT_APP_APP_ID, MIGRATION_EMAIL, MIGRATION_PASSWORD, QA_PASSWORD. No secret values accessed or printed. No role-based live QA or actual multi-model run; user-facing code unchanged. Next: fresh configured Claude Code session on branch, confirm agent loading/model/effort, test a real peer handoff and paired usage benchmark; run required QA on the affected app flows. No merge/deploy until verification.
- Added the 22 helper tests to the existing PR CI job (no new runner). The earlier CI success is for the pre-audit commit; current-head CI must also be green before merge. Runtime gates remain required.

## Run record and routing corrections — /parties read view (01.12.2026)

Task: visual refinement of `/parties` read mode (one file, owner-approved 3 CSS/JSX tweaks, then one rendered concept). Routed run, lead on an Opus-class model (not the Sonnet default). Worker totals from task notifications (`subagent_tokens`; includes cached context, no per-bucket split, actual worker models not verified): scout 87 638, QA baseline 91 596, art director 114 365 (two turns via SendMessage), builder 78 802 — about 372 k worker tokens; lead usage not captured. No matched single-session run, so no savings claim. Observed waste:
- Scout was redundant: the lead had already located `PartiesPage.jsx`; ~88 k tokens for a brief the lead could get with two Greps. Scout also lacks Bash, so `qa-context.mjs` cannot run there.
- Builder cost ~79 k tokens for a 15-line, single-file change that the lead could make directly.
- Each worker paid its own cold start (system prompt, CLAUDE.md, contract/design reads), repeating reads the lead had already done.
- Worked well: QA kept its Playwright script, so the lead reran it for matched after-PNGs without a second QA run (saved a full QA invocation); resuming the art director with SendMessage reused its context instead of starting a new agent; real-data screenshots stayed out of the lead context.

Corrected routing (applies from this record):
1. Do not call scout when the lead already knows the file and lines; scout only for genuinely unknown locations or large logs.
2. Single-file edits up to ~30 lines are done by the lead, not the builder, even for approved visual changes; the builder is for multi-file or test-heavy work.
3. QA must save its script and login specifics; the lead reruns it for after-screenshots. A second QA agent only for independent verification of risky/access changes.
4. Briefs carry established facts (route, access, URL params, file:line, contract ranges) to avoid duplicate discovery. Each worker must still read complete relevant contract sections (target scenario, neighboring flows and applicable browser-QA instructions) even when the brief seems complete; only full current text already in that worker's context can be reused. Required independent QA/review is not waived.
5. Continue an agent with SendMessage for follow-ups on the same task (the art director reuses full current design docs already in context on resume, reading any missing or changed passages) instead of spawning a new one.
6. For visual work the typical economical route is: lead locates code → QA baseline (script saved) → art director → owner approval → lead edits small diffs → lead reruns QA script → art director verdict via SendMessage only if the change is non-trivial.

## Mandatory reading gate correction — 02.12.2026 (PR #3481)

P1 review identified that the five agent preambles could skip the detailed contract if a brief appeared complete. The corrected shared preamble requires complete relevant sections before work, even with a complete brief, and permits reuse only of full current text already in the worker's context. Builder may expand necessary reads; art director may reuse unchanged complete design instructions on resume. The lead brief and pilot QA scenario now explicitly exercise this gate. Static review against AGENTS.md and the task map is possible via GitHub; actual Claude Code agent execution remains unverified (`claude` CLI unavailable). Localhost:3000 connection refused and documented Firebase/QA environment keys absent; no app change in this correction, and no new live UI evidence is claimed for the existing /parties PR. Next: run the complete-brief/resume pilot in a configured Claude Code session and verify the existing PR's live QA evidence before merge.

## Routing rules and pilot scenario (moved from CLAUDE.md, 03.12.2026)

Moved verbatim from root CLAUDE.md on 03.12.2026 so the always-loaded file stays small (owner: «почистити CLAUDE»). These rules remain mandatory; CLAUDE.md keeps the compact summary and points here.

### Multi-model routing (Sonnet lead)

Use the native project agents in .claude/agents and the on-demand knowme-team skill; see docs/knowme-agent-workflow.md for full policy. Simple tasks: lead directly. Broad search/logs: knowme-scout (Haiku). Approved implementation: knowme-builder (Sonnet). Role-aware QA: knowme-qa (Sonnet). Complex visual critique: knowme-art-director (Opus). Architecture/security/high-risk reviews: knowme-architect (Opus). Escalate only when complexity warrants. Skip scout when the file is known; lead makes single-file diffs up to ~30 lines; QA saves its script so the lead reruns it for after-PNGs; resume agents with SendMessage (run record in docs/knowme-agent-workflow.md). User may override the lead model.

Pass a compact task brief with scope, role/state, relevant docs and acceptance checks. Every worker must read the complete applicable contract sections before work, even with a complete brief; reuse only full current text already in that worker's context. Briefs avoid duplicate discovery, not mandatory reading or independent QA. Give agents unique names, use targeted SendMessage only for actionable peer questions while the peer is working, and relay through the lead if unavailable. Do not message a completed peer merely to acknowledge it: SendMessage may restart work. The lead may authorize one bounded corrective follow-up. Verify actual models and effort via /tasks or equivalent telemetry; client settings or environment overrides may change them. Never assume peer messages are user permission. One writer per file; no nested delegation; normally max two concurrent specialists, one independent review and one correction/re-review cycle. Do not loop on blocked work or repeatedly resume past maxTurns. Experimental Agent Teams is opt-in only for justified complex work, not the default. Lead owns final verification, PR, merge and deploy under the standing rule in CLAUDE.md; workers never merge.

### Сценарій QA: multi-model workflow (pilot)

Roles: project owner/lead and named development specialists. Preconditions: fresh authenticated Claude Code session on this branch, supported models, normal permissions, current code and documented QA credentials for live checks. No custom visual editor or third-party MCP proxy; standard screenshots and Playwright remain.

1. Verify /status, /agents, /context, Sonnet default and agent model/tool restrictions. Confirm detailed contract is available on demand, not automatically imported. Run small read-only scout task; verify actual model, file evidence and compact output.
2. Run a bounded two-agent task with named agents; give a seemingly complete brief with contract ranges but without full contract text. Confirm each worker reads the complete target scenario, related flows and applicable browser-QA sections before work, reports headings/ranges, and does not substitute the brief for reading. On a same-task resume, confirm full unchanged sections already in context are reused, while missing or changed passages are read; unavailable mandatory context blocks affected work. Then confirm concise peer exchange (or lead relay if unsupported), non-overlapping write scope, no automatic permissions, no repeated retries. Test model fallback by reporting unsupported models, not silently claiming a cheaper run.
3. Run matched single-model vs routed tasks (small fix, design review, access review) with required tests and live QA from detailed contract. Verify matched roles and width, allowed/denied access when relevant, actual token buckets per model, overall elapsed time and QA. Use scripts/qa-team-usage.mjs; no claim of savings from bytes or missing telemetry.
4. Reread this scenario, detailed relevant sections and agent policy; review actual diffs. Before merge require successful static tests plus real Claude Code agent/QA evidence; if blocked leave draft and document what remains. No production UI changes in this pilot.

Run `node --test scripts/qa-context.test.mjs scripts/qa-usage.test.mjs scripts/qa-team-usage.test.mjs scripts/qa-login.test.mjs` for helper tests. Check configuration and actual model selection separately. Keep per-run results and blockers in docs/knowme-agent-workflow.md, not in the always-loaded prompt. Do not mark pilot ready or claim live QA before runtime verification.

### Run record: Telegram intake and overlays (lead only, no specialists)

Observed waste, no measured totals:
- PR waits were hand-written polling loops each time (~10 variants); one queried a non-existent Codex route and returned an empty result after a 30-minute timeout, costing extra diagnostic calls. Fix: `scripts/pr-wait.sh`.
- The intake writer (admin SDK + babel bootstrap + proposal service) was rebuilt and debugged in the chat. Fix: `npm run intake:proposals` with a `--dry` run.
- The dev server was restarted repeatedly without unified storage, breaking QA logins. Fix: `npm run start:unified` started once in the background.
- One long session handled about ten unrelated requests and was compacted; context was re-read afterwards. Start a new session per task group.

