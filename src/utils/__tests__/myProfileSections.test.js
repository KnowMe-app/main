import { buildParentRoleSections, listPersonPublishFields, listRequiredSectionFields } from '../myProfileSections';

describe('анкета біологічних батьків у «Моєму профілі»', () => {
  it('публікацію тримає лише «кого шукаєте»; програми, «як шукаєте» й «Про нас» — за бажанням', () => {
    const [search, programs] = buildParentRoleSections({ parentOnly: true, ownsPrograms: true });
    expect(search.fields).toEqual(['seeking', 'parentVia', 'moreInfo_main']);
    expect(listRequiredSectionFields(search)).toEqual(['seeking']);
    expect(programs.fields).toEqual(['programs']);
    expect(listRequiredSectionFields(programs)).toEqual([]);
  });

  // «Де програма» тепер у самій програмі: форма показує лише записане.
  it('«Де програма» — лише коли воно вже записане, і публікацію не тримає', () => {
    expect(buildParentRoleSections({ parentOnly: true })[0].fields).not.toContain('programLocation');
    const [search] = buildParentRoleSections({ parentOnly: true, showProgramLocation: true });
    expect(search.fields).toContain('programLocation');
    expect(listRequiredSectionFields(search)).toEqual(['seeking']);
  });

  it('програми батьків стоять лише там, де немає агенції чи клініки', () => {
    expect(buildParentRoleSections({ parentOnly: true, ownsPrograms: false })).toHaveLength(1);
  });

  it('«Про нас» лишається в анкеті людини, коли поруч є її власна роль', () => {
    const [search] = buildParentRoleSections({ parentOnly: false });
    expect(search.fields).toEqual(['seeking', 'parentVia']);
    expect(search.extraFields).toEqual([]);
  });

  it('спільно необовʼязкові поля читача теж не тримають публікацію', () => {
    const personal = { key: 'personal', fields: ['name', 'phone', 'country', 'region', 'city'] };
    expect(listRequiredSectionFields(personal, { optional: new Set(['region']) })).toEqual(['name', 'phone', 'country', 'city']);
  });
});

describe('мінімум перед публікацією особистої анкети', () => {
  it('донорці досить імені й телефону', () => {
    expect(listPersonPublishFields(['ed'])).toEqual(['name', 'phone']);
    // Агенція, яка ще й СМ: агентська анкета на поля СМ не чекає.
    expect(listPersonPublishFields(['ag'])).toEqual(['name', 'phone']);
  });

  it('СМ — ще прізвище, вік, місце, зріст, вага, кров і пологи', () => {
    const fields = ['name', 'surname', 'phone', 'birth', 'country', 'city', 'height', 'weight', 'blood', 'maritalStatus', 'ownKids', 'lastDelivery', 'csection'];
    expect(listPersonPublishFields(['sm'])).toEqual(fields);
    expect(listPersonPublishFields(['ed', 'sm'], { ownKids: '2' })).toEqual(fields);
  });

  it('без пологів дати останніх і кесаревого не питає', () => {
    const fields = listPersonPublishFields(['sm'], { ownKids: ['1', '0'] });
    expect(fields).toContain('ownKids');
    expect(fields).not.toContain('lastDelivery');
    expect(fields).not.toContain('csection');
  });
});
