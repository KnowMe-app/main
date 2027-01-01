const fs = require('fs');
const path = require('path');

/**
 * Донорці досить імені й телефону, СМ — ще й того, без чого її не розглянуть
 * (`listPersonPublishFields`; самі переліки — `myProfileSections.test.js`).
 */
describe('мінімум для публікації особистої анкети', () => {
  const source = fs.readFileSync(path.join(__dirname, 'MyProfile.jsx'), 'utf8');

  it('бере перелік за роллю, яку публікують', () => {
    expect(source).toContain('listSectionPublishFields(section, onlyRole ? [onlyRole] : rolesList, currentState)');
    expect(source).toContain('!PERSON_ANKETA_FIELDS.has(name) || personFields.includes(name)');
    // Галочка розділу рахує те саме, а не всі необовʼязкові питання.
    expect(source).toContain('const required = listSectionPublishFields(section, rolesList, state);');
    // «2019» і «05.2019» поле приймає — публікація теж.
    expect(source).toContain("fieldName === 'lastDelivery' && !readDeliveryDate(currentState[fieldName]).ok");
  });

  // Агенцію чи клініку тримають лише телефон і програми.
  it('не вимагає від організації назви, контакту, пошти, країни, міста й опису', () => {
    const block = source.slice(
      source.indexOf('const ORGANISATION_ONLY_OPTIONAL_FIELDS = new Set(['),
      source.indexOf('const ORGANISATION_ONLY_OPTIONAL_FIELDS = new Set([') + 200,
    );
    ['name', 'agencyName', 'surname', 'email', 'country', 'city', 'moreInfo_main']
      .forEach(field => expect(block).toContain(`'${field}'`));
    expect(block).not.toContain("'phone'");
    expect(source).toContain('? ORGANISATION_ONLY_OPTIONAL_FIELDS');
  });

  it('називає всі порожні поля, а не перше', () => {
    expect(source).toContain('missingFieldNames.slice(0, MISSING_FIELDS_TOAST_LIMIT).map(resolveRequiredFieldLabel)');
    expect(source).toContain('data-testid="publish-missing"');
  });

  it('тримає головну дію під рукою, поки анкету не опубліковано', () => {
    expect(source).toContain('data-testid="publish-dock"');
    expect(source).toContain('bottom: var(--km-bottom-nav-h, 0px);');
  });

  // Агенція, яка ще й СМ: агентська анкета не мусить чекати на дату
  // народження й сімейний стан — це питання особистої анкети.
  it('не вимагає особистих полів від анкети організації', () => {
    expect(source).toContain('|| !personSharedFieldNames.has(fieldName))');
    const block = source.slice(
      source.indexOf('const personSharedFieldNames'),
      source.indexOf('const personSharedFieldNames') + 400,
    );
    expect(block).toContain('.filter(name => !visibleNonDonorFields.has(name))');
    expect(source).toContain('const byRole = rolesList.map(role => listMissingRequiredFields(role, state));');
  });
});
