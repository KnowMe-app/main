import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { FiChevronDown, FiPlus } from 'react-icons/fi';
import {
  MAX_PROGRAMS,
  MAX_CUSTOM_REQUIREMENTS,
  MAX_PROGRAM_STEPS,
  PROGRAM_STEP_MAX_LENGTH,
  PROGRAM_STEP_DURATION_MAX_LENGTH,
  CUSTOM_REQUIREMENT_MAX_LENGTH,
  MAX_CUSTOM_COVERAGE,
  CUSTOM_COVERAGE_MAX_LENGTH,
  PROGRAM_COVERAGE_MODES,
  PROGRAM_COVERAGE_OPTIONS,
  PROGRAM_COVERAGE_PER,
  PROGRAM_SUPPORT_COVERAGE,
  PROGRAM_CSECTION_OPTIONS,
  PROGRAM_EMBRYO_OPTIONS,
  PROGRAM_SPOUSE_CONSENT_OPTIONS,
  MAX_UNPRICED_PAYMENTS,
  UNPRICED_PAYMENT_MAX_LENGTH,
  isMeaningfulPaymentLabel,
  RECOVERY_MONTHS_LIMITS,
  PROGRAM_FAMILY_OPTIONS,
  PROGRAM_KIDS_OPTIONS,
  PROGRAM_MARITAL_OPTIONS,
  MAX_MONTHLY_MONTHS,
  DEFAULT_MONTHLY_MONTHS,
  PROGRAM_OFFER_LABELS,
  PROGRAM_REQUIREMENT_LABELS,
  PROGRAM_RH_OPTIONS,
  PROGRAM_BLOOD_GROUPS,
  PROGRAM_NOTE_MAX_LENGTH,
  REGIONS_EXCLUDED_MAX_LENGTH,
  listExcludedOblasts,
  PROGRAM_TOTAL_FIELD,
  PROGRAM_TYPES,
  PARENT_SEEKING_OPTIONS,
  MAIN_PAYMENT_LABEL,
  createEmptyProgram,
  describeProgramRequirements,
  isGuaranteedPayment,
  isPaymentTermForProgramType,
  formatProgramPlace,
  isProgramPresentable,
  listCoverageOptions,
  listExtraPaymentFields,
  listPrograms,
  normalizeProgram,
  programBreakdown,
  programHeadlinePay,
  programsToRecord,
} from '../../utils/donorPrograms';
import { DEFAULT_PROGRAM_CURRENCY, formatProgramMoney } from '../../utils/programCurrency';
import { uiText } from '../../utils/uiTranslations';
import { PARENT_DONOR_WISH_FIELDS, isWishSelected, listWishChoices, toggleWish } from '../../utils/parentWishes';
import { getOptionLabel } from '../formFields';
import { AutoGrowTextarea } from '../AutoGrowTextarea';
import { MoneyInput } from './MoneyInput';
import { ProgramCurrencySwitch, ProgramPreview, describeProgramOffer, revealCss } from './ProgramsView';
import ProgramActionsMenu from './ProgramActionsMenu';

/*
 * Програми агенції чи клініки в «Моєму профілі».
 *
 * Форма — чотири розділи, кожен згортається сам по собі й згорнутим каже,
 * що в ньому вже є («3 виплати · 2 доплати за умовою»): основне, виплати,
 * вимоги до кандидатки, «Додатково» (покриття, своє, переїзд).
 * Розділу «Як виглядає в картці» (вибір ознак) і етапів з місцями більше
 * немає — прибрано на прохання власниці продукту: ознаки картка бере типові
 * (`defaultProgramHighlightKeys`), а етапи пишуть в описі програми.
 * Досі все стояло одним полотном на чотири екрани телефона: вимоги з
 * «⋯» біля кожної, по кілька порожніх «Інша виплата» поспіль, підпис
 * ліворуч і поле на 64 px праворуч, де не вміщалась ні назва виплати, ні
 * приклад. Тепер:
 *
 * - підпис **над** полем, поле на всю ширину; сума з валютою й вік «від —
 *   до» лишаються парою в одному рядку;
 * - головна сума й доплати — окремі блоки: назва, сума і «+ Деталі: коли й
 *   за яких умов» — той самий підпис у кожного блока; «Прибрати доплату»
 *   прибирає саме цей блок;
 * - необовʼязкове додається на прохання, і порожньої «Інша доплата» ніколи
 *   не стоїть двох: кнопка зʼявляється знову, щойно попередній рядок
 *   заповнено;
 * - вимога — саме значення: рівнів («бажано», «індивідуально») і пояснень
 *   до кожної немає, сказати своє агенція може власною вимогою;
 * - текстові поля ростуть під текст (`AutoGrowTextarea`): `<input>` показував
 *   довгий текст шматком, і правити його на телефоні не виходило;
 * - відкрита виплата закривається кнопкою «OK»: вона записує набране (як
 *   blur) і згортає виплату — пальцем у порожнє місце не завжди влучиш, і
 *   ненароком відкривалась сусідня виплата.
 *
 * Основна виплата одна, без вибору «що означає головна сума» (за цикл,
 * фінальна, загальна, мінімум + «до …») і без пояснень під кожним
 * заголовком — прибрано на прохання власниці продукту. Кожна виплата понад
 * основну має одну позначку — «Гарантована» (`isGuaranteedPayment`):
 * гарантовані йдуть у суму програми, решта стоять у картці перемикачами.
 * Сума програми — основна плюс гарантовані, у заголовку групи «Входить у
 * суму»; додаткові — групою «Може додатися», тими самими словами, що в картці.
 *
 * Один рівень контурів (01.01.2027, погоджено з власницею продукту за макетом):
 * програма, розділи й рядки розділені лініями, відкритий один розділ і один
 * рядок у ньому, заповнене стоїть рядком «назва — значення».
 *
 * Поруч із формою — та сама картка, яку побачить донорка: на широкому
 * екрані колонкою праворуч, на телефоні — вкладкою «Перегляд». Позиція
 * прокрутки на кожній вкладці своя й переживає перемикання.
 *
 * Зберігається все саме, без кнопки: зміна лягає в базу за мить після
 * останнього дотику (`SAVE_DELAY_MS`) і ще раз — коли редактор закривають;
 * стан запису стоїть у рядку вкладок відкритої програми.
 *
 * Назви інших доплат підказує словник (`suggestions`): те, що вже написали
 * інші агенції (`multiData/programTerms`), — пігулками під полем назви і
 * лише ті, що стосуються типу програми (`isPaymentTermForProgramType`).
 */

const SAVE_DELAY_MS = 700;


const ACCENT = 'var(--km-accent, #C9600F)';
const BORDER = 'var(--km-border, #E8E8E2)';
const MUTED = 'var(--km-muted, #62665F)';
const TEXT = 'var(--km-text, #1A1A1A)';
const CARD = 'var(--km-card, #fff)';
const FILL = 'var(--km-fill, #F0EDE8)';
const WARN = 'var(--km-fact-caesarean, #946B00)';
const DANGER = '#C8483E';
const FOCUS_RING = `0 0 0 3px var(--km-accent-ring, color-mix(in srgb, ${ACCENT} 22%, transparent))`;
// Висоту липкої панелі прогресу «Мого профілю» сторінка кладе в цю змінну:
// липкий перегляд і прокрутка до розділу стають під неї, а не за неї.
const STICKY_OFFSET = 'var(--km-sticky-offset, 0px)';

// Спільний вигляд полів: та сама висота, заливка без рамки (як решта полів
// «Мого профілю»), фокус і вимкнений стан на
// текстовому полі, списку й числі.
const controlCss = `
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 42px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: ${FILL};
  color: ${TEXT};
  font: inherit;
  font-size: 15px;

  &::placeholder { color: color-mix(in srgb, ${MUTED} 75%, transparent); }
  &:focus { outline: none; border-color: ${ACCENT}; box-shadow: ${FOCUS_RING}; }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
`;

// Сума й список на широкому екрані не тягнуться на всю колонку: число
// праворуч у полі завширшки 800 px губилось від свого підпису.
const narrowCss = `
  @media (min-width: 480px) { .narrow { max-width: 320px; } }
`;

const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  padding: 0;
`;

const SaveState = styled.span`
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
  color: ${({ $state }) => ($state === 'failed' ? DANGER : $state === 'saved' ? 'var(--km-success, #2E9B55)' : MUTED)};
`;

// Програма — без власної рамки: вона вже стоїть у картці розділу, а рамка
// програми, розділу й виплати разом давали чотири контури один в одному й
// забирали в полів ширину. Сусідні програми ділить лінія.
const ProgramBox = styled.div`
  /* Прокрутка до програми (нова, згорнута) не ховає її шапку під липку панель. */
  scroll-margin-top: calc(${STICKY_OFFSET} + 4px);

  & + & { border-top: 1px solid ${BORDER}; }
`;

// Підтвердження видалення — окремим рядком під шапкою, з питанням словами.
// Дві кнопки «Видалити» й «Ні» в самій шапці стискали назву програми до
// «Шукаємо сурогатну …», а «Ні» без питання поруч не казало, на що це відповідь.
const ConfirmRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 10px 14px;
  margin-bottom: 14px;
  border-radius: 10px;
  background: color-mix(in srgb, ${DANGER} 6%, transparent);
  font-size: 13.5px;
  font-weight: 600;
  color: ${TEXT};

  > span { flex: 1 1 100%; }
`;

// Внизу відкритої програми: форма довга, і згорнути її інакше можна було
// лише прокрутивши назад до назви. Кнопки «зберегти» тут немає й не треба —
// записує автозбереження, — тож закінчення роботи з програмою названо
// згортанням.
const ProgramFooter = styled.div`
  display: flex;
  justify-content: center;
  padding: 4px 0 16px;
`;

const CollapseButton = styled.button`
  min-height: 44px;
  width: 100%;
  padding: 0 18px;
  border: 0;
  border-radius: 10px;
  background: ${FILL};
  color: ${TEXT};
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;

  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

const ProgramHead = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 12px 0;
`;

const HeadText = styled.button`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  b { font-size: 16px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
  em { font-style: normal; color: ${MUTED}; overflow-wrap: anywhere; }
  > span { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 10px; font-size: 13.5px; line-height: 1.35; }
  strong { color: ${TEXT}; font-weight: 600; font-variant-numeric: tabular-nums; }
  &:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; border-radius: 6px; }
`;

const STATUS_TONES = Object.freeze({
  ready: 'var(--km-success-text, #247645)',
  warn: WARN,
  hidden: MUTED,
});

// Стан — словами в рядку під назвою, поруч із місцем і сумою. Праворуч від
// назви він різав її на телефоні до «Шукаємо сурогат…», і дві програми агенції
// не різнились.
const Status = styled.span`
  font-weight: 600;
  white-space: nowrap;
  color: ${({ $tone }) => STATUS_TONES[$tone]};
`;

const Problem = styled.span`
  font-weight: 600;
  color: ${WARN};
`;

// Стрілка заголовка розділу (`CollapsibleSection`) — там вона частина кнопки.
const Chevron = styled(FiChevronDown).attrs({ size: 18, 'aria-hidden': true })`
  flex: 0 0 auto;
  color: ${MUTED};
  transition: transform 0.15s ease;
  transform: rotate(${({ $open }) => ($open ? '180deg' : '0deg')});

  @media (prefers-reduced-motion: reduce) { transition: none; }
`;

const SmallButton = styled.button`
  flex: 0 0 auto;
  min-height: 34px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1px solid ${({ $danger }) => ($danger ? `color-mix(in srgb, ${DANGER} 45%, transparent)` : BORDER)};
  background: ${CARD};
  color: ${({ $danger }) => ($danger ? DANGER : TEXT)};
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;

  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
  &:disabled { opacity: 0.45; cursor: not-allowed; }
`;

// Форма й перегляд — дві колонки на широкому екрані; на телефоні одна з
// двох, вкладками (`ModeTabs`).
const Body = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  padding: 0 0 12px;
  ${revealCss}

  @media (min-width: 1000px) {
    grid-template-columns: minmax(0, 1.15fr) minmax(300px, 0.9fr);
    column-gap: 28px;
    align-items: start;
  }
`;

const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  min-height: 24px;

  /* Довгий стан запису переходить під вкладки, а не стискає їх. */
  > [role='status'] { flex: 1 1 200px; text-align: right; line-height: 1.35; }

  @media (min-width: 1000px) {
    grid-column: 1 / -1;
    /* Вкладки на широкому екрані не потрібні: форма й перегляд стоять поруч. */
    display: ${({ $empty }) => ($empty ? 'none' : 'flex')};
  }
`;

const FormColumn = styled.div`
  display: ${({ $hiddenOnMobile }) => ($hiddenOnMobile ? 'none' : 'flex')};
  flex-direction: column;
  min-width: 0;
  /* Позицію натиснутого заголовка тримає сам редактор (toggleSection) —
     власне підлаштування браузера зсувало б сторінку вдруге. */
  overflow-anchor: none;

  @media (min-width: 1000px) { display: flex; }
`;

const PreviewColumn = styled.aside`
  display: ${({ $hiddenOnMobile }) => ($hiddenOnMobile ? 'none' : 'flex')};
  flex-direction: column;
  gap: 8px;
  min-width: 0;

  @media (min-width: 1000px) {
    display: flex;
    position: sticky;
    top: calc(${STICKY_OFFSET} + 12px);
  }
`;

const ModeTabs = styled.div`
  display: flex;
  flex: 1 1 240px;
  padding: 3px;
  border-radius: 12px;
  background: ${FILL};

  button {
    flex: 1 1 0;
    min-height: 34px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: ${MUTED};
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }
  button[aria-selected='true'] { background: ${CARD}; color: ${TEXT}; box-shadow: 0 1px 4px rgba(0, 0, 0, .12); }
  button:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }

  @media (min-width: 1000px) { display: none; }
`;

// --- розділи -----------------------------------------------------------------

// Розділи програми ділять лінії, а не рамки. Відкритий один: розгорнуті всі
// разом займали чотири екрани телефона.
const SectionBox = styled.section`
  border-top: 1px solid ${BORDER};
  scroll-margin-top: calc(${STICKY_OFFSET} + 12px);
`;

const SectionHeader = styled.button`
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 58px;
  padding: 9px 0;
  border: 0;
  background: transparent;
  color: ${TEXT};
  font: inherit;
  text-align: left;
  cursor: pointer;

  > span { flex: 1 1 auto; min-width: 0; }
  h4 { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.3; }
  small {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    margin-top: 2px;
    overflow: hidden;
    font-size: 13.5px;
    line-height: 1.35;
    color: ${MUTED};
    overflow-wrap: anywhere;
  }
  &:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; border-radius: 6px; }
`;

const SectionContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 2px 0 20px;
  ${narrowCss}
  ${revealCss}
`;

// Рядки одного переліку (виплати, вимоги, кроки) — через лінію. Відкритий
// рядок стоїть тут само: правиться на своєму місці.
const RowList = styled.div`
  display: flex;
  flex-direction: column;

  /* Подвоєний клас: рядок-кнопка скидає рамку сам (border: 0). */
  && > * + * { border-top: 1px solid ${BORDER}; }
  &:empty { display: none; }
`;

// Заголовок групи виплат несе її суму: «Входить у суму — 25 100 $».
const GroupHead = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 12px;
  padding-bottom: 4px;
  border-bottom: 1px solid ${BORDER};

  h5 { margin: 0; font-size: 14px; font-weight: 600; color: ${TEXT}; }
  b { margin-left: auto; font-size: 19px; font-weight: 700; font-variant-numeric: tabular-nums; }
  > span { margin-left: auto; font-size: 14px; font-weight: 500; color: ${MUTED}; font-variant-numeric: tabular-nums; }
  + p { margin: 6px 0; font-size: 12.5px; line-height: 1.45; color: ${MUTED}; }
`;

// --- поля ----------------------------------------------------------------------

// Підпис над полем, поле на всю ширину: на телефоні поряд із підписом не
// вміщались ні назва виплати, ні приклад у полі.
const FieldBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;

  > label, > .label { font-size: 13px; font-weight: 500; color: ${MUTED}; line-height: 1.3; }
  > label small, > .label small { font-weight: 500; color: ${MUTED}; }
  > p { margin: 0; font-size: 12px; line-height: 1.4; color: ${MUTED}; }
`;

const Field = ({ id, label, hint, optional, language, grow = true, narrow = false, children, error }) => (
  <FieldBox className={`${grow ? 'grow' : 'fixed'}${narrow ? ' narrow' : ''}`}>
    {label ? (
      <label htmlFor={id}>
        {uiText(label, language)}
        {optional ? <small> · {uiText('необовʼязково', language)}</small> : null}
      </label>
    ) : null}
    {children}
    {error ? <FieldError role="alert">{error}</FieldError> : null}
    {hint ? <p>{hint}</p> : null}
  </FieldBox>
);

// Пара полів в одному рядку (сума й місяці, назва й сума); на вузькому
// екрані друге переходить під перше. Ширина росте лише по горизонталі:
// у колонці той самий flex-basis ставав висотою й розсував форму.
const FieldRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;

  > .grow { flex: 1 1 160px; }
  > .fixed { flex: 0 0 auto; }
`;


const FieldError = styled.span`
  font-size: 12px;
  font-weight: 600;
  color: ${DANGER};
`;

// Текстове поле росте під текст (`AutoGrowTextarea`): у `<input>` довге
// «коли платять» чи примітку було видно шматком, і правити її на телефоні
// виходило навпомацки. Висота — від одного рядка, як у решти полів.
const TextInput = styled(AutoGrowTextarea)`
  ${controlCss}
  display: block;
  padding: 10px 12px;
  line-height: 1.4;
  resize: none;
  overflow: hidden;
  ${({ $invalid }) => ($invalid ? `border-color: ${DANGER};` : '')}
`;

// Коментар організатора — той самий ріст під текст, але з абзацами:
// стартує одним рядком, а не трьома порожніми, і росте, коли вставили
// оголошення.
const NoteInput = styled(TextInput).attrs({ multiline: true })`
  font-size: 14.5px;
  line-height: 1.45;
`;

// Назви доплат, які вже вживають інші агенції (`multiData/programTerms`), —
// пігулками під полем, а не `<datalist>`: той на Android розгортався темним
// списком на пів екрана поверх форми й клавіатури.
const TermSuggestions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
`;

const TermChip = styled.button`
  min-height: 32px;
  max-width: 100%;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid ${BORDER};
  background: color-mix(in srgb, ${TEXT} 5%, transparent);
  color: ${TEXT};
  font: inherit;
  font-size: 13px;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;

  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

const TermChipGroup = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
`;

const TermDelete = styled.button`
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: ${TEXT};
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  opacity: 0.6;

  &:hover { opacity: 1; }
  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

const TERM_SUGGESTIONS_SHOWN = 6;

// Словник поповнює автозбереження, а воно спрацьовує й посеред набору, тож
// у ньому лежать обрізки: «…у разі двійні к» поруч із «…у разі двійні
// кожен місяць». Обрізок — назва, яку інша назва продовжує посеред слова;
// «Одяг» поруч з «Одяг і взуття» лишається — там межа слова.
const WORD_CHAR = /[\p{L}\p{N}]/u;
const isTruncatedTerm = (key, known) => known.some(other => other.length > key.length
  && other.startsWith(key)
  && WORD_CHAR.test(key.slice(-1))
  && WORD_CHAR.test(other.charAt(key.length)));

const Select = styled.select`
  ${controlCss}
  padding: 0 10px;
  cursor: pointer;
`;

const Num = styled.input`
  ${controlCss}
  flex: 0 0 auto;
  width: ${({ $w }) => $w || 76}px;
  padding: 0 8px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  ${({ $invalid }) => ($invalid ? `border-color: ${DANGER};` : '')}
`;

const Range = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;

  > span { color: ${MUTED}; font-size: 14px; }
`;

// Дві перерви (після пологів і після КР) — парами «підпис · число · міс», які
// на вузькому екрані переносяться цілими.
const RecoveryRange = styled(Range)`
  flex-wrap: wrap;
  row-gap: 6px;
  column-gap: 16px;
`;

const RecoveryPair = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: ${MUTED};
  font-size: 14px;
  white-space: nowrap;
`;

const Segments = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// Вибір — та сама пігулка скрізь: покриття, група крові, «точна сума / до …».
// Вибране — світлою заливкою акценту з галочкою: шість суцільно помаранчевих
// «Проїзд», «Житло»… поспіль були гучніші за суму програми.
const Pill = styled.button`
  min-height: 36px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: ${({ $on }) => ($on ? 'var(--km-accent-light, #FCEBDC)' : FILL)};
  color: ${({ $on }) => ($on ? 'var(--km-accent-text, #9A470A)' : TEXT)};
  font: inherit;
  font-size: 14px;
  font-weight: ${({ $on }) => ($on ? 600 : 400)};
  cursor: pointer;

  // Галочку відміченого чіпа малює лише CSS: текстова «✓ » поруч давала «✓ ✓».
  ${({ $on }) => ($on ? '&::before { content: "✓"; margin-right: 6px; }' : '')}

  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
  &:disabled { opacity: 0.4; cursor: not-allowed; }
`;

// «Кого шукаєте» — одне з двох, тож перемикачем, а не двома пігулками.
const TypeSwitch = styled.div`
  display: flex;
  padding: 3px;
  border-radius: 12px;
  background: ${FILL};

  button {
    flex: 1 1 0;
    min-height: 38px;
    padding: 4px 8px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: ${MUTED};
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
  }
  button[aria-pressed='true'] { background: ${CARD}; color: ${TEXT}; font-weight: 600; box-shadow: 0 1px 4px rgba(0, 0, 0, .12); }
  button:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

// Що ще можна додати — спокійні чіпи «+», як «Додайте…» у «Соцмережах»: це
// пропозиція, а десяток помаранчевих контурів перекрикував заповнене.
const AddChip = styled.button`
  min-height: 36px;
  padding: 0 13px;
  border-radius: 999px;
  border: 0;
  background: ${FILL};
  color: ${TEXT};
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  text-align: left;
  cursor: pointer;

  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

const LinkButton = styled.button`
  align-self: flex-start;
  max-width: 100%;
  text-align: left;
  min-height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--km-accent-text, #9A470A);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;

  &:hover { text-decoration: underline; text-underline-offset: 3px; }
  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; border-radius: 4px; }
`;

// Видалення називає, що саме прибирає: «✕» поруч із сумою читався і як
// «очистити суму», і як «прибрати всю програму».
const RemoveButton = styled.button`
  flex: 0 0 auto;
  min-height: 36px;
  margin-right: -10px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: ${MUTED};
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;

  &:hover { color: ${DANGER}; }
  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

const CheckRow = styled.label`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  font-size: 14px;
  color: ${TEXT};
  cursor: pointer;

  input { width: 18px; height: 18px; margin: 0; accent-color: ${ACCENT}; }
  small { color: ${MUTED}; font-size: 12.5px; }
`;

// --- виплати ---------------------------------------------------------------------

// Відкритий рядок переліку: назва, поля, «OK». Межі — лінії переліку
// (`RowList`), власної рамки й смужки кольору в нього немає: гарантовану й
// додаткову виплату називає заголовок групи, а не колір, якого ніхто не
// пояснював.
const Block = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 8px 0 14px;
  ${revealCss}
`;

const BlockHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
`;

const Readout = styled.div`
  font-size: 12.5px;
  color: ${MUTED};
  font-variant-numeric: tabular-nums;

  b { color: ${TEXT}; font-weight: 700; }
`;

// Згорнутий рядок переліку — виплата, вимога, крок: назва, подробиці дрібно
// під нею, значення праворуч. Відкритий лише один: розгорнуті всі разом
// займали кілька екранів, і щойно доданий губився серед них. Стрілки немає:
// рядок і так кнопка.
const SummaryRow = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px 16px;
  width: 100%;
  min-height: 46px;
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: ${TEXT};
  font: inherit;
  font-size: 15px;
  text-align: left;
  cursor: pointer;

  > span { flex: 0 1 auto; min-width: 0; font-weight: 500; line-height: 1.3; overflow-wrap: anywhere; }
  > span small { display: block; margin-top: 1px; font-size: 12.5px; font-weight: 400; color: ${MUTED}; }
  > b { flex: 0 0 auto; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  > em { flex: 0 1 auto; min-width: 40%; font-style: normal; font-weight: 500; line-height: 1.3; text-align: right; overflow-wrap: anywhere; }
  > .empty { font-weight: 400; color: ${MUTED}; }
  > .error { color: ${DANGER}; }
  &:hover > span { text-decoration: underline; text-decoration-color: ${BORDER}; text-underline-offset: 4px; }
  &:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; border-radius: 6px; }
`;

const BlockTitle = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  color: ${TEXT};
  font: inherit;
  text-align: left;
  cursor: pointer;

  b { min-width: 0; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; border-radius: 6px; }
`;

// «OK» — кінець правки виплати: записує набране й згортає її. Стоїть
// праворуч унизу блока, під великим пальцем, на всю мішень 40 px.
const BlockFooter = styled.div`
  display: flex;
  justify-content: flex-end;
`;

const OkButton = styled.button`
  flex: 0 0 auto;
  min-width: 84px;
  min-height: 40px;
  padding: 0 18px;
  border: 0;
  border-radius: 10px;
  background: ${FILL};
  color: ${TEXT};
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;

  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

// --- вимоги ----------------------------------------------------------------------

const ReqRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0 14px;
  ${revealCss}
`;

const ReqHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  > div { display: flex; align-items: center; gap: 4px; }
  button { white-space: nowrap; }

  label, .label { font-size: 15px; font-weight: 600; color: ${TEXT}; }
`;

const ReqControls = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: flex-end;
  gap: 8px;

  > .value { flex: 1 1 128px; min-width: 0; display: flex; align-items: center; gap: 6px; }
  > .value > span { color: ${MUTED}; font-size: 13px; }
`;

const PreviewLabel = styled.div`
  font-size: 12px;
  font-weight: 600;
  color: ${MUTED};
`;

const PreviewHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

const AddProgram = styled.button`
  width: 100%;
  min-height: 52px;
  border: 0;
  border-top: 1px solid ${BORDER};
  background: transparent;
  color: var(--km-accent-text, #9A470A);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;

  &:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: -2px; border-radius: 6px; }
`;

// Перша програма: кого шукають, обирають одразу кнопкою.
const StartBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px 0 18px;

  h4 { margin: 0; font-size: 16px; font-weight: 600; color: ${TEXT}; }
  p { margin: -4px 0 6px; font-size: 14px; line-height: 1.45; color: ${MUTED}; }
`;

const StartButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  padding: 8px 14px;
  border: 0;
  border-radius: 10px;
  background: ${FILL};
  color: ${TEXT};
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;

  svg { flex: 0 0 auto; color: var(--km-accent-text, #9A470A); }
  &:focus-visible { outline: none; box-shadow: ${FOCUS_RING}; }
`;

const EmptyState = styled.div`
  padding: 18px 16px;
  border-radius: var(--km-radius, 14px);
  background: ${FILL};
  text-align: center;
  color: ${MUTED};
  font-size: 13.5px;
  line-height: 1.5;

  b { display: block; margin-bottom: 4px; color: ${TEXT}; font-size: 15px; }
`;

const Issues = styled.ul`
  margin: 0;
  padding: 8px 12px 8px 28px;
  border-radius: 10px;
  background: color-mix(in srgb, #B7791F 12%, transparent);
  color: ${TEXT};
  font-size: 12.5px;
  line-height: 1.45;
`;

// --- логіка ----------------------------------------------------------------------

const formatSumParts = sum => sum.parts
  .filter(part => part.amount > 0)
  .map(part => formatProgramMoney(part.amount, part.currency))
  .join(' + ');

const sumText = sum => `${sum.approximate ? '≈ ' : ''}${formatSumParts(sum)}`;

/** Сума для шапки згорнутої програми: та сама, що побачить донорка першою. */
const headPay = (program, language) => {
  const normalized = normalizeProgram(program, program.id);
  if (!normalized) return '';
  const offer = describeProgramOffer(normalized);
  if (offer.money?.amount > 0) return offer.money.upTo ? uiText('до {sum}', language, { sum: sumText(offer.money) }) : sumText(offer.money);
  const pay = programHeadlinePay(program);
  return Number(pay?.amount) > 0 ? formatProgramMoney(Number(pay.amount), pay.currency) : '';
};

// Межі, які приймає база (`normalizeProgram`, правила `multiData/programs`):
// поза ними значення при записі просто зникає — тож форма каже про це одразу.
const REQUIREMENT_LIMITS = Object.freeze({
  ageFrom: { min: 16, max: 60 },
  ageTo: { min: 16, max: 60 },
  bmiMax: { min: 15, max: 45 },
  heightFrom: { min: 130, max: 200 },
  maxBirths: { min: 0, max: 10 },
  amhFrom: { min: 0.1, max: 20 },
  afterBirthMonths: RECOVERY_MONTHS_LIMITS,
  afterCsectionMonths: RECOVERY_MONTHS_LIMITS,
});

const readNumber = value => {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

export const validateProgramRequirements = (requirements = {}) => {
  const errors = {};
  Object.entries(REQUIREMENT_LIMITS).forEach(([key, { min, max }]) => {
    const n = readNumber(requirements[key]);
    if (n === null) return;
    if (Number.isNaN(n)) errors[key] = { text: 'Лише число' };
    else if (n < min || n > max) errors[key] = { text: 'Від {min} до {max}', vars: { min, max } };
  });
  const from = readNumber(requirements.ageFrom);
  const to = readNumber(requirements.ageTo);
  if (!errors.ageFrom && !errors.ageTo && Number.isFinite(from) && Number.isFinite(to) && from > to) {
    errors.ageTo = { text: '«До» менше за «від»' };
  }
  return errors;
};

const hasMoney = money => Number(money?.amount) > 0;
const blankRow = item => !String(item?.label || '').trim() && !hasMoney(item);

/**
 * Що в програмі не так, як здається агенції: рядок без суми чи без назви
 * мовчки не записується (`normalizeProgram`), вимога поза межами зникає.
 * Порожній щойно доданий рядок —
 * не помилка: його просто ще не заповнили.
 */
export const listProgramIssues = program => {
  const issues = [];
  const errors = validateProgramRequirements(program.requirements);
  if (Object.keys(errors).length) issues.push('Вимога поза допустимими межами не збережеться');
  const rows = [...(program.otherPayments || []), ...(program.bonuses || [])].filter(item => !blankRow(item));
  if (rows.some(item => !hasMoney(item))) issues.push('Доплата без суми не збережеться');
  if (rows.some(item => !String(item.label || '').trim())) issues.push('Доплата без назви не збережеться');
  if (String(program.note || '').trim().length > PROGRAM_NOTE_MAX_LENGTH) issues.push('Коментар довший за {max} знаків — кінець не збережеться');
  return issues;
};

/**
 * Стан програми — одне слово про те, чи її видно, і стоїть він у правому
 * верхньому куті шапки. Станів чотири, і вони взаємовиключні: «Прихована»
 * (агенція сховала саму програму), «Чернетка» (показати ще нічого),
 * «Не опублікована» (програма готова, але анкету не опубліковано — тож не
 * бачить ніхто) і «Опублікована». Тут стояли поруч три різні мітки —
 * «Прихована», «Готова — анкету ще не опубліковано» і «Збережено» в рядку
 * вкладок, — і читались вони як три стани однієї речі.
 *
 * Що в програмі не так («Додайте виплату», «Є що виправити») — не стан
 * видимості, а підказка; її повертає `programProblem` і показує рядок під
 * назвою.
 */
export const programStatus = (program, { profilePublished, profileSharedWithLiked = false } = {}) => {
  const normalized = normalizeProgram(program, program.id);
  if (program.hidden) return { tone: 'hidden', label: 'Прихована' };
  if (!normalized || !isProgramPresentable(normalized)) return { tone: 'hidden', label: 'Чернетка' };
  if (profilePublished === false) return { tone: 'warn', label: 'Не опублікована' };
  // Анкету відкрито лише вподобаним — і програми разом з нею (правило
  // `multiData/programs` те саме): «Опублікована» обіцяла б їх усім.
  if (profileSharedWithLiked) return { tone: 'ready', label: 'Лише обраним' };
  return { tone: 'ready', label: 'Опублікована' };
};

export const programProblem = program => {
  const normalized = normalizeProgram(program, program.id);
  if (!normalized || !isProgramPresentable(normalized)) return '';
  if (!(programBreakdown(normalized).guaranteed.amount > 0)) return 'Додайте виплату';
  if (listProgramIssues(program).length) return 'Є що виправити';
  return '';
};

// Щомісячну агенції СМ платять майже всі, тож нова програма СМ відкривається
// з нею. Це пропозиція, а не обовʼязок: стояла вона тут полем завжди, і
// програму без щомісячних скласти було неможливо — тепер її прибирають, як
// будь-яку іншу доплату. Основна виплата одна й стоїть завжди.
const SUGGESTED_PAYMENTS = Object.freeze({ ed: [], sm: ['monthly'] });

const isFreshProgram = program => !Object.values(program.payments || {}).some(hasMoney)
  && ![...(program.otherPayments || []), ...(program.bonuses || [])].length;

const uniqueLabels = labels => {
  const seen = new Set();
  return labels.filter(label => {
    const key = String(label || '').trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// Приклади — мовою саме цієї програми: «у день пункції» сурогатній мамі не
// скаже нічого, як і «на 12 тижні» донорці.
// Приклад примітки — про той пункт, під яким вона стоїть. Одне «крім таксі»
// під кожним блоком (і під «Житлом», і під «Страховкою») читалось як
// випадковий текст і нічого не підказувало.
const COVERAGE_NOTE_EXAMPLES = Object.freeze({
  travel: { ed: 'Наприклад: квитки до клініки й назад', sm: 'Наприклад: таксі на кожен прийом' },
  housing: { ed: 'Наприклад: квартира біля клініки на час стимуляції', sm: 'Наприклад: окрема квартира з 12 тижня' },
  food: { ed: 'Наприклад: добові на дні стимуляції', sm: 'Наприклад: щомісяця на продукти' },
  clothes: { sm: 'Наприклад: одяг для вагітних з 20 тижня' },
  exams: { ed: 'Наприклад: аналізи й УЗД перед програмою', sm: 'Наприклад: усі аналізи й скринінги вагітності' },
  insurance: { ed: 'Наприклад: страховка на час стимуляції', sm: 'Наприклад: медична страховка на всю вагітність' },
  legal: { ed: 'Наприклад: юрист пояснює договір', sm: 'Наприклад: юрист на всіх етапах, зокрема після пологів' },
  notary: { ed: 'Наприклад: договір у нотаріуса за рахунок агенції', sm: 'Наприклад: нотаріальна згода чоловіка' },
  support: { ed: 'Наприклад: координаторка на звʼязку до пункції', sm: 'Наприклад: куратор на звʼязку до пологів' },
});
const coverageNoteExample = (key, isSurrogacy) => {
  const examples = COVERAGE_NOTE_EXAMPLES[key];
  return (examples && (isSurrogacy ? examples.sm || examples.ed : examples.ed || examples.sm)) || 'Наприклад: що саме входить';
};

const TYPE_EXAMPLES = Object.freeze({
  ed: {
    when: 'Наприклад: у день пункції',
    bonusName: 'Наприклад: за кількість клітин',
    place: 'Наприклад: Грузія, Тбілісі',
  },
  sm: {
    when: 'Наприклад: на 12 тижні',
    bonusName: 'Наприклад: підтвердження вагітності',
    place: 'Наприклад: Україна, Київ',
  },
});

const SECTIONS = Object.freeze([
  { key: 'basic', title: 'Основне' },
  { key: 'payments', title: 'Виплати' },
  { key: 'requirements', title: 'Вимоги до кандидатки' },
  // Кроки програми словами агенції: кандидатка питає «як це відбувається»
  // одразу після «скільки» й «що від мене треба».
  { key: 'steps', title: 'Як це відбувається' },
  { key: 'coverage', title: 'Додатково покривається' },
]);

const REQUIREMENT_DEFS = Object.freeze([
  { key: 'bmi', kind: 'number', field: 'bmiMax', label: 'ІМТ, не більше' },
  { key: 'height', kind: 'number', field: 'heightFrom', label: 'Зріст, від', unit: 'см' },
  { key: 'rh', kind: 'select', field: 'rh', label: 'Резус', options: PROGRAM_RH_OPTIONS },
  // Група крові — чіпами поруч із резусом: «2, 3, 4 (+)» в оголошеннях пишуть
  // саме так. АМГ — лише донорці: сурогатній мамі його не міряють.
  { key: 'bloodGroups', kind: 'groups', field: 'bloodGroups', label: 'Група крові' },
  { key: 'amh', kind: 'number', field: 'amhFrom', label: 'АМГ, не менше', types: ['ed'] },
  { key: 'regions', kind: 'text', field: 'regionsExcluded', label: 'Звідки не беруть' },
  { key: 'ownKids', kind: 'select', field: 'ownKids', label: 'Власна дитина', options: PROGRAM_KIDS_OPTIONS },
  { key: 'births', kind: 'number', field: 'maxBirths', label: 'Пологів, не більше' },
  { key: 'csection', kind: 'select', field: 'csectionMax', label: 'Кесарів розтин', options: PROGRAM_CSECTION_OPTIONS },
  // Скільки місяців мусить минути від останніх пологів — двома числами:
  // після звичайних і після КР (`RECOVERY_MONTHS_LIMITS`). Кандидатка, якій
  // ще рано, бачить «Підійде через N міс.», а не «не підходить».
  { key: 'recovery', kind: 'recovery', fields: ['afterBirthMonths', 'afterCsectionMonths'], label: 'Перерва після пологів' },
  { key: 'marital', kind: 'select', field: 'marital', label: 'Сімейний стан', options: PROGRAM_MARITAL_OPTIONS },
  // Скільки ембріонів переносить агенція — лише СМ; звіряється з побажанням
  // СМ в анкеті (`embryoTransfer`): «лише 1» не підходить переносу двох.
  { key: 'embryos', kind: 'select', field: 'embryos', label: 'Перенос ембріонів', options: PROGRAM_EMBRYO_OPTIONS, types: ['sm'] },
  // Згода чоловіка — лише СМ і лише для заміжньої; звіряється з відповіддю
  // заміжньої СМ в анкеті (`spouseConsent`).
  { key: 'spouseConsent', kind: 'select', field: 'spouseConsent', label: 'Згода чоловіка', options: PROGRAM_SPOUSE_CONSENT_OPTIONS, types: ['sm'] },
  // Побажання до донорки — не вимога: не відсіюють і в «підходить» не
  // рахуються, картка лише ставить «✓ як у вас» (`PROGRAM_WISH_FIELDS`). Жили
  // вони блоком «Бажано у донорки» в анкеті батьків, далеко від вимог.
  { key: 'eyes', kind: 'wish', field: 'eyeColors', label: 'Колір очей · бажано', wish: PARENT_DONOR_WISH_FIELDS[0], types: ['ed'] },
  { key: 'hair', kind: 'wish', field: 'hairColors', label: 'Колір волосся · бажано', wish: PARENT_DONOR_WISH_FIELDS[1], types: ['ed'] },
  { key: 'education', kind: 'higher', field: 'education', label: 'Вища освіта · бажано', types: ['ed'] },
]);

// Що пропонувати першим серед «+»: за чим агенції відсіюють найчастіше.
// Решта — під «Ще N».
const REQUIREMENT_OFFER_ORDER = Object.freeze({
  ed: ['bmi', 'height', 'bloodGroups', 'rh'],
  sm: ['bmi', 'csection', 'ownKids', 'marital', 'spouseConsent', 'bloodGroups'],
});
const OFFERED_CHIPS = 4;

const requirementDefsFor = type => REQUIREMENT_DEFS.filter(def => !def.types || def.types.includes(type === 'sm' ? 'sm' : 'ed'));

const requirementFilled = (program, def) => {
  if (def.fields) return def.fields.some(field => String(program.requirements?.[field] ?? '').trim() !== '');
  const value = program.requirements?.[def.field];
  if (def.kind === 'select') return Boolean(value) && value !== 'any';
  return value !== undefined && value !== null && String(value).trim() !== '';
};

const CollapsibleSection = ({ sectionKey, title, summary, open, onToggle, language, children, idPrefix }) => {
  const contentId = `${idPrefix}-section-${sectionKey}`;
  return (
    <SectionBox data-section={sectionKey}>
      <SectionHeader type="button" aria-expanded={open} aria-controls={contentId} onClick={onToggle}>
        <span>
          <h4>{uiText(title, language)}</h4>
          {!open && summary ? <small>{summary}</small> : null}
        </span>
        <Chevron $open={open} />
      </SectionHeader>
      {/* Згорнутий розділ лише ховається: набране в ньому живе в програмі, а
          не в полях, тож згортання нічого не губить. */}
      {open ? <SectionContent id={contentId}>{children}</SectionContent> : null}
    </SectionBox>
  );
};

/*
 * Подробиці виплати — коли й за якої умови її платять. У більшості виплат
 * немає жодної, тож вони відкриваються «+ Деталі», а заповнені стоять
 * відкритими самі. Підпис кнопки один на головну суму й на кожну доплату:
 * «коли, умови, у тому числі» поруч із «коли й за яких умов» читались як
 * дві різні речі.
 */
/**
 * Рід виплати понад основну: гарантована йде в суму програми, додаткова
 * стоїть у картці перемикачем, який кандидатка відмічає сама.
 */
const GuaranteedToggle = ({ id, checked, onChange, language }) => (
  <CheckRow htmlFor={id}>
    <input id={id} type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    <span>{uiText('Сумується автоматично до загальної винагороди', language)}</span>
  </CheckRow>
);

/*
 * «Умови виплати» поруч із «Коли платять» агенції читали як синонім і
 * писали те саме двічі — поля більше немає. Старе значення `condition`
 * лишається видно й правиться, доки його не стерли: інакше в картці стояв
 * би текст, якого в редакторі не знайти.
 */
const PaymentDetails = ({ value, onChange, language, idPrefix, examples }) => {
  const filled = Boolean(value?.when);
  const [open, setOpen] = useState(filled);
  // Відкрите дотиком поле одразу бере фокус — як і решта «+» форми.
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  const legacyCondition = value?.condition !== undefined && value?.condition !== '';
  return (
    <>
      {!open && !filled ? (
        <LinkButton type="button" onClick={() => { setOpen(true); setFocusOnOpen(true); }}>
          + {uiText('Коли платять', language)}
        </LinkButton>
      ) : (
        <Field id={`${idPrefix}-when`} label="Коли платять" optional language={language}>
          <TextInput id={`${idPrefix}-when`} autoFocus={focusOnOpen} value={value?.when || ''} maxLength={60} placeholder={uiText(examples.when, language)} onChange={event => onChange({ when: event.target.value })} />
        </Field>
      )}
      {legacyCondition ? (
        <Field id={`${idPrefix}-condition`} label="Умови виплати" optional language={language}>
          <TextInput id={`${idPrefix}-condition`} value={value?.condition || ''} maxLength={120} onChange={event => onChange({ condition: event.target.value })} />
        </Field>
      ) : null}
    </>
  );
};

const ProgramForm = ({ program, onChange, language, rates, suggestions, saveState }) => {
  const [revealed, setRevealed] = useState(() => new Set(isFreshProgram(program) ? SUGGESTED_PAYMENTS[program.type === 'sm' ? 'sm' : 'ed'] : []));
  const entrySeq = useRef(0);
  const nextEntryId = () => { entrySeq.current += 1; return `custom-${entrySeq.current}`; };
  // Порядок виплат на екрані — порядок, у якому їх додавали. Відомі доплати
  // мають своє місце в переліку типу, і щойно додана ставала туди — часто
  // вище за видиме, тож кнопка зникала, а нового блока ніде не було.
  // Дописані впізнаються за позицією серед дописаних: нові завжди лягають
  // у кінець масиву, тож n-й запис цього списку — n-та дописана доплата.
  const [paymentOrder, setPaymentOrder] = useState(() => {
    const fresh = isFreshProgram(program) ? SUGGESTED_PAYMENTS[program.type === 'sm' ? 'sm' : 'ed'] : [];
    return [
      ...listExtraPaymentFields(program.type)
        .filter(field => program.payments?.[field.key] !== undefined || fresh.includes(field.key))
        .map(field => ({ id: `known-${field.key}`, key: field.key })),
      ...[...(program.otherPayments || []), ...(program.bonuses || [])].map(() => ({ id: nextEntryId(), custom: true })),
    ];
  });
  const [openPayment, setOpenPayment] = useState(() => (hasMoney(program.payments?.final) ? '' : 'final'));
  const focusPaymentRef = useRef('');
  const openGroupRef = useRef({ id: '', guaranteed: false });
  const [mode, setMode] = useState('edit');
  // Відкритий один розділ. Нова програма починається з «Основного» (місце),
  // заведена — з виплат: по них її й відкривають правити.
  const [openSection, setOpenSection] = useState(() => (!program.location && isFreshProgram(program) ? 'basic' : 'payments'));
  // Вимоги й кроки — так само по одному рядку. Вік питаємо в кожної програми,
  // тож порожній він одразу відкритий.
  const [openReq, setOpenReq] = useState(() => (program.requirements?.ageFrom || program.requirements?.ageTo ? '' : 'age'));
  const [openStep, setOpenStep] = useState(-1);
  const [moreChips, setMoreChips] = useState(() => new Set());
  const [previewCurrency, setPreviewCurrency] = useState('');
  const scrollByMode = useRef({});
  const tabsRef = useRef(null);
  const set = patch => onChange({ ...program, ...patch });
  const setReq = patch => onChange({ ...program, requirements: { ...program.requirements, ...patch } });
  const idPrefix = `program-${program.id}`;
  const normalized = normalizeProgram(program, program.id);
  const currency = program.payments?.final?.currency || DEFAULT_PROGRAM_CURRENCY;
  const isSurrogacy = program.type === 'sm';
  const typeKey = isSurrogacy ? 'sm' : 'ed';
  const examples = TYPE_EXAMPLES[typeKey];
  const breakdown = normalized ? programBreakdown(normalized, { rates }) : null;

  // Кожна вкладка тримає свою прокрутку: перегляд відкривається там, де його
  // лишили, а повернення до форми — до того самого поля.
  const switchMode = next => {
    if (next === mode) return;
    scrollByMode.current[mode] = window.scrollY;
    setMode(next);
  };
  useLayoutEffect(() => {
    const saved = scrollByMode.current[mode];
    if (typeof saved === 'number') window.scrollTo(0, saved);
  }, [mode]);

  // Відкриття розділу згортає попередній, і все під ним підстрибує вгору.
  // Натиснутий заголовок лишається під пальцем: його місце на екрані
  // запамʼятовуємо до перемальовування й повертаємо після.
  const headerTopRef = useRef(null);
  const toggleSection = (key, event) => {
    const node = event.currentTarget;
    headerTopRef.current = { node, top: node.getBoundingClientRect().top };
    setOpenSection(current => (current === key ? '' : key));
  };
  useLayoutEffect(() => {
    const saved = headerTopRef.current;
    headerTopRef.current = null;
    if (!saved) return;
    const shift = saved.node.getBoundingClientRect().top - saved.top;
    if (shift) window.scrollBy(0, shift);
  }, [openSection]);

  // `MoneyInput` віддає саму суму й валюту; кількість місяців і подробиці
  // виплати (коли, умова) лежать поруч у тому
  // самому обʼєкті й мусять пережити правку суми.
  const setPay = (key, money) => {
    const current = program.payments?.[key] || {};
    const { amount: _amount, currency: _currency, ...extras } = current;
    onChange({
      ...program,
      payments: { ...program.payments, [key]: money ? { ...extras, ...money } : (Object.keys(extras).length ? { ...extras, amount: '' } : money) },
    });
  };
  const setPayExtras = (key, patch) => onChange({
    ...program,
    payments: { ...program.payments, [key]: { ...(program.payments?.[key] || { amount: '', currency }), ...patch } },
  });
  const removePay = key => {
    const { [key]: _removed, ...payments } = program.payments || {};
    setRevealed(current => { const next = new Set(current); next.delete(key); return next; });
    onChange({ ...program, payments });
  };
  const reveal = key => setRevealed(current => new Set(current).add(key));
  const removeLegacyTotal = () => {
    const { [PROGRAM_TOTAL_FIELD]: _removed, ...payments } = program.payments || {};
    onChange({ ...program, payments });
  };

  const hasComponents = Boolean(breakdown?.main && breakdown.main.key !== PROGRAM_TOTAL_FIELD);
  const legacyTotal = hasComponents ? normalized?.payments?.[PROGRAM_TOTAL_FIELD] : null;
  // Підказки — лише назви, що стосуються цього типу програми
  // (`isPaymentTermForProgramType`): «Повторна пункція» сурогатній мамі не
  // доплачується. Відомі доплати свого типу сюди не йдуть — вони стоять
  // кнопками «+» під списком.
  const ownKnownLabels = new Set(listExtraPaymentFields(program.type).map(field => field.label.trim().toLowerCase()));
  const bonusSuggestions = uniqueLabels([
    ...(suggestions?.bonus || []),
    ...(suggestions?.payment || []),
  ]).filter(label => isPaymentTermForProgramType(label, program.type) && !ownKnownLabels.has(String(label).trim().toLowerCase()));
  const errors = validateProgramRequirements(program.requirements);
  const issues = listProgramIssues(program);
  const isShown = key => program.payments?.[key] !== undefined || revealed.has(key);
  const extraFields = listExtraPaymentFields(program.type);
  // Дописані доплати — один список. Старі записи тримали їх у двох масивах
  // (`otherPayments` — виплати, `bonuses` — доплати за умовою); перша ж
  // правка зводить обидва в `otherPayments`: лише там правила бази
  // приймають і «коли», і «умову».
  const customBonuses = [...(program.otherPayments || []), ...(program.bonuses || [])];
  // Виплати без суми — лише назвою (`unpricedPayments`): у суму не входять.
  const unpricedPayments = (program.unpricedPayments || []).map(item => (typeof item === 'string' ? item : item?.label || ''));
  const setUnpricedPayments = next => set({ unpricedPayments: next.map(label => ({ label })) });
  const setCustomBonuses = next => set({ otherPayments: next, bonuses: [] });
  const customCoverage = program.customCoverage || [];
  const setCustomCoverage = next => set({ customCoverage: next });
  const relocation = program.relocation || {};
  const coverageDetails = program.coverageDetails || {};
  const coverageOptions = listCoverageOptions(program.type);
  const coverageKeys = (program.coverage || []).filter(key => coverageOptions.some(option => option.key === key));
  const setRelocation = patch => set({ relocation: { ...relocation, ...patch } });
  const setCoverageDetail = (key, patch) => set({ coverageDetails: { ...coverageDetails, [key]: { ...(coverageDetails[key] || {}), ...patch } } });
  const showRelocation = revealed.has('relocation') || Boolean(relocation.when || relocation.family || relocation.note);
  const requirementDefs = requirementDefsFor(program.type);
  // Нова програма заводиться донорською, і «Щомісячно» — пропозиція саме
  // для СМ (`SUGGESTED_PAYMENTS`) — ставилась лише при створенні. Агенція,
  // яка перемкнула тип, шукала його серед «+». Тепер перемикання на СМ
  // пропонує те саме, що й програма, одразу заведена для СМ.
  const switchType = type => {
    if (type === program.type) return;
    if (type === 'sm' && program.payments?.monthly === undefined) {
      reveal('monthly');
      setPaymentOrder(current => (current.some(entry => entry.key === 'monthly') ? current : [...current, { id: 'known-monthly', key: 'monthly' }]));
    }
    set({ type });
  };
  // «+ Як саме: …» під кожним відміченим покриттям займало пів екрана: шість
  // відмічених — шість однакових чіпів. Тепер чіп один, а вибір пункту — за
  // ним.
  const [pickCoverageDetail, setPickCoverageDetail] = useState(false);
  // Подробиці покриття відкриті по одній, як виплати: «OK» згортає блок у
  // рядок, а дотик до рядка відкриває його знову. Без цього відкритий блок
  // стояв до кінця сесії, і закінчити опис не було чим.
  const [openCoverage, setOpenCoverage] = useState('');
  const noteLength = String(program.note || '').length;
  const money = (amount, cur) => formatProgramMoney(amount, cur);
  // Основна «до …» (`upTo`): кожна сума з нею — верхня межа.
  const upToText = (text, value) => (value?.upTo === true ? uiText('до {sum}', language, { sum: text }) : text);

  const hasExtraSum = Boolean(breakdown && breakdown.additional.length > 0 && breakdown.max.amount > breakdown.guaranteed.amount);

  // --- згорнуті розділи кажуть, що в них уже є ---
  const summaries = {
    basic: [
      program.location ? formatProgramPlace(program.location) : uiText('Місце не вказано', language),
      program.startNow ? uiText('старт одразу', language) : '',
      program.note ? uiText('є коментар', language) : '',
    ].filter(Boolean).join(' · '),
    payments: (() => {
      if (!(breakdown?.guaranteed.amount > 0)) return uiText('Суму ще не вказано', language);
      const sum = upToText(sumText(breakdown.guaranteed), breakdown.guaranteed);
      const summary = hasExtraSum ? uiText('{amount}, з доплатами до {max}', language, { amount: sum, max: sumText(breakdown.max) }) : sum;
      return breakdown.main ? summary : `${uiText('Суму ще не вказано', language)} · ${summary}`;
    })(),
    requirements: (() => {
      const items = normalized ? describeProgramRequirements(normalized).map(item => uiText(item.text, language, item.variables)) : [];
      const wishes = requirementDefs.filter(def => ['wish', 'higher'].includes(def.kind) && requirementFilled(program, def)).length;
      const rest = Math.max(0, items.length - 3) + wishes;
      return [...items.slice(0, 3), rest ? uiText('ще {count}', language, { count: rest }) : ''].filter(Boolean).join(' · ') || uiText('Без вимог', language);
    })(),
    steps: (() => {
      const count = normalized?.steps?.length || 0;
      return [
        count ? uiText('Кроків: {count}', language, { count }) : '',
        showRelocation ? uiText('переїзд', language) : '',
      ].filter(Boolean).join(' · ') || uiText('Кроки не описано', language);
    })(),
    coverage: [
      coverageKeys.map(key => uiText(PROGRAM_COVERAGE_OPTIONS.find(option => option.key === key)?.label || '', language)).filter(Boolean).join(', '),
      customCoverage.map(item => String(item || '').trim()).filter(Boolean).join(', '),
    ].filter(Boolean).join(' · ') || uiText('Нічого не вказано', language),
  };

  // --- виплати: одна відкрита, решта рядками картки ---
  const togglePayment = id => setOpenPayment(current => (current === id ? '' : id));
  const openNewPayment = id => {
    setOpenPayment(id);
    focusPaymentRef.current = id;
  };
  // Щойно додана виплата стає під палець: прокрутка до неї й фокус на
  // першому полі. Без цього її доводилось шукати, і здавалось, що дотик не
  // спрацював.
  useEffect(() => {
    const id = focusPaymentRef.current;
    if (!id) return;
    focusPaymentRef.current = '';
    const node = document.querySelector(`[data-payment-row="${id}"]`);
    if (!node) return;
    if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.querySelector('input')?.focus({ preventScroll: true });
  });
  // Дотик до пропозиції не забирає фокус у поля суми: `MoneyInput` записує
  // суму на blur, перерахунок зсував розкладку між натисканням і відпусканням
  // пальця, і перший дотик влучав повз кнопку — додати доплату виходило
  // лише з другого разу.
  const keepFocus = event => event.preventDefault();
  // Те саме, що й з виплатами, — для решти «+»: вимога, своя вимога, свій
  // варіант покриття, подробиці покриття. Новий рядок ставав на своє місце в
  // переліку (група крові — посеред вимог), без фокуса, і людина після дотику
  // шукала очима, що ж додалось, а на телефоні ще й тягнулась до поля вдруге.
  const focusIdRef = useRef('');
  const focusScrollRef = useRef(true);
  const focusSoon = (id, { scroll = true } = {}) => { focusIdRef.current = id; focusScrollRef.current = scroll; };
  useEffect(() => {
    const id = focusIdRef.current;
    if (!id) return;
    focusIdRef.current = '';
    const node = document.getElementById(id);
    if (!node) return;
    const target = node.matches('input, textarea, select, button') ? node : node.querySelector('input, textarea, select, button');
    if (focusScrollRef.current && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target?.focus({ preventScroll: true });
  });
  const addKnownPayment = key => {
    const id = `known-${key}`;
    reveal(key);
    setPaymentOrder(current => [...current.filter(entry => entry.id !== id), { id, key }]);
    openNewPayment(id);
  };
  const addCustomPayment = () => {
    const id = nextEntryId();
    setPaymentOrder(current => [...current, { id, custom: true }]);
    setCustomBonuses([...customBonuses, { label: '', amount: '', currency }]);
    openNewPayment(id);
  };
  const paymentRows = (() => {
    const rows = [];
    const placed = new Set();
    let customIndex = 0;
    paymentOrder.forEach(entry => {
      if (entry.custom) {
        if (customIndex < customBonuses.length) rows.push({ id: entry.id, customIndex: customIndex++ });
        return;
      }
      if (placed.has(entry.key) || !isShown(entry.key) || !extraFields.some(field => field.key === entry.key)) return;
      placed.add(entry.key);
      rows.push({ id: entry.id, key: entry.key });
    });
    // Те, чого перелік не знав (зміна типу, запис ззовні), — у кінці.
    extraFields.forEach(field => {
      if (isShown(field.key) && !placed.has(field.key)) rows.push({ id: `known-${field.key}`, key: field.key });
    });
    for (; customIndex < customBonuses.length; customIndex += 1) rows.push({ id: `custom-extra-${customIndex}`, customIndex });
    return rows;
  })();

  const whenLine = value => [value?.when, value?.condition].filter(Boolean).join(' · ');
  const collapsedPayment = ({ id, testId, label, amount, details }) => (
    <SummaryRow
      key={id}
      type="button"
      data-payment-row={id}
      data-testid={testId}
      aria-expanded="false"
      aria-label={uiText('Змінити виплату: {label}', language, { label })}
      onClick={() => togglePayment(id)}
    >
      <span>
        {label}
        {details.filter(Boolean).map(line => <small key={line}>{line}</small>)}
      </span>
      {amount ? <b>{amount}</b> : <b className="empty">{uiText('без суми', language)}</b>}
    </SummaryRow>
  );
  // «OK» робить те, що робив би blur: поле, у якому стоїть курсор, віддає
  // набране (`MoneyInput` пише суму саме на blur), — і лише тоді виплата
  // згортається. `onMouseDown` не забирає фокус сам, інакше між натисканням і
  // відпусканням перерахунок суми зсував би кнопку з-під пальця.
  const finishPayment = () => {
    const active = document.activeElement;
    if (active && typeof active.blur === 'function' && active !== document.body) active.blur();
    setOpenPayment('');
  };
  const okFooter = label => (
    <BlockFooter>
      <OkButton type="button" onMouseDown={keepFocus} aria-label={uiText('Готово: {label}', language, { label })} onClick={finishPayment}>OK</OkButton>
    </BlockFooter>
  );
  const finishCoverage = () => {
    const active = document.activeElement;
    if (active && typeof active.blur === 'function' && active !== document.body) active.blur();
    setOpenCoverage('');
  };
  const coverageOkFooter = label => (
    <BlockFooter>
      <OkButton type="button" onMouseDown={keepFocus} aria-label={uiText('Готово: {label}', language, { label })} onClick={finishCoverage}>OK</OkButton>
    </BlockFooter>
  );
  const collapsedCoverage = ({ key, label, details }) => {
    const lines = details.map(line => String(line || '').trim()).filter(Boolean);
    return (
      <SummaryRow
        key={key}
        type="button"
        data-testid={`coverage-${key}`}
        aria-expanded="false"
        aria-label={uiText('Змінити: {label}', language, { label })}
        onClick={() => setOpenCoverage(key)}
      >
        <span>
          {label}
          {lines.length ? lines.map(line => <small key={line}>{line}</small>) : <small>{uiText('не вказано', language)}</small>}
        </span>
      </SummaryRow>
    );
  };
  const openRelocation = () => {
    reveal('relocation');
    setOpenCoverage('relocation');
    focusSoon(`${idPrefix}-reloc-when`);
  };
  const clearRelocation = () => {
    setRevealed(current => {
      const next = new Set(current);
      next.delete('relocation');
      return next;
    });
    if (openCoverage === 'relocation') setOpenCoverage('');
    set({ relocation: {} });
  };
  const openHead = (id, label, remove) => (
    <BlockHead>
      <BlockTitle type="button" aria-expanded="true" onClick={() => togglePayment(id)}>
        <b>{label}</b>
      </BlockTitle>
      {remove ? (
        <RemoveButton type="button" aria-label={uiText('Прибрати доплату: {label}', language, { label })} onClick={remove}>
          {uiText('Прибрати доплату', language)}
        </RemoveButton>
      ) : null}
    </BlockHead>
  );
  // «+» — лише перед додатковою: гарантована вже в сумі над нею.
  const rowMoney = (guaranteed, amount, cur, approximate = false) => `${guaranteed ? '' : '+'}${approximate ? '≈ ' : ''}${money(amount, cur)}`;

  // --- головна сума ---
  const mainBlock = () => {
    const value = program.payments?.final;
    const label = uiText(MAIN_PAYMENT_LABEL, language);
    if (openPayment !== 'final') {
      return collapsedPayment({
        id: 'final',
        testId: 'payment-final',
        label,
        amount: hasMoney(value) ? upToText(money(Number(value.amount), value.currency || currency), value) : '',
        details: [whenLine(value)],
      });
    }
    // «Точна» чи «до …» (18.12, на прохання власниці продукту): оголошення
    // часто кажуть лише «винагорода до 70 000 грн». Вибір — позначка тієї
    // самої виплати (`upTo`), а не інша форма: сума й «коли платять» лишаються.
    const upTo = value?.upTo === true;
    return (
      <Block key="final" data-testid="payment-final" data-payment-row="final">
        {openHead('final', label)}
        <Segments role="radiogroup" aria-label={uiText('Яка сума', language)} data-testid="payment-final-kind">
          {[{ key: false, text: 'Точна сума' }, { key: true, text: 'До …' }].map(option => (
            <Pill
              key={String(option.key)}
              type="button"
              role="radio"
              aria-checked={upTo === option.key}
              $on={upTo === option.key}
              onMouseDown={keepFocus}
              onClick={() => setPayExtras('final', { upTo: option.key || undefined })}
            >
              {uiText(option.text, language)}
            </Pill>
          ))}
        </Segments>
        <FieldRow>
          <Field id={`${idPrefix}-final`} label={upTo ? 'Сума до' : 'Сума'} narrow language={language}>
            <MoneyInput
              compact
              id={`${idPrefix}-final`}
              ariaLabel={label}
              language={language}
              rates={rates}
              placeholder={upTo ? '70 000' : uiText('сума', language)}
              value={value}
              onChange={next => setPay('final', next)}
            />
          </Field>
        </FieldRow>
        <PaymentDetails value={value} language={language} idPrefix={`${idPrefix}-final`} examples={examples} onChange={patch => setPayExtras('final', patch)} />
        {okFooter(label)}
      </Block>
    );
  };

  // --- відома доплата (досвід, повторна, щомісячно, КС…) ---
  const knownBonusBlock = ({ id, key }) => {
    const label = uiText(extraFields.find(field => field.key === key)?.label || key, language);
    const value = program.payments?.[key];
    const isMonthly = key === 'monthly';
    const months = Number(value?.months) || 0;
    const remove = () => {
      setPaymentOrder(current => current.filter(entry => entry.id !== id));
      removePay(key);
    };
    if (openPayment !== id) {
      const amount = Number(value?.amount) || 0;
      const cur = value?.currency || currency;
      return collapsedPayment({
        id,
        testId: `payment-${key}`,
        label,
        amount: amount > 0 ? rowMoney(isGuaranteedPayment(key, value), isMonthly ? amount * (months || DEFAULT_MONTHLY_MONTHS) : amount, cur, isMonthly && !months) : '',
        details: [
          isMonthly && amount > 0 ? `${money(amount, cur)}/${uiText('міс', language)} × ${months || `≈ ${DEFAULT_MONTHLY_MONTHS}`}` : '',
          key === 'cSection' && Number(value?.repeatAmount) > 0 ? `${uiText('повторний', language)} — ${money(Number(value.repeatAmount), cur)}` : '',
          whenLine(value),
        ],
      });
    }
    return (
      <Block key={id} data-testid={`payment-${key}`} data-payment-row={id}>
        {openHead(id, label, remove)}
        <FieldRow>
          <Field id={`${idPrefix}-${key}`} label={isMonthly ? 'Сума на місяць' : 'Сума'} narrow language={language}>
            <MoneyInput
              compact
              id={`${idPrefix}-${key}`}
              ariaLabel={label}
              language={language}
              rates={rates}
              placeholder={uiText('сума', language)}
              value={value}
              onChange={next => setPay(key, next)}
            />
          </Field>
          {key === 'cSection' ? (
            // Повторний КС — інша сума тієї ж виплати («1 500 €, повторне —
            // 1 000 €»): у картці це два варіанти, з яких читачка відмічає один.
            <Field id={`${idPrefix}-cs-repeat`} label="Повторний КС" grow={false} optional language={language}>
              <Num
                id={`${idPrefix}-cs-repeat`}
                inputMode="numeric"
                aria-label={uiText('Сума за повторний кесарів розтин', language)}
                placeholder="—"
                value={value?.repeatAmount ?? ''}
                onChange={event => {
                  const digits = event.target.value.replace(/[^0-9]/g, '').slice(0, 9);
                  setPayExtras('cSection', { repeatAmount: digits ? String(Number(digits)) : '' });
                }}
              />
            </Field>
          ) : null}
          {isMonthly ? (
            <Field id={`${idPrefix}-months`} label="Місяців" grow={false} language={language}>
              <Num
                id={`${idPrefix}-months`}
                inputMode="numeric"
                aria-label={uiText('Скільки місяців', language)}
                placeholder="—"
                value={value?.months ?? ''}
                onChange={event => {
                  const digits = event.target.value.replace(/[^0-9]/g, '').slice(0, 2);
                  const n = Number(digits);
                  setPayExtras('monthly', { months: digits && n >= 1 ? String(Math.min(n, MAX_MONTHLY_MONTHS)) : '' });
                }}
              />
            </Field>
          ) : null}
        </FieldRow>
        {isMonthly && hasMoney(value) ? (
          <Readout>
            {months
              ? <>{money(Number(value.amount), value.currency || currency)}/{uiText('міс', language)} × {months} = <b>{money(Number(value.amount) * months, value.currency || currency)}</b></>
              : uiText('Вкажіть кількість місяців — інакше рахуємо {months}, і сума буде приблизною', language, { months: DEFAULT_MONTHLY_MONTHS })}
          </Readout>
        ) : null}
        <GuaranteedToggle
          id={`${idPrefix}-${key}-guaranteed`}
          checked={isGuaranteedPayment(key, value)}
          language={language}
          onChange={checked => setPayExtras(key, { guaranteed: checked })}
        />
        <PaymentDetails
          value={value}
          language={language}
          idPrefix={`${idPrefix}-${key}`}
          examples={examples}
          onChange={patch => setPayExtras(key, patch)}
        />
        {okFooter(label)}
      </Block>
    );
  };

  // Підказки назви: набране звужує перелік, а точний збіг його ховає —
  // назву вже обрано. Назва, вже вжита в іншій доплаті цієї програми, не
  // пропонується, а прибрана доплата повертає її в підказки — перелік
  // рахується з поточних доплат, а не памʼятається.
  const termSuggestionsFor = (item, index) => {
    const typed = String(item.label || '').trim().toLowerCase();
    const used = customBonuses.filter((_, i) => i !== index).map(entry => String(entry.label || '').trim().toLowerCase()).filter(Boolean);
    if (bonusSuggestions.some(label => label.trim().toLowerCase() === typed)) return null;
    const known = [...used, ...bonusSuggestions.map(label => label.trim().toLowerCase())];
    const shown = bonusSuggestions
      .filter(label => {
        const key = label.trim().toLowerCase();
        return !used.includes(key) && !isTruncatedTerm(key, known) && (!typed || key.includes(typed));
      })
      .slice(0, TERM_SUGGESTIONS_SHOWN);
    if (!shown.length) return null;
    return (
      <TermSuggestions data-testid="bonus-term-suggestions">
        {shown.map(label => (
          <TermChipGroup key={label}>
            <TermChip type="button" title={label} onMouseDown={keepFocus} onClick={() => setCustomBonuses(customBonuses.map((entry, i) => (i === index ? { ...entry, label } : entry)))}>
              {label}
            </TermChip>
            {/* Хрестик — лише адмінові: він прибирає пропозицію зі словника
                для всіх агенцій, а не з цієї програми. */}
            {suggestions?.onDelete ? (
              <TermDelete
                type="button"
                aria-label={uiText('Прибрати пропозицію «{label}» для всіх', language, { label })}
                title={uiText('Прибрати пропозицію «{label}» для всіх', language, { label })}
                onMouseDown={keepFocus}
                onClick={() => suggestions.onDelete(label)}
              >
                ×
              </TermDelete>
            ) : null}
          </TermChipGroup>
        ))}
      </TermSuggestions>
    );
  };

  // --- дописана доплата ---
  const customBonusBlock = ({ id, customIndex: index }) => {
    const item = customBonuses[index];
    const setItem = patch => setCustomBonuses(customBonuses.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
    const remove = () => {
      setPaymentOrder(current => current.filter(entry => entry.id !== id));
      setCustomBonuses(customBonuses.filter((_, i) => i !== index));
    };
    const blockId = `${idPrefix}-bonus-${index}`;
    const name = String(item.label || '').trim() || uiText('Доплата', language);
    if (openPayment !== id) {
      return collapsedPayment({
        id,
        testId: 'bonus-block',
        label: name,
        amount: hasMoney(item) ? rowMoney(item.guaranteed === true, Number(item.amount), item.currency || currency) : '',
        details: [whenLine(item)],
      });
    }
    return (
      <Block key={id} data-testid="bonus-block" data-payment-row={id}>
        {openHead(id, name, remove)}
        <FieldRow>
          <Field id={`${blockId}-label`} label="За що доплата" language={language}>
            <TextInput
              id={`${blockId}-label`}
              value={item.label || ''}
              maxLength={60}
              placeholder={uiText(examples.bonusName, language)}
              onChange={event => setItem({ label: event.target.value })}
            />
            {termSuggestionsFor(item, index)}
          </Field>
          <Field id={`${blockId}-amount`} label="Сума" narrow language={language}>
            <MoneyInput compact id={`${blockId}-amount`} language={language} rates={rates} value={item} ariaLabel={uiText('Сума', language)} onChange={next => setItem(next || { amount: '' })} />
          </Field>
        </FieldRow>
        <GuaranteedToggle id={`${blockId}-guaranteed`} checked={item.guaranteed === true} language={language} onChange={checked => setItem({ guaranteed: checked })} />
        <PaymentDetails value={item} language={language} idPrefix={blockId} examples={examples} onChange={setItem} />
        {okFooter(name)}
      </Block>
    );
  };

  // --- дві групи виплат ---
  // Те саме питання, що в картці кандидатки: що входить у суму, а що може
  // додатися. Доти роди виплат різнив колір смужки ліворуч, і його не
  // пояснював ніхто. Суми — з `programBreakdown`, як і в картці.
  const isGuaranteedRow = row => (row.key
    ? isGuaranteedPayment(row.key, program.payments?.[row.key])
    : customBonuses[row.customIndex]?.guaranteed === true);
  // Позначка «Сумується автоматично» переносить виплату в іншу групу — але
  // після «OK», а не з-під пальця: відкрита стоїть там, де її відкрили.
  if (openGroupRef.current.id !== openPayment) {
    const row = paymentRows.find(item => item.id === openPayment);
    openGroupRef.current = { id: openPayment, guaranteed: row ? isGuaranteedRow(row) : false };
  }
  const inSum = row => (row.id === openPayment ? openGroupRef.current.guaranteed : isGuaranteedRow(row));
  const paymentRow = row => (row.key ? knownBonusBlock(row) : customBonusBlock(row));
  const additionalRows = paymentRows.filter(row => !inSum(row));
  const paymentGroups = () => (
    <>
      <div>
        <GroupHead data-testid="program-editor-total">
          <h5>{uiText('Входить у суму', language)}</h5>
          {breakdown?.guaranteed.amount > 0 ? <b>{upToText(sumText(breakdown.guaranteed), breakdown.guaranteed)}</b> : null}
        </GroupHead>
        {breakdown?.hasMonthlyEstimate ? (
          <p data-testid="program-months-hint">{uiText('Вкажіть кількість місяців — інакше рахуємо {months}, і сума буде приблизною', language, { months: DEFAULT_MONTHLY_MONTHS })}</p>
        ) : null}
        <RowList>
          {mainBlock()}
          {paymentRows.filter(inSum).map(paymentRow)}
        </RowList>
      </div>
      {additionalRows.length || hasExtraSum ? (
        <div>
          <GroupHead data-testid="program-editor-max">
            <h5>{uiText('Може додатися', language)}</h5>
            {hasExtraSum ? <span>{uiText('разом до {amount}', language, { amount: sumText(breakdown.max) })}</span> : null}
          </GroupHead>
          <RowList>{additionalRows.map(paymentRow)}</RowList>
        </div>
      ) : null}
    </>
  );

  // Пропозиції «+»: перші кілька на видноті, решта — під «Ще N». Один
  // захований чіп кнопки не вартий — тоді видно всі.
  const offerChips = (group, items, render) => {
    const hidden = items.length > OFFERED_CHIPS + 1 && !moreChips.has(group) ? items.length - OFFERED_CHIPS : 0;
    return (
      <>
        {(hidden ? items.slice(0, OFFERED_CHIPS) : items).map((item, index) => render(item, `${idPrefix}-offer-${group}-${index}`))}
        {hidden ? (
          <AddChip
            type="button"
            onMouseDown={keepFocus}
            onClick={() => {
              setMoreChips(current => new Set(current).add(group));
              focusSoon(`${idPrefix}-offer-${group}-${OFFERED_CHIPS}`, { scroll: false });
            }}
          >
            {uiText('Ще {count}', language, { count: hidden })}
          </AddChip>
        ) : null}
      </>
    );
  };

  // --- вимога ---
  // Рівня («бажано», «індивідуально») і пояснення біля кожної вимоги більше
  // немає: вимога — саме значення. Своє агенція каже власною вимогою внизу.
  const blurActive = () => {
    const active = document.activeElement;
    if (active && typeof active.blur === 'function' && active !== document.body) active.blur();
  };
  const rowOk = (label, onDone) => (
    <OkButton type="button" onMouseDown={keepFocus} aria-label={uiText('Готово: {label}', language, { label })} onClick={() => { blurActive(); onDone(); }}>OK</OkButton>
  );
  const requirementValue = def => {
    const req = program.requirements || {};
    const value = req[def.field];
    if (!requirementFilled(program, def)) return '';
    if (def.kind === 'select') return uiText(def.options.find(option => option.key === value)?.label || '', language);
    if (def.kind === 'groups') return PROGRAM_BLOOD_GROUPS.filter(option => String(value).split(',').includes(option.key)).map(option => option.label).join(', ');
    if (def.kind === 'wish') return listWishChoices(value, def.wish).filter(option => isWishSelected(value, def.wish, option)).map(option => (option.recorded ? option.placeholder : getOptionLabel(option, language))).join(', ');
    if (def.kind === 'higher') return uiText('бажано', language);
    if (def.kind === 'text') return String(value);
    if (def.kind === 'recovery') {
      // Сама лише «після пологів» уже названа вимогою — повторювати нічого.
      if (!req.afterCsectionMonths) return `${req.afterBirthMonths}\u00a0${uiText('міс', language)}`;
      return [
        req.afterBirthMonths ? `${uiText('Після пологів', language)} —\u00a0${req.afterBirthMonths}\u00a0${uiText('міс', language)}` : '',
        `${uiText('Після КР', language)} —\u00a0${req.afterCsectionMonths}\u00a0${uiText('міс', language)}`,
      ].filter(Boolean).join(', ');
    }
    const limit = uiText(['bmi', 'births'].includes(def.key) ? 'до {max}' : 'від {value}', language, { max: value, value });
    return def.unit ? `${limit} ${uiText(def.unit, language)}` : limit;
  };
  // Згорнута вимога — рядком «ІМТ · до 28»: повне поле під кожною розсовувало
  // чотири вимоги на пів екрана. Помилку видно й у згорнутій.
  const collapsedRequirement = ({ key, testId, label, value, error }) => (
    <SummaryRow
      key={key}
      type="button"
      data-testid={testId}
      aria-expanded="false"
      aria-label={uiText('Змінити вимогу: {label}', language, { label: value ? `${label}, ${value}` : label })}
      onClick={() => { setOpenReq(key); focusSoon(`${idPrefix}-req-${key}`, { scroll: false }); }}
    >
      <span>
        {label}
        {error ? <small role="alert" style={{ color: DANGER }}>{uiText(error.text, language, error.vars)}</small> : null}
      </span>
      {value !== undefined ? <em className={error ? 'error' : value ? undefined : 'empty'}>{value || uiText('не вказано', language)}</em> : null}
    </SummaryRow>
  );
  const requirementRow = def => {
    const label = uiText(def.label, language);
    const metaLabel = uiText(PROGRAM_REQUIREMENT_LABELS[def.key], language);
    const inputId = `${idPrefix}-req-${def.key}`;
    const error = def.fields ? def.fields.map(field => errors[field]).find(Boolean) : errors[def.field];
    // Агенція бачить, які області впізнано: лише за ними анкету й відсіємо.
    const recognizedOblasts = def.kind === 'text' ? listExcludedOblasts(program.requirements?.[def.field]) : [];
    const regionHint = def.kind === 'text' && String(program.requirements?.[def.field] || '').trim()
      ? (recognizedOblasts.length
        ? uiText('Відсіємо анкети з областей: {list}', language, { list: recognizedOblasts.join(', ') })
        : uiText('Областей не впізнали — покажемо як текст', language))
      : '';
    if (openReq !== def.key) return collapsedRequirement({ key: def.key, label: metaLabel, value: requirementValue(def), error });
    const clear = () => {
      setOpenReq('');
      const cleared = def.fields
        ? Object.fromEntries(def.fields.map(field => [field, '']))
        : { [def.field]: def.kind === 'select' ? 'any' : '' };
      onChange({ ...program, requirements: { ...program.requirements, ...cleared } });
    };
    const selectedGroups = String(program.requirements?.bloodGroups || '').split(',').filter(Boolean);
    const toggleGroup = key => {
      const next = selectedGroups.includes(key) ? selectedGroups.filter(item => item !== key) : [...selectedGroups, key];
      setReq({ bloodGroups: PROGRAM_BLOOD_GROUPS.map(option => option.key).filter(option => next.includes(option)).join(',') });
    };
    return (
      <ReqRow key={def.key}>
        <ReqHead>
          <label htmlFor={inputId}>{label}</label>
          <RemoveButton type="button" aria-label={uiText('Прибрати вимогу: {label}', language, { label: metaLabel })} onClick={clear}>{uiText('Прибрати', language)}</RemoveButton>
        </ReqHead>
        <ReqControls>
          <div className="value">
            {def.kind === 'select' ? (
              <Select id={inputId} value={program.requirements?.[def.field] || 'any'} onChange={event => setReq({ [def.field]: event.target.value })}>
                {def.options.map(option => <option key={option.key} value={option.key}>{uiText(option.label, language)}</option>)}
              </Select>
            ) : def.kind === 'groups' ? (
              <Segments id={inputId} role="group" aria-label={label}>
                {PROGRAM_BLOOD_GROUPS.map(option => {
                  const on = selectedGroups.includes(option.key);
                  return <Pill key={option.key} type="button" $on={on} aria-pressed={on} onClick={() => toggleGroup(option.key)}>{option.label}</Pill>;
                })}
              </Segments>
            ) : def.kind === 'wish' ? (
              <Segments id={inputId} role="group" aria-label={label}>
                {listWishChoices(program.requirements?.[def.field], def.wish).map(option => {
                  const on = isWishSelected(program.requirements?.[def.field], def.wish, option);
                  return (
                    <Pill key={option.placeholder} type="button" $on={on} aria-pressed={on} onClick={() => setReq({ [def.field]: toggleWish(program.requirements?.[def.field], def.wish, option) })}>
                      {option.recorded ? option.placeholder : getOptionLabel(option, language)}
                    </Pill>
                  );
                })}
              </Segments>
            ) : def.kind === 'recovery' ? (
              <RecoveryRange>
                {[
                  { field: 'afterBirthMonths', label: 'Після пологів' },
                  { field: 'afterCsectionMonths', label: 'Після КР' },
                ].map((item, index) => (
                  <RecoveryPair key={item.field}>
                    <span>{uiText(item.label, language)}</span>
                    <Num
                      id={index === 0 ? inputId : `${inputId}-csection`}
                      $w={52}
                      inputMode="numeric"
                      aria-label={uiText('{label}, місяців', language, { label: uiText(item.label, language) })}
                      placeholder="—"
                      $invalid={Boolean(errors[item.field])}
                      aria-invalid={Boolean(errors[item.field])}
                      value={program.requirements?.[item.field] ?? ''}
                      onChange={event => setReq({ [item.field]: event.target.value })}
                    />
                    <span>{uiText('міс', language)}</span>
                  </RecoveryPair>
                ))}
              </RecoveryRange>
            ) : def.kind === 'higher' ? (
              <Readout id={inputId}>{uiText('Бажано з вищою освітою', language)}</Readout>
            ) : def.kind === 'text' ? (
              <TextInput
                id={inputId}
                value={program.requirements?.[def.field] || ''}
                maxLength={REGIONS_EXCLUDED_MAX_LENGTH}
                placeholder={uiText('Наприклад: Дніпро, Суми, Харків', language)}
                onChange={event => setReq({ [def.field]: event.target.value })}
              />
            ) : (
              <>
                <Num
                  id={inputId}
                  inputMode="decimal"
                  $invalid={Boolean(error)}
                  aria-invalid={Boolean(error)}
                  placeholder="—"
                  value={program.requirements?.[def.field] ?? ''}
                  onChange={event => setReq({ [def.field]: event.target.value })}
                />
                {def.unit ? <span>{uiText(def.unit, language)}</span> : null}
              </>
            )}
          </div>
          {rowOk(metaLabel, () => setOpenReq(''))}
        </ReqControls>
        {error ? <FieldError role="alert">{uiText(error.text, language, error.vars)}</FieldError> : null}
        {def.kind === 'groups' && !selectedGroups.length ? <Readout>{uiText('Нічого не відмічено — підходить будь-яка', language)}</Readout> : null}
        {def.kind === 'text' && regionHint ? <Readout>{regionHint}</Readout> : null}
        {def.kind === 'recovery' ? <Readout>{uiText('Рахуємо від дати останніх пологів в анкеті. Кому ще рано, побачить, з якого місяця програма підійде', language)}</Readout> : null}
        {def.kind === 'wish' ? <Readout>{uiText('Не відсіює: донорка з іншим кольором теж бачить «підходить», а збіг позначено «✓»', language)}</Readout> : null}
      </ReqRow>
    );
  };

  // --- своя вимога ---
  const customRequirements = program.customRequirements || [];
  const setCustomRequirements = next => set({ customRequirements: next });
  const customRequirementRow = (item, index) => {
    const inputId = `${idPrefix}-req-custom-${index}`;
    const label = uiText('Своя вимога {n}', language, { n: index + 1 });
    const rowKey = `custom-${index}`;
    const filled = String(item.text || '').trim();
    if (openReq !== rowKey) return collapsedRequirement({ key: rowKey, testId: 'custom-requirement', label: filled || label, value: filled ? undefined : '' });
    const setItem = patch => setCustomRequirements(customRequirements.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
    return (
      <ReqRow key={inputId} data-testid="custom-requirement">
        <ReqHead>
          <label htmlFor={inputId}>{label}</label>
          <RemoveButton type="button" aria-label={uiText('Прибрати вимогу: {label}', language, { label: item.text || label })} onClick={() => { setOpenReq(''); setCustomRequirements(customRequirements.filter((_, i) => i !== index)); }}>{uiText('Прибрати', language)}</RemoveButton>
        </ReqHead>
        <ReqControls>
          <div className="value">
            <TextInput
              id={inputId}
              value={item.text || ''}
              maxLength={CUSTOM_REQUIREMENT_MAX_LENGTH}
              placeholder={uiText('Наприклад: без татуювань', language)}
              onChange={event => setItem({ text: event.target.value })}
            />
          </div>
          {rowOk(label, () => {
            setOpenReq('');
            if (!filled) setCustomRequirements(customRequirements.filter((_, i) => i !== index));
          })}
        </ReqControls>
      </ReqRow>
    );
  };

  const { ageFrom, ageTo } = program.requirements || {};
  const ageText = (() => {
    if (ageFrom && ageTo) return uiText('{from}–{to} років', language, { from: ageFrom, to: ageTo });
    if (ageTo) return uiText('до {value} років включно', language, { value: ageTo });
    return ageFrom ? uiText('від {value} років', language, { value: ageFrom }) : '';
  })();
  // Порожня вимога стоїть рядком лише відкритою: закрили, не заповнивши, —
  // вона повертається в «Додати вимогу».
  const isRequirementShown = def => requirementFilled(program, def) || openReq === def.key;
  const shownRequirements = requirementDefs.filter(isRequirementShown);
  const offerRank = def => { const rank = REQUIREMENT_OFFER_ORDER[typeKey].indexOf(def.key); return rank < 0 ? REQUIREMENT_DEFS.length : rank; };
  const offeredRequirements = [
    ...requirementDefs.filter(def => !isRequirementShown(def)).sort((a, b) => offerRank(a) - offerRank(b)),
    // Порожня своя вимога стоїть одна: наступна додається, коли цю заповнено.
    ...(customRequirements.length < MAX_CUSTOM_REQUIREMENTS && !customRequirements.some(item => !String(item.text || '').trim()) ? [{ key: 'own', own: true }] : []),
  ];

  // --- як це відбувається ---
  const steps = program.steps || [];
  const setSteps = next => set({ steps: next });
  const stepRow = (item, index) => {
    const inputId = `${idPrefix}-step-${index}`;
    const label = uiText('Крок {n}', language, { n: index + 1 });
    const filled = String(item.text || '').trim();
    if (openStep !== index) {
      return (
        <SummaryRow
          key={inputId}
          type="button"
          data-testid="program-step"
          aria-expanded="false"
          aria-label={uiText('Змінити крок: {label}', language, { label: filled || label })}
          onClick={() => { setOpenStep(index); focusSoon(inputId, { scroll: false }); }}
        >
          <span>
            {filled ? `${index + 1}. ${filled}` : label}
            {item.duration ? <small>{item.duration}</small> : null}
          </span>
          {filled ? null : <em className="empty">{uiText('не вказано', language)}</em>}
        </SummaryRow>
      );
    }
    const setItem = patch => setSteps(steps.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
    return (
      <ReqRow key={inputId} data-testid="program-step">
        <ReqHead>
          <label htmlFor={inputId}>{label}</label>
          <RemoveButton type="button" aria-label={uiText('Прибрати крок: {label}', language, { label: item.text || label })} onClick={() => { setOpenStep(-1); setSteps(steps.filter((_, i) => i !== index)); }}>{uiText('Прибрати', language)}</RemoveButton>
        </ReqHead>
        <ReqControls>
          <div className="value" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <TextInput
              id={inputId}
              value={item.text || ''}
              maxLength={PROGRAM_STEP_MAX_LENGTH}
              placeholder={uiText(index === 0 ? 'Наприклад: знайомство й обстеження' : 'Наприклад: стимуляція, уколи вдома', language)}
              onChange={event => setItem({ text: event.target.value })}
            />
            <TextInput
              value={item.duration || ''}
              maxLength={PROGRAM_STEP_DURATION_MAX_LENGTH}
              aria-label={uiText('Скільки триває', language)}
              placeholder={uiText('Скільки триває: 1–2 дні', language)}
              onChange={event => setItem({ duration: event.target.value })}
            />
          </div>
          {rowOk(label, () => {
            setOpenStep(-1);
            if (!filled && !String(item.duration || '').trim()) setSteps(steps.filter((_, i) => i !== index));
          })}
        </ReqControls>
      </ReqRow>
    );
  };

  const sectionBody = {
    steps: (
      <>
        {steps.length ? <RowList>{steps.map(stepRow)}</RowList> : null}
        <Segments>
          {/* Порожній крок стоїть один: наступний додається, коли цей заповнено. */}
          {steps.length < MAX_PROGRAM_STEPS && !steps.some(item => !String(item.text || '').trim()) ? (
            <AddChip type="button" onMouseDown={keepFocus} onClick={() => { setSteps([...steps, { text: '' }]); setOpenStep(steps.length); focusSoon(`${idPrefix}-step-${steps.length}`); }}>+ {uiText('Крок', language)}</AddChip>
          ) : null}
          {/* Переїзд — тут, а не в «Додатково покривається»: кандидатка
              бачить його в «Як це відбувається», і агенція заповнює там само. */}
          <Pill
            type="button"
            $on={showRelocation}
            aria-pressed={showRelocation}
            onClick={() => (showRelocation ? clearRelocation() : openRelocation())}
          >
            {uiText('Переїзд', language)}
          </Pill>
        </Segments>
        {showRelocation ? (openCoverage === 'relocation' ? (
          <Block data-testid="coverage-relocation">
            <BlockHead>
              <BlockTitle type="button" aria-expanded="true" onClick={() => setOpenCoverage('')}><b>{uiText('Переїзд', language)}</b></BlockTitle>
            </BlockHead>
            <FieldRow>
              <Field id={`${idPrefix}-reloc-when`} label="Коли переїзд" language={language}>
                <TextInput id={`${idPrefix}-reloc-when`} value={relocation.when || ''} maxLength={80} placeholder={uiText(isSurrogacy ? 'Наприклад: з 12 тижня' : 'Наприклад: на 5 днів стимуляції', language)} onChange={event => setRelocation({ when: event.target.value })} />
              </Field>
              <Field id={`${idPrefix}-family`} label="Сімʼя" grow={false} language={language}>
                <Select id={`${idPrefix}-family`} value={relocation.family || ''} onChange={event => setRelocation({ family: event.target.value })}>
                  {PROGRAM_FAMILY_OPTIONS.map(option => <option key={option.key} value={option.key}>{uiText(option.label, language)}</option>)}
                </Select>
              </Field>
            </FieldRow>
            <Field id={`${idPrefix}-reloc-note`} label="Примітка" optional language={language}>
              <TextInput id={`${idPrefix}-reloc-note`} value={relocation.note || ''} maxLength={120} placeholder={uiText(isSurrogacy ? 'Наприклад: квартира біля пологового' : 'Наприклад: квартира біля клініки', language)} onChange={event => setRelocation({ note: event.target.value })} />
            </Field>
            {coverageOkFooter(uiText('Переїзд', language))}
          </Block>
        ) : collapsedCoverage({
          key: 'relocation',
          label: uiText('Переїзд', language),
          details: [
            relocation.when,
            relocation.family ? uiText(PROGRAM_FAMILY_OPTIONS.find(option => option.key === relocation.family)?.label || '', language) : '',
            relocation.note,
          ],
        })) : null}
      </>
    ),
    basic: (
      <>
        <Field label="Кого шукаєте" language={language}>
          <TypeSwitch role="group" aria-label={uiText('Кого шукаєте', language)}>
            {PROGRAM_TYPES.map(key => (
              <button key={key} type="button" aria-pressed={program.type === key} onClick={() => switchType(key)}>
                {uiText(PARENT_SEEKING_OPTIONS.find(option => option.key === key)?.label || PROGRAM_OFFER_LABELS[key], language)}
              </button>
            ))}
          </TypeSwitch>
        </Field>
        {/* Підказка під полем («Країна й місто. Якщо етапи…») і «Старт одразу»
            прибрані як шум на прохання власниці продукту. Уже поставлений
            «Старт одразу» лишається видно, доки його не знято: інакше в
            картці стояла б ознака, якої в редакторі не знайти. */}
        <Field id={`${idPrefix}-location`} label="Місце програми" language={language}>
          <TextInput id={`${idPrefix}-location`} value={program.location || ''} maxLength={80} placeholder={uiText(examples.place, language)} onChange={event => set({ location: event.target.value })} />
        </Field>
        {program.startNow === true ? (
          <CheckRow htmlFor={`${idPrefix}-start`}>
            <input id={`${idPrefix}-start`} type="checkbox" checked onChange={event => set({ startNow: event.target.checked || undefined })} />
            <span>{uiText('Старт одразу', language)}</span>
          </CheckRow>
        ) : null}
        <Field id={`${idPrefix}-note`} label="Коментар організатора" optional language={language}>
          <NoteInput
            id={`${idPrefix}-note`}
            value={program.note || ''}
            aria-invalid={noteLength > PROGRAM_NOTE_MAX_LENGTH}
            placeholder={uiText('Важливе, чого немає серед полів програми', language)}
            onChange={event => set({ note: event.target.value })}
          />
          {/* Без `maxLength`: він мовчки обрізав вставлене оголошення. Тепер
              текст лишається цілим, а лічильник і «Що виправити» кажуть, що
              кінець не збережеться. */}
          {noteLength > PROGRAM_NOTE_MAX_LENGTH * 0.8 ? (
            <Readout style={noteLength > PROGRAM_NOTE_MAX_LENGTH ? { color: DANGER } : undefined}>
              {noteLength} / {PROGRAM_NOTE_MAX_LENGTH}
            </Readout>
          ) : null}
        </Field>
      </>
    ),
    payments: (
      <>
        {paymentGroups()}
        {unpricedPayments.length ? <RowList>
          {unpricedPayments.map((item, index) => {
          const inputId = `${idPrefix}-unpriced-${index}`;
          const label = uiText('Виплата без суми {n}', language, { n: index + 1 });
          const unclear = String(item || '').trim() !== '' && !isMeaningfulPaymentLabel(item);
          return (
            <ReqRow key={inputId} data-testid="unpriced-payment">
              <ReqHead>
                <label htmlFor={inputId}>{label}</label>
                <RemoveButton type="button" aria-label={uiText('Прибрати: {label}', language, { label: item || label })} onClick={() => setUnpricedPayments(unpricedPayments.filter((_, i) => i !== index))}>{uiText('Прибрати', language)}</RemoveButton>
              </ReqHead>
              <TextInput
                id={inputId}
                value={item}
                maxLength={UNPRICED_PAYMENT_MAX_LENGTH}
                aria-invalid={unclear || undefined}
                placeholder={uiText('Наприклад: добові до переносу', language)}
                onChange={event => setUnpricedPayments(unpricedPayments.map((entry, i) => (i === index ? event.target.value : entry)))}
              />
              {unclear ? <Readout>{uiText('Назвіть виплату словами, щонайменше 3 літери', language)}</Readout> : null}
            </ReqRow>
          );
        })}
        </RowList> : null}
        <Field label="Додати виплату" language={language}>
          <Segments>
            {offerChips('payments', extraFields.filter(field => !isShown(field.key)), (field, id) => (
              <AddChip id={id} key={field.key} type="button" aria-label={uiText('Додати доплату: {label}', language, { label: uiText(field.label, language) })} onMouseDown={keepFocus} onClick={() => addKnownPayment(field.key)}>+ {uiText(field.label, language)}</AddChip>
            ))}
            {/* Порожній рядок стоїть один: наступний додається, коли цей заповнено. */}
            {customBonuses.some(blankRow) ? null : (
              <AddChip type="button" onMouseDown={keepFocus} onClick={addCustomPayment}>
                + {uiText('Інша доплата', language)}
              </AddChip>
            )}
            {unpricedPayments.length < MAX_UNPRICED_PAYMENTS && !unpricedPayments.some(item => !String(item || '').trim()) ? (
              <AddChip type="button" onMouseDown={keepFocus} onClick={() => { setUnpricedPayments([...unpricedPayments, '']); focusSoon(`${idPrefix}-unpriced-${unpricedPayments.length}`); }}>+ {uiText('Виплата без суми', language)}</AddChip>
            ) : null}
          </Segments>
        </Field>
        {legacyTotal ? (
          <Readout>
            {uiText('Стара загальна сума {amount} більше не показується', language, { amount: money(legacyTotal.amount, legacyTotal.currency) })}{' '}
            <SmallButton type="button" onClick={removeLegacyTotal}>{uiText('Прибрати', language)}</SmallButton>
          </Readout>
        ) : null}
      </>
    ),
    requirements: (
      <>
        <RowList>
          {openReq === 'age' ? (
            <ReqRow>
              <ReqHead><span className="label">{uiText('Вік, років', language)}</span></ReqHead>
              <ReqControls>
                <Range className="value">
                  <Num
                    id={`${idPrefix}-req-age`}
                    $w={58}
                    inputMode="numeric"
                    aria-label={uiText('Вік від', language)}
                    placeholder={uiText('від', language)}
                    $invalid={Boolean(errors.ageFrom)}
                    aria-invalid={Boolean(errors.ageFrom)}
                    value={program.requirements?.ageFrom ?? ''}
                    onChange={event => setReq({ ageFrom: event.target.value })}
                  />
                  <span>—</span>
                  <Num
                    $w={58}
                    inputMode="numeric"
                    aria-label={uiText('Вік до', language)}
                    placeholder={uiText('до', language)}
                    $invalid={Boolean(errors.ageTo)}
                    aria-invalid={Boolean(errors.ageTo)}
                    value={program.requirements?.ageTo ?? ''}
                    onChange={event => setReq({ ageTo: event.target.value })}
                  />
                </Range>
                {rowOk(uiText('Вік', language), () => setOpenReq(''))}
              </ReqControls>
              {errors.ageFrom || errors.ageTo ? <FieldError role="alert">{uiText((errors.ageFrom || errors.ageTo).text, language, (errors.ageFrom || errors.ageTo).vars)}</FieldError> : null}
            </ReqRow>
          ) : collapsedRequirement({
            key: 'age',
            label: uiText('Вік', language),
            value: ageText,
            error: errors.ageFrom || errors.ageTo,
          })}
          {shownRequirements.map(requirementRow)}
          {customRequirements.map(customRequirementRow)}
        </RowList>
        <Field label="Додати вимогу" language={language}>
          <Segments>
            {offerChips('requirements', offeredRequirements, (def, id) => (def.own ? (
              <AddChip type="button" key="own" id={id} onMouseDown={keepFocus} onClick={() => { setCustomRequirements([...customRequirements, { text: '' }]); setOpenReq(`custom-${customRequirements.length}`); focusSoon(`${idPrefix}-req-custom-${customRequirements.length}`); }}>+ {uiText('Своя вимога', language)}</AddChip>
            ) : (
              <AddChip key={def.key} id={id} type="button" onClick={() => { setOpenReq(def.key); if (def.kind === 'higher') setReq({ education: 'higher' }); focusSoon(`${idPrefix}-req-${def.key}`); }}>+ {uiText(PROGRAM_REQUIREMENT_LABELS[def.key], language)}</AddChip>
            )))}
          </Segments>
        </Field>
      </>
    ),
    coverage: (
      <>
        {/* Витрати й гарантії — окремими питаннями, як і в картці: «що
            оплатите» і «чим захищаєте». Переїзд — у «Як це відбувається». */}
        {[
          { key: 'expenses', label: 'Що покриваєте й пропонуєте', options: coverageOptions.filter(option => !PROGRAM_SUPPORT_COVERAGE.includes(option.key)) },
          { key: 'support', label: 'Гарантії й супровід', options: coverageOptions.filter(option => PROGRAM_SUPPORT_COVERAGE.includes(option.key)) },
        ].map(group => (
          <Field key={group.key} label={group.label} language={language}>
            <Segments>
              {group.options.map(option => {
                const on = (program.coverage || []).includes(option.key);
                return (
                  <Pill
                    key={option.key}
                    type="button"
                    $on={on}
                    aria-pressed={on}
                    onClick={() => set({ coverage: on ? program.coverage.filter(key => key !== option.key) : [...(program.coverage || []), option.key] })}
                  >
                    {uiText(option.label, language)}
                  </Pill>
                );
              })}
            </Segments>
          </Field>
        ))}
        <RowList>
        {coverageKeys.map(key => {
          const option = PROGRAM_COVERAGE_OPTIONS.find(item => item.key === key);
          if (!option) return null;
          const detail = coverageDetails[key] || {};
          const label = uiText(option.label, language);
          const guarantee = PROGRAM_SUPPORT_COVERAGE.includes(key);
          const shown = revealed.has(`cov:${key}`) || Object.keys(detail).length > 0;
          if (!shown) return null;
          if (openCoverage !== key) {
            const mode = PROGRAM_COVERAGE_MODES.find(item => item.key === detail.mode);
            const per = PROGRAM_COVERAGE_PER.find(item => item.key === (detail.per || 'total'));
            return collapsedCoverage({
              key,
              label,
              details: guarantee ? [detail.note] : [
                mode ? uiText(mode.label, language) : '',
                hasMoney(detail.limit) ? `${uiText('до', language)} ${money(Number(detail.limit.amount), detail.limit.currency || currency)} ${uiText(per?.label || '', language)}`.trim() : '',
                detail.note,
              ],
            });
          }
          return (
            <Block key={key} data-testid={`coverage-${key}`}>
              <BlockHead>
                <BlockTitle type="button" aria-expanded="true" onClick={() => setOpenCoverage('')}><b>{label}</b></BlockTitle>
              </BlockHead>
              {/* Гарантії (договір, супровід) — без «як покриваєте» й межі:
                  це не витрата, тож лише примітка. */}
              {guarantee ? null : (
              <FieldRow>
                <Field id={`${idPrefix}-cov-${key}-mode`} label="Як покриваєте" language={language}>
                  <Select id={`${idPrefix}-cov-${key}-mode`} aria-label={uiText('Як покриваєте: {label}', language, { label })} value={detail.mode || ''} onChange={event => setCoverageDetail(key, { mode: event.target.value || undefined })}>
                    <option value="">{uiText('не вказано', language)}</option>
                    {PROGRAM_COVERAGE_MODES.map(item => <option key={item.key} value={item.key}>{uiText(item.label, language)}</option>)}
                  </Select>
                </Field>
                <Field id={`${idPrefix}-cov-${key}-limit`} label="Межа" optional language={language}>
                  <MoneyInput compact id={`${idPrefix}-cov-${key}-limit`} language={language} rates={rates} ariaLabel={uiText('Межа: {label}', language, { label })} placeholder={uiText('межа', language)} value={detail.limit} onChange={next => setCoverageDetail(key, { limit: next || undefined })} />
                </Field>
                {detail.limit ? (
                  <Field id={`${idPrefix}-cov-${key}-per`} label="За який час" grow={false} language={language}>
                    <Select id={`${idPrefix}-cov-${key}-per`} value={detail.per || 'total'} onChange={event => setCoverageDetail(key, { per: event.target.value })}>
                      {PROGRAM_COVERAGE_PER.map(per => <option key={per.key} value={per.key}>{uiText(per.label, language)}</option>)}
                    </Select>
                  </Field>
                ) : null}
              </FieldRow>
              )}
              <Field id={`${idPrefix}-cov-${key}-note`} label="Примітка" optional language={language}>
                <TextInput id={`${idPrefix}-cov-${key}-note`} value={detail.note || ''} maxLength={120} placeholder={uiText(coverageNoteExample(key, isSurrogacy), language)} onChange={event => setCoverageDetail(key, { note: event.target.value })} />
              </Field>
              {coverageOkFooter(label)}
            </Block>
          );
        })}
        </RowList>
        {coverageKeys.some(key => !revealed.has(`cov:${key}`) && !Object.keys(coverageDetails[key] || {}).length) ? (
          pickCoverageDetail ? (
            // Без питання над ними чіпи «+ Проїзд», «+ Житло» стояли просто під
            // уже відміченими «✓ Проїзд», «✓ Житло» і читались як «додати ще
            // раз». Тепер вибір підписаний і має вихід.
            <Field label="Уточніть, як саме покриваєте:" language={language}>
              <Segments>
                {coverageKeys.filter(key => !revealed.has(`cov:${key}`) && !Object.keys(coverageDetails[key] || {}).length).map(key => {
                  const option = PROGRAM_COVERAGE_OPTIONS.find(item => item.key === key);
                  return option ? (
                    <AddChip
                      key={key}
                      type="button"
                      aria-label={uiText('Уточнити: {label}', language, { label: uiText(option.label, language) })}
                      onClick={() => { reveal(`cov:${key}`); setOpenCoverage(key); setPickCoverageDetail(false); focusSoon(`${idPrefix}-cov-${key}-${PROGRAM_SUPPORT_COVERAGE.includes(key) ? 'note' : 'mode'}`); }}
                    >
                      {uiText(option.label, language)}
                    </AddChip>
                  ) : null;
                })}
                <LinkButton type="button" onClick={() => setPickCoverageDetail(false)}>{uiText('Не уточнювати', language)}</LinkButton>
              </Segments>
            </Field>
          ) : (
            <Segments>
              <AddChip type="button" onClick={() => setPickCoverageDetail(true)}>+ {uiText('Як саме покриваєте', language)}</AddChip>
            </Segments>
          )
        ) : null}

        {customCoverage.length ? <RowList>{customCoverage.map((item, index) => {
          const inputId = `${idPrefix}-cov-custom-${index}`;
          const label = uiText('Свій варіант {n}', language, { n: index + 1 });
          return (
            <ReqRow key={inputId} data-testid="custom-coverage">
              <ReqHead>
                <label htmlFor={inputId}>{label}</label>
                <RemoveButton type="button" aria-label={uiText('Прибрати: {label}', language, { label: item || label })} onClick={() => setCustomCoverage(customCoverage.filter((_, i) => i !== index))}>{uiText('Прибрати', language)}</RemoveButton>
              </ReqHead>
              <TextInput
                id={inputId}
                value={item}
                maxLength={CUSTOM_COVERAGE_MAX_LENGTH}
                placeholder={uiText(isSurrogacy ? 'Наприклад: телефон у подарунок' : 'Наприклад: аванс на старті', language)}
                onChange={event => setCustomCoverage(customCoverage.map((entry, i) => (i === index ? event.target.value : entry)))}
              />
            </ReqRow>
          );
        })}</RowList> : null}
        <Segments>
          {/* Порожній свій пункт стоїть один: наступний додається, коли цей заповнено. */}
          {customCoverage.length < MAX_CUSTOM_COVERAGE && !customCoverage.some(item => !String(item || '').trim()) ? (
            <AddChip type="button" onMouseDown={keepFocus} onClick={() => { setCustomCoverage([...customCoverage, '']); focusSoon(`${idPrefix}-cov-custom-${customCoverage.length}`); }}>+ {uiText('Свій варіант: подарунок, аванс…', language)}</AddChip>
          ) : null}
        </Segments>
      </>
    ),
  };

  return (
    <Body>
      <Toolbar ref={tabsRef} $empty={!SAVE_LABELS[saveState]}>
        <ModeTabs role="tablist" aria-label={uiText('Режим', language)}>
          <button type="button" role="tab" aria-selected={mode === 'edit'} onClick={() => switchMode('edit')}>{uiText('Редагування', language)}</button>
          <button type="button" role="tab" aria-selected={mode === 'preview'} onClick={() => switchMode('preview')}>{uiText('Перегляд', language)}</button>
        </ModeTabs>
        {SAVE_LABELS[saveState] ? <SaveState $state={saveState} role="status">{uiText(SAVE_LABELS[saveState], language)}</SaveState> : null}
      </Toolbar>

      <FormColumn $hiddenOnMobile={mode !== 'edit'}>
        {issues.length ? (
          <Issues aria-label={uiText('Що виправити', language)}>
            {issues.map(issue => <li key={issue}>{uiText(issue, language, { max: PROGRAM_NOTE_MAX_LENGTH })}</li>)}
          </Issues>
        ) : null}
        {SECTIONS.map(section => (
          <CollapsibleSection
            key={section.key}
            sectionKey={section.key}
            idPrefix={idPrefix}
            title={section.title}
            summary={summaries[section.key]}
            open={openSection === section.key}
            onToggle={event => toggleSection(section.key, event)}
            language={language}
          >
            {sectionBody[section.key]}
          </CollapsibleSection>
        ))}
      </FormColumn>

      <PreviewColumn $hiddenOnMobile={mode !== 'preview'} aria-label={uiText('Як побачать у стрічці', language)}>
        <PreviewHead>
          <PreviewLabel>{uiText('Так програму побачать у стрічці', language)}</PreviewLabel>
          <ProgramCurrencySwitch value={previewCurrency || currency} onChange={setPreviewCurrency} language={language} />
        </PreviewHead>
        {normalized && isProgramPresentable(normalized) ? (
          <div data-testid="program-card">
            <ProgramPreview program={normalized} rates={rates} language={language} displayCurrency={previewCurrency || currency} />
          </div>
        ) : (
          <EmptyState>
            <b>{uiText('Поки що нічого показати', language)}</b>
            {uiText('Вкажіть місце, виплату чи умови — і програма з’явиться в стрічці.', language)}
          </EmptyState>
        )}
      </PreviewColumn>
    </Body>
  );
};

const nextProgramId = existing => {
  const taken = new Set(existing.map(program => program.id));
  let id = `p${Date.now().toString(36)}`;
  while (taken.has(id)) id = `${id}x`;
  return id;
};

const listEditablePrograms = programs => listPrograms(programs, { includeHidden: true }).map(program => ({ ...program }));

// Автозбереження каже про себе лише тоді, коли щось пішло не так. «Збережено»
// після кожного дотику було третьою міткою поруч зі станом програми й нічого
// не означало: записує кожна правка, а успіх — звичайний випадок. Відмова й
// частковий запис — інша річ: набране лишилось лише в цьому браузері.
const PROGRAM_START_LABELS = Object.freeze({ ed: 'Для донорки ооцитів', sm: 'Для сурогатної мами' });

const SAVE_LABELS = Object.freeze({
  failed: 'Поки лише в цьому браузері',
});

export const ProgramsEditor = ({ programs, onSave, language, rates, suggestions = null, profilePublished, profileSharedWithLiked = false, onEditingChange, optional = false }) => {
  const [draft, setDraft] = useState(() => listEditablePrograms(programs));
  const [openId, setOpenId] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [saveState, setSaveState] = useState('');
  const timerRef = useRef(null);
  const draftRef = useRef(draft);
  const dirtyRef = useRef(false);
  const mountedRef = useRef(true);
  const saveSeqRef = useRef(0);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const lastSavedRef = useRef(JSON.stringify(programsToRecord(programs)));

  // Анкета читається асинхронно, тож програми можуть приїхати вже після
  // монтування. Підхоплюється лише зміна **ззовні** — не відлуння власного
  // збереження: інакше нормалізоване значення («3» у віці — ще не вік)
  // перетирало б поле, яке людина саме набирає.
  const incoming = JSON.stringify(programsToRecord(programs));
  useEffect(() => {
    if (incoming === lastSavedRef.current || dirtyRef.current) return;
    lastSavedRef.current = incoming;
    const next = listEditablePrograms(programs);
    draftRef.current = next;
    setDraft(next);
  }, [incoming]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const record = programsToRecord(draftRef.current);
    lastSavedRef.current = JSON.stringify(record);
    const result = onSaveRef.current(Object.keys(record).length ? record : null);
    // `onSave` може повернути проміс із тим, чи прийняла база запис: тоді
    // стан запису видно вгорі. Без проміса стану не вигадуємо. Відповідь
    // старішого запису, що приїхала після новішого, стан не перебиває.
    if (!result || typeof result.then !== 'function') return;
    saveSeqRef.current += 1;
    const seq = saveSeqRef.current;
    if (mountedRef.current) setSaveState('saving');
    result.then(ok => {
      if (mountedRef.current && seq === saveSeqRef.current) setSaveState(ok === false ? 'failed' : 'saved');
    });
  };

  // Закрита вкладка не розмонтовує компонента, тож останні 0,7 с набраного
  // (`SAVE_DELAY_MS`) інакше губились би разом із нею: `pagehide` записує
  // відкладене одразу.
  useEffect(() => {
    // StrictMode у розробці знімає й ставить ефект ще раз — позначка мусить
    // повертатись, інакше стан запису не показувався б ніколи.
    mountedRef.current = true;
    const onPageHide = () => flush();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      mountedRef.current = false;
      flush();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const update = next => {
    draftRef.current = next;
    dirtyRef.current = true;
    setDraft(next);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flush, SAVE_DELAY_MS);
  };

  // Відкрита (чи щойно згорнута) програма стає під палець. Відкриття нової
  // згортає попередню, і сторінка над нею коротшає на висоту цілої форми:
  // браузер без scroll anchoring (Safari) лишав людину посеред «Соцмереж», а
  // нової програми не було видно взагалі.
  const scrollTargetRef = useRef('');
  useEffect(() => {
    const id = scrollTargetRef.current;
    if (!id) return;
    scrollTargetRef.current = '';
    const node = document.querySelector(`[data-program-box="${id}"]`);
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  const openProgram = id => {
    scrollTargetRef.current = id;
    setOpenId(id);
  };
  const collapseProgram = id => {
    flush();
    scrollTargetRef.current = id;
    setOpenId('');
  };

  const add = type => {
    const program = createEmptyProgram(type, nextProgramId(draft));
    update([...draft, program]);
    openProgram(program.id);
  };

  const duplicate = program => {
    const copy = { ...program, id: nextProgramId(draft), hidden: false };
    update([...draft, copy]);
    openProgram(copy.id);
  };

  // Порядок — це порядок у записі (`programsToRecord` ставить `order` за
  // позицією), тож пересунути програму означає переставити її в масиві.
  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    const next = [...draft];
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  };

  // Відкрита програма — це редагування: сторінка стискає свою липку панель
  // прогресу, щоб та не забирала пів екрана телефона над полями.
  useEffect(() => {
    onEditingChange?.(Boolean(openId));
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onEditingChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleHidden = program => update(draft.map(item => (item.id === program.id ? { ...item, hidden: !item.hidden } : item)));

  return (
    <Wrap>
      {/* Стан запису стоїть у рядку вкладок відкритої програми; без відкритої — тут. */}
      {SAVE_LABELS[saveState] && !openId ? (
        <SaveState $state={saveState} role="status">{uiText(SAVE_LABELS[saveState], language)}</SaveState>
      ) : null}
      {!draft.length ? (
        // Тип обирають першим дотиком: одна кнопка «Додати програму» завжди
        // заводила донорську, навіть батькам, які шукають сурогатну маму.
        <StartBox>
          <h4>{uiText('Що ви пропонуєте?', language)}</h4>
          <p>
            {uiText('Сума, вимоги й витрати, які ви оплачуєте. Це побачать у вашій картці.', language)}
            {optional ? ` ${uiText('Можна заповнити пізніше.', language)}` : ''}
          </p>
          {PROGRAM_TYPES.map(type => (
            <StartButton key={type} type="button" onClick={() => add(type)}>
              {uiText(PROGRAM_START_LABELS[type], language)}
              <FiPlus size={20} aria-hidden="true" />
            </StartButton>
          ))}
        </StartBox>
      ) : null}
      {draft.map((program, index) => {
        const open = openId === program.id;
        const status = programStatus(program, { profilePublished, profileSharedWithLiked });
        const problem = programProblem(program);
        const pay = headPay(program, language);
        return (
          <ProgramBox key={program.id} data-testid="program-editor" data-program-box={program.id} $hidden={program.hidden}>
            <ProgramHead style={program.hidden ? { opacity: 0.75 } : undefined}>
              <HeadText type="button" aria-expanded={open} onClick={() => { flush(); if (open) setOpenId(''); else openProgram(program.id); }}>
                <b>{uiText(PROGRAM_OFFER_LABELS[program.type], language)}</b>
                <span>
                  {program.location || pay ? <em>{formatProgramPlace(program.location)}{program.location && pay ? ' · ' : ''}{pay ? <strong>{pay}</strong> : null}</em> : null}
                  <Status $tone={status.tone} data-testid="program-status">{uiText(status.label, language)}</Status>
                  {problem ? <Problem>{uiText(problem, language)}</Problem> : null}
                </span>
              </HeadText>
              {confirmDeleteId === program.id ? null : (
                <ProgramActionsMenu label={uiText('Дії програми', language)}>
                  {draft.length > 1 ? (
                    <>
                      <SmallButton type="button" disabled={index === 0} onClick={() => move(index, -1)}>↑ {uiText('Вище', language)}</SmallButton>
                      <SmallButton type="button" disabled={index === draft.length - 1} onClick={() => move(index, 1)}>↓ {uiText('Нижче', language)}</SmallButton>
                    </>
                  ) : null}
                  <SmallButton type="button" aria-pressed={Boolean(program.hidden)} onClick={() => toggleHidden(program)}>
                    {uiText(program.hidden ? 'Показати' : 'Сховати', language)}
                  </SmallButton>
                  <SmallButton type="button" onClick={() => duplicate(program)} disabled={draft.length >= MAX_PROGRAMS}>{uiText('Створити копію', language)}</SmallButton>
                  <SmallButton type="button" $danger onClick={() => setConfirmDeleteId(program.id)}>{uiText('Видалити програму', language)}</SmallButton>
                </ProgramActionsMenu>
              )}
              {/* Стрілки ▼ тут більше немає: вона не натискалась, а виглядала
                  кнопкою. Розгортає програму натиск на її назву, а «⋮» став
                  на місце стрілки, у правий край. */}
            </ProgramHead>
            {confirmDeleteId === program.id ? (
              <ConfirmRow role="alertdialog" aria-label={uiText('Видалити програму?', language)}>
                <span>{uiText('Видалити програму? Відновити її не вийде.', language)}</span>
                <SmallButton type="button" autoFocus onClick={() => setConfirmDeleteId('')}>{uiText('Не видаляти', language)}</SmallButton>
                <SmallButton
                  type="button"
                  $danger
                  onClick={() => {
                    update(draft.filter(item => item.id !== program.id));
                    setConfirmDeleteId('');
                    if (openId === program.id) setOpenId('');
                  }}
                >
                  {uiText('Так, видалити', language)}
                </SmallButton>
              </ConfirmRow>
            ) : null}
            {open ? (
              <ProgramForm
                program={program}
                language={language}
                rates={rates}
                suggestions={suggestions}
                saveState={saveState}
                onChange={next => update(draft.map(item => (item.id === program.id ? next : item)))}
              />
            ) : null}
            {open ? (
              <ProgramFooter>
                <CollapseButton type="button" onClick={() => collapseProgram(program.id)}>
                  {uiText('Готово — згорнути програму', language)}
                </CollapseButton>
              </ProgramFooter>
            ) : null}
          </ProgramBox>
        );
      })}
      {draft.length && draft.length < MAX_PROGRAMS ? (
        <AddProgram type="button" onClick={() => add(draft[draft.length - 1].type)}>
          {/* «Ще одну», бо голе «Додати програму» під заведеною читалось як
              «зберегти цю». Тип — як у попередньої: агенція веде їх серіями. */}
          + {uiText('Додати ще одну програму', language)}
        </AddProgram>
      ) : null}
    </Wrap>
  );
};

export default ProgramsEditor;
