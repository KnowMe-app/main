import { mergePhoneVersions, normalizePhoneFieldValue, splitPhoneNumbers } from './inputValidations';
import { makeUploadedInfo } from './makeUploadedInfo';
import { buildAuthProfilePayload } from './authProfilePersistence';

jest.mock('./config', () => ({}));

// Кейс 22.12: «номер 1, номер 2» в одному полі ставало 24-значним номером.
const A = '380501112233';
const B = '380934445566';

describe('кілька номерів в одному полі телефону', () => {
  it.each([
    '0501112233, 0934445566',
    '+380501112233+380934445566',
    '+38 (050) 111-22-33 / +38 (093) 444-55-66',
    '050 111 22 33 093 444 55 66',
    '0501112233 та 0934445566',
    '0501112233\n0934445566',
    '380501112233380934445566',
    '0501112233,0934445566,0501112233',
  ])('%s — два номери', value => {
    expect(splitPhoneNumbers(value)).toEqual([A, B]);
  });

  it.each([
    ['+38 (050) 111-22-33', A],
    ['050,111,22,33', A],
    ['тел. 0501112233', A],
    ['380380501112233', A],
    ['+48 512 345 678', '48512345678'],
    ['0048512345678', '0048512345678'],
    ['0501112233 / 12', '38050111223312'],
  ])('%s лишається одним', (value, expected) => {
    expect(normalizePhoneFieldValue(value)).toBe(expected);
  });

  it('розділяє й іноземні номери', () => {
    expect(splitPhoneNumbers('+48512345678, 0501112233')).toEqual(['48512345678', A]);
    expect(splitPhoneNumbers('+48512345678 0501112233')).toEqual(['48512345678', A]);
  });

  it('перший набраний — поточний, тобто остання версія', () => {
    expect(normalizePhoneFieldValue(`${A}, ${B}`)).toEqual([B, A]);
    expect(normalizePhoneFieldValue('')).toBe('');
    expect(normalizePhoneFieldValue(undefined)).toBeUndefined();
  });

  it('анкета з кейсу: склеєний рядок і доданий адміном номер — рівно два номери', () => {
    expect(normalizePhoneFieldValue([`${A}${B}`, B])).toEqual([A, B]);
    // Без склеєного масив лишається як був, зі стертою останньою версією.
    expect(normalizePhoneFieldValue([A, ''])).toEqual([A, '']);
  });

  it('запис: історія лишається, склеєне зникає, поточний — перший набраний', () => {
    expect(mergePhoneVersions(A, [B, A])).toEqual([B, A]);
    expect(mergePhoneVersions(['380670000000', A], [B, A])).toEqual(['380670000000', B, A]);
    expect(makeUploadedInfo({ phone: `${A}${B}` }, { phone: [B, A] }, 'phone').phone).toEqual([B, A]);
    expect(makeUploadedInfo({ phone: A }, { phone: [B, A] }).phone).toEqual([B, A]);
  });

  it('реєстрація гостя пише обидва номери з чернетки', () => {
    const payload = phone => buildAuthProfilePayload({ email: 'a@b.c', userId: 'u', todayDays: '1', todayDash: '1', extraProfileData: { phone } });
    expect(payload(`${A}, ${B}`).phone).toEqual([B, A]);
    expect(payload(A).phone).toBe(A);
    expect('phone' in payload('')).toBe(true);
  });
});
