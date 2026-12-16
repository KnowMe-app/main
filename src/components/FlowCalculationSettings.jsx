import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { FLOW_EXCHANGE_RATE_OPTIONS } from 'utils/flowEntries';
import { evaluateFlowFormulas } from 'utils/flowCompositeFormulas';
import { formatFlowMoney } from 'utils/flowView';
import {
  Backdrop, Sheet, SheetGrip, SheetHead, SheetSection, SheetRow,
  SmallTextBtn, Select, TextInput, InlineRow, GhostBtn, PrimaryBtn, EntryHint,
  SummaryLine, SummaryNote,
} from './FlowManager.styled';

const settingsKey = (ownerId, viewerId) =>
  `flow-calculations:v1:${encodeURIComponent(viewerId || ownerId)}:${encodeURIComponent(ownerId)}`;
const emptySettings = () => ({ groupExchangeRateModes: {}, formulas: [] });

export const readFlowCalculationSettings = (ownerId, viewerId) => {
  if (!ownerId) return emptySettings();
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey(ownerId, viewerId)) || 'null');
    if (!saved || typeof saved !== 'object') return emptySettings();
    return {
      groupExchangeRateModes: Object.fromEntries(
        Object.entries(saved.groupExchangeRateModes || {}).filter(([group, mode]) =>
          group && FLOW_EXCHANGE_RATE_OPTIONS.some(option => option.value === mode))
      ),
      formulas: Array.isArray(saved.formulas)
        ? saved.formulas.filter(item => typeof item?.id === 'string' && typeof item.name === 'string' && Array.isArray(item.terms))
        : [],
    };
  } catch {
    return emptySettings();
  }
};

// FlowManager is remounted for each owner. Keep preferences out of payment data.
export const useFlowCalculationSettings = (ownerId, viewerId) => {
  const [settings, setSettings] = useState(() => readFlowCalculationSettings(ownerId, viewerId));
  const saveSettings = next => {
    if (!ownerId) return false;
    try {
      localStorage.setItem(settingsKey(ownerId, viewerId), JSON.stringify(next));
      setSettings(next);
      return true;
    } catch {
      toast.error('Не вдалося зберегти налаштування на пристрої');
      return false;
    }
  };
  return {
    ...settings,
    saveGroupMode: (group, mode) => {
      const groupExchangeRateModes = { ...settings.groupExchangeRateModes };
      if (!mode) delete groupExchangeRateModes[group];
      else if (FLOW_EXCHANGE_RATE_OPTIONS.some(option => option.value === mode)) {
        Object.defineProperty(groupExchangeRateModes, group, { value: mode, enumerable: true, configurable: true, writable: true });
      } else return false;
      return saveSettings({ ...settings, groupExchangeRateModes });
    },
    saveFormulas: formulas => saveSettings({ ...settings, formulas }),
  };
};

const errorText = result => ({
  cycle: 'Циклічне посилання',
  'missing-group': 'Групу не знайдено',
  'missing-formula': 'Формулу не знайдено',
  'empty-formula': 'Додайте операнд',
  'invalid-term': 'Некоректний операнд',
  'duplicate-formula-id': 'Повторний ID формули',
}[result?.error] || 'Розрахунок недоступний');

const money = (value, unit) => Number.isFinite(value)
  ? `${formatFlowMoney(value)} ${unit}`
  : `— ${unit}`;

export const FlowFormulaResult = ({ result, currencies = ['usd', 'eur'] }) => (
  <>
    <SummaryLine>
      <span>{result.name}</span>
      <b>{result.error ? '—' : money(result.totals?.uah, 'грн')}</b>
    </SummaryLine>
    {result.error ? <SummaryNote>{errorText(result)}{result.ref ? `: ${result.ref}` : ''}</SummaryNote> :
      currencies.length > 0 && (
        <SummaryNote>{currencies.map(currency => money(result.totals?.[currency], currency === 'usd' ? '$' : '€')).join(' · ')}</SummaryNote>
      )}
  </>
);

const newTerm = () => ({ kind: 'group', ref: '', sign: 1 });
const optionValue = term => JSON.stringify([term.kind, term.ref]);
const newId = () => globalThis.crypto?.randomUUID?.() || `formula-${Date.now()}-${Math.random().toString(36).slice(2)}`;

// Warn about same-sign overlapping group sources, including nested formulas.
export const hasOverlappingFlowTerms = (draft, formulas) => {
  const byId = new Map(formulas.map(item => [item.id, item]));
  const leaves = [];
  const walk = (definition, sign, seen) => {
    if (!definition || seen.has(definition.id)) return;
    const nextSeen = new Set([...seen, definition.id]);
    definition.terms.forEach(term => {
      const nextSign = sign * term.sign;
      if (term.kind === 'group' && term.ref) leaves.push({ ref: term.ref, sign: nextSign });
      else if (term.kind === 'formula') walk(byId.get(term.ref), nextSign, nextSeen);
    });
  };
  walk(draft, 1, new Set());
  return leaves.some((a, index) => leaves.slice(index + 1).some(b =>
    a.sign === b.sign && (a.ref === b.ref || a.ref.startsWith(b.ref + '/') || b.ref.startsWith(a.ref + '/'))));
};

const FormulaEditor = ({ draft, setDraft, formulas, groups, totalsByPath, onSave, onCancel }) => {
  const [acceptedOverlap, setAcceptedOverlap] = useState(false);
  const choices = [
    ...groups.map(ref => ({ kind: 'group', ref, label: ref })),
    ...formulas.filter(item => item.id !== draft.id).map(item =>
      ({ kind: 'formula', ref: item.id, label: `Формула: ${item.name}` })),
  ];
  const next = [...formulas.filter(item => item.id !== draft.id), draft];
  const preview = evaluateFlowFormulas({ formulas: next, totalsByPath, knownGroups: groups }).find(item => item.id === draft.id);
  const overlaps = hasOverlappingFlowTerms(draft, next);
  const updateTerms = terms => {
    setAcceptedOverlap(false);
    setDraft({ ...draft, terms });
  };
  return (
    <SheetSection>
      <TextInput aria-label="Назва формули" placeholder="Напр. Чистий дохід" value={draft.name}
        onChange={e => setDraft({ ...draft, name: e.target.value })} />
      {draft.terms.map((term, index) => (
        <InlineRow key={index}>
          <Select aria-label={`Операція ${index + 1}`} value={term.sign} style={{ width: '64px' }}
            onChange={e => updateTerms(draft.terms.map((item, i) => i === index ? { ...item, sign: Number(e.target.value) } : item))}>
            <option value={1}>+</option><option value={-1}>−</option>
          </Select>
          <Select aria-label={`Джерело ${index + 1}`} value={term.ref ? optionValue(term) : ''}
            style={{ flex: 1, minWidth: '120px', width: 'auto' }}
            onChange={e => {
              const [kind, ref] = e.target.value ? JSON.parse(e.target.value) : ['group', ''];
              updateTerms(draft.terms.map((item, i) => i === index ? { ...item, kind, ref } : item));
            }}>
            <option value="">Вибрати групу або формулу</option>
            {term.ref && !choices.some(choice => optionValue(choice) === optionValue(term)) &&
              <option value={optionValue(term)}>Недоступне джерело: {term.ref}</option>}
            {choices.map(choice => <option key={optionValue(choice)} value={optionValue(choice)}>{choice.label}</option>)}
          </Select>
          <GhostBtn type="button" aria-label={`Видалити операнд ${index + 1}`} disabled={draft.terms.length === 1}
            onClick={() => updateTerms(draft.terms.filter((_, i) => i !== index))}>×</GhostBtn>
        </InlineRow>
      ))}
      <GhostBtn type="button" onClick={() => updateTerms([...draft.terms, newTerm()])}>+ Додати операнд</GhostBtn>
      <label>
        <input type="checkbox" checked={Boolean(draft.showOnMain)}
          onChange={e => setDraft({ ...draft, showOnMain: e.target.checked })} /> Показувати на головному екрані
      </label>
      {overlaps && <label>
        <input type="checkbox" checked={acceptedOverlap} onChange={e => setAcceptedOverlap(e.target.checked)} />
        Підтверджую повторне врахування груп, що перетинаються
      </label>}
      {preview && <FlowFormulaResult result={preview} />}
      <InlineRow>
        <GhostBtn type="button" onClick={onCancel}>Скасувати</GhostBtn>
        <PrimaryBtn type="button" disabled={!draft.name.trim() || !preview || Boolean(preview.error) || (overlaps && !acceptedOverlap)}
          onClick={() => onSave({ ...draft, name: draft.name.trim() })}>Зберегти формулу</PrimaryBtn>
      </InlineRow>
    </SheetSection>
  );
};

export const FlowCalculationSettings = ({
  panel, onBack, onClose, topGroups, groups, totalsByPath,
  groupExchangeRateModes, formulas, saveGroupMode, saveFormulas,
}) => {
  const [draft, setDraft] = useState(null);
  const [deleteId, setDeleteId] = useState('');
  const results = evaluateFlowFormulas({ formulas, totalsByPath, knownGroups: groups });
  const rateGroups = [...new Set([...topGroups, ...Object.keys(groupExchangeRateModes)])];
  const save = item => {
    const next = formulas.some(formula => formula.id === item.id)
      ? formulas.map(formula => formula.id === item.id ? item : formula)
      : [...formulas, item];
    if (saveFormulas(next)) setDraft(null);
  };
  const dependentNames = formulas.filter(item => item.terms.some(term => term.kind === 'formula' && term.ref === deleteId)).map(item => item.name);
  return (
    <Backdrop onClick={onClose}>
      <Sheet role="dialog" aria-label={panel === 'rates' ? 'Курси груп' : 'Формули та розрахунки'} onClick={e => e.stopPropagation()}>
        <SheetGrip />
        <SheetHead>
          <SmallTextBtn type="button" onClick={onBack}>Назад</SmallTextBtn>
          <h2>{panel === 'rates' ? 'Курси груп' : 'Формули та розрахунки'}</h2>
          <SmallTextBtn type="button" onClick={onClose}>Готово</SmallTextBtn>
        </SheetHead>
        {panel === 'rates' ? (
          <SheetSection>
            <EntryHint>Група та її підгрупи використовують один режим. Загальний — успадковує налаштування Flow. НБУ — за датою платежу. Налаштування зберігаються на цьому пристрої.</EntryHint>
            {rateGroups.map(group => (
              <SheetSection key={group}>
                <span>{group}{topGroups.includes(group) ? '' : ' (група відсутня)'}</span>
                <Select aria-label={`Курс групи ${group}`} value={Object.prototype.hasOwnProperty.call(groupExchangeRateModes, group) ? groupExchangeRateModes[group] : ''}
                  onChange={e => saveGroupMode(group, e.target.value)}>
                  <option value="">Загальний курс Flow</option>
                  {FLOW_EXCHANGE_RATE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Select>
              </SheetSection>
            ))}
          </SheetSection>
        ) : (
          <SheetSection>
            <EntryHint>Розрахунки не створюють платежів. Суми груп беруться за їхніми курсами; відсутнє джерело не дорівнює нулю.</EntryHint>
            {draft ? (
              <FormulaEditor key={draft.id} {...{ draft, setDraft, formulas, groups, totalsByPath }} onSave={save} onCancel={() => setDraft(null)} />
            ) : (
              <>
                {formulas.map((item, index) => (
                  <SheetSection key={item.id}>
                    <FlowFormulaResult result={results[index]} />
                    <label><input type="checkbox" checked={Boolean(item.showOnMain)}
                      onChange={e => saveFormulas(formulas.map(formula => formula.id === item.id ? { ...formula, showOnMain: e.target.checked } : formula))} /> Показувати на головному екрані</label>
                    <InlineRow>
                      <GhostBtn type="button" onClick={() => { setDeleteId(''); setDraft({ ...item, terms: item.terms.map(term => ({ ...term })) }); }}>Редагувати</GhostBtn>
                      <GhostBtn type="button" onClick={() => setDeleteId(item.id)}>Видалити</GhostBtn>
                    </InlineRow>
                    {deleteId === item.id && (
                      <SheetSection>
                        <EntryHint>{dependentNames.length ? `Залежні формули: ${dependentNames.join(', ')}. Вони стануть недоступними.` : 'Видалити формулу? Платежі залишаться.'}</EntryHint>
                        <InlineRow>
                          <GhostBtn type="button" onClick={() => setDeleteId('')}>Скасувати</GhostBtn>
                          <PrimaryBtn type="button" onClick={() => {
                            if (saveFormulas(formulas.filter(formula => formula.id !== deleteId))) setDeleteId('');
                          }}>Так, видалити</PrimaryBtn>
                        </InlineRow>
                      </SheetSection>
                    )}
                  </SheetSection>
                ))}
                <SheetRow type="button" onClick={() => {
                  setDeleteId('');
                  setDraft({ id: newId(), name: '', terms: [newTerm()], showOnMain: false });
                }}>+ Створити формулу</SheetRow>
              </>
            )}
          </SheetSection>
        )}
      </Sheet>
    </Backdrop>
  );
};
