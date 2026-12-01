# Shared browser QA login

Use the same browser login helper for normal screen and role QA in Claude Code and Codex. This is development tooling, not a change to KnowMe authentication or access rules.

## Roles and prerequisites

Read CLAUDE.md, AGENTS.md and the full “Візуальний дебаг у браузері” section of docs/knowme-contract.md, plus the target scenario. Start the current application at http://localhost:3000/ using the documented environment and browser/proxy setup. The helper uses the existing Playwright Page object; no new runtime dependencies. Use a separate fresh browser context for every account and do not reuse storageState.

| Account alias | Documented role | Additional environment variables |
| --- | --- | --- |
| inspector | Inspector; read-only on admin screens with documented matching/documents exceptions | MIGRATION_EMAIL, MIGRATION_PASSWORD |
| ed | Donor | MIGRATION_PASSWORD |
| ip | Intended parents | MIGRATION_PASSWORD |
| ag | Agency | MIGRATION_PASSWORD |
| visibility-a | Donor, visibility owner | QA_PASSWORD |
| visibility-b | Agency A | QA_PASSWORD |
| visibility-c | Agency B | QA_PASSWORD |
| visibility-d | Second donor | QA_PASSWORD |

The seven common client variables are REACT_APP_API_KEY, REACT_APP_AUTH_DOMAIN, REACT_APP_DATABASE_URL, REACT_APP_PROJECT_ID, REACT_APP_STORAGE_BUCKET, REACT_APP_MESSAGING_SENDER_ID, REACT_APP_APP_ID. Browser QA does not require REACT_APP_FIREBASE_API_KEY, QA_EMAIL, FIREBASE_PRIVATE_KEY or FIREBASE_CLIENT_EMAIL. The role aliases resolve only the existing accounts and documented password derivation; no registration or admin authentication.

## Procedure

1. From the repository root run:

       node scripts/qa-login.mjs preflight inspector

   Substitute the alias needed for your task. Exit 0 = required process environment values present; exit 2 = missing/empty values, not an authentication error; exit 1 = incorrect invocation. Output only names of missing variables and readiness, never their values. If CRA obtains configuration from a local .env, make the corresponding variables available to the QA process via a trusted local setup; the helper intentionally does not scan secret files.

2. Use the browser launch/proxy options from the detailed contract. With a new context (e.g. viewport 390 × 844), use the following in a script at the repository root, after obtaining the browser object:

       import { loginQa } from './scripts/qa-login.mjs';

       const context = await browser.newContext({
         viewport: { width: 390, height: 844 },
       });
       try {
         const page = await context.newPage();
         await loginQa(page, 'inspector');
         await page.goto('http://localhost:3000/parties');
         // Verify the actual target URL, authenticated role, and
         // a page-specific readiness marker from the current source.
         // Only then perform the documented scenario and inspect PNGs.
       } finally {
         await context.close();
       }

   If your script lives in scratchpad, import using the absolute repository path, not a path relative to scratchpad. Do not copy the module or reconstruct its selectors. For /my-profile test affected roles at 390 and >=1280 px, and for visibility test both allowed and denied readers. The example /parties is appropriate only for a permitted documents-editor/inspector scenario. Do not infer that every role can open that route.

3. Expected login: local /login → select Ukrainian UI → login tab (role=tab) selected → expand email only if needed → fill existing account → click the single scoped button in #login-email-form → leave /login and detach password field. The landing can vary; navigation is a preliminary signal, not proof of authorization. A login timeout is a blocked test, not a successful login. The helper does not register accounts or change profiles; the app's existing sign-in side effects (e.g. lastLogin) remain unchanged.

4. On a blocker, report the missing variable or exact safe stage/network code/HTTP status and last confirmed step. Never output raw Playwright fill error logs, form values, session tokens, storageState, auth responses, HAR, or credential-bearing screenshots/traces. Do not enable verbose Playwright API logging for credential entry. Close failed contexts; inspect the login form without revealing field contents. Do not swallow timeouts or repeat attempts blindly. Test sign-in/registration/Telegram/Google/returnTo behavior explicitly when the task is about authentication itself, rather than replacing those scenarios with this convenience helper.

## Regression checks and live acceptance

- Run `node --test scripts/qa-login.test.mjs`; tests use synthetic credentials and a fake Page, not real Firebase.
- In an authenticated QA environment, run the helper for inspector, relevant ordinary roles and visibility accounts as needed. Check both collapsed and open email states when the corresponding configurations are available; confirm correct role and protected target after each login. Verify at 390 px and >=1280 px for affected /my-profile roles. Inspect actual screenshots for visual tasks; leave shared profile data unchanged, restore any approved write-test changes.
- No new account creation, password resets, admin SDK fallback, changed permissions or automatic deploy.

## Verification 02.12.2026

Six Node tests pass (Node 22.16.0); local tested helper/test Git blob hashes match the branch: c7fa1ce3fa37b5e3a157474c1fac7b3ee84a1fa2 and 1717152ff36d462cae9d94828a279e8e4390b88e. Static selector check against current main LoginScreen.jsx: login tab role=tab, email toggle test id/aria-expanded, email container id, translated scoped button and password field; navigateAfterAuth may use returnTo or resolved landing route. These checks do not prove live login.

Live QA blocked in this session: localhost:3000 connection refused; git ls-remote fails “Could not resolve host: github.com”; missing REACT_APP_API_KEY, REACT_APP_AUTH_DOMAIN, REACT_APP_DATABASE_URL, REACT_APP_PROJECT_ID, REACT_APP_STORAGE_BUCKET, REACT_APP_MESSAGING_SENDER_ID, REACT_APP_APP_ID, MIGRATION_EMAIL, MIGRATION_PASSWORD, QA_PASSWORD. Last confirmed step: preflight, static source and fake-Page tests. Next: run real role login/target checks in the configured Claude Code environment. No shared QA data was changed. Keep PR draft until required live verification.
