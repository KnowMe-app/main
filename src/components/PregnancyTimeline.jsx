import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fetchPregnancyHistory, savePregnancyHistory } from './config';
import {
  SYNTHETIC_PREGNANCY_HISTORY,
  buildTimelineRows,
  isPregnancyHistoryEmpty,
  normalizePregnancyHistory,
  pregnancyHistoryToEditorText,
  summarizePregnancyHistory,
  validatePregnancyHistoryInput,
} from '../utils/pregnancyHistory';

/**
 * Вертикальна лінія історії вагітностей (вкладка з верхнього блоку картки).
 *
 * Читається згори вниз, від найдавнішого: кожен цикл (власна вагітність чи
 * програма) — відрізок лінії. Тонкий пунктир — підготовка й невдалі спроби,
 * суцільна кольорова лінія — вагітність, кінець — ❤ пологи або ✕ втрата.
 * Довга перерва між циклами — окремий рядок з роками. Колір ніколи не єдиний
 * носій змісту: кожна позначка має значок і підпис.
 */

const COLORS = {
  text: '#1f2937',
  body: '#374151',
  muted: '#6b7280',
  rail: '#cbd5e1',
  pregnant: '#c2185b',
  ongoing: '#6a1b9a',
  success: '#2e7d32',
  fail: '#c62828',
  loss: '#424242',
  warn: '#b26a00',
  verify: '#8a4b00',
  verifyBg: '#fff6e0',
};

const KIND_LABELS = {
  own: 'Власна вагітність',
  surrogacy: 'Програма СМ',
  donation: 'Донорство',
  other: 'Цикл',
};

const TRANSFER_OUTCOME_LABELS = {
  pregnancy: 'прижився',
  negative: 'не прижився',
  biochemical: 'біохімічна',
  ectopic: 'позаматкова',
  miscarriage: 'викидень',
  cancelled: 'скасовано',
  unknown: 'результат невідомий',
};

const LOSS_LABELS = {
  biochemical: 'біохімічна',
  miscarriage: 'викидень',
  missed: 'завмерла',
  ectopic: 'позаматкова',
  termination: 'переривання',
  stillbirth: 'мертвонародження',
};

const Heart = ({ color, outline = false }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2.1 0 3.5 1.1 4.4 2.5.9-1.4 2.3-2.5 4.4-2.5 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z"
      fill={outline ? '#fff' : color}
      stroke={color}
      strokeWidth="1.8"
    />
  </svg>
);

const Glyph = ({ children, color, background = '#fff', border = color }) => (
  <span
    aria-hidden="true"
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: 18,
      height: 18,
      borderRadius: '50%',
      border: `1.6px solid ${border}`,
      background,
      color,
      fontSize: 11,
      fontWeight: 700,
      lineHeight: 1,
    }}
  >
    {children}
  </span>
);

const markerFor = event => {
  switch (event.type) {
    case 'transfer':
      if (event.outcome === 'pregnancy') return <Glyph color="#fff" background={COLORS.success} border={COLORS.success}>✓</Glyph>;
      if (event.outcome === 'cancelled') return <Glyph color={COLORS.muted}>⊘</Glyph>;
      if (event.outcome === 'unknown' || !event.outcome) return <Glyph color={COLORS.muted}>?</Glyph>;
      return <Glyph color={COLORS.fail}>✕</Glyph>;
    case 'delivery':
      return event.outcome === 'neonatalDeath'
        ? <Heart color={COLORS.loss} outline />
        : <Heart color={COLORS.pregnant} />;
    case 'loss':
      return <Glyph color="#fff" background={COLORS.loss} border={COLORS.loss}>✕</Glyph>;
    case 'complication':
      return event.outcome === 'none'
        ? <Glyph color={COLORS.success}>–</Glyph>
        : <Glyph color={COLORS.warn}>!</Glyph>;
    case 'program':
    case 'stimulation':
      return <Glyph color={COLORS.muted}>▸</Glyph>;
    default:
      return (
        <span
          aria-hidden="true"
          style={{ width: 8, height: 8, borderRadius: '50%', background: event.phase === 'pregnant' ? COLORS.pregnant : COLORS.rail }}
        />
      );
  }
};

const TYPE_LABELS = {
  transfer: 'Перенос',
  pregnancy: 'Вагітність',
  complication: 'Ускладнення',
  loss: 'Втрата',
  delivery: 'Пологи',
  program: 'Програма',
  stimulation: 'Стимуляція',
  note: '',
};

// Колір назви події повторює колір її значка: невдалий перенос чи втрата не
// повинні читатися так само, як вдала вагітність і пологи (рішення власниці
// 18.12.2026 — «виглядає як десятки пологів»).
const TRANSFER_FAIL_OUTCOMES = new Set(['negative', 'biochemical', 'ectopic', 'miscarriage']);
const eventTone = event => {
  if (event.type === 'transfer') {
    if (event.outcome === 'pregnancy') return COLORS.success;
    if (event.outcome === 'cancelled') return COLORS.muted;
    if (TRANSFER_FAIL_OUTCOMES.has(event.outcome)) return COLORS.fail;
    return null;
  }
  if (event.type === 'loss') return COLORS.loss;
  if (event.type === 'delivery') return event.outcome === 'neonatalDeath' ? COLORS.loss : COLORS.pregnant;
  return null;
};

const describeEvent = event => {
  const parts = [];
  if (event.type === 'transfer') {
    const outcome = TRANSFER_OUTCOME_LABELS[event.outcome] || '';
    parts.push(`Перенос${event.embryos ? ` · ${event.embryos} ембр.` : ''}${outcome ? ` — ${outcome}` : ''}`);
  } else if (event.type === 'loss') {
    parts.push(`Втрата${LOSS_LABELS[event.kind] ? ` — ${LOSS_LABELS[event.kind]}` : ''}`);
  } else if (event.type === 'delivery') {
    parts.push(event.outcome === 'neonatalDeath' ? 'Пологи — дитина не вижила' : 'Пологи');
  } else if (event.type === 'complication' && event.outcome === 'none') {
    parts.push('Без ускладнень');
  } else if (TYPE_LABELS[event.type]) {
    parts.push(TYPE_LABELS[event.type]);
  }
  const details = [
    event.weeks ? `${event.weeks} тиж.` : '',
    event.weight ? `${event.weight} г` : '',
  ].filter(Boolean).join(', ');
  return { title: parts.join(''), details, label: event.label, tone: eventTone(event) };
};

const CYCLE_LINE = {
  birth: COLORS.pregnant,
  loss: COLORS.loss,
  ongoingPregnant: COLORS.ongoing,
  ongoing: COLORS.ongoing,
  unknown: COLORS.pregnant,
  noPregnancy: COLORS.rail,
  donation: COLORS.rail,
};

const railStyle = (phase, color) => (phase === 'pregnant'
  ? { borderLeft: `3px solid ${color}` }
  : { borderLeft: `2px dashed ${COLORS.rail}` });

// Відрізок лінії під подією веде до наступної: після вдалого переносу —
// суцільна, після старту програми, невдачі чи втрати — пунктир.
const EventRow = ({ event, nextEvent, color }) => {
  const { title, details, label, tone } = describeEvent(event);
  const linePhase = nextEvent ? event.phaseAfter : 'none';
  return (
    <li style={{ display: 'flex', gap: 10, position: 'relative', minHeight: 34 }} data-event-type={event.type}>
      <div style={{ width: 20, flex: '0 0 20px', position: 'relative', display: 'flex', justifyContent: 'center' }}>
        {linePhase !== 'none' && (
          <span
            aria-hidden="true"
            style={{ position: 'absolute', top: 20, bottom: -2, left: 9, ...railStyle(linePhase, color) }}
          />
        )}
        <span style={{ position: 'relative', zIndex: 1, display: 'inline-flex', alignItems: 'center', height: 20, marginTop: 0 }}>
          {markerFor(event)}
        </span>
      </div>
      <div style={{ paddingBottom: 12, minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 14, lineHeight: '20px', color: COLORS.text }}>
          {event.at && (
            <span style={{ color: COLORS.body, fontVariantNumeric: 'tabular-nums', marginRight: 8 }}>{event.at.text}</span>
          )}
          {title && <strong style={{ fontWeight: 600, color: tone || COLORS.text }}>{title}</strong>}
          {details && <span style={{ color: COLORS.muted, whiteSpace: 'nowrap' }}>{title ? ' · ' : ''}{details}</span>}
          {event.certainty === 'verify' && (
            <>{' '}<span style={{ color: COLORS.verify, marginLeft: 2, fontSize: 12.5 }} title="Дані суперечливі — перевірити">перевірити</span></>
          )}
        </div>
        {label && <div style={{ fontSize: 13.5, lineHeight: '20px', color: COLORS.body, marginTop: 2, overflowWrap: 'anywhere' }}>{label}</div>}
      </div>
    </li>
  );
};

// Короткий підсумок згорнутого циклу: чим він закінчився — словом, не лише
// кольором лінії.
const CYCLE_OUTCOME_LABELS = {
  birth: 'пологи',
  loss: 'втрата',
  ongoingPregnant: 'вагітність триває',
  ongoing: 'триває',
  unknown: 'вагітність',
  noPregnancy: 'без вагітності',
  donation: 'донорство',
};

const CYCLE_OUTCOME_TONE = {
  birth: COLORS.pregnant,
  loss: COLORS.loss,
  ongoingPregnant: COLORS.ongoing,
  ongoing: COLORS.ongoing,
  unknown: COLORS.pregnant,
  noPregnancy: COLORS.fail,
  donation: COLORS.muted,
};

// Значок результату перед назвою циклу: пологи, втрата чи «без вагітності»
// видно ще до розгортання, а не лише словом у сірому підсумку.
const cycleMarker = (cycle) => {
  const neonatalDeath = cycle.outcome === 'loss'
    && cycle.events.some(event => event.type === 'delivery' && event.outcome === 'neonatalDeath');
  switch (cycle.outcome) {
    case 'birth':
      return <Heart color={COLORS.pregnant} />;
    case 'loss':
      return neonatalDeath
        ? <Heart color={COLORS.loss} outline />
        : <Glyph color="#fff" background={COLORS.loss} border={COLORS.loss}>✕</Glyph>;
    case 'noPregnancy':
      return <Glyph color={COLORS.fail}>✕</Glyph>;
    case 'donation':
      return <Glyph color={COLORS.muted}>▸</Glyph>;
    case 'ongoing':
    case 'ongoingPregnant':
      return <span style={{ width: 10, height: 10, margin: '0 3px', borderRadius: '50%', background: COLORS.ongoing }} />;
    default:
      return <span style={{ width: 10, height: 10, margin: '0 3px', borderRadius: '50%', background: COLORS.pregnant }} />;
  }
};

const cycleRangeText = cycle => {
  if (!cycle.from) return '';
  const from = cycle.from.text;
  const to = cycle.to && cycle.to.sortKey !== cycle.from.sortKey ? cycle.to.text : '';
  return to ? `${from} – ${to}` : from;
};

// Кожен цикл згортається до одного рядка-заголовка: довга історія (кілька
// програм з десятком подій) інакше не гортається. Заголовок — кнопка з
// `aria-expanded`, підсумок (дати й результат) видно й у згорнутому.
const CycleBlock = ({ cycle, expanded, onToggle }) => {
  const color = CYCLE_LINE[cycle.outcome] || COLORS.rail;
  const meta = [cycle.clinic, cycle.agency, cycle.country].filter(Boolean).join(' · ');
  const range = cycleRangeText(cycle);
  const bodyId = `pregnancy-cycle-body-${cycle.key}`;
  return (
    <section
      data-cycle-kind={cycle.kind}
      data-cycle-outcome={cycle.outcome}
      data-cycle-expanded={expanded ? 'true' : 'false'}
      data-testid={`pregnancy-cycle-${cycle.outcome}`}
      style={{ marginBottom: 6, paddingTop: 10, borderTop: '1px solid #eef0f3' }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={bodyId}
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 10,
          width: '100%',
          margin: '0 0 4px',
          padding: '2px 0',
          border: 0,
          background: 'transparent',
          textAlign: 'left',
          font: 'inherit',
          cursor: 'pointer',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 20,
            flex: '0 0 20px',
            textAlign: 'center',
            fontSize: 11,
            color: COLORS.muted,
            transform: expanded ? 'rotate(90deg)' : 'none',
            transition: 'transform 0.15s',
          }}
        >
          ▶
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0, flex: 1 }}>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            {!cycle.title.toLowerCase().includes(KIND_LABELS[cycle.kind].toLowerCase()) && (
              <span style={{ fontSize: 11, letterSpacing: 0.3, textTransform: 'uppercase', color }}>
                {KIND_LABELS[cycle.kind]}
              </span>
            )}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 16, lineHeight: '22px', fontWeight: 600, color: COLORS.text }}>
              <span aria-hidden="true" style={{ display: 'inline-flex', alignSelf: 'center' }}>{cycleMarker(cycle)}</span>
              {cycle.title || KIND_LABELS[cycle.kind]}
            </span>
            {meta && <span style={{ fontSize: 13, color: COLORS.muted }}>{meta}</span>}
            {cycle.status === 'ongoing' && (
              <span style={{ fontSize: 12, color: COLORS.ongoing, fontWeight: 600 }}>зараз</span>
            )}
            {cycle.certainty === 'verify' && (
              <span style={{ fontSize: 12, color: COLORS.verify }}>перевірити</span>
            )}
          </span>
          {!expanded && (
            <span data-cycle-collapsed-summary style={{ fontSize: 13, color: COLORS.body, fontVariantNumeric: 'tabular-nums' }}>
              {range && `${range} · `}
              <span style={{ color: CYCLE_OUTCOME_TONE[cycle.outcome] || COLORS.body, fontWeight: 600 }}>
                {cycle.outcome === 'loss' && cycle.events.some(event => event.type === 'delivery' && event.outcome === 'neonatalDeath')
                  ? 'дитина не вижила'
                  : CYCLE_OUTCOME_LABELS[cycle.outcome]}
              </span>
              {` · ${cycle.events.length} ${plural(cycle.events.length, 'подія', 'події', 'подій')}`}
            </span>
          )}
        </span>
      </button>
      {expanded && (
        <div id={bodyId}>
          {cycle.note && <div style={{ fontSize: 13.5, lineHeight: '20px', color: COLORS.body, margin: '0 0 10px 30px', paddingLeft: 10, borderLeft: `2px solid ${COLORS.rail}` }}>{cycle.note}</div>}
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {cycle.events.map((event, index) => (
              <EventRow key={event.key} event={event} nextEvent={cycle.events[index + 1]} color={color} />
            ))}
          </ol>
        </div>
      )}
    </section>
  );
};

const PauseRow = ({ row }) => (
  <div
    data-timeline-pause
    style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '2px 0 10px', color: COLORS.muted, fontSize: 12 }}
  >
    <span aria-hidden="true" style={{ width: 20, textAlign: 'center', letterSpacing: -1 }}>⋮</span>
    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
      {row.fromYear} – {row.toYear} · пауза {row.years} р.
    </span>
  </div>
);

// 1 втрата, 2 втрати, 5 втрат — підпис узгоджується з числом.
export const plural = (count, one, few, many) => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

const SummaryChip = ({ icon, value, label }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, color: COLORS.text, whiteSpace: 'nowrap' }}>
    {icon}
    <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</strong>
    <span style={{ color: COLORS.muted }}>{label}</span>
  </span>
);

const Summary = ({ summary }) => {
  const chips = [
    summary.surrogacyBirths > 0 && (
      <SummaryChip key="sb" icon={<Heart color={COLORS.pregnant} />} value={summary.surrogacyBirths} label={`${plural(summary.surrogacyBirths, 'пологи', 'пологи', 'пологів')} у програмах`} />
    ),
    summary.ownBirths > 0 && (
      <SummaryChip key="ob" icon={<Heart color={COLORS.pregnant} outline />} value={summary.ownBirths} label="власні" />
    ),
    summary.transfers > 0 && (
      <SummaryChip
        key="tr"
        icon={<Glyph color="#fff" background={COLORS.success} border={COLORS.success}>✓</Glyph>}
        value={`${summary.successfulTransfers}/${summary.transfers}`}
        label="переносів вдалих"
      />
    ),
    summary.failedTransfers > 0 && (
      <SummaryChip key="ft" icon={<Glyph color={COLORS.fail}>✕</Glyph>} value={summary.failedTransfers} label="не прижилось" />
    ),
    summary.cancelledTransfers > 0 && (
      <SummaryChip key="ct" icon={<Glyph color={COLORS.muted}>⊘</Glyph>} value={summary.cancelledTransfers} label="скасовано" />
    ),
    summary.losses > 0 && (
      <SummaryChip key="ls" icon={<Glyph color="#fff" background={COLORS.loss} border={COLORS.loss}>✕</Glyph>} value={summary.losses} label={plural(summary.losses, 'втрата', 'втрати', 'втрат')} />
    ),
    summary.complications > 0 && (
      <SummaryChip key="cp" icon={<Glyph color={COLORS.warn}>!</Glyph>} value={summary.complications} label={plural(summary.complications, 'ускладнення', 'ускладнення', 'ускладнень')} />
    ),
  ].filter(Boolean);
  if (!chips.length) return null;
  return (
    <div data-timeline-summary style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', margin: '0 0 12px' }}>
      {chips}
    </div>
  );
};

// Відкритий за замовчуванням лише поточний цикл: решта згорнуті до рядка,
// щоб довгу історію було зручно гортати.
const defaultExpanded = normalized => new Set(
  [...normalized.cycles, ...normalized.undated]
    .filter(cycle => cycle.status === 'ongoing')
    .map(cycle => cycle.key),
);

const linkButtonStyle = {
  border: 0,
  background: 'transparent',
  padding: 0,
  font: 'inherit',
  fontSize: 12.5,
  color: COLORS.muted,
  textDecoration: 'underline',
  cursor: 'pointer',
};

export const PregnancyTimelineView = ({ history, isExample = false }) => {
  const normalized = useMemo(() => normalizePregnancyHistory(history), [history]);
  const summary = useMemo(() => summarizePregnancyHistory(normalized), [normalized]);
  const rows = useMemo(() => buildTimelineRows(normalized), [normalized]);
  const allKeys = useMemo(
    () => [...normalized.cycles, ...normalized.undated].map(cycle => cycle.key),
    [normalized],
  );
  const [expanded, setExpanded] = useState(() => defaultExpanded(normalized));
  useEffect(() => { setExpanded(defaultExpanded(normalized)); }, [normalized]);

  const toggle = key => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const allExpanded = allKeys.length > 0 && allKeys.every(key => expanded.has(key));
  const renderCycle = cycle => (
    <CycleBlock key={cycle.key} cycle={cycle} expanded={expanded.has(cycle.key)} onToggle={() => toggle(cycle.key)} />
  );

  return (
    <div data-pregnancy-timeline>
      {isExample && (
        <div style={{ fontSize: 12, color: COLORS.verify, background: COLORS.verifyBg, padding: '4px 8px', borderRadius: 6, marginBottom: 10 }}>
          Приклад на синтетичних даних — не ця людина.
        </div>
      )}
      <Summary summary={summary} />
      {allKeys.length > 1 && (
        <div style={{ margin: '-4px 0 8px' }}>
          <button
            type="button"
            style={linkButtonStyle}
            onClick={() => setExpanded(allExpanded ? new Set() : new Set(allKeys))}
          >
            {allExpanded ? 'Згорнути всі' : 'Розгорнути всі'}
          </button>
        </div>
      )}
      {rows.map(row => (row.type === 'pause'
        ? <PauseRow key={row.key} row={row} />
        : renderCycle(row.cycle)))}
      {normalized.undated.length > 0 && (
        <>
          <div style={{ fontSize: 12, color: COLORS.muted, margin: '8px 0 4px' }}>Без дати</div>
          {normalized.undated.map(renderCycle)}
        </>
      )}
      {normalized.verify.length > 0 && (
        <details style={{ marginTop: 8, fontSize: 12.5, color: COLORS.text }}>
          <summary style={{ cursor: 'pointer', color: COLORS.verify }}>
            Перевірити ({normalized.verify.length})
          </summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: COLORS.muted }}>
            {normalized.verify.map(text => <li key={text} style={{ marginBottom: 3 }}>{text}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
};

// Власна біла поверхня, а не кольоровий градієнт картки: дрібний текст і
// значки лінії на градієнті не читаються.
const panelStyle = {
  background: '#fff',
  borderRadius: 10,
  padding: '12px 12px 10px',
  margin: '0 0 8px',
  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.12)',
  boxSizing: 'border-box',
  width: '100%',
};

const smallButtonStyle = {
  border: `1px solid ${COLORS.rail}`,
  background: '#fff',
  borderRadius: 6,
  padding: '4px 10px',
  fontSize: 13,
  color: COLORS.text,
  cursor: 'pointer',
};

const EDITOR_PLACEHOLDER = `{
  "source": "нотатки адміна й інспектора",
  "cycles": {
    "c01": {
      "kind": "surrogacy",
      "title": "Програма 1",
      "events": {
        "e01": { "type": "transfer", "at": "2024-09", "outcome": "pregnancy", "embryos": 1 },
        "e02": { "type": "delivery", "at": "2025-06-05", "weeks": "39", "weight": "3400" }
      }
    }
  },
  "verify": { "v01": "Що перевірити" }
}`;

const MessageList = ({ items, color, testId }) => (
  <ul data-testid={testId} style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color, overflowWrap: 'anywhere' }}>
    {items.map(item => <li key={item} style={{ marginBottom: 2 }}>{item}</li>)}
  </ul>
);

// Файл історії — текст JSON; більший за це — точно не історія однієї картки
// (і не варто тримати його в полі вводу).
export const PREGNANCY_HISTORY_FILE_MAX_BYTES = 1024 * 1024;

/** Текст вибраного файлу; FileReader, бо `File.text()` є не в усіх браузерах. */
const readFileText = file => new Promise((resolve, reject) => {
  if (file.size > PREGNANCY_HISTORY_FILE_MAX_BYTES) {
    reject(new Error('too-large'));
    return;
  }
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(reader.error || new Error('read-failed'));
  reader.readAsText(file);
});

const fileErrorMessage = (file, error) => (error && error.message === 'too-large'
  ? `Файл «${file.name}» більший за 1 МБ — це не схоже на історію однієї картки.`
  : `Не вдалося прочитати файл «${file.name}».`);

/**
 * «Вставити файл»: кнопка відкриває вибір файлу (.json/.txt), текст іде в поле
 * редактора — нічого не записується, доки не натиснуто «Зберегти».
 */
const FileButton = ({ onLoaded, disabled = false }) => {
  const inputRef = useRef(null);
  const handleChange = event => {
    const file = event.target.files && event.target.files[0];
    // Скидаємо вибір, щоб той самий файл (виправлений) можна було вибрати знову.
    event.target.value = '';
    if (!file) return;
    readFileText(file)
      .then(text => onLoaded({ text, fileName: file.name, error: '' }))
      .catch(error => onLoaded({ text: null, fileName: file.name, error: fileErrorMessage(file, error) }));
  };
  return (
    <>
      <button type="button" onClick={() => inputRef.current && inputRef.current.click()} disabled={disabled} style={smallButtonStyle}>
        Вставити файл
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        onChange={handleChange}
        data-testid="pregnancy-history-file"
        aria-label="Файл історії вагітностей (JSON)"
        style={{ display: 'none' }}
      />
    </>
  );
};

/**
 * Вставка історії цілим JSON-обʼєктом (лише в адмінській панелі). Перевірка й
 * попередній перегляд — одразу під час введення, тими ж вимогами, що правила
 * бази; запис — лише кнопкою, і замінює попередню історію цілком.
 */
const HistoryEditor = ({ initialText, initialFile = null, onCancel, onSave }) => {
  const [text, setText] = useState(initialText);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [file, setFile] = useState(initialFile);
  const handleFile = loaded => {
    setFile(loaded);
    if (loaded.text !== null) setText(loaded.text);
  };
  const check = useMemo(() => (text.trim() ? validatePregnancyHistoryInput(text) : null), [text]);
  const canSave = Boolean(check && check.value) && !saving;

  const handleSave = async () => {
    const fresh = validatePregnancyHistoryInput(text);
    if (!fresh.value) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSave(fresh.value);
    } catch (error) {
      console.error('Unable to save pregnancy history', error);
      setSaveError('Не вдалося зберегти: база відхилила запис або немає доступу.');
      setSaving(false);
    }
  };

  return (
    <div data-testid="pregnancy-history-editor">
      <label htmlFor="pregnancy-history-json" style={{ display: 'block', fontSize: 12.5, color: COLORS.muted, marginBottom: 4 }}>
        JSON історії — замінює збережену цілком. Формат: utils/pregnancyHistory.js.
      </label>
      <textarea
        id="pregnancy-history-json"
        value={text}
        onChange={event => setText(event.target.value)}
        // Під час запису поле лише для читання: успіх закриває редактор, і
        // правки, внесені після натискання «Зберегти», інакше тихо зникли б.
        readOnly={saving}
        aria-busy={saving}
        placeholder={EDITOR_PLACEHOLDER}
        spellCheck={false}
        rows={12}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 12,
          lineHeight: 1.4,
          padding: 8,
          border: `1px solid ${check && check.errors.length ? COLORS.fail : COLORS.rail}`,
          borderRadius: 6,
          resize: 'vertical',
        }}
      />
      {check && check.errors.length > 0 && <MessageList items={check.errors} color={COLORS.fail} testId="pregnancy-history-errors" />}
      {check && check.warnings.length > 0 && <MessageList items={check.warnings} color={COLORS.verify} testId="pregnancy-history-warnings" />}
      {file && (
        <div data-testid="pregnancy-history-file-status" style={{ fontSize: 12.5, color: file.error ? COLORS.fail : COLORS.muted, marginTop: 6, overflowWrap: 'anywhere' }}>
          {file.error || `Вставлено з файлу «${file.fileName}».`}
        </div>
      )}
      {saveError && <div style={{ fontSize: 12.5, color: COLORS.fail, marginTop: 6 }}>{saveError}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0 10px' }}>
        <button
          type="button"
          onClick={handleSave}
          disabled={!canSave}
          style={{
            ...smallButtonStyle,
            background: canSave ? COLORS.ongoing : '#f3f4f6',
            borderColor: canSave ? COLORS.ongoing : COLORS.rail,
            color: canSave ? '#fff' : COLORS.muted,
            cursor: canSave ? 'pointer' : 'default',
          }}
        >
          {saving ? 'Збереження…' : 'Зберегти'}
        </button>
        <FileButton onLoaded={handleFile} disabled={saving} />
        <button type="button" onClick={onCancel} disabled={saving} style={smallButtonStyle}>Скасувати</button>
      </div>
      {check && check.value && (
        <>
          <div style={{ fontSize: 12, color: COLORS.muted, margin: '0 0 6px' }}>Попередній перегляд</div>
          <PregnancyTimelineView history={check.value} />
        </>
      )}
    </div>
  );
};

const PregnancyTimeline = ({ cardId, loadHistory = fetchPregnancyHistory, saveHistory = savePregnancyHistory }) => {
  const [state, setState] = useState({ status: 'loading', history: null });
  const [showExample, setShowExample] = useState(false);
  // `null` — редактор закритий; `{ file }` — відкритий (file — вставлений файл).
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', history: null });
    setShowExample(false);
    setEditing(null);
    Promise.resolve(loadHistory(cardId))
      .then(history => { if (!cancelled) setState({ status: 'ready', history }); })
      .catch(error => {
        if (cancelled) return;
        console.error('Unable to load pregnancy history', error);
        setState({ status: 'error', history: null });
      });
    return () => { cancelled = true; };
  }, [cardId, loadHistory]);

  const heading = (
    <div style={{ fontSize: 15, fontWeight: 600, color: COLORS.text, marginBottom: 10 }}>Історія вагітностей</div>
  );

  if (state.status === 'loading') {
    return <div data-pregnancy-timeline-state="loading" data-testid="pregnancy-timeline-loading" style={panelStyle}>{heading}<div style={{ fontSize: 13, color: COLORS.muted }}>Завантаження…</div></div>;
  }
  if (state.status === 'error') {
    return (
      <div data-pregnancy-timeline-state="error" data-testid="pregnancy-timeline-error" style={panelStyle}>
        {heading}
        <div style={{ fontSize: 13, color: COLORS.fail }}>Не вдалося завантажити історію.</div>
      </div>
    );
  }
  const hasHistory = state.history && !isPregnancyHistoryEmpty(normalizePregnancyHistory(state.history));

  if (editing) {
    return (
      <div data-pregnancy-timeline-state="editing" data-testid="pregnancy-timeline-editing" style={panelStyle}>
        {heading}
        <HistoryEditor
          initialText={editing.file && editing.file.text !== null
            ? editing.file.text
            : (hasHistory ? pregnancyHistoryToEditorText(state.history) : '')}
          initialFile={editing.file}
          onCancel={() => setEditing(null)}
          onSave={async value => {
            await saveHistory(cardId, value);
            setState({ status: 'ready', history: value });
            setShowExample(false);
            setEditing(null);
          }}
        />
      </div>
    );
  }

  const editButtons = (
    <>
      <button type="button" onClick={() => setEditing({ file: null })} style={smallButtonStyle}>
        {hasHistory ? 'Редагувати JSON' : 'Вставити JSON'}
      </button>
      <FileButton onLoaded={file => setEditing({ file })} />
    </>
  );

  if (hasHistory) {
    return (
      <div data-pregnancy-timeline-state="ready" data-testid="pregnancy-timeline-ready" style={panelStyle}>
        {heading}
        <PregnancyTimelineView history={state.history} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{editButtons}</div>
      </div>
    );
  }
  return (
    <div data-pregnancy-timeline-state="empty" data-testid="pregnancy-timeline-empty" style={panelStyle}>
      {heading}
      <div style={{ fontSize: 13, color: COLORS.muted, marginBottom: 8 }}>
        Історії ще немає. Її складають з нотаток адміна й інспектора.
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: showExample ? 10 : 0 }}>
        {editButtons}
        <button
          type="button"
          onClick={() => setShowExample(prev => !prev)}
          aria-pressed={showExample}
          style={smallButtonStyle}
        >
          {showExample ? 'Сховати приклад' : 'Показати приклад'}
        </button>
      </div>
      {showExample && <PregnancyTimelineView history={SYNTHETIC_PREGNANCY_HISTORY} isExample />}
    </div>
  );
};

export default PregnancyTimeline;
