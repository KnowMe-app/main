# Telegram chat intake

Turns a community Telegram chat into KnowMe profiles.

```
Telegram Web ─► Phase 1: Claude in Chrome reads the page text ─► telegram_intake.yaml
                classify messages, parse profiles, save every 100 messages
                                                                      │
KnowMe RTDB ◄─ Phase 2: Claude Code on knowme-app/main ───────────────┘
               match by telegram / phone, draft or overlay, private note
```

Core rule: **never drop data.** Every parsed value is written. Conflicts with
existing cards go in as overlays; the admin resolves them.

## Phase 1 — read the chat

The agent reads message text from the page (DOM). Claude in Chrome may still
capture the tab as screenshots internally — a prompt cannot switch that off,
so this route is not screenshot-free. A browser page cannot block those
captures, so a chat that forbids screenshots in the Telegram apps is still
readable here. A route with no screen capture at all is only the Telegram API
(e.g. a Telethon export run on your computer) — then Phase 1 reads the export
file instead of the screen.

Setup:
1. Chrome with the Claude in Chrome extension, signed in to
   `web.telegram.org` with the same account (saved contact names such as
   "УК СМ …" sync there).
2. Open the chat and scroll to the message to start from. That open position
   is the start; nothing else is specified.
3. In the Claude desktop app (or Claude Code on the same computer) start a
   new chat with Claude in Chrome connected, and send the prompt below plus
   the Schema section. Give the chat a working folder (the folder opened in
   the app, or the folder Claude Code runs in): the file goes there. The
   extension alone has no file access. Without file access the run goes one
   batch per reply (see the prompt): after each reply send "далі".

Fallback only if Telegram Web is not possible: Telegram Desktop with computer
use — it reads the screen through screenshots, so it fails on chats that
block them.

Prompt (use as is, nothing to fill in):

```
Work only in the Telegram chat open in the current tab, starting from the
message currently visible at the top of the chat. Read text from the page
(DOM); do not use the screenshot action. Read-only: send nothing, no reactions, open no
links, do not switch chats.
Write telegram_intake.yaml in this chat's working folder. No file access →
process ONE batch per reply: print the full YAML (previous YAML + this batch)
and stop; on "далі" find the `cursor` message on the page and continue from
it.

Loop until the end of the chat:
1. Read the next 100 messages downward from the current position.
2. For every message note its date (day separator) and time, the sender as
   displayed (the account's display name, e.g. "УК СМ Оля"), and the text.
3. Keep a message if it concerns, about the sender:
   - wanting or offering a program: egg donor (ed), surrogate (sm),
     intended parents (ip), agency (ag), clinic (cl);
   - program status, past programs, refusals;
   - reproductive history: transfers and their results, pregnancies and
     their course, miscarriages and other losses, deliveries, complications,
     stimulations and egg retrievals, with every date, clinic and number
     said;
   - profile facts: name, age, location, deliveries, C-sections, cycle,
     height, weight, blood, marital status, health, education, job,
     contacts;
   - agency/clinic/parents offers: program terms, payments, requirements,
     locations, contacts.
   Skip small talk. Facts about third parties do not go to the sender.
   Exception: a sender whose display name does NOT start with "УК СМ" is
   not a saved contact — keep EVERY message of theirs, small talk
   included, verbatim with date and time (see myComment).
   A photo counts as a message: look at it, keep it if it shows any such
   fact (name, birth date, test result, ultrasound, contact) and write the
   fact as «фото: …»; if it cannot be read, note its date and time.
4. For each new sender with a kept message: open their profile from the
   message, copy @username and phone if shown, return to the same place in
   the chat.
5. Merge into profiles (Schema); later messages update a profile.
6. Save: rewrite the file and set `cursor` to the last processed message
   (kept or skipped): its date and time, sender, first 60 characters of text.
7. Scroll down past the cursor message and go to step 1. When resuming,
   start AT the cursor message (inclusive): find it by date, time, sender
   and text, and skip messages already in the file (same date, time, sender
   and text) — several messages can share one minute.
Stop when the newest message is processed and scrolling brings nothing new.
Then report: messages processed, people by role, messages that could not be
read (date, time).

File:
chat: <chat title from the header>
cursor:
  datetime: DD.MM.YYYY HH:MM
  sender: <display name>
  text: <first 60 characters>
people:
  - <profile>
```

## Schema

One object per sender, keys in this order, omit unknown/empty, never `null`:

```yaml
name:
surname:
fathersname:
agencyName:
userRole:
birth:
blood:
maritalStatus:
csection:
weight:
height:
ownKids:
lastDelivery:
lastCycle:
experience:
education:
profession:
phone:
telegram:
city:
region:
country:
myComment:
```

- `name/surname/fathersname` — split a full name; never invent. For an
  agency/clinic: `agencyName` = organisation name, `name` = contact person.
  Every `agencyName` is also written into `name` (`agencyName` is not in the
  `searchId` index, `name` is), so the organisation is found by its name.
  `name` is then a list: the contact person's name stays as its own element
  (before or after the organisation, whichever came first), nothing is
  replaced or dropped, so history and search keep both.
- `userRole` — `ed` / `sm` / `ip` / `ag` / `cl`. Several roles → YAML list,
  main role last.
- `birth` — `DD.MM.YYYY`. Age only → `01.01.(message year − age)`;
  "37, turns 38 in August" → `01.08.(message year − 38)`.
- `blood` — `1+`…`4-`; O/I→1, II→2, III→3, IV→4.
- `maritalStatus` — `"Yes"` married, `"No"` unmarried/divorced (quoted).
- `csection` — count; `"-"` (quoted) if explicitly none.
- `weight` kg, `height` cm — numbers; range → midpoint; metres → cm.
- `ownKids` — all deliveries incl. surrogacy; twins = 1; not miscarriages,
  abortions, failed programs, egg donations.
- `lastDelivery`, `lastCycle` — `DD.MM.YYYY`; year only → `01.01.YYYY`;
  month+year → `01.MM.YYYY`; relative ("3 months ago") → from message date.
  `lastDelivery` is always a field, never note-only: a child's age or birth
  year, "пішла в декрет у 2020", a surrogate birth date — each is proposed
  (with the newest known delivery; older ones stay as an extra value plus a
  note line). **Current pregnancy** (weeks, days after transfer, transfer
  date, hCG, screening) → the **expected** delivery date in `lastDelivery`,
  so nobody contacts her before term: `npm run intake:prep -- due --at
  <message date> --weeks N` or `-- due --transfer <date>` (day-5 embryo:
  transfer + 261 days); note line «очікувані пологи ≈ДД.ММ.РРРР (N тиж. на
  ДД.ММ.РРРР; двійня — раніше) — перевірити». A pregnancy that ended
  (miscarriage, failed transfer) gets no expected date.
- `experience` — number of prior egg donations.
- `education` — `Higher` / `Technical` / `Secondary` / `Bachelor` / `Master`
  / `PhD`.
- `phone` — digits, international, no `+`; `0XXXXXXXXX` → `380XXXXXXXXX`.
- `telegram` — sender display name exactly as shown in the chat (e.g.
  `УК СМ Оля`); if a @username is also known → list
  `[<display name>, <username without @>]`. Never a phone.
- `city` without prefixes; `region` only if stated; `country` if stated.
- `myComment` — `|` literal, Ukrainian, one fact per line, each starting
  `🔏`. First line always
  `🔏Telegram: <display name>, DD.MM.YYYY HH:MM` (first kept message);
  second `🔏Повідомлення: DD.MM.YYYY HH:MM, …` (all used messages). Then
  everything without its own field: program wanted, status, history,
  geography, relocation, compensation and every payment (exact amounts,
  currencies, conditions — never convert), program terms of agencies and
  clinics, what parents look for, restrictions, contact instructions.
  Do not repeat structured fields.
  Sender not starting `УК СМ`: after those lines add every message of theirs,
  whatever its content, one line each:
  `🔏DD.MM.YYYY HH:MM: «<message text verbatim>»`.
- Conflicting statements → newest in the field, the other in `myComment`.
  In the proposal flow (`intake:proposals`) a conflicting value is proposed as
  a field too: two values side by side (e.g. `birth` 1984 and 1985, `ownKids`
  2 and 3) are fine, the admin keeps the right one; a key-value beats a note.
  The note still gets one line with the quote and «перевірити».
- Validate YAML before saving.

### Extraction rules

Optimise for completeness and accuracy, not short output. Every profile keeps
the full meaning of its source; concise wording is fine, lost meaning is not.

1. **Lossless.** Keep every meaningful detail; never drop one for brevity.
2. **Medical.** Conditions, explicit absence of disease, history, procedures,
   reproductive health (protocols, response, AMH, oocyte yield), test results.
3. **Physical.** Every appearance attribute and measurement (hair, eyes,
   build, sizes) and physical requirements.
4. **Experience.** Each past program with type, year, outcome; failed
   attempts; an explicit "no experience".
5. **Money.** One line per component: base fee, monthly, contract, transfer,
   C-section, twins, clothing, nanny, relocation, compensations, bonuses —
   amount, currency, condition, timing; mark what is negotiable. Never sum
   or convert.
6. **Geography.** Keep apart: residence (fields), program location, embryo
   transfer, pregnancy monitoring, delivery. Relocation: full/partial, when,
   limits, who pays. A program city is never `city`.
7. **Requirements.** Everything intended parents, agencies or clinics demand
   or prefer: age, parameters, experience, health, location, habits.
8. **Legal and organisational.** Contract type, notarisation, risk coverage,
   procedures, communication and support expectations.
9. **Multiple roles.** One person in several program types → all roles in
   `userRole`, terms for each role on separate lines; drop nothing secondary.
9a. **Agencies and agents are people too (18.12).** A sender who posts
    programs is parsed like a surrogate: the item gets `F name=<contact
    person>` and, when the ad names it, `F agencyName=<agency>` (also as a
    `name` value, as admins do); the phone from the ad goes to `phone` of
    that card. The sender's chat name, `@username` and `idN` are added to
    `telegram` automatically (below). A former surrogate who now posts
    programs is an agent: add the `ag` role and import her programs
    (docs/program-intake.md; programs in Georgia are never imported, the
    agent's card and contacts are still kept). An anonymous post ("Admin", no sender) has no
    author — the contact is whatever the ad shows (phone, @username, site
    name, looked up with `phone`).
10. **Contacts.** Every channel, username, number and restriction ("Telegram
    only", "no calls") once, no duplicates. Never lose a contact: an own phone
    → `phone`; a third-party one (clinic, curator, agency, ad) is always
    written: look it up with `npm run intake:prep -- phone <number>` (every
    spelling, see Batch prep); exactly one card or draft → a proposal on it
    (message link + note: who shared it, where, when); none → a separate
    draft (`agencyName` and the same value in `name`, plus the contact
    person's name in `name` if known, `userRole` cl/ag, `phone`, message link,
    note); several → the note of the person who shared it, «перевірити».
    Contact cards and group posts with contacts are in `chat.txt` (see
    Batch prep).
11. **Negatives.** Keep meaningful absences, exclusions, refusals ("no
    abroad", "no full relocation", "no chronic diseases").
12. **No over-summarising.** Never replace specifics with generic phrases
    ("good conditions", "has experience").
13. **No assumptions.** Do not infer missing facts, turn a wish into an
    agreement, or a program location into an address.
14. **Selection data.** Keep everything that helps choose a candidate for a
    surrogacy or egg-donation program, even from small talk: age, children
    (count, ages, deliveries, C-sections, weights), current pregnancy and
    term, program history (clinic, agency, year, attempts, outcomes,
    payments), AMH, cycle, stimulation response, diagnoses and operations
    (polyps, hysteroscopy, dysplasia, thyroid), smoking/alcohol, weight and
    BMI, marital status and partner's consent, employment and benefits,
    residence and travel limits, documents (passport), readiness to relocate
    or go abroad, motivation, plans for next programs, attitude to the role.
15. **Whose fact.** A forwarded message (`↪переслано від …` in `chat.txt`),
    a quoted ad or someone else's story is not about the sender; the same
    for facts about other participants. A question about a procedure («як
    проходить стимуляція?») is not having had it.
16. **One episode ≠ a total.** «Моя остання донація у 2023» does not give
    `experience: 1`; «після других пологів» is not `ownKids: 2` by itself.
    Only an explicit count or a full listing sets a number; otherwise a note
    line with the quote and «перевірити».
17. **Stage ≠ result.** Wish → plan → offer («запропонували») → consent
    («погодилась») → contract signed → program started → finished are
    different facts; record the stage stated, never the next one.
18. **Status from hints.** «Подала на аліменти», «живемо окремо» do not set
    `maritalStatus`; they go to the note with «перевірити». Work in a city,
    a trip or temporary stay is not `city` (only stated residence is).
19. **Photos are read like messages (owner's rule, 02.01.2027).** Open every
    photo, image or PDF a participant attached, captioned or not; a photo
    often holds what the text never says. Take from it:
    - identity: surname, name, patronymic, birth date or year, city, phone →
      fields (`surname`, `fathersname`, `birth` …); only a year →
      `01.01.YYYY` plus «перевірити»;
    - lab results: what was tested, value, unit, date of the analysis and the
      reference range — for hCG also whether it is positive or negative by
      that range; «прийшов аналіз ХГЧ» alone is not a result;
    - ultrasound, discharge papers, contracts, screenshots of chats and ads:
      dates, terms, clinic, agency, amounts, contacts.
    Whose document: the name on it must fit the sender; another name or a
    forwarded photo is not her fact (rule 15), no name → «перевірити».
    Unreadable or missing from the export → a note line with the message link,
    never silence. Never copy passport or tax numbers, card numbers or
    addresses from documents into fields or notes.
20. **Completeness check.** Before saving, re-read each source message and
    confirm every meaningful statement sits in a field or in `myComment`.

Illustrative only, fictional, never written to the database:

```yaml
name: Марта
userRole: sm
birth: 01.01.1997
blood: 2-
maritalStatus: "Yes"
csection: 2
ownKids: 3
phone: 380000000000
telegram: [Марта Приклад, example_donor]
city: Полтава
myComment: |
  🔏Telegram: Марта Приклад, 01.01.2026 10:00
  🔏Повідомлення: 01.01.2026 10:00
  🔏Бажаний гонорар: 20000–22000€, щомісячні 350€.
```

### Channel questionnaires (anketas, 19.12)

A channel of questionnaires («Місто / Вік / Кількість пологів / Природні чи
КР / Досвід / Хронічні / Деталі / Гонорар / Побажання») is not a dialog, but
the Schema and Extraction rules apply to every anketa in full. A regex
parser alone misses most of it (the 18.12 batch lost `ownKids`, `csection`
and `lastDelivery` in almost every anketa, owner's spot check): read each
anketa and fill
- `ownKids` (own + surrogacy deliveries, twins = 1), `csection` (count, or
  `"-"` when all births were natural), `lastDelivery` (newest birth; year
  only → `01.01.YYYY`; «минуло 2 роки» → from the post date); `experience`
  only for egg donations;
- every contact of the anketa (`phone`, `@username` → `telegram`) plus the
  post link;
- values that differ from the card are proposed as fields, not left as a
  «на картці … — перевірити» note line;
- the note keeps the anketa by sections (Пологи, Досвід, Здоровʼя, Програма
  й переїзд, Бажаний гонорар, Побажання, Інше) — the template questions in
  parentheses are dropped, the answers inside them are kept.
Before writing, check each anketa for lost words (every word of the body is
either a field or in the note).

## Phase 2 — write to KnowMe

### Runner (`npm run intake:proposals`)

`scripts/proposalIntake.cjs` writes a prepared plan as the **inspector's
proposals** with the app's own code (`profileProposalService`,
`buildEditorProposal`) in unified storage, through firebase-admin with
`databaseAuthVariableOverride` so database rules apply as for the inspector.
Do not rebuild this by hand in a new chat.

    npm run intake:proposals -- --plan <plan.json> --log <log.json> --dry
    npm run intake:proposals -- --plan <plan.json> --log <log.json>

- Plan keys in `changes` are profile fields of the schema only
  (`resolveFieldOwnerNode`: `matchingCards`, `profileDetails`,
  `profileContacts`, plus `lastCycle` and `userRole`). Service and
  technical fields (`publish`, `getInTouch`, `lastLogin`, `lastAction`,
  `cycleStatus`, access fields, `photos`), `myComment` (goes to `note`) and
  unknown keys stop the whole run before any write, also with `--dry`
  (`planFieldProblems`).
- Plan item: `{ key, cardId?, changes, note?, noteEdits? }`. With `cardId` — a proposal to
  the card; without — a new draft (the log remembers its id, so a rerun
  extends the same draft).
- Reruns and later batches only **add** values that are neither on the card
  nor proposed by the inspector before. "Proposed before" is the log's
  `proposed` plus the card's proposal history
  (`multiData/profileProposals/live/history/update/{cardId}`, inspector
  entries), so it also works without the earlier batch's log. A value proposed
  before and now absent from the proposal was settled by an admin and is never
  re-proposed (`skipped`). A field missing from the existing proposal but
  carrying new values from a new batch is added to it. If the whole proposal
  is gone, a new one is created only with such new values; if none are left,
  the result is `overlay-settled-by-admin`.
- Facts already on the card are not repeated, neither in the proposal nor in
  the note. A value derived from a direct quote (age → `birth`, children →
  `ownKids`, child's age → `lastDelivery`, donations → `experience`) is always
  proposed as a field, even when it conflicts with the card or draft, plus a
  note line with the quote and «перевірити». On a card it becomes
  `{from, to}`; on a draft whose scalar is already set the runner keeps both
  values as an array — intended, the admin picks one. Only guesses without
  such a quote (role, clinic, «ймовірно») stay note-only. A pending
  scalar replacement (`{from, to}`) is left untouched and reported in
  `pending` for manual review.
- A failed note write is logged as `noteError` without losing the card id.
- `telegram` is ordered by `orderTelegram`: message links first,
  `tg://user?id=N` stored as `idN`, no duplicates.
- At most 10 message links (`https://t.me/c/...`) per card: the runner counts
  the links already on the card plus those in the inspector's proposal (or in
  the draft) and adds only as many new ones as fit (`capTelegramLinks`). The
  rest are dropped and reported as `linksDropped`; other telegram values
  (`@nick`, `idN`) and other link kinds are not limited. Links already over
  the limit on a card are not removed by the runner.
- `note` is appended to the inspector's note on the card without lines it
  already holds (same message link and field, or the same `- …` line); a
  note with nothing new is not written (`present`).
- `noteEdits: [{ from, to }]` edits the inspector's own note on that card
  before `note` is appended: `from` is an existing line verbatim (exactly
  once in the note), `to` its new wording or `""` to drop it. A line that is
  missing or repeated fails the whole note edit (`noteError`, nothing in the
  note changes, the card id stays). Only the bot's note changes, never the
  profile. Not run with `--dry`; the log shows `edited` / `edited+appended`.
- Plan and log contain personal data: keep them outside the repository.
- Local QA of the result: `npm start`, login via
  `scripts/qa-login.mjs`.

### Batch session prompt

One Claude Code session on `knowme-app/main` per batch, the whole batch in
that session in sequential parts (see «Sequential parts»); attach the export
and send (fill in the batch name):

```
Імпортуй партію Telegram batch_NNN.json за docs/telegram-chat-intake.md
(Phase 2 повністю: Runner, Batch prep, Sequential parts, Notes for this flow).
Результат потрібен лише на бекенді: файлів і шляхів не повертай.

1. Тека партії — у scratchpad, поза репозиторієм. npm run intake:prep --
   flatten, потім match --quiet --log <тека>/log.json (cardId чернеток іде в
   лог сам). Якщо match падає на firebase-admin — спершу
   (cd functions && npm install).
2. Частинами по 15 людей, K = 1…N (N — у кінці першого view), одна за одною:
   view --part K → add --part K (специфікація через stdin) →
   intake:proposals --plan <тека>/plan-K.json --log <тека>/log.json --dry →
   те саме без --dry. view показує всі повідомлення людини — читай кожне;
   --facts не вмикай. У кого понад 200 повідомлень, view сам показує лише
   рядки «про себе» (лічильник прихованих у кінці) — читай їх; --all лише
   для звірки конкретного факту. chat.txt і notes.txt цілком не читай; повна нотатка —
   view --ids idN --all або notes --ids=<cardId> (зі знаком «=»).
3. Поля (Schema) — лише з прямої цитати; значення, яке вже є в рядку C (або
   дата пологів, що відрізняється на кілька днів), не пропонуй — лише рядок
   нотатки. Цитати не переписуй: L <msg>|<ключ>|<фрагмент або початок…кінець>|<атрибути>.
4. Репродуктивна історія — головне. Кожен перенос, вагітність, втрата,
   пологи, ускладнення, стимуляція чи пункція й старт або зупинка програми
   самої авторки — окремий L з ключем transfer / pregnancy / loss / delivery /
   complication / stimulation / opu / program і атрибутами (at, program,
   clinic, agency, attempt, embryos, day, outcome, kind, weeks, mode, weight,
   what, when — лише сказане). Явна відсутність — рядок з none. Рядки з
   ⚑вагітність, ⚑втрата, ⚑ускладнення переглянь усі; підсумок по подіях лише
   за прямої кількості, інакше certainty=verify і «перевірити». Дві події
   одного ключа в одному повідомленні — #2, #3. Поточна вагітність ставить
   очікувану lastDelivery (intake:prep due). attempt і outcome звіряй з
   рядками H і N («другий перенос» може рахуватися з попередньої програми).
   Фото — обовʼязково: кожен рядок ⚑фото відкрий (Read) і прочитай, як
   повідомлення: прізвище, імʼя, дата народження, результат аналізу зі
   значенням і датою, УЗД, контакти. На кожне — рядок P <msg>|<що на фото>
   (або «без даних: …»), факти — L <msg>|<ключ>|фото: <текст із фото>|….
   Без P для всіх фото частини add не запише план.
5. Чужі історії, переслане й запитання — не її події; контекст ↩ з позначкою
   [idX] — чужий. Нічого не домислюй.
6. Після останньої частини: verify --out <тека> — має бути «усі … idN
   знайдено»; інакше add для відсутніх у їхній частині й запис.
7. Звіт у чаті коротко: report --log <тека>/log.json --brief і stats --out
   <тека> — скільки пунктів записано, репродуктивні рядки за ключами, скільки
   «перевірити», помилки. Без таблиць по людях і без особистих даних.
```

### Batch prep (`npm run intake:prep`)

`scripts/telegramBatchPrep.cjs` does the reading and matching that every
batch session used to rewrite by hand. Output stays in `<dir>` outside the
repository (personal data).

    npm run intake:prep -- flatten --export <batch_NNN.json> --out <dir>
    npm run intake:prep -- match --out <dir> [--quiet] [--log <log.json>]
    npm run intake:prep -- view --out <dir> --part K [--size 15] | --ids idA,idB [--all] [--facts]
    npm run intake:prep -- add --out <dir> --part K [--size 15] < spec
    npm run intake:prep -- verify --out <dir>
    npm run intake:prep -- report --log <log.json> [--brief]
    npm run intake:prep -- stats --out <dir>
    npm run intake:prep -- phone <number or name> […]

- `flatten` (no database): `<dir>/chat.txt` starts with the message link
  base (`# лінк повідомлення: https://t.me/c/<chat>/<id>`, once, not per line),
  then lines `id date ↩reply text`, grouped by sender, so each person is read in one pass. Dropped: the game
  bot (`user1232884816` «Крокодил», `via_bot`, `--bot <id>,…`), service
  messages, senders without `user…` id (posted as the group), stickers,
  voice and video without text, bare reactions («))», «Дякую»), and inside game windows (≥3 bot
  messages, 5 min before to 10 min after) chatter under 100 characters without
  digits. Short answers outside the game («Я Полтава») are kept: they are facts.
  A reply (`reply_to_message_id`) is never noise unless it is only thanks,
  laughter or emoji: «Два», «Так», «Ні» to a question are facts. The same
  holds for a message without ↩ that directly follows someone else's question
  within 10 minutes.
  A participant's photo (also an image or PDF sent as a file) is **never**
  dropped, captioned or not: «[фото <path>]» / «[файл <path>]» with the cue
  `⚑фото`; the path is relative to the export folder, so unpack the photos
  next to the JSON. «[фото не вивантажено]» — the export has no file: ask for
  an export with photos or note it. Until 02.01.2027 uncaptioned photos of
  named senders were dropped here, so earlier batches may lack their facts.
  Joins (`add_members`, `join_group_by_link`, `join_group_by_request`) mark
  `joined`; those who only joined appear with no lines. A forwarded message
  (`forwarded_from`) starts with «↪переслано від <автор>:» («прихованого
  автора» when the export hides it): its facts are not the sender's. Contacts are never
  dropped: a contact card (`contact_information`, or `media_type: contact`
  with `first_name`/`phone_number` on the message) becomes «[контакт: імʼя,
  телефон]», lines with @username, t.me, phone or messenger survive the noise
  and game filters, and posts sent as the group (no `user…` id, e.g. «Admin»)
  that carry a contact **or a photo** go to a closing block «## група (без
  відправника)» with «[фото <path>]». Read every such photo: phones, e-mail,
  sites and @usernames on it are third-party contacts (rule 10) — look them
  up with `phone`, then a plan item on the found card (`cardId`, message
  link in `telegram`, new phones, note: what was posted, where, when) or a
  new draft. Programs from it still go through docs/program-intake.md. Lines end with
  cues `⚑контакт`, `⚑вагітність` (→ expected `lastDelivery`), `⚑діти`
  (→ `ownKids`/`lastDelivery`) — hints, not facts. `senders.json` keeps
  the chat id (link base `https://t.me/c/<id without -100>/`) and message dates.
- `match` (read-only, the runner's `bootstrap()` with the inspector's rules):
  searchId keys display name → @username → `idN`; each found id is resolved
  as a card (`fetchUserById`) or an unpublished inspector draft
  (`service.getDraft({operation:'create', cardId, createdBy})`). Exact keys
  (`idN`, @username) win over the name: a name with more than
  `NAME_DESCRIBE_LIMIT` (3) hits is not resolved, only counted (`name×N`).
  Duplicate (several cards by an exact key: id/@username/phone) → never a new
  draft: an inspector draft by an exact key → `draft-extend` of that draft;
  no such draft → overlay on the first duplicate card; the other cards are
  named in the action «дубль-картки … — перевірити» and are not written.
  One card by an exact key → overlay; otherwise one inspector draft by an
  exact key → `draft-extend` (a card that matched only by name is shown as
  «не ціль, перевірити» and is not written); otherwise exactly one card by
  name → overlay marked «лише за іменем — перевірити» only when the label
  identifies a person: it holds a save date («УК СМ Оля 12.05.2025») or at
  least two name words («Оля Коваль»; `strongNameLabel`). A single first name
  without a date, or a name of 1–2 letters (after `УК СМ`/`КМСД` prefixes,
  @username, emoji), is no identification → one inspector draft by that name
  is extended, otherwise a new draft with the candidate in the reason (a wrong
  `idN` on someone else's card would follow every later batch). A contact
  that only joined (no messages) and has no target by an exact key gets no
  draft at all (`skip (лише вступ, без цілі)`): joining is not candidacy. Inspector
  drafts next to the chosen card → duplicates (mark once in the card's note,
  leave the draft unchanged); otherwise one inspector draft by name →
  `draft-extend`. A `draft-extend` target's
  `cardId` goes to `log.seed.json` (copy it into the runner's log before the
  first run, otherwise the runner creates a duplicate); otherwise → new draft
  (several cards by name, or none). The inspector's proposal
  history is split into pending / accepted (on the card) / rejected (gone):
  never re-propose rejected values. `notes.txt` holds per target the card's
  fields, the overlay, decisions and only the `- …` lines and recorded
  `telegramId` of the inspector's note — enough to skip facts already written.
  Message links are hidden there; instead the line `links N/10` gives their
  count on the card plus the overlay (or in the draft), so a plan does not
  need to count them in the database. `notes.txt` holds only this batch's
  targets and their duplicates; accepted / rejected message links are shown
  as a count. The console table also shows the join date.
- `match --quiet` prints only the rows that need attention (name-only
  overlay, duplicates, new drafts) and the counts per action; `--log <log.json>`
  merges `log.seed.json` into the runner's log (only keys it lacks), so no
  manual copy step. `senders.json` also keeps `batch` (the export's file name)
  for the note header.
- `notes --out <dir> --ids=A,B [--width 200]`: the blocks of `notes.txt` for
  those targets only, lines cut to the width — on demand only (a target's full
  note, or an uncut line for `noteEdits`), never the whole file.
- `report`: one table from the runner's log (card, action, fields, errors);
  `--brief` prints only rows with errors or pending values.
- `verify --out <dir>` (read-only): after writing, runs `match` again into
  `<dir>/verify` and prints only the `idN` of `senders.json` that no card or
  draft holds yet (a draft counts by its id).
- `stats --out <dir>`: one JSON line over all `plan-K.json` — items,
  reproductive source lines per key, fields proposed, «перевірити» lines.
- `eval --out <dir> --gold <gold.json>`: quality check against a hand-checked
  sample, `{ "people": ["idN", …], "facts": [{ "msg": "123", "key": "transfer" }, …] }`
  — every source line (field or event key) a careful reader would write for
  those people. Compares the plans' source lines by message + key (`#N`
  ignored) and prints recall, precision and the missed / extra pairs (numbers
  and keys only). Keep gold files with the batch data outside the repository;
  run the same batch and gold before and after a change of the filter, the
  prompt or the model, and compare.

### Sequential parts (`view` / `add`, `scripts/telegramBatchParts.cjs`)

A whole batch is done in one session, part after part (15 people by default,
in `chat.txt` order), so the context stays small and nothing is read twice:

1. `view --part K` per person: `## head → target action`; `C` — card or
   draft fields, `links N/10`, overlay, rejected values; `H` — the last 12
   reproductive events already in the note's source lines, compact
   (`date key attributes`, no quote or link) — the base for `attempt` /
   `outcome`; `N` — the last 6
   reproductive lines of the inspector's note (cut to 130 characters, with a
   count of the rest and the `notes --ids=` call for them); then **every
   message** of the person (completeness first: a keyword filter cannot know
   which short message is a fact), cues `⚑…` marking what to read closely,
   each reply with its context right below (120 characters): `↩id [вона]`,
   `[idX]` (someone else's — not her fact) or `(немає в chat.txt)`. A short
   answer (≤40 characters) to someone else's question also gets the question
   when it has no ↩: the previous message of the chat, only when truly
   adjacent (message number one less; anything dropped or deleted in between
   breaks the link) (`↑id [idX] …?`). `--all` also shows the whole note
   (all `- …` lines and events, uncut).
   **A very active sender** (over 200 messages in the batch — usually the
   chat's moderator: mostly replies to others, forwards, arguments) is shown
   self-only by default: messages with the cues ⚑вагітність / ⚑втрата /
   ⚑ускладнення / ⚑діти, messages in the first person (я, мене, у меня, мой,
   мы, наш…), and a possible fact that is not a reply to someone else — or
   is a reply to a question or to a message addressed to her (ти/вы…).
   Forwards and «Анонімне» posts (other people's stories) are hidden even
   with a cue. The end line `(+N не про себе: …; view --ids idN --all)`
   counts the rest; `--all` shows everything. Her messages never hold other
   people's data (their events come from their own messages), so this only
   saves reading. A short answer («Так») to a question addressed to her is
   kept, as in `--facts`. Measured on batch 014 (745 messages): 350 shown
   (~66 % of the text); of the 28 facts taken from the full read 2 minor ones were
   hidden (renting, a repeated injection detail), and a 40-line sample of the
   hidden rest was chatter, forwards and anonymous posts.
   `--facts` (deliberate saving only, never the default) hides messages
   without a possible fact (cues, digits, Schema, medical, symptoms and
   medicines, money, city names, travel and reproductive keywords, a
   preposition before a capitalised name, 80+ characters, a short answer to
   a question): `(+N без фактів)` counts the rest, a section of up to 5
   messages is shown whole. Measured on a 93-person batch it shows ~60 % of
   the lines (~75 % of the text, ~10–15 % of a session's tokens saved), and a
   sample of the hidden rest still held about one minor fact in 30 — that is
   why it is off by default. Measure it with `eval` before relying on it.
2. `add --part K` reads a spec from stdin and writes `<dir>/plan-K.json`
   (items merged by key, a later spec replaces the item):

       KEY idN                  target from match.json (CARD <id> only to override)
       F field=value            Schema field from a direct quote
       L msg|key|fragment|attrs source line: the quote is taken from chat.txt —
                                an exact fragment, «start…end», or empty for
                                the whole message (≤300 characters)
       L msg|key|фото: text|attrs  the same for a fact read from the photo
       P msg|what it shows      photo opened and read («без даних: …» if
                                nothing useful); kept in <dir>/photos.json
       E from=>to               noteEdits (copy `from` from an uncut notes line)
       - line                   note line after the header

   `add` writes nothing while any photo of the part's people lacks its `P`
   line and lists those photos; `stats` prints `photosRead` and
   `photosUnread` (group posts included) — must be empty at the end.
   The message must be in that person's own section and the fragment must
   exist in it, otherwise nothing is written (no invented quotes, no someone
   else's fact). Each `L` link goes into `telegram` with the sender's chat
   name, `@username` (export `from_username`, kept by `flatten`) and `idN`; the header
   `[чернетка-аналіз <today>, <batch>]` and `- telegramId: N (у telegram як
   idN).` (only when the target's note lacks it) are added automatically.
   Everyone of the part without an item and without `idN` on the target gets
   a minimal item (`idN`, telegramId line, «лише вступ» / «лише за іменем —
   перевірити»), so `verify` normally finds nothing missing; only-joined
   contacts without a target get none.
3. `intake:proposals --plan <dir>/plan-K.json --log <dir>/log.json --dry`,
   then the same without `--dry`; then the next part. One log for the whole
   batch.
   A card that got new data also gets a mark in
   `multiData/pregnancyHistoryQueue`: later update pregnancy histories only for
   `npm run history:queue -- list`, then `… done <id>`. `history mark failed`
   in the output → `npm run history:queue -- seed --log <dir>/log.json --source
   <batch>` (no log left: `seed --since YYYY-MM-DD`).
4. After the last part: `verify` (only-joined contacts without a target are
   counted apart, not as missing), `report --brief`, `stats`; the chat report
   is these numbers only. Data lives in the backend; the batch folder is
   scratch.
- `phone <number or name> […]` (read-only, inspector's rules, like `match`):
  a third-party contact in searchId under every spelling of the number (as
  written, digits only; `380…`, `+380…`, `0…` only for a Ukrainian number,
  a foreign one stays as written / `+digits`) or of a name (`name`,
  `telegram`, with and without `УК СМ`; `agencyName` is not indexed, so an
  organisation is found only because its name is also in `name` — see the
  `agencyName` extraction rule; for older cards without it, search the phone). Only
  matches in those fields count (a `searchId` key is shared by all fields).
  Prints only card/draft ids with the matched field and the action: one → proposal,
  none → new draft, several → «перевірити». No custom database scripts for
  this.
- Every sender of a batch, and everyone who only joined but already has a
  card or draft by an exact key, ends up with at least `idN` in `telegram`
  of a card or draft: after writing, `verify` lists the missing ones; write
  them (`idN` + `telegramId` note line). A contact that only joined and has
  no target is not written (no draft for joining alone).
  Spam or a contact without facts is no exception — a draft with `idN` and
  a note line on what it posted.
- `due --at <YYYY-MM-DD> --weeks N [--days D]` or `due --transfer
  <YYYY-MM-DD> [--embryo-day 5]`: expected delivery date (40 weeks) for
  `lastDelivery`.
- Notes for this flow: source lines
  `ДД.ММ.РРРР | https://t.me/c/<chat>/<id> | поле | «цитата»` (message date,
  full link from the `chat.txt` header, field key, verbatim fragment of up to
  ~300 characters in the original language — the sentence with the fact; the
  link opens the whole message, the quote survives a deleted message), one
  line per fact and source, lines of one field together, keep this exact
  format (a later script parses it into a structured history). Then
  `[чернетка-аналіз <date>, batch_NNN]` and `- …` lines. Repeats:
  - stable facts (blood, height, education, place of birth): a repeat that
    agrees is not written again; a contradicting one gets its own source line
    plus «перевірити»;
  - changing facts (weight, cycle, AMH, pregnancy and term, program status,
    preparation, stimulation, outcome, plans): every dated observation gets
    a source line, nothing is overwritten — this is the person's history and
    later the base for program statistics. The field takes the newest value
    as before; the note keeps the history.
  - reproductive history (admin-only, like the whole note; later used to
    weigh how worth working with a candidate is, so consistency matters more
    than prose): every transfer, pregnancy, loss, delivery, complication,
    stimulation / egg retrieval and program start or stop of **the sender
    herself** is its own source line with a fixed field key and, after the
    quote, an attribute segment:
    `ДД.ММ.РРРР | link | transfer | «цитата» | at=2024-03; embryos=1; day=5; program=surrogacy; clinic=…; outcome=negative`.
    Field keys: `transfer`, `pregnancy` (a status report: weeks, hCG,
    screening, heartbeat), `loss`, `delivery`, `complication`,
    `stimulation`, `opu`, `program` (signed, started, paused, ended, refused
    — with the reason). Attributes, `key=value` separated by `; `, only
    what the text says:
    - all: `at` — date of the event, not of the message (`YYYY-MM-DD`,
      `YYYY-MM`, `YYYY`; `~` before an estimate from a relative phrase:
      `at=~2023-06`); `program` — `own` (her own pregnancy), `surrogacy`,
      `donation`; `clinic`, `agency`, `country` as named; `attempt` — the
      ordinal only when stated («третій перенос» → `attempt=3`).
    - `transfer`: `embryos`, `day`, `frozen=yes|no`, `outcome` —
      `pregnancy`, `negative`, `biochemical`, `ectopic`, `miscarriage`,
      `unknown` (result not known yet or not said).
    - `pregnancy`: `weeks`, `fetuses`, `hcg`.
    - `loss`: `kind` — `biochemical`, `miscarriage`, `missed` (завмерла),
      `ectopic`, `termination`, `stillbirth`; `weeks`.
    - `delivery`: `weeks`, `mode=vaginal|csection`, `fetuses`, `weight`
      (grams, one per child, `/` between twins), `health` as said.
    - `complication`: `what` (short, in the source language:
      `what=прееклампсія`), `when=pregnancy|delivery|postpartum|stimulation`;
      an explicit absence («вагітності без ускладнень») is a line with
      `none` as the only attribute — a stated absence is data too.
    - `stimulation` / `opu`: `eggs`, `mature`, `embryos`, `amh`, `outcome`
      as said (e.g. `outcome=cancelled`).
    - `program`: `status=signed|started|paused|ended|refused`, `reason`
      when given.
    Rules: never infer an attribute (no `outcome` from silence, no `day=5`
    by default, no `program=surrogacy` because she is a surrogate now);
    a summary («два невдалих переноси в 2022») gives one line per event
    only when the count is explicit, each with `attempt` if numbered, and the
    quote repeated; vague → one line with `certainty=verify` plus
    «перевірити». A later message about the same event (the result of a
    transfer reported a week later) is a new source line with the same
    `at`, so the history joins them. Several events of one key in one
    message: suffix the key `#2`, `#3` (`transfer#2`) — the runner treats
    link + key as one source, so without the suffix the second line is lost
    on a rerun. Someone else's story, a forwarded post or a question about
    a procedure is never her event (rule 15). A current pregnancy still also
    sets the expected `lastDelivery` (Schema); an ended one sets none.
    Cues in `chat.txt`: `⚑вагітність`, `⚑втрата` (loss, failed transfer),
    `⚑ускладнення` — hints, not facts.
  The runner drops a source line whose link and field are already in the
  card's note and a `- …` line already there verbatim (`freshNoteText`), so
  reruns do not duplicate. Contact names stay in `telegram` regardless:
  saved names («УК СМ …») are what search matches, other display names are
  what the admin searches by later — never drop or replace them. Structured
  fields
  from a direct quote (also conflicting ones, see Runner), guesses only in the
  note with «перевірити»;
  `- telegramId: N (у telegram як idN).` only when the note lacks it;
  only-joined contacts with a target also get `- У партії лише вступ до чату ДД.ММ.РРРР,
  повідомлень немає.`; no note when nothing is new.
- Keep earlier notes lean (`noteEdits`, see Runner), only for targets of the
  batch and only from their `notes` block (a line ending in `…` was cut by
  `--width`: copy `from` only from uncut lines, or reread that target with a
  larger `--width`): when a field or a direct quote now
  settles a fact unambiguously, drop the earlier guess or «перевірити» line
  about it (or reword it without the judgement); merge `- …` lines that say
  the same; drop a `- …` line that only repeats a value now on the card.
  Never edit or drop source lines (`ДД.ММ.РРРР | link | поле | «…»`),
  `telegramId` lines, `[чернетка-аналіз …]` headers or the dated history of
  changing facts; a contradiction stays with «перевірити». When in doubt,
  leave the line.

Claude Code session on `knowme-app/main`, attach the YAML: "Import
telegram_intake.yaml per docs/telegram-chat-intake.md".

1. Parse YAML; drop the illustrative example.
2. Convert: `birth`, `lastDelivery`, `lastCycle` → `YYYY-MM-DD`; all values
   to strings; `userRole` also written to `role`. A numeric Telegram user id
   (`tg://user?id=N` or bare `N`) → `idN` as the **first** element of
   `telegram`. The card shows only the last element, so with a display name
   or username after it the id stays hidden but indexed in `searchId`; when
   it is the only value, the card links it to `tg://user?id=N`, or to
   `tg://openmessage?user_id=N` on Android, whose Telegram client does not
   handle `tg://user` (`CONTACT_LINK_BUILDERS.telegram`). Either opens the
   chat only if the account already knows that user. Search finds it as `idN`.
   Message links into the group chat (`https://t.me/c/<chat>/<message>`) from
   the export's `telegram` key are kept too, **first** in `telegram` (all of
   them, also when no card was found): they say where the person was seen and
   are indexed in `searchId`, but they are not a contact, so the visible last
   element stays the username or `idN`. On a found card they go into the
   inspector's proposal; accepting one puts it at the front of the array
   (`applyOverlayToCard`, `isTelegramMessageLink`).
3. Match: `searchId/{buildSearchIdValueKey('telegram', value)}` for each
   `telegram` value (display name first), then `phone`
   (`readSearchIdEntryIds`). Exactly one card → that card. Zero, or two and
   more (a search bug) → new draft. Display names starting `УК СМ` are
   saved contacts and almost always match one card; report those that
   did not or matched several.
4. Write — every value, no filtering:
   - no single match → draft: `reserveProfileCardId()` +
     `saveCreateProfileMutation({ cardId, creatorUid, actorUid, data })`;
   - single match → overlay on that card with every value that differs from it,
     including placeholder dates over exact ones (`{ from, to }`, or
     `{ added }` for array fields). `saveOverlayForUserCard` replaces the
     editor's whole layer for the card — merge with the existing
     `multiData/profileProposals/live/heads/update/{cardId}/{uid}/fields` first;
   - `myComment` → `setUserComment(cardId, text, uid)`; append to an
     existing note, never overwrite. For unmatched senders the first line
     (display name + date + time) lets the admin find the message and save
     the contact.
5. Verify every card resolves via `searchId`; report drafts, overlays,
   conflicts (field: card value → chat value), `УК СМ` senders with zero
   or several matches, errors.

Run app code from Node: temp file in `src/` (never commit),
`/** @jest-environment node */`, `signInWithEmailAndPassword` with
`MIGRATION_EMAIL` / `MIGRATION_PASSWORD`:

```bash
NODE_USE_ENV_PROXY=1 CI=true npx react-scripts test \
  --testPathPattern "<file>" --watchAll=false --forceExit
```

Next pass: open the chat at the previous `cursor` message (match date, time,
sender, text) and run the same prompt with the previous YAML attached;
duplicates are skipped, existing people match and get overlays.
