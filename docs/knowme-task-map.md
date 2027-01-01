# KnowMe — task-to-contract map

Use this map to find the **complete relevant passages** in [knowme-contract.md](knowme-contract.md), not as an exhaustive replacement for the contract. Search the current file by headings/phrases; never keep fixed line numbers across revisions. Read related passages before editing; search by actual component, field, role and action if the map misses anything. Agents without Bash can use Grep and Read directly.

## Shared checks
- All changes: root CLAUDE.md, AGENTS.md, target scenario, related flows and existing code/tests.
- User-facing UI, behavior, visibility or permissions: read both entire Markdown sections `Сценарій QA: артдиректор Codex` and `Візуальний дебаг у браузері`. Use local app, approved QA roles and the documented login/setup. Preserve data and verify negative access cases. Visual tasks additionally require design.md, the art director SKILL.md and BASELINE_FIRST.md in full.
- Deployment or rules: read complete relevant passages of `Команди` and `Деплой`; run the required emulator, CI and function tests for affected scope. Never skip a failed gate.

| Task / surface | Mandatory starting anchors in detailed contract (search and read full relevant blocks) |
| --- | --- |
| Public /about/, link previews, SEO, sitemap, AI discovery | `Сценарій QA: публічне превʼю KnowMe`; `Сценарій QA: публічний опис, SEO та ШІ-пошук`; `Деплой`; privacy and profile-share boundaries below |
| /my-profile, profile editing, publication | `«Мій профіль» — одна колонка`; `Готовність до публікації та повнота анкети`; `Видимість анкети вирішує один блок`; `Правки «Мого профілю» не губляться`; `«Мій профіль» відкривається з памʼяті`; `«Мій профіль» питає мовою ролі`; related common editor QA and privacy section |
| Matching, filters, search, cards, reactions, cache | `Анкета розкладена по вузлах RTDB`; `Межа приватності: поза стрічкою видно саму картку`; relevant parts of `Кеш карток`, `Пошук`, `Трафік стрічки`; search actual component/function and reader role |
| Drafts, proposals, common editor, offline edits | `QA спільного редактора`; `QA автозбереження й конфліктів`; `QA спільного розгляду пропозицій`; `QA переключення пропозицій`; `QA пошуку й видимості пропозицій`; relevant shared editor and access blocks |
| Data catalog, card/account deletion, orphan cleanup, data migrations | [data-layer-rebuild-plan.md](data-layer-rebuild-plan.md) (stages, approvals, rollback); `Анкета розкладена по вузлах RTDB`; `QA переключення пропозицій`; `Один головний акаунт на людину` |
| Firebase, audience, profile visibility, sharing, permissions | `Анкета розкладена по вузлах RTDB`; `Межа приватності: поза стрічкою видно саму картку` (read entire section including exceptions and allowed/denied reader cases); `Посилання на картку для тих, хто має акаунт`; `Четвертий спосіб показати анкету`; matching search/cache, editor access and publication; inspect actual rules and schema |
| Login, providers, account merge, password/email | `Вхід і реєстрація — три рівні кнопки`; `Один головний акаунт на людину`; `Лист підтвердження пошти`; relevant login/registration/visibility blocks and functions |
| Agencies and clinics, programs | `Програми агенцій і клінік` (incl. «Вкладка «Програми»» for the /matching programs list, sorting and program dislikes); `Імпорт програми в анкету агенції`; publication, role-specific profile and shared editor passages. Programs from announcement text: [program-intake.md](program-intake.md) (parsing rules + runner; enough on its own for a routine import) |
| Parties, /parties | `Сценарій QA: Parties — згрупований Read View`; shared browser QA, Documents Builder inspector permissions, shared navigation, existing case/variable picker code and tests |
| Flow, /flow, exchange rates, import and group totals | Full Flow blocks (`Flow відкривається не лише адмінам` through `Поле вгорі не зберігається`), including `Сценарій QA: Flow — режим курсу окремої групи` and `Сценарій QA: Flow — іменовані складені формули`; shared live QA, owner/admin boundaries, offline writes, undo/redo, group rename/merge and import. |
| Invoice Builder, /invoices, PDFs | `Сценарій QA: Invoice Builder` (entire section), related financial/document workflows; no edits to issued client invoices for QA |
| AddNewProfile, admin editing | `Правки картки на` (AddNewProfile); `«Знайти дублікати» шукає людину` (duplicate search rules); `Історія вагітностей — вкладка з верхнього блоку картки` (pregnancy timeline); inspector restrictions, profile schema, drafts/editor and admin matching access passages |
| Shared navigation and layout | `На телефоні верхній рядок навігації`; relevant PrimaryNavigation, keyboard, route, role and UI blocks; mandatory visual QA |

Examples from repository root:

    node scripts/qa-context.mjs section contract "Візуальний дебаг у браузері"
    node scripts/qa-context.mjs section contract "Сценарій QA: Invoice Builder"
    node scripts/qa-context.mjs topics contract "QA"
    node scripts/qa-context.mjs topics contract "публікац"
    node scripts/qa-context.mjs index contract "PrimaryNavigation"

The section command reads an entire uniquely identified Markdown heading and its nested headings. If over 24 KB it reports the full required range; read it in parts with read contract start:end. topics locates headings/bold labels; index searches normal text. Neither search output is enough to establish a behavioral rule. If an anchor no longer resolves, search current text, record discrepancy and update this map. Do not narrow necessary QA to save tokens.
