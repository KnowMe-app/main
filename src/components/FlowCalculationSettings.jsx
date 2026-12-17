// Окремі компоненти для майбутнього підключення всередині ⚙ Flow.
// Поки не монтуються в FlowManager: потрібен живий baseline.
import React, { useState } from 'react';
import { FLOW_EXCHANGE_RATE_OPTIONS, formatGroupTitle } from 'utils/flowEntries';
import { formatFlowMoney } from 'utils/flowView';
import { evaluateFlowFormulas } from 'utils/flowCompositeFormulas';
import { findFlowFormulaDependents, validateFlowFormulaDraft } from 'utils/flowCalculationSettings';
import { DialogText, GhostBtn, InlineRow, PrimaryBtn, Select, SheetRow, SheetSection, TextInput } from './FlowManager.styled';

const ERRORS = {
  'invalid-definition': 'Вкажіть назву та всі операнди.',
  'missing-group': 'Групу або підгрупу не знайдено.',
  'missing-formula': 'Формулу не знайдено.',
  'cycle': 'Формула посилається сама на себе прямо або через інші формули.',
  'duplicate-formula-id': 'Повторний ідентифікатор формули.',
  'invalid-term': 'Некоректний операнд.',
  'empty-formula': 'Додайте хоча б один операнд.',
};

const formatTotal = (value, currency) => Number.isFinite(value)
  ? formatFlowMoney(value) + ' ' + currency : '— ' + currency;

export const FlowFormulaResult = ({ result }) => (
  <span>
    {result?.error
      ? ERRORS[result.error] || 'Розрахунок недоступний.'
      : [
        formatTotal(result?.totals?.uah, 'грн'),
        formatTotal(result?.totals?.usd, '$'),
        formatTotal(result?.totals?.eur, '€'),
      ].join(' · ')}
  </span>
);

export const FlowGroupRateSettings = ({ groups = [], settings, canEdit = false, onSaveSettings }) => {
  const [saveError, setSaveError] = useState(false);
  const selectMode = (group, mode) => {
    if (!canEdit) return;
    const groupExchangeRateModes = { ...settings.groupExchangeRateModes };
    if (mode) Object.defineProperty(groupExchangeRateModes, group, {
      value: mode, enumerable: true, configurable: true, writable: true,
    });
    else delete groupExchangeRateModes[group];
    setSaveError(!onSaveSettings({ ...settings, groupExchangeRateModes }));
  };
  return (
    <SheetSection data-testid="flow-group-rate-settings">
      <span>Власний режим діє на всю групу та її підгрупи.</span>
      {groups.length === 0 && <DialogText>Груп ще немає.</DialogText>}
      {groups.map(group => (
        <React.Fragment key={group}>
          <span>{formatGroupTitle(group)}</span>
          <Select
            aria-label={'Курс групи ' + group}
            value={Object.prototype.hasOwnProperty.call(settings.groupExchangeRateModes, group)
              ? settings.groupExchangeRateModes[group] : ''}
            disabled={!canEdit}
            onChange={event => selectMode(group, event.target.value)}
          >
            <option value="">Загальний</option>
            {FLOW_EXCHANGE_RATE_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </Select>
        </React.Fragment>
      ))}
      {saveError && <DialogText role="alert">Не вдалося зберегти налаштування на пристрої.</DialogText>}
    </SheetSection>
  );
};

const emptyTerm = () => ({ kind: 'group', ref: '', sign: 1 });

export const FlowFormulaSettings = ({
  settings, knownGroups = [], totalsByPath = {}, canEdit = false, onSaveSettings, createFormulaId,
}) => {
  const { formulas } = settings;
  const [draft, setDraft] = useState(null);
  const [overlapAccepted, setOverlapAccepted] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [saveError, setSaveError] = useState(false);
  const results = evaluateFlowFormulas({ formulas, knownGroups, totalsByPath });
  const paths = [...new Set([...knownGroups, ...Object.keys(totalsByPath)])];
  const groupOptions = [...new Set(paths.flatMap(path => [path.split('/')[0], path]))].filter(Boolean);
  const validation = draft && validateFlowFormulaDraft({ draft, formulas, knownGroups, totalsByPath });
  const edit = value => {
    setDraft(value);
    setOverlapAccepted(false);
    setDeletingId('');
    setSaveError(false);
  };
  const startNewFormula = () => {
    const id = createFormulaId();
    if (formulas.some(formula => formula.id === id)) {
      setSaveError(true);
      return;
    }
    edit({ id, name: '', terms: [emptyTerm()], showOnMain: false });
  };
  const changeDraft = patch => {
    setDraft(current => ({ ...current, ...patch }));
    setOverlapAccepted(false);
  };
  const changeTerm = (index, patch) => {
    changeDraft({ terms: draft.terms.map((term, position) => position === index ? { ...term, ...patch } : term) });
  };
  const save = () => {
    if (!canEdit || !validation || validation.error || (validation.overlaps.length && !overlapAccepted)) return;
    const next = formulas.some(formula => formula.id === draft.id)
      ? formulas.map(formula => formula.id === draft.id ? validation.formula : formula)
      : [...formulas, validation.formula];
    if (onSaveSettings({ ...settings, formulas: next })) edit(null);
    else setSaveError(true);
  };
  const remove = id => {
    if (!canEdit || id !== deletingId) return;
    if (onSaveSettings({ ...settings, formulas: formulas.filter(formula => formula.id !== id) })) {
      setDeletingId('');
      setSaveError(false);
    } else setSaveError(true);
  };
  const dependents = deletingId ? findFlowFormulaDependents(formulas, deletingId) : [];
  return (
    <SheetSection data-testid="flow-formula-settings">
      {formulas.length === 0 && <DialogText>Формул ще немає.</DialogText>}
      {formulas.map(formula => (
        <SheetSection key={formula.id}>
          <strong>{formula.name}</strong>
          <DialogText>
            <FlowFormulaResult result={results.find(result => result.id === formula.id)} />
            {formula.showOnMain && <span>На головному екрані</span>}
          </DialogText>
          {canEdit && !draft && (
            <InlineRow>
              <GhostBtn type="button" onClick={() => edit(formula)}>Редагувати</GhostBtn>
              <GhostBtn type="button" $danger onClick={() => setDeletingId(formula.id)}>Видалити</GhostBtn>
            </InlineRow>
          )}
          {deletingId === formula.id && canEdit && (
            <DialogText>
              <span>Видалити формулу «{formula.name}»?</span>
              {dependents.length > 0 && <span>Залежні формули втратять джерело: {dependents.map(item => item.name).join(', ')}.</span>}
              <InlineRow>
                <GhostBtn type="button" onClick={() => setDeletingId('')}>Скасувати</GhostBtn>
                <GhostBtn type="button" $danger onClick={() => remove(formula.id)}>Підтвердити видалення</GhostBtn>
              </InlineRow>
            </DialogText>
          )}
        </SheetSection>
      ))}
      {canEdit && !draft && (
        <PrimaryBtn type="button" onClick={startNewFormula}>Додати формулу</PrimaryBtn>
      )}
      {canEdit && draft && (
        <SheetSection>
          <TextInput
            aria-label="Назва формули"
            placeholder="Назва формули"
            value={draft.name}
            onChange={event => changeDraft({ name: event.target.value })}
          />
          {draft.terms.map((term, index) => {
            const choices = term.kind === 'group'
              ? groupOptions.map(path => ({ value: path, label: formatGroupTitle(path) }))
              : formulas.filter(formula => formula.id !== draft.id).map(formula => ({ value: formula.id, label: formula.name }));
            return (
              <SheetSection key={index}>
                <span>Операнд {index + 1}</span>
                <InlineRow>
                  <Select aria-label={'Знак ' + (index + 1)} style={{ width: 'auto' }} value={term.sign}
                    onChange={event => changeTerm(index, { sign: Number(event.target.value) })}>
                    <option value={1}>+</option>
                    <option value={-1}>−</option>
                  </Select>
                  <Select aria-label={'Тип операнда ' + (index + 1)} style={{ width: 'auto' }} value={term.kind}
                    onChange={event => changeTerm(index, { kind: event.target.value, ref: '' })}>
                    <option value="group">Група</option>
                    <option value="formula">Формула</option>
                  </Select>
                  <GhostBtn type="button" disabled={draft.terms.length === 1} onClick={() => changeDraft({
                    terms: draft.terms.filter((_, position) => position !== index),
                  })}>Прибрати</GhostBtn>
                </InlineRow>
                <Select aria-label={'Джерело ' + (index + 1)} value={term.ref}
                  onChange={event => changeTerm(index, { ref: event.target.value })}>
                  <option value="">Оберіть джерело</option>
                  {term.ref && !choices.some(choice => choice.value === term.ref) && (
                    <option value={term.ref}>Недоступне: {term.ref}</option>
                  )}
                  {choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
                </Select>
              </SheetSection>
            );
          })}
          <GhostBtn type="button" onClick={() => changeDraft({ terms: [...draft.terms, emptyTerm()] })}>Додати операнд</GhostBtn>
          <label>
            <input type="checkbox" checked={draft.showOnMain} onChange={event => changeDraft({ showOnMain: event.target.checked })} />
            {' '}Показувати на головному екрані
          </label>
          {validation && !validation.error && <DialogText><FlowFormulaResult result={validation} /></DialogText>}
          {validation?.error && <DialogText role="alert">{ERRORS[validation.error] || 'Некоректна формула.'}</DialogText>}
          {validation?.overlaps.length > 0 && (
            <label>
              <input type="checkbox" checked={overlapAccepted} onChange={event => setOverlapAccepted(event.target.checked)} />
              {' '}Я розумію, що операнди перетинаються і сума враховується повторно.
            </label>
          )}
          <InlineRow>
            <GhostBtn type="button" onClick={() => edit(null)}>Скасувати</GhostBtn>
            <PrimaryBtn type="button" disabled={!validation || Boolean(validation.error)
              || (validation.overlaps.length > 0 && !overlapAccepted)} onClick={save}>Зберегти</PrimaryBtn>
          </InlineRow>
        </SheetSection>
      )}
      {saveError && <DialogText role="alert">Не вдалося зберегти налаштування на пристрої.</DialogText>}
    </SheetSection>
  );
};

export const FlowSelectedFormulaResults = ({ formulas, results }) => {
  const selected = formulas.filter(formula => formula.showOnMain === true);
  if (!selected.length) return null;
  return (
    <DialogText data-testid="flow-selected-formula-results">
      {selected.map(formula => (
        <span key={formula.id}>
          <strong>{formula.name}: </strong><FlowFormulaResult result={results.find(result => result.id === formula.id)} />
        </span>
      ))}
    </DialogText>
  );
};

// Монтується лише всередині шторки налаштувань. Закриття скидає чернетку.
export const FlowCalculationSettings = ({ calculations, groups, knownGroups }) => {
  const [panel, setPanel] = useState('');
  const [resetError, setResetError] = useState(false);
  const { settings, status, canEdit, saveSettings, resetSettings, totalsByPath } = calculations;
  if (status === 'unavailable') return <DialogText role="alert">Сховище налаштувань недоступне.</DialogText>;
  if (status === 'invalid') return (
    <SheetSection>
      <DialogText role="alert">Не вдалося прочитати курси груп і формули на цьому пристрої.</DialogText>
      {canEdit && (panel === 'reset' ? (
        <>
          <DialogText>Видалити збережені курси груп і формули цього Flow? Платежі залишаться.</DialogText>
          <GhostBtn type="button" onClick={() => setPanel('')}>Скасувати</GhostBtn>
          <PrimaryBtn type="button" onClick={() => {
            if (resetSettings()) setPanel('');
            else setResetError(true);
          }}>Підтвердити скидання</PrimaryBtn>
          {resetError && <DialogText role="alert">Не вдалося скинути налаштування.</DialogText>}
        </>
      ) : <GhostBtn type="button" onClick={() => setPanel('reset')}>Скинути налаштування розрахунків</GhostBtn>)}
    </SheetSection>
  );
  const shared = { settings, canEdit, onSaveSettings: saveSettings };
  const toggle = name => setPanel(current => current === name ? '' : name);
  return (
    <>
      <SheetRow type="button" aria-expanded={panel === 'rates'} onClick={() => toggle('rates')}>Курси груп</SheetRow>
      {panel === 'rates' && <FlowGroupRateSettings {...shared} groups={groups} />}
      <SheetRow type="button" aria-expanded={panel === 'formulas'} onClick={() => toggle('formulas')}>Формули</SheetRow>
      {panel === 'formulas' && (
        <FlowFormulaSettings {...shared} knownGroups={knownGroups} totalsByPath={totalsByPath}
          createFormulaId={() => window.crypto.randomUUID()} />
      )}
    </>
  );
};
