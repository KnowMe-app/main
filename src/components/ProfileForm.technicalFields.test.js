import fs from 'fs';
import path from 'path';

describe('ProfileForm technical settings', () => {
  const source = fs.readFileSync(path.join(__dirname, 'ProfileForm.jsx'), 'utf8');

  it('не має керування знятими правами', () => {
    // `accessLevel` і `canCreateProfiles` прибрано 22.11 — разом з полями форми.
    expect(source).not.toContain("name: 'canCreateProfiles'");
    expect(source).not.toContain('aria-label="Дозволити створення карток"');
  });

  it('keeps technical fields admin-only and renders them after regular fields', () => {
    expect(source).toContain("!PROFILE_FORM_TECHNICAL_FIELDS.has(field.name)");
    expect(source).toContain('...normalizedFieldsToRender.filter(field => PROFILE_FORM_TECHNICAL_FIELDS.has(field.name))');
    expect(source).toContain('<TechnicalFieldsSection key={block.path} data-form-section={block.id}>');
  });

  it('малює кожен блок згортаним і підписує його словом і вузлом', () => {
    // Блок = вузол бекенду: назва словами й дрібна адреса вузла в одному рядку.
    expect(source).toContain('<BlockTitle>{block.title}</BlockTitle>');
    expect(source).toContain('aria-expanded={block.isOpen}');
    expect(source).toContain('onClick={() => toggleProfileFormBlock(block.id)}');
    // Полем малюється лише те, що в картці є; решта — чіпами «Додати поле».
    expect(source).toContain('<ReadOnlyFieldset disabled={Boolean(block.readOnly)}><FieldsGrid>{(() => {');
    expect(source).toContain('groupMetricRowFields(block.shownFields)');
  });

  it('зводить блоки за шляхом, тож той самий вузол не малюється двічі', () => {
    // Права доступу живуть у тому самому `profileTechnical`, що й решта
    // технічного: окремим блоком вузол з'являвся у формі двічі.
    expect(source).toContain('const existing = byPath.get(header.path);');
  });

  it('keeps the PP parser as the first visible input', () => {
    const parserPosition = source.indexOf('fieldName="ppTechnicalInput"');
    const fieldsLoopPosition = source.indexOf('{sortedFieldsToRender');
    expect(parserPosition).toBeGreaterThan(-1);
    expect(parserPosition).toBeLessThan(fieldsLoopPosition);
  });
});
