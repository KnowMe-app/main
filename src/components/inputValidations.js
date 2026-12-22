export const removeSpaceAndNewLine = value => {
    // Видаляємо пробіли
    value = value.replace(/\s/g, '');
    // Переносимо на новий рядок
    value = value.replace(/(.{50})/g, '$1\n');
    return value;
  };
  
  export const removeNotNumbers = value => {
    // Вилучаємо всі символи, які не є цифрами
    value = value.replace(/\D/g, '');
    return value;
  };
  
  export const removeSpaces = value => {
    // Видаляємо пробіли на початку та в кінці рядка
    let trimmedStr = value.trim();
    // Замінюємо послідовності пробілів всередині рядка на один пробіл, але не чіпаємо перенос на нову строку
    let processedStr = trimmedStr.replace(/[^\S\r\n]+/g, ' ');
    return processedStr;
  };
  
  export const removeSpacesLeaveEnter = value => {
    let processedStr = value.replace(/(\r?\n){2,}|([^\S\r\n]+)/g, (match, severalLines, spaces) => {
      // (\r?\n){2,} шукає два або більше переноси на новий рядок.
      // (\r?\n) шукає переноси на новий рядок.
      // ([^\S\r\n]+) шукає будь-яку послідовність пробілів, крім переносу на новий рядок.
      if (severalLines) {
        // Якщо декілька переносів, лишаэмо 1
        return '\n'; // залишаємо перенос на новий рядок без змін
      } else if (spaces) {
        // Якщо збіг відповідає послідовності пробілів, замінюємо їх на один пробіл
        return ' ';
      }
    });
  
    return processedStr;
  };
  
export const formatEmail = email => {
  email = removeSpaceAndNewLine(email);
  return email.toLowerCase();
};
  
  export const formatInstagram = link => {
    // Шукаємо підстроку "id=" в посиланні
    const comIndex = link.indexOf('com/');
  
    if (comIndex !== -1) {
      // Якщо "com/" знайдено, витягуємо все за "com/"
      let nickName = link.substring(comIndex + 4);
      nickName = nickName.replace(/\//g, '');
  
      nickName = removeSpaceAndNewLine(nickName);
  
      // Видаляємо будь-який текст після
      const firstSpaceIndex = nickName.indexOf(' ');
      if (firstSpaceIndex !== -1) {
        return nickName.substring(0, firstSpaceIndex);
      }
  
      const queryIndex = nickName.indexOf('?');
      if (queryIndex !== -1) {
        // Якщо є параметри запиту, видаляємо їх
        nickName = nickName.substring(0, queryIndex);
        // Видаляємо всі "/" з рядка
        nickName = nickName.replace(/\//g, '');
      }
  
      return nickName.toLowerCase();
    } else if (link.includes('@')) {
      // Якщо в ніку є символ "@", видаляємо його
      link = link.replace(/@/g, '');
      return removeSpaceAndNewLine(link).toLowerCase();
    } else {
      // Якщо "com/" не знайдено, просто повертаємо весь рядок
      link = removeSpaceAndNewLine(link);
      return link.toLowerCase();
    }
  };
  
  export const formatFacebook = link => {
    // Шукаємо підстроку "id=" в посиланні
    const idIndex = link.indexOf('id=');
    if (idIndex !== -1) {
      // Якщо "id=" знайдено, витягуємо цифровий ID, який слідує за "id="
      const id = link.substring(idIndex + 3);
      // Видаляємо будь-який текст після цифрового ID
      const firstSpaceIndex = id.indexOf(' ');
      if (firstSpaceIndex !== -1) {
        return id.substring(0, firstSpaceIndex);
      }
        return removeSpaceAndNewLine(id).toLowerCase();
    } else {
      // Якщо "id=" не знайдено, шукаємо "com/" та витягуємо цифровий ID, який слідує за "com/"
      const comIndex = link.indexOf('com/');
      if (comIndex !== -1) {
        let nickName = link.substring(comIndex + 4);
        const queryIndex = nickName.indexOf('?');
        if (queryIndex !== -1) {
          // Якщо є параметри запиту, видаляємо їх
          nickName = nickName.substring(0, queryIndex);
          // Видаляємо всі "/" з рядка
          nickName = nickName.replace(/\//g, '');
          nickName = removeSpaceAndNewLine(nickName);
          return nickName.toLowerCase();
        }
        nickName = removeSpaceAndNewLine(nickName);
        return nickName.toLowerCase();
      } else if (link.includes('@')) {
        // Якщо в ніку є символ "@", видаляємо його
        link = link.replace(/@/g, '');
        return removeSpaceAndNewLine(link).toLowerCase();
      } else {
        // Якщо ні "id=" ні "com/" не знайдено, просто повертаємо весь рядок
        link = removeSpaceAndNewLine(link);
        return link.toLowerCase();
      }
    }
  };

  export const formatVk = value => {
    if (value === undefined || value === null) {
      return value;
    }

    let normalized = String(value).trim();
    if (!normalized) {
      return '';
    }

    const labelMatch = normalized.match(/^(?:vk|вк)\s*[:=]?\s*(.+)$/i);
    if (labelMatch && labelMatch[1]) {
      normalized = labelMatch[1].trim();
    }

    normalized = normalized
      .replace(/^https?:\/\/(?:www\.)?(?:m\.)?vk\.com\//i, '')
      .replace(/^vk\.com\//i, '')
      .replace(/^m\.vk\.com\//i, '')
      .replace(/^www\.vk\.com\//i, '');

    normalized = normalized.replace(/^@/, '');
    normalized = normalized.split(/[?#]/)[0];
    normalized = normalized.split('/')[0];
    normalized = normalized.replace(/\s+/g, '');

    if (!normalized) {
      return '';
    }

    if (/^id\d+$/i.test(normalized)) {
      return `id${normalized.slice(2)}`;
    }

    if (/^\d+$/.test(normalized)) {
      return `id${normalized}`;
    }

    return normalized.toLowerCase();
  };

  export const formatTelegram = nick => {
    // Видаляємо символ "@" з початку ніка
    if (nick.includes('@')) {
      // Якщо в ніку є символ "@", видаляємо його
      nick = nick.replace(/@/g, '');
    } else if (nick.includes('https://t.me/')) {
      // Якщо в ніку немає "@" і містить "https://t.me/", залишаємо текст після "https://t.me/"
      nick = nick.replace(/https:\/\/t.me\//, '');
    }
    nick = removeSpaceAndNewLine(nick);
  
    return nick.toLowerCase();
  };

  export const formatTikTok = value => {
    value = removeSpaceAndNewLine(value);
    return value.replace(/^@/g, '').toLowerCase();
  };

  export const formatTwitter = value => {
    value = removeSpaceAndNewLine(value);
    return value.replace(/^@/g, '').toLowerCase();
  };

  const extractYoutubeIdentifier = value => {
    const youtubeUrlMatch = value.match(
      /^(?:https?:\/\/)?(?:m\.|www\.)?(?:(?:youtube\.com)\/|(?:youtu\.be)\/)(.+)$/i,
    );

    const rawPath = youtubeUrlMatch?.[1] || value;
    const [pathBeforeQuery] = rawPath.split(/[?#]/);
    const pathSegments = pathBeforeQuery.split('/').filter(Boolean);

    if (!pathSegments.length) {
      return '';
    }

    const [firstSegment, secondSegment] = pathSegments;
    const lowerFirstSegment = firstSegment.toLowerCase();

    if (['channel', 'c', 'user'].includes(lowerFirstSegment) && secondSegment) {
      return `${lowerFirstSegment}/${secondSegment.replace(/^@/, '')}`;
    }

    return firstSegment.replace(/^@/, '').toLowerCase();
  };

  export const formatYoutube = value => {
    const normalized = String(value ?? '').trim().replace(/\s/g, '');

    return extractYoutubeIdentifier(normalized);
  };

  export const formatOther = value => {
    value = removeSpaceAndNewLine(value);
    return value.toLowerCase();
  };
  
  export const formatNumber = (value, maxValue) => {
    // Вилучаємо всі символи, які не є цифрами
    let cleanedValue = removeNotNumbers(value);
    cleanedValue = removeSpaceAndNewLine(cleanedValue);
  
    let valueToUpdate;
    if ((value === '' || cleanedValue === '') && (isNaN(value) || isNaN(cleanedValue))) {
      return '';
    } else {
      // Обмежуємо значення до максимально дозволеного
      valueToUpdate = cleanedValue === '' ? '' : Math.min(parseInt(cleanedValue, 10), maxValue).toString();
    }
    return valueToUpdate;
  };

// Подвійний код України виправляємо лише у повному номері: сама послідовність
// `380380` на початку ще не доводить дублювання. Інакше, наприклад,
// `380380972435` втрачав три цифри й індексувався як `380972435`.
const removeDuplicatedUkraineCode = digits =>
  (/^380380\d{9}$/.test(digits) ? `380${digits.slice(6)}` : digits);

export const normalizePhoneValue = number => {
  const digitsOnly = removeSpaceAndNewLine(removeNotNumbers(String(number ?? '')));

  if (!digitsOnly) {
    return '';
  }

  if (digitsOnly.startsWith('00')) {
    return digitsOnly;
  }

  const withoutDuplicatedUkraineCode = removeDuplicatedUkraineCode(digitsOnly);
  if (withoutDuplicatedUkraineCode !== digitsOnly) {
    return withoutDuplicatedUkraineCode;
  }

  if (digitsOnly.startsWith('3800')) {
    return `380${digitsOnly.slice(4)}`;
  }

  if (digitsOnly.startsWith('380')) {
    return digitsOnly;
  }

  if (digitsOnly.startsWith('0')) {
    return `38${digitsOnly}`;
  }

  if (digitsOnly.startsWith('80')) {
    return `3${digitsOnly}`;
  }

  return digitsOnly;
};


const PHONE_MIN_DIGITS = 8;
// Міжнародний номер не довший за 15 цифр (E.164), тож 20 і більше цифр, що
// без остачі діляться на українські номери, — це кілька номерів.
const GLUED_UKRAINE_PHONES = /^(?:(?:380|80|0)[1-9]\d{8}){2,}$/;

/**
 * Кілька номерів, набраних в одному полі, — окремими номерами, у порядку
 * набору.
 *
 * Кейс 22.12: людина вписала «номер 1, номер 2», а нормалізація лишала самі
 * цифри, і в анкету лягав один 24-значний «номер», за яким не подзвонити.
 * Склеєне вже в базі розділяється так само. Ділимо лише тоді, коли кожна
 * частина сама схожа на номер: «067-123,45,67» — один номер.
 */
export const splitPhoneNumbers = value => {
  const raw = String(value ?? '');
  const digitsOf = text => text.replace(/\D/g, '');
  const splitGlued = part => {
    const digits = digitsOf(part);
    if (GLUED_UKRAINE_PHONES.test(digits)) return digits.match(/(?:380|80|0)[1-9]\d{8}/g);
    if (digits.length > 15) {
      const words = part.trim().split(/\s+/);
      if (words.length > 1 && words.every(word => digitsOf(word).length >= PHONE_MIN_DIGITS)) return words;
    }
    return [part];
  };
  const parts = raw.split(/[,;/|\r\n]+|\p{L}+|(?=\+)/u).filter(part => digitsOf(part));
  const separate = parts.length > 1 && parts.every(part => digitsOf(part).length >= PHONE_MIN_DIGITS);
  const numbers = (separate ? parts : [raw]).flatMap(splitGlued).map(normalizePhoneValue).filter(Boolean);
  return [...new Set(numbers)];
};

const keepLastOccurrences = list => list.filter((item, index) => list.lastIndexOf(item) === index);

/**
 * Телефон для запису. Масив — історія версій, поточна остання
 * (`getCurrentValue`), тож з кількох номерів одного поля перший — основний —
 * стає останнім, а решта лягають перед ним.
 */
export const normalizePhoneFieldValue = value => {
  if (value === undefined || value === null) {
    return value;
  }

  const toVersions = item => {
    const numbers = splitPhoneNumbers(item);
    return numbers.length > 1 ? numbers.reverse() : [normalizePhoneValue(item)];
  };

  if (Array.isArray(value)) {
    const versions = value.map(toVersions);
    const flat = versions.flat();
    return versions.some(list => list.length > 1) ? keepLastOccurrences(flat) : flat;
  }

  const versions = toVersions(value);
  return versions.length > 1 ? versions : versions[0];
};

/** Нові номери поверх історії: поточним лишається останній з нових. */
export const mergePhoneVersions = (history, next) => keepLastOccurrences(
  [history, next].flatMap(value => normalizePhoneFieldValue(value) ?? []).filter(Boolean),
);

export const normalizePhoneState = currentState => {
  if (!currentState || !Object.prototype.hasOwnProperty.call(currentState, 'phone')) {
    return currentState;
  }

  return {
    ...currentState,
    phone: normalizePhoneFieldValue(currentState.phone),
  };
};

  export const formatPhoneNumberNoSpace = number => normalizePhoneValue(number);
  
  export const formatPhoneNumber = number => {
    let cleaned = removeNotNumbers(number);
    cleaned = removeSpaceAndNewLine(cleaned);
  
    const withoutDuplicatedUkraineCode = removeDuplicatedUkraineCode(cleaned);
    if (withoutDuplicatedUkraineCode !== cleaned) {
      cleaned = withoutDuplicatedUkraineCode;
    }
    // Check if the number starts with '3800', then remove one zero
    else if (cleaned.startsWith('3800')) {
      cleaned = '380' + cleaned.slice(4);
    }
    // форматування номера телефону
    const match = cleaned.match(/^(\d{0,2})(\d{0,3})(\d{0,3})(\d{0,2})(\d{0,2})$/);
    let formattedNumber = '';
    if (match) {
      const [fullMatch, countryCode, areaCode, firstPart, secondPart, thirdPart] = match;
      formattedNumber = '';
  
      console.log('fullMatch :>> ', fullMatch);
      // if (countryCode && countryCode.charAt(0) === '0') {
      formattedNumber += countryCode;
      // } else if (countryCode) {
      //   formattedNumber += '+' + countryCode;
      // }
  
      if (areaCode) {
        formattedNumber += ' ' + areaCode;
        if (firstPart) {
          formattedNumber += ' ' + firstPart;
          if (secondPart) {
            formattedNumber += ' ' + secondPart;
            if (thirdPart) {
              formattedNumber += ' ' + thirdPart;
            }
          }
        }
      }
    } else {
      formattedNumber = '380'; // If the number doesn't match, retain the default value
    }
    return formattedNumber;
  };
  
  // TODO2: додавання, видалення і зміна рядків
  export const createOpuData = value => {
    // Math?.min(value, 15);
    const actualValue = formatNumber(value, 14);
    // Генеруємо масив чисел від 1 до value
    const ids = Array.from({ length: actualValue }, (_, i) => i + 1);
  
    // Використовуємо метод map для створення масиву об'єктів opuData
    const opuData = ids.map(id => ({
      id,
      opuCountry: '',
      opuDate: '',
      opuEggsNumber: '',
    }));
  
    const valueToUpdate = opuData;
    return valueToUpdate;
  };
  
  // Повна дата з роздільниками розбирається за порядком частин, а не за
  // цифрами підряд. Без цього `1993-04-15` — саме так дата лежить у базі й
  // приходить назад у форму — ставала `19.93.0415`: цифри різались по два
  // зліва, як для `ДД.ММ.РРРР`. Так само `5/4/1993` ставало `54.19.93`.
  const parseSeparatedDate = raw => {
    const text = String(raw ?? '').trim();
    const yearFirst = text.match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})$/);
    if (yearFirst) return { year: yearFirst[1], month: yearFirst[2], day: yearFirst[3] };
    const dayFirst = text.match(/^(\d{1,2})\D+(\d{1,2})\D+(\d{4})$/);
    if (dayFirst) return { day: dayFirst[1], month: dayFirst[2], year: dayFirst[3] };
    return null;
  };

  export const formatDate = (value, option) => {
    const separated = parseSeparatedDate(value);
    if (separated) {
      const day = separated.day.padStart(2, '0');
      const month = separated.month.padStart(2, '0');
      const age = !option && calculateAge(`${day}.${month}.${separated.year}`);
      if (age && (age > 90 || age < 15)) {
        alert(`Перевірте правильність введення дати, Вам ${age}?`);
        return '';
      }
      return `${day}.${month}.${separated.year}`;
    }

    // Набрана крапка — межа частини дати, а не сміття. Поки маска її знімала й
    // різала цифри по дві, «1.5.1995», набране без нулів, ставало «15.19.95» —
    // і так ішло в базу. Недонабрану дату з роздільниками лишаємо як є: повну
    // (з чотирма цифрами року) вище вже розібрав `parseSeparatedDate`.
    const typedParts = String(value ?? '').trim()
      .match(/^(\d{1,2})[./\-\s]+(\d{0,2})(?:[./\-\s]+(\d{0,4}))?$/);
    if (typedParts) {
      const [, day, month, year] = typedParts;
      return year === undefined ? `${day}.${month}` : `${day}.${month}.${year}`;
    }

    let cleaned = removeNotNumbers(String(value ?? ''));
    cleaned = removeSpaceAndNewLine(cleaned);
    const match = cleaned.match(/^(\d{0,2})(\d{0,2})(\d{0,4})$/); // Розбиваємо на групи (DD, MM, YYYY)
    let formattedDate = '';
    if (match) {
      const [, day, month, year] = match;
      formattedDate = '';
  
      if (day) {
        formattedDate += day;
        if (month) {
          formattedDate += '.' + month;
          if (year) {
            formattedDate += '.' + year;
            if (year.length > 3) {
              const age = !option && calculateAge(`${day}.${month}.${year}`);
              if (age && (age > 90 || age < 15)) {
                !option && alert(`Перевірте правильність введення дати, Вам ${age}?`);
                formattedDate = '';
              } else console.log('Формат дати вірний');
            }
          }
        }
      }
    }
  
    return formattedDate;
  };

  export const formatDateAndFormula = (input) => {
    if (Array.isArray(input)) {
      input = input.join(', ');
    }

    if (input === undefined || input === null) return '';

    if (typeof input === 'string') {
      input = input.trim();
    } else {
      input = String(input).trim();
    }

    if (!input) return '';

    const today = new Date();
  
    // Якщо формат дати: DD.MM.YYYY
    const datePattern = /^\d{2}\.\d{2}\.\d{4}$/;
    if (datePattern.test(input)) {
      const [day, month, year] = input.split('.');
      return `${year}-${month}-${day}`; // Повертаємо у форматі YYYY-MM-DD
    }
  
    // Якщо формат типу "7d", "6m", "1y" або "7д", "6м", "1р"
    const periodPattern = /^(\d+)(d|m|y|д|м|р)$/;
    const matchPeriod = input.match(periodPattern);
    if (matchPeriod) {
      const value = parseInt(matchPeriod[1], 10);
      const unit = matchPeriod[2];
  
      switch (unit) {
        case 'd':
        case 'д':
          today.setDate(today.getDate() + value);
          break;
        case 'm':
        case 'м':
          today.setMonth(today.getMonth() + value);
          break;
        case 'y':
        case 'р':
          today.setFullYear(today.getFullYear() + value);
          break;
        default:
          break;
      }
      return today.toISOString().split('T')[0]; // Повертаємо у форматі YYYY-MM-DD
    }

    // Якщо формат типу "22т", "22t" або "22w" (тижнів тому)
    const weeksPattern = /^(\d+)(т|t|w)$/i;
    const matchWeeks = input.match(weeksPattern);
    if (matchWeeks) {
      const weeks = parseInt(matchWeeks[1], 10);
      today.setDate(today.getDate() - weeks * 7);
      return today.toISOString().split('T')[0]; // Повертаємо у форматі YYYY-MM-DD
    }
  
    // Якщо формат типу "360-90"
    const offsetPattern = /^(\d+)-(\d+)$/;
    const matchOffset = input.match(offsetPattern);
    if (matchOffset) {
      const base = parseInt(matchOffset[1], 10);
      const subtract = parseInt(matchOffset[2], 10);
      today.setDate(today.getDate() + (base - subtract));
      return today.toISOString().split('T')[0]; // Повертаємо у форматі YYYY-MM-DD
    }
  
    // Якщо формат числа: 6 або 8 цифр
    const digitPattern = /^\d{6,8}$/;
    if (digitPattern.test(input)) {
      const day = input.slice(0, 2);
      const month = input.slice(2, 4);
  
      if (input.length === 6) {
        const yearLastTwoDigits = input.slice(4, 6);
        const year = `20${yearLastTwoDigits}`;
        if (parseInt(yearLastTwoDigits, 10) > 23) {
          return `${year}-${month}-${day}`; // Повертаємо у форматі YYYY-MM-DD
        }
      }
  
      if (input.length === 8) {
        const yearFull = input.slice(4, 8);
        return `${yearFull}-${month}-${day}`; // Повертаємо у форматі YYYY-MM-DD
      }
    }
  
    // Якщо формат формули: починається з "="
    if (input.startsWith('=')) {
      const formula = input.slice(1).trim();
  
      if (formula.endsWith('.')) {
        try {
          const cleanFormula = formula.slice(0, -1);
  
          console.log('Формула для обчислення:', cleanFormula);
  
          if (!cleanFormula) {
            throw new Error('Порожня формула');
          }
  
          const result = calculateExpression(cleanFormula);
  
          if (isNaN(result)) {
            throw new Error('Результат не є числом');
          }
  
          today.setDate(today.getDate() + result);
          console.log('Нова дата:', today.toISOString().split('T')[0]); // Логування у форматі YYYY-MM-DD
          return today.toISOString().split('T')[0]; // Повертаємо у форматі YYYY-MM-DD
        } catch (error) {
          console.error('Помилка в обчисленні формули:', error.message);
          return 'Невірна формула';
        }
      }
  
      return input;
    }
  
    // Повертаємо введене значення, якщо воно не відповідає жодному шаблону
    return input;
  };
  
     // Перетворення дати з формату YYYY-MM-DD в DD.MM.YYYY
  export const formatDateToDisplay = date => {
    if (date === undefined || date === null || date === '') return '';

    let timestamp;

    if (typeof date === 'number') {
      if (date > 1e9) timestamp = date;
    } else if (typeof date === 'string') {
      const trimmed = date.trim();
      if (/^\d{10,}$/.test(trimmed)) {
        const num = Number(trimmed);
        if (!Number.isNaN(num)) timestamp = num;
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const [year, month, day] = trimmed.split('-');
        return `${day}.${month}.${year}`;
      } else if (/^\d{2}\.\d{2}\.\d{4}$/.test(trimmed)) {
        return trimmed;
      } else {
        return trimmed;
      }
    }

    if (timestamp !== undefined) {
      const d = new Date(timestamp);
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${dd}.${mm}.${yyyy}`;
    }

    return String(date);
  };

// Перетворення дати з формату DD.MM.YYYY в YYYY-MM-DD
//
// Переставляється тільки те, що є датою цілком: рядок із самих цифр і двох
// крапок. Нотатка, у якій дата стоїть усередині («до 01.09.2026 не писати»),
// має рівно три частини після `split('.')` — і без цієї перевірки поверталась
// би перекрученою.
export const formatDateToServer = (dateString) => {
  if (!dateString) return '';
  if (typeof dateString !== 'string') return dateString;

  const match = dateString.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return dateString; // Повертаємо оригінал, якщо формат неправильний

  const [, day, month, year] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
};


  // Функція для обчислення математичних виразів
  const calculateExpression = (expression) => {
    const operators = {
      '+': (a, b) => a + b,
      '-': (a, b) => a - b,
      '*': (a, b) => a * b,
      '/': (a, b) => a / b,
    };
  
    const precedence = {
      '+': 1,
      '-': 1,
      '*': 2,
      '/': 2,
    };
  
    const isOperator = (token) => ['+', '-', '*', '/'].includes(token);
  
    const tokens = expression.match(/(\d+|\+|-|\*|\/)/g);
    console.log('Токени формули:', tokens);
  
    if (!tokens) {
      throw new Error('Невірний вираз: порожній або некоректний ввід');
    }
  
    const values = [];
    const ops = [];
  
    const applyOperator = () => {
      const b = values.pop();
      const a = values.pop();
      const op = ops.pop();
      console.log('Застосовуємо оператор:', op, '| Операнди:', a, b);
      if (a === undefined || b === undefined || !operators[op]) {
        throw new Error('Неповний вираз');
      }
      values.push(operators[op](a, b));
    };
  
    tokens.forEach((token) => {
      console.log('Обробка токена:', token);
      if (!isNaN(token)) {
        values.push(parseFloat(token));
        console.log('Додавання числа в стек:', values);
      } else if (isOperator(token)) {
        while (ops.length && precedence[ops[ops.length - 1]] >= precedence[token]) {
          applyOperator();
        }
        ops.push(token);
        console.log('Додавання оператора в стек:', ops);
      } else {
        throw new Error('Невірний токен');
      }
    });
  
    while (ops.length) {
      applyOperator();
    }
  
    if (values.length !== 1) {
      throw new Error('Помилка обчислення: некоректний стек після обчислення');
    }
  
    console.log('Результат обчислення:', values[0]);
    return values[0];
  };
  
  export const calculateAge = date => {
    // Приймає обидва написання: у базі дата лежить у `РРРР-ММ-ДД`, у полі
    // введення — крапками.
    const [day, month, year] = formatDateToDisplay(date).split('.');
    const enteredDate = new Date(`${year}-${month}-${day}`);
    const currentDate = new Date();
  
    let age = currentDate.getFullYear() - enteredDate.getFullYear();
    const monthDiff = currentDate.getMonth() - enteredDate.getMonth();
  
    if (monthDiff < 0 || (monthDiff === 0 && currentDate.getDate() < enteredDate.getDate())) {
      age--;
    }
  
    return age;
  };

  export const removeExtraSpaces = (str) => {
    // Видаляємо пробіли на початку та в кінці рядка
    let trimmedStr = str.trimLeft();
    // Замінюємо послідовності пробілів всередині рядка на один пробіл
    let processedStr = trimmedStr.replace(/\s+/g, ' ');
    return processedStr;
    }
