import {
  findDuplicatePairs, groupDuplicatePairs, listContactKeys, parseBirthParts, toComparableName,
} from '../duplicateCards';

const pairsOf = input => findDuplicatePairs(input).map(pair => pair.ids.join('|')).sort();

describe('findDuplicatePairs: контакти', () => {
  it('той самий контакт у тому самому полі', () => {
    expect(findDuplicatePairs({
      profiles: { AA1: { phone: '380501112233' }, AA2: { phone: ['380990000000', '+38 050 111 22 33'] } },
    })).toEqual([{ ids: ['AA1', 'AA2'], reasons: ['телефон'], byContact: true }]);
  });

  it('той самий нік у різних полях і посиланням', () => {
    expect(pairsOf({
      profiles: {
        AA1: { instagram: 'olena_test' },
        AA2: { tiktok: '@Olena_Test' },
        AA3: { otherLink: 'https://www.instagram.com/olena_test/?hl=uk' },
      },
    })).toEqual(['AA1|AA2', 'AA1|AA3', 'AA2|AA3']);
  });

  it('нік усередині підпису контакту', () => {
    expect(pairsOf({
      profiles: { AA1: { other: 'УК СМ Тест Тестова @test9999' }, AA2: { telegram: ['test9999'] } },
    })).toEqual(['AA1|AA2']);
  });

  it('сайт зі схемою і без неї — той самий', () => {
    expect(pairsOf({
      profiles: { AA1: { otherLink: 'sample.jimdoweb.com' }, AA2: { otherLink: 'https://sample.jimdoweb.com/' } },
    })).toEqual(['AA1|AA2']);
  });

  it('контакт агенції в багатьох картках людину не називає', () => {
    const profiles = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`AA${i}`, { phone: '380501112233' }]));
    expect(pairsOf({ profiles })).toEqual([]);
  });

  it('той самий допис — збіг, сам канал чи група — ні', () => {
    const post = 'https://t.me/c/1234567890/555';
    expect(pairsOf({
      profiles: { AA1: { telegram: 'olena_test' }, AA2: { telegram: 'https://t.me/c/1234567890/556' } },
      drafts: { D1: { telegram: post } },
      overlays: { AA1: { editor: { fields: { telegram: { added: [post] } } } } },
    })).toEqual(['AA1|D1']);
    expect(listContactKeys('telegram', 'https://t.me/some_channel/12')).toEqual(['url:t.me/some_channel/12']);
    expect(listContactKeys('telegram', 'https://t.me/some_person')).toEqual(['nick:some_person']);
    expect(listContactKeys('otherLink', 'https://instagram.com/p/')).toEqual([]);
  });

  it('YouTube і LinkedIn: адреса профілю й нік — те саме, відео — ні', () => {
    expect(pairsOf({
      profiles: { AA1: { youtube: 'https://www.youtube.com/@olena_test' }, AA2: { youtube: 'olena_test' } },
    })).toEqual(['AA1|AA2']);
    expect(listContactKeys('linkedin', 'https://ua.linkedin.com/in/olena-test/')).toEqual(['nick:olena-test']);
    expect(listContactKeys('youtube', 'https://youtube.com/watch?v=abc')).toEqual(['url:youtube.com/watch?v=abc']);
  });

  it('нерозсуджений контакт, який у шарі вже замінено, приходить з індексу', () => {
    const input = {
      profiles: { AA1: { phone: '380501112233' }, AA2: {} },
      searchId: {
        380501112233: { phone: ['AA1', 'AA2', 'GONE'] },
        олена: { name: ['AA1', 'AA2'] },
        ab: { telegram: ['AA1', 'AA2'] },
      },
    };
    expect(findDuplicatePairs(input)).toEqual([{ ids: ['AA1', 'AA2'], reasons: ['телефон'], byContact: true }]);
  });

  it('короткий нік і вільний текст не є контактом', () => {
    expect(listContactKeys('telegram', 'анна')).toEqual([]);
    expect(listContactKeys('other', 'чекає на дзвінок')).toEqual([]);
    expect(listContactKeys('facebook', 'https://facebook.com/profile.php?id=100012345')).toEqual(['nick:100012345']);
  });
});

describe('findDuplicatePairs: імʼя і дата народження', () => {
  const base = { name: 'Ольга', surname: 'Тестенко', birth: '1990-03-15' };

  it('різні абетки й формати дати', () => {
    expect(pairsOf({
      profiles: { AA1: base, VK1: { name: 'Olga', surname: 'Testenko', birth: '15.3.1990' } },
    })).toEqual(['AA1|VK1']);
  });

  it('дата без року — лише разом з імʼям і прізвищем або ще однією ознакою', () => {
    expect(pairsOf({ profiles: { AA1: base, VK1: { ...base, birth: '15.3' } } })).toEqual(['AA1|VK1']);
    expect(pairsOf({ profiles: { AA1: base, VK1: { ...base, name: 'Марта', birth: '15.3' } } })).toEqual([]);
    expect(pairsOf({
      profiles: { AA1: { ...base, height: '170' }, VK1: { ...base, name: 'Марта', birth: '15.3', height: 170 } },
    })).toEqual(['AA1|VK1']);
  });

  it('саме імʼя з датою народження — не дублікат, з областю — так', () => {
    expect(pairsOf({ profiles: { AA1: base, AA2: { ...base, surname: 'Іншенко' } } })).toEqual([]);
    expect(pairsOf({
      profiles: { AA1: { ...base, region: 'Львівська' }, AA2: { ...base, surname: 'Іншенко', region: 'Львівська' } },
    })).toEqual(['AA1|AA2']);
  });

  it('однофамільці-тезки з різними датами — різні люди, якщо прізвище поширене', () => {
    const other = { ...base, birth: '1990-08-16' };
    expect(pairsOf({ profiles: { AA1: base, AA2: other } })).toEqual(['AA1|AA2']);
    expect(pairsOf({ profiles: { AA1: base, AA2: other, AA3: { surname: 'Тестенко' } } })).toEqual([]);
    expect(pairsOf({ profiles: { AA1: base, AA2: { ...other, birth: '1985-08-16' } } })).toEqual([]);
  });

  it('без дати народження й контактів пари немає', () => {
    expect(pairsOf({ profiles: { AA1: { name: 'Ольга', surname: 'Тестенко' }, AA2: base } })).toEqual([]);
    expect(findDuplicatePairs()).toEqual([]);
  });

  it('розбирає дати й імена', () => {
    expect(parseBirthParts('7.11')).toEqual({ year: 0, month: 11, day: 7 });
    expect(parseBirthParts('999.9')).toBeNull();
    expect(toComparableName('Юлія')).toBe(toComparableName('Yuliia'));
  });
});

describe('findDuplicatePairs: чернетки й доповнення', () => {
  it('чернетка порівнюється з анкетою та іншою чернеткою', () => {
    expect(pairsOf({
      profiles: { AA1: { phone: '380501112233' } },
      drafts: { D1: { phone: '380501112233' }, D2: { phone: '380501112233' } },
    })).toEqual(['AA1|D1', 'AA1|D2', 'D1|D2']);
  });

  it('доповнення — дані своєї картки, а не окрема картка', () => {
    const profiles = { AA1: { phone: '380501112233' }, AA2: { instagram: 'olena_test' } };
    expect(pairsOf({
      profiles, overlays: { AA1: { editor: { fields: { phone: { added: ['380501112233'] } } } } },
    })).toEqual([]);
    expect(pairsOf({
      profiles, overlays: { AA1: { editor: { fields: { telegram: { added: ['olena_test'] } } } } },
    })).toEqual(['AA1|AA2']);
    expect(pairsOf({
      profiles, overlays: { AA1: { editor: { fields: { telegram: { removed: ['olena_test'] } } } } },
    })).toEqual([]);
    expect(pairsOf({
      profiles, overlays: { AA1: { editor: { fields: { telegram: { from: 'x', to: 'olena_test' } } } } },
    })).toEqual(['AA1|AA2']);
  });

  it('доповнення картки, якої вже немає, пари не дає', () => {
    expect(pairsOf({
      profiles: { AA2: { instagram: 'olena_test' } },
      overlays: { GONE: { editor: { fields: { telegram: { added: ['olena_test'] } } } } },
    })).toEqual([]);
  });
});

describe('groupDuplicatePairs', () => {
  it('ланцюжок пар — одна група, пари стоять перед більшими групами', () => {
    const pair = (a, b, reason, byContact = false) => ({ ids: [a, b], reasons: [reason], byContact });
    expect(groupDuplicatePairs([
      pair('A', 'B', 'телефон', true), pair('B', 'C', 'telegram', true), pair('X', 'Y', 'дата'), pair('Z', 'Q', 'vk', true),
    ]).map(group => [group.ids, group.reasons])).toEqual([
      [['Q', 'Z'], ['vk']],
      [['X', 'Y'], ['дата']],
      [['A', 'B', 'C'], ['телефон', 'telegram']],
    ]);
  });
});
