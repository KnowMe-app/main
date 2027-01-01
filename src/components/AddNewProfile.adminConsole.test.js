import fs from 'fs';
import path from 'path';
import { getCardListField, getCardListPreset } from 'utils/cardListQuery';
import { CARD_LIST_PRIMARY_COLLECTIONS } from 'utils/cardListCollections';
import { MATCHING_CARD_ORDER_FIELD } from 'utils/matchingCardIndex';

// Адмінська панель на `AddNewProfile`.
//
// Кнопки тут стояли одним килимом однакових прямокутників, і дві з них робили
// протилежні за ціною речі поруч без жодної різниці на вигляд («Очистити кеш»
// і «Картки», тобто перебудова вузла на всю колекцію). Тест стереже саме те, що
// коштувало розбору: групи лишились групами, дві нові добірки ведуть туди, куди
// обіцяють, а «Стрічка» гортається тим самим полем і межами, що й `/matching`.
describe('AddNewProfile admin console', () => {
  const source = fs.readFileSync(path.join(__dirname, 'AddNewProfile.jsx'), 'utf8');

  it('розкладає панель по групах, а не одним рядом кнопок', () => {
    expect(source).toContain('<ConsolePanel ');
    // Плаский контейнер кнопок пішов разом зі своїм стилем.
    expect(source).not.toContain('<ButtonsContainer>');

    ['Дублікати', 'Дані', 'Сервіс', 'Обслуговування бази'].forEach(group => {
      expect(source).toMatch(new RegExp(`<ToolGroupTitle(?: \\$danger)?>\\s+${group}\\s`));
    });
  });

  it('що показати — панель «Списку» на виду, а «Інструменти» — під списком', () => {
    // Що показати — щоденна робота; у згорнутих «Інструментах» лишається
    // рідкісне й небезпечне, і вони стартують згорнутими. 
    const panel = source.slice(source.indexOf('<CardListPanel'), source.indexOf('</CardListPanel>'));
    expect(panel).toContain('selection={cardListSelection}');
    expect(panel).toContain('onSelect={handleCardListSelectionChange}');
    expect(panel).toContain('specialViews={listPanelSpecialViews}');
    expect(panel).toContain('filterChips={activeListFilterChips}');
    expect(CARD_LIST_PRIMARY_COLLECTIONS.map(collection => collection.label))
      .toEqual(['Кому дзвонити', 'Обрані', 'Стрічка', 'Усі картки']);
    ["label: 'Цикл'", "label: 'Пропозиції'", "label: 'Хто шукав'"].forEach(label => {
      expect(source).toContain(label);
    });
    expect(source.indexOf('</CardListPanel>')).toBeLessThan(source.indexOf('<UsersList'));
    // На десктопі «Інструменти» — у бічній колонці під панеллю, на телефоні
    // обгортки колонки немає, і `order` ставить їх під список.
    expect(source).toContain('<ConsolePanel style={{ order: 1 }}>');
    expect(source).toMatch(/const ListSide = styled\.aside`\s+display: contents;/);
    expect(source).toContain("return localStorage.getItem(ADMIN_CONSOLE_OPEN_KEY) === 'true';");
    // Шухляди «Сортування» з готовими списками, полями й «картками без
    // значення» більше немає: та сама «Обрані» стояла в ній тричі.
    expect(source).not.toContain('CardListQueryControls');
    expect(source).not.toContain('CARD_LIST_PRIMARY_PRESETS');
  });

  it('пошук обирає глибину, а не два десятки полів', () => {
    // Ключ `searchId` — саме значення, поле розпізнає `SearchBar`, тож чіпи
    // полів лише ховали знайдене. Поля ввімкнені завжди.
    expect(source).not.toContain('SEARCH_SCOPE_BLOCKS');
    expect(source).toContain("exact: { searchId: true, partialUserId: true, searchKey: false, equalToAllCards: false, broadTextSearch: false },");
    expect(source).toContain("full: { searchId: true, partialUserId: true, searchKey: true, equalToAllCards: true, broadTextSearch: true },");
    expect(source).toContain('return buildEnabledSearchKeys(resolveSearchDepth(parsed));');
  });

  it('«Стрічка» — запит «Списку» за полем і межами стрічки matching', () => {
    // Окремий завантажувач стрічки (`loadMoreUsersFeedDate`) з власним
    // курсором пішов: «Стрічка» — це той самий двигун за полем, за яким
    // гортає `/matching`, з тими самими межами (`startAt('')`,
    // `endAt(сьогодні)`). Що й порядок той самий, стереже
    // `config.cardListBackend.test.js` проти справжнього `fetchMatchingCardsPage`.
    const feed = getCardListPreset('feed');
    expect(feed.query).toEqual({ field: 'feedDate', direction: 'desc', range: 'upToToday', missing: 'exclude' });
    expect(getCardListField('feedDate').source).toEqual({ kind: 'child', path: 'matchingCards', child: MATCHING_CARD_ORDER_FIELD });
    expect(source).not.toContain('loadMoreUsersFeedDate');
    expect(source).not.toContain('FEED_DATE_FILTER');
  });

  it('усі колекції — один двигун, а черга доповнень — окрема добірка', () => {
    expect(source).toContain('const normalized = buildCardListQueryFromSelection(nextSelection);');
    expect(source).toContain("openCardList(normalized, { reopen: listPanelView !== 'list' });");
    // Порожня сторінка посеред колекції лишає «далі»: інакше картки за
    // курсором після сторінки без збігів були б недосяжні.
    expect(source).toContain("(renderVisibleIds.length > 0 || (hasMore && listPanelView !== 'idle' && !searchLoading))");
    expect(source).not.toContain('loadNextReactionBatch');
    expect(source).not.toContain('startReactionPaging');

    expect(source).toContain("const OVERLAY_REVIEW_FILTER = 'OVERLAY_REVIEW';");
    expect(source).toContain('onSelect: () => openCardCollection(OVERLAY_REVIEW_FILTER),');
    expect(source).toContain('if (currentFilter === OVERLAY_REVIEW_FILTER) {');
  });

  it('черга пропозицій доступна на адмінському екрані й показується замість списку анкет', () => {
    expect(source).toMatch(/<ProposalReviewQueue\s+onOpenCard=\{handleOpenProfileById\}/);
    expect(source).toContain('readOnly={!canGrantProfilePrivileges(auth.currentUser?.uid)}');
    // Інакше під чергою малювався б ще й порожній `UsersList` зі своєю пагінацією.
    expect(source).toContain('{!userNotFound && currentFilter !== OVERLAY_REVIEW_FILTER && (');
  });

  it('екрана міграції users/newUsers більше немає', () => {
    // Міграцію завершено, а з колекцією `users` застосунок більше не працює
    // взагалі — тож і входу в окремий екран міграції (`/rtdb-migration`) нема.
    expect(source).not.toContain("navigate('/rtdb-migration')");
  });

  it('роботи індексації згруповані за тим, що вони роблять', () => {
    const groupsBody = source.slice(
      source.indexOf('const INDEX_JOB_GROUPS = ['),
      source.indexOf('const ADMIN_CONSOLE_OPEN_KEY'),
    );

    expect(groupsBody).toContain("title: 'Локально, з JSON'");
    expect(groupsBody).toContain("note: 'нічого не пише в базу'");
    expect(groupsBody).toContain("title: 'На бекенді'");
    expect(groupsBody).toContain("note: 'переписує вузол цілком'");

    // Жодна робота не загубилась при перекладанні зі старого стовпчика.
    ['searchLocalIdAndKey', 'searchLocalImtHeightWeight', 'searchKeyUsersAll', 'stimulationShortcuts']
      .forEach(job => expect(groupsBody).toContain(`key: '${job}'`));
  });
});
