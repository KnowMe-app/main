// Спільний вигляд картки адміна (`TopBlock` і поля в ньому).
//
// Картка — світла поверхня з токенами `--km-*`, а не градієнт: колір на ній
// щось означає. Роль тримають смужка зліва й плашка, небезпечну дію —
// червоний значок, факт, на який треба зважити (незаміжня, резус, КР), —
// мʼяка плашка. Решта — звичайний текст і тихі кнопки без заливки.

export const quietIconButtonStyle = {
  position: 'static',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '32px',
  height: '32px',
  minHeight: '32px',
  flex: '0 0 32px',
  margin: 0,
  padding: 0,
  border: 'none',
  borderRadius: '9px',
  background: 'transparent',
  boxShadow: 'none',
  color: 'var(--km-text)',
  lineHeight: 1,
  cursor: 'pointer',
};

// Увімкнений перемикач (графік, історія вагітностей): та сама кнопка з заливкою.
export const quietIconButtonActiveStyle = {
  background: 'var(--km-accent-light)',
  color: 'var(--km-accent-text)',
};

const FACT_TONES = {
  orange: { backgroundColor: 'var(--km-accent-light)', color: 'var(--km-accent-text)' },
  yellow: { backgroundColor: 'var(--km-tone-yellow-bg)', color: 'var(--km-tone-yellow-text)' },
  green: { backgroundColor: 'var(--km-success-bg)', color: 'var(--km-success-text)' },
  blue: { backgroundColor: 'var(--km-tone-blue-bg)', color: 'var(--km-tone-blue-text)' },
  pink: { backgroundColor: 'var(--km-tone-pink-bg)', color: 'var(--km-tone-pink-text)' },
};

export const factTone = tone => FACT_TONES[tone];
