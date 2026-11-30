// Documents - admin page for generating legal/client statements (PDF + Word) from bilingual
// paragraph templates filled with a case's party data. Architecturally a sibling of the Invoice
// Builder: same React + Firebase approach, same ivory/beige + bronze design system, same
// page-scoped --km-* palette override. Data lives on the backend under documentsBuilder/*:
// parties + cases, paragraph templates, and a settings record (favourite formatting values +
// recently used cases). Clinic logo files live directly in Firebase Storage by clinic id.
import React, {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import toast from 'react-hot-toast';
import { get, ref, set, update } from 'firebase/database';
import { FaAlignCenter, FaAlignJustify, FaAlignLeft, FaAlignRight, FaBold, FaChevronDown, FaChevronUp, FaCode, FaCog, FaFilePdf, FaFileWord, FaHeart, FaItalic, FaLink, FaMagic, FaPlus, FaSearch, FaSlidersH, FaSyncAlt, FaTrash, FaUnlink, FaUpload } from 'react-icons/fa';
import { saveAs } from 'file-saver';
import designTokens from '../data/designTokens.json';
import { auth, database, deleteStorageFile, getStorageFileDataUrl, listStorageFolderFileNames, uploadFileToStorageFolder } from './config';
import { isInvoiceBuilderUid } from 'utils/accessLevel';
import { reencodePdfImageDataUrl } from 'utils/pdfImageEncoding';
import { Link } from 'react-router-dom';
import PageNavMenu from './PageNavMenu';
import CaseSwitcher, { buildInitials, pluralUk } from './CaseSwitcher';
import { Header, HeaderActions, HeaderActionsRow } from './AdminPageHeader';
import VariablePickerModal from './DocumentsVariablePickerModal';
import DocumentsPdfPreview from './DocumentsPdfPreview';
import { useAutoResize } from '../hooks/useAutoResize';
import {
  DEFAULT_DOC_FORMATTING,
  DOCUMENTS_CASES_PATH,
  DOCUMENTS_PARTIES_PATH,
  DOCUMENTS_SETTINGS_PATH,
  DOCUMENTS_TEMPLATES_PATH,
  DOCUMENT_LAYOUTS,
  PARTY_COLLECTIONS,
  applyLogoLayoutAssignment,
  applyResolvedTextEdit,
  beforeTitleScope,
  buildCaseLabel,
  buildCaseTitleParts,
  buildLegacyPartnerClinicsMigrationPatch,
  buildDocumentsFileName,
  buildGeneratedDocument,
  clinicLogoDbPath,
  clinicLogoEntriesToBackend,
  clinicLogoStorageFilePath,
  clinicLogoStorageFolder,
  DEFAULT_SIGNER_BLOCK_OFFSET_PERCENT,
  describeDocumentSaveError,
  diffDocFormattingOverrides,
  emptyDocumentsCatalog,
  fillPlaceholders,
  getClinicLogo,
  getEffectiveDocLayout,
  getEffectiveLayoutV2BlockAlign,
  getEffectiveLayoutV2FieldLineValueAlign,
  getEffectiveParagraphAlign,
  getEffectiveTitleAlign,
  getLayoutLang,
  getParagraphStyle,
  getParagraphType,
  getTemplateLogoType,
  getTemplateReferencedPaths,
  getTemplateScopeRecord,
  getTemplateScopeText,
  isBilingualLayout,
  isLayoutV2Template,
  isNotarialDocument,
  isOfficialFormStyle,
  listEmptyPrintedLanguages,
  isSingleLanguageTwoColumnLayout,
  layoutV2LabelScope,
  layoutV2Scope,
  mapResolvedSelectionToRaw,
  legacyClinicLogoStorageFilePath,
  legacyClinicLogoStorageFolder,
  mergeDocumentsCatalog,
  nextParagraphAlign,
  normalizeDocFormatting,
  normalizeDocumentsCatalog,
  normalizeDocumentsSettings,
  withDocumentIndentForAllParagraphs,
  OFFICIAL_FORM_FORMATTING,
  orderCasesByRecent,
  orderRecordsByRecentIds,
  paragraphScope,
  parseDocumentsTechnicalInput,
  parseFormattedRuns,
  plainTextOf,
  resolveCaseContext,
  resolveEffectiveDocFormatting,
  resolveMergedRecordsForPersistence,
  stripUndefinedDeep,
  TITLE_SCOPE,
  toArray,
  toggleInlineFormat,
  toggleRawInlineMarker,
  upsertRecentCaseId,
  upsertRecentId,
  validateBirthRegistrationCase,
  validateCaseRecord,
  validateDocumentTemplate,
  withTemplateScopeStyle,
  withTemplateScopeText,
} from './documentsCatalogUtils';

// Same stale-chunk detection as the Invoice Builder: a failed dynamic chunk means the deployed
// build changed under this tab, and the fix is a refresh - not the raw webpack error.
const isStaleChunkError = error => /loading (?:css )?chunk|chunkloaderror/i.test(`${error?.name || ''} ${error?.message || ''}`);
const STALE_APP_MESSAGE = 'The app has been updated since this page was opened. Refresh the page and try again.';

const MAX_LOGO_FILE_BYTES = 1024 * 1024;

// The two layout tags a logo variant can be assigned to (one tap on the variant row). Which
// variant a document actually uses is decided by the template itself, not by the page's column
// mode: a {{logo}} paragraph uses the '1col' variant (compact, duplicated above each visible
// language column); a {{logo-long}} paragraph uses the '2col' variant (one shared full-width
// logo, never duplicated). A template with neither token renders no logo at all.
const LOGO_LAYOUT_OPTIONS = [
  { tag: '1col', label: '{{logo}}', title: 'Use this variant for the {{logo}} token - compact, duplicated above each language column' },
  { tag: '2col', label: '{{logo-long}}', title: 'Use this variant for the {{logo-long}} token - one shared full-width logo' },
];

// Which token a letterhead block's own image column draws (batch 29 §2) - distinct from
// LOGO_LAYOUT_OPTIONS above, which assigns an uploaded logo *file* to a layout tag, not which
// token a specific document's block uses.
const LOGO_VARIANT_TOKENS = [
  { token: 'logo', label: '{{logo}}' },
  { token: 'logo-long', label: '{{logo-long}}' },
];

// Mobile admins can't easily reach the browser devtools console, so every Storage failure below
// is folded into the on-screen message with the real Firebase/network error code - "see the
// browser console" alone leaves them stuck with no way to report what actually went wrong.
const describeStorageError = error =>
  `${error?.code || error?.name || 'error'}: ${error?.message || String(error)}`.trim();

// --- Layout shell (mirrors InvoiceBuilderPage's page-scoped palette) -------------------------

const Page = styled.main`
  --km-bg: #EFE9DD;
  --km-card: ${designTokens.color.paper};
  --km-text: ${designTokens.color.docInk};
  --km-muted: ${designTokens.color.inkSoft};
  --km-border: ${designTokens.color.docLine};
  --km-accent: ${designTokens.color.bronze};
  --km-accent-mid: #C6A671;
  --km-accent-light: rgba(162, 121, 63, 0.12);
  --km-danger: #B3523F;
  --km-danger-border: rgba(179, 82, 63, 0.35);
  --km-font: 'Inter', sans-serif;
  --km-font-display: 'Fraunces', serif;

  min-height: 100vh;
  background: var(--km-bg);
  color: var(--km-text);
  padding: 16px 12px 72px;
  font-family: var(--km-font);
  font-size: 13px;
`;

const Shell = styled.div`
  width: min(100%, 880px);
  margin: 0 auto;
`;

const Eyebrow = styled.div`
  color: var(--km-accent);
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.14em;
  margin-bottom: 2px;
  text-transform: uppercase;
`;

const Title = styled.h1`
  margin: 0;
  font-family: var(--km-font-display);
  font-size: clamp(20px, 4vw, 27px);
  line-height: 1.05;
  letter-spacing: -0.02em;
`;

const MiniButton = styled.button`
  border: 1px solid var(--km-border);
  background: var(--km-card);
  color: var(--km-text);
  border-radius: 6px;
  min-height: 30px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: ${({ disabled }) => (disabled ? 'not-allowed' : 'pointer')};
  opacity: ${({ disabled }) => (disabled ? 0.55 : 1)};
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;

  &:hover:not(:disabled) {
    border-color: var(--km-accent);
    color: var(--km-accent);
  }
`;

const PrimaryMiniButton = styled(MiniButton)`
  border: none;
  color: #fff;
  background: linear-gradient(135deg, var(--km-accent) 0%, var(--km-accent-mid) 100%);

  &:hover:not(:disabled) {
    color: #fff;
    filter: brightness(1.05);
  }
`;

const SmallButton = styled(MiniButton)`
  min-height: 24px;
  padding: 3px 9px;
  font-size: 10.5px;
  border-radius: 5px;
`;

const DangerButton = styled(SmallButton)`
  border-color: var(--km-danger-border);
  color: var(--km-danger);

  &:hover:not(:disabled) {
    border-color: var(--km-danger);
    color: var(--km-danger);
  }
`;

const Section = styled.section`
  background: var(--km-card);
  border: 1px solid var(--km-border);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 12px;
`;

const SectionHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
`;

const SectionTitle = styled.h2`
  margin: 0;
  font-family: var(--km-font-display);
  font-size: 15px;
  letter-spacing: -0.01em;
`;

// Блок кейса під CaseSwitcher: плитки «Сурогатна мама / Клініка», вибір дитини, незаповнене.
const CaseTiles = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
`;

const CaseTile = styled.div`
  min-width: 0;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--km-fill);
`;

const CaseTileLabel = styled.div`
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--km-muted);
`;

const CaseTileValue = styled.div`
  margin-top: 2px;
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
`;

const ChildSegments = styled.div`
  display: flex;
  padding: 3px;
  gap: 3px;
  border-radius: 10px;
  background: var(--km-fill);
`;

const ChildSegment = styled.button`
  flex: 1 1 0;
  padding: 6px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--km-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  &[aria-pressed='true'] { background: var(--km-card, #fff); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }
  &:focus-visible { outline: 2px solid var(--km-accent); outline-offset: 1px; }
`;

const ChecklistBox = styled.div`
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--km-danger-bg);
  border: 1px solid var(--km-danger-border);
`;

const ChecklistHead = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--km-danger);
`;

const ChecklistLink = styled(Link)`
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
  color: var(--km-danger);
`;

const ChecklistChips = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const ChecklistChip = styled.span`
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--km-card, #fff);
  border: 1px solid var(--km-danger-border);
  font-size: 12px;
`;

// Людські назви шляхів із validateCaseRecord / validateBirthRegistrationCase. Невідомий шлях
// показується як є (з уточненням у дужках, яке валідатор дописує сам).
const CHECKLIST_ISSUE_LABELS = {
  case: 'Кейс',
  'case.relations.coupleId': 'Пара',
  'case.relations.clinicId': 'Клініка',
  'case.relations.surrogateMotherId': 'Сурогатна мама',
  'case.childbirth.children': 'Діти',
  'case.childbirth.maternityHospitalId': 'Пологовий будинок',
  'case.childbirth.children[0].sex': 'Стать дитини',
  'case.childbirth.children[0].birthDate': 'Дата народження',
  'case.childbirth.children[0].birthPlace.uk': 'Місце народження',
  'case.childbirth.children[0].medicalConclusion.number': 'Номер медичного висновку',
  'case.childbirth.children[0].medicalConclusion.date': 'Дата медичного висновку',
  'surrogateMother.taxId': 'ІПН сурогатної мами',
  'surrogateMother.address.uk': 'Адреса сурогатної мами',
  'case.documents.birthRegistrationConsent.statementDate': 'Дата заяви про реєстрацію',
  'case.documents.birthRegistrationConsent.notaryId': 'Нотаріус заяви про реєстрацію',
};

const describeChecklistIssue = issue => {
  const text = String(issue || '');
  const match = /^(\S+)\s+\((.+)\)$/.exec(text);
  const path = match ? match[1] : text;
  const label = CHECKLIST_ISSUE_LABELS[path];
  if (!label) return text;
  return match ? `${label} (${match[2]})` : label;
};

const SearchInputWrap = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 160px;
  flex: 0 1 220px;
  border: 1px solid var(--km-border);
  border-radius: 6px;
  padding: 4px 8px;
  color: var(--km-muted);
  font-size: 12px;

  &:focus-within {
    border-color: var(--km-accent);
    color: var(--km-text);
  }
`;

const SearchInput = styled.input`
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--km-text);
  font-size: 12px;
  font-family: inherit;

  &:focus {
    outline: none;
  }
`;

const StateCard = styled.div`
  background: var(--km-card);
  border: 1px solid var(--km-border);
  border-radius: 10px;
  padding: 18px;
  text-align: center;
  color: var(--km-muted);
`;

const RowLine = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

// Plain-text convention (spec §3): every input on this page reads as editable text - borderless
// and background-free until hovered or focused, like the app's other inline-editable fields.
const Select = styled.select`
  flex: 1;
  min-width: 200px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--km-text);
  border-radius: 6px;
  min-height: 30px;
  padding: 4px 8px;
  font-size: 12.5px;
  font-family: var(--km-font);
  cursor: pointer;

  &:hover {
    border-color: var(--km-border);
  }

  &:focus {
    outline: none;
    border-color: var(--km-accent);
    background: var(--km-card);
  }
`;

const ToggleGroup = styled.div`
  display: inline-flex;
  flex-wrap: wrap;
  border: 1px solid var(--km-border);
  border-radius: 6px;
  overflow: hidden;
`;

const ToggleOption = styled.button`
  border: none;
  background: ${({ $active }) => ($active ? 'var(--km-accent-light)' : 'transparent')};
  color: ${({ $active }) => ($active ? 'var(--km-accent)' : 'var(--km-text)')};
  padding: 6px 10px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;

  & + & {
    border-left: 1px solid var(--km-border);
  }
`;

const DocRow = styled.div`
  border: 1px solid var(--km-border);
  border-radius: 8px;
  padding: 8px 10px;
  margin-top: 8px;
`;

const DocRowHead = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const DocCheckbox = styled.input`
  width: 15px;
  height: 15px;
  accent-color: var(--km-accent);
  cursor: pointer;
  flex-shrink: 0;
`;

const DocTitleButton = styled.button`
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--km-text);
  text-align: left;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 0;
`;

const DocSubtitle = styled.div`
  color: var(--km-muted);
  font-size: 11px;
  font-weight: 400;
`;

// Batch 23 §"observations": the unresolved-placeholders diagnostic is useful but shouldn't dominate
// the screen as an always-expanded raw list - collapsed by default, one tap to expand.
const WarningBanner = styled.div`
  margin-top: 8px;
  border: 1px solid var(--km-danger-border, var(--km-danger));
  border-radius: 6px;
  overflow: hidden;
`;

const WarningBannerHead = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--km-danger);
  font-size: 11.5px;
  font-weight: 700;
  padding: 6px 10px;
  cursor: pointer;
  text-align: left;
`;

const WarningBannerBody = styled.div`
  padding: 0 10px 8px;
  color: var(--km-danger);
  font-size: 11px;
`;

const CollapsibleWarning = ({ label, children }) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <WarningBanner>
      <WarningBannerHead type="button" onClick={() => setExpanded(previous => !previous)}>
        <span>{label}</span>
        {expanded ? <FaChevronUp /> : <FaChevronDown />}
      </WarningBannerHead>
      {expanded ? <WarningBannerBody>{children}</WarningBannerBody> : null}
    </WarningBanner>
  );
};

// "Styled as plain editable text" (the app-wide rule the Invoice Builder's plainFieldStyle also
// follows): no border, no fill, no focus box - ever. The paragraph must read as document text
// that happens to be editable, never as a form field sitting in the document.
const InlineTextarea = styled.textarea`
  width: 100%;
  border: none;
  border-radius: 0;
  background: transparent;
  color: var(--km-text);
  font-family: var(--km-font);
  font-size: 12.5px;
  line-height: 1.45;
  padding: 4px 6px;
  resize: none;
  min-height: 0;
  overflow: hidden;

  &:hover,
  &:focus {
    outline: none;
    background: transparent;
    box-shadow: none;
  }
`;

// In the two-column layout each UA paragraph is boxed together with its EN counterpart (spec §4)
// so the pairing stays visible; one-column layouts render a single unboxed cell.

// Auto-grow every editable document paragraph/title to the exact rendered text height so long
// bilingual paragraphs look like normal document text while staying directly editable.
const AutoInlineTextarea = React.forwardRef(({ value, ...rest }, forwardedRef) => {
  const localRef = useRef(null);
  const autoResize = useAutoResize(localRef, value);

  return (
    <InlineTextarea
      ref={node => {
        localRef.current = node;
        autoResize(node);
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      rows={1}
      value={value}
      {...rest}
    />
  );
});
AutoInlineTextarea.displayName = 'AutoInlineTextarea';

const ParagraphPair = styled.div`
  display: grid;
  grid-template-columns: ${({ $single }) => ($single ? '1fr' : '1fr 1fr')};
  gap: 6px;
  margin-top: 6px;
  ${({ $single, $plain }) => ($single || $plain ? '' : `
    border: 1px solid var(--km-border);
    border-radius: 8px;
    padding: 4px 6px;
    background: rgba(162, 121, 63, 0.04);
  `)}

  @media (max-width: 560px) {
    grid-template-columns: 1fr;
  }
`;

// Structural paragraph controls (insert a custom paragraph here / remove this one) - kept slim and
// visually distinct from the text itself, and only shown in Template mode: a paragraph's position
// is a template-level concept, not a per-case data value.
const ParagraphControlsRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 4px;
`;

// Encloses one editable row's controls (Bold/Italic/Insert-variable, Insert/Remove for paragraphs)
// together with its own text, in one visible border - so which row a button acts on is never
// ambiguous, regardless of whether the two-column ParagraphPair below would otherwise draw its own
// (now suppressed via $plain) border. Shared by Logo/beforeTitle/Title(en)/paragraph rows alike
// (spec: "єдиний формат, як параграфи"). The stable className is a test hook only (tests scope a
// toolbar query to "this row" the same way a sighted admin would, by clicking the button directly
// above the field) - styled-components' own hashed class still applies the rules above.
const ParagraphEditorBlock = styled.div.attrs({ className: 'paragraph-editor-block' })`
  border: 1px solid var(--km-border);
  border-radius: 8px;
  padding: 6px 8px 8px;
  margin-top: 10px;
  background: rgba(162, 121, 63, 0.025);
`;

// Wraps a Data-mode field together with its own formatted preview (below), so a two-column
// ParagraphPair keeps each language's preview directly under that language's own textarea rather
// than as one shared block under both.
const ParagraphFieldColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// A fieldLine's label and its value now read as one flowing paragraph (e.g. "У лікувальній
// програмі ДРТ використано яйцеклітини" immediately followed by the value, wrapping together) -
// a fixed-width flex split used to make a long label wrap inside its own narrow column while the
// short value sat beside it in a second column, looking like a two-column table instead of text.
// Plain block flow instead of flex: the Text/Input-mode fields render `display: inline` (see their
// `style` overrides below) so the value tucks onto the label's last wrapped line exactly like
// normal inline text; only Template mode (a real `<textarea>`, which can never reflow like text)
// falls back to one full-width box per field, stacked.
const FieldLineContentRow = styled.div.attrs({ className: 'field-line-content-row' })`
  line-height: 1.4;
`;

// Text mode's live display (spec batch 21 §2/§9): renders the resolved text with bold/italic
// already applied, in the exact spot the plain <textarea> used to sit - this *is* the Text-mode
// editing surface (select a fragment, press Bold/Italic to change it right there), never a
// secondary "preview" underneath a separate edit box that has to catch up with it.
const TextModeDisplay = styled.div`
  width: 100%;
  min-height: 24px;
  padding: 4px 0;
  font-family: var(--km-font);
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--km-text);
  white-space: pre-wrap;
  cursor: text;
  user-select: text;

  /* A zero-width space after the content: with pre-wrap, a trailing newline the admin typed
     creates no visible line box on its own (batch 2026-07-23 C §3 - the blank line "disappeared"
     in this read-only Text mode while the textarea modes showed it), so this sentinel gives the
     final empty line something to render. Pseudo-element content is not part of textContent, so
     the selection-offset math (plainTextOffsetInContainer) is unaffected. */
  &::after {
    content: '\\200B';
  }

  &[contenteditable]:empty::before {
    content: attr(data-placeholder);
    color: var(--km-muted);
  }

  &[contenteditable] {
    outline: none;
  }
`;

const FormattedRunsPreview = ({ text }) => (
  <>
    {parseFormattedRuns(text).map((run, index) => {
      let node = run.text;
      if (run.italic) node = <em>{node}</em>;
      if (run.bold) node = <strong>{node}</strong>;
      // eslint-disable-next-line react/no-array-index-key
      return <React.Fragment key={index}>{node}</React.Fragment>;
    })}
  </>
);

// Input mode's focused view (bug fix, batch 25 §1): tapping into an already-bold resolved-text
// field must keep showing that bold, not just the plain wording - only the ability to place a
// cursor and type is being added on focus, nothing about the formatting already on screen should
// change. A native <textarea> can never render <strong>/<em> at all, so this makes the very same
// rich preview (FormattedRunsPreview, identical to the at-rest view directly above) the editable
// surface itself via contentEditable, instead of swapping to a plain-text control on focus.
// The rich children are captured once, from whatever was on screen at the moment of focusing, and
// never re-rendered from props afterward - only the browser's own in-place DOM edits drive it past
// that point, translated back up to plain text on every input event (mirroring the old textarea's
// onChange; Input mode still never reformats via typing here, see handleApplyInlineFormat's
// input-plain hard-stop).
const RichResolvedTextField = React.forwardRef(({
  initialText, placeholder, onPlainTextChange, onFocus, onBlur, style,
}, forwardedRef) => {
  const localRef = useRef(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const initialChildren = useMemo(() => <FormattedRunsPreview text={initialText} />, []);

  useEffect(() => {
    localRef.current?.focus();
  }, []);

  return (
    <TextModeDisplay
      ref={node => {
        localRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      style={style}
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholder}
      onInput={() => onPlainTextChange(localRef.current?.innerText ?? '')}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {initialChildren}
    </TextModeDisplay>
  );
});
RichResolvedTextField.displayName = 'RichResolvedTextField';

// Text mode has no textarea to read `.selectionStart`/`.selectionEnd` from - the display above is
// plain rendered HTML, so Bold/Italic instead reads the browser's native Selection and walks the
// container's text nodes to translate it into the same plain-text character offsets
// toggleInlineFormat already expects (the same offsets a textarea would have given directly).
const plainTextOffsetInContainer = (container, node, nodeOffset) => {
  let offset = 0;
  let found = false;
  const walk = current => {
    if (found) return;
    if (current === node) {
      offset += nodeOffset;
      found = true;
      return;
    }
    if (current.nodeType === Node.TEXT_NODE) {
      offset += current.textContent.length;
      return;
    }
    current.childNodes.forEach(walk);
  };
  Array.from(container.childNodes).forEach(walk);
  return offset;
};

const getContainerSelectionOffsets = container => {
  const selection = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return null;
  const start = plainTextOffsetInContainer(container, range.startContainer, range.startOffset);
  const end = plainTextOffsetInContainer(container, range.endContainer, range.endOffset);
  return start === end ? null : { start: Math.min(start, end), end: Math.max(start, end) };
};

const FieldGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
  margin-top: 10px;
`;

const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--km-muted);
`;

const FieldInput = styled.input`
  border: 1px solid transparent;
  background: transparent;
  color: var(--km-text);
  border-radius: 6px;
  min-height: 28px;
  padding: 3px 8px;
  font-size: 12px;
  font-family: var(--km-font);

  &:hover {
    border-color: var(--km-border);
  }

  &:focus {
    outline: none;
    border-color: var(--km-accent);
    background: var(--km-card);
  }
`;

const CheckLine = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
`;

// --- Formatting popovers (batch 2026-07-23 B §1.2/§1.3/§1.4) ---------------------------------
// The numeric plain-text fields in these popovers are the ONLY way to set the document defaults,
// the per-paragraph overrides, and the before-title block offset - every slider is gone (§1.4).
// Values apply live as typed; the popover closes on outside click or Esc, no OK/Apply buttons.

// A popover anchored inside a long scrolling document (spec: "test near the top, middle, and
// bottom of a long template") used to be `position: absolute` inside a `position: relative`
// inline anchor - correct only for a trigger with enough room to its bottom-right, which a block
// near the top of the page (the logo/letterhead settings button included) never has, so the card
// rendered partly or fully off-screen instead of clipping/scrolling into view. Rendered through a
// portal to document.body instead, positioned in viewport (not document) coordinates from the
// trigger's own bounding rect, flipped above the trigger when there's no room below and shifted
// horizontally to stay clear of both viewport edges - the same fix applies to every popover using
// it, not just the logo one.
const VIEWPORT_POPOVER_PADDING = 12;

const useFloatingPopoverPosition = (open, anchorRef, cardRef) => {
  const [position, setPosition] = useState(null);
  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return undefined;
    }
    const recalculate = () => {
      const anchor = anchorRef.current;
      const card = cardRef.current;
      if (!anchor || !card) return;
      const anchorRect = anchor.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      let top = anchorRect.bottom + 6;
      if (top + cardRect.height > viewportHeight - VIEWPORT_POPOVER_PADDING) {
        const above = anchorRect.top - 6 - cardRect.height;
        top = above >= VIEWPORT_POPOVER_PADDING ? above : Math.max(VIEWPORT_POPOVER_PADDING, viewportHeight - VIEWPORT_POPOVER_PADDING - cardRect.height);
      }

      // Right-aligned to the trigger by default (matches the old anchor's `right: 0`), shifted
      // left/right only as far as needed to clear the viewport edge on either side.
      let left = anchorRect.right - cardRect.width;
      if (left < VIEWPORT_POPOVER_PADDING) left = VIEWPORT_POPOVER_PADDING;
      if (left + cardRect.width > viewportWidth - VIEWPORT_POPOVER_PADDING) left = viewportWidth - VIEWPORT_POPOVER_PADDING - cardRect.width;

      setPosition({ top, left });
    };
    recalculate();
    window.addEventListener('resize', recalculate);
    // `true` (capture) so this also fires for scrolling inside any nested scroll container, not
    // just the window itself.
    window.addEventListener('scroll', recalculate, true);
    return () => {
      window.removeEventListener('resize', recalculate);
      window.removeEventListener('scroll', recalculate, true);
    };
  }, [open, anchorRef, cardRef]);
  return position;
};

const PopoverCard = styled.div`
  position: fixed;
  z-index: 1000;
  min-width: 180px;
  max-width: calc(100vw - ${VIEWPORT_POPOVER_PADDING * 2}px);
  max-height: calc(100vh - ${VIEWPORT_POPOVER_PADDING * 2}px);
  overflow-y: auto;
  background: var(--km-card);
  border: 1px solid var(--km-border);
  border-radius: 8px;
  padding: 8px 10px;
  box-shadow: 0 8px 20px rgba(60, 42, 16, 0.14);
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// Inheritance display (§1.3): an empty field shows the inherited value as the ghost placeholder;
// typing a number sets the override, clearing the field removes it - no separate reset control.
// The draft is local so partially-typed values ("1.", "0,7") are never rewritten mid-keystroke by
// the parsed state they commit into.
// `inputMode="decimal"` gets a numeric-only mobile keypad with no minus key on most Android
// keyboards (Gboard included) - fine for always-positive values (font size, margins, ...), but it
// silently makes a negative value untypeable on a phone even though parsePlainNumber/onApply
// happily accept one. Fields whose value can legitimately go negative (the logo's offsetXMm/
// offsetYMm, "+ = right"/"+ = down") opt into the full text keyboard via `negative` so the minus
// key is actually reachable.
const PlainNumberField = ({ label, initialValue, placeholder, onApply, onFieldBlur, negative = false }) => {
  const [draft, setDraft] = useState(initialValue);
  return (
    <Field>
      {label}
      <FieldInput
        type="text"
        inputMode={negative ? 'text' : 'decimal'}
        value={draft}
        placeholder={placeholder}
        onChange={event => {
          setDraft(event.target.value);
          onApply(event.target.value);
        }}
        onBlur={onFieldBlur}
      />
    </Field>
  );
};

// Same shape/behavior as PlainNumberField, for a field whose value is arbitrary text rather than a
// number (e.g. a block's `condition` path - batch 26 §6) - no numeric parsing/keypad hint at all.
const PlainTextField = ({ label, initialValue, placeholder, onApply, onFieldBlur }) => {
  const [draft, setDraft] = useState(initialValue);
  return (
    <Field>
      {label}
      <FieldInput
        type="text"
        value={draft}
        placeholder={placeholder}
        onChange={event => {
          setDraft(event.target.value);
          onApply(event.target.value);
        }}
        onBlur={onFieldBlur}
      />
    </Field>
  );
};

// One trigger button + its popover (rendered through a portal, see useFloatingPopoverPosition
// above) - anchorRef/cardRef together form the outside-click boundary now that they're no longer
// DOM siblings.
const FormatPopoverButton = ({ open, onToggle, onClose, buttonTitle, fields, children }) => {
  const anchorRef = useRef(null);
  const cardRef = useRef(null);
  const position = useFloatingPopoverPosition(open, anchorRef, cardRef);
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = event => {
      if (anchorRef.current?.contains(event.target)) return;
      if (cardRef.current?.contains(event.target)) return;
      onClose();
    };
    const handleKeyDown = event => {
      if (event.key === 'Escape') {
        onClose();
        anchorRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);
  const popoverContent = (
    <PopoverCard ref={cardRef} style={position ? { top: position.top, left: position.left } : { top: -9999, left: -9999, visibility: 'hidden' }}>
      {children || fields.map(field => {
        const FieldComponent = field.type === 'text' ? PlainTextField : PlainNumberField;
        return (
          <FieldComponent
            key={field.key}
            label={field.label}
            initialValue={field.value}
            placeholder={field.placeholder}
            onApply={field.onApply}
            onFieldBlur={field.onFieldBlur}
          />
        );
      })}
    </PopoverCard>
  );
  return (
    <>
      <SmallButton ref={anchorRef} type="button" onClick={onToggle} title={buttonTitle}>
        <FaSlidersH />
      </SmallButton>
      {open && typeof document !== 'undefined' ? createPortal(popoverContent, document.body) : null}
    </>
  );
};

// One settings button next to Delete holds every per-document visual control: language(s) +
// column count (previously a page-wide selector above the whole list - a document that pinned its
// own languages silently ignored that selector with no visible indication or UI to change it, see
// DOCUMENT_LAYOUTS/getEffectiveDocLayout), the layoutV2 renderer switch, and the document-level
// font size / first-line indent (previously a second button, the sliders icon, right next to this
// one). One gear, one popover, one trash button alongside it - same open/close-on-outside-click/Esc
// boundary as FormatPopoverButton above.
// Page margins as Word's Page Setup lays them out: top/bottom, then left/right.
const PAGE_MARGIN_FIELDS = [
  { key: 'marginTopCm', label: 'Верхнє' },
  { key: 'marginBottomCm', label: 'Нижнє' },
  { key: 'marginLeftCm', label: 'Ліве' },
  { key: 'marginRightCm', label: 'Праве' },
];

const MarginGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 10px;
`;

const DocLayoutSettingsPopoverButton = ({
  open, onToggle, onClose, activeLayout, onSetLayout, hasLayoutV2, layoutV2Active, onToggleLayoutV2,
  fontSizeValue, fontSizePlaceholder, onSetFontSize, indentValue, indentPlaceholder, onSetIndent, onFieldBlur,
  marginFields = [], onSetFormatField,
}) => {
  const anchorRef = useRef(null);
  const cardRef = useRef(null);
  const position = useFloatingPopoverPosition(open, anchorRef, cardRef);
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = event => {
      if (anchorRef.current?.contains(event.target)) return;
      if (cardRef.current?.contains(event.target)) return;
      onClose();
    };
    const handleKeyDown = event => {
      if (event.key === 'Escape') {
        onClose();
        anchorRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);
  const popoverContent = (
    <PopoverCard ref={cardRef} style={position ? { top: position.top, left: position.left } : { top: -9999, left: -9999, visibility: 'hidden' }}>
      <Field>
        Language + columns
        <ToggleGroup>
          {DOCUMENT_LAYOUTS.map(option => (
            <ToggleOption
              key={option.id}
              type="button"
              $active={activeLayout === option.id}
              onClick={() => onSetLayout(option.id)}
              title={`Render this document as ${option.label}, regardless of any other document's setting.`}
            >
              {option.label}
            </ToggleOption>
          ))}
        </ToggleGroup>
      </Field>
      {hasLayoutV2 ? (
        <CheckLine>
          <input type="checkbox" checked={layoutV2Active} onChange={onToggleLayoutV2} />
          <FaMagic /> Exact layout {layoutV2Active ? 'on' : 'off'}
        </CheckLine>
      ) : null}
      <PlainNumberField
        label="Font size (pt)"
        initialValue={fontSizeValue}
        placeholder={fontSizePlaceholder}
        onApply={onSetFontSize}
        onFieldBlur={onFieldBlur}
      />
      <PlainNumberField
        label="First line indent (cm)"
        initialValue={indentValue}
        placeholder={indentPlaceholder}
        onApply={onSetIndent}
        onFieldBlur={onFieldBlur}
      />
      {marginFields.length ? (
        <Field>
          Поля сторінки (см)
          <MarginGrid>
            {marginFields.map(field => (
              <PlainNumberField
                key={field.key}
                label={field.label}
                initialValue={field.value}
                placeholder={field.placeholder}
                onApply={raw => onSetFormatField(field.key, raw)}
                onFieldBlur={onFieldBlur}
              />
            ))}
          </MarginGrid>
        </Field>
      ) : null}
    </PopoverCard>
  );
  return (
    <>
      <SmallButton ref={anchorRef} type="button" onClick={onToggle} title="Document settings - language, columns, renderer, font size, first line indent">
        <FaCog />
      </SmallButton>
      {open && typeof document !== 'undefined' ? createPortal(popoverContent, document.body) : null}
    </>
  );
};

// The §1.5 alignment button: its icon always shows the paragraph's current effective alignment;
// each click cycles Left → Center → Right → Justify → Left (MS Word whole-paragraph behavior).
const ALIGN_ICONS = {
  left: FaAlignLeft, center: FaAlignCenter, right: FaAlignRight, justify: FaAlignJustify,
};

// `label` optionally distinguishes two Align buttons sitting in the same toolbar (a fieldLine's
// label vs its value each keep their own alignment) - omitted everywhere else, unchanged from
// before.
const AlignCycleButton = ({ align, onCycle, label }) => {
  const Icon = ALIGN_ICONS[align] || FaAlignLeft;
  const suffix = label ? ` (${label})` : '';
  return (
    <SmallButton
      type="button"
      onClick={onCycle}
      aria-label={`Вирівнювання${suffix}: ${align}`}
      title={`Alignment${suffix}: ${align}. Tap to cycle Left → Center → Right → Justify.`}
    >
      <Icon />
      {label ? <span>{label}</span> : null}
    </SmallButton>
  );
};

const LogoPreview = styled.img`
  max-width: 220px;
  max-height: 64px;
  object-fit: contain;
  border: 1px solid var(--km-border);
  border-radius: 6px;
  padding: 4px 8px;
  background: #fff;
`;

// An unassigned variant is kept in the list but visually muted - it is not used on documents.
const LogoVariant = styled.div`
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  opacity: ${({ $muted }) => ($muted ? 0.5 : 1)};
`;

// Live logo preview above the document list: swaps with the column-mode toggle, confirming which
// variant is assigned where before anything is generated.
const DocLogoPreviewRow = styled.div`
  display: flex;
  justify-content: center;
  margin-top: 10px;
`;

const LogoVariantCaption = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--km-muted);
  font-size: 10px;
  font-weight: 700;
`;

const TechnicalTextarea = styled.textarea`
  width: 100%;
  min-height: 110px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--km-text);
  font-family: monospace;
  font-size: 11.5px;
  padding: 8px;
  margin-top: 8px;
  resize: vertical;

  &:hover {
    border-color: var(--km-border);
  }

  &:focus {
    outline: none;
    border-color: var(--km-accent);
    background: var(--km-card);
  }
`;

// --- Page -------------------------------------------------------------------------------------

const DocumentsPage = ({ isAdmin }) => {
  const isDocumentsAdmin = Boolean(isAdmin) || isInvoiceBuilderUid(auth.currentUser?.uid) || (typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('admin') === '1');

  const [catalog, setCatalog] = useState(() => emptyDocumentsCatalog());
  const [settings, setSettings] = useState(() => normalizeDocumentsSettings(null));
  const [formatting, setFormatting] = useState(DEFAULT_DOC_FORMATTING);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  // Which of the selected case's childbirth.children[] documents are generated for ('' = default
  // to the first child, spec Batch 18 §2 - a case with just one child never needs this shown).
  // Editing the child records themselves happens on the Parties page (spec: one editor, not
  // duplicated here) - this page only needs to know which one to resolve documents against.
  const [selectedChildId, setSelectedChildId] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState({});
  // Quick filter for the Documents list below - matches the same label an admin already reads on
  // each row (catalogName, falling back the same way the Format section's own dropdown does) so
  // typing what's on screen always finds it. Never touches which documents are selected/generated -
  // purely a display filter.
  const [docSearchQuery, setDocSearchQuery] = useState('');
  // No longer a page-wide selector (moved into each document's own gear, see
  // DocLayoutSettingsPopoverButton/handleSetDocLayout) - this is only the fallback layout for a
  // document that hasn't pinned its own languages/columns yet (getEffectiveDocLayout).
  const layout = 'two-column';
  const [expandedDocId, setExpandedDocId] = useState('');
  // Per-row mode, one cycling button instead of separate toggles: 'template' shows the raw
  // {{placeholder}} markup and edits the shared template directly; 'text' is a read-only preview
  // resolved against the currently selected case (real values substituted, never a raw {{token}} -
  // see resolvedValue/titleResolvedValue/beforeTitleResolvedValue below, all three built from the
  // same resolvedDoc), where Bold/Italic act on the underlying raw markup even though the resolved
  // wording is what's shown - the wording itself isn't editable there, only its formatting.
  // 'input' shows that same resolved wording at rest (matches Text mode, never a raw {{token}}) and
  // keeps showing it once a field is clicked into (batch 24 §1) - the field just becomes an
  // editable plain-text view of the resolved wording for that one field only, tracked by
  // `activeFieldKey` since a ref alone can't drive the re-render. Typing there edits the resolved
  // text directly; applyResolvedTextEdit translates that edit back onto the shared raw markup
  // (baking in a substituted value as literal text if the edit actually reached into one). Only
  // switching to Template mode ever shows the raw {{token}} markup. Bold/Italic apply in both
  // Template and Text mode; only Input mode disables them. Every row - title, every paragraph,
  // every beforeTitle block alike - follows this identical mechanism, no row-specific exceptions.
  const PARAGRAPH_MODES = ['template', 'input', 'text'];
  const nextParagraphMode = mode => PARAGRAPH_MODES[(PARAGRAPH_MODES.indexOf(mode) + 1) % PARAGRAPH_MODES.length];
  const PARAGRAPH_MODE_ICON = { template: '{}', input: 'I', text: 'T' };
  const PARAGRAPH_MODE_TITLE = {
    template: 'Template mode - editing the shared {{placeholder}} markup. Tap to switch to Input mode.',
    input: 'Input mode - shows the resolved wording, editable in place. Tap to switch to Text mode.',
    text: 'Text mode - select text and press Bold/Italic; wording isn\'t editable here. Tap to switch to Template mode.',
  };
  const [paragraphModes, setParagraphModes] = useState({});
  const paragraphModeKey = (docId, index) => `${docId}#${index}`;
  // beforeTitle rows default to 'template'; title/paragraph rows default to 'text' - same defaults
  // every row has always had, now just backed by the same template-only mechanism throughout.
  const getParagraphMode = (docId, scope) => paragraphModes[paragraphModeKey(docId, scope)]
    || (String(scope).startsWith('beforeTitle') ? 'template' : 'text');
  const setParagraphModeFor = (docId, index, mode) => setParagraphModes(previous => ({ ...previous, [paragraphModeKey(docId, index)]: mode }));
  const [dirtyDocIds, setDirtyDocIds] = useState({});
  const [technicalInput, setTechnicalInput] = useState('');
  const [isApplyingTechnical, setIsApplyingTechnical] = useState(false);
  const [formattingOpen, setFormattingOpen] = useState(false);
  // Per-document format overrides (spec §5): '' targets the shared default/favourite formatting
  // (the existing behavior); a document id targets that document's own working draft, which is
  // the reference formatting merged with whatever override it already has.
  const [formatDocId, setFormatDocId] = useState('');
  const [docFormatDraft, setDocFormatDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  // Every uploaded logo variant of the selected clinic: { fileName, dataUrl, width, height,
  // layout } where layout is the '2col' / '1col' assignment ('' while unassigned).
  const [clinicLogos, setClinicLogos] = useState([]);
  const [clinicLogoLoading, setClinicLogoLoading] = useState(false);
  const [clinicLogoError, setClinicLogoError] = useState('');
  const [clinicLogoRefreshKey, setClinicLogoRefreshKey] = useState(0);
  const logoInputRef = useRef(null);
  // Mirror of `settings` that persistSettings can read synchronously: two quick successive
  // saves (e.g. logo upload + favourite formatting) must each build on the other's result, and
  // React state updates are not guaranteed to have flushed between them.
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  // Layout assignments ({ file, layout } entries per clinic) live in the catalog; the Storage
  // listing effect reads them through this ref so a local assignment change never re-lists the
  // whole Storage folder.
  const clinicLogoAssignmentsRef = useRef(catalog.clinicLogos);
  useEffect(() => {
    clinicLogoAssignmentsRef.current = catalog.clinicLogos || {};
  }, [catalog.clinicLogos]);

  const loadDocumentsData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [partiesSnapshot, casesSnapshot, templatesSnapshot, settingsSnapshot] = await Promise.all([
        get(ref(database, DOCUMENTS_PARTIES_PATH)),
        get(ref(database, DOCUMENTS_CASES_PATH)),
        get(ref(database, DOCUMENTS_TEMPLATES_PATH)),
        get(ref(database, DOCUMENTS_SETTINGS_PATH)),
      ]);
      const rawParties = partiesSnapshot.exists() ? partiesSnapshot.val() : null;
      const legacyClinicsPatch = buildLegacyPartnerClinicsMigrationPatch(rawParties);
      if (Object.keys(legacyClinicsPatch).length) {
        await update(ref(database, DOCUMENTS_PARTIES_PATH), legacyClinicsPatch);
      }
      const nextCatalog = normalizeDocumentsCatalog(
        rawParties,
        templatesSnapshot.exists() ? templatesSnapshot.val() : null,
        casesSnapshot.exists() ? casesSnapshot.val() : null,
      );
      const nextSettings = normalizeDocumentsSettings(settingsSnapshot.exists() ? settingsSnapshot.val() : null);
      setCatalog(nextCatalog);
      setSettings(nextSettings);
      // The favourite formatting values from the backend become the working values on load.
      setFormatting(nextSettings.formatting);
      const orderedCases = orderCasesByRecent(nextCatalog.cases, nextSettings.recentCaseIds);
      setSelectedCaseId(previous => (previous && orderedCases.some(item => String(item.id) === previous)
        ? previous
        : String(orderedCases[0]?.id || '')));
    } catch (loadError) {
      console.error('Unable to load documents data', loadError);
      setError('Documents data is not available right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDocumentsData();
  }, [loadDocumentsData]);

  // A new case never keeps the previous case's child selection (an id that likely doesn't even
  // exist on the new case's own childbirth.children) - default back to '' (first child).
  useEffect(() => {
    setSelectedChildId('');
  }, [selectedCaseId]);

  // Warm the lazy PDF/DOCX chunks while this build is still deployed (see isStaleChunkError).
  useEffect(() => {
    import('@react-pdf/renderer').catch(() => {});
    import('./DocumentsPdfDocument').catch(() => {});
    import('docx').catch(() => {});
  }, []);

  const persistSettings = useCallback(async partial => {
    const nextSettings = { ...settingsRef.current, ...partial };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    try {
      await set(ref(database, DOCUMENTS_SETTINGS_PATH), nextSettings);
      return true;
    } catch (saveError) {
      console.error('Unable to save documents settings', saveError);
      toast.error('Could not save settings to the backend.');
      return false;
    }
  }, []);

  // --- Technical input -----------------------------------------------------------------------

  // `overrideText` lets the file-upload handler (below) hand over freshly-read file content
  // directly, instead of first writing it to `technicalInput` state and waiting for a re-render -
  // state updates aren't guaranteed to have flushed before the next line runs.
  const handleApplyTechnical = async overrideText => {
    const sourceText = typeof overrideText === 'string' ? overrideText : technicalInput;
    let incoming;
    try {
      incoming = parseDocumentsTechnicalInput(sourceText);
    } catch (parseError) {
      toast.error(parseError.message);
      return;
    }
    setIsApplyingTechnical(true);
    try {
      const { catalog: merged, summary } = mergeDocumentsCatalog(catalog, incoming);
      // Additive persistence: only the touched records are written (multi-location update),
      // so concurrent edits to other records on the backend are never clobbered.
      const partiesPatch = {};
      PARTY_COLLECTIONS.forEach(collection => {
        resolveMergedRecordsForPersistence(
          catalog.parties[collection],
          merged.parties[collection],
          incoming.parties[collection],
        ).forEach(mergedRecord => {
          partiesPatch[`${collection}/${mergedRecord.id}`] = mergedRecord;
        });
      });
      const casesPatch = {};
      resolveMergedRecordsForPersistence(catalog.cases, merged.cases, incoming.cases).forEach(mergedRecord => {
        casesPatch[mergedRecord.id] = mergedRecord;
      });
      const templatesPatch = {};
      resolveMergedRecordsForPersistence(catalog.documents, merged.documents, incoming.documents).forEach(mergedRecord => {
        templatesPatch[mergedRecord.id] = mergedRecord;
      });
      if (Object.keys(partiesPatch).length) await update(ref(database, DOCUMENTS_PARTIES_PATH), partiesPatch);
      if (Object.keys(casesPatch).length) await update(ref(database, DOCUMENTS_CASES_PATH), casesPatch);
      if (Object.keys(templatesPatch).length) await update(ref(database, DOCUMENTS_TEMPLATES_PATH), templatesPatch);
      // A full backend export also carries each clinic's {{logo}}/{{logo-long}} layout
      // assignments - written per clinic id so an uploaded export restores them instead of
      // leaving every logo variant unassigned.
      const clinicIdsWithLogos = Object.keys(incoming.clinicLogos || {});
      await Promise.all(clinicIdsWithLogos.map(clinicId => set(
        ref(database, clinicLogoDbPath(clinicId)),
        merged.clinicLogos[clinicId],
      )));
      setCatalog(merged);
      if (!selectedCaseId && merged.cases.length) setSelectedCaseId(String(merged.cases[0].id));
      setTechnicalInput('');
      const logoNote = clinicIdsWithLogos.length ? `, ${clinicIdsWithLogos.length} clinic logo assignment(s)` : '';
      toast.success(`Merged: ${summary.added} added, ${summary.updated} updated${logoNote}.`);
    } catch (applyError) {
      console.error('Unable to merge documents data', applyError);
      toast.error('Could not save the parsed data to the backend.');
    } finally {
      setIsApplyingTechnical(false);
    }
  };

  // File upload (spec: not just paste) - reads the selected .json export and runs it straight
  // through the same parse+merge path as the textarea, so an admin can pick the exported file
  // instead of having to open it and copy its contents in by hand.
  const technicalFileInputRef = useRef(null);

  const handleTechnicalFileChange = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setTechnicalInput(text);
      handleApplyTechnical(text);
    };
    reader.onerror = () => toast.error('Could not read the selected file.');
    reader.readAsText(file);
  };

  // --- Inline template editing ----------------------------------------------------------------

  // Single choke point for every direct-write template save below (persistTemplate's deferred-blur
  // flush, plus every structural insert/remove/alignment/format handler that writes immediately):
  // sanitizes away any stray `undefined` the edit may have produced (Firebase's set() rejects the
  // *entire* write the instant one appears anywhere in the tree, batch 26 §3 - the underlying cause
  // behind edits being silently rejected on save, not just the message describing it), writes it,
  // and on failure names the actual cause instead of every call site's old identical generic toast.
  const writeTemplateToFirebase = async (docId, nextTemplate, fallbackMessage) => {
    const sanitized = stripUndefinedDeep(nextTemplate);
    try {
      await set(ref(database, `${DOCUMENTS_TEMPLATES_PATH}/${docId}`), sanitized);
      setCatalog(previous => ({
        ...previous,
        documents: previous.documents.map(item => (String(item.id) === String(docId) ? sanitized : item)),
      }));
      return true;
    } catch (saveError) {
      console.error('Unable to save document template', saveError);
      toast.error(describeDocumentSaveError(saveError, fallbackMessage));
      return false;
    }
  };

  const updateTemplate = (docId, updater) => {
    setCatalog(previous => ({
      ...previous,
      documents: previous.documents.map(template => (String(template.id) === String(docId) ? updater(template) : template)),
    }));
    setDirtyDocIds(previous => ({ ...previous, [docId]: true }));
  };

  // Shared by the title row, every beforeTitle row, and every paragraph row (spec: "єдиний формат,
  // як параграфи") - `scope` picks which one via getTemplateScopeText/withTemplateScopeText.
  const handleTemplateScopeChange = (docId, scope, langKey, value) => {
    updateTemplate(docId, template => withTemplateScopeText(template, scope, langKey, value));
  };

  // --- Formatting popovers + alignment (batch 2026-07-23 B §1.2/§1.3/§1.5) --------------------
  // One popover open at a time, addressed as `${docId}#doc` (document defaults, §1.2) or
  // `${docId}#<scope>` (a paragraph's or beforeTitle block's own overrides, §1.3). Values apply
  // live as typed via updateTemplate (state), and persist on field blur / popover close through
  // the same dirty-flag persistTemplate every text field already uses.
  const [openFormatKey, setOpenFormatKey] = useState('');
  const formatPopoverKey = (docId, scope) => `${docId}#${scope || 'doc'}`;
  const toggleFormatPopover = (docId, scope) => {
    const key = formatPopoverKey(docId, scope);
    // Switching straight from one popover to another, or toggling the current one closed, flushes
    // its edits. The latter matters for controls such as the logo variant picker which have no
    // field blur of their own.
    if (openFormatKey) persistTemplate(openFormatKey.split('#')[0]);
    setOpenFormatKey(openFormatKey === key ? '' : key);
  };
  const closeFormatPopover = docId => {
    setOpenFormatKey('');
    persistTemplate(docId);
  };

  // The per-document settings popover (language(s), column count, layoutV2 on/off, font size,
  // first-line indent) next to Delete - persists on switch/close the same way the paragraph-level
  // FormatPopoverButton popovers above do, since it now also edits font size/indent fields.
  const [openLayoutSettingsDocId, setOpenLayoutSettingsDocId] = useState('');
  const toggleLayoutSettingsPopover = docId => {
    if (openLayoutSettingsDocId) persistTemplate(openLayoutSettingsDocId);
    setOpenLayoutSettingsDocId(openLayoutSettingsDocId === docId ? '' : docId);
  };
  const closeLayoutSettingsPopover = () => {
    if (openLayoutSettingsDocId) persistTemplate(openLayoutSettingsDocId);
    setOpenLayoutSettingsDocId('');
  };

  // '' clears the value (null), a parseable number applies, anything mid-typing/unparseable is
  // ignored until it becomes a number ("1." and "0,7" both already parse).
  const parsePlainNumber = raw => {
    const text = String(raw ?? '').trim().replace(',', '.');
    if (!text) return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : undefined;
  };

  // §1.2: the document defaults (font size / first-line indent) every non-overridden paragraph
  // inherits - stored in the template's existing sparse `format` override field, and dropped from
  // it when cleared or dialed back to the shared reference value (nothing redundant persists).
  const setDocFormatField = (docId, field, raw) => {
    const parsed = parsePlainNumber(raw);
    if (parsed === undefined) return;
    updateTemplate(docId, template => {
      const format = { ...(template.format || {}) };
      if (parsed === null || parsed === formatting[field]) delete format[field];
      else format[field] = parsed;
      // The gear's indent is the whole document's: paragraphs stop overriding it.
      const next = field === 'firstLineIndentCm' ? withDocumentIndentForAllParagraphs(template) : { ...template };
      if (Object.keys(format).length) next.format = format;
      else delete next.format;
      return next;
    });
  };

  // §1.3: a paragraph's (or beforeTitle block's) own override, kept under its consolidated
  // `style` key - clearing the field (null) removes the key and the row inherits again.
  const setScopeStyleField = (docId, scope, styleKey, raw) => {
    const parsed = parsePlainNumber(raw);
    if (parsed === undefined) return;
    updateTemplate(docId, template => withTemplateScopeStyle(template, scope, { [styleKey]: parsed }));
  };

  // Batch 26 §6: a body paragraph's own condition (evaluateBlockCondition, documentsCatalogUtils) -
  // a plain context path (optionally `!`-negated) that must resolve truthy against the selected
  // case for the paragraph to print at all. Blank clears it back to "always shown". Unlike the
  // style fields above this is a top-level paragraph field, not one more entry under `style`.
  const setParagraphCondition = (docId, index, raw) => {
    const trimmed = raw.trim();
    updateTemplate(docId, template => ({
      ...template,
      paragraphs: toArray(template.paragraphs).map((paragraph, i) => {
        if (i !== index) return paragraph;
        const next = { ...paragraph };
        if (trimmed) next.condition = trimmed;
        else delete next.condition;
        return next;
      }),
    }));
  };

  // §1.3: for the before-title block the popover's "indent" field is the whole block's offset in
  // percent (notarial layout standard §3.3) - one number per document, '' restores the default.
  const setBeforeTitleOffset = (docId, raw) => {
    const parsed = parsePlainNumber(raw);
    if (parsed === undefined) return;
    updateTemplate(docId, template => {
      const next = { ...template };
      if (parsed === null) delete next.beforeTitleOffsetPercent;
      else next.beforeTitleOffsetPercent = parsed;
      return next;
    });
  };

  // §1.5: one click = the next alignment state, written straight to the backend (a discrete
  // click, so it uses the direct-set pattern applyParagraphStructureChange's comment explains).
  const handleCycleAlign = async (docId, scope) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const record = getTemplateScopeRecord(template, scope);
    if (!record) return;
    // The title's un-overridden default is Center (an ordinary centered paragraph, batch
    // 2026-07-23 C §2), not the body-paragraph bold/justify default - the cycle order itself is
    // identical.
    const currentAlign = scope === TITLE_SCOPE ? getEffectiveTitleAlign(record) : getEffectiveParagraphAlign(record);
    const nextTemplate = withTemplateScopeStyle(template, scope, { align: nextParagraphAlign(currentAlign) });
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not save the alignment change.');
  };

  // The letterhead logo always renders before the title (spec: "лого відображай перед title") and
  // is edited as plain text (spec: "додай його як посилання {{logo}} ... щоб я зміг вручну його
  // правити") - a free-text field the admin types {{logo}} / {{logo-long}} into directly, or
  // clears to remove the logo, rather than picking from a constrained list. Current templates
  // carry it as a dedicated `logo` field; older ones still have it embedded as the first
  // paragraph. Editing keeps whichever shape the template is already using instead of introducing
  // a second, conflicting source of truth.
  const handleLogoFieldChange = (docId, value) => {
    const token = value || '';
    updateTemplate(docId, template => {
      const hasDedicatedLogoField = Boolean(String(template.logo || '').trim());
      const legacyParagraphIsLogo = !hasDedicatedLogoField
        && getParagraphType((template.paragraphs || [])[0]) !== 'text';
      if (legacyParagraphIsLogo) {
        return {
          ...template,
          paragraphs: (template.paragraphs || []).map((paragraph, index) => (
            index === 0 ? { ...paragraph, uk: token, en: token } : paragraph
          )),
        };
      }
      return { ...template, logo: token };
    });
  };

  // Inserting or removing a paragraph is a structural edit, not a text edit - persisted
  // immediately (not deferred to blur, unlike the plain text fields above).
  const applyParagraphStructureChange = async (docId, buildParagraphs) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const nextTemplate = { ...template, paragraphs: buildParagraphs(template.paragraphs || []) };
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not save the paragraph change.');
  };

  // `atIndex` may equal paragraphs.length to append a new custom paragraph after the last one.
  const handleInsertParagraph = (docId, atIndex) => applyParagraphStructureChange(
    docId,
    paragraphs => [...paragraphs.slice(0, atIndex), { uk: '', en: '' }, ...paragraphs.slice(atIndex)],
  );

  const handleRemoveParagraph = (docId, atIndex) => {
    if (typeof window !== 'undefined' && !window.confirm('Remove this paragraph?')) return;
    applyParagraphStructureChange(
      docId,
      paragraphs => paragraphs.filter((_, index) => index !== atIndex),
    );
  };

  // A paragraph tagged `joinWithPrevious` prints as a straight continuation of whatever paragraph
  // precedes it - no line break, no first-line indent, no forced capital first letter
  // (buildGeneratedDocument/groupJoinedParagraphs, documentsCatalogUtils) - instead of always
  // starting a new indented paragraph. Lets a paragraph whose only reason to be its own array entry
  // is a `condition` (a mid-sentence clause, e.g. "та генетичною матір'ю ...") still read as one
  // continuous sentence whether or not that clause itself is shown.
  const handleToggleParagraphJoinPrevious = (docId, atIndex) => applyParagraphStructureChange(
    docId,
    paragraphs => paragraphs.map((paragraph, index) => (
      index === atIndex ? { ...paragraph, joinWithPrevious: !paragraph.joinWithPrevious } : paragraph
    )),
  );

  // beforeTitle blocks have no per-case override to reindex (see getTemplateScopeText) - insert/
  // remove is a direct template write, persisted immediately like the paragraph structure edits
  // above, just without applyParagraphStructureChange's override-shifting.
  const handleInsertBeforeTitle = async (docId, atIndex) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    // A fresh block stores no style at all (batch 2026-07-23 B §1.1: nothing redundant) - it
    // inherits every default; anything set later lands under its consolidated `style` key.
    const blocks = template.beforeTitle || [];
    const nextTemplate = {
      ...template,
      beforeTitle: [...blocks.slice(0, atIndex), { uk: '', en: '' }, ...blocks.slice(atIndex)],
    };
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not save the change.');
  };

  const handleRemoveBeforeTitle = async (docId, atIndex) => {
    if (typeof window !== 'undefined' && !window.confirm('Remove this block?')) return;
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const nextTemplate = { ...template, beforeTitle: (template.beforeTitle || []).filter((_, index) => index !== atIndex) };
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not save the change.');
  };

  // The title is an ordinary paragraph with the standard toolbar, including delete (batch
  // 2026-07-23 C §2). Removing it drops the template's `title` key entirely (a direct structural
  // write, like the paragraph/beforeTitle structure edits above) and also clears every case's
  // per-case title override for this document - otherwise a stale override would "resurrect" the
  // deleted title next time that case resolves the document.
  const handleRemoveTitle = async docId => {
    if (typeof window !== 'undefined' && !window.confirm('Remove the title?')) return;
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const nextTemplate = { ...template };
    delete nextTemplate.title;
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not remove the title.');
  };

  // The way back after a delete: an empty title record the admin can type into - without this a
  // deleted title would be unrecoverable from the UI.
  const handleAddTitle = async docId => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template || template.title != null) return;
    const nextTemplate = { ...template, title: { uk: '', en: '' } };
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not add the title.');
  };

  const persistTemplate = async docId => {
    if (!dirtyDocIds[docId]) return;
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const saved = await writeTemplateToFirebase(docId, template, 'Could not save the paragraph edits.');
    if (saved) {
      setDirtyDocIds(previous => {
        const next = { ...previous };
        delete next[docId];
        return next;
      });
    }
  };

  // --- Data-mode editing (pencil "Data" mode, spec §2) ------------------------------------------
  // --- Selection-based bold/italic + variable insertion --------------------------------------
  // The Bold/Italic/Insert-variable toolbar buttons act on whichever row field currently holds the
  // browser text selection - tracked here rather than passed as props, since a toolbar click always
  // blurs the field first (selectionStart/End survive that, but focus itself moves to the button).
  // One `scope` key addresses any editable row (title / a beforeTitle block / a paragraph, see
  // getTemplateScopeText) so the same toolbar and handlers serve all of them. Every row is always
  // the shared raw {{placeholder}} markup - templates are static and shared across every case, so
  // there is no per-case resolved-value editing layer.

  const fieldNodesRef = useRef({});
  const activeFieldRef = useRef(null);
  const fieldKey = (docId, scope, langKey) => `${docId}#${scope}#${langKey}`;
  // Input mode shows the resolved (final, case-substituted) wording at rest - same as Text mode -
  // instead of the raw {{token}} markup, and swaps to an editable field showing that same resolved
  // wording (never the raw markup, batch 24 §1) for whichever single field was last clicked into.
  // `activeFieldRef` alone can't drive this (a ref mutation doesn't re-render), so this mirrors it
  // into real state.
  const [activeFieldKey, setActiveFieldKey] = useState('');
  const registerFieldNode = (docId, scope, langKey) => node => {
    fieldNodesRef.current[fieldKey(docId, scope, langKey)] = node;
  };
  const handleRichFieldFocus = (docId, scope, langKey, kind) => () => {
    activeFieldRef.current = {
      docId, scope, langKey, kind,
    };
    setActiveFieldKey(fieldKey(docId, scope, langKey));
  };

  const preventSelectionLoss = event => event.preventDefault();

  // Mobile browsers collapse the field's text selection the moment a tap lands anywhere outside
  // it (including on this very toolbar button) unless the touch's own default is prevented -
  // preventDefault on mousedown alone (enough on desktop) doesn't stop that. But preventing
  // touchstart's default also suppresses the synthetic click mobile browsers would otherwise fire
  // afterward, so the action has to run from touchend directly instead of waiting for onClick.
  const formatButtonProps = attr => ({
    onMouseDown: preventSelectionLoss,
    onTouchStart: preventSelectionLoss,
    onTouchEnd: event => {
      event.preventDefault();
      handleApplyInlineFormat(attr);
    },
    onClick: () => handleApplyInlineFormat(attr),
  });

  // Direct-write persistence for a template-kind field (title/beforeTitle/paragraph raw markup) -
  // same direct-set pattern applyParagraphStructureChange uses, never a two-step
  // updateTemplate+persistTemplate, since state updates aren't guaranteed to have flushed before
  // the very next line runs (the toolbar click already blurred the field before this handler runs).
  const commitTemplateScopeText = async (docId, scope, langKey, nextRaw) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const nextTemplate = withTemplateScopeText(template, scope, langKey, nextRaw);
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not save the change.');
  };

  const handleApplyInlineFormat = async attr => {
    const active = activeFieldRef.current;
    if (!active) return;
    const node = fieldNodesRef.current[fieldKey(active.docId, active.scope, active.langKey)];
    if (!node) return;
    // Text mode's field is a plain rendered display, not a textarea (see getContainerSelectionOffsets)
    // - every other mode still reads the native .selectionStart/.selectionEnd off the textarea node.
    const offsets = active.kind === 'text-display'
      ? getContainerSelectionOffsets(node)
      : { start: node.selectionStart, end: node.selectionEnd };
    if (!offsets || offsets.start === offsets.end) {
      toast.error('Select some text first.');
      return;
    }
    let { start, end } = offsets;
    const { docId, scope, langKey } = active;
    // Input mode's field never takes Bold/Italic (the buttons are disabled there) - hard-stop in
    // case a stale focus record from it is still the active field.
    if (active.kind === 'input-plain') return;
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const currentRaw = getTemplateScopeText(template, scope, langKey);
    if (active.kind === 'text-display') {
      ({ start, end } = mapResolvedSelectionToRaw(currentRaw, getContextForTemplate(docId), langKey, start, end));
    }
    // Every row (title, paragraph, beforeTitle) writes straight to the shared template - Text
    // mode's field is the rendered display (plain-text offsets via toggleInlineFormat), Template
    // mode's field is the raw markup itself (raw offsets via toggleRawInlineMarker).
    const nextRaw = active.kind === 'text-display'
      ? toggleInlineFormat(currentRaw, start, end, attr)
      : toggleRawInlineMarker(currentRaw, start, end, attr);
    await commitTemplateScopeText(docId, scope, langKey, nextRaw);
  };

  // --- layoutV2 paragraph/richParagraph full toolbar parity ---------------------------------------
  // A layoutV2 paragraph/richParagraph block's raw content is just its own **bold**/*italic*
  // markup string (layoutV2ParagraphMarkup/layoutV2ParagraphFromMarkup, documentsCatalogUtils.js) -
  // addressed via a `lv2:<index>` scope (layoutV2Scope) that getTemplateScopeText/
  // withTemplateScopeText already understand, exactly like `p:<index>`/`beforeTitle:<index>`/the
  // title scope. That's what lets the mode cycle ({}/I/T), Bold/Italic, and Insert-variable buttons
  // below reuse the very same generic handlers every other paragraph row already has
  // (getParagraphMode/setParagraphModeFor, formatButtonProps, openVariablePicker,
  // handleTemplateScopeChange/persistTemplate) with no bespoke layoutV2-only mechanism at all -
  // only insert/delete/alignment/font-size need their own handlers below, since a layoutV2 block's
  // `style` names a *shared* template style (resolveLayoutV2Style) rather than carrying its own
  // inline style object the way a legacy paragraph's `style` does.
  const applyLayoutV2BlocksChange = async (docId, buildBlocks) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const nextTemplate = {
      ...template,
      layoutV2: { ...template.layoutV2, blocks: buildBlocks(template.layoutV2?.blocks || []) },
    };
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not save the change.');
  };

  // `atIndex` may equal blocks.length to append a new paragraph after the last block.
  const handleInsertLayoutV2Paragraph = (docId, atIndex) => applyLayoutV2BlocksChange(
    docId,
    blocks => [...blocks.slice(0, atIndex), { type: 'paragraph', style: 'body', text: '' }, ...blocks.slice(atIndex)],
  );

  const handleRemoveLayoutV2Block = (docId, atIndex) => {
    if (typeof window !== 'undefined' && !window.confirm('Remove this paragraph?')) return;
    applyLayoutV2BlocksChange(docId, blocks => blocks.filter((_, index) => index !== atIndex));
  };

  const handleCycleLayoutV2Align = (docId, blockIndex) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    const block = template?.layoutV2?.blocks?.[blockIndex];
    if (!block) return;
    const nextAlign = nextParagraphAlign(getEffectiveLayoutV2BlockAlign(template, block));
    applyLayoutV2BlocksChange(docId, blocks => blocks.map((item, index) => (
      index === blockIndex ? { ...item, styleOverrides: { ...item.styleOverrides, align: nextAlign } } : item
    )));
  };

  // A fieldLine's own `style`/`styleOverrides` govern its label (handleCycleLayoutV2Align above),
  // never its value - the value has an entirely separate `valueStyle`/`valueStyleOverrides` pair
  // (see getEffectiveLayoutV2FieldLineValueAlign), so its Align button needs its own cycle function
  // writing to that pair instead.
  const handleCycleLayoutV2FieldLineValueAlign = (docId, blockIndex) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    const block = template?.layoutV2?.blocks?.[blockIndex];
    if (!block) return;
    const nextAlign = nextParagraphAlign(getEffectiveLayoutV2FieldLineValueAlign(template, block));
    applyLayoutV2BlocksChange(docId, blocks => blocks.map((item, index) => (
      index === blockIndex ? { ...item, valueStyleOverrides: { ...item.valueStyleOverrides, align: nextAlign } } : item
    )));
  };

  const setLayoutV2StyleOverrideField = (docId, blockIndex, styleKey, raw) => {
    const parsed = parsePlainNumber(raw);
    if (parsed === undefined) return;
    updateTemplate(docId, template => ({
      ...template,
      layoutV2: {
        ...template.layoutV2,
        blocks: (template.layoutV2?.blocks || []).map((item, index) => {
          if (index !== blockIndex) return item;
          const nextOverrides = { ...item.styleOverrides };
          if (parsed === null) delete nextOverrides[styleKey];
          else nextOverrides[styleKey] = parsed;
          return { ...item, styleOverrides: nextOverrides };
        }),
      },
    }));
  };

  // Same idea as setLayoutV2StyleOverrideField, but for a fieldLine's own value style (font size)
  // instead of the label's - the visible/underlined text is the value, so that's what the settings
  // popover's font-size field should actually be sizing.
  const setLayoutV2FieldLineValueStyleOverrideField = (docId, blockIndex, styleKey, raw) => {
    const parsed = parsePlainNumber(raw);
    if (parsed === undefined) return;
    updateTemplate(docId, template => ({
      ...template,
      layoutV2: {
        ...template.layoutV2,
        blocks: (template.layoutV2?.blocks || []).map((item, index) => {
          if (index !== blockIndex) return item;
          const nextOverrides = { ...item.valueStyleOverrides };
          if (parsed === null) delete nextOverrides[styleKey];
          else nextOverrides[styleKey] = parsed;
          return { ...item, valueStyleOverrides: nextOverrides };
        }),
      },
    }));
  };

  // Batch 26 §6: same condition support as a legacy paragraph's (setParagraphCondition), for a
  // layoutV2 paragraph/richParagraph block - a top-level `condition` field, never one more entry
  // under styleOverrides.
  const setLayoutV2BlockCondition = (docId, blockIndex, raw) => {
    const trimmed = raw.trim();
    updateTemplate(docId, template => ({
      ...template,
      layoutV2: {
        ...template.layoutV2,
        blocks: (template.layoutV2?.blocks || []).map((item, index) => {
          if (index !== blockIndex) return item;
          const next = { ...item };
          if (trimmed) next.condition = trimmed;
          else delete next.condition;
          return next;
        }),
      },
    }));
  };

  // Clinic logo controls (letterhead image column): `hidden` toggles the logo off without
  // discarding its geometry (turning it back on needs no re-entering widthMm/heightMm/etc.);
  // offsetXMm/offsetYMm nudge it within its own column - never the column's own widthMm, so
  // neighboring columns (the clinic contact block) never shift when the logo moves. Every
  // letterhead column is addressed as [blockIndex, columnIndex] since a template could have more
  // than one letterhead (or more than one image column) in principle.
  const applyLayoutV2ImageContentChange = (docId, blockIndex, columnIndex, updateContent) => applyLayoutV2BlocksChange(
    docId,
    blocks => blocks.map((item, index) => {
      if (index !== blockIndex || item.type !== 'letterhead') return item;
      return {
        ...item,
        columns: (item.columns || []).map((column, colIndex) => (
          colIndex !== columnIndex ? column : { ...column, content: updateContent(column.content) }
        )),
      };
    }),
  );

  const handleToggleLayoutV2LogoHidden = (docId, blockIndex, columnIndex) => applyLayoutV2ImageContentChange(
    docId, blockIndex, columnIndex, content => ({ ...content, hidden: !content.hidden }),
  );

  // Which clinic-logo token this column draws (batch 29 §2: the settings popover only exposed
  // show/hide + offsets, with no way to switch {{logo}} <-> {{logo-long}} short of pasting raw
  // JSON) - source stays the token itself (never a resolved data URL), same convention as
  // normalizeLayoutV2Content/LOGO_TOKEN_PATTERN.
  const setLayoutV2LogoVariant = (docId, blockIndex, columnIndex, token) => applyLayoutV2ImageContentChange(
    docId, blockIndex, columnIndex, content => ({ ...content, source: `{{${token}}}` }),
  );

  // A layoutV2 document's logo used to be editable only through the Variant buttons + Show-logo
  // checkbox above, with no way to type or clear the raw token directly - unlike a legacy
  // document's own Logo field (handleLogoFieldChange), which is a plain text input the admin can
  // type {{logo}}/{{logo-long}} into or clear entirely. This mirrors that: typing here sets
  // `source` verbatim (any text, not just the two known tokens), and clearing it removes the logo
  // the same way an empty source already does (normalizeLayoutV2Content/LayoutV2Content render
  // nothing for a blank/unmatched source).
  const setLayoutV2LogoSource = (docId, blockIndex, columnIndex, value) => applyLayoutV2ImageContentChange(
    docId, blockIndex, columnIndex, content => ({ ...content, source: value }),
  );

  // A fieldLine block (label + underlined value + caption, e.g. "дружина ___ КАЦУРА ЮКАКО, ...
  // р.н.,") had no editor at all - the Blocks loop below only ever recognized
  // letterhead/paragraph/richParagraph, so a fieldLine's `value` (its only templated content, e.g.
  // the surrogate mother's own name/birth-date line) silently never showed up here even though it
  // prints in the real document. Its value now shares the exact same T/B/I/insert-variable/align
  // toolbar every other paragraph has (getTemplateScopeText/withTemplateScopeText already
  // understand a fieldLine's value/valueRuns, see layoutV2ParagraphRuns in documentsCatalogUtils),
  // so no dedicated setter is needed here for it - only the label below is still a plain field.

  // The label sits to the left of the underlined value (e.g. "дружина", "та чоловік", bold-in-part
  // "**та**/або сперматозоїди") - present on some fieldLine blocks, absent on others (the surrogate
  // mother's own line has none at all). Whether a block has one is a plain existence check;
  // *editing* it goes through the same generic getTemplateScopeText/handleTemplateScopeChange
  // machinery the value row uses, addressed via its own layoutV2LabelScope - see
  // layoutV2LabelMarkup/layoutV2LabelFromMarkup (documentsCatalogUtils) for why that gives it the
  // exact same T/B/I/insert-variable toolbar instead of only a bare, unformattable text input.
  const hasLayoutV2FieldLineLabel = block => block.label !== undefined || block.labelRuns !== undefined;

  const setLayoutV2LogoOffset = (docId, blockIndex, columnIndex, axisKey, raw) => {
    const parsed = parsePlainNumber(raw);
    if (parsed === undefined) return;
    updateTemplate(docId, template => ({
      ...template,
      layoutV2: {
        ...template.layoutV2,
        blocks: (template.layoutV2?.blocks || []).map((item, index) => {
          if (index !== blockIndex || item.type !== 'letterhead') return item;
          return {
            ...item,
            columns: (item.columns || []).map((column, colIndex) => {
              if (colIndex !== columnIndex) return column;
              const nextContent = { ...column.content };
              if (parsed === null) delete nextContent[axisKey];
              else nextContent[axisKey] = parsed;
              return { ...column, content: nextContent };
            }),
          };
        }),
      },
    }));
  };

  // Insert-variable modal (spec: "кнопка поруч з курсивом... модальне вікно... обрати змінні") -
  // only meaningful for a template-kind field, since only the raw {{placeholder}} markup is ever
  // resolved against a case (an override is already-resolved final text - see buildGeneratedDocument).
  const [variablePickerOpen, setVariablePickerOpen] = useState(false);
  // Which document the picker was opened for (spec §8: the picker's notary entry must resolve
  // against that document's own notary, not a case-wide default) - state, not read off the ref
  // during render, so the modal's context recomputes on the render the ref was set for.
  const [variablePickerTemplateId, setVariablePickerTemplateId] = useState('');
  const pendingInsertRef = useRef(null);

  const openVariablePicker = () => {
    const active = activeFieldRef.current;
    if (!active || active.kind !== 'template') return;
    const node = fieldNodesRef.current[fieldKey(active.docId, active.scope, active.langKey)];
    if (!node) return;
    pendingInsertRef.current = { ...active, start: node.selectionStart, end: node.selectionEnd };
    setVariablePickerTemplateId(active.docId);
    setVariablePickerOpen(true);
  };

  const handleInsertVariable = async path => {
    const pending = pendingInsertRef.current;
    setVariablePickerOpen(false);
    if (!pending) return;
    const { docId, scope, langKey, start, end } = pending;
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const currentRaw = getTemplateScopeText(template, scope, langKey);
    const token = `{{${path}}}`;
    const nextRaw = `${currentRaw.slice(0, start)}${token}${currentRaw.slice(end)}`;
    await commitTemplateScopeText(docId, scope, langKey, nextRaw);
  };

  // Every document now carries its own explicit language(s) + column count (languages/columns,
  // getEffectiveDocLayout) instead of deferring to a page-wide selector - a document that used to
  // pin itself bilingual regardless of that selector (e.g. a notarized declaration meant for a
  // foreign clinic) is no longer a silent, JSON-only override: the same five choices the old
  // page-wide toggle offered (DOCUMENT_LAYOUTS) are set per document from its own gear. A document
  // nobody has touched yet still falls back to the `layout` constant below (the old page-wide
  // default), which is why it, too, is one of the five DOCUMENT_LAYOUTS ids.
  const handleSetDocLayout = async (docId, layoutId) => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const nextTemplate = { ...template };
    if (layoutId === 'two-column') {
      nextTemplate.languages = ['uk', 'en'];
      delete nextTemplate.columns;
    } else {
      const lang = getLayoutLang(layoutId);
      nextTemplate.languages = [lang];
      if (isSingleLanguageTwoColumnLayout(layoutId)) nextTemplate.columns = 2;
      else delete nextTemplate.columns;
    }
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not update the document.');
  };

  // A template carrying `layoutV2.blocks` can render two ways: the exact-layout engine
  // (rendererVersion: 2, spec "Оновити renderer documentsBuilder") or the legacy paragraph
  // renderer, useful for comparing the two before fully switching a document over. Only shown on a
  // row that actually has layoutV2 data to switch to/from - every other document is unaffected.
  const handleToggleLayoutV2 = async docId => {
    const template = catalog.documents.find(item => String(item.id) === String(docId));
    if (!template) return;
    const nextTemplate = { ...template, rendererVersion: template.rendererVersion === 2 ? 1 : 2 };
    await writeTemplateToFirebase(docId, nextTemplate, 'Could not update the document.');
  };

  // --- Deletes (always behind an explicit confirmation) ----------------------------------------

  const handleDeleteTemplate = async template => {
    const name = template.catalogName || template.title?.uk || template.title?.en || template.id;
    if (typeof window !== 'undefined' && !window.confirm(`Delete document "${name}" from the catalog?`)) return;
    try {
      await set(ref(database, `${DOCUMENTS_TEMPLATES_PATH}/${template.id}`), null);
      setCatalog(previous => ({
        ...previous,
        documents: previous.documents.filter(item => String(item.id) !== String(template.id)),
      }));
      setSelectedDocIds(previous => {
        const next = { ...previous };
        delete next[template.id];
        return next;
      });
      toast.success('Document deleted.');
    } catch (deleteError) {
      console.error('Unable to delete document template', deleteError);
      toast.error('Could not delete the document.');
    }
  };

  const handleDeleteCase = async () => {
    const caseRecord = catalog.cases.find(item => String(item.id) === selectedCaseId);
    if (!caseRecord) return;
    const label = buildCaseLabel(catalog, caseRecord);
    if (typeof window !== 'undefined' && !window.confirm(`Delete case "${label}"? Party records stay in the catalog.`)) return;
    try {
      await set(ref(database, `${DOCUMENTS_CASES_PATH}/${caseRecord.id}`), null);
      const remaining = catalog.cases.filter(item => String(item.id) !== selectedCaseId);
      setCatalog(previous => ({ ...previous, cases: remaining }));
      const nextRecent = settings.recentCaseIds.filter(id => id !== selectedCaseId);
      persistSettings({ recentCaseIds: nextRecent });
      const ordered = orderCasesByRecent(remaining, nextRecent);
      setSelectedCaseId(String(ordered[0]?.id || ''));
      toast.success('Case deleted.');
    } catch (deleteError) {
      console.error('Unable to delete case', deleteError);
      toast.error('Could not delete the case.');
    }
  };

  // --- Clinic logo ------------------------------------------------------------------------------

  const handleLogoFileChange = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast.error('The logo must be an image file.');
      return;
    }
    if (file.size > MAX_LOGO_FILE_BYTES) {
      toast.error('The logo file is too large (max 1 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const image = new window.Image();
      image.onload = async () => {
        const userId = auth.currentUser?.uid;
        if (!userId) {
          toast.error('Sign in before uploading the clinic logo.');
          return;
        }

        const clinicId = selectedCase?.relations?.clinicId ? String(selectedCase.relations.clinicId) : '';
        if (!clinicId) {
          toast.error('Select a case with a clinic before uploading the logo.');
          return;
        }

        try {
          // Storage is the source of truth for clinic logos: PDF/DOCX generation lists this
          // folder directly, so uploads no longer need a matching Realtime Database filename
          // write that can fail independently and leave the visible logo state stale.
          const { fileName } = await uploadFileToStorageFolder(file, clinicLogoStorageFolder(clinicId), {
            disableCompression: true,
          });
          // New variants start unassigned - the admin taps "2 col" / "1 col" on the row to say
          // which column layout the file is for.
          setClinicLogos(previous => [...previous.filter(variant => variant.fileName !== fileName), {
            fileName,
            dataUrl,
            layout: '',
            width: image.naturalWidth || 0,
            height: image.naturalHeight || 0,
          }]);
          setClinicLogoError('');
          setClinicLogoRefreshKey(previous => previous + 1);
          toast.success('Clinic logo uploaded to the backend.');
        } catch (uploadError) {
          console.error('Unable to upload clinic logo', uploadError);
          toast.error(String(uploadError?.code || '').includes('unauthorized')
            ? 'The Storage security rules rejected the upload — the documentsBuilder path must allow this account to write.'
            : 'Could not upload the logo to the backend.');
        }
      };
      image.onerror = () => toast.error('Could not read the image file.');
      image.src = dataUrl;
    };
    reader.onerror = () => toast.error('Could not read the image file.');
    reader.readAsDataURL(file);
  };

  const readImageDimensions = useCallback(dataUrl => new Promise(resolve => {
    if (typeof window === 'undefined' || !dataUrl) {
      resolve({ width: 0, height: 0 });
      return;
    }
    const image = new window.Image();
    image.onload = () => resolve({
      width: image.naturalWidth || 0,
      height: image.naturalHeight || 0,
    });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = dataUrl;
  }), []);

  // Writes the clinic's DB logo node ({ file, layout } per variant) and, once the write landed,
  // syncs the in-memory catalog mirror so a later Storage re-list re-applies the assignments.
  const persistLogoAssignments = async (clinicId, variants) => {
    const entries = clinicLogoEntriesToBackend(variants);
    await set(ref(database, clinicLogoDbPath(clinicId)), entries);
    setCatalog(previous => ({
      ...previous,
      clinicLogos: {
        ...previous.clinicLogos,
        [clinicId]: entries.map(entry => ({ file: entry.file, layout: entry.layout || '' })),
      },
    }));
  };

  const handleAssignLogoLayout = async (fileName, layoutTag) => {
    const clinicId = selectedCase?.relations?.clinicId ? String(selectedCase.relations.clinicId) : '';
    if (!clinicId) return;
    const previousVariants = clinicLogos;
    const nextVariants = applyLogoLayoutAssignment(previousVariants, fileName, layoutTag);
    setClinicLogos(nextVariants);
    try {
      await persistLogoAssignments(clinicId, nextVariants);
    } catch (assignError) {
      console.error('Unable to save clinic logo layout assignment', assignError);
      setClinicLogos(previousVariants);
      toast.error('Could not save the logo layout assignment.');
    }
  };

  const handleRemoveLogoVariant = async fileName => {
    if (typeof window !== 'undefined' && !window.confirm('Remove this clinic logo variant from the backend?')) return;
    const clinicId = selectedCase?.relations?.clinicId ? String(selectedCase.relations.clinicId) : '';
    if (!clinicId) return;
    // A variant loaded via the legacy Storage-folder fallback still physically lives there.
    const isLegacyVariant = Boolean(clinicLogos.find(variant => variant.fileName === fileName)?.legacyFolder);
    try {
      await deleteStorageFile(isLegacyVariant
        ? legacyClinicLogoStorageFilePath(clinicId, fileName)
        : clinicLogoStorageFilePath(clinicId, fileName));
      const remaining = clinicLogos.filter(variant => variant.fileName !== fileName);
      setClinicLogos(remaining);
      setClinicLogoRefreshKey(previous => previous + 1);
      // Best effort: drop the deleted file's DB entry too. A stale entry is harmless - the
      // assignments only apply to files Storage still lists.
      persistLogoAssignments(clinicId, remaining).catch(() => {});
      toast.success('Clinic logo variant removed.');
    } catch (removeError) {
      console.error('Unable to remove clinic logo', removeError);
      toast.error('Could not remove the clinic logo.');
    }
  };

  // --- Formatting favourites + per-document overrides (spec §5) ---------------------------------

  // The formatting values currently shown/edited in the panel: the shared defaults, or (when a
  // specific document is targeted) that document's own working draft.
  const activeFormatting = formatDocId ? (docFormatDraft || formatting) : formatting;

  const handleFormatDocChange = nextDocId => {
    setFormatDocId(nextDocId);
    if (!nextDocId) {
      setDocFormatDraft(null);
      return;
    }
    const template = catalog.documents.find(item => String(item.id) === nextDocId);
    setDocFormatDraft(resolveEffectiveDocFormatting(formatting, isLayoutV2Template(template) ? undefined : template?.format, template?.documentStyle));
  };

  const handleSaveFavouriteFormatting = async () => {
    const normalized = normalizeDocFormatting(formatting);
    setFormatting(normalized);
    const saved = await persistSettings({ formatting: normalized });
    if (saved) toast.success('Favourite formatting saved to the backend.');
  };

  // Writes only the values that differ from the shared defaults into that document's `format`
  // field - a value dialed back to match the default drops out of the overrides instead of
  // persisting a redundant copy (spec §5).
  const handleSaveDocFormatOverride = async () => {
    const template = catalog.documents.find(item => String(item.id) === formatDocId);
    // A layoutV2 document's `format` is its own base style (spec §2/§3), never the legacy
    // DEFAULT_DOC_FORMATTING override shape - never let this path write into it.
    if (!template || isLayoutV2Template(template)) return;
    const normalizedDraft = normalizeDocFormatting(docFormatDraft || formatting);
    // An official-form document's own overrides are diffed against its OFFICIAL_FORM_FORMATTING
    // baseline, not the shared branded favourites - otherwise every one of that baseline's values
    // would be written out as a redundant per-document override the moment the admin opens this
    // document in the Format panel (see resolveEffectiveDocFormatting).
    const referenceFormatting = isOfficialFormStyle(template) ? OFFICIAL_FORM_FORMATTING : formatting;
    const overrides = diffDocFormattingOverrides(referenceFormatting, normalizedDraft);
    const nextTemplate = { ...template };
    if (Object.keys(overrides).length) nextTemplate.format = overrides;
    else delete nextTemplate.format;
    const saved = await writeTemplateToFirebase(formatDocId, nextTemplate, 'Could not save the format for this document.');
    if (saved) {
      setDocFormatDraft(normalizedDraft);
      toast.success('Format saved for this document.');
    }
  };

  const handleSaveFormatting = () => (formatDocId ? handleSaveDocFormatOverride() : handleSaveFavouriteFormatting());

  const setFormattingField = (field, value) => {
    if (formatDocId) {
      setDocFormatDraft(previous => ({ ...(previous || activeFormatting), [field]: value }));
    } else {
      setFormatting(previous => ({ ...previous, [field]: value }));
    }
  };

  const resetActiveFormattingTo = source => {
    if (formatDocId) setDocFormatDraft(source);
    else setFormatting(source);
  };

  const numberField = (field, label, step = 1) => (
    <Field key={field}>
      {label}
      <FieldInput
        type="number"
        step={step}
        value={activeFormatting[field]}
        onChange={event => setFormattingField(field, event.target.value === '' ? '' : Number(event.target.value))}
        onBlur={() => resetActiveFormattingTo(normalizeDocFormatting(activeFormatting))}
      />
    </Field>
  );

  // --- Generation --------------------------------------------------------------------------------

  const orderedCases = orderCasesByRecent(catalog.cases, settings.recentCaseIds);
  // Most recently downloaded documents first - whatever hasn't been downloaded yet keeps the
  // catalog's own order, after every recent one.
  const orderedDocuments = orderRecordsByRecentIds(catalog.documents, settings.recentDocIds);
  const selectedTemplates = orderedDocuments.filter(template => selectedDocIds[template.id]);
  // A layoutV2 document is fully self-describing (its own `format`/styleSheet/lineStyles, spec
  // §2/§3) and never reads the legacy per-document format override at all - offering it in this
  // picker would let "Save for this document" overwrite that clean base style with the unrelated
  // DEFAULT_DOC_FORMATTING shape (fontSize/marginTopCm/...) the legacy renderer expects there.
  // A layoutV2 document's own format/styles are edited on the template itself, not through this
  // per-document override picker (batch 29 §2: the standalone Style Editor page this used to point
  // to was removed, styleSheet/page stay editable only via the template JSON).
  const formatOverrideEligibleDocuments = orderedDocuments.filter(template => !isLayoutV2Template(template));
  // The row list only (never the Format section's "Format for: ..." dropdown, which always has to
  // offer every document regardless of what's currently filtered on screen).
  const docSearchNeedle = docSearchQuery.trim().toLowerCase();
  const visibleDocuments = docSearchNeedle
    ? orderedDocuments.filter(template => (
      String(template.catalogName || template.title?.uk || template.title?.en || template.id).toLowerCase().includes(docSearchNeedle)
    ))
    : orderedDocuments;
  const selectedCase = catalog.cases.find(item => String(item.id) === selectedCaseId) || null;
  // Editing children lives on the Parties page (CaseChildbirthTransactionEditor) - a twin case
  // only needs to say here which one this batch of documents resolves against.
  const selectedCaseChildren = toArray(selectedCase?.childbirth?.children);
  // Case-level context, not scoped to any one document - used wherever a specific document's own
  // notary doesn't matter (the completeness checklist, the logo preview, the fallback variable
  // picker). A document that needs its own notary (spec §8: a case can use a different notary per
  // document) resolves its own context via getContextForTemplate below instead.
  const caseContext = resolveCaseContext(catalog, selectedCaseId, { childId: selectedChildId });
  const getContextForTemplate = templateId => resolveCaseContext(catalog, selectedCaseId, { childId: selectedChildId, templateId });
  // Every path referenced anywhere across the checked documents - used below to scope the
  // completeness checklist to what those specific documents actually need (spec 2026-07-24
  // follow-up: an early-stage document like a surrogacy agreement shouldn't warn about a birth
  // that hasn't happened yet, since it never references childbirth/birth-registration data at all).
  const selectedTemplatePaths = selectedTemplates.flatMap(getTemplateReferencedPaths);
  const referencesPathDomain = prefixes => prefixes.some(prefix => selectedTemplatePaths.some(
    path => path === prefix || path.startsWith(`${prefix}.`),
  ));
  const referencesBirthDomain = referencesPathDomain([
    'child', 'children', 'medicalConclusion', 'birthRegistration', 'case.childbirth', 'case.documents.birthRegistrationConsent',
  ]);
  // Which relation each base checklist issue actually gates on - an issue with no listed domain
  // (case.id) is always relevant; everything else only matters once a checked document references
  // that data at all.
  const CHECKLIST_ISSUE_DOMAINS = {
    'case.relations.coupleId': ['wife', 'husband', 'couple'],
    'case.relations.clinicId': ['clinic'],
    'case.relations.surrogateMotherId': ['surrogateMother'],
    'case.childbirth.children': ['child', 'children', 'medicalConclusion', 'birthRegistration', 'case.childbirth', 'case.documents.birthRegistrationConsent'],
  };
  const isChecklistIssueRelevant = issue => {
    const domains = CHECKLIST_ISSUE_DOMAINS[issue];
    return !domains || referencesPathDomain(domains);
  };
  // Pre-export completeness checklist (Batch 18 §5) - non-blocking while editing, listed before
  // export alongside the unresolved-variable warning; missing lookups never crash resolution. Only
  // shown for issues actually relevant to the checked documents (see above) - checking nothing yet
  // shows nothing.
  const caseChecklistIssues = selectedCaseId
    ? [...new Set([
      ...validateCaseRecord(selectedCase).filter(isChecklistIssueRelevant),
      ...(referencesBirthDomain ? validateBirthRegistrationCase(catalog, selectedCaseId) : []),
    ])]
    : [];
  // Рядки перемикача кейсів (CaseSwitcher). issuesCount - лише базова перевірка кейса: звуження
  // під відмічені документи (isChecklistIssueRelevant) має сенс тільки для активного кейса.
  const caseSwitcherItems = orderedCases.map(caseRecord => {
    const { coupleNames, surrogateName, clinicName } = buildCaseTitleParts(catalog, caseRecord);
    const title = coupleNames || String(caseRecord.id);
    return {
      id: String(caseRecord.id),
      title,
      subtitle: [`SM ${surrogateName || 'не вибрана'}`, clinicName].filter(Boolean).join(' · '),
      initials: buildInitials(coupleNames.replace(/&/g, ' ')) || '?',
      issuesCount: validateCaseRecord(caseRecord).filter(issue => issue !== 'case.id').length,
    };
  });
  const selectedCaseParts = buildCaseTitleParts(catalog, selectedCase);
  const handleSelectCase = nextCaseId => {
    setSelectedCaseId(nextCaseId);
    // Opening a case (not just generating from it) bumps it to the front of this list for next
    // time (spec: "обирай першим той, який відкривався останнім").
    if (nextCaseId) persistSettings({ recentCaseIds: upsertRecentCaseId(settings.recentCaseIds, nextCaseId) });
  };
  // A logo only ever appears where a template declares one - via the dedicated `logo` field, or
  // a legacy leading paragraph (spec §5) - never automatically. `showLogo` is just the global
  // permission gate.
  const canRenderLogo = formatting.showLogo !== false;
  const selectedHasLogoToken = canRenderLogo && selectedTemplates.some(
    template => getTemplateLogoType(template) === 'logo',
  );
  const selectedHasLogoLongToken = canRenderLogo && !selectedHasLogoToken && selectedTemplates.some(
    template => getTemplateLogoType(template) === 'logo-long',
  );
  // Live preview above the document list of whichever variant the selected documents will
  // actually draw - or nothing, when none of them reference a logo token.
  const activeLogoVariant = selectedHasLogoToken
    ? getClinicLogo(clinicLogos, 'logo')
    : (selectedHasLogoLongToken ? getClinicLogo(clinicLogos, 'logo-long') : null);
  // Each selected document resolves against its own context (spec §8: a case can use a different
  // notary per document, so there is no single case-wide notary to validate every template
  // against) - computed once here and reused below for both the unresolved-variables scan and the
  // missing-notary check.
  const selectedTemplateContexts = selectedTemplates.map(template => ({
    template,
    context: getContextForTemplate(template.id),
  }));
  // Every unresolved {{path}} across the selected documents for the current case - shown as a
  // non-blocking warning and confirmed again right before a final export (spec §15).
  const unresolvedVariables = [...new Set(selectedTemplateContexts.flatMap(({ template, context }) => (
    context ? validateDocumentTemplate(template, context) : []
  )))].sort();
  // A case with no shipment sourceClinicId set (old cases, or one just cleared - spec §3/§4)
  // resolves caseContext.sourceClinic to null, so every {{sourceClinic.*}} token in a selected
  // template shows up in unresolvedVariables like any other missing field - technically correct
  // (never a leaked {{token}}, never a crash) but "sourceClinic.name.uk, sourceClinic.address.uk,
  // ..." is not a useful message on its own. Surface the actual cause instead, once, and drop the
  // redundant per-field paths from the generic list.
  const missingSourceClinic = Boolean(caseContext) && !caseContext.sourceClinic
    && unresolvedVariables.some(path => path.startsWith('sourceClinic.'));
  // Same idea for the notary (spec §8): a document that references {{notary...}} but whose own
  // notaryId isn't set (or points at a deleted notary) never crashes - it just surfaces one clear
  // message instead of a wall of unresolved notary.* paths.
  const missingNotary = selectedTemplateContexts.some(({ template, context }) => (
    Boolean(context) && !context.notary
    && getTemplateReferencedPaths(template).some(path => path === 'notary' || path.startsWith('notary.'))
  ));
  const visibleUnresolvedVariables = unresolvedVariables.filter(path => {
    if (missingSourceClinic && path.startsWith('sourceClinic.')) return false;
    if (missingNotary && (path === 'notary' || path.startsWith('notary.'))) return false;
    return true;
  });
  const isGenerateDisabled = loading || Boolean(error) || isGenerating || clinicLogoLoading || !selectedTemplates.length || !selectedCase;

  // The selected case's clinicId maps directly to the Storage logo folder. Storage is the
  // source of truth here, so logos uploaded through the app or Firebase Console are discovered
  // without relying on a Realtime Database filename mirror.
  const logoClinicId = selectedCase?.relations?.clinicId ? String(selectedCase.relations.clinicId) : '';
  const clinicLogoStorageKey = `${logoClinicId}:${clinicLogoRefreshKey}`;

  // Fetch every stored logo variant of the selected clinic from Storage; the dimensions are what
  // the PDF/DOCX renderers use to scale each {{logo}}/{{logo-long}} image proportionally.
  useEffect(() => {
    let cancelled = false;
    const [clinicId] = clinicLogoStorageKey.split(':');
    setClinicLogos([]);
    setClinicLogoError('');
    if (!clinicId) {
      setClinicLogoLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setClinicLogoLoading(true);
    const loadVariants = async () => {
      let fileNames = [];
      let activeFolder = clinicLogoStorageFolder(clinicId);
      let usingLegacyFolder = false;
      try {
        fileNames = await listStorageFolderFileNames(activeFolder);
      } catch (listError) {
        console.error('[ClinicLogo] Unable to list', activeFolder, listError);
        if (!cancelled) {
          setClinicLogoError(`Could not list the clinic logo Storage folder - ${describeStorageError(listError)}`);
          setClinicLogoLoading(false);
        }
        return;
      }
      // Batch 17 §1/§2/§8: the canonical Storage folder moved from parties/cases/clinics/{id}/logo
      // to parties/clinics/{id}/logo - a clinic that hasn't been re-uploaded under the new path yet
      // still has its files at the old one, so fall back to reading (never writing) there.
      if (!fileNames.length) {
        const legacyFolder = legacyClinicLogoStorageFolder(clinicId);
        try {
          const legacyFileNames = await listStorageFolderFileNames(legacyFolder);
          if (legacyFileNames.length) {
            fileNames = legacyFileNames;
            activeFolder = legacyFolder;
            usingLegacyFolder = true;
          }
        } catch (legacyListError) {
          console.error('[ClinicLogo] Unable to list legacy folder', legacyFolder, legacyListError);
        }
      }
      if (cancelled) return;
      if (!fileNames.length) {
        setClinicLogoLoading(false);
        return;
      }

      // Storage lists the files; the DB logo node (catalog.clinicLogos) says which of them is
      // assigned to which column layout.
      const assignments = clinicLogoAssignmentsRef.current?.[clinicId] || [];
      const layoutFor = fileName => assignments.find(entry => entry.file === fileName)?.layout || '';
      const results = await Promise.all(fileNames.map(async fileName => {
        try {
          const filePath = usingLegacyFolder
            ? legacyClinicLogoStorageFilePath(clinicId, fileName)
            : clinicLogoStorageFilePath(clinicId, fileName);
          const rawDataUrl = await getStorageFileDataUrl(filePath);
          if (!rawDataUrl) return { fileName, error: 'empty response from Storage' };
          // Same re-encode the surrogate mother profile PDF export applies to uploaded photos:
          // @react-pdf/renderer only reliably embeds baseline JPEG/PNG, so a progressive JPEG or
          // EXIF-rotated logo can fail to appear in the generated PDF with no error.
          const dataUrl = await reencodePdfImageDataUrl(rawDataUrl, { preserveTransparency: true });
          const dimensions = await readImageDimensions(dataUrl);
          return { fileName, variant: { fileName, dataUrl, layout: layoutFor(fileName), legacyFolder: usingLegacyFolder, ...dimensions } };
        } catch (loadLogoError) {
          console.error('[ClinicLogo] Unable to load', fileName, 'from', activeFolder, loadLogoError);
          return { fileName, error: describeStorageError(loadLogoError) };
        }
      }));
      if (cancelled) return;
      const variants = results.map(result => result.variant).filter(Boolean);
      const errors = results.filter(result => result.error).map(result => `${result.fileName} (${result.error})`);
      setClinicLogos(variants);
      // Files are registered but none could be fetched - say so instead of pretending nothing
      // was ever uploaded, and show the real error(s) since "see the browser console" is not
      // reachable from a phone.
      setClinicLogoError(variants.length ? '' : `Could not load the uploaded clinic logo from Storage: ${errors.join('; ') || 'unknown error'}`);
      setClinicLogoLoading(false);
    };
    loadVariants();

    return () => {
      cancelled = true;
    };
  }, [readImageDimensions, clinicLogoStorageKey]);

  const prepareGeneration = () => {
    // Each document resolves its own context (spec §8: per-document notary) rather than sharing
    // one case-level context across every selected template.
    const generated = selectedTemplates.map(template => buildGeneratedDocument(template, getContextForTemplate(template.id)));
    // Each document renders with the shared defaults merged with its own format overrides -
    // independent of whichever document (if any) the Format panel currently targets.
    const formattingByDoc = selectedTemplates.map(template => resolveEffectiveDocFormatting(formatting, template.format, template.documentStyle));
    return {
      generated,
      formattingByDoc,
    };
  };

  const rememberRecentCase = () => {
    persistSettings({ recentCaseIds: upsertRecentCaseId(settings.recentCaseIds, selectedCaseId) });
  };

  // Bumps every just-downloaded document to the front of the Documents list, in download order -
  // the last one downloaded ends up first (spec: "документ, скачаний останнім" is the most
  // popular), the rest keep whatever relative order they already had.
  const rememberRecentDocs = docIds => {
    const nextRecentDocIds = docIds.reduce((recent, docId) => upsertRecentId(recent, docId), settings.recentDocIds);
    persistSettings({ recentDocIds: nextRecentDocIds });
  };

  // Non-blocking warnings are shown inline at all times (spec §15; checklist per Batch 18 §5); the
  // final export step still asks for a confirmation so an admin never ships blanks without noticing.
  const confirmUnresolvedVariables = () => {
    if (typeof window === 'undefined') return true;
    const sections = [];
    if (missingSourceClinic) {
      sections.push('Для цього документа не вибрана клініка-відправник.');
    }
    if (missingNotary) {
      sections.push('Для цього документа не вибрано нотаріуса.');
    }
    if (visibleUnresolvedVariables.length) {
      sections.push(
        `Не вдалося підставити ${visibleUnresolvedVariables.length} змінн${visibleUnresolvedVariables.length === 1 ? 'у' : 'их'}:\n`
        + `${visibleUnresolvedVariables.map(path => `- ${path}`).join('\n')}`,
      );
    }
    if (caseChecklistIssues.length) {
      sections.push(
        `Незаповнені обов'язкові поля кейса (${caseChecklistIssues.length}):\n`
        + `${caseChecklistIssues.map(path => `- ${path}`).join('\n')}`,
      );
    }
    if (!sections.length) return true;
    return window.confirm(`${sections.join('\n\n')}\n\nЗгенерувати документ попри це?`);
  };

  const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); });

  // Every checked document downloads as its own file (spec: "всі обрані документи ... мають бути
  // окремими файлами") - never bundled into one combined multi-page PDF/multi-section DOCX. A
  // short pause between saves keeps the browser from treating a fast run of downloads as a
  // pop-up-style flood and silently blocking everything after the first.
  const MULTI_DOWNLOAD_DELAY_MS = 300;

  const handleGeneratePdf = async () => {
    if (isGenerateDisabled) return;
    if (!confirmUnresolvedVariables()) return;
    setIsGenerating(true);
    try {
      const { generated, formattingByDoc } = prepareGeneration();
      const [{ pdf }, documentsModule] = await Promise.all([
        import('@react-pdf/renderer'),
        import('./DocumentsPdfDocument'),
      ]);
      documentsModule.ensureDocumentsPdfFontsRegistered();
      const DocumentsPdfDocument = documentsModule.default;
      for (let index = 0; index < generated.length; index += 1) {
        const doc = generated[index];
        const pdfProps = {
          documents: [doc],
          layout,
          formatting: formattingByDoc[index],
          clinicLogos,
        };
        // Two-column documents get their column breaks measured, not estimated (planColumnLayouts).
        const columnPlans = await documentsModule.planColumnLayouts(pdf, pdfProps);
        const blob = await pdf(React.createElement(DocumentsPdfDocument, { ...pdfProps, columnPlans })).toBlob();
        saveAs(blob, buildDocumentsFileName(catalog, selectedCase, layout, 'pdf', doc));
        if (index < generated.length - 1) await sleep(MULTI_DOWNLOAD_DELAY_MS);
      }
      rememberRecentCase();
      rememberRecentDocs(generated.map(doc => doc.id));
    } catch (generateError) {
      console.error('Unable to generate documents PDF', generateError);
      toast.error(isStaleChunkError(generateError) ? STALE_APP_MESSAGE : 'Could not generate the PDF.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateDocx = async () => {
    if (isGenerateDisabled) return;
    if (!confirmUnresolvedVariables()) return;
    setIsGenerating(true);
    try {
      const { generated, formattingByDoc } = prepareGeneration();
      const { buildDocumentsDocx } = await import('./documentsDocxBuilder');
      for (let index = 0; index < generated.length; index += 1) {
        const doc = generated[index];
        const blob = await buildDocumentsDocx({
          documents: [doc],
          layout,
          formatting: formattingByDoc[index],
          clinicLogos,
        });
        saveAs(blob, buildDocumentsFileName(catalog, selectedCase, layout, 'docx', doc));
        if (index < generated.length - 1) await sleep(MULTI_DOWNLOAD_DELAY_MS);
      }
      rememberRecentCase();
      rememberRecentDocs(generated.map(doc => doc.id));
    } catch (generateError) {
      console.error('Unable to generate documents DOCX', generateError);
      toast.error(isStaleChunkError(generateError) ? STALE_APP_MESSAGE : 'Could not generate the Word file.');
    } finally {
      setIsGenerating(false);
    }
  };

  // --- Render ------------------------------------------------------------------------------------

  if (!isDocumentsAdmin) {
    return (
      <Page>
        <Shell>
          <StateCard>This page is only available to admins.</StateCard>
        </Shell>
      </Page>
    );
  }

  return (
    <Page>
      <Shell>
        <Header>
          <div>
            <Eyebrow>Admin only</Eyebrow>
            <Title>Documents</Title>
          </div>
          <PageNavMenu />
        </Header>
        <HeaderActionsRow>
          <HeaderActions>
            <MiniButton type="button" onClick={loadDocumentsData} disabled={loading} title="Reload from the backend">
              <FaSyncAlt /> Reload
            </MiniButton>
            <MiniButton type="button" onClick={handleGenerateDocx} disabled={isGenerateDisabled} title="Generate and download the Word file">
              <FaFileWord /> Word
            </MiniButton>
            <PrimaryMiniButton type="button" onClick={handleGeneratePdf} disabled={isGenerateDisabled} title="Generate and download the PDF">
              <FaFilePdf /> {isGenerating ? 'Generating…' : 'PDF'}
            </PrimaryMiniButton>
          </HeaderActions>
        </HeaderActionsRow>

        {loading ? <StateCard>Loading documents data…</StateCard> : null}
        {!loading && error ? <StateCard>{error}</StateCard> : null}

        {!loading && !error ? (
          <>
            <Section>
              <CaseSwitcher
                label="Кейс"
                counterText={selectedCase && caseSwitcherItems.length
                  ? `${caseSwitcherItems.findIndex(item => item.id === selectedCaseId) + 1} з ${caseSwitcherItems.length}`
                  : undefined}
                items={caseSwitcherItems}
                activeId={selectedCaseId}
                onSelect={handleSelectCase}
                searchPlaceholder="Пошук кейса…"
                filters={[
                  { id: 'all', label: 'Усі' },
                  { id: 'incomplete', label: 'Неповні', predicate: item => item.issuesCount > 0 },
                ]}
                primaryAction={{ label: '+ Новий кейс на сторінці Parties', href: '/parties?new=case' }}
                menuActions={selectedCase ? [
                  { id: 'open-parties', label: 'Відкрити в Parties', href: `/parties?case=${encodeURIComponent(selectedCaseId)}` },
                  { id: 'delete-case', label: 'Видалити кейс…', danger: true, onClick: handleDeleteCase },
                ] : []}
              >
                {selectedCase ? (
                  <CaseTiles>
                    <CaseTile>
                      <CaseTileLabel>Сурогатна мама</CaseTileLabel>
                      <CaseTileValue>{selectedCaseParts.surrogateName || '—'}</CaseTileValue>
                    </CaseTile>
                    <CaseTile>
                      <CaseTileLabel>Клініка</CaseTileLabel>
                      <CaseTileValue>{selectedCaseParts.clinicName || '—'}</CaseTileValue>
                    </CaseTile>
                  </CaseTiles>
                ) : null}
                {selectedCaseChildren.length > 1 ? (
                  <div>
                    <CaseTileLabel id="documents-child-picker-label" style={{ marginBottom: 6 }}>Дитина для документа</CaseTileLabel>
                    <ChildSegments role="group" aria-labelledby="documents-child-picker-label">
                      {selectedCaseChildren.map((child, childIndex) => {
                        const activeChildId = selectedChildId || selectedCaseChildren[0]?.id || '';
                        const sexLabel = child.sex === 'female' ? ' · дівч.' : child.sex === 'male' ? ' · хлоп.' : '';
                        return (
                          <ChildSegment
                            key={child.id}
                            type="button"
                            aria-pressed={String(child.id) === String(activeChildId)}
                            onClick={() => setSelectedChildId(child.id)}
                          >
                            {`Дитина ${childIndex + 1}${sexLabel}`}
                          </ChildSegment>
                        );
                      })}
                    </ChildSegments>
                  </div>
                ) : null}
                {caseChecklistIssues.length ? (
                  <ChecklistBox role="group" aria-label="Незаповнені обов'язкові поля">
                    <ChecklistHead>
                      <span>
                        {`${caseChecklistIssues.length} ${pluralUk(caseChecklistIssues.length, [
                          "обов'язкове поле порожнє",
                          "обов'язкові поля порожні",
                          "обов'язкових полів порожні",
                        ])}`}
                      </span>
                      <ChecklistLink to={`/parties?case=${encodeURIComponent(selectedCaseId)}`}>Заповнити ›</ChecklistLink>
                    </ChecklistHead>
                    <ChecklistChips>
                      {caseChecklistIssues.map(issue => (
                        <ChecklistChip key={issue} title={issue}>{describeChecklistIssue(issue)}</ChecklistChip>
                      ))}
                    </ChecklistChips>
                  </ChecklistBox>
                ) : null}
              </CaseSwitcher>
            </Section>

            <Section>
              <SectionHead>
                <SectionTitle>Documents</SectionTitle>
                <SearchInputWrap>
                  <FaSearch aria-hidden="true" />
                  <SearchInput
                    type="search"
                    value={docSearchQuery}
                    onChange={event => setDocSearchQuery(event.target.value)}
                    placeholder="Search documents…"
                    aria-label="Search documents"
                  />
                </SearchInputWrap>
              </SectionHead>
              {docSearchNeedle && !visibleDocuments.length ? (
                <DocSubtitle style={{ marginTop: 8 }}>No documents match &ldquo;{docSearchQuery.trim()}&rdquo;.</DocSubtitle>
              ) : null}
              {activeLogoVariant?.dataUrl ? (
                <DocLogoPreviewRow>
                  <LogoPreview
                    src={activeLogoVariant.dataUrl}
                    alt="Clinic logo used by the selected document(s)"
                    title="The logo variant the selected document(s) will render, based on their {{logo}}/{{logo-long}} tokens"
                    style={selectedHasLogoLongToken ? { width: '100%', maxWidth: '100%' } : undefined}
                  />
                </DocLogoPreviewRow>
              ) : null}
              {missingSourceClinic ? (
                <DocSubtitle style={{ marginTop: 8, color: 'var(--km-danger)' }}>
                  Для цього документа не вибрана клініка-відправник.
                </DocSubtitle>
              ) : null}
              {missingNotary ? (
                <DocSubtitle style={{ marginTop: 8, color: 'var(--km-danger)' }}>
                  Для цього документа не вибрано нотаріуса.
                </DocSubtitle>
              ) : null}
              {visibleUnresolvedVariables.length ? (
                <CollapsibleWarning
                  label={`Не вдалося підставити ${visibleUnresolvedVariables.length} змінн${visibleUnresolvedVariables.length === 1 ? 'у' : 'их'}`}
                >
                  {visibleUnresolvedVariables.join(', ')}
                </CollapsibleWarning>
              ) : null}
              {!catalog.documents.length ? (
                <DocSubtitle style={{ marginTop: 8 }}>No document templates yet — paste them in the technical field below.</DocSubtitle>
              ) : null}
              {visibleDocuments.map(template => {
                const isExpanded = expandedDocId === String(template.id);
                // The builder view mirrors this document's own effective layout (its pinned
                // languages/columns if it has one, else the shared fallback) - both languages as
                // grouped pairs in bilingual mode, a single language otherwise (1 or 2 columns).
                // Using the document's own effective layout here (not just the shared fallback)
                // keeps the editor honest with what actually gets exported for it.
                const effectiveLayout = getEffectiveDocLayout(template, layout);
                const emptyPrintedLanguages = listEmptyPrintedLanguages(template, effectiveLayout);
                const isBilingual = isBilingualLayout(effectiveLayout);
                const showUk = isBilingual || getLayoutLang(effectiveLayout) === 'uk';
                const showEn = isBilingual || getLayoutLang(effectiveLayout) === 'en';
                const isSingle = !(showUk && showEn);
                // A document authored straight from a clean layoutV2 template (e.g.
                // genetic-affinity-certificate) never has any legacy content - the Logo/Before
                // title/Title/paragraph editors below are all empty for it, since its whole
                // printed content lives in layoutV2.blocks instead. Rendering those empty legacy
                // sections just clutters the editor for it (spec: "UI не має відрізнятись для
                // цього документа") - they only ever make sense for a document that actually has
                // legacy content to edit.
                const hasLegacyDocContent = Boolean(
                  (template.beforeTitle || []).length
                  || template.title != null
                  || (template.paragraphs || []).length
                  || String(template.logo || '').trim(),
                );
                const isLayoutV2OnlyDoc = isLayoutV2Template(template) && !hasLegacyDocContent;
                // A layoutV2 document always renders in its own single `languages[0]` (spec: never
                // the page-wide bilingual/column selector) - its paragraph rows show one field,
                // never a uk/en pair.
                const layoutV2Lang = (Array.isArray(template.languages) && template.languages[0]) || 'uk';
                // Needed even while collapsed - the title input right in the row header (below)
                // always shows/edits the resolved value once a case is selected.
                const resolvedDoc = buildGeneratedDocument(template, getContextForTemplate(template.id));
                // The per-paragraph indent slider's "inherit" default - this document's own
                // effective first-line indent, same value generation actually renders with.
                const docFormatting = resolveEffectiveDocFormatting(formatting, template.format, template.documentStyle);
                // Whichever source is currently authoritative (the dedicated `logo` field, or a
                // legacy leading paragraph) shown as one plain-text value the admin can type into
                // directly - never a normalized re-serialization, so a mid-edit/invalid value
                // isn't silently rewritten out from under them.
                const logoFieldValue = String(template.logo || '').trim()
                  ? template.logo
                  : (getParagraphType((template.paragraphs || [])[0]) !== 'text'
                    ? ((template.paragraphs || [])[0]?.uk || (template.paragraphs || [])[0]?.en || '')
                    : '');
                // The Documents-list entry name (spec batch 21 §6: "Заява СМ в РАЦС" is the
                // catalog/list name, never the in-document title) - its own field, `catalogName`,
                // completely separate from `template.title.*` (which only ever prints inside the
                // document itself, see the Title block below and buildGeneratedDocument/the PDF+DOCX
                // renderers, which read title.uk/title.en and nothing else). Legacy templates saved
                // before this field existed fall back to the title text so the list doesn't go blank
                // for them, but any edit here writes catalogName only - it never touches title.
                const catalogNameValue = template.catalogName || template.title?.uk || template.title?.en || template.id;
                const onCatalogNameChange = event => updateTemplate(template.id, current => ({ ...current, catalogName: event.target.value }));
                const onCatalogNameBlur = () => persistTemplate(template.id);
                // Title mode/state - same template/input/text cycle as every paragraph and
                // beforeTitle block. Template and Input both edit the shared markup directly
                // (never a per-case value). Text mode is a read-only preview resolved against the
                // currently selected case - same rule for the title, every paragraph, and every
                // beforeTitle block alike, so an admin always reads real substituted values there,
                // never a raw {{token}} - there is nowhere left to persist a Bold/Italic edit made
                // against resolved text (that used to be a per-case override, which no longer
                // exists), so Text mode is display-only here.
                const titleMode = getParagraphMode(template.id, TITLE_SCOPE);
                const titleIsTemplateMode = titleMode === 'template';
                const titleIsInputMode = titleMode === 'input';
                const titleRawValue = langKey => template.title?.[langKey] || '';
                const titleResolvedValue = langKey => resolvedDoc?.title?.[langKey] ?? '';
                const titleDisplayValue = langKey => (titleIsTemplateMode ? titleRawValue(langKey) : plainTextOf(titleResolvedValue(langKey)));
                const onTitleFieldChange = langKey => event => {
                  const nextRaw = titleIsTemplateMode
                    ? event.target.value
                    : applyResolvedTextEdit(titleRawValue(langKey), getContextForTemplate(template.id), langKey, event.target.value);
                  handleTemplateScopeChange(template.id, TITLE_SCOPE, langKey, nextRaw);
                };
                const onTitleFieldBlur = () => persistTemplate(template.id);
                return (
                  <DocRow key={template.id}>
                    <DocRowHead>
                      <DocCheckbox
                        type="checkbox"
                        checked={Boolean(selectedDocIds[template.id])}
                        onChange={event => setSelectedDocIds(previous => ({ ...previous, [template.id]: event.target.checked }))}
                      />
                      <DocTitleButton
                        type="button"
                        onClick={() => setExpandedDocId(isExpanded ? '' : String(template.id))}
                        style={{ flex: '0 0 auto', width: 'auto' }}
                        title={isExpanded ? 'Collapse' : 'Edit paragraphs'}
                      >
                        {isExpanded ? <FaChevronUp /> : <FaChevronDown />}
                      </DocTitleButton>
                      <AutoInlineTextarea
                        value={catalogNameValue}
                        placeholder="Document name (Documents list)"
                        onChange={onCatalogNameChange}
                        onBlur={onCatalogNameBlur}
                        style={{ flex: 1, minWidth: 0, fontWeight: 600 }}
                        title="The document's entry name in the Documents list - never printed inside the document itself (edit the printed title below, in the Title row)"
                      />
                      {/* One settings popover for everything visual about this document: language(s)
                          + column count (this document's own languages/columns, no longer a
                          page-wide selector - see handleSetDocLayout), the renderer switch, and the
                          document-level font size / first-line indent that used to live in a second
                          button (the sliders icon) right next to this one. The renderer switch only
                          ever shows when it's a real choice: either this document actually has
                          legacy content to compare against, or its layoutV2 blocks exist but aren't
                          currently active (an imported template, or one left on rendererVersion 1 by
                          an earlier version) - shown so it can be recovered. A document that's
                          already settled on layoutV2 with no legacy content at all (e.g.
                          genetic-affinity-certificate) has no real "renderer" to switch to/from, so
                          the control stays hidden for it instead of offering a fake choice. */}
                      <DocLayoutSettingsPopoverButton
                        open={openLayoutSettingsDocId === String(template.id)}
                        onToggle={() => toggleLayoutSettingsPopover(String(template.id))}
                        onClose={closeLayoutSettingsPopover}
                        activeLayout={effectiveLayout}
                        onSetLayout={layoutId => handleSetDocLayout(template.id, layoutId)}
                        hasLayoutV2={Boolean(template.layoutV2?.blocks) && (hasLegacyDocContent || !isLayoutV2Template(template))}
                        layoutV2Active={isLayoutV2Template(template)}
                        onToggleLayoutV2={() => handleToggleLayoutV2(template.id)}
                        fontSizeValue={template.format?.fontSize !== undefined ? String(template.format.fontSize) : ''}
                        fontSizePlaceholder={String(formatting.fontSize)}
                        onSetFontSize={raw => setDocFormatField(template.id, 'fontSize', raw)}
                        indentValue={template.format?.firstLineIndentCm !== undefined ? String(template.format.firstLineIndentCm) : ''}
                        indentPlaceholder={formatting.firstLineIndentCm.toFixed(1)}
                        onSetIndent={raw => setDocFormatField(template.id, 'firstLineIndentCm', raw)}
                        marginFields={PAGE_MARGIN_FIELDS.map(field => ({
                          ...field,
                          value: template.format?.[field.key] !== undefined ? String(template.format[field.key]) : '',
                          placeholder: Number(formatting[field.key]).toFixed(1),
                        }))}
                        onSetFormatField={(key, raw) => setDocFormatField(template.id, key, raw)}
                        onFieldBlur={() => persistTemplate(template.id)}
                      />
                      <DangerButton type="button" onClick={() => handleDeleteTemplate(template)} title="Delete document">
                        <FaTrash />
                      </DangerButton>
                    </DocRowHead>
                    {emptyPrintedLanguages.length ? (
                      <DocSubtitle style={{ color: 'var(--km-danger, #b4432d)', marginTop: 4 }}>
                        {`Обраний макет друкує ${emptyPrintedLanguages.map(lang => (lang === 'en' ? 'англійську' : 'українську')).join(' й ')}, а тексту цією мовою в документі немає — змініть мову в ⚙.`}
                      </DocSubtitle>
                    ) : null}
                    {isExpanded ? (
                      <div style={{ marginTop: 6 }}>
                        {!isLayoutV2OnlyDoc ? (
                          <>
                        <ParagraphEditorBlock>
                          <ParagraphControlsRow>
                            <DocSubtitle style={{ fontWeight: 700 }}>Logo (before title)</DocSubtitle>
                          </ParagraphControlsRow>
                          <FieldInput
                            type="text"
                            value={logoFieldValue}
                            placeholder="{{logo}} or {{logo-long}} - empty for no logo"
                            onChange={event => handleLogoFieldChange(template.id, event.target.value)}
                            onBlur={() => persistTemplate(template.id)}
                            style={{ width: '100%' }}
                          />
                        </ParagraphEditorBlock>
                        <DocSubtitle style={{ fontWeight: 700, marginTop: 10 }}>Before title</DocSubtitle>
                        {(template.beforeTitle || []).map((block, index) => {
                          const scope = beforeTitleScope(index);
                          // Task 2: the identical toolbar every paragraph row has - the same
                          // {}/I/T mode cycle, Bold, Italic, Insert-variable, alignment (§1.5),
                          // formatting (§1.3), delete - no block-specific exceptions. beforeTitle
                          // still has no per-case override layer (see getTemplateScopeText), so
                          // all three modes read/write the shared template text: 'template' edits
                          // the raw markup, 'input' retypes the de-markup'd wording, 'text'
                          // applies Bold/Italic to a selection in place. In the formatting
                          // popover the block's "indent" field is the whole signer block's offset
                          // in percent (§1.3, notarial layout standard §3.3).
                          const mode = getParagraphMode(template.id, scope);
                          const isTemplateMode = mode === 'template';
                          const isInputMode = mode === 'input';
                          const isTextMode = mode === 'text';
                          const rawValue = langKey => getTemplateScopeText(template, scope, langKey);
                          // Same rule as the title/paragraph rows below: both Text mode and a
                          // focused Input mode field show the resolved-against-the-current-case
                          // value (real names/dates), never the raw {{token}} markup -
                          // resolveBeforeTitleBlocks already fills every placeholder when building
                          // resolvedDoc, this just has to read it (batch 24 §1).
                          const beforeTitleResolvedValue = langKey => resolvedDoc?.beforeTitle?.[index]?.[langKey] ?? '';
                          const displayValue = langKey => (isTemplateMode ? rawValue(langKey) : plainTextOf(beforeTitleResolvedValue(langKey)));
                          const onChange = langKey => event => {
                            const nextRaw = isTemplateMode
                              ? event.target.value
                              : applyResolvedTextEdit(rawValue(langKey), getContextForTemplate(template.id), langKey, event.target.value);
                            handleTemplateScopeChange(template.id, scope, langKey, nextRaw);
                          };
                          const onBlur = () => persistTemplate(template.id);
                          const fieldKind = isTemplateMode ? 'template' : 'input-plain';
                          return (
                            <ParagraphEditorBlock key={`${template.id}-before-title-${index}`}>
                              <ParagraphControlsRow>
                                <SmallButton
                                  type="button"
                                  onClick={() => handleInsertBeforeTitle(template.id, index)}
                                  title="Insert a new block above this one"
                                >
                                  <FaPlus />
                                </SmallButton>
                                <RowLine style={{ gap: 6 }}>
                                  <SmallButton
                                    type="button"
                                    onClick={() => setParagraphModeFor(template.id, scope, nextParagraphMode(mode))}
                                    title={PARAGRAPH_MODE_TITLE[mode]}
                                  >
                                    {PARAGRAPH_MODE_ICON[mode]}
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={isInputMode}
                                    {...formatButtonProps('bold')}
                                    title="Bold the selected text"
                                  >
                                    <FaBold />
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={isInputMode}
                                    {...formatButtonProps('italic')}
                                    title="Italicize the selected text"
                                  >
                                    <FaItalic />
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={!isTemplateMode}
                                    onMouseDown={preventSelectionLoss}
                                    onClick={openVariablePicker}
                                    title="Insert a variable"
                                  >
                                    <FaCode />
                                  </SmallButton>
                                  <AlignCycleButton
                                    align={getEffectiveParagraphAlign(block)}
                                    onCycle={() => handleCycleAlign(template.id, scope)}
                                  />
                                  <FormatPopoverButton
                                    open={openFormatKey === formatPopoverKey(template.id, scope)}
                                    onToggle={() => toggleFormatPopover(template.id, scope)}
                                    onClose={() => closeFormatPopover(template.id)}
                                    buttonTitle="Block formatting - font size (pt) and the signer block's offset (%)"
                                    fields={[
                                      {
                                        key: 'fontSize',
                                        label: 'Font size (pt)',
                                        value: getParagraphStyle(block).fontSize !== undefined ? String(getParagraphStyle(block).fontSize) : '',
                                        placeholder: String(docFormatting.fontSize),
                                        onApply: raw => setScopeStyleField(template.id, scope, 'fontSize', raw),
                                        onFieldBlur: () => persistTemplate(template.id),
                                      },
                                      {
                                        key: 'offsetPercent',
                                        label: 'Offset (%)',
                                        value: template.beforeTitleOffsetPercent !== undefined ? String(template.beforeTitleOffsetPercent) : '',
                                        placeholder: DEFAULT_SIGNER_BLOCK_OFFSET_PERCENT.toFixed(1),
                                        onApply: raw => setBeforeTitleOffset(template.id, raw),
                                        onFieldBlur: () => persistTemplate(template.id),
                                      },
                                    ]}
                                  />
                                  <DangerButton
                                    type="button"
                                    onClick={() => handleRemoveBeforeTitle(template.id, index)}
                                    title="Remove this block"
                                  >
                                    <FaTrash />
                                  </DangerButton>
                                </RowLine>
                              </ParagraphControlsRow>
                              <ParagraphPair $single={isSingle} $plain>
                                {showUk ? (
                                  <ParagraphFieldColumn>
                                    {isTextMode || (isInputMode && activeFieldKey !== fieldKey(template.id, scope, 'uk')) ? (
                                      <TextModeDisplay
                                        ref={registerFieldNode(template.id, scope, 'uk')}
                                        onMouseUp={isTextMode ? handleRichFieldFocus(template.id, scope, 'uk', 'text-display') : undefined}
                                        onTouchEnd={isTextMode ? handleRichFieldFocus(template.id, scope, 'uk', 'text-display') : undefined}
                                        onMouseDown={isInputMode ? handleRichFieldFocus(template.id, scope, 'uk', fieldKind) : undefined}
                                        title={isInputMode ? 'Click to edit the wording' : undefined}
                                      >
                                        <FormattedRunsPreview text={beforeTitleResolvedValue('uk')} />
                                      </TextModeDisplay>
                                    ) : isInputMode ? (
                                      <RichResolvedTextField
                                        ref={registerFieldNode(template.id, scope, 'uk')}
                                        initialText={beforeTitleResolvedValue('uk')}
                                        placeholder="Before title (uk)"
                                        onPlainTextChange={nextPlain => onChange('uk')({ target: { value: nextPlain } })}
                                        onFocus={handleRichFieldFocus(template.id, scope, 'uk', fieldKind)}
                                        onBlur={onBlur}
                                      />
                                    ) : (
                                      <AutoInlineTextarea
                                        ref={registerFieldNode(template.id, scope, 'uk')}
                                        value={displayValue('uk')}
                                        placeholder="Before title (uk)"
                                        onFocus={handleRichFieldFocus(template.id, scope, 'uk', fieldKind)}
                                        onChange={onChange('uk')}
                                        onBlur={onBlur}
                                      />
                                    )}
                                  </ParagraphFieldColumn>
                                ) : null}
                                {showEn ? (
                                  <ParagraphFieldColumn>
                                    {isTextMode || (isInputMode && activeFieldKey !== fieldKey(template.id, scope, 'en')) ? (
                                      <TextModeDisplay
                                        ref={registerFieldNode(template.id, scope, 'en')}
                                        onMouseUp={isTextMode ? handleRichFieldFocus(template.id, scope, 'en', 'text-display') : undefined}
                                        onTouchEnd={isTextMode ? handleRichFieldFocus(template.id, scope, 'en', 'text-display') : undefined}
                                        onMouseDown={isInputMode ? handleRichFieldFocus(template.id, scope, 'en', fieldKind) : undefined}
                                        title={isInputMode ? 'Click to edit the wording' : undefined}
                                      >
                                        <FormattedRunsPreview text={beforeTitleResolvedValue('en')} />
                                      </TextModeDisplay>
                                    ) : isInputMode ? (
                                      <RichResolvedTextField
                                        ref={registerFieldNode(template.id, scope, 'en')}
                                        initialText={beforeTitleResolvedValue('en')}
                                        placeholder="Before title (en)"
                                        onPlainTextChange={nextPlain => onChange('en')({ target: { value: nextPlain } })}
                                        onFocus={handleRichFieldFocus(template.id, scope, 'en', fieldKind)}
                                        onBlur={onBlur}
                                      />
                                    ) : (
                                      <AutoInlineTextarea
                                        ref={registerFieldNode(template.id, scope, 'en')}
                                        value={displayValue('en')}
                                        placeholder="Before title (en)"
                                        onFocus={handleRichFieldFocus(template.id, scope, 'en', fieldKind)}
                                        onChange={onChange('en')}
                                        onBlur={onBlur}
                                      />
                                    )}
                                  </ParagraphFieldColumn>
                                ) : null}
                              </ParagraphPair>
                            </ParagraphEditorBlock>
                          );
                        })}
                        <ParagraphControlsRow style={{ justifyContent: 'flex-start' }}>
                          <SmallButton
                            type="button"
                            onClick={() => handleInsertBeforeTitle(template.id, (template.beforeTitle || []).length)}
                            title="Append a new block at the end of Before title"
                          >
                            <FaPlus />
                          </SmallButton>
                        </ParagraphControlsRow>
                        {(() => {
                          // Title (uk)/(en) always shown as a paired, symmetric row, never a
                          // separate uk-in-the-header + en-below split. Printed inside the document
                          // from title.uk/title.en only - never the catalogName above. An ordinary
                          // paragraph with the full standard toolbar - alignment cycle (default
                          // Center), formatting popover, delete. A template whose title was deleted
                          // shows only a "+" to add it back. Templates are static and shared across
                          // every case, so the title is always edited as raw markup - there is no
                          // per-case resolved-text mode.
                          if (template.title == null) {
                            return (
                              <ParagraphControlsRow style={{ justifyContent: 'flex-start', marginTop: 10 }}>
                                <SmallButton
                                  type="button"
                                  onClick={() => handleAddTitle(template.id)}
                                  title="Add a title to this document"
                                >
                                  <FaPlus /> Title
                                </SmallButton>
                              </ParagraphControlsRow>
                            );
                          }
                          // Only reaches an AutoInlineTextarea in Template/Input mode - Text mode
                          // renders the read-only TextModeDisplay below instead.
                          const titleFieldKind = titleIsTemplateMode ? 'template' : 'input-plain';
                          const titleStyle = getParagraphStyle(template.title);
                          return (
                            <ParagraphEditorBlock>
                              <ParagraphControlsRow>
                                <DocSubtitle style={{ fontWeight: 700 }}>Title</DocSubtitle>
                                <RowLine style={{ gap: 6 }}>
                                  <SmallButton
                                    type="button"
                                    onClick={() => setParagraphModeFor(template.id, TITLE_SCOPE, nextParagraphMode(titleMode))}
                                    title={PARAGRAPH_MODE_TITLE[titleMode]}
                                  >
                                    {PARAGRAPH_MODE_ICON[titleMode]}
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={titleIsInputMode}
                                    {...formatButtonProps('bold')}
                                    title="Bold the selected text"
                                  >
                                    <FaBold />
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={titleIsInputMode}
                                    {...formatButtonProps('italic')}
                                    title="Italicize the selected text"
                                  >
                                    <FaItalic />
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={!titleIsTemplateMode}
                                    onMouseDown={preventSelectionLoss}
                                    onClick={openVariablePicker}
                                    title="Insert a variable"
                                  >
                                    <FaCode />
                                  </SmallButton>
                                  <AlignCycleButton
                                    align={getEffectiveTitleAlign(template.title)}
                                    onCycle={() => handleCycleAlign(template.id, TITLE_SCOPE)}
                                  />
                                  <FormatPopoverButton
                                    open={openFormatKey === formatPopoverKey(template.id, TITLE_SCOPE)}
                                    onToggle={() => toggleFormatPopover(template.id, TITLE_SCOPE)}
                                    onClose={() => closeFormatPopover(template.id)}
                                    buttonTitle="Title formatting - font size (pt); empty = inherit the document's title size"
                                    fields={[
                                      {
                                        key: 'fontSize',
                                        label: 'Font size (pt)',
                                        value: titleStyle.fontSize !== undefined ? String(titleStyle.fontSize) : '',
                                        placeholder: String(docFormatting.titleFontSize),
                                        onApply: raw => setScopeStyleField(template.id, TITLE_SCOPE, 'fontSize', raw),
                                        onFieldBlur: () => persistTemplate(template.id),
                                      },
                                    ]}
                                  />
                                  <DangerButton
                                    type="button"
                                    onClick={() => handleRemoveTitle(template.id)}
                                    title="Remove the title"
                                  >
                                    <FaTrash />
                                  </DangerButton>
                                </RowLine>
                              </ParagraphControlsRow>
                              <ParagraphPair $single={isSingle} $plain>
                                {showUk ? (
                                  <ParagraphFieldColumn>
                                    {titleMode === 'text' || (titleIsInputMode && activeFieldKey !== fieldKey(template.id, TITLE_SCOPE, 'uk')) ? (
                                      <TextModeDisplay
                                        onMouseDown={titleIsInputMode ? handleRichFieldFocus(template.id, TITLE_SCOPE, 'uk', titleFieldKind) : undefined}
                                        title={titleIsInputMode ? 'Click to edit the wording' : undefined}
                                      >
                                        <FormattedRunsPreview text={titleResolvedValue('uk')} />
                                      </TextModeDisplay>
                                    ) : titleIsInputMode ? (
                                      <RichResolvedTextField
                                        ref={registerFieldNode(template.id, TITLE_SCOPE, 'uk')}
                                        initialText={titleResolvedValue('uk')}
                                        placeholder="Title (uk)"
                                        onPlainTextChange={nextPlain => onTitleFieldChange('uk')({ target: { value: nextPlain } })}
                                        onFocus={handleRichFieldFocus(template.id, TITLE_SCOPE, 'uk', titleFieldKind)}
                                        onBlur={onTitleFieldBlur}
                                      />
                                    ) : (
                                      <AutoInlineTextarea
                                        ref={registerFieldNode(template.id, TITLE_SCOPE, 'uk')}
                                        value={titleDisplayValue('uk')}
                                        placeholder="Title (uk)"
                                        onFocus={handleRichFieldFocus(template.id, TITLE_SCOPE, 'uk', titleFieldKind)}
                                        onChange={onTitleFieldChange('uk')}
                                        onBlur={onTitleFieldBlur}
                                      />
                                    )}
                                  </ParagraphFieldColumn>
                                ) : null}
                                {showEn ? (
                                  <ParagraphFieldColumn>
                                    {titleMode === 'text' || (titleIsInputMode && activeFieldKey !== fieldKey(template.id, TITLE_SCOPE, 'en')) ? (
                                      <TextModeDisplay
                                        onMouseDown={titleIsInputMode ? handleRichFieldFocus(template.id, TITLE_SCOPE, 'en', titleFieldKind) : undefined}
                                        title={titleIsInputMode ? 'Click to edit the wording' : undefined}
                                      >
                                        <FormattedRunsPreview text={titleResolvedValue('en')} />
                                      </TextModeDisplay>
                                    ) : titleIsInputMode ? (
                                      <RichResolvedTextField
                                        ref={registerFieldNode(template.id, TITLE_SCOPE, 'en')}
                                        initialText={titleResolvedValue('en')}
                                        placeholder="Title (en)"
                                        onPlainTextChange={nextPlain => onTitleFieldChange('en')({ target: { value: nextPlain } })}
                                        onFocus={handleRichFieldFocus(template.id, TITLE_SCOPE, 'en', titleFieldKind)}
                                        onBlur={onTitleFieldBlur}
                                      />
                                    ) : (
                                      <AutoInlineTextarea
                                        ref={registerFieldNode(template.id, TITLE_SCOPE, 'en')}
                                        value={titleDisplayValue('en')}
                                        placeholder="Title (en)"
                                        onFocus={handleRichFieldFocus(template.id, TITLE_SCOPE, 'en', titleFieldKind)}
                                        onChange={onTitleFieldChange('en')}
                                        onBlur={onTitleFieldBlur}
                                      />
                                    )}
                                  </ParagraphFieldColumn>
                                ) : null}
                              </ParagraphPair>
                            </ParagraphEditorBlock>
                          );
                        })()}
                        {(template.paragraphs || []).map((paragraph, index) => {
                          const scope = paragraphScope(index);
                          // Same template/input/text mode cycle as beforeTitle - Template and
                          // Input both edit the shared markup directly. Text mode is a read-only
                          // preview resolved against the selected case (real values substituted,
                          // not raw {{tokens}}) - there is nowhere left to persist a Bold/Italic
                          // edit made against resolved text, so only Template mode's raw markers
                          // stay editable for formatting.
                          const mode = getParagraphMode(template.id, scope);
                          const isTemplateMode = mode === 'template';
                          const isInputMode = mode === 'input';
                          const isTextMode = mode === 'text';
                          const rawValue = langKey => paragraph?.[langKey] || '';
                          const resolvedValue = langKey => resolvedDoc?.paragraphs?.[index]?.[langKey] ?? '';
                          const displayValue = langKey => (isTemplateMode ? rawValue(langKey) : plainTextOf(resolvedValue(langKey)));
                          const onChange = langKey => event => {
                            const nextRaw = isTemplateMode
                              ? event.target.value
                              : applyResolvedTextEdit(rawValue(langKey), getContextForTemplate(template.id), langKey, event.target.value);
                            handleTemplateScopeChange(template.id, scope, langKey, nextRaw);
                          };
                          const onBlur = () => persistTemplate(template.id);
                          const fieldKind = isTemplateMode ? 'template' : 'input-plain';
                          // This paragraph's own stored style overrides, whichever backend shape
                          // they are in (consolidated `style` key or legacy flat fields).
                          const paragraphStyle = getParagraphStyle(paragraph);
                          return (
                            // Boxed together so it's unambiguous which paragraph the toolbar acts
                            // on: the +/mode-switch/Bold/Italic/Delete controls and the paragraph's
                            // own text live inside the same visible border.
                            <ParagraphEditorBlock key={`${template.id}-p-${index}`}>
                              <ParagraphControlsRow>
                                <SmallButton
                                  type="button"
                                  onClick={() => handleInsertParagraph(template.id, index)}
                                  title="Insert a new custom paragraph above this one"
                                >
                                  <FaPlus />
                                </SmallButton>
                                <RowLine style={{ gap: 6 }}>
                                  <SmallButton
                                    type="button"
                                    onClick={() => setParagraphModeFor(template.id, scope, nextParagraphMode(mode))}
                                    title={PARAGRAPH_MODE_TITLE[mode]}
                                  >
                                    {PARAGRAPH_MODE_ICON[mode]}
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={isInputMode}
                                    {...formatButtonProps('bold')}
                                    title="Bold the selected text"
                                  >
                                    <FaBold />
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={isInputMode}
                                    {...formatButtonProps('italic')}
                                    title="Italicize the selected text"
                                  >
                                    <FaItalic />
                                  </SmallButton>
                                  <SmallButton
                                    type="button"
                                    disabled={!isTemplateMode}
                                    onMouseDown={preventSelectionLoss}
                                    onClick={openVariablePicker}
                                    title="Insert a variable"
                                  >
                                    <FaCode />
                                  </SmallButton>
                                  <AlignCycleButton
                                    align={getEffectiveParagraphAlign(paragraph)}
                                    onCycle={() => handleCycleAlign(template.id, scope)}
                                  />
                                  <SmallButton
                                    type="button"
                                    disabled={index === 0}
                                    onClick={() => handleToggleParagraphJoinPrevious(template.id, index)}
                                    title={paragraph?.joinWithPrevious
                                      ? 'Continues the previous paragraph, no line break/indent. Tap to split into its own paragraph again.'
                                      : 'Continue the previous paragraph instead of starting a new one (no line break/indent) - for a conditional clause mid-sentence.'}
                                  >
                                    {paragraph?.joinWithPrevious ? <FaLink /> : <FaUnlink />}
                                  </SmallButton>
                                  <FormatPopoverButton
                                    open={openFormatKey === formatPopoverKey(template.id, scope)}
                                    onToggle={() => toggleFormatPopover(template.id, scope)}
                                    onClose={() => closeFormatPopover(template.id)}
                                    buttonTitle="Paragraph formatting - font size (pt), first-line indent (cm), and condition; empty = inherit/always shown"
                                    fields={[
                                      {
                                        key: 'fontSize',
                                        label: 'Font size (pt)',
                                        value: paragraphStyle.fontSize !== undefined ? String(paragraphStyle.fontSize) : '',
                                        placeholder: String(docFormatting.fontSize),
                                        onApply: raw => setScopeStyleField(template.id, scope, 'fontSize', raw),
                                        onFieldBlur: () => persistTemplate(template.id),
                                      },
                                      {
                                        key: 'indentCm',
                                        label: 'First line indent (cm)',
                                        value: paragraphStyle.indentCm !== undefined ? String(paragraphStyle.indentCm) : '',
                                        placeholder: docFormatting.firstLineIndentCm.toFixed(1),
                                        onApply: raw => setScopeStyleField(template.id, scope, 'indentCm', raw),
                                        onFieldBlur: () => persistTemplate(template.id),
                                      },
                                      {
                                        key: 'condition',
                                        type: 'text',
                                        label: 'Condition (context path, ! to negate; empty = always shown)',
                                        value: paragraph?.condition || '',
                                        placeholder: 'e.g. geneticAffinityCertificate.oocyteSourceIsWife',
                                        onApply: raw => setParagraphCondition(template.id, index, raw),
                                        onFieldBlur: () => persistTemplate(template.id),
                                      },
                                    ]}
                                  />
                                  <DangerButton
                                    type="button"
                                    onClick={() => handleRemoveParagraph(template.id, index)}
                                    title="Remove this paragraph"
                                  >
                                    <FaTrash />
                                  </DangerButton>
                                </RowLine>
                              </ParagraphControlsRow>
                              <ParagraphPair $single={isSingle} $plain>
                                {showUk ? (
                                  <ParagraphFieldColumn>
                                    {isTextMode || (isInputMode && activeFieldKey !== fieldKey(template.id, scope, 'uk')) ? (
                                      <TextModeDisplay
                                        onMouseDown={isInputMode ? handleRichFieldFocus(template.id, scope, 'uk', fieldKind) : undefined}
                                        title={isInputMode ? 'Click to edit the wording' : undefined}
                                      >
                                        <FormattedRunsPreview text={resolvedValue('uk')} />
                                      </TextModeDisplay>
                                    ) : isInputMode ? (
                                      <RichResolvedTextField
                                        ref={registerFieldNode(template.id, scope, 'uk')}
                                        initialText={resolvedValue('uk')}
                                        placeholder="Paragraph (uk)"
                                        onPlainTextChange={nextPlain => onChange('uk')({ target: { value: nextPlain } })}
                                        onFocus={handleRichFieldFocus(template.id, scope, 'uk', fieldKind)}
                                        onBlur={onBlur}
                                      />
                                    ) : (
                                      <AutoInlineTextarea
                                        ref={registerFieldNode(template.id, scope, 'uk')}
                                        value={displayValue('uk')}
                                        placeholder="Paragraph (uk)"
                                        onFocus={handleRichFieldFocus(template.id, scope, 'uk', fieldKind)}
                                        onChange={onChange('uk')}
                                        onBlur={onBlur}
                                      />
                                    )}
                                  </ParagraphFieldColumn>
                                ) : null}
                                {showEn ? (
                                  <ParagraphFieldColumn>
                                    {isTextMode || (isInputMode && activeFieldKey !== fieldKey(template.id, scope, 'en')) ? (
                                      <TextModeDisplay
                                        onMouseDown={isInputMode ? handleRichFieldFocus(template.id, scope, 'en', fieldKind) : undefined}
                                        title={isInputMode ? 'Click to edit the wording' : undefined}
                                      >
                                        <FormattedRunsPreview text={resolvedValue('en')} />
                                      </TextModeDisplay>
                                    ) : isInputMode ? (
                                      <RichResolvedTextField
                                        ref={registerFieldNode(template.id, scope, 'en')}
                                        initialText={resolvedValue('en')}
                                        placeholder="Paragraph (en)"
                                        onPlainTextChange={nextPlain => onChange('en')({ target: { value: nextPlain } })}
                                        onFocus={handleRichFieldFocus(template.id, scope, 'en', fieldKind)}
                                        onBlur={onBlur}
                                      />
                                    ) : (
                                      <AutoInlineTextarea
                                        ref={registerFieldNode(template.id, scope, 'en')}
                                        value={displayValue('en')}
                                        placeholder="Paragraph (en)"
                                        onFocus={handleRichFieldFocus(template.id, scope, 'en', fieldKind)}
                                        onChange={onChange('en')}
                                        onBlur={onBlur}
                                      />
                                    )}
                                  </ParagraphFieldColumn>
                                ) : null}
                              </ParagraphPair>
                            </ParagraphEditorBlock>
                          );
                        })}
                        <ParagraphControlsRow style={{ justifyContent: 'flex-start' }}>
                          <SmallButton
                            type="button"
                            onClick={() => handleInsertParagraph(template.id, (template.paragraphs || []).length)}
                            title="Append a new custom paragraph at the end of the document"
                          >
                            <FaPlus />
                          </SmallButton>
                        </ParagraphControlsRow>
                          </>
                        ) : null}
                        {/* Paragraph/richParagraph blocks of a layoutV2 template: the same toolbar
                            every other paragraph row has (mode cycle, Bold, Italic, Insert-
                            variable, alignment, formatting, insert/delete) - see
                            applyLayoutV2BlocksChange and friends above for why this needs no
                            bespoke editing mechanism of its own. Every other block type
                            (letterhead, fieldLine, signatureTable, ...) has no free-text content
                            to edit here at all. */}
                        {isLayoutV2Template(template) ? (
                          <>
                            {/* Task 2 (batch 26): one continuous list, in the template's own
                                blocks order (letterhead first, same as it prints) - a block holding
                                the clinic logo gets the exact same card/border/spacing as one
                                holding text, never a visually special-cased section of its own. */}
                            <DocSubtitle style={{ fontWeight: 700, marginTop: 10 }}>Blocks</DocSubtitle>
                            {template.layoutV2.blocks.map((block, blockIndex) => {
                              if (block?.type === 'letterhead') {
                                return (block.columns || []).map((column, columnIndex) => {
                                  if (column?.content?.type !== 'image') return null;
                                  const { content } = column;
                                  const logoScope = `letterhead-${blockIndex}-${columnIndex}`;
                                  return (
                                    // eslint-disable-next-line react/no-array-index-key
                                    <ParagraphEditorBlock key={`${template.id}-lv2-logo-${blockIndex}-${columnIndex}`}>
                                      <ParagraphControlsRow>
                                        <RowLine style={{ gap: 6 }}>
                                          <FormatPopoverButton
                                            open={openFormatKey === formatPopoverKey(template.id, logoScope)}
                                            onToggle={() => toggleFormatPopover(template.id, logoScope)}
                                            onClose={() => closeFormatPopover(template.id)}
                                            buttonTitle="Clinic logo - show/hide and offset (mm)"
                                          >
                                            <CheckLine>
                                              <input
                                                type="checkbox"
                                                checked={!content.hidden}
                                                onChange={() => handleToggleLayoutV2LogoHidden(template.id, blockIndex, columnIndex)}
                                              />
                                              Show logo
                                            </CheckLine>
                                            <Field>
                                              Variant
                                              <ToggleGroup>
                                                {LOGO_VARIANT_TOKENS.map(({ token, label }) => (
                                                  <ToggleOption
                                                    key={token}
                                                    type="button"
                                                    $active={String(content.source || '').trim() === `{{${token}}}`}
                                                    onClick={() => setLayoutV2LogoVariant(template.id, blockIndex, columnIndex, token)}
                                                    title={`Use the ${label} token for this logo`}
                                                  >
                                                    {label}
                                                  </ToggleOption>
                                                ))}
                                              </ToggleGroup>
                                            </Field>
                                            <PlainNumberField
                                              label="Horizontal offset (mm, + = right)"
                                              initialValue={content.offsetXMm !== undefined ? String(content.offsetXMm) : ''}
                                              placeholder="0"
                                              negative
                                              onApply={raw => setLayoutV2LogoOffset(template.id, blockIndex, columnIndex, 'offsetXMm', raw)}
                                              onFieldBlur={() => persistTemplate(template.id)}
                                            />
                                            <PlainNumberField
                                              label="Vertical offset (mm, + = down)"
                                              initialValue={content.offsetYMm !== undefined ? String(content.offsetYMm) : ''}
                                              placeholder="0"
                                              negative
                                              onApply={raw => setLayoutV2LogoOffset(template.id, blockIndex, columnIndex, 'offsetYMm', raw)}
                                              onFieldBlur={() => persistTemplate(template.id)}
                                            />
                                          </FormatPopoverButton>
                                        </RowLine>
                                      </ParagraphControlsRow>
                                      {/* Same freely-editable plain field a legacy document's Logo
                                          (before title) field already is (handleLogoFieldChange) -
                                          type {{logo}}/{{logo-long}} directly, or clear it to
                                          remove the logo entirely, instead of only toggling it via
                                          the Show-logo checkbox/Variant buttons above. */}
                                      <FieldInput
                                        type="text"
                                        value={content.source || ''}
                                        placeholder="{{logo}} or {{logo-long}} - empty for no logo"
                                        onChange={event => setLayoutV2LogoSource(template.id, blockIndex, columnIndex, event.target.value)}
                                        onBlur={() => persistTemplate(template.id)}
                                        style={{ width: '100%' }}
                                      />
                                    </ParagraphEditorBlock>
                                  );
                                });
                              }
                              if (block?.type === 'fieldLine') {
                                // The label and value used to each carry their own independent
                                // T/B/I/insert-variable/align toolbar, stacked as two separate rows
                                // above two separate stacked fields - correct, but it read as two
                                // disconnected paragraphs with two different sets of controls
                                // (reported: "У лікувальній програмі ДРТ використано яйцеклітини" and
                                // its {{oocyteSourceDisplay}} value looked like unrelated blocks).
                                // Bold/Italic/insert-variable already act on whichever field currently
                                // holds the selection (activeFieldRef, see formatButtonProps/
                                // openVariablePicker above) regardless of which copy of the button was
                                // pressed, so duplicating them per field never bought any extra
                                // capability - only one shared mode/Bold/Italic/insert-variable now
                                // drives both fields at once. Align stays two buttons (label vs value
                                // genuinely resolve to different style overrides,
                                // styleOverrides.align vs valueStyleOverrides.align - see
                                // handleCycleLayoutV2Align/handleCycleLayoutV2FieldLineValueAlign),
                                // just placed in the one shared row instead of two.
                                const scope = layoutV2Scope(blockIndex);
                                const hasLabel = hasLayoutV2FieldLineLabel(block);
                                const labelScope = layoutV2LabelScope(blockIndex);
                                const mode = getParagraphMode(template.id, scope);
                                const isTemplateMode = mode === 'template';
                                const isInputMode = mode === 'input';
                                const isTextMode = mode === 'text';
                                const setSharedMode = nextMode => {
                                  setParagraphModeFor(template.id, scope, nextMode);
                                  if (hasLabel) setParagraphModeFor(template.id, labelScope, nextMode);
                                };
                                const fieldKind = isTemplateMode ? 'template' : 'input-plain';
                                const rawValue = langKey => getTemplateScopeText(template, scope, langKey);
                                const resolvedValue = langKey => fillPlaceholders(rawValue(langKey), getContextForTemplate(template.id), langKey);
                                const displayValue = langKey => (isTemplateMode ? rawValue(langKey) : plainTextOf(resolvedValue(langKey)));
                                const onChange = langKey => event => {
                                  const nextRaw = isTemplateMode
                                    ? event.target.value
                                    : applyResolvedTextEdit(rawValue(langKey), getContextForTemplate(template.id), langKey, event.target.value);
                                  handleTemplateScopeChange(template.id, scope, langKey, nextRaw);
                                };
                                const onBlur = () => persistTemplate(template.id);
                                const rawLabelValue = langKey => getTemplateScopeText(template, labelScope, langKey);
                                const resolvedLabelValue = langKey => fillPlaceholders(rawLabelValue(langKey), getContextForTemplate(template.id), langKey);
                                const displayLabelValue = langKey => (isTemplateMode ? rawLabelValue(langKey) : plainTextOf(resolvedLabelValue(langKey)));
                                const onLabelChange = langKey => event => {
                                  const nextRaw = isTemplateMode
                                    ? event.target.value
                                    : applyResolvedTextEdit(rawLabelValue(langKey), getContextForTemplate(template.id), langKey, event.target.value);
                                  handleTemplateScopeChange(template.id, labelScope, langKey, nextRaw);
                                };
                                const onLabelBlur = () => persistTemplate(template.id);
                                return (
                                  // eslint-disable-next-line react/no-array-index-key
                                  <ParagraphEditorBlock key={`${template.id}-lv2-fieldline-${blockIndex}`}>
                                    <ParagraphControlsRow>
                                      {/* Insert before the whole field line. The label and value are
                                          fields inside the same block, so this cannot split them. */}
                                      <SmallButton
                                        type="button"
                                        onClick={() => handleInsertLayoutV2Paragraph(template.id, blockIndex)}
                                        title="Insert a new paragraph above this one"
                                      >
                                        <FaPlus />
                                      </SmallButton>
                                      <RowLine style={{ gap: 6 }}>
                                        <SmallButton
                                          type="button"
                                          onClick={() => setSharedMode(nextParagraphMode(mode))}
                                          title={PARAGRAPH_MODE_TITLE[mode]}
                                        >
                                          {PARAGRAPH_MODE_ICON[mode]}
                                        </SmallButton>
                                        <SmallButton
                                          type="button"
                                          disabled={isInputMode}
                                          {...formatButtonProps('bold')}
                                          title="Bold the selected text"
                                        >
                                          <FaBold />
                                        </SmallButton>
                                        <SmallButton
                                          type="button"
                                          disabled={isInputMode}
                                          {...formatButtonProps('italic')}
                                          title="Italicize the selected text"
                                        >
                                          <FaItalic />
                                        </SmallButton>
                                        <SmallButton
                                          type="button"
                                          disabled={!isTemplateMode}
                                          onMouseDown={preventSelectionLoss}
                                          onClick={openVariablePicker}
                                          title="Insert a variable"
                                        >
                                          <FaCode />
                                        </SmallButton>
                                        {hasLabel ? (
                                          <AlignCycleButton
                                            align={getEffectiveLayoutV2BlockAlign(template, block)}
                                            onCycle={() => handleCycleLayoutV2Align(template.id, blockIndex)}
                                            label="Label"
                                          />
                                        ) : null}
                                        <AlignCycleButton
                                          align={getEffectiveLayoutV2FieldLineValueAlign(template, block)}
                                          onCycle={() => handleCycleLayoutV2FieldLineValueAlign(template.id, blockIndex)}
                                          label={hasLabel ? 'Value' : undefined}
                                        />
                                        <FormatPopoverButton
                                          open={openFormatKey === formatPopoverKey(template.id, scope)}
                                          onToggle={() => toggleFormatPopover(template.id, scope)}
                                          onClose={() => closeFormatPopover(template.id)}
                                          buttonTitle="Field line formatting - font size (pt) and condition; empty = inherit/always shown"
                                          fields={[
                                            {
                                              key: 'fontSizePt',
                                              label: 'Font size (pt)',
                                              value: block.valueStyleOverrides?.fontSizePt !== undefined ? String(block.valueStyleOverrides.fontSizePt) : '',
                                              placeholder: '',
                                              onApply: raw => setLayoutV2FieldLineValueStyleOverrideField(template.id, blockIndex, 'fontSizePt', raw),
                                              onFieldBlur: () => persistTemplate(template.id),
                                            },
                                            {
                                              key: 'condition',
                                              type: 'text',
                                              label: 'Condition (context path, ! to negate; empty = always shown)',
                                              value: block.condition || '',
                                              placeholder: 'e.g. geneticAffinityCertificate.oocyteSourceIsWife',
                                              onApply: raw => setLayoutV2BlockCondition(template.id, blockIndex, raw),
                                              onFieldBlur: () => persistTemplate(template.id),
                                            },
                                          ]}
                                        />
                                        <DangerButton
                                          type="button"
                                          onClick={() => handleRemoveLayoutV2Block(template.id, blockIndex)}
                                          title="Remove this field line"
                                        >
                                          <FaTrash />
                                        </DangerButton>
                                      </RowLine>
                                    </ParagraphControlsRow>
                                    {/* The label sits to the left of the underlined value on the same
                                        line (e.g. "дружина", or bold "та" followed by "/або
                                        сперматозоїди") - present on some fieldLine blocks, absent on
                                        others (the surrogate mother's own line has none at all). */}
                                    <FieldLineContentRow>
                                      {hasLabel ? (
                                        isTextMode || (isInputMode && activeFieldKey !== fieldKey(template.id, labelScope, layoutV2Lang)) ? (
                                          <TextModeDisplay
                                            ref={registerFieldNode(template.id, labelScope, layoutV2Lang)}
                                            style={{ display: 'inline', width: 'auto' }}
                                            onMouseUp={isTextMode ? handleRichFieldFocus(template.id, labelScope, layoutV2Lang, 'text-display') : undefined}
                                            onTouchEnd={isTextMode ? handleRichFieldFocus(template.id, labelScope, layoutV2Lang, 'text-display') : undefined}
                                            onMouseDown={isInputMode ? handleRichFieldFocus(template.id, labelScope, layoutV2Lang, fieldKind) : undefined}
                                            title={isInputMode ? 'Click to edit the wording' : undefined}
                                          >
                                            <FormattedRunsPreview text={resolvedLabelValue(layoutV2Lang)} />
                                          </TextModeDisplay>
                                        ) : isInputMode ? (
                                          <RichResolvedTextField
                                            ref={registerFieldNode(template.id, labelScope, layoutV2Lang)}
                                            style={{ display: 'inline', width: 'auto' }}
                                            initialText={resolvedLabelValue(layoutV2Lang)}
                                            placeholder="Label before the underlined value, e.g. «дружина»"
                                            onPlainTextChange={nextPlain => onLabelChange(layoutV2Lang)({ target: { value: nextPlain } })}
                                            onFocus={handleRichFieldFocus(template.id, labelScope, layoutV2Lang, fieldKind)}
                                            onBlur={onLabelBlur}
                                          />
                                        ) : (
                                          <AutoInlineTextarea
                                            ref={registerFieldNode(template.id, labelScope, layoutV2Lang)}
                                            value={displayLabelValue(layoutV2Lang)}
                                            placeholder="Label before the underlined value, e.g. «дружина»"
                                            onFocus={handleRichFieldFocus(template.id, labelScope, layoutV2Lang, fieldKind)}
                                            onChange={onLabelChange(layoutV2Lang)}
                                            onBlur={onLabelBlur}
                                          />
                                        )
                                      ) : null}
                                      {/* A thin space keeps the value from butting straight up against
                                          the label's last word once they're flowing inline together. */}
                                      {hasLabel && (isTextMode || isInputMode) ? ' ' : null}
                                      {isTextMode || (isInputMode && activeFieldKey !== fieldKey(template.id, scope, layoutV2Lang)) ? (
                                        <TextModeDisplay
                                          ref={registerFieldNode(template.id, scope, layoutV2Lang)}
                                          style={{ display: 'inline', width: 'auto' }}
                                          onMouseUp={isTextMode ? handleRichFieldFocus(template.id, scope, layoutV2Lang, 'text-display') : undefined}
                                          onTouchEnd={isTextMode ? handleRichFieldFocus(template.id, scope, layoutV2Lang, 'text-display') : undefined}
                                          onMouseDown={isInputMode ? handleRichFieldFocus(template.id, scope, layoutV2Lang, fieldKind) : undefined}
                                          title={isInputMode ? 'Click to edit the wording' : undefined}
                                        >
                                          <FormattedRunsPreview text={resolvedValue(layoutV2Lang)} />
                                        </TextModeDisplay>
                                      ) : isInputMode ? (
                                        <RichResolvedTextField
                                          ref={registerFieldNode(template.id, scope, layoutV2Lang)}
                                          style={{ display: 'inline', width: 'auto' }}
                                          initialText={resolvedValue(layoutV2Lang)}
                                          placeholder="Field value"
                                          onPlainTextChange={nextPlain => onChange(layoutV2Lang)({ target: { value: nextPlain } })}
                                          onFocus={handleRichFieldFocus(template.id, scope, layoutV2Lang, fieldKind)}
                                          onBlur={onBlur}
                                        />
                                      ) : (
                                        <AutoInlineTextarea
                                          ref={registerFieldNode(template.id, scope, layoutV2Lang)}
                                          value={displayValue(layoutV2Lang)}
                                          placeholder="Field value"
                                          onFocus={handleRichFieldFocus(template.id, scope, layoutV2Lang, fieldKind)}
                                          onChange={onChange(layoutV2Lang)}
                                          onBlur={onBlur}
                                        />
                                      )}
                                    </FieldLineContentRow>
                                  </ParagraphEditorBlock>
                                );
                              }
                              if (block?.type !== 'paragraph' && block?.type !== 'richParagraph') return null;
                              const scope = layoutV2Scope(blockIndex);
                              const mode = getParagraphMode(template.id, scope);
                              const isTemplateMode = mode === 'template';
                              const isInputMode = mode === 'input';
                              const isTextMode = mode === 'text';
                              const rawValue = langKey => getTemplateScopeText(template, scope, langKey);
                              const resolvedValue = langKey => fillPlaceholders(rawValue(langKey), getContextForTemplate(template.id), langKey);
                              const displayValue = langKey => (isTemplateMode ? rawValue(langKey) : plainTextOf(resolvedValue(langKey)));
                              const onChange = langKey => event => {
                                const nextRaw = isTemplateMode
                                  ? event.target.value
                                  : applyResolvedTextEdit(rawValue(langKey), getContextForTemplate(template.id), langKey, event.target.value);
                                handleTemplateScopeChange(template.id, scope, langKey, nextRaw);
                              };
                              const onBlur = () => persistTemplate(template.id);
                              const fieldKind = isTemplateMode ? 'template' : 'input-plain';
                              return (
                                // eslint-disable-next-line react/no-array-index-key
                                <ParagraphEditorBlock key={`${template.id}-lv2-${blockIndex}`}>
                                  <ParagraphControlsRow>
                                    <SmallButton
                                      type="button"
                                      onClick={() => handleInsertLayoutV2Paragraph(template.id, blockIndex)}
                                      title="Insert a new paragraph above this one"
                                    >
                                      <FaPlus />
                                    </SmallButton>
                                    <RowLine style={{ gap: 6 }}>
                                      <SmallButton
                                        type="button"
                                        onClick={() => setParagraphModeFor(template.id, scope, nextParagraphMode(mode))}
                                        title={PARAGRAPH_MODE_TITLE[mode]}
                                      >
                                        {PARAGRAPH_MODE_ICON[mode]}
                                      </SmallButton>
                                      <SmallButton
                                        type="button"
                                        disabled={isInputMode}
                                        {...formatButtonProps('bold')}
                                        title="Bold the selected text"
                                      >
                                        <FaBold />
                                      </SmallButton>
                                      <SmallButton
                                        type="button"
                                        disabled={isInputMode}
                                        {...formatButtonProps('italic')}
                                        title="Italicize the selected text"
                                      >
                                        <FaItalic />
                                      </SmallButton>
                                      <SmallButton
                                        type="button"
                                        disabled={!isTemplateMode}
                                        onMouseDown={preventSelectionLoss}
                                        onClick={openVariablePicker}
                                        title="Insert a variable"
                                      >
                                        <FaCode />
                                      </SmallButton>
                                      <AlignCycleButton
                                        align={getEffectiveLayoutV2BlockAlign(template, block)}
                                        onCycle={() => handleCycleLayoutV2Align(template.id, blockIndex)}
                                      />
                                      <FormatPopoverButton
                                        open={openFormatKey === formatPopoverKey(template.id, scope)}
                                        onToggle={() => toggleFormatPopover(template.id, scope)}
                                        onClose={() => closeFormatPopover(template.id)}
                                        buttonTitle="Paragraph formatting - font size (pt) and condition; empty = inherit/always shown"
                                        fields={[
                                          {
                                            key: 'fontSizePt',
                                            label: 'Font size (pt)',
                                            value: block.styleOverrides?.fontSizePt !== undefined ? String(block.styleOverrides.fontSizePt) : '',
                                            placeholder: '',
                                            onApply: raw => setLayoutV2StyleOverrideField(template.id, blockIndex, 'fontSizePt', raw),
                                            onFieldBlur: () => persistTemplate(template.id),
                                          },
                                          {
                                            key: 'condition',
                                            type: 'text',
                                            label: 'Condition (context path, ! to negate; empty = always shown)',
                                            value: block.condition || '',
                                            placeholder: 'e.g. geneticAffinityCertificate.oocyteSourceIsWife',
                                            onApply: raw => setLayoutV2BlockCondition(template.id, blockIndex, raw),
                                            onFieldBlur: () => persistTemplate(template.id),
                                          },
                                        ]}
                                      />
                                      <DangerButton
                                        type="button"
                                        onClick={() => handleRemoveLayoutV2Block(template.id, blockIndex)}
                                        title="Remove this paragraph"
                                      >
                                        <FaTrash />
                                      </DangerButton>
                                    </RowLine>
                                  </ParagraphControlsRow>
                                  <ParagraphFieldColumn>
                                    {isTextMode || (isInputMode && activeFieldKey !== fieldKey(template.id, scope, layoutV2Lang)) ? (
                                      <TextModeDisplay
                                        ref={registerFieldNode(template.id, scope, layoutV2Lang)}
                                        onMouseUp={isTextMode ? handleRichFieldFocus(template.id, scope, layoutV2Lang, 'text-display') : undefined}
                                        onTouchEnd={isTextMode ? handleRichFieldFocus(template.id, scope, layoutV2Lang, 'text-display') : undefined}
                                        onMouseDown={isInputMode ? handleRichFieldFocus(template.id, scope, layoutV2Lang, fieldKind) : undefined}
                                        title={isInputMode ? 'Click to edit the wording' : undefined}
                                      >
                                        <FormattedRunsPreview text={resolvedValue(layoutV2Lang)} />
                                      </TextModeDisplay>
                                    ) : isInputMode ? (
                                      <RichResolvedTextField
                                        ref={registerFieldNode(template.id, scope, layoutV2Lang)}
                                        initialText={resolvedValue(layoutV2Lang)}
                                        placeholder="Paragraph"
                                        onPlainTextChange={nextPlain => onChange(layoutV2Lang)({ target: { value: nextPlain } })}
                                        onFocus={handleRichFieldFocus(template.id, scope, layoutV2Lang, fieldKind)}
                                        onBlur={onBlur}
                                      />
                                    ) : (
                                      <AutoInlineTextarea
                                        ref={registerFieldNode(template.id, scope, layoutV2Lang)}
                                        value={displayValue(layoutV2Lang)}
                                        placeholder="Paragraph"
                                        onFocus={handleRichFieldFocus(template.id, scope, layoutV2Lang, fieldKind)}
                                        onChange={onChange(layoutV2Lang)}
                                        onBlur={onBlur}
                                      />
                                    )}
                                  </ParagraphFieldColumn>
                                </ParagraphEditorBlock>
                              );
                            })}
                            <ParagraphControlsRow style={{ justifyContent: 'flex-start' }}>
                              <SmallButton
                                type="button"
                                onClick={() => handleInsertLayoutV2Paragraph(template.id, template.layoutV2.blocks.length)}
                                title="Append a new paragraph at the end of the document"
                              >
                                <FaPlus />
                              </SmallButton>
                            </ParagraphControlsRow>
                          </>
                        ) : null}
                        {/* Task 4: the document exactly as the exported PDF - same generation
                            pipeline, same props - as the last block of the document. */}
                        <DocumentsPdfPreview
                          doc={resolvedDoc}
                          layout={layout}
                          formatting={docFormatting}
                          clinicLogos={clinicLogos}
                        />
                      </div>
                    ) : null}
                  </DocRow>
                );
              })}
            </Section>

            <Section>
              <SectionHead>
                <SectionTitle>Format</SectionTitle>
                <RowLine>
                  <SmallButton
                    type="button"
                    onClick={handleSaveFormatting}
                    title={formatDocId ? 'Save these values as this document\'s format override' : 'Save these values as the favourite (loaded on start)'}
                  >
                    <FaHeart /> {formatDocId ? 'Save for this document' : 'Save favourite'}
                  </SmallButton>
                  <SmallButton
                    type="button"
                    onClick={() => resetActiveFormattingTo(settings.formatting)}
                    title="Back to the saved favourite values"
                  >
                    Favourite
                  </SmallButton>
                  <SmallButton
                    type="button"
                    onClick={() => resetActiveFormattingTo(formatDocId ? formatting : DEFAULT_DOC_FORMATTING)}
                    title={formatDocId ? 'Back to the shared defaults - removes this document\'s overrides on save' : 'Back to the reference-document defaults'}
                  >
                    Defaults
                  </SmallButton>
                  <SmallButton type="button" onClick={() => setFormattingOpen(previous => !previous)}>
                    {formattingOpen ? <FaChevronUp /> : <FaChevronDown />}
                  </SmallButton>
                </RowLine>
              </SectionHead>
              {formattingOpen ? (
                <>
                  <RowLine style={{ marginTop: 8 }}>
                    <Select value={formatDocId} onChange={event => handleFormatDocChange(event.target.value)}>
                      <option value="">Format for: all documents (defaults)</option>
                      {formatOverrideEligibleDocuments.map(template => (
                        <option key={template.id} value={String(template.id)}>
                          Format for: {template.catalogName || template.title?.uk || template.title?.en || template.id}
                        </option>
                      ))}
                    </Select>
                  </RowLine>
                  <RowLine style={{ marginTop: 10 }}>
                    {clinicLogos.length ? clinicLogos.map(variant => (
                      <LogoVariant key={variant.fileName} $muted={!variant.layout}>
                        <LogoPreview src={variant.dataUrl} alt="Clinic logo variant" />
                        <LogoVariantCaption>
                          <ToggleGroup>
                            {LOGO_LAYOUT_OPTIONS.map(option => (
                              <ToggleOption
                                key={option.tag}
                                type="button"
                                $active={variant.layout === option.tag}
                                onClick={() => handleAssignLogoLayout(variant.fileName, option.tag)}
                                title={option.title}
                              >
                                {option.label}
                              </ToggleOption>
                            ))}
                          </ToggleGroup>
                          <DangerButton
                            type="button"
                            onClick={() => handleRemoveLogoVariant(variant.fileName)}
                            title="Remove this logo variant"
                          >
                            <FaTrash />
                          </DangerButton>
                        </LogoVariantCaption>
                      </LogoVariant>
                    )) : (
                      <DocSubtitle>{clinicLogoLoading ? 'Loading the clinic logo…' : (clinicLogoError || 'No clinic logo uploaded yet.')}</DocSubtitle>
                    )}
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={handleLogoFileChange}
                    />
                    <SmallButton type="button" onClick={() => logoInputRef.current?.click()}>
                      <FaUpload /> {clinicLogos.length ? 'Add logo variant' : 'Upload logo'}
                    </SmallButton>
                    <CheckLine>
                      <DocCheckbox
                        type="checkbox"
                        checked={activeFormatting.showLogo}
                        onChange={event => setFormattingField('showLogo', event.target.checked)}
                      />
                      Show logo on documents
                    </CheckLine>
                  </RowLine>
                  <FieldGrid>
                    {numberField('fontSize', 'Font size (pt)', 0.5)}
                    {numberField('titleFontSize', 'Title size (pt)', 0.5)}
                    {numberField('lineSpacing', 'Line spacing (×)', 0.05)}
                    {numberField('letterSpacingPt', 'Letter spacing (pt, − condensed)', 0.1)}
                    {numberField('firstPageRightReserveCm', 'Free space, page 1 right column bottom (cm, blank security element)', 0.5)}
                    {numberField('lastColumnReserveCm', 'Free space after the text (cm, notary copy stamp)', 0.5)}
                    {numberField('paragraphSpacing', 'Paragraph spacing (pt)', 1)}
                    {numberField('firstLineIndentCm', 'First line indent (cm)', 0.25)}
                    {numberField('columnGapCm', 'Column gap (cm)', 0.1)}
                    {numberField('marginTopCm', 'Margin top (cm)', 0.1)}
                    {numberField('marginBottomCm', 'Margin bottom (cm)', 0.1)}
                    {numberField('marginLeftCm', 'Margin left (cm)', 0.1)}
                    {numberField('marginRightCm', 'Margin right (cm)', 0.1)}
                    {numberField('logoWidthMm', 'Logo width (mm)', 1)}
                  </FieldGrid>
                  <FieldGrid style={{ gridTemplateColumns: '1fr 1fr' }}>
                    <Field>
                      Header text
                      <FieldInput
                        type="text"
                        value={activeFormatting.headerText}
                        onChange={event => setFormattingField('headerText', event.target.value)}
                      />
                    </Field>
                    <Field>
                      Footer text
                      <FieldInput
                        type="text"
                        value={activeFormatting.footerText}
                        onChange={event => setFormattingField('footerText', event.target.value)}
                      />
                    </Field>
                  </FieldGrid>
                  <RowLine style={{ marginTop: 8 }}>
                    {/* Notarial documents never print page numbers (showsPageNumbers), so the
                        toggle only shows where it still decides something. */}
                    {!isNotarialDocument(catalog.documents.find(item => String(item.id) === formatDocId)) ? (
                      <CheckLine>
                        <DocCheckbox
                          type="checkbox"
                          checked={activeFormatting.showPageNumbers}
                          onChange={event => setFormattingField('showPageNumbers', event.target.checked)}
                        />
                        Page numbers in the footer
                      </CheckLine>
                    ) : null}
                    <CheckLine>
                      <DocCheckbox
                        type="checkbox"
                        checked={activeFormatting.columnDivider}
                        onChange={event => setFormattingField('columnDivider', event.target.checked)}
                      />
                      Vertical divider between columns
                    </CheckLine>
                  </RowLine>
                </>
              ) : null}
            </Section>

            <Section>
              <SectionHead>
                <SectionTitle>Technical</SectionTitle>
                <RowLine>
                  <input
                    ref={technicalFileInputRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={handleTechnicalFileChange}
                  />
                  <SmallButton
                    type="button"
                    onClick={() => technicalFileInputRef.current?.click()}
                    disabled={isApplyingTechnical}
                    title="Upload the exported documentsBuilder JSON file directly"
                  >
                    <FaUpload /> {isApplyingTechnical ? 'Merging…' : 'Upload file'}
                  </SmallButton>
                  <SmallButton type="button" onClick={() => handleApplyTechnical()} disabled={isApplyingTechnical || !technicalInput.trim()}>
                    {isApplyingTechnical ? 'Merging…' : 'Parse & merge'}
                  </SmallButton>
                </RowLine>
              </SectionHead>
              <TechnicalTextarea
                value={technicalInput}
                onChange={event => setTechnicalInput(event.target.value)}
                placeholder='Upload the exported JSON above, or paste it here ({"parties": {...}, "templates": {...}} or {"data": {...}, "documents": [...]}) — records are merged additively, nothing is wiped.'
                spellCheck={false}
              />
            </Section>
          </>
        ) : null}
      </Shell>
      {variablePickerOpen ? (
        <VariablePickerModal
          context={variablePickerTemplateId ? getContextForTemplate(variablePickerTemplateId) : caseContext}
          templateId={variablePickerTemplateId}
          onPick={handleInsertVariable}
          onClose={() => setVariablePickerOpen(false)}
        />
      ) : null}
    </Page>
  );
};

export default DocumentsPage;
