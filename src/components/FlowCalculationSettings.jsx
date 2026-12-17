import { nanoid } from '@reduxjs/toolkit';
import React, { useState } from 'react';
import { FLOW_EXCHANGE_RATE_OPTIONS, formatGroupTitle } from 'utils/flowEntries';
import { formatFlowMoney, formatFlowRateLine } from 'utils/flowView';
import { evaluateFlowFormulas, flowTermOp, parseFlowFormulaNumber } from 'utils/flowCompositeFormulas';
import {
  FLOW_FORMULA_ROWS_RATE_LABEL, FLOW_FORMULA_ROWS_RATE_MODE, findFlowFormulaDependents, validateFlowFormulaDraft,
} from 'utils/flowCalculationSettings';
import {
  DialogText, FormulaBadge, FormulaCard, FormulaExpression, FormulaHead, FormulaNumberRow, FormulaPercentBtn,
  FormulaRateNote, FormulaResultBox, FormulaStep, FormulaStepHead, FormulaToggle, FormulaValue, GhostBtn, InlineRow,
  MainFormulaItem, MainFormulaList, MiniBtn, PrimaryBtn, SegmentBtn, Segmented, Select, SheetRow, SheetSection,
  SummaryLine, SummaryNote, TextInput,
} from './FlowManager.styled';

const ERRORS = {
  'invalid-definition': 'Вкажіть назву та заповніть кожен крок.',
  'missing-group': 'Групу або підгрупу не знайдено.',
  'missing-formula': 'Формулу не знайдено.',
  'cycle': 'Формула посилається сама на себе прямо або через інші формули.',
  'duplicate-formula-id': 'Повторний ідентифікатор формули.',
  'invalid-term': 'Некоректний крок формули.',
  'empty-formula': 'Додайте хоча б один крок.',
  'division-by-zero': 'Ділення на нуль.',
  'unavailable': 'Сума однієї з груп недоступна.',
};

const OP_LABELS = { '+': '+', '-': '−', '*': '×', '/': '÷' };
const OP_TITLES = { '+': 'Додати', '-': 'Відняти', '*': 'Помножити', '/': 'Поділити' };
const FIRST_OPS = ['+', '-'];
const ALL_OPS = ['+', '-', '*', '/'];

const rateModeLabel = mode => (mode === FLOW_FORMULA_ROWS_RATE_MODE ? FLOW_FORMULA_ROWS_RATE_LABEL.toLowerCase()
  : FLOW_EXCHANGE_RATE_OPTIONS.find(option => option.value === mode)?.label || mode);

const formatNumberTerm = term => {
  const number = parseFlowFormulaNumber(term.value);
  if (number === null) return '?';
  return formatFlowMoney(number) + (term.percent ? '%' : '');
};

const describeTerm = (term, formulas) => {
  if (term.kind === 'number') return formatNumberTerm(term);
  if (!term.ref) return '?';
  if (term.kind === 'group') return formatGroupTitle(term.ref);
  return formulas.find(formula => formula.id === term.ref)?.name || 'відсутня формула';
};

// «Доходи − Витрати × 10%»: вираз читається так само, як рахується.
export const FlowFormulaExpression = ({ terms = [], formulas = [] }) => (
  <FormulaExpression data-testid="flow-formula-expression">
    {terms.map((term, index) => {
      const op = flowTermOp(term);
      const prefix = index === 0 ? (op === '-' ? '− ' : '') : ` ${OP_LABELS[op] || '?'} `;
      return (
        <React.Fragment key={index}>
          {prefix}<b>{describeTerm(term, formulas)}</b>
        </React.Fragment>
      );
    })}
  </FormulaExpression>
);

const EQUIVALENT_SIGNS = { usd: '$', eur: '€' };
// Валюти — ті, що обрано для міток Flow; «без міток» лишає обидві, як було.
const equivalentText = (totals, currencies = ['usd', 'eur'], rates = null) => {
  if (!totals) return '';
  const list = currencies.length ? currencies : ['usd', 'eur'];
  const part = currency => (Number.isFinite(totals[currency])
    ? formatFlowMoney(totals[currency]) + ' ' + EQUIVALENT_SIGNS[currency] : '— ' + EQUIVALENT_SIGNS[currency]);
  if (!list.some(currency => Number.isFinite(totals[currency]))) {
    if (rates?.mode !== FLOW_FORMULA_ROWS_RATE_MODE) return 'курс на сьогодні недоступний';
    return rates.linear ? 'немає курсу для одного з рядків' : '$ і € за курсом рядків для цієї формули не рахуються';
  }
  return '≈ ' + list.map(part).join(' · ');
};

const RATE_SOURCES_SHORT = { formula: 'формули', group: 'груп', global: 'загальний' };
const rateText = rates => {
  if (!rates) return '';
  if (rates.mode === FLOW_FORMULA_ROWS_RATE_MODE) {
    if (!rates.linear) return 'За курсом рядків рахуються лише + і − груп і формул (× і ÷ — на число).';
    const fmt = value => (value ? formatFlowMoney(value) : '—');
    return 'Середній курс рядків · $\u00a0' + fmt(rates.usd) + ' · €\u00a0' + fmt(rates.eur);
  }
  const fmt = value => (value ? formatFlowMoney(value) : '—');
  const mode = rates.manualUsd ? 'ручний $' : rateModeLabel(rates.mode);
  return 'Курс сьогодні: ' + mode + ' (' + RATE_SOURCES_SHORT[rates.source] + ') · $\u00a0' + fmt(rates.usd)
    + ' · €\u00a0' + fmt(rates.eur);
};

const resultError = result => ERRORS[result?.error] || 'Розрахунок недоступний.';

export const FlowFormulaResult = ({ result, large = false, showRate = false }) => {
  if (!result) return null;
  if (result.error) return <DialogText role="status">{resultError(result)}</DialogText>;
  const uah = result.totals?.uah ?? result.uah;
  return (
    <>
      <FormulaValue $large={large} $negative={uah < 0}>
        <b>{formatFlowMoney(uah)} грн</b>
        <span>{equivalentText(result.totals, undefined, result.rates)}</span>
      </FormulaValue>
      {showRate && result.rates && <FormulaRateNote>{rateText(result.rates)}</FormulaRateNote>}
    </>
  );
};

// Курс групи й, за потреби, окремо підгрупи («Надходження › PTTotal»):
// підгрупа без свого вибору бере курс своєї групи.
export const FlowGroupRateSettings = ({
  groups = [], subgroupsByGroup = {}, settings, canEdit = false, onSaveSettings,
}) => {
  const [saveError, setSaveError] = useState(false);
  const selectMode = (path, mode) => {
    if (!canEdit) return;
    const groupExchangeRateModes = { ...settings.groupExchangeRateModes };
    if (mode) Object.defineProperty(groupExchangeRateModes, path, {
      value: mode, enumerable: true, configurable: true, writable: true,
    });
    else delete groupExchangeRateModes[path];
    setSaveError(!onSaveSettings({ ...settings, groupExchangeRateModes }));
  };
  const ownMode = path => (Object.prototype.hasOwnProperty.call(settings.groupExchangeRateModes, path)
    ? settings.groupExchangeRateModes[path] : '');
  const modeSelect = (path, inheritLabel) => (
    <Select
      aria-label={'Курс групи ' + path}
      value={ownMode(path)}
      disabled={!canEdit}
      onChange={event => selectMode(path, event.target.value)}
    >
      <option value="">{inheritLabel}</option>
      {FLOW_EXCHANGE_RATE_OPTIONS.map(option => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </Select>
  );
  return (
    <SheetSection data-testid="flow-group-rate-settings">
      <span>Режим групи діє на всі її підгрупи, якщо підгрупі не вибрано свій.</span>
      {groups.length === 0 && <DialogText>Груп ще немає.</DialogText>}
      {groups.map(group => {
        const groupMode = ownMode(group);
        const groupLabel = groupMode ? rateModeLabel(groupMode) : 'загальний';
        return (
          <React.Fragment key={group}>
            <span>{formatGroupTitle(group)}</span>
            {modeSelect(group, 'Загальний')}
            {(subgroupsByGroup[group] || []).map(subgroup => {
              const path = group + '/' + subgroup;
              return (
                <React.Fragment key={path}>
                  <span>{formatGroupTitle(group)} › {subgroup}</span>
                  {modeSelect(path, 'Як у групі (' + groupLabel + ')')}
                </React.Fragment>
              );
            })}
          </React.Fragment>
        );
      })}
      {saveError && <DialogText role="alert">Не вдалося зберегти налаштування на пристрої.</DialogText>}
    </SheetSection>
  );
};

const emptyTerm = (op = '+') => ({ kind: 'group', ref: '', op });
const sourceValue = term => (term.kind === 'number' ? 'number' : term.ref ? term.kind + ':' + term.ref : '');
const plainEvaluate = (formulas, knownGroups, totalsByPath) => evaluateFlowFormulas({ formulas, knownGroups, totalsByPath });

const FormulaStepEditor = ({ term, index, count, groupChoices, formulaChoices, onChange, onRemove }) => {
  const op = flowTermOp(term) || '+';
  const ops = index === 0 ? FIRST_OPS : ALL_OPS;
  const value = sourceValue(term);
  const known = value === 'number' || !value
    || groupChoices.some(choice => choice.value === value) || formulaChoices.some(choice => choice.value === value);
  const selectSource = next => {
    if (next === 'number') onChange({ kind: 'number', value: '', percent: false, ref: undefined });
    else if (!next) onChange({ kind: 'group', ref: '' });
    else {
      const split = next.indexOf(':');
      onChange({ kind: next.slice(0, split), ref: next.slice(split + 1), value: undefined, percent: undefined });
    }
  };
  return (
    <FormulaStep data-testid={'flow-formula-step-' + (index + 1)}>
      <FormulaStepHead>
        <Segmented $count={ops.length} role="radiogroup" aria-label={'Дія ' + (index + 1)}>
          {ops.map(item => (
            <SegmentBtn key={item} type="button" role="radio" aria-checked={op === item} $selected={op === item}
              aria-label={OP_TITLES[item]} title={OP_TITLES[item]} onClick={() => onChange({ op: item })}>
              {OP_LABELS[item]}
            </SegmentBtn>
          ))}
        </Segmented>
        <small>Крок {index + 1}</small>
        <MiniBtn type="button" $danger aria-label={'Прибрати крок ' + (index + 1)} title="Прибрати крок"
          disabled={count === 1} onClick={onRemove}>✕</MiniBtn>
      </FormulaStepHead>
      <Select aria-label={'Джерело ' + (index + 1)} value={value} onChange={event => selectSource(event.target.value)}>
        <option value="">Оберіть групу, формулу або число</option>
        {!known && <option value={value}>Недоступне: {term.ref}</option>}
        {groupChoices.length > 0 && (
          <optgroup label="Групи">
            {groupChoices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </optgroup>
        )}
        {formulaChoices.length > 0 && (
          <optgroup label="Інші формули">
            {formulaChoices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </optgroup>
        )}
        <option value="number">Число або відсоток…</option>
      </Select>
      {term.kind === 'number' && (
        <FormulaNumberRow>
          <TextInput aria-label={'Число ' + (index + 1)} inputMode="decimal" placeholder="Напр. 12 або 10"
            value={term.value ?? ''} onChange={event => onChange({ value: event.target.value })} />
          <FormulaPercentBtn type="button" aria-pressed={term.percent === true} $selected={term.percent === true}
            aria-label={'Відсоток ' + (index + 1)} title="Відсоток" onClick={() => onChange({ percent: !term.percent })}>
            %
          </FormulaPercentBtn>
        </FormulaNumberRow>
      )}
    </FormulaStep>
  );
};

export const FlowFormulaSettings = ({
  settings, knownGroups = [], totalsByPath = {}, canEdit = false, onSaveSettings, createFormulaId,
  results: savedResults, evaluate,
}) => {
  const { formulas } = settings;
  const [draft, setDraft] = useState(null);
  const [overlapAccepted, setOverlapAccepted] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [saveError, setSaveError] = useState(false);
  const run = evaluate || (list => plainEvaluate(list, knownGroups, totalsByPath));
  const results = savedResults || run(formulas);
  const paths = [...new Set([...knownGroups, ...Object.keys(totalsByPath)])];
  const groupChoices = [...new Set(paths.flatMap(path => [path.split('/')[0], path]))].filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'uk'))
    .map(path => ({ value: 'group:' + path, label: formatGroupTitle(path) }));
  const validation = draft && validateFlowFormulaDraft({ draft, formulas, knownGroups, totalsByPath });
  const preview = validation && !validation.error
    ? run([...formulas.filter(item => item.id !== draft.id), validation.formula]).find(item => item.id === draft.id)
    : validation;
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
    edit({ id, name: '', terms: [emptyTerm()], showOnMain: false, rateMode: '' });
  };
  const changeDraft = patch => {
    setDraft(current => ({ ...current, ...patch }));
    setOverlapAccepted(false);
  };
  const changeTerm = (index, patch) => {
    changeDraft({ terms: draft.terms.map((term, position) => position === index ? { ...term, ...patch } : term) });
  };
  const blocked = !validation || Boolean(validation.error) || (validation.overlaps.length > 0 && !overlapAccepted);
  const save = () => {
    if (!canEdit || blocked) return;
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

  if (canEdit && draft) {
    const formulaChoices = formulas.filter(formula => formula.id !== draft.id)
      .map(formula => ({ value: 'formula:' + formula.id, label: formula.name }));
    return (
      <SheetSection data-testid="flow-formula-settings">
        <TextInput aria-label="Назва формули" placeholder="Назва, напр. Чистий дохід" value={draft.name}
          onChange={event => changeDraft({ name: event.target.value })} />
        <span>× і ÷ рахуються раніше за + і −. «+ 10%» додає 10% від усього попереднього.</span>
        {draft.terms.map((term, index) => (
          <FormulaStepEditor key={index} term={term} index={index} count={draft.terms.length}
            groupChoices={groupChoices} formulaChoices={formulaChoices}
            onChange={patch => changeTerm(index, patch)}
            onRemove={() => changeDraft({
              terms: draft.terms.filter((_, position) => position !== index)
                .map((item, position) => (position === 0 && !FIRST_OPS.includes(flowTermOp(item)) ? { ...item, op: '+' } : item)),
            })} />
        ))}
        <GhostBtn type="button" onClick={() => changeDraft({ terms: [...draft.terms, emptyTerm()] })}>+ Додати крок</GhostBtn>
        <span>Курс для $ і €</span>
        <Select aria-label="Курс формули" value={draft.rateMode || ''} onChange={event => changeDraft({ rateMode: event.target.value })}>
          <option value="">Автоматично: курс груп або загальний (на сьогодні)</option>
          <option value={FLOW_FORMULA_ROWS_RATE_MODE}>{FLOW_FORMULA_ROWS_RATE_LABEL} (як в Excel)</option>
          {FLOW_EXCHANGE_RATE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>
        <FormulaToggle>
          <input type="checkbox" checked={draft.showOnMain} onChange={event => changeDraft({ showOnMain: event.target.checked })} />
          Показувати на головному екрані
        </FormulaToggle>
        <FormulaResultBox data-testid="flow-formula-preview">
          <FlowFormulaExpression terms={draft.terms} formulas={formulas} />
          {validation?.error
            ? <DialogText role="alert">{ERRORS[validation.error] || 'Некоректна формула.'}</DialogText>
            : <FlowFormulaResult result={preview} large showRate />}
        </FormulaResultBox>
        {validation?.overlaps.length > 0 && (
          <FormulaToggle>
            <input type="checkbox" checked={overlapAccepted} onChange={event => setOverlapAccepted(event.target.checked)} />
            Групи кроків перетинаються — суму буде враховано двічі. Я розумію.
          </FormulaToggle>
        )}
        <InlineRow>
          <GhostBtn type="button" onClick={() => edit(null)}>Скасувати</GhostBtn>
          <PrimaryBtn type="button" disabled={blocked} onClick={save}>Зберегти</PrimaryBtn>
        </InlineRow>
        {saveError && <DialogText role="alert">Не вдалося зберегти налаштування на пристрої.</DialogText>}
      </SheetSection>
    );
  }

  return (
    <SheetSection data-testid="flow-formula-settings">
      {formulas.length === 0 && (
        <DialogText>Формула рахує групи, інші формули й числа: + − × ÷ і відсотки. Результат — у гривнях, доларах і євро.</DialogText>
      )}
      {formulas.map(formula => (
        <FormulaCard key={formula.id} data-testid="flow-formula-card">
          <FormulaHead>
            <strong>{formula.name}</strong>
            {formula.showOnMain && <FormulaBadge>На головному</FormulaBadge>}
          </FormulaHead>
          <FlowFormulaExpression terms={formula.terms} formulas={formulas} />
          <FlowFormulaResult result={results.find(result => result.id === formula.id)} showRate />
          {canEdit && deletingId !== formula.id && (
            <InlineRow>
              <GhostBtn type="button" onClick={() => edit(formula)}>Змінити</GhostBtn>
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
        </FormulaCard>
      ))}
      {canEdit && <PrimaryBtn type="button" onClick={startNewFormula}>Додати формулу</PrimaryBtn>}
      {saveError && <DialogText role="alert">Не вдалося зберегти налаштування на пристрої.</DialogText>}
    </SheetSection>
  );
};

// Головний екран: рядки в мові підсумку — назва, сума в гривнях і під нею
// еквівалент за сьогоднішнім курсом. Без кнопок керування.
export const FlowSelectedFormulaResults = ({ formulas, results, currencies = [] }) => {
  const selected = formulas.filter(formula => formula.showOnMain === true);
  if (!selected.length) return null;
  // Курс, за яким пораховано еквівалент: той самий «на сьогодні», що й у ⚙.
  const rateLine = result => (result?.error || !result?.totals
    ? '' : formatFlowRateLine(result.rates, currencies.length ? currencies : ['usd', 'eur'], {
      average: result.rates?.average === true,
    }));
  return (
    <MainFormulaList data-testid="flow-selected-formula-results">
      {selected.map(formula => {
        const result = results.find(item => item.id === formula.id);
        const uah = result?.totals?.uah ?? result?.uah;
        return (
          <MainFormulaItem key={formula.id}>
            <SummaryLine $tone={!result?.error && uah < 0 ? 'danger' : undefined}>
              <span>{formula.name}</span>
              <b>{result?.error ? '—' : formatFlowMoney(uah) + ' грн'}</b>
            </SummaryLine>
            <SummaryNote>{result?.error ? resultError(result) : equivalentText(result?.totals, currencies, result?.rates)}</SummaryNote>
            {rateLine(result) && <SummaryNote data-testid="flow-formula-rate">{rateLine(result)}</SummaryNote>}
          </MainFormulaItem>
        );
      })}
    </MainFormulaList>
  );
};

// Монтується лише всередині шторки налаштувань. Закриття скидає чернетку.
export const FlowCalculationSettings = ({ calculations, groups, subgroupsByGroup, knownGroups }) => {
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
      {panel === 'rates' && <FlowGroupRateSettings {...shared} groups={groups} subgroupsByGroup={subgroupsByGroup} />}
      <SheetRow type="button" aria-expanded={panel === 'formulas'} onClick={() => toggle('formulas')}>Формули</SheetRow>
      {panel === 'formulas' && (
        <FlowFormulaSettings {...shared} knownGroups={knownGroups} totalsByPath={totalsByPath}
          results={calculations.results} evaluate={calculations.evaluateFormulas} createFormulaId={nanoid} />
      )}
    </>
  );
};
