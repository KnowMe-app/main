import React from 'react';
import { createPortal } from 'react-dom';
import { findValueSources, isTelegramUrl } from 'utils/noteSources';

const overlayStyle = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(0, 0, 0, 0.55)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 2147482990,
  padding: '16px',
};

const cardStyle = {
  width: 'min(92vw, 560px)',
  maxHeight: '80vh',
  display: 'flex',
  flexDirection: 'column',
  boxSizing: 'border-box',
  background: 'var(--km-card)',
  color: 'var(--km-text)',
  borderRadius: '12px',
  padding: '14px',
  boxShadow: '0 18px 40px rgba(0, 0, 0, 0.35)',
  fontSize: '14px',
  lineHeight: 1.45,
};

const listStyle = { overflowY: 'auto', marginTop: '8px', minHeight: 0 };
const rowStyle = { padding: '10px 0', borderTop: '1px solid var(--km-border)', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' };
const metaStyle = { fontSize: '12px', opacity: 0.75 };
const linkStyle = { display: 'inline-block', padding: '8px 0', color: 'var(--km-accent)', fontWeight: 600 };
const closeStyle = {
  alignSelf: 'flex-end',
  marginTop: '10px',
  minHeight: '40px',
  padding: '7px 16px',
  border: 'none',
  borderRadius: '8px',
  background: 'var(--km-border)',
  color: 'var(--km-text)',
  fontSize: '14px',
  fontWeight: 600,
  cursor: 'pointer',
};

/** `[{ fieldName, value }]` → рядки-джерела без повторів. */
const collectSources = (noteText, values) => {
  const byIndex = new Map();
  values.forEach(({ fieldName, value }) => findValueSources(noteText, fieldName, value)
    .forEach(row => { if (!byIndex.has(row.index)) byIndex.set(row.index, row); }));
  return [...byIndex.values()];
};

const ValueSourceModal = ({ sources, noteText, onClose }) => {
  React.useEffect(() => {
    const onKeyDown = event => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div style={overlayStyle} onClick={event => { event.stopPropagation(); onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Першоджерело" style={cardStyle} onClick={event => event.stopPropagation()}>
        <strong>Першоджерело</strong>
        <div style={listStyle}>
          {sources.map(row => (
            <div key={row.index} style={rowStyle}>
              {(row.date || row.label) && <div style={metaStyle}>{[row.date, row.label].filter(Boolean).join(' · ')}</div>}
              <div>{row.quote}</div>
              {row.what && <div style={metaStyle}>{row.what}</div>}
              {row.url && (
                <a href={row.url} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                  {isTelegramUrl(row.url) ? 'Відкрити в Telegram' : 'Відкрити сторінку'}
                </a>
              )}
            </div>
          ))}
          {!sources.length && (
            <div style={rowStyle}>
              <div style={metaStyle}>Окремого рядка про це значення немає. Уся нотатка бота:</div>
              <div>{noteText}</div>
            </div>
          )}
        </div>
        <button type="button" style={closeStyle} onClick={onClose}>Закрити</button>
      </div>
    </div>,
    document.body,
  );
};

/**
 * Значення, яке записав бот: натискання відкриває першоджерело. Одне
 * повідомлення Telegram — одразу його сторінку; кілька джерел чи текст —
 * вікно з цитатами. Кнопки й посилання всередині значення працюють як працювали.
 */
export const ValueSource = ({ noteText, values, style, children, ...rest }) => {
  const [sources, setSources] = React.useState(null);
  const close = React.useCallback(() => setSources(null), []);

  const open = event => {
    const control = event.target.closest?.('a, button, input, select, textarea');
    if (control && event.currentTarget.contains(control)) return;
    event.stopPropagation();
    const found = collectSources(noteText, values);
    if (found.length === 1 && isTelegramUrl(found[0].url)) {
      window.open(found[0].url, '_blank', 'noopener,noreferrer');
      return;
    }
    setSources(found);
  };

  return (
    <>
      <span
        title="Відкрити першоджерело"
        {...rest}
        style={{ ...style, cursor: 'pointer' }}
        role="button"
        tabIndex={0}
        data-value-source={[...new Set(values.map(item => item.fieldName))].join(',')}
        onClick={open}
        onKeyDown={event => {
          if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          open(event);
        }}
      >
        {children}
      </span>
      {sources && <ValueSourceModal sources={sources} noteText={noteText} onClose={close} />}
    </>
  );
};
