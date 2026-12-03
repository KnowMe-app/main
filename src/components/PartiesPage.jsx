// Parties - the single admin page to view and edit every party record (couples, surrogate
// mothers, representatives, clinics, maternity hospitals, notaries) and assemble them into cases.
// Third sibling of Invoice Builder / Documents Builder: same React + Firebase approach, same
// page-scoped --km-* palette, reachable from the shared PageNavMenu. Reads/writes the exact same
// documentsBuilder/parties tree Documents Builder already owns - this page is the manual-editing
// counterpart to that page's JSON paste-and-parse path, not a separate data store.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import CaseSelectRow from './CaseSelectRow';
import toast from 'react-hot-toast';
import { get, ref, set, update } from 'firebase/database';
import { FaPen, FaPlus, FaTrash, FaUpload } from 'react-icons/fa';
import designTokens from '../data/designTokens.json';
import { auth, database } from './config';
import { isInvoiceBuilderUid } from 'utils/accessLevel';
import PageNavMenu from './PageNavMenu';
import { Header, HeaderActions, HeaderActionsRow } from './AdminPageHeader';
import CaseEditor from './CaseEditor';
import {
  DOCUMENTS_CASES_PATH,
  DOCUMENTS_PARTIES_PATH,
  DOCUMENTS_TEMPLATES_PATH,
  PARTY_COLLECTIONS,
  buildCaseLabel,
  buildLegacyPartnerClinicsMigrationPatch,
  buildVariablePickerGroups,
  CLINIC_KINDS,
  coupleDisplayName,
  createEmptyCase,
  createEmptyClinic,
  createEmptyCouple,
  createEmptyMaternityHospital,
  createEmptyNotary,
  createEmptyPartner,
  createEmptyRepresentative,
  createEmptySurrogateMother,
  emptyDocumentsCatalog,
  findPartyReferences,
  getValueByPath,
  isPlainObject,
  maternityDisplayName,
  makeCaseId,
  mergeDocumentsCatalog,
  normalizeDocumentsCatalog,
  parseDocumentsTechnicalInput,
  partyDisplayName,
  resolveCaseContext,
  resolveMergedRecordsForPersistence,
  toArray,
  upsertRecentCaseId,
  upsertRecentId,
} from './documentsCatalogUtils';

const PARTIES_SETTINGS_PATH = 'documentsBuilder/partiesSettings';

// --- Layout shell (same skeleton/palette as Invoice Builder & Documents Builder) ----------------

const Page = styled.main`
  --km-bg: #EFE9DD;
  --km-card: ${designTokens.color.paper};
  --km-text: ${designTokens.color.docInk};
  --km-muted: ${designTokens.color.inkSoft};
  --km-border: ${designTokens.color.docLine};
  --km-line-soft: ${designTokens.color.docLineSoft};
  --km-accent: ${designTokens.color.bronze};
  --km-accent-mid: #C6A671;
  --km-accent-light: rgba(162, 121, 63, 0.12);
  --km-danger: #B3523F;
  --km-danger-border: rgba(179, 82, 63, 0.35);
  --km-danger-bg: rgba(179, 82, 63, 0.1);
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

const StateCard = styled.div`
  padding: 20px;
  border-radius: 10px;
  background: var(--km-card);
  border: 1px solid var(--km-border);
  color: var(--km-muted);
  font-size: 13px;
`;

// --- Read mode (spec batch 21 §10: Budget's view/edit pattern) ---------------------------------
// Grouped one-per-role, same shape the variable picker already uses (buildVariablePickerGroups) -
// a read-only rundown of exactly the one selected case's resolved data, never the full directory.


const ReadGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  align-items: start;
  margin-top: 10px;
  @media (min-width: 1080px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

// One role per block (Чоловік, Дружина, Клініка…). Big blocks span the full width on desktop and
// flow their rows into two columns instead of leaving a long single column next to a short one.
const ReadGroupBlock = styled.section`
  min-width: 0;
  border: 1px solid var(--km-border);
  border-radius: 10px;
  background: var(--km-card);
  padding: 0 10px 4px;
  @media (min-width: 720px) { padding: 2px 12px 6px; }
  @media (min-width: 1080px) {
    &[data-wide="true"] { grid-column: 1 / -1; }
  }
`;

const ReadGroupHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  border-bottom: 1px solid var(--km-border);
  &[data-collapsed="true"] { border-bottom-color: transparent; }
`;

const ReadGroupToggle = styled.button`
  display: flex;
  flex: 1 1 auto;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 10px;
  min-width: 0;
  padding: 8px 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  h3 { margin: 0; }
  &:focus-visible { outline: 2px solid var(--km-accent); outline-offset: 2px; border-radius: 4px; }
`;

const ReadGroupCount = styled.span`
  margin-left: auto;
  color: var(--km-muted);
  font-size: 11px;
  white-space: nowrap;
`;

const ReadGroupSummary = styled.span`
  color: var(--km-text);
  font-size: 12.5px;
  font-weight: 600;
  overflow-wrap: anywhere;
  min-width: 0;
  span { color: var(--km-muted); font-weight: 500; }
`;

const ReadRows = styled.div`
  @media (min-width: 1080px) {
    &[data-wide="true"] {
      column-count: 2;
      column-gap: 28px;
    }
  }
`;

const ReadEntry = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 6px;
  border-bottom: 1px solid var(--km-line-soft);
  break-inside: avoid;
  &:last-child { border-bottom: none; }
  &[data-hidden="true"] > :not(input) { opacity: 0.45; }
  > input { flex-shrink: 0; margin: 8px 0 0; accent-color: var(--km-accent); }
`;

const ReadEntryBody = styled.div`
  flex: 1 1 auto;
  min-width: 0;
`;

const ReadRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 6.75rem) minmax(0, 1fr);
  align-items: start;
  gap: 0 10px;
  width: 100%;
  padding: 4px 0;
  background: transparent;
  border: none;
  text-align: left;
  color: inherit;
  font: inherit;
  line-height: 1.35;

  &[aria-expanded] { cursor: pointer; }
  &:focus-visible { outline: 2px solid var(--km-accent); outline-offset: 1px; }
  @media (min-width: 720px) {
    grid-template-columns: minmax(0, 10rem) minmax(0, 1fr);
    gap: 0 12px;
    padding: 5px 0;
  }
`;

const ReadRowLabel = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--km-muted);
  font-weight: 500;
  font-size: 11.5px;
  padding-top: 1px;
`;

const ReadMore = styled.span`
  color: var(--km-accent);
  font-size: 10.5px;
  font-weight: 700;
  margin-left: 4px;
`;

const ReadRowValue = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--km-text);
  font-size: 12.5px;
  font-weight: 600;
  text-align: left;
  font-variant-numeric: tabular-nums;
  user-select: text;
`;

// Technical keys sit under the value (never a third column): blocks are half-width on desktop.
const ReadKey = styled.span`
  display: none;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--km-muted);
  font-family: monospace;
  font-size: 10.5px;
  line-height: 1.3;
  user-select: text;
  &[data-visible="true"] { display: block; grid-column: 2; }
`;

const ReadVariants = styled.div`
  margin: 0 0 6px 8px;
  padding-left: 10px;
  border-left: 1px solid var(--km-border);
`;

const ReadVariant = styled.div`
  display: grid;
  grid-template-columns: minmax(0, calc(6.75rem - 19px)) minmax(0, 1fr);
  align-items: start;
  gap: 0 10px;
  padding: 2px 0;
  font-size: 12px;
  line-height: 1.35;
  @media (min-width: 720px) {
    grid-template-columns: minmax(0, calc(10rem - 19px)) minmax(0, 1fr);
  }
`;

const ReadTools = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-top: 8px;
  button[aria-pressed="true"] { border-color: var(--km-accent); color: var(--km-accent); }
`;

const ReadHint = styled.p`
  margin: 0;
  font-size: 11px;
  color: var(--km-muted);
  flex: 1 1 100%;
  min-width: 0;
  &:empty { display: none; }
  &[data-optional="true"] { display: none; }
  @media (min-width: 720px) {
    flex-basis: 14rem;
    &[data-optional="true"]:not(:empty) { display: block; }
  }
`;

const ReadGroupAction = styled(SmallButton)`
  flex-shrink: 0;
  white-space: nowrap;
`;

// --- Group panel + collapsed summary row (Beneficiary/Payer pattern from Invoice Builder) -------
// Collapsed by default; header shows a count. Each record inside is itself a collapsed row that
// expands to its editable fields - same two-level "tap to expand" interaction throughout.

const Panel = styled.section`
  margin-top: 10px;
  border: 1px solid var(--km-border);
  border-radius: 10px;
  background: var(--km-card);
  padding: 12px 14px;
`;

const CompactSection = styled.div`
  border: 1px solid var(--km-border);
  border-radius: 8px;
  background: var(--km-bg);
  padding: 10px 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  cursor: pointer;
`;

const CompactInfo = styled.div`
  flex: 1 1 auto;
  min-width: 0;
`;

const CompactLabel = styled.div`
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--km-accent);
`;

const CompactValue = styled.div`
  margin-top: 2px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--km-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const CompactChevron = styled.span`
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 700;
  color: var(--km-accent);
`;

const RecordBlock = styled.div`
  margin-top: 8px;
`;

const RecordBody = styled.div`
  margin-top: 6px;
  padding: 8px 10px 10px;
  border: 1px solid var(--km-border);
  border-radius: 8px;
  background: var(--km-card);
`;

const SectionSubhead = styled.h3`
  margin: 10px 0 0;
  font-size: 11px;
  font-weight: 800;
  color: var(--km-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;

  &:first-child {
    margin-top: 0;
  }
`;

const RowLine = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

// Plain-text convention: every field reads as editable text - borderless/background-free until
// hovered or focused (same rule the case editor's own Field/FieldInput already follow).
const FieldGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
  margin-top: 8px;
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

const TechnicalTextarea = styled.textarea`
  width: 100%;
  min-height: 120px;
  margin-top: 8px;
  border: 1px solid var(--km-border);
  border-radius: 8px;
  background: var(--km-bg);
  color: var(--km-text);
  font-family: 'SFMono-Regular', Menlo, monospace;
  font-size: 11.5px;
  padding: 8px;
  resize: vertical;
`;

// --- Path-based field helpers ---------------------------------------------------------------
// Every record editor below is driven off a small `{ label, path, type }` list plus these two
// generic helpers, rather than one bespoke component per field - the six party types differ only
// in which fields they carry, never in how a field is read, drafted, or committed.

const setValueAtPath = (obj, path, value) => {
  const [key, ...rest] = String(path).split('.');
  if (!rest.length) return { ...obj, [key]: value };
  const child = isPlainObject(obj?.[key]) ? obj[key] : {};
  return { ...obj, [key]: setValueAtPath(child, rest.join('.'), value) };
};

// Resyncs from the backend value on every change, unless the field currently has focus (so an
// in-progress keystroke never gets clobbered by a re-render triggered by an unrelated commit) -
// same guard the Invoice Builder's plain fields use.
const useFieldDraft = externalValue => {
  const [draft, setDraft] = useState(externalValue ?? '');
  const editingRef = useRef(false);
  useEffect(() => {
    if (!editingRef.current) setDraft(externalValue ?? '');
  }, [externalValue]);
  return [draft, setDraft, editingRef];
};

const RecordFieldInput = ({ label, value, type, options, onCommit }) => {
  const [draft, setDraft, editingRef] = useFieldDraft(value || '');
  if (type === 'select') {
    return (
      <Field>
        {label}
        <FieldInput
          as="select"
          value={draft}
          aria-label={label}
          onChange={event => { setDraft(event.target.value); onCommit(event.target.value); }}
        >
          {options.map(option => <option key={option} value={option}>{option}</option>)}
        </FieldInput>
      </Field>
    );
  }
  return (
    <Field>
      {label}
      <FieldInput
        type={type || 'text'}
        value={draft}
        aria-label={label}
        onFocus={() => { editingRef.current = true; }}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => {
          editingRef.current = false;
          if (draft !== (value || '')) onCommit(draft);
        }}
      />
    </Field>
  );
};

const RecordFieldsGrid = ({ record, fieldDefs, onFieldChange }) => (
  <FieldGrid>
    {fieldDefs.map(({ label, path, type, options }) => (
      <RecordFieldInput
        key={path}
        label={label}
        type={type}
        options={options}
        value={getValueByPath(record, path)}
        onCommit={value => onFieldChange(path, value)}
      />
    ))}
  </FieldGrid>
);

// --- Field definitions per party type ----------------------------------------------------------

const PARTNER_FIELDS = [
  { label: 'Name (uk, nominative)', path: 'name.uk.nominative' },
  { label: 'Name (uk, genitive)', path: 'name.uk.genitive' },
  { label: 'Name (en)', path: 'name.en' },
  { label: 'Birth date', path: 'birthDate', type: 'date' },
  { label: 'Citizenship (uk)', path: 'citizenship.uk' },
  { label: 'Citizenship (en)', path: 'citizenship.en' },
  { label: 'Passport type', path: 'passport.type' },
  { label: 'Passport country code', path: 'passport.countryCode' },
  { label: 'Passport number', path: 'passport.number' },
  { label: 'Passport issued by (uk)', path: 'passport.issuedBy.uk' },
  { label: 'Passport issued by (en)', path: 'passport.issuedBy.en' },
  { label: 'Passport issue date', path: 'passport.issueDate', type: 'date' },
];

const MARRIAGE_AND_ADDRESS_FIELDS = [
  { label: 'Marriage date', path: 'marriage.date', type: 'date' },
  { label: 'Marriage certificate type (uk)', path: 'marriage.certificateType.uk' },
  { label: 'Marriage certificate type (en)', path: 'marriage.certificateType.en' },
  { label: 'Marriage certificate number', path: 'marriage.certificateNumber' },
  { label: 'Marriage certificate issued by (uk)', path: 'marriage.certificateIssuedBy.uk' },
  { label: 'Marriage certificate issued by (en)', path: 'marriage.certificateIssuedBy.en' },
  { label: 'Marriage certificate date', path: 'marriage.certificateDate', type: 'date' },
  { label: 'Address (uk)', path: 'address.uk' },
  { label: 'Address (en)', path: 'address.en' },
];

const SURROGATE_MOTHER_FIELDS = [
  { label: 'Name (uk, nominative)', path: 'name.uk.nominative' },
  { label: 'Name (uk, genitive)', path: 'name.uk.genitive' },
  { label: 'Name (en)', path: 'name.en' },
  { label: 'Birth date', path: 'birthDate', type: 'date' },
  { label: 'Passport number', path: 'passport.number' },
  // The record and the notarial templates ({{surrogateMother.passport.issuedBy.uk}}) always had
  // these - only the form lacked them, so "ким виданий" could be read but never edited.
  { label: 'Passport issued by (uk)', path: 'passport.issuedBy.uk' },
  { label: 'Passport issued by (en)', path: 'passport.issuedBy.en' },
  { label: 'Passport issue date', path: 'passport.issueDate', type: 'date' },
  { label: 'Tax ID', path: 'taxId' },
  { label: 'Address (uk)', path: 'address.uk' },
  { label: 'Address (en)', path: 'address.en' },
];

const REPRESENTATIVE_FIELDS = [
  { label: 'Name (uk, nominative)', path: 'name.uk.nominative' },
  { label: 'Name (uk, genitive)', path: 'name.uk.genitive' },
  { label: 'Name (en)', path: 'name.en' },
  { label: 'Birth date', path: 'birthDate', type: 'date' },
  { label: 'Passport number', path: 'passport.number' },
  { label: 'Passport issued by (uk)', path: 'passport.issuedBy.uk' },
  { label: 'Passport issued by (en)', path: 'passport.issuedBy.en' },
  { label: 'Passport issue date', path: 'passport.issueDate', type: 'date' },
  { label: 'Address (uk)', path: 'address.uk' },
  { label: 'Address (en)', path: 'address.en' },
];

const CLINIC_FIELDS = [
  { label: 'Kind', path: 'kind', type: 'select', options: CLINIC_KINDS },
  // Every template reads these grammatical forms straight off name.uk (e.g.
  // {{clinic.name.uk.nominative}}, {{clinic.name.uk.accusative}} "у клініку «Вікторія»") - genitive/
  // accusative are optional, blank until an admin fills them in.
  { label: 'Name (uk, nominative)', path: 'name.uk.nominative' },
  { label: 'Name (uk, genitive)', path: 'name.uk.genitive' },
  { label: 'Name (uk, accusative "у ...")', path: 'name.uk.accusative' },
  { label: 'Name (en)', path: 'name.en' },
  // v6 (spec §1): every clinic - Ukrainian or foreign - lives in this one collection now, so a
  // foreign clinic (e.g. an embryo shipment's own source clinic) needs its country here too - blank
  // and unused by a Ukrainian clinic, same as legalName/edrpou/bank/license/medicalDirector below
  // are blank and unused by a foreign one.
  { label: 'Country code', path: 'country.code' },
  { label: 'Country (uk, nominative)', path: 'country.uk.nominative' },
  { label: 'Country (uk, genitive "з ...")', path: 'country.uk.genitive' },
  { label: 'Country (en)', path: 'country.en' },
  { label: 'Legal name (uk, nominative)', path: 'legalName.uk.nominative' },
  { label: 'Legal name (en)', path: 'legalName.en' },
  { label: 'Medical center name (uk, nominative)', path: 'medicalCenterName.uk.nominative' },
  { label: 'Medical center name (en)', path: 'medicalCenterName.en' },
  { label: 'Address (uk)', path: 'address.uk' },
  { label: 'Address (en)', path: 'address.en' },
  { label: 'Phone', path: 'phone' },
  { label: 'Email', path: 'email' },
  { label: 'EDRPOU', path: 'edrpou' },
  { label: 'Tax ID', path: 'taxId' },
  { label: 'VAT certificate number', path: 'vatCertificateNumber' },
  { label: 'Bank account', path: 'bank.account' },
  { label: 'Bank MFO', path: 'bank.mfo' },
  { label: 'Bank name (uk)', path: 'bank.name.uk' },
  { label: 'Bank name (en)', path: 'bank.name.en' },
  { label: 'Bank address (uk)', path: 'bank.address.uk' },
  { label: 'Bank address (en)', path: 'bank.address.en' },
  { label: 'License number', path: 'license.number' },
  { label: 'License date', path: 'license.date', type: 'date' },
  { label: 'License issued by (uk)', path: 'license.issuedBy.uk' },
  { label: 'License issued by (en)', path: 'license.issuedBy.en' },
  { label: 'Medical director (uk, nominative)', path: 'medicalDirector.name.uk.nominative' },
  { label: 'Medical director (uk, genitive)', path: 'medicalDirector.name.uk.genitive' },
  { label: 'Medical director (en, full)', path: 'medicalDirector.name.en.full' },
  { label: 'Director authority type (uk)', path: 'medicalDirector.authority.type.uk' },
  { label: 'Director authority type (en)', path: 'medicalDirector.authority.type.en' },
  { label: 'Director authority number', path: 'medicalDirector.authority.number' },
  { label: 'Director authority date', path: 'medicalDirector.authority.date', type: 'date' },
];

// `shortName` is never stored (spec §6) - the maternity hospital's display name is always its
// full bilingual `name`, read via getMaternityHospitalDisplayName (see maternityDisplayName
// below), never a hand-typed abbreviation.
const MATERNITY_HOSPITAL_FIELDS = [
  { label: 'Name (uk, nominative)', path: 'name.uk.nominative' },
  { label: 'Name (en)', path: 'name.en' },
  { label: 'EDRPOU', path: 'edrpou' },
  { label: 'Address (uk)', path: 'address.uk' },
  { label: 'Address (en)', path: 'address.en' },
];

// `name.uk.short`/`name.en.short` are computed at template-context build time
// (enrichNameWithDerivedFields), never hand-typed here. `name.uk.instrumental` is exactly the
// kind of one-off grammatical-case workaround field spec §13 forbids adding.
const NOTARY_FIELDS = [
  { label: 'Name (uk, nominative)', path: 'name.uk.nominative' },
  { label: 'Name (uk, genitive)', path: 'name.uk.genitive' },
  { label: 'Name (en, full)', path: 'name.en.full' },
  { label: 'Title (uk)', path: 'title.uk' },
  { label: 'Title (en)', path: 'title.en' },
  // Instrumental forms for the notarial certificate ("посвідчено мною, приватним нотаріусом …
  // Ю.Б. Алексашиною") - see createEmptyNotary.
  { label: 'Title (uk, instrumental «ким»)', path: 'titleInstrumental.uk' },
  { label: 'Short name (uk, instrumental «Ю.Б. Алексашиною»)', path: 'instrumentalShortName.uk' },
  { label: 'City (uk)', path: 'city.uk' },
  { label: 'City (en)', path: 'city.en' },
];

// --- One party-type group (couples/surrogateMothers/representatives/clinics/maternityHospitals/
// notaries) ---------------------------------------------------------------------------------------

const SimplePartyGroup = ({
  title, collection, records, fieldDefs, displayName, createEmpty, catalog, setCatalog, expandedKeys, toggleRecord, groupOpen, onToggleGroup,
}) => {
  const handleAdd = async () => {
    const record = createEmpty();
    try {
      await set(ref(database, `${DOCUMENTS_PARTIES_PATH}/${collection}/${record.id}`), record);
      setCatalog(previous => ({
        ...previous,
        parties: { ...previous.parties, [collection]: [...previous.parties[collection], record] },
      }));
      toggleRecord(collection, record.id, true);
      toast.success('Added.');
    } catch (addError) {
      console.error(`Unable to add ${collection} record`, addError);
      toast.error('Could not add the record.');
    }
  };

  const handleFieldChange = async (record, path, value) => {
    const dbPath = `${DOCUMENTS_PARTIES_PATH}/${collection}/${record.id}/${path.split('.').join('/')}`;
    try {
      await set(ref(database, dbPath), value);
      setCatalog(previous => ({
        ...previous,
        parties: {
          ...previous.parties,
          [collection]: previous.parties[collection].map(item => (
            String(item.id) === String(record.id) ? setValueAtPath(item, path, value) : item
          )),
        },
      }));
    } catch (updateError) {
      console.error(`Unable to save ${collection} field`, updateError);
      toast.error('Could not save.');
    }
  };

  const handleDelete = async record => {
    const references = findPartyReferences(catalog, collection, record.id);
    const label = displayName(record) || record.id;
    const suffix = references.length ? ` Used in ${references.join(', ')}.` : '';
    if (typeof window !== 'undefined' && !window.confirm(`Delete "${label}"?${suffix}`)) return;
    try {
      await set(ref(database, `${DOCUMENTS_PARTIES_PATH}/${collection}/${record.id}`), null);
      setCatalog(previous => ({
        ...previous,
        parties: { ...previous.parties, [collection]: previous.parties[collection].filter(item => String(item.id) !== String(record.id)) },
      }));
      toast.success('Deleted.');
    } catch (deleteError) {
      console.error(`Unable to delete ${collection} record`, deleteError);
      toast.error('Could not delete.');
    }
  };

  return (
    <Panel>
      <CompactSection onClick={onToggleGroup} role="button" aria-expanded={groupOpen}>
        <CompactInfo>
          <CompactLabel>{title}</CompactLabel>
          <CompactValue>{records.length} record{records.length === 1 ? '' : 's'}</CompactValue>
        </CompactInfo>
        <CompactChevron>{groupOpen ? 'Hide ›' : 'Show ›'}</CompactChevron>
      </CompactSection>
      {groupOpen ? (
        <>
          {records.map(record => {
            const expanded = Boolean(expandedKeys[`${collection}:${record.id}`]);
            return (
              <RecordBlock key={record.id}>
                <CompactSection onClick={() => toggleRecord(collection, record.id)} role="button" aria-expanded={expanded}>
                  <CompactInfo>
                    <CompactValue>{displayName(record) || record.id}</CompactValue>
                  </CompactInfo>
                  <CompactChevron>{expanded ? 'Hide ›' : 'Edit ›'}</CompactChevron>
                </CompactSection>
                {expanded ? (
                  <RecordBody>
                    <RecordFieldsGrid record={record} fieldDefs={fieldDefs} onFieldChange={(path, value) => handleFieldChange(record, path, value)} />
                    <RowLine style={{ marginTop: 8 }}>
                      <DangerButton type="button" onClick={() => handleDelete(record)}>
                        <FaTrash /> Delete
                      </DangerButton>
                    </RowLine>
                  </RecordBody>
                ) : null}
              </RecordBlock>
            );
          })}
          <RowLine style={{ marginTop: 10 }}>
            <SmallButton type="button" onClick={handleAdd}>
              <FaPlus /> Add
            </SmallButton>
          </RowLine>
        </>
      ) : null}
    </Panel>
  );
};

// --- Couples group (partners[wife/husband] special-cased, plus marriage/address) ----------------

const CouplesGroup = ({ catalog, setCatalog, expandedKeys, toggleRecord, groupOpen, onToggleGroup }) => {
  const collection = 'couples';
  const records = catalog.parties.couples;

  const handleAdd = async () => {
    const record = createEmptyCouple();
    try {
      await set(ref(database, `${DOCUMENTS_PARTIES_PATH}/couples/${record.id}`), record);
      setCatalog(previous => ({ ...previous, parties: { ...previous.parties, couples: [...previous.parties.couples, record] } }));
      toggleRecord(collection, record.id, true);
      toast.success('Added.');
    } catch (addError) {
      console.error('Unable to add couple', addError);
      toast.error('Could not add the record.');
    }
  };

  const handlePartnerFieldChange = async (couple, role, path, value) => {
    const partners = toArray(couple.partners);
    const index = partners.findIndex(partner => partner.role === role);
    const basePartner = index === -1 ? createEmptyPartner({ role }) : partners[index];
    const nextPartner = setValueAtPath(basePartner, path, value);
    const nextPartners = index === -1 ? [...partners, nextPartner] : partners.map((partner, i) => (i === index ? nextPartner : partner));
    try {
      await set(ref(database, `${DOCUMENTS_PARTIES_PATH}/couples/${couple.id}/partners`), nextPartners);
      setCatalog(previous => ({
        ...previous,
        parties: {
          ...previous.parties,
          couples: previous.parties.couples.map(item => (String(item.id) === String(couple.id) ? { ...item, partners: nextPartners } : item)),
        },
      }));
    } catch (updateError) {
      console.error('Unable to save partner field', updateError);
      toast.error('Could not save.');
    }
  };

  const handleFieldChange = async (couple, path, value) => {
    const dbPath = `${DOCUMENTS_PARTIES_PATH}/couples/${couple.id}/${path.split('.').join('/')}`;
    try {
      await set(ref(database, dbPath), value);
      setCatalog(previous => ({
        ...previous,
        parties: {
          ...previous.parties,
          couples: previous.parties.couples.map(item => (String(item.id) === String(couple.id) ? setValueAtPath(item, path, value) : item)),
        },
      }));
    } catch (updateError) {
      console.error('Unable to save couple field', updateError);
      toast.error('Could not save.');
    }
  };

  const handleDelete = async couple => {
    const references = findPartyReferences(catalog, collection, couple.id);
    const label = coupleDisplayName(couple);
    const suffix = references.length ? ` Used in ${references.join(', ')}.` : '';
    if (typeof window !== 'undefined' && !window.confirm(`Delete "${label}"?${suffix}`)) return;
    try {
      await set(ref(database, `${DOCUMENTS_PARTIES_PATH}/couples/${couple.id}`), null);
      setCatalog(previous => ({
        ...previous,
        parties: { ...previous.parties, couples: previous.parties.couples.filter(item => String(item.id) !== String(couple.id)) },
      }));
      toast.success('Deleted.');
    } catch (deleteError) {
      console.error('Unable to delete couple', deleteError);
      toast.error('Could not delete.');
    }
  };

  return (
    <Panel>
      <CompactSection onClick={onToggleGroup} role="button" aria-expanded={groupOpen}>
        <CompactInfo>
          <CompactLabel>Couples</CompactLabel>
          <CompactValue>{records.length} record{records.length === 1 ? '' : 's'}</CompactValue>
        </CompactInfo>
        <CompactChevron>{groupOpen ? 'Hide ›' : 'Show ›'}</CompactChevron>
      </CompactSection>
      {groupOpen ? (
        <>
          {records.map(couple => {
            const expanded = Boolean(expandedKeys[`${collection}:${couple.id}`]);
            const partners = toArray(couple.partners);
            const wife = partners.find(partner => partner.role === 'wife') || createEmptyPartner({ role: 'wife' });
            const husband = partners.find(partner => partner.role === 'husband') || createEmptyPartner({ role: 'husband' });
            return (
              <RecordBlock key={couple.id}>
                <CompactSection onClick={() => toggleRecord(collection, couple.id)} role="button" aria-expanded={expanded}>
                  <CompactInfo>
                    <CompactValue>{coupleDisplayName(couple)}</CompactValue>
                  </CompactInfo>
                  <CompactChevron>{expanded ? 'Hide ›' : 'Edit ›'}</CompactChevron>
                </CompactSection>
                {expanded ? (
                  <RecordBody>
                    <SectionSubhead>Wife</SectionSubhead>
                    <RecordFieldsGrid record={wife} fieldDefs={PARTNER_FIELDS} onFieldChange={(path, value) => handlePartnerFieldChange(couple, 'wife', path, value)} />
                    <SectionSubhead>Husband</SectionSubhead>
                    <RecordFieldsGrid record={husband} fieldDefs={PARTNER_FIELDS} onFieldChange={(path, value) => handlePartnerFieldChange(couple, 'husband', path, value)} />
                    <SectionSubhead>Marriage &amp; address</SectionSubhead>
                    <RecordFieldsGrid record={couple} fieldDefs={MARRIAGE_AND_ADDRESS_FIELDS} onFieldChange={(path, value) => handleFieldChange(couple, path, value)} />
                    <RowLine style={{ marginTop: 8 }}>
                      <DangerButton type="button" onClick={() => handleDelete(couple)}>
                        <FaTrash /> Delete
                      </DangerButton>
                    </RowLine>
                  </RecordBody>
                ) : null}
              </RecordBlock>
            );
          })}
          <RowLine style={{ marginTop: 10 }}>
            <SmallButton type="button" onClick={handleAdd}>
              <FaPlus /> Add
            </SmallButton>
          </RowLine>
        </>
      ) : null}
    </Panel>
  );
};

// --- Technical input (paste-and-parse), same additive multi-location merge Documents Builder
// already uses - the manual editors above and this JSON path both write to the same tree. -------

const TechnicalSection = ({ catalog, setCatalog }) => {
  const [technicalInput, setTechnicalInput] = useState('');
  const [isApplying, setIsApplying] = useState(false);
  const [open, setOpen] = useState(false);
  const fileInputRef = useRef(null);

  const applyTechnical = async overrideText => {
    const sourceText = typeof overrideText === 'string' ? overrideText : technicalInput;
    let incoming;
    try {
      incoming = parseDocumentsTechnicalInput(sourceText);
    } catch (parseError) {
      toast.error(parseError.message);
      return;
    }
    setIsApplying(true);
    try {
      const { catalog: merged, summary } = mergeDocumentsCatalog(catalog, incoming);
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
      setCatalog(merged);
      setTechnicalInput('');
      toast.success(`Merged: ${summary.added} added, ${summary.updated} updated.`);
    } catch (applyError) {
      console.error('Unable to merge parties data', applyError);
      toast.error('Could not save the parsed data to the backend.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleFileChange = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      applyTechnical(text);
    };
    reader.onerror = () => toast.error('Could not read the file.');
    reader.readAsText(file);
  };

  return (
    <Panel>
      <CompactSection onClick={() => setOpen(previous => !previous)} role="button" aria-expanded={open}>
        <CompactInfo>
          <CompactLabel>Technical</CompactLabel>
          <CompactValue>Paste or upload JSON</CompactValue>
        </CompactInfo>
        <CompactChevron>{open ? 'Hide ›' : 'Show ›'}</CompactChevron>
      </CompactSection>
      {open ? (
        <>
          <RowLine style={{ marginTop: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <SmallButton type="button" onClick={() => fileInputRef.current?.click()} disabled={isApplying}>
              <FaUpload /> {isApplying ? 'Merging…' : 'Upload file'}
            </SmallButton>
            <SmallButton type="button" onClick={() => applyTechnical()} disabled={isApplying || !technicalInput.trim()}>
              {isApplying ? 'Merging…' : 'Parse & merge'}
            </SmallButton>
          </RowLine>
          <TechnicalTextarea
            value={technicalInput}
            onChange={event => setTechnicalInput(event.target.value)}
            placeholder='Paste the exported documentsBuilder JSON here ({"parties": {...}} or bare party collections) - records are merged additively, nothing is wiped.'
            spellCheck={false}
          />
        </>
      ) : null}
    </Panel>
  );
};

// The resolved case-context object deliberately aliases the same clinic/shipment/ivf data under
// several placeholder-path prefixes at once (documentsCatalogUtils' "Програма ДРТ" variable-picker
// group comment explains why: {{sourceClinic...}} and {{embryoShipment.sourceClinic...}} are two
// different placeholder strings a template author might type, both resolving to the same clinic).
// That's exactly right for the Documents Builder's own "insert variable" picker, which needs every
// insertable path - but it makes this read-only case summary print the same clinic/shipment/ivf
// data two or three times over. Trimmed here, in the read view's own copy of the leaf list only -
// VARIABLE_PICKER_GROUPS/buildVariablePickerGroups itself (and the real variable picker that still
// needs every alias) are untouched.
const READ_VIEW_REDUNDANT_PATH_PREFIXES = [
  'artProgram.embryoShipment.',
  'artProgram.transferAttempt.',
  'artProgram.ivf.',
  'artProgram.hcgTest.',
  'artProgram.ultrasound.',
  'embryoShipment.sourceClinic.',
  'embryoShipment.destinationClinic.',
];
const dedupeReadViewGroups = groups => groups.map(group => ({
  ...group,
  items: group.items.filter(item => !READ_VIEW_REDUNDANT_PATH_PREFIXES.some(prefix => item.path.startsWith(prefix))),
}));

// Presentation only: use precisely the printable leaves already exposed in Read mode.
// Group only explicit language/grammatical/date variants of the same fully qualified field.
// The Documents Builder variable picker and the resolved values are not modified.
const READ_LABELS = {
  name: 'Name',
  birthDate: 'Birth date',
  citizenship: 'Citizenship',
  'passport.number': 'Passport number',
  'passport.issueDate': 'Passport issue date',
  'passport.issuedBy': 'Passport issued by',
  'passport.type': 'Passport type',
  'passport.countryCode': 'Passport country code',
  address: 'Address',
  'marriage.date': 'Marriage date',
  'marriage.certificate.number': 'Marriage certificate no.',
  'surrogacyAgreement.date': 'Surrogacy agreement date',
};

const READ_PERSON_FIELD_ORDER = ['name', 'birthDate', 'citizenship', 'passport.number',
  'passport.issueDate', 'passport.issuedBy', 'passport.type', 'passport.countryCode'];

const readFieldParts = (path, paths) => {
  const language = path.match(/\.(uk|en)(?:\.(nominative|genitive|short|dative|accusative|instrumental|locative|vocative))?$/);
  let base = language ? path.slice(0, -language[0].length) : path;
  const format = language && base.match(/(Formatted|Words)$/);
  if (format) base = base.slice(0, -format[0].length);
  if (base.endsWith('.passport.countryCode')) {
    const type = base.replace(/countryCode$/, 'type');
    if (paths.has(type)) return { base: type, priority: 10, variant: 'код країни' };
  }
  if (!language) return { base, priority: 2, variant: 'оригінал' };
  const [, lang, grammar] = language;
  const grammarLabels = { nominative: 'називний', genitive: 'родовий', short: 'скорочено',
    dative: 'давальний', accusative: 'знахідний', instrumental: 'орудний',
    locative: 'місцевий', vocative: 'кличний' };
  const qualifier = format ? (format[0] === 'Words' ? 'словами' : 'формат') : grammarLabels[grammar];
  const variant = [lang, qualifier].filter(Boolean).join(' · ');
  const priority = format ? 8 : lang === 'uk' && grammar === 'nominative' ? 0
    : lang === 'uk' && !grammar ? 1 : lang === 'en' ? 3 : 5;
  return { base, priority, variant };
};

const readableFieldLabel = path => path.split('.').map(part => part
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/^./, first => first.toUpperCase())).join(' · ');

export const buildPartiesReadRows = items => {
  const paths = new Set(items.map(item => item.path));
  const rootOf = path => path.match(/^representatives\.\d+/)?.[0] || path.split('.')[0];
  const roots = new Set(items.map(item => rootOf(item.path)));
  const grouped = new Map();
  items.forEach(item => {
    const info = readFieldParts(item.path, paths);
    if (!grouped.has(info.base)) grouped.set(info.base, []);
    grouped.get(info.base).push({ ...item, ...info });
  });
  const rows = Array.from(grouped, ([base, members]) => {
    const root = rootOf(base);
    const relative = base.slice(root.length + 1);
    const labelPath = roots.size === 1 ? relative || base : base.startsWith('couple.') ? relative : base;
    const sorted = [...members].sort((left, right) => left.priority - right.priority);
    const [primary, ...variants] = sorted;
    const displayVariants = variants.map(item => ({
      ...item,
      variant: item.path.endsWith('.citizenship.code') ? 'код' : item.variant,
    }));
    return { id: base, label: READ_LABELS[labelPath] || readableFieldLabel(labelPath), primary, variants: displayVariants };
  });
  // Citizenship code belongs with the citizenship variants, not a second main row.
  rows.filter(row => row.id.endsWith('.citizenship.code')).forEach(codeRow => {
    const citizenship = rows.find(row => row.id === codeRow.id.replace(/\.code$/, ''));
    if (citizenship) {
      citizenship.variants.push({ ...codeRow.primary, variant: 'код' }, ...codeRow.variants);
      rows.splice(rows.indexOf(codeRow), 1);
    }
  });
  if (roots.size === 1 && ['husband', 'wife'].some(root => roots.has(root))) {
    const order = row => {
      const index = READ_PERSON_FIELD_ORDER.indexOf(row.id.slice(rootOf(row.id).length + 1));
      return index < 0 ? READ_PERSON_FIELD_ORDER.length : index;
    };
    rows.sort((left, right) => order(left) - order(right));
  }
  return rows;
};

const VariableKey = ({ path, visible }) => (
  <ReadKey data-variable-path={path} data-visible={visible ? 'true' : 'false'}>
    {path.split('.').map((part, index, parts) => (
      <React.Fragment key={index}>
        {index < parts.length - 1 ? part + '.' : part}
        {index < parts.length - 1 ? <wbr /> : null}
      </React.Fragment>
    ))}
  </ReadKey>
);

const ReadSummary = ({ group, rows }) => {
  const isPerson = ['Чоловік', 'Дружина'].includes(group.label);
  // Name of whoever the block is about: the row "<root>.name" (husband.name, representatives.1.name,
  // clinic.name…). Only values already shown in the block, nothing new.
  const nameRow = rows.find(row => /^(?:[a-zA-Z]+|representatives\.\d+)\.name$/.test(row.id));
  const name = nameRow?.primary.value;
  if (!name) return null;
  if (!isPerson) return <ReadGroupSummary>{name}</ReadGroupSummary>;
  const root = nameRow.id.slice(0, -'.name'.length);
  const value = field => rows.find(row => row.id === root + '.' + field)?.primary.value;
  const details = [value('birthDate'), value('citizenship')].filter(Boolean).join(' · ');
  // As before: a person's header repeats the name only together with birth date / citizenship.
  return details ? <ReadGroupSummary>{name} <span>· {details}</span></ReadGroupSummary> : null;
};

// Which read rows the admin chose to hide while checking a case. Display preference only: kept in
// this browser (localStorage), never written to RTDB, and keyed by the generic field id
// (husband.passport.type, clinic.bank.mfo…) so the same choice applies to every case.
const READ_HIDDEN_FIELDS_STORAGE_KEY = 'knowme.parties.readHiddenFields';
// Blocks with this many rows or more span the full desktop width with two row columns.
const READ_WIDE_GROUP_ROWS = 12;

const loadHiddenReadFields = () => {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(READ_HIDDEN_FIELDS_STORAGE_KEY) : null;
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : []);
  } catch (storageError) {
    return new Set();
  }
};

const saveHiddenReadFields = hidden => {
  try {
    window.localStorage.setItem(READ_HIDDEN_FIELDS_STORAGE_KEY, JSON.stringify([...hidden]));
  } catch (storageError) {
    console.error('Unable to remember hidden Parties fields', storageError);
  }
};

const pluralFields = count => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} поле`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} поля`;
  return `${count} полів`;
};

// Default Read mode: selected case only; create/select and persistence are unchanged.
const CaseReadView = ({ catalog, selectedCaseId, onSelectCase, onCreateCase }) => {
  const cases = catalog.cases;
  const selectedCase = cases.find(item => String(item.id) === String(selectedCaseId));
  const context = selectedCase ? resolveCaseContext(catalog, selectedCase.id) : null;
  const groups = context ? dedupeReadViewGroups(buildVariablePickerGroups(context))
    .filter(group => group.items.length)
    .map(group => ({ ...group, rows: buildPartiesReadRows(group.items) })) : [];
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set());
  const [isChoosingFields, setIsChoosingFields] = useState(false);
  const [hiddenFields, setHiddenFields] = useState(loadHiddenReadFields);
  const toggleRow = id => setExpanded(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleGroup = label => setCollapsedGroups(previous => {
    const next = new Set(previous);
    if (next.has(label)) next.delete(label);
    else next.add(label);
    return next;
  });
  const toggleAll = () => {
    const next = !showAll;
    setShowAll(next);
    setExpanded(new Set(next ? groups.flatMap(group => group.rows)
      .filter(row => row.variants.length).map(row => row.id) : []));
  };
  const setFieldsHidden = (ids, hide) => setHiddenFields(previous => {
    const next = new Set(previous);
    ids.forEach(id => (hide ? next.add(id) : next.delete(id)));
    saveHiddenReadFields(next);
    return next;
  });

  const visibleGroups = groups
    .map(group => ({ ...group, shownRows: isChoosingFields ? group.rows : group.rows.filter(row => !hiddenFields.has(row.id)) }))
    .filter(group => group.shownRows.length);
  const hiddenCount = groups.reduce((sum, group) => sum + group.rows.filter(row => hiddenFields.has(row.id)).length, 0);
  const hasVariantRows = groups.some(group => group.rows.some(row => row.variants.length));

  return (
    <>
      <Panel>
        {cases.length ? (
          <CaseSelectRow
            value={selectedCase ? selectedCase.id : ''}
            onChange={onSelectCase}
            options={cases.map(caseRecord => ({
              value: String(caseRecord.id),
              label: buildCaseLabel(catalog, caseRecord) || caseRecord.id,
            }))}
          >
            <SmallButton type="button" onClick={onCreateCase}><FaPlus /> Create new case</SmallButton>
          </CaseSelectRow>
        ) : (
          <>
            <SmallButton type="button" onClick={onCreateCase}><FaPlus /> Create new case</SmallButton>
            <StateCard style={{ marginTop: 10 }}>No cases yet - create one above to see its data here.</StateCard>
          </>
        )}
        {groups.length ? (
          <ReadTools>
            <ReadHint data-optional={isChoosingFields ? 'false' : 'true'}>
              {isChoosingFields
                ? 'Позначте поля, які потрібні для перевірки. Вибір запам’ятовується в цьому браузері для всіх кейсів.'
                : hasVariantRows ? 'Рядок із «+N» розгортає відмінки, скорочення та інші варіанти.' : null}
            </ReadHint>
            {!isChoosingFields && hiddenCount ? <ReadGroupCount>Приховано {pluralFields(hiddenCount)}</ReadGroupCount> : null}
            <SmallButton type="button" aria-pressed={isChoosingFields} onClick={() => setIsChoosingFields(previous => !previous)}>
              {isChoosingFields ? 'Готово' : 'Вибрати поля'}
            </SmallButton>
            <SmallButton type="button" aria-pressed={showAll} onClick={toggleAll}>
              {showAll ? 'Приховати всі ключі' : 'Показати всі ключі'}
            </SmallButton>
          </ReadTools>
        ) : null}
      </Panel>
      {visibleGroups.length ? (
        <ReadGrid>
          {visibleGroups.map(group => {
            const isCollapsed = collapsedGroups.has(group.label);
            const isWide = group.shownRows.length >= READ_WIDE_GROUP_ROWS;
            const groupHiddenIds = group.rows.filter(row => hiddenFields.has(row.id)).map(row => row.id);
            const bodyId = `parties-read-${group.label.replace(/\s+/g, '-')}`;
            return (
              <ReadGroupBlock key={group.label} aria-label={group.label} data-wide={isWide ? 'true' : 'false'}>
                <ReadGroupHeader data-collapsed={isCollapsed ? 'true' : 'false'}>
                  <ReadGroupToggle type="button" aria-expanded={!isCollapsed} aria-controls={bodyId} onClick={() => toggleGroup(group.label)}>
                    <SectionSubhead>{group.label}</SectionSubhead>
                    <ReadSummary group={group} rows={group.rows} />
                  </ReadGroupToggle>
                  {isChoosingFields ? (
                    <ReadGroupAction
                      type="button"
                      onClick={() => setFieldsHidden(group.rows.map(row => row.id), groupHiddenIds.length !== group.rows.length)}
                    >
                      {groupHiddenIds.length === group.rows.length ? 'Показати групу' : 'Сховати групу'}
                    </ReadGroupAction>
                  ) : (
                    <ReadGroupCount aria-hidden="true">{isCollapsed ? `${group.shownRows.length} ▸` : '▾'}</ReadGroupCount>
                  )}
                </ReadGroupHeader>
                {isCollapsed ? null : (
                  <ReadRows id={bodyId} data-wide={isWide ? 'true' : 'false'}>
                    {group.shownRows.map(row => {
                      const hasVariants = row.variants.length > 0;
                      const isOpen = hasVariants && expanded.has(row.id);
                      const isHidden = hiddenFields.has(row.id);
                      return (
                        <ReadEntry key={row.id} data-hidden={isChoosingFields && isHidden ? 'true' : 'false'}>
                          {isChoosingFields ? (
                            <input
                              type="checkbox"
                              checked={!isHidden}
                              aria-label={`Показувати поле ${row.label}`}
                              onChange={() => setFieldsHidden([row.id], !isHidden)}
                            />
                          ) : null}
                          <ReadEntryBody>
                            <ReadRow
                              as={hasVariants ? 'button' : 'div'}
                              type={hasVariants ? 'button' : undefined}
                              aria-expanded={hasVariants ? isOpen : undefined}
                              onClick={hasVariants ? event => {
                                const selection = window.getSelection();
                                if (event.detail && selection?.toString() && event.currentTarget.contains(selection.anchorNode)) return;
                                toggleRow(row.id);
                              } : undefined}
                            >
                              <ReadRowLabel>
                                {row.label}
                                {hasVariants ? <ReadMore>+{row.variants.length}{isOpen ? ' ▾' : ''}</ReadMore> : null}
                              </ReadRowLabel>
                              <ReadRowValue>{row.primary.value}</ReadRowValue>
                              <VariableKey path={row.primary.path} visible={showAll} />
                            </ReadRow>
                            {isOpen ? (
                              <ReadVariants>
                                {row.variants.map(item => (
                                  <ReadVariant key={item.path}>
                                    <ReadRowLabel>{item.variant}</ReadRowLabel>
                                    <ReadRowValue>{item.value}</ReadRowValue>
                                    <VariableKey path={item.path} visible />
                                  </ReadVariant>
                                ))}
                              </ReadVariants>
                            ) : null}
                          </ReadEntryBody>
                        </ReadEntry>
                      );
                    })}
                  </ReadRows>
                )}
              </ReadGroupBlock>
            );
          })}
        </ReadGrid>
      ) : null}
    </>
  );
};

// --- Page ---------------------------------------------------------------------------------------

const EMPTY_RECENT_IDS = {
  couples: [], clinics: [], surrogateMothers: [], representatives: [], notaries: [], maternityHospitals: [],
};

// Same view/edit pattern as the Budget page (spec batch 21 §10): read mode is the default, an
// admin-only toggle unlocks editing, and the choice survives a reload via localStorage.
const PARTIES_EDIT_MODE_STORAGE_KEY = 'parties:edit-mode';

const PartiesPage = ({ isAdmin }) => {
  const isPartiesAdmin = Boolean(isAdmin) || isInvoiceBuilderUid(auth.currentUser?.uid) || (typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('admin') === '1');

  const [catalog, setCatalog] = useState(() => emptyDocumentsCatalog());
  const [recentIds, setRecentIds] = useState(EMPTY_RECENT_IDS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openGroups, setOpenGroups] = useState({});
  const [expandedKeys, setExpandedKeys] = useState({});
  const [isEditMode, setIsEditMode] = useState(() => (
    typeof window !== 'undefined' && window.localStorage.getItem(PARTIES_EDIT_MODE_STORAGE_KEY) === '1'
  ));
  // The read view's "last-selected case" (spec §10) - loaded from the backend below, and never
  // reset by switching modes, so it survives read <-> edit exactly like the selected case itself.
  const [selectedCaseId, setSelectedCaseId] = useState('');
  // Most-recently-selected-first ordering for the case switcher strip (batch 28 §1) - persisted the
  // same way Documents Builder already persists recentCaseIds, independent from the read view's
  // single "last-selected case" above (this is an ordered list of every recently-touched case, not
  // just the one to default back into).
  const [recentCaseIds, setRecentCaseIds] = useState([]);

  const loadPartiesData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [partiesSnapshot, casesSnapshot, templatesSnapshot, settingsSnapshot, lastCaseSnapshot, recentCasesSnapshot] = await Promise.all([
        get(ref(database, DOCUMENTS_PARTIES_PATH)),
        get(ref(database, DOCUMENTS_CASES_PATH)),
        get(ref(database, DOCUMENTS_TEMPLATES_PATH)),
        get(ref(database, `${PARTIES_SETTINGS_PATH}/recentIds`)),
        get(ref(database, `${PARTIES_SETTINGS_PATH}/lastCaseId`)),
        get(ref(database, `${PARTIES_SETTINGS_PATH}/recentCaseIds`)),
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
      setCatalog(nextCatalog);
      const rawLastCaseId = lastCaseSnapshot.exists() ? String(lastCaseSnapshot.val()) : '';
      // Falls back to the first case only when there's no persisted choice yet (or it no longer
      // resolves to a real case) - never silently swaps out a case the admin deliberately picked.
      setSelectedCaseId(nextCatalog.cases.some(item => String(item.id) === rawLastCaseId)
        ? rawLastCaseId
        : (nextCatalog.cases[0]?.id || ''));
      const rawRecentIds = settingsSnapshot.exists() ? settingsSnapshot.val() : null;
      setRecentIds({
        couples: toArray(rawRecentIds?.couples),
        clinics: toArray(rawRecentIds?.clinics),
        surrogateMothers: toArray(rawRecentIds?.surrogateMothers),
        representatives: toArray(rawRecentIds?.representatives),
        notaries: toArray(rawRecentIds?.notaries),
        maternityHospitals: toArray(rawRecentIds?.maternityHospitals),
      });
      setRecentCaseIds(toArray(recentCasesSnapshot.exists() ? recentCasesSnapshot.val() : null));
    } catch (loadError) {
      console.error('Unable to load parties data', loadError);
      setError('Parties data is not available right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPartiesData();
  }, [loadPartiesData]);

  const toggleGroup = key => setOpenGroups(previous => ({ ...previous, [key]: !previous[key] }));

  const toggleRecord = (collection, id, forceOpen) => {
    const key = `${collection}:${id}`;
    setExpandedKeys(previous => ({ ...previous, [key]: forceOpen !== undefined ? forceOpen : !previous[key] }));
  };

  // Most-recently-used-first ordering for the Cases relation-slot pickers (spec: "consistent with
  // the party-selector MRU rule elsewhere") - persisted the same way Documents Builder already
  // persists recentCaseIds/recentDocIds, so the order survives a reload.
  const recordPartyUsage = (collection, id) => {
    if (!id) return;
    setRecentIds(previous => {
      const nextForCollection = upsertRecentId(previous[collection], id);
      set(ref(database, `${PARTIES_SETTINGS_PATH}/recentIds/${collection}`), nextForCollection).catch(usageError => {
        console.error(`Unable to save recent ${collection} usage`, usageError);
      });
      return { ...previous, [collection]: nextForCollection };
    });
  };

  // The read view's case selection (spec §10) - both picking a case in Read mode and picking one
  // from the case-switcher strip in Edit mode call this, so either surface always reflects the
  // other.
  const persistSelectedCase = id => {
    setSelectedCaseId(id);
    set(ref(database, `${PARTIES_SETTINGS_PATH}/lastCaseId`), id || null).catch(usageError => {
      console.error('Unable to save the last-selected case', usageError);
    });
  };

  // Most-recently-selected-first tracking for the case switcher strip (batch 28 §1) - bumped
  // whenever a case is deliberately picked (switcher pill, or just-created), never on the page's own
  // initial load, so re-opening the page doesn't reshuffle the strip on its own.
  const bumpRecentCase = id => {
    if (!id) return;
    setRecentCaseIds(previous => {
      const next = upsertRecentCaseId(previous, id);
      set(ref(database, `${PARTIES_SETTINGS_PATH}/recentCaseIds`), next).catch(usageError => {
        console.error('Unable to save recent case usage', usageError);
      });
      return next;
    });
  };

  const handleToggleEditMode = () => {
    const next = !isEditMode;
    setIsEditMode(next);
    if (typeof window !== 'undefined') window.localStorage.setItem(PARTIES_EDIT_MODE_STORAGE_KEY, next ? '1' : '0');
  };

  // "Create new case" sits above the read-mode case data (spec §10) and doubles as the case
  // switcher strip's "+ New case" pill (batch 28 §1) - creates the record, selects it, bumps it to
  // the front of the switcher, and jumps into Edit mode so the admin can assign its parties right
  // away.
  const handleCreateCase = async () => {
    const caseId = makeCaseId();
    const record = createEmptyCase({ caseId });
    try {
      await set(ref(database, `${DOCUMENTS_CASES_PATH}/${caseId}`), record);
      setCatalog(previous => ({ ...previous, cases: [...previous.cases, record] }));
      persistSelectedCase(caseId);
      bumpRecentCase(caseId);
      setIsEditMode(true);
      if (typeof window !== 'undefined') window.localStorage.setItem(PARTIES_EDIT_MODE_STORAGE_KEY, '1');
      toast.success('Case created.');
    } catch (addError) {
      console.error('Unable to create case', addError);
      toast.error('Could not create the case.');
    }
  };

  if (!isPartiesAdmin) {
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
            <Title>Parties</Title>
          </div>
          <PageNavMenu />
        </Header>
        <HeaderActionsRow>
          <HeaderActions>
            <MiniButton type="button" onClick={handleToggleEditMode} aria-pressed={isEditMode} title={isEditMode ? 'Switch to read mode' : 'Edit parties'}>
              <FaPen /> {isEditMode ? 'Read' : 'Edit'}
            </MiniButton>
          </HeaderActions>
        </HeaderActionsRow>

        {loading ? (
          <StateCard>Loading…</StateCard>
        ) : error ? (
          <StateCard>{error}</StateCard>
        ) : !isEditMode ? (
          <CaseReadView
            key={selectedCaseId}
            catalog={catalog}
            selectedCaseId={selectedCaseId}
            onSelectCase={persistSelectedCase}
            onCreateCase={handleCreateCase}
          />
        ) : (
          <>
            <CaseEditor
              catalog={catalog}
              setCatalog={setCatalog}
              selectedCaseId={selectedCaseId}
              onSelectCase={persistSelectedCase}
              onCreateCase={handleCreateCase}
              recentCaseIds={recentCaseIds}
              bumpRecentCase={bumpRecentCase}
              partyRecentIds={recentIds}
              recordPartyUsage={recordPartyUsage}
            />
            <CouplesGroup
              catalog={catalog}
              setCatalog={setCatalog}
              expandedKeys={expandedKeys}
              toggleRecord={toggleRecord}
              groupOpen={Boolean(openGroups.couples)}
              onToggleGroup={() => toggleGroup('couples')}
            />
            <SimplePartyGroup
              title="Surrogate mothers"
              collection="surrogateMothers"
              records={catalog.parties.surrogateMothers}
              fieldDefs={SURROGATE_MOTHER_FIELDS}
              displayName={partyDisplayName}
              createEmpty={createEmptySurrogateMother}
              catalog={catalog}
              setCatalog={setCatalog}
              expandedKeys={expandedKeys}
              toggleRecord={toggleRecord}
              groupOpen={Boolean(openGroups.surrogateMothers)}
              onToggleGroup={() => toggleGroup('surrogateMothers')}
            />
            <SimplePartyGroup
              title="Representatives"
              collection="representatives"
              records={catalog.parties.representatives}
              fieldDefs={REPRESENTATIVE_FIELDS}
              displayName={partyDisplayName}
              createEmpty={createEmptyRepresentative}
              catalog={catalog}
              setCatalog={setCatalog}
              expandedKeys={expandedKeys}
              toggleRecord={toggleRecord}
              groupOpen={Boolean(openGroups.representatives)}
              onToggleGroup={() => toggleGroup('representatives')}
            />
            <SimplePartyGroup
              title="Clinics"
              collection="clinics"
              records={catalog.parties.clinics}
              fieldDefs={CLINIC_FIELDS}
              displayName={partyDisplayName}
              createEmpty={createEmptyClinic}
              catalog={catalog}
              setCatalog={setCatalog}
              expandedKeys={expandedKeys}
              toggleRecord={toggleRecord}
              groupOpen={Boolean(openGroups.clinics)}
              onToggleGroup={() => toggleGroup('clinics')}
            />
            <SimplePartyGroup
              title="Maternity hospitals"
              collection="maternityHospitals"
              records={catalog.parties.maternityHospitals}
              fieldDefs={MATERNITY_HOSPITAL_FIELDS}
              displayName={maternityDisplayName}
              createEmpty={createEmptyMaternityHospital}
              catalog={catalog}
              setCatalog={setCatalog}
              expandedKeys={expandedKeys}
              toggleRecord={toggleRecord}
              groupOpen={Boolean(openGroups.maternityHospitals)}
              onToggleGroup={() => toggleGroup('maternityHospitals')}
            />
            <SimplePartyGroup
              title="Notaries"
              collection="notaries"
              records={catalog.parties.notaries}
              fieldDefs={NOTARY_FIELDS}
              displayName={partyDisplayName}
              createEmpty={createEmptyNotary}
              catalog={catalog}
              setCatalog={setCatalog}
              expandedKeys={expandedKeys}
              toggleRecord={toggleRecord}
              groupOpen={Boolean(openGroups.notaries)}
              onToggleGroup={() => toggleGroup('notaries')}
            />
            <TechnicalSection catalog={catalog} setCatalog={setCatalog} />
          </>
        )}
      </Shell>
    </Page>
  );
};

export default PartiesPage;
