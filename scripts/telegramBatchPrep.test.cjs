const test = require('node:test');
const assert = require('node:assert/strict');
const {
  textOf, isNoise, gameWindows, flattenExport, groupBySender, parseUsername, matchKeys, pickTarget,
  historyDecisions, noteDigest, overlaySummary, reportRows, telegramLinkCount,
  idsToDescribe, decideTarget, compactDecisions, notesBlocks, NAME_DESCRIBE_LIMIT,
  hasContact, lineFlags, contactText, nameLetters, estimateDue, forwardedPrefix, chatHeader,
  phoneSearchVariants, isReplyNoise, strongNameLabel, compactSourceLine, onlyJoined,
} = require('./telegramBatchPrep.cjs');

// Вигадані дані: жодних реальних профілів.
const exportFixture = {
  chats: [{
    id: -1001234567890,
    messages: [
      { id: 1, type: 'message', date: '2023-05-11T20:12:36', text: '😂))', from: 'УК СМ Оля @olya_test', from_id: 'user111' },
      { id: 2, type: 'message', date: '2023-05-11T20:13:00', text: [{ type: 'plain', text: 'Мені 30, ' }, { type: 'bold', text: 'Полтава' }], from: 'УК СМ Оля @olya_test', from_id: 'user111', reply_to_message_id: 1 },
      { id: 3, type: 'message', date: '2023-05-11T20:14:00', text: 'Загадане слово: кіт, підказки нижче', from: 'Крокодил 3 🐊', from_id: 'user1232884816' },
      { id: 4, type: 'message', date: '2023-05-11T20:15:00', text: 'Пишу від групи', from: 'Чат', from_id: 'channel1234567890' },
      { id: 5, type: 'message', date: '2023-05-11T20:16:00', text: '', photo: 'x.jpg', from: 'Без підпису', from_id: 'user222' },
      { id: 6, type: 'service', date: '2023-05-12T09:00:00', action: 'add_members', actor: 'Нова', actor_id: 'user333', members: [{ id: '333' }] },
      { id: 7, type: 'service', date: '2023-05-12T09:05:00', action: 'add_members', actor: 'Оля', actor_id: 'user111', members: [{ id: '444' }] },
      { id: 8, type: 'service', date: '2023-05-12T09:06:00', action: 'pin_message', actor: 'Оля', actor_id: 'user111' },
      { id: 9, type: 'message', date: '2023-05-12T10:00:00', text: 'Я була в програмі 2 рази', from: 'УК СМ Оля @olya_test', from_id: 'user111' },
    ],
  }],
};

test('textOf склеює text_entities', () => {
  assert.equal(textOf([{ text: 'а' }, 'б', { text: 'в' }]), 'абв');
  assert.equal(textOf('просто'), 'просто');
});

test('isNoise: вигуки й смайли — шум, короткі факти лишаються', () => {
  assert.equal(isNoise('))'), true);
  assert.equal(isNoise('Дякую 🙏'), true);
  assert.equal(isNoise('Ахахаха😂'), true);
  assert.equal(isNoise('Я Полтава'), false);
  assert.equal(isNoise('Дніпро'), false);
});

test('flattenExport: без бота, групи й ігор; фото без підпису лишається; вступи окремо', () => {
  const flat = flattenExport(exportFixture);
  assert.equal(flat.chatId, '1234567890');
  assert.equal(flat.linkBase, 'https://t.me/c/1234567890/');
  assert.deepEqual(flat.lines.map(line => line.msg), [2, 5, 9]);
  assert.equal(flat.lines[0].text, 'Мені 30, Полтава');
  assert.equal(flat.lines[1].text, '[фото x.jpg]');
  assert.equal(flat.lines[0].reply, 1);
  assert.deepEqual(Object.keys(flat.senders).sort(), ['111', '222', '333', '444']);
  assert.equal(flat.senders['111'].messages, 3);
  assert.equal(flat.senders['111'].kept, 2);
  assert.equal(flat.senders['222'].kept, 1);
  assert.equal(flat.senders['333'].joined, '2023-05-12T09:00');
  assert.deepEqual(flat.senders['333'].names, ['Нова']);
  assert.deepEqual(flat.senders['444'].names, []);
  assert.deepEqual(flat.joins.map(join => [join.id, join.by]), [['333', '333'], ['444', '111']]);
});

test('groupBySender: блок на людину, порожні позначені', () => {
  const text = groupBySender(flattenExport(exportFixture));
  assert.match(text, /## id111 \| УК СМ Оля @olya_test \| повідомлень 3, змістовних 2/);
  assert.match(text, /2 2023-05-11T20:13 ↩1 Мені 30, Полтава/);
  assert.match(text, /## id444 \| \(без імені\)[^\n]*вступ 2023-05-12\n\(немає змістовних повідомлень\)/);
});

test('matchKeys: display name → @username → idN', () => {
  assert.equal(parseUsername('УК СМ Оля @olya_test 02.09.24'), 'olya_test');
  assert.deepEqual(matchKeys('УК СМ Оля @olya_test', '111'), [['name', 'УК СМ Оля @olya_test'], ['username', 'olya_test'], ['id', 'id111']]);
  assert.deepEqual(matchKeys('', '444'), [['id', 'id444']]);
  assert.deepEqual(matchKeys('Таміла', '555', 'Tamila1003'), [['name', 'Таміла'], ['username', 'Tamila1003'], ['id', 'id555']]);
});

test('pickTarget: перший однозначний ключ, інакше нова чернетка', () => {
  assert.deepEqual(pickTarget([{ kind: 'name', ids: ['A', 'B'] }, { kind: 'id', ids: ['B'] }]), { id: 'B', by: 'id' });
  assert.deepEqual(pickTarget([{ kind: 'name', ids: ['A', 'B'] }]), { id: null, by: 'ambiguous' });
  assert.deepEqual(pickTarget([{ kind: 'id', ids: [] }]), { id: null, by: 'none' });
});

test('historyDecisions: чекає / прийняте / відхилене, лише інспектор', () => {
  const history = {
    a: { actorUid: 'insp', fieldName: 'ownKids', change: { added: ['2'] } },
    b: { actorUid: 'insp', fieldName: 'city', change: { added: ['Полтава'] } },
    c: { actorUid: 'insp', fieldName: 'blood', change: { to: '2+' } },
    d: { actorUid: 'other', fieldName: 'phone', change: { added: ['380000000000'] } },
  };
  const result = historyDecisions(history, { ownKids: { added: ['2'] } }, { city: 'Полтава' }, 'insp');
  assert.deepEqual(result, { pending: ['ownKids=2'], accepted: ['city=Полтава'], rejected: ['blood=2+'] });
});

test('noteDigest: лише рядки «- » і записані telegramId', () => {
  const note = '01.05.2023 | #1 | city | «Полтава»\n[чернетка-аналіз]\n- telegramId: 111 (у telegram як id111).\n- city: Полтава';
  assert.deepEqual(noteDigest(note), { telegramIds: ['111'], lines: ['- telegramId: 111 (у telegram як id111).', '- city: Полтава'], events: [] });
  assert.deepEqual(noteDigest(undefined), { telegramIds: [], lines: [], events: [] });
});

test('overlaySummary ховає лінки повідомлень', () => {
  assert.deepEqual(overlaySummary({ telegram: { added: ['https://t.me/c/1/2', 'id111'] }, ownKids: { added: ['2'] } }),
    { telegram: ['id111'], ownKids: ['2'] });
});

test('reportRows: поля, помилки й pending', () => {
  assert.deepEqual(reportRows({
    id1: { action: 'overlay-extend', cardId: 'AA1', added: { telegram: 2 }, pending: ['birth'] },
    id2: { action: 'draft-new', cardId: '-X', fields: ['name'], noteError: 'PERMISSION_DENIED' },
  }), [
    ['id1', 'AA1', 'overlay-extend', 'telegram+2', 'pending: birth'],
    ['id2', '-X', 'draft-new', 'name', 'PERMISSION_DENIED'],
  ]);
});

test('ігрове вікно: серія бота відсікає підказки, факти з цифрами й поза вікном лишаються', () => {
  const bot = minute => ({ id: 100 + minute, type: 'message', date: `2023-05-11T20:${String(minute).padStart(2, '0')}:00`, text: 'слово', from: 'Крокодил 3 🐊', from_id: 'user1232884816' });
  const say = (id, date, text) => ({ id, type: 'message', date, text, from: 'УК СМ Оля', from_id: 'user111' });
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    bot(10), bot(15), bot(20),
    say(1, '2023-05-11T20:12:00', 'Небо плюс знак зодіаку, друга половинка'),
    say(2, '2023-05-11T20:25:00', 'Мені 30 років, я з Полтави'),
    say(3, '2023-05-11T21:00:00', 'Я зараз у програмі в Києві, все добре'),
  ] }] });
  assert.deepEqual(flat.lines.map(line => line.msg), [2, 3]);
  assert.equal(gameWindows([bot(10)], () => true).length, 0);
});

test('telegramLinkCount — різні лінки t.me/c з картки й оверлея', () => {
  assert.equal(telegramLinkCount(['https://t.me/c/1/2', '@nick', 'id5'], ['https://t.me/c/1/2', 'https://t.me/c/1/3'], undefined), 2);
  assert.equal(telegramLinkCount('https://t.me/c/1/9'), 1);
  assert.equal(telegramLinkCount(undefined), 0);
});

test('decideTarget: точний ключ важливіший за сотні збігів за іменем', () => {
  const manyNames = Array.from({ length: 40 }, (_, i) => `N${i}`);
  const hits = [{ kind: 'name', ids: manyNames }, { kind: 'id', ids: ['-D1'] }];
  assert.deepEqual(idsToDescribe(hits), ['-D1']);
  assert.deepEqual(decideTarget(hits, { '-D1': 'draft' }), { action: 'draft-extend', draftId: '-D1', by: 'exact' });
  assert.deepEqual(decideTarget([{ kind: 'name', ids: manyNames }, { kind: 'id', ids: [] }], {}),
    { action: 'new', reason: 'кілька карток за іменем: 40' });
});

test('decideTarget: картка за id, чернетка поруч — дубль; одна картка лише за іменем позначена', () => {
  const hits = [{ kind: 'name', ids: ['AA1'] }, { kind: 'id', ids: ['AA1', '-D1'] }];
  assert.deepEqual(decideTarget(hits, { AA1: 'card', '-D1': 'draft' }),
    { action: 'overlay', cardId: 'AA1', duplicates: ['-D1'], by: 'exact' });
  assert.equal(decideTarget([{ kind: 'name', ids: ['AA2'] }, { kind: 'id', ids: [] }], { AA2: 'card' }).by, 'name');
  assert.deepEqual(decideTarget([{ kind: 'id', ids: ['AA1', 'AA2'] }], { AA1: 'card', AA2: 'card' }),
    { action: 'overlay', cardId: 'AA1', duplicates: [], by: 'exact', duplicateCards: ['AA2'] });
  assert.deepEqual(decideTarget([{ kind: 'username', ids: ['AA1', 'AA2'] }, { kind: 'id', ids: ['-D1'] }],
    { AA1: 'card', AA2: 'card', '-D1': 'draft' }),
  { action: 'draft-extend', draftId: '-D1', by: 'exact', duplicateCards: ['AA1', 'AA2'] });
  assert.ok(NAME_DESCRIBE_LIMIT >= 1);
});

test('compactDecisions і notesBlocks економлять вивід', () => {
  assert.equal(compactDecisions(['telegram=https://t.me/c/1/2', 'telegram=https://t.me/c/1/3', 'city=Київ']),
    'city=Київ, telegram: 2 лінк(и) t.me/c');
  assert.equal(compactDecisions([]), '—');
  const text = '== AA1 (card)\n- коротко\n\n== AA2 (card)\n- ' + 'x'.repeat(10);
  assert.equal(notesBlocks(text, ['AA2'], 5), '== AA…\n- xxx…');
});

test('decideTarget: чернетка за точним id важливіша за картку лише за іменем', () => {
  const hits = [{ kind: 'name', value: 'Оля', ids: ['AA9'] }, { kind: 'id', value: 'id1', ids: ['-D1'] }];
  assert.deepEqual(decideTarget(hits, { AA9: 'card', '-D1': 'draft' }),
    { action: 'draft-extend', draftId: '-D1', by: 'exact', nameCandidates: ['AA9'] });
});

test('decideTarget: імʼя з 1–2 літер — не ідентифікація, нова чернетка', () => {
  const decision = decideTarget([{ kind: 'name', value: 'S', ids: ['AA9'] }, { kind: 'id', value: 'id1', ids: [] }], { AA9: 'card' });
  assert.equal(decision.action, 'new');
  assert.deepEqual(decision.nameCandidates, ['AA9']);
  assert.equal(nameLetters('УК СМ Оля @olya_test'), 3);
  assert.equal(nameLetters('🌹 S 🥰'), 1);
  assert.equal(decideTarget([{ kind: 'name', value: 'УК СМ Оля 12.05.2025', ids: ['AA2'] }], { AA2: 'card' }).action, 'overlay');
  assert.equal(decideTarget([{ kind: 'name', value: 'УК СМ Оля Коваль', ids: ['AA2'] }], { AA2: 'card' }).action, 'overlay');
});

test('decideTarget: одне імʼя без дати — не ідентифікація картки (чернетка з кандидатом)', () => {
  const decision = decideTarget([{ kind: 'name', value: 'УК СМ Оля', ids: ['AA2'] }], { AA2: 'card' });
  assert.equal(decision.action, 'new');
  assert.deepEqual(decision.nameCandidates, ['AA2']);
  assert.match(decision.reason, /кандидат AA2/);
  assert.deepEqual(decideTarget([{ kind: 'name', value: 'Оля', ids: ['AA2', '-D1'] }], { AA2: 'card', '-D1': 'draft' }),
    { action: 'draft-extend', draftId: '-D1', by: 'name', nameCandidates: ['AA2'] });
  assert.equal(strongNameLabel('УК СМ Оля 12.05.2025'), true);
  assert.equal(strongNameLabel('КМСД Оля 28 Коваль'), true);
  assert.equal(strongNameLabel('УК СМ Оля @olya_test'), false);
});

test('flatten: коротка відповідь «Два» / «Так» лишається, подяка-відповідь — ні', () => {
  const data = { chats: [{ id: -1001, messages: [
    { id: 1, type: 'message', date: '2026-06-01T10:00:00', text: 'Скільки в тебе було кесаревих?', from: 'Ліна', from_id: 'user222' },
    { id: 2, type: 'message', date: '2026-06-01T10:01:00', text: 'Два', from: 'Оля', from_id: 'user111', reply_to_message_id: 1 },
    { id: 3, type: 'message', date: '2026-06-01T10:02:00', text: 'Дякую', from: 'Ліна', from_id: 'user222', reply_to_message_id: 2 },
    { id: 4, type: 'message', date: '2026-06-01T10:03:00', text: 'Ти заміжня?', from: 'Ліна', from_id: 'user222' },
    { id: 5, type: 'message', date: '2026-06-01T10:04:00', text: 'Так', from: 'Оля', from_id: 'user111' },
  ] }] };
  const flat = flattenExport(data);
  assert.deepEqual(flat.lines.map(line => line.msg), [1, 2, 4, 5]);
  assert.equal(isReplyNoise('Два'), false);
  assert.equal(isReplyNoise('Ахаха 😂'), true);
  const chat = parts.parseChat(`${chatHeader(flat)}\n\n${groupBySender(flat)}\n`);
  const view = parts.viewPerson({ key: 'id111', sender: {}, target: null, section: chat.sections.id111, byMsg: chat.byMsg, prev: chat.prev, compactCard });
  assert.match(view, /2 01\.06\.2026 Два\n {2}↩1 \[id222\] Скільки в тебе було кесаревих\?/);
});

test('view: відповідь без ↩ на попереднє запитання — з контекстом ↑', () => {
  const chat = parts.parseChat([
    '# лінк повідомлення: https://t.me/c/1/<id>', '',
    '## id111 | Оля | повідомлень 1, змістовних 1', '5 2026-06-01T10:04 Так', '',
    '## id222 | Ліна | повідомлень 1, змістовних 1', '4 2026-06-01T10:03 Ти заміжня?',
  ].join('\n'));
  const view = parts.viewPerson({ key: 'id111', sender: {}, target: null, section: chat.sections.id111, byMsg: chat.byMsg, prev: chat.prev, compactCard });
  assert.match(view, /5 01\.06\.2026 Так\n {2}↑4 \[id222\] Ти заміжня\?/);
});

test('noteDigest: попередні репродуктивні події стисло (без цитати й лінка)', () => {
  const digest = noteDigest([
    '01.06.2026 | https://t.me/c/1/2 | transfer | «перенос | вдруге» | attempt=2; outcome=negative',
    '01.06.2026 | https://t.me/c/1/3 | city | «Київ»',
    '02.06.2026 | https://t.me/c/1/4 | loss#2 | «завмерла»',
    '- Рядок',
  ].join('\n'));
  assert.deepEqual(digest.events, ['01.06.2026 transfer attempt=2; outcome=negative', '02.06.2026 loss']);
  assert.equal(compactSourceLine('- Рядок'), null);
  const view = parts.viewPerson({
    key: 'id1', sender: {}, target: { kind: 'card', card: {}, note: { lines: [], events: digest.events, telegramIds: [] } },
    section: { head: 'id1', lines: [{ msg: '9', date: '01.06.2026', text: 'Перенос завтра', flags: '', sender: 'id1' }] }, byMsg: {}, compactCard,
  });
  assert.match(view, /H 01\.06\.2026 transfer attempt=2; outcome=negative\nH 02\.06\.2026 loss/);
});

test('лише вступ без цілі: без нової чернетки й без idN-пункту, verify не рахує відсутнім', () => {
  const senders = {
    id1: { messages: 0, joined: '2026-06-01T10:00', cardId: null, action: 'skip (лише вступ, без цілі)', hits: [] },
    id2: { messages: 0, joined: '2026-06-01T10:00', cardId: 'C2', action: 'overlay', hits: [] },
  };
  assert.deepEqual(missingIds(senders), ['id2']);
  assert.equal(onlyJoined(senders.id1), true);
  const filled = parts.fillMissing({ keys: ['id1', 'id2'], items: [], senders, targets: {}, tag: 'b', today: 'd' });
  assert.deepEqual(filled.map(item => item.key), ['id2']);
  assert.match(filled[0].note, /лише вступ до чату 01\.06\.2026/);
});

test('evaluatePlans: повнота й точність за парою повідомлення + ключ, лише для людей еталону', () => {
  const items = [
    { key: 'id1', note: '01.06.2026 | https://t.me/c/1/10 | transfer | «a»\n01.06.2026 | https://t.me/c/1/10 | transfer#2 | «b»\n01.06.2026 | https://t.me/c/1/11 | city | «c»' },
    { key: 'id9', note: '01.06.2026 | https://t.me/c/1/20 | loss | «d»' },
  ];
  const result = parts.evaluatePlans({ people: ['id1'], facts: [{ msg: '10', key: 'transfer' }, { msg: '12', key: 'pregnancy' }] }, items);
  assert.deepEqual(result, {
    expected: 2, found: 2, matched: 1, recall: 50, precision: 50, missed: ['12|pregnancy'], extra: ['11|city'],
  });
});

test('контакти не губляться: контакт-картка, @нік і телефон у грі', () => {
  const bot = minute => ({ id: 100 + minute, type: 'message', date: `2023-05-11T20:${String(minute).padStart(2, '0')}:00`, text: 'слово', from: 'Крокодил 3 🐊', from_id: 'user1232884816' });
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    bot(10), bot(15), bot(20),
    { id: 1, type: 'message', date: '2023-05-11T20:12:00', text: 'пиши @test_curator', from: 'Оля', from_id: 'user111' },
    { id: 2, type: 'message', date: '2023-05-11T21:00:00', text: '', contact_information: { first_name: 'Куратор', phone_number: '+380000000000' }, from: 'Оля', from_id: 'user111' },
    { id: 3, type: 'message', date: '2023-05-11T21:01:00', text: '@abcd', from: 'Оля', from_id: 'user111' },
  ] }] });
  assert.deepEqual(flat.lines.map(line => line.msg), [1, 2, 3]);
  assert.equal(flat.lines[1].text, '[контакт: Куратор, +380000000000]');
  assert.equal(contactText({}), '');
  const posted = flattenExport({ chats: [{ id: -1001, messages: [
    { id: 5, type: 'message', date: '2023-05-11T21:02:00', text: 'Агенція шукає СМ, тел. 0991234567', from: 'Чат', from_id: 'channel1' },
    { id: 6, type: 'message', date: '2023-05-11T21:03:00', text: 'Анонімне питання без контактів', from: 'Чат', from_id: 'channel1' },
  ] }] });
  assert.deepEqual(posted.groupLines.map(line => line.msg), [5]);
  assert.match(groupBySender(posted), /## група \(без відправника\)[^\n]*\n5 2023-05-11T21:02 Агенція шукає СМ, тел\. 0991234567 ⚑контакт/);
  assert.equal(hasContact('мій номер 0991234567'), true);
  assert.equal(hasContact('Я з Полтави'), false);
});

test('lineFlags: вагітність, діти, контакт', () => {
  assert.deepEqual(lineFlags('В мене 18 тиж., ХГЧ ок'), ['⚑вагітність']);
  assert.deepEqual(lineFlags('Синові 2 роки'), ['⚑діти']);
  assert.deepEqual(lineFlags('Погода гарна'), []);
});

test('lineFlags: втрата й ускладнення — підказки для репродуктивної історії', () => {
  assert.deepEqual(lineFlags('Був викидень на 8 тижні'), ['⚑вагітність', '⚑втрата']);
  assert.deepEqual(lineFlags('Два невдалих переноси в 2022'), ['⚑вагітність', '⚑втрата']);
  assert.deepEqual(lineFlags('Эмбрион не прижился'), ['⚑втрата']);
  assert.deepEqual(lineFlags('Завмерла вагітність у 2021'), ['⚑вагітність', '⚑втрата']);
  assert.deepEqual(lineFlags('Друга вагітність з прееклампсією'), ['⚑вагітність', '⚑ускладнення']);
  assert.deepEqual(lineFlags('Пологи без ускладнень'), ['⚑ускладнення']);
  assert.deepEqual(lineFlags('Перенос вдалий, все добре'), ['⚑вагітність']);
});

test('estimateDue: 40 тиж. від терміну на дату або від переносу', () => {
  assert.equal(estimateDue({ at: '2023-10-05', weeks: 18 }), '2024-03-07');
  assert.equal(estimateDue({ at: '2023-10-05', weeks: 18, days: 3 }), '2024-03-04');
  assert.equal(estimateDue({ transfer: '2023-09-21' }), '2024-06-08');
  assert.equal(estimateDue({ transfer: '2023-09-21', embryoDay: 3 }), '2024-06-10');
  assert.equal(estimateDue({ at: '2023-10-05' }), '');
});

test('переслане повідомлення позначене автором оригіналу, а не фактом про відправника', () => {
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    { id: 1, type: 'message', date: '2023-05-11T21:00:00', text: 'Анкета: 29 років, двоє дітей', forwarded_from: 'Марта', from: 'Оля', from_id: 'user111' },
    { id: 2, type: 'message', date: '2023-05-11T21:01:00', text: 'Шукаємо СМ, тел. 0991234567', forwarded_from: null, from: 'Оля', from_id: 'user111' },
    { id: 3, type: 'message', date: '2023-05-11T21:02:00', text: 'Мені 31', from: 'Оля', from_id: 'user111' },
  ] }] });
  assert.deepEqual(flat.lines.map(line => line.text), [
    '↪переслано від Марта: Анкета: 29 років, двоє дітей',
    '↪переслано від прихованого автора: Шукаємо СМ, тел. 0991234567',
    'Мені 31',
  ]);
  assert.equal(forwardedPrefix({}), '');
});

test('chatHeader: основа лінка на повідомлення один раз', () => {
  const flat = flattenExport({ chats: [{ id: -1001234, messages: [] }] });
  assert.equal(chatHeader(flat), '# лінк повідомлення: https://t.me/c/1234/<id> (id — перше число рядка)');
});

test('phoneSearchVariants: every spelling of a third-party number', () => {
  assert.deepEqual(phoneSearchVariants('+380 (93) 000 00 00'),
    ['+380 (93) 000 00 00', '380930000000', '+380930000000', '0930000000']);
  assert.deepEqual(phoneSearchVariants('093-000-00-00'), ['093-000-00-00', '0930000000', '380930000000', '+380930000000']);
  assert.deepEqual(phoneSearchVariants('930000000'), ['930000000', '380930000000', '+380930000000', '0930000000']);
  assert.deepEqual(phoneSearchVariants('+48 93 000 00 00'), ['+48 93 000 00 00', '48930000000', '+48930000000']);
  assert.deepEqual(phoneSearchVariants('Агенція'), ['Агенція']);
  assert.deepEqual(phoneSearchVariants(''), []);
});

// ---------- послідовні частини: view / add / stats (вигадані дані) ----------
const parts = require('./telegramBatchParts.cjs');
const { mergeSeed, missingIds, needsAttention, compactCard } = require('./telegramBatchPrep.cjs');

const chatFixture = [
  '# лінк повідомлення: https://t.me/c/123/<id> (id — перше число рядка)',
  '',
  '## id111 | УК СМ Оля | повідомлень 3, змістовних 3',
  '10 2026-06-01T10:00 Привіт усім',
  '11 2026-06-01T10:05 ↩20 Перенос був 2 тижні тому, тест позитивний ⚑вагітність',
  '12 2026-06-01T10:06 ↩11 Чекаю УЗД',
  '',
  '## id222 | Ліна | повідомлень 1, змістовних 1',
  '20 2026-06-01T09:00 Як у вас пройшов перенос?',
  '',
  '## id333 | Таня | повідомлень 0, змістовних 0 | вступ 2026-06-02',
  '(немає змістовних повідомлень)',
].join('\n');

test('parseChat: розділи, дати, відповіді й мітки окремо від тексту', () => {
  const chat = parts.parseChat(chatFixture);
  assert.equal(chat.linkBase, 'https://t.me/c/123/');
  assert.deepEqual(chat.order, ['id111', 'id222', 'id333']);
  assert.equal(chat.byMsg['11'].reply, '20');
  assert.equal(chat.byMsg['11'].date, '01.06.2026');
  assert.equal(chat.byMsg['11'].flags, '⚑вагітність');
  assert.equal(chat.byMsg['11'].text, 'Перенос був 2 тижні тому, тест позитивний');
  assert.equal(chat.byMsg['20'].sender, 'id222');
});

test('isFactLine: вітання без фактів сховано, ключові слова й довгі тексти — ні', () => {
  const line = text => ({ text, flags: '' });
  assert.equal(parts.isFactLine(line('Привіт усім')), false);
  assert.equal(parts.isFactLine(line('Чекаю УЗД')), true);
  assert.equal(parts.isFactLine(line('Знову проліт')), true);
  assert.equal(parts.isFactLine(line('Йду в ДО')), true);
  assert.equal(parts.isFactLine(line('додому їду')), false);
  assert.equal(parts.isFactLine(line('а'.repeat(250))), true);
  ['З животом важко спати', 'Була загроза, привезли по швидкій', 'Вийшов згусток', 'Зараз на дифі',
    'Малі приболіли', 'Я не платила нічого', 'Були на Лузанівці', 'Дніпро чи Харків', 'Завтра випишуть',
    'Не було, щоб з першого разу'].forEach(text => assert.equal(parts.isFactLine(line(text)), true, text));
  assert.equal(parts.isFactLine(line('Гарного вечора, дівчата')), false);
  assert.equal(parts.isFactLine(line('б'.repeat(85))), true);
});

test('viewPerson: лише факти, контекст відповіді з позначкою чий, без фактів — один рядок', () => {
  const chat = parts.parseChat(chatFixture);
  const sender = { cardId: 'C1', action: 'overlay', hits: [] };
  const target = { kind: 'card', card: { name: 'Оля' }, links: 2, note: { telegramIds: [], lines: ['- Перенос 01.05.2026', '- Любить море'] } };
  const view = parts.viewPerson({ key: 'id111', sender, target, section: chat.sections.id111, byMsg: chat.byMsg, compactCard, facts: true });
  assert.match(view, /↩20 \[id222\] Як у вас/);
  assert.match(view, /↩11 \[вона, вище\]/);
  assert.match(view, /N - Перенос 01\.05\.2026/);
  assert.doesNotMatch(view, /Любить море/);
  assert.match(view, /\+1 рядків нотатки: notes --ids=C1/);
  assert.match(view, /\(\+1 без фактів\)/);
  assert.doesNotMatch(view, /Привіт усім/);
  const empty = parts.viewPerson({ key: 'id333', sender: {}, target: null, section: chat.sections.id333, byMsg: chat.byMsg, compactCard, facts: true });
  assert.match(empty, /— без повідомлень$/);
});

test('view за замовчуванням показує всі повідомлення, фільтр — лише з --facts', () => {
  const chat = parts.parseChat(chatFixture);
  const view = parts.viewPerson({ key: 'id111', sender: {}, target: null, section: chat.sections.id111, byMsg: chat.byMsg, compactCard });
  assert.match(view, /10 01\.06\.2026 Привіт усім/);
  assert.match(view, /12 01\.06\.2026 Чекаю УЗД/);
  assert.doesNotMatch(view, /без фактів/);
});

test('view: короткий факт без ключового слова не губиться (місто, діагноз, короткий розділ)', () => {
  const data = { chats: [{ id: -1001234567890, messages: [
    { id: 1, type: 'message', date: '2026-06-01T10:00:00', text: 'Я з Полтави. Маю ендометріоз.', from: 'Оля', from_id: 'user111' },
    { id: 2, type: 'message', date: '2026-06-01T10:01:00', text: 'Гарного всім вечора', from: 'Ліна', from_id: 'user222' },
  ] }] };
  const flat = flattenExport(data);
  const chat = parts.parseChat(`${chatHeader(flat)}\n\n${groupBySender(flat)}\n`);
  const view = key => parts.viewPerson({ key, sender: {}, target: null, section: chat.sections[key], byMsg: chat.byMsg, compactCard, facts: true });
  assert.match(view('id111'), /1 01\.06\.2026 Я з Полтави\. Маю ендометріоз\./);
  assert.match(view('id222'), /без ключових слів, усі 1:\n2 01\.06\.2026 Гарного всім вечора/);
});

test('resolveQuote: підрядок, «початок…кінець», весь текст; вигадана цитата — помилка', () => {
  const text = 'Перенос був 2 тижні тому, тест позитивний';
  assert.equal(parts.resolveQuote(text, 'тест позитивний'), 'тест позитивний');
  assert.equal(parts.resolveQuote(text, 'Перенос…тому'), 'Перенос був 2 тижні тому');
  assert.equal(parts.resolveQuote(text, ''), text);
  assert.throws(() => parts.resolveQuote(text, 'тест негативний'), /не знайдено/);
  assert.throws(() => parts.resolveQuote('б'.repeat(400), ''), /дай фрагмент/);
});

test('buildItems: цитата з chat.txt, лінк у telegram, telegramId лише без нього в нотатці, чуже повідомлення — помилка', () => {
  const chat = parts.parseChat(chatFixture);
  const senders = { id111: { cardId: 'C1', action: 'overlay' }, id222: { cardId: null, action: 'draft-extend D2' } };
  const targets = { C1: { note: { telegramIds: [] } }, D2: { note: { telegramIds: ['222'] } } };
  const [item] = parts.buildItems({
    spec: 'KEY id111\nF lastDelivery=2027-01-10\nL 11|transfer|Перенос…тому|outcome=pregnancy\n- Чекає УЗД.',
    chat, senders, targets, tag: 'batch_001', today: '18.12.2026',
  });
  assert.equal(item.cardId, 'C1');
  assert.deepEqual(item.changes.lastDelivery, ['2027-01-10']);
  assert.deepEqual(item.changes.telegram, ['https://t.me/c/123/11', 'id111']);
  assert.equal(item.note, [
    '01.06.2026 | https://t.me/c/123/11 | transfer | «Перенос був 2 тижні тому» | outcome=pregnancy',
    '[чернетка-аналіз 18.12.2026, batch_001]',
    '- telegramId: 111 (у telegram як id111).',
    '- Чекає УЗД.',
  ].join('\n'));
  const [draft] = parts.buildItems({ spec: 'KEY id222\n- Питала про перенос.', chat, senders, targets, tag: 't', today: 'd' });
  assert.equal(draft.cardId, undefined);
  assert.doesNotMatch(draft.note, /telegramId/);
  assert.throws(() => parts.buildItems({ spec: 'KEY id111\nL 20|transfer||', chat, senders, targets, tag: 't' }), /не її \(id222\)/);
  assert.throws(() => parts.buildItems({ spec: 'KEY id999', chat, senders, targets, tag: 't' }), /немає в match\.json/);
});

test('flattenExport: фото адміна без відправника і картка-контакт з полями в повідомленні не губляться', () => {
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    { id: 1, type: 'message', date: '2026-12-18T00:06:47', post_author: 'Admin', photo: 'photos/m1/582.jpg', text: 'За питайте!' },
    { id: 2, type: 'message', date: '2026-12-15T08:12:21', from: 'Олена', from_id: 'user7', media_type: 'contact', first_name: 'Наталі', last_name: 'Палата', phone_number: '+380638986035', text: '' },
  ] }] });
  assert.equal(flat.groupLines.length, 1);
  assert.match(flat.groupLines[0].text, /\[фото photos\/m1\/582\.jpg\] За питайте!/);
  assert.match(flat.lines.map(line => line.text).join(' '), /\[контакт: Наталі Палата, \+380638986035\]/);
});

test('buildItems і flattenExport: імʼя в чаті й @username з експорту йдуть у telegram разом з idN', () => {
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    { id: 1, type: 'message', date: '2026-10-12T10:00:00', from: 'Таміла', from_id: 'user555', from_username: 'Tamila1003', text: 'Шукаємо сурмам, тел 0689434824' },
  ] }] });
  assert.equal(flat.senders['555'].username, 'Tamila1003');
  const chat = parts.parseChat(chatFixture);
  const senders = { id111: { cardId: 'C1', action: 'overlay', name: 'Агенція Мрія', username: 'mriya_ag' } };
  const [item] = parts.buildItems({ spec: 'KEY id111\nF agencyName=Мрія', chat, senders, targets: {}, tag: 't', today: 'd' });
  assert.deepEqual(item.changes.telegram, ['Агенція Мрія', 'mriya_ag', 'id111']);
  assert.deepEqual(item.changes.agencyName, ['Мрія']);
});

test('fillMissing: idN-пункт лише для тих, у кого idN ще немає на цілі', () => {
  const senders = {
    id111: { cardId: 'C1', action: 'overlay', hits: [{ kind: 'id', value: 'id111', ids: ['C1'] }] },
    id222: { cardId: 'C2', action: 'overlay (лише за іменем — перевірити)', hits: [{ kind: 'name', value: 'Ліна', ids: ['C2'] }], messages: 1 },
    id333: { cardId: null, action: 'new draft (none)', hits: [], messages: 2 },
  };
  const filled = parts.fillMissing({ keys: ['id111', 'id222', 'id333'], items: [], senders, targets: {}, tag: 'b', today: 'd' });
  assert.deepEqual(filled.map(item => item.key), ['id222', 'id333']);
  assert.match(filled[0].note, /лише за іменем контакту \(b\) — перевірити/);
  assert.equal(filled[0].cardId, 'C2');
  assert.match(filled[1].note, /telegramId: 333/);
  assert.deepEqual(filled[1].changes, { telegram: ['id333'] });
});

test('mergeItems, partKeys, planStats', () => {
  assert.deepEqual(parts.mergeItems([{ key: 'a', v: 1 }, { key: 'b' }], [{ key: 'a', v: 2 }]), [{ key: 'a', v: 2 }, { key: 'b' }]);
  assert.deepEqual(parts.partKeys(['a', 'b', 'c', 'd'], 2, 3), ['d']);
  assert.equal(parts.partCount(['a', 'b', 'c', 'd'], 3), 2);
  const stats = parts.planStats([{ changes: { telegram: [], lastDelivery: ['x'] }, note: '01.06.2026 | l | transfer | «x»\n01.06.2026 | l | transfer#2 | «y» | certainty=verify\n- перевірити дату' }]);
  assert.equal(stats.keys.transfer, 2);
  assert.equal(stats.verify, 2);
  assert.deepEqual(stats.fields, { lastDelivery: 1 });
});

test('mergeSeed, missingIds, needsAttention', () => {
  assert.deepEqual(mergeSeed({ id1: { cardId: 'X' } }, { id1: { cardId: 'Y' }, id2: { cardId: 'Z' } }),
    { merged: { id1: { cardId: 'X' }, id2: { cardId: 'Z' } }, added: 1 });
  assert.deepEqual(missingIds({
    id1: { messages: 1, hits: [{ kind: 'id', value: 'id1', ids: ['C'] }] },
    id2: { messages: 1, hits: [{ kind: 'name', value: 'id2', ids: ['C'] }, { kind: 'id', value: 'id2', ids: [] }] },
  }), ['id2']);
  assert.equal(needsAttention('overlay'), false);
  assert.equal(needsAttention('draft-extend D1'), false);
  assert.equal(needsAttention('overlay (лише за іменем — перевірити)'), true);
  assert.equal(needsAttention('new draft (none)'), true);
});

test('контекст ↑ лише для справді сусіднього повідомлення; «Так» одразу після запитання лишається', () => {
  const msg = (id, date, text, from) => ({ id, type: 'message', date, text, from, from_id: from === 'Ліна' ? 'user222' : 'user111' });
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    msg(1, '2026-06-01T10:00:00', 'Ти заміжня?', 'Ліна'),
    msg(2, '2026-06-02T10:00:00', 'Ні', 'Оля'),
    msg(3, '2026-06-02T10:01:00', 'Звісно', 'Оля'),
    msg(4, '2026-06-03T10:00:00', 'Діти є?', 'Ліна'),
    msg(5, '2026-06-03T10:02:00', 'Так', 'Оля'),
  ] }] });
  assert.deepEqual(flat.lines.map(line => line.msg), [1, 3, 4, 5]);
  const chat = parts.parseChat(`${chatHeader(flat)}\n\n${groupBySender(flat)}\n`);
  assert.equal(parts.questionFor(chat.byMsg['3'], chat), null);
  assert.equal(parts.questionFor(chat.byMsg['5'], chat).msg, '4');
});

test('view: понад HEAVY_LINES повідомлень — лише «про себе», решта з лічильником і --all', () => {
  const filler = Array.from({ length: parts.HEAVY_LINES }, (_, index) => `${1000 + index} 2026-06-02T10:00 ↩30 Ну його нафіг`);
  const text = [
    '# лінк повідомлення: https://t.me/c/123/<id> (id — перше число рядка)',
    '',
    '## id444 | УК СМ Марта | повідомлень багато',
    '40 2026-06-01T10:00 У меня токсикоз ужас',
    '41 2026-06-01T10:01 Сегодня выпила таблетку, завтра еще 4 штуки',
    '42 2026-06-01T10:02 ↩31 По эмбриону 6 а по узи 7 недель',
    '43 2026-06-01T10:03 ↩30 В Киеве 3 тревоги за день',
    '44 2026-06-01T10:04 Анонімне / Зараз 32 тижні, двійня, у мене тягне живіт ⚑вагітність',
    '45 2026-06-01T10:05 ↪переслано від channel: обстріл 5 будинків',
    '46 2026-06-01T10:06 ↩30 Срок уже почти ⚑вагітність',
    '47 2026-06-01T10:07 ↩32 Так',
    '34 2026-06-01T10:08 Так',
    ...filler,
    '',
    '## id555 | Інна | повідомлень 2',
    '30 2026-06-01T09:00 Новини з міста',
    '31 2026-06-01T09:01 А какой у тебя срок',
    '32 2026-06-01T09:02 Ти заміжня?',
    '33 2026-06-01T10:07 Діти є?',
  ].join('\n');
  const chat = parts.parseChat(text);
  const view = parts.viewPerson({ key: 'id444', sender: {}, target: null, section: chat.sections.id444, byMsg: chat.byMsg, prev: chat.prev, compactCard });
  ['40 ', '41 ', '42 ', '46 ', '47 ', '34 '].forEach(msg => assert.match(view, new RegExp(`^${msg}`, 'm'), msg));
  ['43 ', '44 ', '45 ', '1000 '].forEach(msg => assert.doesNotMatch(view, new RegExp(`^${msg}`, 'm'), msg));
  assert.match(view, /\(\+\d+ не про себе: .*view --ids id444 --all\)/);
  const full = parts.viewPerson({ key: 'id444', sender: {}, target: null, section: chat.sections.id444, byMsg: chat.byMsg, prev: chat.prev, compactCard, all: true });
  assert.match(full, /^1000 /m);
  assert.match(full, /^44 /m);
});

test('flattenExport: вкладення учасниць — фото, зображення й PDF файлом; стікери ні', () => {
  const from = { type: 'message', from: 'Ліна', from_id: 'user222' };
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    { ...from, id: 1, date: '2026-12-15T10:00:00', media_type: 'photo', photo: 'photos/m1003757562984/50968.jpg', photo_status: 'saved', text: '' },
    { ...from, id: 2, date: '2026-12-15T10:01:00', media_type: 'sticker', photo: 'photos/m1/2.webp', photo_status: 'saved', text: '' },
    { ...from, id: 3, date: '2026-12-15T10:02:00', file: 'files/hcg.pdf', mime_type: 'application/pdf', text: '' },
    { ...from, id: 4, date: '2026-12-15T10:03:00', photo: '(File not included. Change data exporting settings to download.)', text: 'Дякую' },
    { ...from, id: 5, date: '2026-12-15T10:04:00', media_type: 'voice_message', text: '' },
  ] }] });
  assert.deepEqual(flat.lines.map(line => line.text), [
    '[фото photos/m1003757562984/50968.jpg]', '[файл files/hcg.pdf]', '[фото не вивантажено] Дякую',
  ]);
  const text = groupBySender(flat);
  // Число в шляху схоже на телефон — позначки контакту бути не повинно.
  assert.match(text, /50968\.jpg\] ⚑фото\n/);
  const chat = parts.parseChat(text);
  assert.deepEqual(parts.unreadPhotos(chat).map(photo => photo.msg), ['1', '3']);
});

test('фото: P підтверджує перегляд, «фото:» дає цитату лише для повідомлення з фото', () => {
  const chat = parts.parseChat([
    '# лінк повідомлення: https://t.me/c/123/<id> (id — перше число рядка)', '',
    '## id222 | Ліна | повідомлень 2, змістовних 2',
    '20 2026-12-15T09:00 [фото photos/20.jpg] ⚑фото',
    '21 2026-12-15T09:01 ↪переслано від Клініка: [фото photos/21.jpg] ⚑фото',
    '22 2026-12-15T09:02 Без фото',
  ].join('\n'));
  const taken = parts.takePhotoLines('P 20|аналіз ХГЧ: Ліна Т., 1998 р.н., 0,388\nKEY id222\nL 20|pregnancy|фото: ХГЧ 0,388 мМО/мл|hcg=0.388', chat);
  assert.deepEqual(Object.keys(taken.seen), ['20']);
  assert.deepEqual(parts.unreadPhotos(chat, taken.seen, ['id222']).map(photo => photo.msg), ['21']);
  assert.equal(parts.isSelfLine(chat.byMsg['21'], chat, 'id222'), true);
  const senders = { id222: { cardId: null, action: 'new draft (none)' } };
  const [item] = parts.buildItems({ spec: taken.spec, chat, senders, targets: {}, tag: 't', today: 'd' });
  assert.match(item.note, /15\.12\.2026 \| https:\/\/t\.me\/c\/123\/20 \| pregnancy \| «фото: ХГЧ 0,388 мМО\/мл» \| hcg=0\.388/);
  assert.throws(() => parts.takePhotoLines('P 22|щось', chat), /немає вивантаженого фото/);
  assert.throws(() => parts.takePhotoLines('P 20|', chat), /що на фото/);
  assert.throws(() => parts.buildItems({ spec: 'KEY id222\nL 22|birth|фото: 1998', chat, senders, targets: {}, tag: 't' }), /немає вивантаженого фото/);
});

test('add: план не пишеться, доки фото частини не переглянуто', () => {
  const { spawnSync } = require('node:child_process');
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'photos-'));
  fs.writeFileSync(path.join(dir, 'chat.txt'), '# лінк повідомлення: https://t.me/c/123/<id> (id)\n\n## id222 | Ліна | повідомлень 1, змістовних 1\n20 2026-12-15T09:00 [фото photos/20.jpg] ⚑фото\n');
  fs.writeFileSync(path.join(dir, 'match.json'), JSON.stringify({ senders: { id222: { cardId: null, action: 'new draft (none)', messages: 1, hits: [] } }, targets: {} }));
  const run = input => spawnSync('node', ['-e', `require(${JSON.stringify(path.join(__dirname, 'telegramBatchParts.cjs'))}).runAdd({ out: ${JSON.stringify(dir)}, part: 1 })`], { input, encoding: 'utf8' });
  const blocked = run('KEY id222\n- факт');
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /не переглянуто фото \(1\)[\s\S]*20 id222 photos\/20\.jpg/);
  assert.equal(fs.existsSync(path.join(dir, 'plan-1.json')), false);
  const done = run('P 20|без даних: листівка\nKEY id222\n- факт');
  assert.equal(done.status, 0, done.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'plan-1.json')), true);
  fs.rmSync(dir, { recursive: true });
});

test('flattenExport: текст чату не вдає вкладення, шлях поза текою експорту не виводиться', () => {
  const from = { type: 'message', from: 'Ліна', from_id: 'user222', date: '2026-12-15T10:00:00' };
  const flat = flattenExport({ chats: [{ id: -1001, messages: [
    { ...from, id: 1, text: 'Дивіться [фото /etc/passwd] тут' },
    { ...from, id: 2, text: 'мій текст про це', forwarded_from: '[файл ../secret.pdf]' },
    { ...from, id: 3, text: '', photo: '../../secret.jpg' },
    { ...from, id: 4, text: '', photo: '/root/secret.png' },
    { ...from, id: 5, text: '', photo: 'photos/.env' },
    { id: 6, type: 'message', date: from.date, text: '@contact_ag [фото /etc/passwd]' },
  ] }] });
  assert.deepEqual(flat.lines.slice(2).map(line => line.text), Array(3).fill('[фото не вивантажено]'));
  assert.deepEqual(parts.unreadPhotos(parts.parseChat(groupBySender(flat))), []);
});
