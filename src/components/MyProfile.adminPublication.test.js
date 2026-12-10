import fs from 'fs';
import path from 'path';

// «Як бачить користувач («Мій профіль»)» в `AddNewProfile` показував розділи
// анкети без блоку «Публікація», і адмін не міг опублікувати чи сховати
// анкету (і з нею програми агенції) так, як це робить власниця.
describe('«Як бачить користувач»: публікація для адміна', () => {
  const source = fs.readFileSync(path.join(__dirname, 'MyProfile.jsx'), 'utf8');
  const adminBranch = source.slice(
    source.indexOf('  if (adminProfile) {'),
    source.indexOf('// Липке редактора програм стає під липкою смугою прогресу'),
  );
  const card = source.slice(source.indexOf('const publishCard = ('), source.indexOf('  if (adminProfile) {'));

  it('ставить блок «Публікація» під анкетою, крім чернетки', () => {
    expect(adminBranch).toContain('{adminProfile.isDraft ? null : publishCard}');
    expect(source).toContain("...(adminProfile.isDraft ? [] : [{ key: 'publish', title: 'Публікація', isVirtual: true }]),");
  });

  it('пише публікацію адмінським збереженням картки, а не власницьким', () => {
    expect(source).toContain('? Promise.resolve(adminProfile.onCommit(nextState, directFields))');
    ['publishProfile', 'hideProfile', 'publishRole', 'unpublishRole'].forEach(name => {
      const start = source.indexOf(`const ${name} = async`);
      const body = source.slice(start, source.indexOf('\n  };\n', start));
      expect(body).toContain('await savePublication(nextState, [');
      expect(body).not.toContain('await saveState(');
    });
  });

  it('не показує адмінові власницьких частин блоку', () => {
    expect(source).toContain('const canShareByLink = !isAdminEditor && Boolean(userId)');
    expect(source).toContain('const visibilityWayCount = isAdminEditor ? 1 :');
    expect(card).toContain('canOfferLikedAudience && !isAdminEditor ? (');
    expect(card).toContain('isProfileAccessConfirmed && !isAdminEditor ? (\n        <ClearAnketaList');
    expect(card).toContain('isProfileAccessConfirmed && !isAdminEditor ? <TelegramLinkCard');
    expect(card).toContain('isProfileAccessConfirmed && !isAdminEditor ? <SignInMethodsCard');
    expect(card).toContain('showCardPreview && previewCards.length && !isAdminEditor ? (');
  });

  // Одна анкета, відкрита лише вподобаним: без окремої кнопки адмін мав би
  // лише «Опублікувати для всіх».
  it('лишає адмінові «Приховати» для анкети, відкритої лише вподобаним', () => {
    expect(card).toContain("{isAdminEditor && isLikedAudience && rolesList.length < 2 ? (\n          <LikedAudienceBtn type=\"button\" data-testid=\"admin-hide-liked-audience\" onClick={hideProfile}>");
  });

  it('не чіпає переліку вподобаних і чернетки власниці з адмінського режиму', () => {
    expect(source).toContain('if (wasLikedAudience && !isAdminEditor) await closeLikedAudience();');
    expect(source).toContain('if (!isAdminEditor) localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);');
  });
});
