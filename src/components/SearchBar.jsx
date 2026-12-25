import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useAutoResize } from '../hooks/useAutoResize';
import styled from 'styled-components';
import { createCache } from '../hooks/cardsCache';
import { getCacheKey } from '../utils/cache';
import {
  normalizeQueryKey,
  getIdsByQuery,
  getQueryEntry,
  getCard,
  setIdsForQuery,
  loadQueries,
  saveQueries,
  TTL_MS,
  serializeQueryFilters,
} from '../utils/cardIndex';
import { updateCard, searchCachedCards } from '../utils/cardsStorage';
import { parseUkTriggerQuery } from '../utils/parseUkTrigger';
import { SEARCH_ID_INDEXED_FIELDS, normalizeSearchIdInput, normalizeSearchDateComparableValue, requiresLiveSearchIdLookup } from '../utils/searchKeyUtils';
import { isMatchingSummaryCard } from '../utils/matchingCardIndex';
import { buildSearchSuggestions } from '../utils/searchQueryStorage';
import { auth, fetchOwnSearchQueries } from './config';
import { liveSearchMemoGeneration, readLiveSearchMemo, rememberLiveSearch } from '../utils/liveSearchMemo';
import {
  buildJsonProfileSearchValues,
  buildJsonStateCard,
  parseJsonProfileList,
} from '../utils/jsonProfileImport';

const SearchIcon = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ color: 'var(--km-muted)' }}
  >
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

const InputDiv = styled.div`
  display: flex;
  align-items: center;
  position: relative;
  margin: 10px 0;
  padding: 10px 14px;
  /* Заливка замість рамки: поле — найчастіший контрол екрана, і обведене
     воно було ще одним контуром серед колекцій і чіпів під ним. Рамка
     зʼявляється на фокусі, щоб було видно, куди йде набір. */
  background-color: var(--km-fill);
  border: 1.5px solid transparent;
  border-radius: 12px;
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 0;
  height: auto;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;

  &:focus-within {
    background-color: var(--km-card);
    border-color: var(--km-accent);
    box-shadow: 0 0 0 3px var(--km-accent-ring);
  }
`;

const InputFieldContainer = styled.div`
  display: flex;
  align-items: center;
  position: relative;
  height: auto;
  flex: 1 1 auto;
  min-width: 0;
`;

const InputField = styled.textarea`
  border: none;
  outline: none;
  flex: 1;
  display: flex;
  align-items: center;
  padding: 0 0 0 10px;
  max-width: 100%;
  min-width: 0;
  pointer-events: auto;
  resize: none;
  overflow: hidden;
  min-height: 24px;
  line-height: normal;
  background: transparent;
  color: var(--km-text);
  font-family: var(--km-font);
`;

const ClearButton = styled.button`
  position: absolute;
  right: 0px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  cursor: pointer;
  color: var(--km-muted);
  font-size: 18px;
  width: 35px;
  height: 35px;

  &:hover {
    color: var(--km-accent);
  }
`;

const JsonUploadButton = styled.button`
  flex: 0 0 auto;
  margin-left: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid #bbb;
  background: #fff;
  color: #111;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
`;

const HistoryList = styled.ul`
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  background: var(--km-card);
  border: 1px solid var(--km-border);
  border-radius: 0 0 var(--km-radius) var(--km-radius);
  box-shadow: var(--km-shadow);
  z-index: 10;
  list-style: none;
  margin: 0;
  padding: 0;
  overflow: hidden;
`;

const HistoryItem = styled.li`
  display: flex;
  justify-content: space-between;
  padding: 8px 14px;
  cursor: pointer;
  color: var(--km-text);
  font-size: 14px;

  &:hover {
    background-color: var(--km-accent-light);
  }
`;

const HistoryRemove = styled.button`
  border: none;
  background: none;
  cursor: pointer;
  color: var(--km-muted);

  &:hover {
    color: var(--km-accent);
  }
`;

const { loadCache: loadHistoryCache, saveCache: saveHistoryCache } =
  createCache('searchHistory', 0);

const parseFacebookId = url => {
  const idParamRegex = /[?&]id=(\d+)/;
  const matchIdParam = url.match(idParamRegex);
  if (matchIdParam && matchIdParam[1]) return matchIdParam[1];
  const facebookIdRegex = /facebook\.com\/(?:.*\/)?(\d+)$/;
  const matchId = url.match(facebookIdRegex);
  if (matchId && matchId[1]) return matchId[1];
  const facebookUsernameRegex = /facebook\.com\/([\w.-]+)(?:[/?#]|$)/;
  const matchUsername = url.match(facebookUsernameRegex);
  if (matchUsername && matchUsername[1]) return matchUsername[1];
  const numberRegex = /^\d{14,15}$/;
  if (numberRegex.test(url)) return url;
  const textFormatRegex = /(?:facebook|fb|фейсбук|фб)\s*:?\s*(\w+)/i;
  const matchTextFormat = url.match(textFormatRegex);
  if (matchTextFormat && matchTextFormat[1]) return matchTextFormat[1];
  return null;
};


const parseAmebloId = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const amebloRegex = /ameblo\.jp\/([^/?#]+)/i;
  const amebloMatch = trimmed.match(amebloRegex);
  if (amebloMatch?.[1]) return amebloMatch[1];

  const labeledRegex = /(?:^|[^A-Za-z0-9Ѐ-ӿ_])(ameblo|амебло)(?:\s*:\s*|\s+)([A-Za-z0-9][A-Za-z0-9._-]*)/i;
  const labeledMatch = trimmed.match(labeledRegex);
  if (labeledMatch?.[2]) return labeledMatch[2];

  return null;
};
const parseInstagramId = input => {
  if (typeof input === 'string' && input.includes('instagram')) {
    const instagramRegex = /instagram\.com\/(?:p\/|stories\/|explore\/)?([^/?#]+)/;
    const match = input.match(instagramRegex);
    if (match && match[1]) return match[1];
  }
  const pattern = /(?:\binst(?:agram)?\s*:?\s+|\binstagram\s*:?\s+|\bін(?:ст|стаграм)?\s*:?\s+|\bin\s*:?\s+)([a-zA-Z0-9._]+)/i;
  const match = input.match(pattern);
  if (match && match[1]) return match[1];
  return null;
};

const parsePhoneNumber = phone => {
  const rawInput = String(phone || '');
  const trimmed = rawInput.trim();
  if (!trimmed) return;

  const hasPhoneLabel = /(?:^|\b)(?:phone|телефон|тел|номер|моб)\b/i.test(trimmed);
  const hasLetters = /[A-Za-zА-Яа-яІіЇїЄєҐґ]/.test(trimmed);

  // Якщо в запиті є літери без явної мітки телефону,
  // не класифікуємо його як телефон (наприклад, "AA614").
  if (hasLetters && !hasPhoneLabel) return;

  const digitsOnly = trimmed.replace(/\D/g, '');
  if (!digitsOnly) return;
  if (digitsOnly.length < 4) return;

  // Для коротких фрагментів зберігаємо введене значення,
  // щоб підтримати пошук за частиною номера.
  if (digitsOnly.length < 10) return digitsOnly;

  if (digitsOnly.startsWith('380')) return digitsOnly;
  if (digitsOnly.startsWith('0')) return `38${digitsOnly}`;
  if (digitsOnly.startsWith('80')) return `3${digitsOnly}`;

  return digitsOnly;
};

const parseEmail = email => {
  const cleanedEmail = email.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanedEmail)) return;
  const domain = cleanedEmail.split('@')[1];
  if (!domain || !domain.includes('.')) return;
  return cleanedEmail;
};

const parseTikTokLink = url => {
  const tiktokRegex = /tiktok\.com\/(?:.*\/)?@?([a-zA-Z0-9._-]+)/;
  const match = url.match(tiktokRegex);
  if (match && match[1]) return match[1];
  const tiktokVariationsRegex =
    /(?:^|[^A-Za-z0-9\u0400-\u04FF_])(тікток|tiktok|tt|тт)[:\s]+([A-Za-z0-9._-]*[A-Za-z][A-Za-z0-9._-]*)/i;
  const variationMatch = url.match(tiktokVariationsRegex);
  if (variationMatch && variationMatch[2]) return variationMatch[2];
  return null;
};

const parseLinkedInId = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (!/(?:linkedin|linked\s*in|лінкедін|линкедин)/i.test(trimmed)) return null;
  return normalizeSearchIdInput('linkedin', trimmed) || null;
};

const parseYoutubeId = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (!/(?:youtube|youtu\.?be|yt|ютуб)/i.test(trimmed)) return null;
  return normalizeSearchIdInput('youtube', trimmed) || null;
};

const normalizeVkValue = rawValue => {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  const labelMatch = trimmed.match(/^(?:vk|вк)\s*[:=]?\s*(.+)$/i);
  const hasVkLabel = Boolean(labelMatch);
  const hasVkDomain = /(?:^|[\s:=/])vk\.com(?:\/|\b)/i.test(trimmed);
  const hasExplicitId = /\b(?:id|club|public)\d+\b/i.test(trimmed);
  const isExplicitIdOnly = /^(?:id|club|public)\d+$/i.test(trimmed);

  if (!hasVkLabel && !hasVkDomain && !hasExplicitId && !isExplicitIdOnly) {
    return null;
  }

  let value = hasVkLabel ? labelMatch[1].trim() : trimmed;

  value = value
    .replace(/^https?:\/\/(?:www\.)?(?:m\.)?vk\.com\//i, '')
    .replace(/^vk\.com\//i, '')
    .replace(/^m\.vk\.com\//i, '')
    .replace(/^www\.vk\.com\//i, '');

  value = value.replace(/^@/, '');
  value = value.split(/[?#]/)[0];
  value = value.split('/')[0];
  value = value.replace(/\s+/g, '');

  if (!value) return null;

  if (/^id\d+$/i.test(value)) {
    return `id${value.slice(2)}`;
  }

  if (/^\d+$/.test(value)) {
    return `id${value}`;
  }

  return value;
};

const parseVk = value => normalizeVkValue(value);

const parseUserId = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed.includes('@')) return null;
  const pattern = /(?:\bId\s*[:\s]+)(\w+)/i;
  const match = trimmed.match(pattern);
  const candidate = (match ? match[1] : trimmed).trim();
  if (match) return candidate;

  const normalized = candidate.replace(/[+\s()-]/g, '');
  if (/^(?:0|380)\d{9}$/.test(normalized)) return null;

  const partialIdPatterns = [
    /^AA\d{1,4}$/i,
    /^AB\d{1,4}$/i,
    /^AC\d{1,5}$/i,
    /^VK\d{1,5}$/i,
    /^-[A-Za-z0-9_-]{2,}$/,
  ];

  const exactIdPatterns = [
    /^AA\d{4}$/i,
    /^AB\d{4}$/i,
    /^AC\d{5}$/i,
    /^VK\d{5}$/i,
    /^-[A-Za-z0-9_-]{4,}$/,
    /^[A-Za-z0-9_-]{28}$/,
  ];

  const patterns = [...exactIdPatterns, ...partialIdPatterns];
  if (patterns.some(p => p.test(candidate))) return candidate;

  // Невизначені буквено-цифрові значення не вважаємо userId:
  // fallback у detectSearchParamsByQueryContent збереже їх у key "name".
  return null;
};

export const parsePartialUserIdPrefix = input => {
  const parsedUserId = parseUserId(input);
  if (parsedUserId) return parsedUserId;

  if (typeof input !== 'string') return null;
  const candidate = input.trim();
  if (!candidate) return null;

  // RTDB keys cannot contain these characters, and the partial userId mode
  // searches by the beginning of the users catalog key exactly as typed.
  if (/[.#$[\]/\s]/.test(candidate)) return null;

  const normalizedPhone = candidate.replace(/[+\s()-]/g, '');
  if (/^(?:0|380)\d{9}$/.test(normalizedPhone)) return null;

  if (/^[A-Za-z0-9_-]{3,}$/.test(candidate)) return candidate;

  return null;
};

const detectHttpSocialSearch = input => {
  if (typeof input !== 'string') return null;

  const trimmed = input.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;

  const socialParsers = [
    { platform: 'instagram', hostPattern: /(?:^|\.)instagram\.com$/i, parser: parseInstagramId },
    { platform: 'ameblo', hostPattern: /(?:^|\.)ameblo\.jp$/i, parser: parseAmebloId },
    { platform: 'facebook', hostPattern: /(?:^|\.)facebook\.com$/i, parser: parseFacebookId },
    { platform: 'telegram', hostPattern: /(?:^|\.)t\.me$/i, parser: parseTelegramId },
    { platform: 'telegram', hostPattern: /(?:^|\.)telegram\.me$/i, parser: parseTelegramId },
    { platform: 'tiktok', hostPattern: /(?:^|\.)tiktok\.com$/i, parser: parseTikTokLink },
    { platform: 'linkedin', hostPattern: /(?:^|\.)linkedin\.com$/i, parser: parseLinkedInId },
    { platform: 'youtube', hostPattern: /(?:^|\.)youtube\.com$/i, parser: parseYoutubeId },
    { platform: 'youtube', hostPattern: /(?:^|\.)youtu\.be$/i, parser: parseYoutubeId },
    { platform: 'vk', hostPattern: /(?:^|\.)vk\.com$/i, parser: parseVk },
    { platform: 'vk', hostPattern: /(?:^|\.)vkontakte\.ru$/i, parser: parseVk },
  ];

  let hostname = '';
  try {
    hostname = new URL(trimmed).hostname.toLowerCase();
  } catch (error) {
    return null;
  }

  for (const { platform, hostPattern, parser } of socialParsers) {
    if (!hostPattern.test(hostname)) continue;
    const parsedValue = parser(trimmed);
    if (parsedValue) {
      return { platform, value: parsedValue };
    }
  }

  return null;
};

const inferSearchIdPrefix = input => {
  const socialSearch = detectHttpSocialSearch(input);
  if (socialSearch?.platform) {
    return socialSearch.platform;
  }

  const prefixedParsers = [
    ['instagram', parseInstagramId],
    ['ameblo', parseAmebloId],
    ['facebook', parseFacebookId],
    ['telegram', parseTelegramId],
    ['tiktok', parseTikTokLink],
    ['linkedin', parseLinkedInId],
    ['youtube', parseYoutubeId],
    ['vk', parseVk],
    ['email', parseEmail],
    ['phone', parsePhoneNumber],
    ['other', parseOtherContact],
  ];

  for (const [prefix, parser] of prefixedParsers) {
    if (parser(input)) {
      return prefix;
    }
  }

  return null;
};

const SEARCH_ID_PREFIX_KEYS = [...SEARCH_ID_INDEXED_FIELDS];

const SEARCH_ID_SCOPED_PLATFORMS = new Set(SEARCH_ID_PREFIX_KEYS);

const CONTACT_SEARCH_LABEL_KEYS = new Set([
  'instagram',
  'ameblo',
  'facebook',
  'telegram',
  'email',
  'tiktok',
  'linkedin',
  'youtube',
  'twitter',
  'line',
  'otherLink',
  'phone',
  'vk',
  'other',
]);

const WEAK_FALLBACK_SEARCH_LABEL_KEYS = new Set(['name', 'surname']);

const getFirstSearchParamKey = params => {
  if (!params || typeof params !== 'object') return null;
  return Object.keys(params).find(key => {
    const value = params[key];
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null && String(value).trim() !== '';
  }) || null;
};

const resolveSearchParamValue = (params, key) => {
  if (!params || !key) return '';
  const value = params[key];
  return Array.isArray(value) ? String(value[0] || '').trim() : String(value || '').trim();
};

const resolveSearchLabelKey = label => label?.key || getFirstSearchParamKey(label?.params);

const resolveDetectedContactParams = rawSearch => {
  const trimmed = String(rawSearch || '').trim();
  if (!trimmed) return null;

  const detectedParams = detectSearchParams(trimmed);
  return CONTACT_SEARCH_LABEL_KEYS.has(detectedParams?.key) ? detectedParams : null;
};

const normalizeConfiguredSearchKeys = (keys, allKeys) => {
  if (!Array.isArray(keys)) return [];
  return [...new Set(
    keys
      .map(key => (typeof key === 'string' ? key.trim() : ''))
      .filter(key => allKeys.includes(key)),
  )];
};

const getEnabledFieldKeys = (enabledKeys, allKeys) => {
  if (!enabledKeys || typeof enabledKeys !== 'object') return null;
  const configuredFieldKeys = allKeys.filter(key => Object.prototype.hasOwnProperty.call(enabledKeys, key));
  if (configuredFieldKeys.length === 0) return null;
  return configuredFieldKeys.filter(key => Boolean(enabledKeys[key]));
};

const resolveSelectedSearchKeys = (searchOptions = {}, optionKey, allKeys) => {
  if (Array.isArray(searchOptions?.[optionKey])) {
    return normalizeConfiguredSearchKeys(searchOptions[optionKey], allKeys);
  }

  return getEnabledFieldKeys(searchOptions?.enabledSearchKeys, allKeys) || [];
};

const hasExplicitEmptySearchKeyList = (searchOptions = {}, optionKey) =>
  Array.isArray(searchOptions?.[optionKey]) && searchOptions[optionKey].length === 0;

/**
 * `input` — те, що людина набрала, а не вже розібране значення: `@handle`
 * після `parseSearchIdExact` стає голим `handle`, і в ньому вже нема з чого
 * впізнати Telegram.
 *
 * `detectedField` — поле, яке справді впізнали в набраному, або `null`.
 * Першим обраним префіксом його не підміняти: поле вирішує нормалізацію ключа
 * (`normalizeExactSearchIdInput`), і коли першим у списку стояв `phone`,
 * `@nadiyka1993` зводилось до цифр і читався ключ `1993` — пошук відповідав
 * «не знайшов» на хендл, що лежав в індексі.
 */
const resolveSearchIdPrefixStrategy = (input, searchOptions = {}) => {
  if (hasExplicitEmptySearchKeyList(searchOptions, 'searchIdPrefixes')) {
    return { primaryPrefixes: [], fallbackPrefixes: [], shouldRetryWithFallbackPrefixes: false, detectedField: null };
  }

  const configuredPrefixes = resolveSelectedSearchKeys(
    searchOptions,
    'searchIdPrefixes',
    SEARCH_ID_PREFIX_KEYS,
  );
  const inferredField = inferSearchIdPrefix(input);

  const executionPlan = resolveExecutionPlan({
    allKeys: SEARCH_ID_PREFIX_KEYS,
    selectedKeys: configuredPrefixes,
    detectedKey: inferredField,
    rawQuery: input,
  });

  return {
    primaryPrefixes: executionPlan.primaryKeys,
    fallbackPrefixes: executionPlan.fallbackKeys,
    shouldRetryWithFallbackPrefixes: executionPlan.fallbackKeys.length > 0,
    detectedField: SEARCH_ID_INDEXED_FIELDS.has(inferredField) ? inferredField : null,
  };
};

/**
 * Дозвіл на збіг за початком значення потрібен самому лише `telegram`, тож
 * питання тут одне: чи є `telegram` серед полів, у яких шукаємо. Приймається і
 * одне поле, і список — після злиття ключів пошук іде одразу по всіх.
 */
const getTelegramPrefixMatchOptions = (value, prefixes) => {
  const prefixList = Array.isArray(prefixes) ? prefixes : [prefixes];
  if (!prefixList.includes('telegram')) return {};
  const parsedUkTrigger = parseUkTriggerQuery(String(value || ''));
  return parsedUkTrigger?.searchPair?.telegram ? { allowTelegramPrefixMatches: true } : {};
};

const parseSearchIdExact = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlParsers = [
    parseInstagramId,
    parseFacebookId,
    parseTelegramId,
    parseTikTokLink,
    parseLinkedInId,
    parseYoutubeId,
    parseVk,
  ];

  for (const parser of urlParsers) {
    const parsed = parser(trimmed);
    if (parsed) {
      return parsed;
    }
  }

  return trimmed;
};

const getParserForSearchKey = key => {
  return SEARCH_KEY_PARSERS[key] || (value => value?.trim());
};

export const parseExplicitSearchKeyCandidate = (key, rawQuery) => {
  const parser = getParserForSearchKey(key);
  const parsedValue = parser(rawQuery);
  if (parsedValue) return parsedValue;

  if (!SEARCH_ID_INDEXED_FIELDS.has(key)) return null;
  return normalizeSearchIdInput(key, rawQuery) || null;
};

const getParsedCandidatesForKey = (key, rawQuery) => {
  const parsedValue = parseExplicitSearchKeyCandidate(key, rawQuery);
  if (!parsedValue) return [];

  if (key === 'phone') {
    const normalizedPhone = parsePhoneNumber(rawQuery);
    return [...new Set([normalizedPhone, parsedValue].filter(Boolean))];
  }

  return [parsedValue];
};

export const parseGroupedSearchValues = input => {
  if (typeof input !== 'string') return [];
  const trimmed = input.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return [];

  const inside = trimmed.slice(1, -1);
  // Кома (чи крапка з комою) — роздільник значень: `[УК СМ Невідомо, 30.10.2025]`
  // — це два запити, а не чотири слова. Пробілом список ділиться лише тоді,
  // коли коми в ньому немає зовсім (`[380501112233 380671112233]`).
  const outsideQuotes = inside.replace(/"[^"]*"/g, '');
  // Після роздільника не починаємо нецитоване значення з пробілу: інакше
  // воно проковтне лапки та кому всередині наступного цитованого значення.
  const pattern = /[,;]/.test(outsideQuotes) ? /"[^"]+"|[^,;\s][^,;]*/g : /"[^"]+"|[^\s,;]+/g;
  const matches = inside.match(pattern) || [];

  return matches
    .map(value => value.replace(/^"|"$/g, '').trim())
    .filter(Boolean);
};

export const parseTelegramSearchValue = input => {
  const parsedUkTrigger = parseUkTriggerQuery(input);
  if (parsedUkTrigger?.searchPair?.telegram) return null;

  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlPattern = /t\.me\/([^/?#]+)/;
  const urlMatch = trimmed.match(urlPattern);
  if (urlMatch && urlMatch[1]) return urlMatch[1];
  const atPattern = /^@(\w+)/;
  const atMatch = trimmed.match(atPattern);
  if (atMatch && atMatch[1]) return atMatch[1];
  const textPattern = /(?:telegram|tg|телеграм|телега|teleg|t(?=\s|:)|т(?=\s|:))\s*:?\s@?([a-zA-Z0-9._]+)/i;
  const textMatch = trimmed.match(textPattern);
  if (textMatch && textMatch[1]) return textMatch[1];
  return null;
};

const parseTelegramId = parseTelegramSearchValue;

const parseOtherContact = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // "other" має спрацьовувати лише на явну мітку, а не на будь-який текст.
  const labeledValue = trimmed.match(
    /(?:^|\b)(?:other|інше|додатковий\s*контакт|other\s*contact)\s*[:=]\s*(.+)$/i,
  );

  if (!labeledValue?.[1]) return null;
  return labeledValue[1].trim() || null;
};

const normalizeGenericUrl = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const hasScheme = /^https?:\/\//i.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch (error) {
    return null;
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
  const normalizedHost = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const normalizedPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  const normalized = `https://${normalizedHost}${normalizedPath}${parsed.search || ''}${parsed.hash || ''}`;
  return normalized;
};

const parseTwitterId = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(?:twitter\.com|x\.com)\/@?([A-Za-z0-9_]{1,15})/i);
  if (match?.[1]) return match[1].toLowerCase();
  const labelMatch = trimmed.match(/(?:twitter|x)\s*:?\s*@?([A-Za-z0-9_]{1,15})/i);
  return labelMatch?.[1]?.toLowerCase() || null;
};

const parseLineId = input => {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/line\.me\/(?:ti\/p\/)?@?([A-Za-z0-9._-]+)/i);
  if (match?.[1]) return match[1];
  const labelMatch = trimmed.match(/(?:^|\b)(?:line|лайн)\s*:?\s*@?([A-Za-z0-9._-]+)/i);
  return labelMatch?.[1] || null;
};

const OTHER_SEARCH_FALLBACK_KEYS = [
  'userId',
  'facebook',
  'instagram',
  'telegram',
  'email',
  'tiktok',
  'twitter',
  'line',
  'otherLink',
  'phone',
  'vk',
  'name',
  'surname',
  'other',
];

const EQUAL_TO_SEARCH_PARSERS = {
  userId: parseUserId,
  facebook: parseFacebookId,
  instagram: parseInstagramId,
  ameblo: parseAmebloId,
  telegram: parseTelegramId,
  email: parseEmail,
  tiktok: parseTikTokLink,
  linkedin: value => normalizeSearchIdInput('linkedin', value),
  youtube: value => normalizeSearchIdInput('youtube', value),
  twitter: parseTwitterId,
  line: parseLineId,
  otherLink: normalizeGenericUrl,
  phone: parsePhoneNumber,
  vk: parseVk,
  other: parseOtherContact,
  name: value => value?.trim(),
  surname: value => value?.trim(),
  getInTouch: value => value?.trim(),
  myComment: value => value?.trim(),
  lastAction: value => value?.trim(),
  lastLogin2: value => value?.trim(),
  createdAt: value => value?.trim(),
  cycleStatus: value => value?.trim(),
  lastCycle: value => value?.trim(),
  lastLogin: value => value?.trim(),
};

const SEARCH_KEY_BUCKET_SEARCH_PARSERS = {
  lastAction: value => value?.trim(),
  getInTouch: value => value?.trim(),
};

const SEARCH_KEY_PARSERS = {
  ...EQUAL_TO_SEARCH_PARSERS,
  ...SEARCH_KEY_BUCKET_SEARCH_PARSERS,
  searchId: parseSearchIdExact,
};

const DATE_LIKE_EQUAL_TO_KEYS = new Set([
  'getInTouch',
  'lastAction',
  'lastLogin2',
  'createdAt',
  'lastCycle',
  'lastLogin',
]);

const looksLikeDateQuery = value => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return false;

  return [
    /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/,
    /^\d{4}[./-]\d{1,2}[./-]\d{1,2}$/,
    /^\d{1,2}\s+[а-яіїєґa-z]+\s+\d{2,4}$/i,
  ].some(pattern => pattern.test(trimmed));
};

const prioritizeEqualToKeys = (keys, priorityKey) => {
  if (!Array.isArray(keys) || keys.length === 0) return [];
  if (!priorityKey || !keys.includes(priorityKey)) return [...keys];
  return [priorityKey, ...keys.filter(key => key !== priorityKey)];
};

export const resolveExecutionPlan = ({ allKeys, selectedKeys, detectedKey, rawQuery, dateLikeKeys }) => {
  const normalizedSelectedKeys = Array.isArray(selectedKeys) ? selectedKeys : [];
  const hasSelectedKeys = normalizedSelectedKeys.length > 0;
  const baseKeys = hasSelectedKeys ? normalizedSelectedKeys : allKeys;

  const hasDateScopedKeys = dateLikeKeys instanceof Set;
  const queryLooksLikeDate = hasDateScopedKeys ? looksLikeDateQuery(rawQuery) : false;
  const shouldApplyDateScope = hasDateScopedKeys && !hasSelectedKeys;
  const filteredBaseKeys = shouldApplyDateScope
    ? baseKeys.filter(key =>
      queryLooksLikeDate ? dateLikeKeys.has(key) : !dateLikeKeys.has(key)
    )
    : baseKeys;
  const effectiveBaseKeys = filteredBaseKeys.length > 0 ? filteredBaseKeys : baseKeys;

  return {
    primaryKeys: prioritizeEqualToKeys(effectiveBaseKeys, detectedKey),
    fallbackKeys: [],
  };
};

const resolveEqualToExecutionKeys = ({ allKeys, selectedKeys, rawQuery }) => {
  const detectedParams = detectSearchParams(rawQuery);
  return resolveExecutionPlan({
    allKeys,
    selectedKeys,
    detectedKey: detectedParams?.key,
    rawQuery,
    dateLikeKeys: DATE_LIKE_EQUAL_TO_KEYS,
  });
};


export const detectSearchParamsByQueryContent = query => {
  const trimmed = query.trim();
  const parsers = [
    ['facebook', parseFacebookId],
    ['instagram', parseInstagramId],
    ['ameblo', parseAmebloId],
    ['telegram', parseTelegramId],
    ['userId', parseUserId],
    ['email', parseEmail],
    ['tiktok', parseTikTokLink],
    ['phone', parsePhoneNumber],
    ['vk', parseVk],
    ['twitter', parseTwitterId],
    ['line', parseLineId],
    ['otherLink', normalizeGenericUrl],
    ['other', parseOtherContact],
  ];
  for (const [key, parser] of parsers) {
    const val = parser(trimmed);
    if (val) return { key, value: val };
  }
  return { key: 'name', value: trimmed };
};

export const detectSearchParams = query => detectSearchParamsByQueryContent(query);



const normalizeComparableSearchValue = (key, value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (SEARCH_ID_INDEXED_FIELDS.has(key)) {
    return normalizeSearchIdInput(key, raw).toLowerCase();
  }
  return raw.replace(/\s+/g, ' ').toLowerCase();
};

const EXACT_SEARCH_ID_VALIDATION_FIELDS = new Set(
  [...SEARCH_ID_INDEXED_FIELDS].filter(key => key !== 'name' && key !== 'surname' && key !== 'phone'),
);

const isDateSearchValidationKey = key =>
  DATE_LIKE_EQUAL_TO_KEYS.has(key) || SEARCH_KEY_BUCKET_SEARCH_PARSERS[key];

const shouldUseExactFieldValidation = (key, expected, options = {}) => {
  if (options.forceEqualToAllCards) return true;
  if (isDateSearchValidationKey(key)) return true;
  if (key === 'phone') return String(expected || '').replace(/\D/g, '').length >= 10;
  return EXACT_SEARCH_ID_VALIDATION_FIELDS.has(key);
};

/**
 * Поля, якими проєкція картки може підтвердити збіг.
 *
 * Картка стрічки не несе ані контактів, ані повного прізвища: замість нього в
 * ній `surnameShort` — сам лише ініціал. Решта — це те, що вона несе повністю,
 * і саме воно ще має сенс перевіряти.
 */
const CARD_PROJECTION_VERIFIABLE_FIELDS = new Set([
  'userId',
  'name',
  'birth',
  'region',
  'city',
  'country',
]);

/**
 * Проєкція — це і урізана видача, і картка стрічки.
 *
 * Позначки дві, бо шляхи різні: `__limitedProfile` ставить
 * `fetchLimitedProfileById` читачеві без службового доступу, `__matchingSummary`
 * — `expandMatchingCard` на видачі `cardsOnly`, тобто на сторінці matching
 * геть усім. Але поля в них ті самі, тож і перевіряти їх треба однаково:
 * поки питали лише перший прапорець, читач зі службовим доступом губив на цій
 * перевірці кожне влучання, крім імені (див. `doesCardMatchSearchParams`).
 */
const isCardProjection = card => Boolean(card?.__limitedProfile) || isMatchingSummaryCard(card);

const getCardFieldValues = (card, key) => {
  if (!card || !key) return [];
  if (key === 'searchId') return [];
  const value = key === 'userId' ? card.userId : card[key];
  if (Array.isArray(value)) return value.filter(item => item !== undefined && item !== null);
  if (value === undefined || value === null) return [];
  return [value];
};

const normalizeResultToCards = result => {
  if (!result || Object.keys(result).length === 0) return [];
  if (Array.isArray(result)) return result.filter(Boolean);
  if ('userId' in result) return [result];
  return Object.values(result).filter(Boolean);
};

const cardsToResultShape = (cards, originalResult) => {
  if (Array.isArray(originalResult)) return cards;
  if ('userId' in (originalResult || {})) return cards[0] || {};
  return cards.reduce((acc, card) => {
    if (card?.userId) acc[card.userId] = card;
    return acc;
  }, {});
};

export const doesCardMatchSearchParams = (card, params = {}, options = {}) => {
  const [[key, value]] = Object.entries(params || {});
  if (!key || value === undefined || value === null || String(value).trim() === '') return true;

  // Влучання в `searchId` не перевіряють анкетою: індекс знає більше за неї.
  //
  // Ключ індексу — саме значення, а поле лежить у записі, і читаються лише
  // дозволені поля (`fields` у `collectUserIdsBySearchIdKeys`), тож id, що
  // лежить у такому ключі, — це вже доведений збіг. Анкета ж того значення
  // може не нести зовсім, і то не помилка індексу:
  //
  // - **доповнення читача** (`multiData/profileProposals/live/heads/update/{картка}/{читач}`) пишеться і в
  //   `searchId` (`saveOverlayForUserCard`), а в самій картці його немає й не
  //   буде: шар лягає поверх картки, а не в неї. Дописаний телефон знаходився
  //   в індексі — і тут же зникав, бо в анкеті стоїть інший;
  //
  // - **попередня версія поля** лишається в індексі навмисно: ключ знімає лише
  //   явний намір (`deletedKeys`, `pruneSearchIdValues`), а заміна значення —
  //   не стирання.
  //
  // Поки збіг звіряли з полями анкети, обидва випадки закінчувались однаково:
  // видача пошуку на сторінці matching показувала картку (там вона проєкція,
  // і перевірку пропущено), а `AddNewProfile` на той самий запит відповідав
  // «Не знайшов» — бо читає повну анкету. Тобто адмін, у якого прав більше за
  // всіх, єдиний і не бачив знайденого.
  const matchedFields = card?.__searchIdFields;
  if (key === 'searchId' || (requiresLiveSearchIdLookup(key) && Array.isArray(matchedFields) && matchedFields.includes(key))) return true;

  if (key === 'userId') {
    const cardUserId = String(card?.userId || '').trim();
    const expectedUserId = String(value || '').trim();
    return options.forcePartialUserIdSearch ? cardUserId.startsWith(expectedUserId) : cardUserId === expectedUserId;
  }

  // Проєкції нема чим підтвердити збіг за контактом: у картці немає ані пошти,
  // ані телефона, ані лінків, а прізвище в ній скорочене до ініціала. Перевірка
  // поля викидала через це геть усе, що знайшлось за контактом, — знайдене в
  // `searchId` не доходило до екрана, і читач бачив «Не знайшов» на будь-який
  // запит, крім імені.
  //
  // Спершу виняток дали самій лише урізаній видачі — і тим самим лишили в силі
  // рівно ту саму поломку для всіх інших: сторінка matching просить `cardsOnly`
  // геть усім, тож читач зі службовим доступом отримував ту саму картку з
  // `surnameShort` і губив на цій перевірці і прізвище, і телефон, і пошту.
  // «Бугаренко» знаходилось у `searchId`, читалось із картки — і зникало тут.
  //
  // Підтвердження дає сам ключ індексу: пошук читає точний
  // `searchId/{поле}_{значення}` і більше нічого (скан по префіксу й широкий
  // fallback вимкнені в `searchUsersOnly` — урізаному читачеві завжди, решті на
  // точному запиті), тож id, що лежить у такому ключі, — це вже точний збіг зі
  // значенням запиту.
  if (isCardProjection(card) && !CARD_PROJECTION_VERIFIABLE_FIELDS.has(key)) return true;

  const expected = normalizeComparableSearchValue(key, value);
  if (!expected) return true;
  const fieldValues = getCardFieldValues(card, key);
  if (fieldValues.length === 0) return false;

  return fieldValues.some(fieldValue => {
    if (isDateSearchValidationKey(key)) {
      const normalizedDateFieldValue = normalizeSearchDateComparableValue(fieldValue);
      const normalizedDateExpected = normalizeSearchDateComparableValue(value);
      return Boolean(normalizedDateFieldValue && normalizedDateExpected && normalizedDateFieldValue === normalizedDateExpected);
    }

    const normalizedFieldValue = normalizeComparableSearchValue(key, fieldValue);
    if (!normalizedFieldValue) return false;
    if (key === 'telegram') {
      const expectedUkTrigger = parseUkTriggerQuery(String(value || ''));
      if (expectedUkTrigger?.searchPair?.telegram) {
        const normalizedUkTrigger = normalizeComparableSearchValue(key, expectedUkTrigger.searchPair.telegram);
        const normalizedHandle = expectedUkTrigger.handle
          ? normalizeComparableSearchValue(key, expectedUkTrigger.handle)
          : '';
        if (
          normalizedFieldValue === normalizedUkTrigger ||
          (
            options.allowTelegramPrefixMatches &&
            normalizedFieldValue.startsWith(normalizedUkTrigger)
          ) ||
          (normalizedHandle && normalizedFieldValue === normalizedHandle) ||
          (
            options.allowTelegramPrefixMatches &&
            normalizedHandle &&
            normalizedFieldValue.startsWith(normalizedHandle)
          )
        ) {
          return true;
        }
      }

      if (options.allowTelegramPrefixMatches) {
        return normalizedFieldValue.startsWith(expected);
      }
    }
    if (shouldUseExactFieldValidation(key, expected, options)) return normalizedFieldValue === expected;
    return normalizedFieldValue.includes(expected);
  });
};

// Ключі, які не називають поля: їх пошук без мережі (`utils/offlineCardSearch`)
// питає по всіх полях, тож і фільтр поля до них не застосовується.
const OFFLINE_BROAD_SEARCH_KEYS = new Set(['name', 'names', 'searchId']);

export const filterSearchResultByParams = (result, params = {}, options = {}) => {
  const cards = normalizeResultToCards(result);
  if (cards.length === 0) return result;
  const filteredCards = cards.filter(card => doesCardMatchSearchParams(card, params, options));
  if (filteredCards.length === cards.length) return result;
  return cardsToResultShape(filteredCards, result);
};

export const getSelectedAdvancedSearchModes = (searchOptions = {}, isSearchEnabled = () => true) => {
  const enabledKeys = searchOptions?.enabledSearchKeys;
  const isExplicitlyEnabled = key =>
    enabledKeys && typeof enabledKeys === 'object' && Boolean(enabledKeys[key]);
  const hasSelectableFields = (optionKey, allKeys) => {
    if (Array.isArray(searchOptions?.[optionKey])) return searchOptions[optionKey].length > 0;
    const enabledFieldKeys = getEnabledFieldKeys(enabledKeys, allKeys);
    return enabledFieldKeys === null || enabledFieldKeys.length > 0;
  };

  return [
    (searchOptions?.enablePartialUserIdSearch || isExplicitlyEnabled('partialUserId')) ? 'partialUserId' : null,
    (
      (isExplicitlyEnabled('searchId') && !hasExplicitEmptySearchKeyList(searchOptions, 'searchIdPrefixes') && hasSelectableFields('searchIdPrefixes', SEARCH_ID_PREFIX_KEYS)) ||
      (Array.isArray(searchOptions?.searchIdPrefixes) && searchOptions.searchIdPrefixes.length > 0)
    ) ? 'searchId' : null,
    (
      (isExplicitlyEnabled('searchKey') && !hasExplicitEmptySearchKeyList(searchOptions, 'searchKeyFields') && hasSelectableFields('searchKeyFields', Object.keys(SEARCH_KEY_BUCKET_SEARCH_PARSERS))) ||
      (Array.isArray(searchOptions?.searchKeyFields) && searchOptions.searchKeyFields.length > 0)
    ) ? 'searchKey' : null,
    (
      (isExplicitlyEnabled('equalToAllCards') && !hasExplicitEmptySearchKeyList(searchOptions, 'equalToKeys') && hasSelectableFields('equalToKeys', Object.keys(EQUAL_TO_SEARCH_PARSERS))) ||
      (Array.isArray(searchOptions?.equalToKeys) && searchOptions.equalToKeys.length > 0)
    ) ? 'equalToAllCards' : null,
  ].filter(key => key && isSearchEnabled(key));
};

const isSearchPerfDebugEnabled = () => {
  if (typeof window === 'undefined') return false;

  try {
    return window.localStorage.getItem('searchPerfDebug') === '1';
  } catch (error) {
    return false;
  }
};


const SEARCH_CACHE_SCOPE_OPTION_KEYS = [
  'searchIdPrefixes',
  // Розпізнане поле змінює нормалізацію набраного, тобто й сам ключ індексу —
  // тож два пошуки з різним полем не можуть ділити один запис кеша.
  'searchIdDetectedField',
  'searchKeyFields',
  'equalToKeys',
  'forceEqualToAllCards',
  'forceSearchKeyBucket',
  'forcePartialUserIdSearch',
  'allowTelegramPrefixMatches',
  // Пошук за початком значення дає іншу видачу, ніж точний ключ, — і старе
  // «не знайдено» точного пошуку не мусить відповідати за нього.
  'searchIdPrefixScan',
  'cacheScope',
];

const normalizeSearchCacheScopeValue = value => {
  if (Array.isArray(value)) {
    return value.map(normalizeSearchCacheScopeValue).sort();
  }
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((acc, scopeKey) => {
      const normalizedValue = normalizeSearchCacheScopeValue(value[scopeKey]);
      if (normalizedValue !== undefined) acc[scopeKey] = normalizedValue;
      return acc;
    }, {});
  }
  if (value === undefined || value === null || value === false) return undefined;
  return value;
};

const buildSearchCacheScope = options => {
  if (!options || typeof options !== 'object') return null;

  const scope = SEARCH_CACHE_SCOPE_OPTION_KEYS.reduce((acc, scopeKey) => {
    const normalizedValue = normalizeSearchCacheScopeValue(options[scopeKey]);
    if (normalizedValue !== undefined) acc[scopeKey] = normalizedValue;
    return acc;
  }, {});

  return Object.keys(scope).length > 0 ? scope : null;
};

export const getSearchCacheKeyForParams = (key, value, options = {}) => {
  const baseQueryKey = `${key}=${value}`;
  const scope = buildSearchCacheScope(options);
  const scopedQueryKey = scope
    ? `${baseQueryKey}|scope=${JSON.stringify(scope)}`
    : baseQueryKey;
  return getCacheKey('search', normalizeQueryKey(scopedQueryKey));
};

export const getFreshCachedSearchResult = (key, value, options = {}) => {
  if (!key || requiresLiveSearchIdLookup(key) || value === undefined || value === null || String(value).trim() === '') {
    return { hit: false, negativeHit: false, cards: [], map: {} };
  }

  const cacheKey = getSearchCacheKeyForParams(key, value, options);
  const queries = loadQueries();
  const entry = queries[cacheKey];
  if (!entry) return { hit: false, negativeHit: false, cards: [], map: {} };

  const timestampSource =
    typeof entry.cachedAt === 'number' && Number.isFinite(entry.cachedAt)
      ? entry.cachedAt
      : Number(entry.cachedAt ?? entry.lastAction ?? 0);
  if (!Number.isFinite(timestampSource) || timestampSource <= 0) {
    return { hit: false, negativeHit: false, cards: [], map: {} };
  }
  if (Date.now() - timestampSource >= TTL_MS) {
    return { hit: false, negativeHit: false, cards: [], map: {} };
  }

  const { ids, isNegativeHit } = getQueryEntry(cacheKey);
  if (ids.length === 0 && isNegativeHit) {
    return {
      hit: false,
      negativeHit: true,
      cards: [],
      map: {},
      cacheKey,
      ids: [],
    };
  }

  const cards = ids.map(id => getCard(id)).filter(Boolean);
  if (!cards.length || cards.length !== ids.length || cards.some(card => card.__profileMutationOperation === 'create')) {
    return { hit: false, negativeHit: false, cards: [], map: {} };
  }

  const map = cards.reduce((acc, card) => {
    if (card?.userId) acc[card.userId] = card;
    return acc;
  }, {});

  return {
    hit: Object.keys(map).length > 0,
    negativeHit: false,
    cards,
    map,
    cacheKey,
    ids,
  };
};

const formatCachedSearchResult = cachedResult => {
  if (!cachedResult?.hit) return null;
  if (cachedResult.cards.length === 1) return cachedResult.cards[0];
  return { ...cachedResult.map };
};

// Ключ запиту, що летить: параметри й опції пошуку. Функцій і циклів в опціях
// немає, але якщо колись зʼявляться — такий запит просто не ділиться.
// Значення списку `[id…, id…]` шукаються паралельно, але не всі разом: список
// з JSON буває на десятки анкет, і стільки запитів одразу база не вдячно
// прийме.
const REPEATED_SEARCH_CONCURRENCY = 6;

// Прогін одного значення зі списку несе, крім номера запиту, номер свого
// місця: паралельні прогони пишуть кожен у свій кошик, а не в спільний.
const searchRequestBase = requestId => (
  requestId && typeof requestId === 'object' ? requestId.base : requestId
);
const searchRequestSlot = requestId => (
  requestId && typeof requestId === 'object' ? requestId.slot : undefined
);

const buildSearchInFlightKey = (params, options, offline) => {
  try {
    return JSON.stringify([params, options, Boolean(offline)]);
  } catch {
    return null;
  }
};

const SearchBar = ({
  searchFunc,
  setUsers,
  setState,
  setUserNotFound,
  onSearchKey,
  search: externalSearch,
  setSearch: externalSetSearch,
  onClear,
  onSearchExecuted,
  onSearchSettled,
  onSearchCommitted,
  onSearchError,
  wrapperStyle = {},
  leftIcon = SearchIcon,
  storageKey = 'searchQuery',
  filters = {},
  filterForload,
  favoriteUsers = {},
  dislikeUsers = {},
  enabledSearchKeys,
  searchOptions,
  searchHistoryLimit = 5,
  suppressInitialSearchExecution = false,
  placeholder,
  inputAriaLabel,
  debounceMs = 0,
  // Лише AddNewProfile: `{…}` у рядку — список анкет із файлу, а не запит.
  allowJsonProfileList = false,
  // Кнопка вибору файлу стоїть деінде (у «Інструментах»), і кличе вона
  // цей самий інпут за id: у полі пошуку кнопка «Завантажити JSON» займала
  // третину рядка, хоч користуються нею вкрай рідко.
  jsonUploadInputId,
  // Запит, на який відповідає сам екран, а не пошук: `true` — пошуку не буде
  // взагалі (ні кешу, ні `searchId`), видача порожня, а що показати замість
  // неї, вирішує екран. Стрічка так ловить назву категорії («Сурогатна
  // мати»), яку пошук прочитав би як імʼя (`utils/searchRoleIntent`).
  interceptQuery,
}) => {
  const activeSearchRequestRef = useRef(0);
  const jsonFileInputRef = useRef(null);
  const lastJsonQueryRef = useRef(null);
  const [internalSearch, setInternalSearch] = useState(
    () => localStorage.getItem(storageKey) || '',
  );

  const search = externalSearch !== undefined ? externalSearch : internalSearch;
  const setSearch =
    externalSetSearch !== undefined ? externalSetSearch : setInternalSearch;

  const textareaRef = useRef(null);
  useAutoResize(textareaRef, search);

  const [history, setHistory] = useState(
    () => loadHistoryCache('queries') || [],
  );
  const [showHistory, setShowHistory] = useState(false);
  /**
   * Підказки беруться з історії, яка лежить у базі, а не в кеші браузера.
   *
   * Кеш чистять — і разом з ним зникала вся допомога при наборі: те саме
   * прізвище доводилось набирати вдруге по літері. У базі ж історія власних
   * запитів лишається (`multiData/searchQueries/{ownerId}`, читає її сам
   * власник), тож підказки переживають і чищення кеша, і зміну пристрою.
   *
   * Читається вона лінько — на перший дотик до поля — і один раз на таб
   * (памʼять тримає `fetchOwnSearchQueries`): підказка потрібна на кожен
   * натиснутий символ, а історія за сеанс міняється лише тим, що допише сам
   * читач.
   */
  const [backendQueries, setBackendQueries] = useState(null);
  const backendQueriesRequestedRef = useRef(false);
  const ensureBackendQueries = useCallback(() => {
    if (backendQueriesRequestedRef.current) return;
    backendQueriesRequestedRef.current = true;
    Promise.resolve(fetchOwnSearchQueries())
      .then(rows => setBackendQueries(Array.isArray(rows) ? rows : []))
      .catch(() => setBackendQueries([]));
  }, []);

  const suggestions = useMemo(() => buildSearchSuggestions(
    [
      ...(backendQueries || []),
      // Локальна історія — це найсвіжіше з того самого: щойно набране ще може
      // не доїхати до бази, а підказати його треба вже.
      ...history.map(query => ({ query, updatedAt: Date.now(), count: 1 })),
    ],
    search,
  ), [backendQueries, history, search]);
  const perfDebugEnabledRef = useRef(isSearchPerfDebugEnabled());

  useEffect(() => {
    perfDebugEnabledRef.current = isSearchPerfDebugEnabled();
  }, [searchOptions, enabledSearchKeys]);


  const repeatedSearchCollectorRef = useRef(null);
  const lastEmittedSearchLabelRef = useRef(null);
  const lastNotifiedSearchRef = useRef(null);
  // Окремо від сповіщення: підказка про виконаний пошук потрібна екрану на
  // кожен прогін, а в історію лягає тільки завершений запит.
  const lastCommittedSearchRef = useRef(null);

  useEffect(() => {
    lastEmittedSearchLabelRef.current = null;
    lastNotifiedSearchRef.current = null;
    lastCommittedSearchRef.current = null;
  }, [search]);

  /*
   * Запит стерли ззовні — пошук, що вже летить, мусить пропасти, як після ✕.
   *
   * Буває, що набране прибирає сам екран: у стрічці так робить «Показати
   * анкети» з картки міста, в адмінці — перехід до колекції. І в тому ж жесті
   * поле втрачає фокус, а `onBlur` ще бачить старий рядок і запускає пошук
   * «Харкова». Його порожня видача приїжджала вже після того, як стрічка
   * повернулась, і перемикала екран назад у пошук: без карток, без фільтрів і
   * без виходу, крім перезавантаження. Відповідь на запит, якого більше немає,
   * нікому не потрібна — тож стерте значення списує все, що в дорозі.
   */
  const previousSearchRef = useRef(search);
  useEffect(() => {
    const hadQuery = Boolean(String(previousSearchRef.current || '').trim());
    previousSearchRef.current = search;
    if (!hadQuery || String(search || '').trim()) return;
    activeSearchRequestRef.current += 1;
    repeatedSearchCollectorRef.current = null;
  }, [search]);

  const collectSearchOutput = (output, requestId = null) => {
    const collector = repeatedSearchCollectorRef.current;
    if (
      !collector ||
      collector.requestId !== searchRequestBase(requestId) ||
      !output ||
      Object.keys(output).length === 0
    ) return;

    const slot = searchRequestSlot(requestId);
    const targetResults = slot !== undefined && collector.slotResults?.[slot]
      ? collector.slotResults[slot]
      : collector.currentResults || collector.results;
    mergeSearchResultMap(targetResults, output);
  };

  const applyUsers = (nextUsers, requestId = null) => {
    if (requestId !== null && activeSearchRequestRef.current !== searchRequestBase(requestId)) return;

    const collector = repeatedSearchCollectorRef.current;
    if (collector && collector.requestId === searchRequestBase(requestId)) {
      collector.lastUsers = nextUsers;
      collector.users = nextUsers;
      collectSearchOutput(nextUsers, requestId);
      return;
    }
    setUsers && setUsers(nextUsers);
  };

  const applyState = (nextState, requestId = null) => {
    if (requestId !== null && activeSearchRequestRef.current !== searchRequestBase(requestId)) return;

    const collector = repeatedSearchCollectorRef.current;
    if (collector && collector.requestId === searchRequestBase(requestId)) {
      collector.lastState = nextState;
      collector.states = nextState;
      collectSearchOutput(nextState, requestId);
      return;
    }
    setState && setState(nextState);
  };

  const applyUserNotFound = (nextValue, requestId = null) => {
    if (requestId !== null && activeSearchRequestRef.current !== searchRequestBase(requestId)) return;

    const collector = repeatedSearchCollectorRef.current;
    if (collector && collector.requestId === searchRequestBase(requestId)) {
      collector.lastUserNotFound = nextValue;
      return;
    }
    setUserNotFound && setUserNotFound(nextValue);
  };

  const isSearchEnabled = key => {
    const effectiveEnabledSearchKeys =
      enabledSearchKeys && typeof enabledSearchKeys === 'object'
        ? enabledSearchKeys
        : searchOptions?.enabledSearchKeys;

    if (!effectiveEnabledSearchKeys) return true;
    return Boolean(effectiveEnabledSearchKeys[key]);
  };

  const loadCachedResult = (key, value, requestId = null, options = {}) => {
    const cachedResult = getFreshCachedSearchResult(key, value, options);
    if (!cachedResult.hit) return false;

    const filteredMap = filterSearchResultByParams(cachedResult.map, { [key]: value }, options);
    const filteredCards = Object.values(filteredMap || {});
    if (filteredCards.length === 0) return false;

    if (filteredCards.length !== cachedResult.cards.length && cachedResult.cacheKey) {
      setIdsForQuery(cachedResult.cacheKey, filteredCards.map(card => card.userId).filter(Boolean));
    }

    applyUserNotFound(false, requestId);
    if (key === 'name' || key === 'names' || filteredCards.length > 1) {
      applyState({}, requestId);
      applyUsers({ ...filteredMap }, requestId);
    } else {
      applyState(filteredCards[0], requestId);
    }
    return true;
  };

  const isCacheFresh = (key, value, options = {}) => {
    const cachedResult = getFreshCachedSearchResult(key, value, options);
    if (!cachedResult.hit) return false;
    const filteredMap = filterSearchResultByParams(cachedResult.map, { [key]: value }, options);
    return Object.keys(filteredMap || {}).length > 0;
  };

  const addToHistory = value => {
    const trimmedVal = value.trim();
    if (!trimmedVal) return;
    setHistory(prev => {
      const newHistory = [
        trimmedVal,
        ...prev.filter(v => v !== trimmedVal),
      ].slice(0, searchHistoryLimit);
      saveHistoryCache('queries', newHistory);
      return newHistory;
    });
  };

  const removeFromHistory = (val, e) => {
    e.stopPropagation();
    setHistory(prev => {
      const newHistory = prev.filter(v => v !== val);
      saveHistoryCache('queries', newHistory);
      return newHistory;
    });
  };

  useEffect(() => {
    if (search) {
      localStorage.setItem(storageKey, search);
    } else {
      localStorage.removeItem(storageKey);
    }
  }, [search, storageKey]);

  useEffect(() => {
    if (search) {
      const { key, value } = detectSearchParams(search);
      loadCachedResult(key, value);
      if (!suppressInitialSearchExecution) {
        writeData(search);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emitSearchLabel = (params, meta = {}) => {
    // Repeated [] search keeps a per-value create context for not-found
    // placeholders, so fallback labels (for example the final name search)
    // must not replace the parent add payload.
    if (repeatedSearchCollectorRef.current) return;

    const nextKey = getFirstSearchParamKey(params);
    const detectedContactParams = resolveDetectedContactParams(search);
    const previousKey = resolveSearchLabelKey(lastEmittedSearchLabelRef.current);
    const nextValue = resolveSearchParamValue(params, nextKey);
    const rawSearch = String(search || '').trim();
    const isWeakFallbackForContact =
      WEAK_FALLBACK_SEARCH_LABEL_KEYS.has(nextKey) &&
      CONTACT_SEARCH_LABEL_KEYS.has(detectedContactParams?.key) &&
      (
        nextValue === rawSearch ||
        previousKey === 'searchId' ||
        previousKey === detectedContactParams.key
      );

    if (isWeakFallbackForContact) return;

    lastEmittedSearchLabelRef.current = { params, key: nextKey };
    onSearchKey && onSearchKey(params);
  };

  const notifySearchResult = () => {};

  const isSearchDebugEnabled = () => {
    try {
      return window.localStorage.getItem('searchDebug') === '1';
    } catch (error) {
      return false;
    }
  };

  const attachSearchDebugMeta = (card, meta) => {
    if (!card || !meta || !isSearchDebugEnabled()) return card;
    return {
      ...card,
      __searchDebug: meta,
    };
  };

  const mergeSearchResultMap = (acc, res, meta = null) => {
    if (!res || Object.keys(res).length === 0) return;
    if (Array.isArray(res)) {
      res.forEach(card => {
        if (card?.userId) {
          acc[card.userId] = attachSearchDebugMeta(card, meta);
        }
      });
      return;
    }
    if ('userId' in res) {
      acc[res.userId] = attachSearchDebugMeta(res, meta);
      return;
    }
    Object.entries(res).forEach(([userId, card]) => {
      acc[userId] = attachSearchDebugMeta(card, meta);
    });
  };

  /**
   * Підпис видачі — з того самого запису, який і дав id.
   *
   * Поки пошук ішов по префіксах, поле знав сам виклик: один префікс — один
   * запит. Тепер запит один, а поле приходить із індексу (`__searchIdFields`),
   * і `fallbackField` лишається тільки для записів у старій формі, де поля в
   * значенні ще немає.
   */
  const mergeSearchIdResultByMatchedField = (acc, res, { fallbackField, value }) => {
    if (!res || Object.keys(res).length === 0) return;

    const entries = Array.isArray(res)
      ? res.filter(Boolean).map(card => [card.userId, card])
      : ('userId' in res ? [[res.userId, res]] : Object.entries(res));

    entries.forEach(([userId, card]) => {
      if (!userId || !card) return;
      const [matchedField] = card.__searchIdFields || [];
      acc[userId] = attachSearchDebugMeta(card, {
        mode: 'searchId',
        key: matchedField || fallbackField,
        value,
      });
    });
  };

  const buildRepeatedSearchContext = value => {
    const rawValue = typeof value === 'string' ? value : '';
    const trimmedValue = rawValue.trim();
    if (!trimmedValue) return null;

    if (isSearchEnabled('searchId')) {
      const parsedSearchIdValue = parseSearchIdExact(trimmedValue);
      if (parsedSearchIdValue) {
        const searchIdPrefixStrategy = resolveSearchIdPrefixStrategy(trimmedValue, searchOptions);
        const [primarySearchKey] = searchIdPrefixStrategy.primaryPrefixes || [];

        if (primarySearchKey) {
          return {
            searchMode: 'searchId',
            searchKey: primarySearchKey,
            searchValue: parsedSearchIdValue,
            rawSearchValue: rawValue,
          };
        }
      }
    }

    if (isSearchEnabled('searchKey')) {
      const [primarySearchKeyField] = Object.keys(SEARCH_KEY_BUCKET_SEARCH_PARSERS);
      const [primarySearchKeyValue] = getParsedCandidatesForKey(primarySearchKeyField, trimmedValue);
      if (primarySearchKeyField && primarySearchKeyValue) {
        return {
          searchMode: 'searchKey',
          searchKey: primarySearchKeyField,
          searchValue: primarySearchKeyValue,
          rawSearchValue: rawValue,
        };
      }
    }

    if (isSearchEnabled('equalToAllCards')) {
      const allEqualToKeys = Object.keys(EQUAL_TO_SEARCH_PARSERS);
      const selectedEqualToKeys = resolveSelectedSearchKeys(searchOptions, 'equalToKeys', allEqualToKeys);
      const equalToExecutionPlan = resolveEqualToExecutionKeys({
        allKeys: allEqualToKeys,
        selectedKeys: selectedEqualToKeys,
        rawQuery: trimmedValue,
      });
      const [primaryEqualToKey] = equalToExecutionPlan.primaryKeys || [];
      const [primaryEqualToValue] = primaryEqualToKey
        ? getParsedCandidatesForKey(primaryEqualToKey, trimmedValue)
        : [];

      if (primaryEqualToKey && primaryEqualToValue) {
        return {
          searchMode: 'equalToAllCards',
          searchKey: primaryEqualToKey,
          searchValue: primaryEqualToValue,
          rawSearchValue: rawValue,
        };
      }
    }

    const detectedParams = detectSearchParams(trimmedValue);
    return {
      searchMode: detectedParams?.key === 'name' ? 'name' : 'detected',
      searchKey: detectedParams?.key || 'name',
      searchValue: detectedParams?.value || trimmedValue,
      rawSearchValue: rawValue,
    };
  };

  const buildRepeatedNotFoundItem = (value, searchContext = null) => ({
    _notFound: true,
    searchVal: value,
    ...(searchContext || {}),
  });

  const addRepeatedSearchItem = (collector, key, item) => {
    const orderedKey = collector.orderedItems.some(entry => entry.key === key)
      ? `${key}_${collector.orderedItems.length}`
      : key;
    collector.orderedItems.push({ key: orderedKey, item });
  };

  const flushRepeatedSearchValue = (collector, value, index) => {
    const currentResults = collector.currentResults || {};
    const resultEntries = Object.entries(currentResults);

    if (resultEntries.length > 0) {
      resultEntries.forEach(([key, item]) => {
        addRepeatedSearchItem(collector, key, item);
      });
      mergeSearchResultMap(collector.results, currentResults);
      return;
    }

    addRepeatedSearchItem(
      collector,
      `new_${index}_${value}`,
      buildRepeatedNotFoundItem(value, collector.searchContexts?.[index]),
    );
  };

  const runEqualToAllCardsSearch = async (
    rawQuery,
    isStaleRequest,
    resultMap = {},
    forcedEqualToKeys = null,
  ) => {
    const allEqualToKeys = Object.keys(EQUAL_TO_SEARCH_PARSERS);
    const hasExplicitEqualToKeys = Array.isArray(forcedEqualToKeys) || Array.isArray(searchOptions?.equalToKeys);
    const selectedEqualToKeys = Array.isArray(forcedEqualToKeys)
      ? normalizeConfiguredSearchKeys(forcedEqualToKeys, allEqualToKeys)
      : resolveSelectedSearchKeys(searchOptions, 'equalToKeys', allEqualToKeys);
    let found = false;

    if (hasExplicitEqualToKeys && selectedEqualToKeys.length === 0) {
      return { found, results: resultMap };
    }

    const equalToExecutionPlan = resolveEqualToExecutionKeys({
      allKeys: allEqualToKeys,
      selectedKeys: selectedEqualToKeys,
      rawQuery,
    });
    const keysToTry = equalToExecutionPlan.primaryKeys || [];
    for (const equalToKey of keysToTry) {
      const candidates = getParsedCandidatesForKey(equalToKey, rawQuery);
      for (const parsedValue of candidates) {
        const res = await cachedSearch(
          { [equalToKey]: parsedValue },
          { forceEqualToAllCards: true, equalToKeys: [equalToKey] },
        );
        if (isStaleRequest()) return { found, results: resultMap };
        if (!res || Object.keys(res).length === 0) continue;
        found = true;
        mergeSearchResultMap(resultMap, res, { mode: 'equalToAllCards', key: equalToKey, value: parsedValue });
      }
    }

    return { found, results: resultMap };
  };


  const runSearchKeyBucketSearch = async (rawQuery, isStaleRequest, resultMap = {}) => {
    const allSearchKeyFields = Object.keys(SEARCH_KEY_BUCKET_SEARCH_PARSERS);
    const hasExplicitSearchKeyFields = Array.isArray(searchOptions?.searchKeyFields);
    const selectedSearchKeyFields = resolveSelectedSearchKeys(searchOptions, 'searchKeyFields', allSearchKeyFields);

    if (hasExplicitSearchKeyFields && selectedSearchKeyFields.length === 0) {
      return { found: false, results: resultMap };
    }

    const executionPlan = resolveExecutionPlan({
      allKeys: allSearchKeyFields,
      selectedKeys: selectedSearchKeyFields,
      detectedKey: null,
      rawQuery,
      dateLikeKeys: new Set(allSearchKeyFields),
    });
    const keysToTry = executionPlan.primaryKeys || [];

    let found = false;
    for (const searchKeyField of keysToTry) {
      const candidates = getParsedCandidatesForKey(searchKeyField, rawQuery);
      for (const parsedValue of candidates) {
        const res = await cachedSearch(
          { [searchKeyField]: parsedValue },
          { forceSearchKeyBucket: true, searchKeyFields: [searchKeyField] },
        );
        if (isStaleRequest()) return { found, results: resultMap };
        if (!res || Object.keys(res).length === 0) continue;
        found = true;
        mergeSearchResultMap(resultMap, res, { mode: 'searchKey', key: searchKeyField, value: parsedValue });
      }
    }

    return { found, results: resultMap };
  };

  const runPartialUserIdSearch = async (rawQuery, isStaleRequest, resultMap = {}) => {
    const userIdPrefix = parsePartialUserIdPrefix(rawQuery);
    if (!userIdPrefix) return { found: false, results: resultMap };

    const partialResult = await cachedSearch(
      { userId: userIdPrefix },
      { forcePartialUserIdSearch: true },
    );
    if (isStaleRequest()) return { found: false, results: resultMap };
    if (!partialResult || Object.keys(partialResult).length === 0) {
      return { found: false, results: resultMap };
    }

    mergeSearchResultMap(resultMap, partialResult, { mode: 'partialUserId', key: 'userId', value: userIdPrefix });
    return { found: true, results: resultMap };
  };

  const runCombinedSearchForQuery = async (rawQuery, isStaleRequest, resultMap = {}) => {
    let foundCombinedResults = false;

    if (isSearchEnabled('partialUserId')) {
      const partialUserIdResult = await runPartialUserIdSearch(rawQuery, isStaleRequest, resultMap);
      if (isStaleRequest()) return { found: false, results: resultMap };
      if (partialUserIdResult.found) {
        foundCombinedResults = true;
      }
    }

    const searchIdInput = parseSearchIdExact(rawQuery);

    if (isSearchEnabled('searchId') && searchIdInput) {
      const searchIdPrefixStrategy = resolveSearchIdPrefixStrategy(rawQuery, searchOptions);
      const prefixesToIterate =
        searchIdPrefixStrategy.primaryPrefixes?.length > 0
          ? searchIdPrefixStrategy.primaryPrefixes
          : searchIdPrefixStrategy.fallbackPrefixes || [];
      const [primarySearchIdPrefix] = prefixesToIterate;
      emitSearchLabel(
        primarySearchIdPrefix ? { [primarySearchIdPrefix]: searchIdInput } : { searchId: searchIdInput },
        { mode: 'searchId', stage: 'combined' },
      );

      // Один пошук на всі поля, а не пошук на кожне поле.
      //
      // Поки ключ індексу був `{поле}_{значення}`, інакше й не виходило: щоб
      // дізнатись, чи лежить набране в `instagram`, треба було прочитати саме
      // `instagram_…`. Звідси й був перебір — чотирнадцять окремих пошуків,
      // кожен зі своїм читанням, кешем і гідратацією, з яких влучав один.
      // Тепер ключ один на значення, а поле віддає сам запис — тож перебір
      // згорнувся в один запит, а підпис видачі дає `__searchIdFields`.
      // Порожній перелік полів — це «шукати в `searchId` не треба», а не
      // «шукати в усіх». Поки виклик був на кожне поле, порожній перелік сам
      // собою не давав жодного виклику; тепер виклик один, тож умову видно.
      const searchIdResult = prefixesToIterate.length
        ? await cachedSearch(
          { searchId: searchIdInput },
          {
            forceEqualToAllCards: false,
            searchIdPrefixes: prefixesToIterate,
            searchIdDetectedField: searchIdPrefixStrategy.detectedField || undefined,
            ...getTelegramPrefixMatchOptions(searchIdInput, prefixesToIterate),
            ...(searchOptions?.searchIdPrefixScan ? { searchIdPrefixScan: true } : {}),
          },
        )
        : null;
      if (isStaleRequest()) return { found: false, results: resultMap };

      if (searchIdResult && Object.keys(searchIdResult).length > 0) {
        foundCombinedResults = true;
        mergeSearchIdResultByMatchedField(resultMap, searchIdResult, {
          fallbackField: primarySearchIdPrefix,
          value: searchIdInput,
        });
      }
    }

    if (isSearchEnabled('searchKey')) {
      const searchKeyResult = await runSearchKeyBucketSearch(rawQuery, isStaleRequest, resultMap);
      if (isStaleRequest()) return { found: false, results: resultMap };
      if (searchKeyResult.found) {
        foundCombinedResults = true;
      }
    }

    if (isSearchEnabled('equalToAllCards')) {
      const equalToResult = await runEqualToAllCardsSearch(rawQuery, isStaleRequest, resultMap);
      if (isStaleRequest()) return { found: false, results: resultMap };
      if (equalToResult.found) {
        foundCombinedResults = true;
      }
    }

    return { found: foundCombinedResults, results: resultMap };
  };

  const searchInFlightRef = useRef(new Map());
  // Пошук за контактом адміна на `AddNewProfile` памʼятається в цій вкладці
  // (`liveLookupMemoMs`, `utils/liveSearchMemo`): повтор того самого списку id
  // не чекає на базу вдруге. Кеш запитів (localStorage) для таких пошуків
  // лишається вимкненим — див. `requiresLiveSearchIdLookup`.
  const buildLiveSearchMemoKey = (params, extraOptions) => {
    const ttlMs = Number(searchOptions?.liveLookupMemoMs) || 0;
    if (!(ttlMs > 0)) return null;
    const [key] = Object.entries(params || {})[0] || [];
    if (!requiresLiveSearchIdLookup(key)) return null;
    if (extraOptions?.limitedFields ?? searchOptions?.limitedFields) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    const viewerId = auth.currentUser?.uid;
    if (!viewerId) return null;
    const flightKey = buildSearchInFlightKey(params, {
      ...(searchOptions || {}),
      forceEqualToAllCards: false,
      ...extraOptions,
    }, false);
    return flightKey ? JSON.stringify([viewerId, flightKey]) : null;
  };

  const cachedSearch = async (params, extraOptions = {}) => {
    const memoKey = buildLiveSearchMemoKey(params, extraOptions);
    if (!memoKey) return searchWithQueryCache(params, extraOptions);
    const ttlMs = Number(searchOptions?.liveLookupMemoMs) || 0;
    const remembered = readLiveSearchMemo(memoKey, ttlMs);
    if (remembered.hit) {
      if (perfDebugEnabledRef.current) {
        console.debug('[SearchPerf][live-memo-hit]', { params, options: extraOptions });
      }
      return remembered.value;
    }
    const startedAtGeneration = liveSearchMemoGeneration();
    const res = await searchWithQueryCache(params, extraOptions);
    rememberLiveSearch(memoKey, res, startedAtGeneration);
    return res;
  };

  const searchWithQueryCache = async (params, extraOptions = {}) => {
    const [key, value] = Object.entries(params)[0] || [];
    // A limited search returns a projection of a record, not the record. It stays
    // out of the shared card cache entirely - reading from it could hand back a
    // full card the viewer isn't entitled to, and writing to it would replace real
    // cards with the handful of fields the projection carries.
    const limited = Boolean(extraOptions?.limitedFields ?? searchOptions?.limitedFields);
    const skipCache = requiresLiveSearchIdLookup(key) || limited;
    // Картка стрічки — теж проєкція, і писати її в кеш не можна з тієї самої
    // причини: `updateCard` зливає нове поверх старого, тож повне прізвище
    // назавжди стало б ініціалом. Читати з кеша при цьому вільно — там лежить
    // більше, ніж просить сторінка, а не менше.
    const skipCardCacheWrite = limited
      || Boolean(extraOptions?.cardsOnly ?? searchOptions?.cardsOnly);
    const cachedResult = skipCache
      ? { hit: false, negativeHit: false, cards: [], map: {} }
      : getFreshCachedSearchResult(key, value, extraOptions);
    if (cachedResult.negativeHit) {
      if (perfDebugEnabledRef.current) {
        console.debug('[SearchPerf][cache-negative-hit]', { params, options: extraOptions });
      }
      return {};
    }
    if (cachedResult.hit) {
      if (perfDebugEnabledRef.current) {
        console.debug('[SearchPerf][cache-hit]', { params, options: extraOptions, ids: cachedResult.ids });
      }
      const filteredCachedMap = filterSearchResultByParams(cachedResult.map, params, extraOptions);
      if (Object.keys(filteredCachedMap || {}).length === 0) {
        if (cachedResult.cacheKey) setIdsForQuery(cachedResult.cacheKey, []);
        return {};
      } else {
        const filteredCards = Object.values(filteredCachedMap);
        if (filteredCards.length !== cachedResult.cards.length && cachedResult.cacheKey) {
          setIdsForQuery(cachedResult.cacheKey, filteredCards.map(card => card.userId).filter(Boolean));
        }
        return formatCachedSearchResult({ ...cachedResult, cards: filteredCards, map: filteredCachedMap });
      }
    }

    const perfLabel = `[SearchPerf][searchFunc] ${JSON.stringify(params)}`;
    if (perfDebugEnabledRef.current) console.time(perfLabel);
    // Без мережі стрічка шукає лише серед збереженого на пристрої
    // (`utils/offlineCardSearch`), і її відповідь неповна: ні «нічого немає»,
    // ні знайдене не можна класти в кеш запитів — інакше після повернення
    // звʼязку той самий запит шість годин не доходив би до бази, а наявна
    // анкета лишалась би ненайденою.
    const offlineSearch = typeof navigator !== 'undefined' && navigator.onLine === false;
    const searchFuncOptions = {
      ...(searchOptions || {}),
      forceEqualToAllCards: false,
      ...extraOptions,
    };
    // Той самий запит, що вже летить до бази, не відкриваємо вдруге, а чекаємо.
    // Enter і таймер debounce (а за ними ще й blur) кличуть пошук з тим самим
    // текстом майже одночасно, і другий — як новіший — робив усю роботу
    // заново: пошук «Ольга» читав кожну з кількох сотень карток двічі
    // (1026 читань і 30 с замість половини, заміряно наживо 13.11).
    const inFlightKey = buildSearchInFlightKey(params, searchFuncOptions, offlineSearch);
    let pendingSearch = inFlightKey ? searchInFlightRef.current.get(inFlightKey) : null;
    if (!pendingSearch) {
      pendingSearch = Promise.resolve().then(() => searchFunc(params, searchFuncOptions));
      if (inFlightKey) {
        searchInFlightRef.current.set(inFlightKey, pendingSearch);
        const forget = () => {
          if (searchInFlightRef.current.get(inFlightKey) === pendingSearch) searchInFlightRef.current.delete(inFlightKey);
        };
        pendingSearch.then(forget, forget);
      }
    }
    const res = await pendingSearch;
    if (perfDebugEnabledRef.current) console.timeEnd(perfLabel);
    if (!res) {
      return res;
    }
    // Але й без мережі видача проходить той самий фільтр поля, що й зі
    // звʼязком: запит «telegram: x» не мусить віддавати картку, де `x` — нік
    // в Instagram (ревʼю #3395). Пропускаються лише записи в кеш.
    if (offlineSearch) {
      if (Object.keys(res).length === 0) return res;
      // Набране без розпізнаного поля йде як `name`, і пошук на пристрої
      // навмисно шукає його по всіх полях (місто, прізвище, ніки): перевірка
      // самим `card.name` викинула б саме те, заради чого він широкий.
      if (OFFLINE_BROAD_SEARCH_KEYS.has(key)) return res;
      const filteredOffline = filterSearchResultByParams(res, params, extraOptions);
      if (!filteredOffline || Object.keys(filteredOffline).length === 0) return Array.isArray(res) ? [] : {};
      return filteredOffline;
    }

    if (Object.keys(res).length === 0) {
      if (key && value && !skipCache) {
        const cacheKey = getSearchCacheKeyForParams(key, value, extraOptions);
        setIdsForQuery(cacheKey, [], { isNegativeHit: true });
      }
      return res;
    }

    const filteredRes = filterSearchResultByParams(res, params, extraOptions);
    if (!filteredRes || Object.keys(filteredRes).length === 0) {
      if (key && value && !skipCache) {
        const cacheKey = getSearchCacheKeyForParams(key, value, extraOptions);
        setIdsForQuery(cacheKey, [], { isNegativeHit: true });
      }
      return Array.isArray(res) ? [] : {};
    }

    const arr = Array.isArray(filteredRes)
      ? filteredRes
      : 'userId' in filteredRes
        ? [filteredRes]
        : Object.values(filteredRes);
    const updatedArr = skipCardCacheWrite ? arr : arr.map(u => (
      u.__profileMutationOperation === 'create' ? u : updateCard(u.userId, u)
    ));

    // Id запиту пишуться лише разом із картками: інакше наступний той самий
    // запит узяв би з кеша рівно ту їх частину, яка потрапила туди іншим
    // шляхом, і мовчки віддав би менше, ніж знайшов.
    if (key && value && !skipCache && !skipCardCacheWrite && !arr.some(u => u.__profileMutationOperation === 'create')) {
      const cacheKey = getSearchCacheKeyForParams(key, value, extraOptions);
      setIdsForQuery(cacheKey, updatedArr.map(u => u.userId));
    }

    if (Array.isArray(filteredRes)) return updatedArr;
    if ('userId' in filteredRes) return updatedArr[0];
    return updatedArr.reduce((acc, card) => {
      acc[card.userId] = card;
      return acc;
    }, {});
  };

  const processUserSearch = async (platform, parseFunction, inputData, options = {}) => {
    const trimmedInput = inputData.trim();
    const id = parseFunction(trimmedInput);
    const {
      allowFallback = true,
      allowUkTrigger = false,
      continueOnMiss = false,
      deferNotFoundOnMiss = false,
      requestId = null,
    } = options;

    if (!id && platform === 'telegram' && allowUkTrigger) {
      const ukTrigger = parseUkTriggerQuery(trimmedInput);
      if (ukTrigger?.searchPair?.telegram) {
        const normalizedTelegram = ukTrigger.searchPair.telegram;
        const searchCandidates = [normalizedTelegram];
        const ukTriggerResultMap = {};
        if (ukTrigger.handle) {
          searchCandidates.push(ukTrigger.handle);
        }

        for (const [index, candidate] of searchCandidates.entries()) {
          const telegramValue = candidate?.trim();
          if (!telegramValue) continue;

          if (index === 0) {
            emitSearchLabel({ telegram: telegramValue }, {
              mode: 'telegram',
              stage: 'uk-trigger',
              candidateIndex: index,
            });
          }

          applyState({}, requestId);
          applyUsers({}, requestId);

          const res = await cachedSearch(
            { telegram: telegramValue },
            { allowTelegramPrefixMatches: true },
          );
          if (res && Object.keys(res).length > 0) {
            mergeSearchResultMap(ukTriggerResultMap, res, {
              mode: 'telegram',
              stage: 'uk-trigger',
              key: 'telegram',
              value: telegramValue,
              candidateIndex: index,
            });
            notifySearchResult(
              { telegram: telegramValue },
              res,
              { preferredKeys: ['telegram'] },
            );
          }
        }

        if (Object.keys(ukTriggerResultMap).length > 0) {
          applyUserNotFound(false, requestId);
          applyState({}, requestId);
          applyUsers(ukTriggerResultMap, requestId);
          return true;
        }

        applyUserNotFound(true, requestId);
        return true;
      }
    }

    if (id) {
      if (platform === 'userId') {
        const cachedCardByUserId = getCard(id);
        if (cachedCardByUserId) {
          const userIdCacheKey = getCacheKey(
            'search',
            normalizeQueryKey(`userId=${id}`),
          );
          setIdsForQuery(userIdCacheKey, [id]);
          applyUserNotFound(false, requestId);
          emitSearchLabel({ userId: id }, {
            mode: platform,
            stage: 'local-card-cache',
          });
          notifySearchResult({ userId: id }, cachedCardByUserId, {
            preferredKeys: ['userId'],
          });
          applyState(cachedCardByUserId, requestId);
          return true;
        }
      }

      const searchIdPrefixStrategy =
        platform === 'searchId'
          ? resolveSearchIdPrefixStrategy(trimmedInput, searchOptions)
          : null;
      const primarySearchIdPrefixes = searchIdPrefixStrategy?.primaryPrefixes;
      const fallbackSearchIdPrefixes = searchIdPrefixStrategy?.fallbackPrefixes || [];
      const scopedSearchIdPrefixes =
        platform !== 'searchId' && SEARCH_ID_SCOPED_PLATFORMS.has(platform)
          ? [platform]
          : undefined;
      const scopedCacheOptions = scopedSearchIdPrefixes ? { searchIdPrefixes: scopedSearchIdPrefixes } : {};
      const hasCache = loadCachedResult(platform, id, requestId, scopedCacheOptions);
      const freshCache = hasCache && isCacheFresh(platform, id, scopedCacheOptions);
      const result = { [platform]: id };
      emitSearchLabel(result, { mode: platform, stage: 'initial' });
      if (freshCache) {
        notifySearchResult(result, null, { preferredKeys: [platform] });
        return true;
      }
      if (!hasCache) {
        applyState({}, requestId);
        applyUsers({}, requestId);
      }
      let finalRes = null;
      if (platform === 'searchId') {
        const prefixesToIterate = primarySearchIdPrefixes || fallbackSearchIdPrefixes;
        const [detectedSearchIdField] = prefixesToIterate;
        const aggregatedResults = {};

        // Один запит на всі поля: ключ індексу — саме значення, а поле віддає
        // сам запис. Перебір префіксів тут давав по пошуку на поле. Порожній
        // перелік лишається відмовою від пошуку, а не дозволом на всі поля.
        const searchIdResult = prefixesToIterate.length
          ? await cachedSearch(result, {
            forceEqualToAllCards: false,
            searchIdPrefixes: prefixesToIterate,
            searchIdDetectedField: searchIdPrefixStrategy?.detectedField || undefined,
            ...getTelegramPrefixMatchOptions(id, prefixesToIterate),
          })
          : null;

        mergeSearchIdResultByMatchedField(aggregatedResults, searchIdResult, {
          fallbackField: detectedSearchIdField,
          value: id,
        });

        if (Object.keys(aggregatedResults).length > 0) {
          applyUserNotFound(false, requestId);
          applyState({}, requestId);
          applyUsers({ ...aggregatedResults }, requestId);
        }

        finalRes = Object.keys(aggregatedResults).length > 0 ? aggregatedResults : null;
      } else {
        finalRes = await cachedSearch(result, {
          ...(scopedSearchIdPrefixes ? { searchIdPrefixes: scopedSearchIdPrefixes } : {}),
          forceEqualToAllCards: false,
        });
      }

      if (!finalRes || Object.keys(finalRes).length === 0) {
        if (platform === 'other' && allowFallback) {
          for (const fallbackKey of OTHER_SEARCH_FALLBACK_KEYS) {
            if (fallbackKey === 'other') continue;
            const fallbackParams = { [fallbackKey]: id };
            const fallbackHasCache = loadCachedResult(fallbackKey, id, requestId);
            const fallbackFreshCache = fallbackHasCache && isCacheFresh(fallbackKey, id);

            if (fallbackFreshCache) {
              emitSearchLabel(fallbackParams, {
                mode: platform,
                stage: 'fallback',
                fallbackKey,
                source: 'other-fallback',
              });
              notifySearchResult(fallbackParams, null, {
                preferredKeys: [fallbackKey],
              });
              return true;
            }

            const fallbackRes = await cachedSearch(fallbackParams);
            if (!fallbackRes || Object.keys(fallbackRes).length === 0) {
              continue;
            }

            emitSearchLabel(fallbackParams, {
              mode: platform,
              stage: 'fallback',
              fallbackKey,
              source: 'other-fallback',
            });
            notifySearchResult(fallbackParams, fallbackRes, {
              preferredKeys: [fallbackKey],
            });
            applyUserNotFound(false, requestId);
            if ('userId' in fallbackRes) {
              applyState(fallbackRes, requestId);
            } else {
              applyUsers(fallbackRes, requestId);
            }
            return true;
          }

          // Якщо нічого не знайдено — для add профілю лишаємо найпріоритетніший ключ userId.
          emitSearchLabel({ userId: id }, {
            mode: platform,
            stage: 'fallback',
            source: 'other-fallback-default',
          });
        }
        if (!deferNotFoundOnMiss) {
          applyUserNotFound(true, requestId);
        }
        return !continueOnMiss;
      } else {
        applyUserNotFound(false, requestId);
        notifySearchResult(result, finalRes, { preferredKeys: [platform] });
        if ('userId' in finalRes) {
          applyState(finalRes, requestId);
        } else {
          applyUsers(finalRes, requestId);
        }
        return true;
      }
    }
    return false;
  };

  const executeWriteData = async (query = search, options = {}) => {
    const {
      requestId: inheritedRequestId = null,
      suppressHistory = false,
      suppressSearchExecuted = false,
      // Пошук на паузі в наборі тексту — це ще не запит: поки людина друкує,
      // кожна пауза прогоняє власний прогін ("Arma", "Arman", "Armand"), і
      // запамʼятовувати їх усі — значить забити історію початками одного слова.
      // Завершеним вважається лише пошук по Enter, по виході з поля або з
      // підказки історії.
      committed = false,
    } = options;
    const requestId = inheritedRequestId ?? ++activeSearchRequestRef.current;
    const isStaleRequest = () => activeSearchRequestRef.current !== searchRequestBase(requestId);

    if (inheritedRequestId === null && repeatedSearchCollectorRef.current?.requestId !== requestId) {
      repeatedSearchCollectorRef.current = null;
    }

    applyUserNotFound(false, requestId);
    const rawQuery = typeof query === 'string' ? query : '';
    const trimmed = rawQuery.trim();

    const jsonProfiles = allowJsonProfileList ? parseJsonProfileList(trimmed) : [];
    if (jsonProfiles.length > 0) {
      // Enter і blur, що за ним іде, кличуть пошук з тим самим текстом; список
      // на кілька десятків анкет — це десятки запитів, двічі їх не робимо.
      if (lastJsonQueryRef.current === trimmed) return;
      lastJsonQueryRef.current = trimmed;
      // В історію пошуку й у `searchQueries` файл не пишемо: це не запит, а
      // вміст, і з бази його ніхто читати не мав би.
      const collector = {
        requestId,
        results: {},
        orderedItems: [],
        currentResults: {},
        currentValue: null,
        states: {},
        users: {},
        lastState: undefined,
        lastUsers: undefined,
        lastUserNotFound: false,
        searchContexts: {},
      };
      repeatedSearchCollectorRef.current = collector;
      try {
        for (const { key, profile } of jsonProfiles) {
          addRepeatedSearchItem(collector, `json_${key}`, buildJsonStateCard(key, profile));
          const values = buildJsonProfileSearchValues(profile);
          const found = {};
          for (const value of values) {
            collector.currentValue = value;
            collector.currentResults = {};
            await executeWriteData(value, { requestId, suppressHistory: true, suppressSearchExecuted: true });
            if (isStaleRequest()) return;
            Object.entries(collector.currentResults).forEach(([id, item]) => {
              if (!item || item._notFound) return;
              found[id] = item;
            });
          }
          const foundEntries = Object.entries(found);
          if (foundEntries.length > 0) {
            foundEntries.forEach(([id, item]) => {
              addRepeatedSearchItem(collector, id, { ...item, _jsonGroup: key });
            });
          } else if (values.length > 0) {
            const [firstValue] = values;
            addRepeatedSearchItem(collector, `new_json_${key}`, {
              ...buildRepeatedNotFoundItem(firstValue, buildRepeatedSearchContext(firstValue)),
              // Екран показує лише елементи з `userId`, тож без нього плитка
              // «не знайдено» зникала з рамки.
              userId: `new_json_${key}`,
              _jsonGroup: key,
            });
          }
        }
      } finally {
        if (repeatedSearchCollectorRef.current?.requestId === requestId) {
          repeatedSearchCollectorRef.current = null;
        }
      }
      if (isStaleRequest()) return;
      const orderedResults = collector.orderedItems.reduce((acc, { key, item }) => {
        acc[key] = item;
        return acc;
      }, {});
      setUserNotFound && setUserNotFound(false);
      setState && setState({});
      setUsers && setUsers(orderedResults);
      return;
    }
    lastJsonQueryRef.current = null;

    if (onSearchExecuted && !suppressSearchExecuted && lastNotifiedSearchRef.current !== trimmed) {
      // Enter and the blur it triggers both call writeData() with the same
      // unchanged value - only notify once per value.
      lastNotifiedSearchRef.current = trimmed;
      onSearchExecuted(trimmed);
    }

    if (committed && !suppressSearchExecuted && lastCommittedSearchRef.current !== trimmed) {
      lastCommittedSearchRef.current = trimmed;
      if (onSearchCommitted) onSearchCommitted(trimmed);
    }

    if (trimmed && !trimmed.startsWith('!') && !suppressHistory && committed) {
      addToHistory(trimmed);
    }

    // Перехоплене екраном — після історії (запит лишається в підказках і в
    // `searchQueries`), але до будь-якого читання: жодного запиту до бази й
    // жодного запису в кеш видачі, інакше негативний кеш на шість годин
    // заборонив би потім той самий текст шукати як імʼя.
    if (trimmed && interceptQuery && interceptQuery(trimmed)) {
      setUserNotFound && setUserNotFound(false);
      setState && setState({});
      setUsers && setUsers({});
      return;
    }
    if (trimmed && trimmed.startsWith('!')) {
      const term = trimmed.slice(1).trim();
      const filtersKey = normalizeQueryKey(
        `${filterForload || 'all'}:${serializeQueryFilters(filters)}`,
      );
      const cacheKey = `allUsers:${filtersKey}`;
      const queries = loadQueries();
      const entry = queries[cacheKey];
      const timestampSource =
        typeof entry?.cachedAt === 'number' && Number.isFinite(entry.cachedAt)
          ? entry.cachedAt
          : Number(entry?.cachedAt ?? entry?.lastAction ?? 0);
      const isFreshEntry =
        Boolean(entry) && Number.isFinite(timestampSource) && timestampSource > 0 && Date.now() - timestampSource < TTL_MS;
      if (entry && !isFreshEntry) {
        delete queries[cacheKey];
        saveQueries(queries);
      }
      // `!запит` шукає в тому, що пристрій уже має. Раніше він спершу качав
      // усю legacy-колекцію в браузер і шукав у ній — веб із `users` не читає,
      // та й ціна була невідповідна: ціла колекція заради пошуку по кешу.
      // Без неї режим лишається тим, чим його й називали, — локальним.
      const ids = isFreshEntry ? getIdsByQuery(cacheKey) : [];
      const results = searchCachedCards(term, ids);
      if (Object.keys(results).length === 0) {
        applyState({}, requestId);
        applyUsers({}, requestId);
        applyUserNotFound(true, requestId);
      } else {
        applyState({}, requestId);
        applyUsers(results, requestId);
        const searchKey = getCacheKey(
          'search',
          normalizeQueryKey(`${term}:${filtersKey}`),
        );
        setIdsForQuery(searchKey, Object.keys(results));
      }
      return;
    }
    const selectedAdvancedSearchModes = getSelectedAdvancedSearchModes(searchOptions, isSearchEnabled);
    const shouldUseSelectedAdvancedSearchModes = selectedAdvancedSearchModes.length > 0;

    const repeatedValues = parseGroupedSearchValues(trimmed);
    if (repeatedValues.length > 0) {
      const repeatedPerfLabel = `[SearchPerf][repeat][total] ${trimmed}`;
      if (perfDebugEnabledRef.current) console.time(repeatedPerfLabel);
      const collector = {
        requestId,
        results: {},
        orderedItems: [],
        currentResults: {},
        currentValue: null,
        states: {},
        users: {},
        lastState: undefined,
        lastUsers: undefined,
        lastUserNotFound: false,
        searchContexts: {},
      };
      repeatedSearchCollectorRef.current = collector;

      try {
        // Значення шукаються паралельно (доти — строго одне за одним, і
        // список з дюжини id чекав дюжину відповідей бази поспіль). Кожен
        // прогін пише у свій кошик (`slotResults`), а видача складається
        // потім у порядку списку.
        collector.slotResults = repeatedValues.map(() => ({}));
        repeatedValues.forEach((value, index) => {
          collector.searchContexts[index] = buildRepeatedSearchContext(value);
        });
        let nextIndex = 0;
        let failure = null;
        // Збій одного значення зупиняє решту: нових прогонів не починаємо, а
        // ті, що вже летять, дописують у свій кошик, поки кошики ще стоять.
        // Інакше `Promise.all` зняв би їх одразу, і запізнілі відповіді
        // лягали б на екран поштучно поверх повідомлення про помилку.
        const runNext = async () => {
          while (!failure && nextIndex < repeatedValues.length && !isStaleRequest()) {
            const index = nextIndex;
            nextIndex += 1;
            try {
              // eslint-disable-next-line no-await-in-loop
              await executeWriteData(repeatedValues[index], {
                requestId: { base: requestId, slot: index },
                suppressHistory: true,
                suppressSearchExecuted: true,
              });
            } catch (error) {
              failure = failure || error;
            }
          }
        };
        await Promise.all(Array.from(
          { length: Math.min(REPEATED_SEARCH_CONCURRENCY, repeatedValues.length) },
          runNext,
        ));
        if (failure) throw failure;
        if (isStaleRequest()) return;

        repeatedValues.forEach((value, index) => {
          collector.currentResults = collector.slotResults[index];
          flushRepeatedSearchValue(collector, value, index);
        });
      } finally {
        if (repeatedSearchCollectorRef.current?.requestId === requestId) {
          repeatedSearchCollectorRef.current = null;
        }
        if (perfDebugEnabledRef.current) console.timeEnd(repeatedPerfLabel);
      }

      if (isStaleRequest()) return;

      const orderedResults = collector.orderedItems.reduce((acc, { key, item }) => {
        acc[key] = item;
        return acc;
      }, {});

      setUserNotFound && setUserNotFound(false);
      setState && setState({});
      setUsers && setUsers(orderedResults);
      return;
    }

    if (shouldUseSelectedAdvancedSearchModes) {
      const combinedResults = {};
      const combinedResult = await runCombinedSearchForQuery(rawQuery, isStaleRequest, combinedResults);
      if (isStaleRequest()) return;

      if (combinedResult.found) {
        applyUserNotFound(false, requestId);
        applyState({}, requestId);
        applyUsers({ ...combinedResults }, requestId);
      } else {
        applyState({}, requestId);
        applyUsers({}, requestId);
        applyUserNotFound(true, requestId);
      }
      return;
    }

    const looksLikeExactUserId = Boolean(parseUserId(rawQuery));
    if (
      looksLikeExactUserId &&
      isSearchEnabled('userId') &&
      await processUserSearch('userId', parseUserId, rawQuery, {
        continueOnMiss: true,
        requestId,
      })
    ) return;

    if (
      !looksLikeExactUserId &&
      isSearchEnabled('userId') &&
      await processUserSearch('userId', parseUserId, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('facebook') &&
      await processUserSearch('facebook', parseFacebookId, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('instagram') &&
      await processUserSearch('instagram', parseInstagramId, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('ameblo') &&
      await processUserSearch('ameblo', parseAmebloId, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('telegram') &&
      await processUserSearch('telegram', parseTelegramId, rawQuery, {
        allowUkTrigger: true,
        requestId,
      })
    ) return;
    if (
      isSearchEnabled('email') &&
      await processUserSearch('email', parseEmail, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('tiktok') &&
      await processUserSearch('tiktok', parseTikTokLink, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('phone') &&
      await processUserSearch('phone', parsePhoneNumber, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('vk') &&
      await processUserSearch('vk', parseVk, rawQuery, { requestId })
    ) return;
    if (
      isSearchEnabled('other') &&
      await processUserSearch('other', parseOtherContact, rawQuery, {
        allowFallback: Boolean(searchOptions?.autoOtherFallback),
        requestId,
      })
    ) return;

    if (!isSearchEnabled('name')) {
      applyUserNotFound(true, requestId);
      applyState({}, requestId);
      applyUsers({}, requestId);
      return;
    }

    const nameTrim = rawQuery.trim();
    const hasCache = loadCachedResult('name', nameTrim, requestId);
    const freshCache = hasCache && isCacheFresh('name', nameTrim);
    emitSearchLabel({ name: nameTrim }, { mode: 'name', stage: 'default' });
    if (freshCache) {
      notifySearchResult({ name: nameTrim }, null, { preferredKeys: ['name'] });
      return;
    }
    if (!hasCache) {
      applyState({}, requestId);
      applyUsers({}, requestId);
    }

    const res = await cachedSearch({ name: nameTrim });
    if (isStaleRequest()) return;
    if (!res || Object.keys(res).length === 0) {
      applyUserNotFound(true, requestId);
    } else {
      applyUserNotFound(false, requestId);
      const searchValueForNotification =
        (res && typeof res === 'object' && res.name) || nameTrim;
      notifySearchResult(
        { name: searchValueForNotification },
        res,
        { preferredKeys: ['name'] },
      );
      if ('userId' in res) {
        applyState(res, requestId);
      } else {
        applyUsers(res, requestId);
      }
    }
  };

  const writeData = async (query = search, options = {}) => {
    // Enter (чи вибір з історії) — уже пошук цього тексту: таймер debounce,
    // що ще чекає на нього, мусить знати, інакше за мить запустить той самий
    // запит удруге.
    if (options.committed && typeof query === 'string') lastDebouncedQueryRef.current = query;
    const requestId = options.requestId ?? ++activeSearchRequestRef.current;
    try {
      return await executeWriteData(query, { ...options, requestId });
    } catch (error) {
      if (activeSearchRequestRef.current !== requestId) return undefined;
      applyUserNotFound(false, requestId);
      applyState({}, requestId);
      applyUsers({}, requestId);
      onSearchError && onSearchError(error);
      return undefined;
    } finally {
      if (activeSearchRequestRef.current === requestId && onSearchSettled) {
        onSearchSettled(query);
      }
    }
  };

  // With debounceMs set, the search runs on its own a beat after typing stops -
  // the caller doesn't have to press Enter or blur the field for the screen to
  // switch from the feed to results.
  const writeDataRef = useRef(writeData);
  writeDataRef.current = writeData;
  const lastDebouncedQueryRef = useRef(search);
  useEffect(() => {
    if (!debounceMs) return undefined;
    if (lastDebouncedQueryRef.current === search) return undefined;
    // Порожній рядок — не запит. Стрічку на нього повертає сам екран, а
    // «пошук» порожнього віддавав порожню видачу, і та перемикала екран назад
    // у режим пошуку: стрічка вантажилась удруге, а після «Показати анкети»
    // з картки міста не верталась зовсім. Запамʼятати його треба все одно —
    // інакше той самий запит, набраний знову, вже не шукався б.
    if (!String(search || '').trim()) {
      lastDebouncedQueryRef.current = search;
      return undefined;
    }
    const timer = setTimeout(() => {
      // Enter, натиснутий поки таймер чекав, уже шукав цей текст: перевірка
      // мусить стояти й тут, а не лише на старті таймера, інакше пошук ішов
      // удруге, щойно перший закінчився (донорка платила за видачу двічі).
      if (lastDebouncedQueryRef.current === search) return;
      lastDebouncedQueryRef.current = search;
      void writeDataRef.current(search);
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [debounceMs, search]);

  return (
    <InputDiv style={wrapperStyle}>
      {leftIcon && <span style={{ marginRight: '5px' }}>{leftIcon}</span>}
      <InputFieldContainer value={search}>
        <InputField
          ref={textareaRef}
          rows={1}
          placeholder={placeholder}
          aria-label={inputAriaLabel}
          value={search || ''}
          onChange={e => {
            ensureBackendQueries();
            setSearch(e.target.value);
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              writeData(search, { committed: true });
            }
          }}
          onFocus={() => {
            ensureBackendQueries();
            setShowHistory(true);
          }}
          onBlur={() => {
            setTimeout(() => setShowHistory(false), 100);
            writeData(search, { committed: true });
          }}
        />
        {search && (
          <ClearButton
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              activeSearchRequestRef.current += 1;
              repeatedSearchCollectorRef.current = null;
              setSearch('');
              applyUserNotFound(false);
              onClear && onClear();
            }}
          >
            &times;
          </ClearButton>
        )}
      </InputFieldContainer>
      {allowJsonProfileList && (
        <>
          {!jsonUploadInputId && (
            <JsonUploadButton
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => jsonFileInputRef.current?.click()}
            >
              Завантажити JSON
            </JsonUploadButton>
          )}
          <input
            ref={jsonFileInputRef}
            id={jsonUploadInputId}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const text = (await file.text()).trim();
              setSearch(text);
              writeData(text, { committed: true });
            }}
          />
        </>
      )}
      {/* Набране веде до підказок, порожнє поле — до останніх запитів. Це
          один і той самий список і те саме джерело; різниця лише в тому, що
          підказка вже знає, з чого починається потрібний рядок. Хрестик стоїть
          тільки біля локального ряду: у базі історія — це журнал, і знімати з
          нього рядки дотиком до підказки не можна. */}
      {showHistory && search.trim() && suggestions.length > 0 && (
        <HistoryList>
          {suggestions.map(item => (
            <HistoryItem
              key={`suggestion-${item}`}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                if (!item.startsWith('!')) setSearch(item);
                setShowHistory(false);
                writeData(item, { committed: true });
              }}
            >
              <span>{item}</span>
              {history.includes(item) && (
                <HistoryRemove onClick={e => removeFromHistory(item, e)}>
                  &times;
                </HistoryRemove>
              )}
            </HistoryItem>
          ))}
        </HistoryList>
      )}
      {showHistory && !search.trim() && history.length > 0 && (
        <HistoryList>
          {history.map(item => (
            <HistoryItem
              key={item}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                if (!item.startsWith('!')) setSearch(item);
                setShowHistory(false);
                writeData(item, { committed: true });
              }}
            >
              <span>{item}</span>
              <HistoryRemove onClick={e => removeFromHistory(item, e)}>
                &times;
              </HistoryRemove>
            </HistoryItem>
          ))}
        </HistoryList>
      )}
    </InputDiv>
  );
};

export default SearchBar;
