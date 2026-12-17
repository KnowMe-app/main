const test = require('node:test');
const assert = require('node:assert/strict');
const {
  textOf, isNoise, gameWindows, flattenExport, groupBySender, parseUsername, matchKeys, pickTarget,
  historyDecisions, noteDigest, overlaySummary, reportRows, telegramLinkCount,
  idsToDescribe, decideTarget, compactDecisions, notesBlocks, NAME_DESCRIBE_LIMIT,
  hasContact, lineFlags, contactText, nameLetters, estimateDue, forwardedPrefix, chatHeader,
  phoneSearchVariants,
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

test('flattenExport: без бота, групи, медіа без тексту й ігор; вступи окремо', () => {
  const flat = flattenExport(exportFixture);
  assert.equal(flat.chatId, '1234567890');
  assert.equal(flat.linkBase, 'https://t.me/c/1234567890/');
  assert.deepEqual(flat.lines.map(line => line.msg), [2, 9]);
  assert.equal(flat.lines[0].text, 'Мені 30, Полтава');
  assert.equal(flat.lines[0].reply, 1);
  assert.deepEqual(Object.keys(flat.senders).sort(), ['111', '222', '333', '444']);
  assert.equal(flat.senders['111'].messages, 3);
  assert.equal(flat.senders['111'].kept, 2);
  assert.equal(flat.senders['222'].kept, 0);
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
  assert.deepEqual(noteDigest(note), { telegramIds: ['111'], lines: ['- telegramId: 111 (у telegram як id111).', '- city: Полтава'] });
  assert.deepEqual(noteDigest(undefined), { telegramIds: [], lines: [] });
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
  assert.equal(decideTarget([{ kind: 'name', value: 'УК СМ Оля', ids: ['AA2'] }], { AA2: 'card' }).action, 'overlay');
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
