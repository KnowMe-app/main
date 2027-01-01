import styled, { css, keyframes } from 'styled-components';
import { getCurrentValue } from '../getCurrentValue';
import { getRoleColor } from '../matchingRoleColors';

const width = 200;
const height = 500;

export const layout = {
  window: {
    width,
    height,
  },
};
export let resize;
if (height > 1200) {
  resize = 1.6;
} else if (height > 840 && width > 410) {
  resize = 1.1;
} // Galaxy note 20
else if (height > 830 && width > 410) {
  resize = 0.78;
} // UserPhone, 0.85 завеликі літери на профайл скрін
else if (height > 780 && width > 390) {
  resize = 0.85;
} // Pixel 4 + Xiaomi Redmi Note 8(791*392) 0.95 не гарно
else if (height > 725 && width > 359) {
  resize = 0.85;
} // S21
else if (width <= 390) {
  resize = 0.8;
} // вузький телефон
else if (height < 600) {
  resize = 0.8;
} // середній розмір
else {
  resize = 1;
} // звичайний розмір


export const deviceWidth = width;
export const deviceHeight = height;

export const statusBarHeight = 10;

export const padding = {
  min: 8,
  horizontal: 10,
};

export const color = {
  accent: '#FF6C00',
  accent2: '#FFA500',
  accent3: '#805300',
  accent4: '#F5B901', // як лого
  accent5: '#FF8C00', // коишній темний градієнт
  accent6: 'orange',
  oppositeAccent: '#F6F6F6',
  oppositeAccent2: '#8B4513',
  gray: '#E8E8E8',
  gray2: '#c2bebe',
  gray3: 'gray',
  gray4: '#b3b3b3',
  // black: '#212121',
  black: 'rgba(33, 33, 33, 0.8)',
  blue: '#1B4371',
  red: '#FF2800',
  white: '#FFFFFF',
  ///
  brown: '#A68B70',
  brown2: '#593F26',
  brown3: '#9B4B1A',
  yellow: '#F6C813',
  orange: '#EC9804',
  //

  iconActive: '#212121',
  iconInactive: '#353535',
  reactionLike: '#FF4D6D',
  reactionLikeBg: 'rgba(255, 77, 109, 0.2)',
  reactionDislike: '#FF5A5F',
  reactionDislikeBg: 'rgba(255, 90, 95, 0.2)',
  reactionIdleBorder: 'rgba(255, 255, 255, 0.45)',
  reactionIdleIcon: 'rgba(255, 255, 255, 0.78)',

  paleAccent: `#FF6C0055`,
  paleAccent2: '#FFA50030',
  paleAccent5: '#FF8C0055',
  paleYellow: `#F6C81355`,
};

export const fontSize = {
  biggest: 28 * resize,
  bigger: 24 * resize,
  big: 20 * resize,
  regular: 16 * resize,
  small: 14 * resize,
  smallest: 12 * resize,
  smallest2: 10 * resize,
};

export const input = {
  // width: width - width / 10,
  width: '100%',
  // height: 40*resize,
  minHeight: 48,
  marginHorizontal: 16,
  paddingHorizontal: padding.horizontal,
  borderWidth: 1,
  borderRadius: 8,
  borderColor: color.gray,
  backgroundColor: color.oppositeAccent,
  color: color.black,
  fontSize: fontSize.small,
};

export const containerCenter = {
  flex: 1,
  justifyContent: 'center',
  alignItems: 'center',
};

export const shadow = {
  textShadowOffset: { width: 0.5, height: 0.5 },
  textShadowRadius: 1,
};

export const horizontalLine = {
  borderBottomWidth: 1,
  borderBottomColor: color.gray4,
};

export const horizontalLineTop = {
  borderTopWidth: 1,
  borderColor: color.gray4,
};

export const btn = {
  textAlign: 'center',
  justifyContent: 'center',
  alignItems: 'center',
  borderRadius: 20,
};

export const languageBtn = {
  top: -(deviceHeight * 0.2 - statusBarHeight + 20),
  right: padding.horizontal,
  // alignSelf: 'flex-end',
  position: 'absolute',
};

export const languageBtnLeft = {
  // top: -4,
  right: -4,
  alignSelf: 'flex-start',
};

export const languageBtnProfileScreen = {
  top: 16,
  // top: statusBarHeight+16,
  // left: 16,
  // position: 'absolute',
};

export const row = {
  big: '40%',
  regular: '30%',
  small: '20%',
};

export const svgBtn = {
  width: 48,
  height: 48,
  alignItems: 'center',
  justifyContent: 'center',
};
export const btnText = {
  fontSize: fontSize.regular,
  color: color.oppositeAccent,
  textAlign: 'center',
};

export const rowWrap = {
  flexDirection: 'row',
  flexWrap: 'wrap',
};

const fadeInKey = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`;

const fadeOutKey = keyframes`
  from { opacity: 1; }
  to { opacity: 0; }
`;

export const FadeContainer = styled.div`
  &.fade-in {
    animation: ${fadeInKey} 0.3s forwards;
  }
  &.fade-out {
    animation: ${fadeOutKey} 0.3s forwards;
  }
`;

// `pp` у стрічці матчингу немає, тож її колір живе лише на картці адміна.
const ADMIN_ONLY_ROLE_COLORS = { pp: '#8e24aa' };

export const getAdminRoleColor = role => {
  const code = String(getCurrentValue(role) || '').trim().toLowerCase();
  return getRoleColor(code) || ADMIN_ONLY_ROLE_COLORS[code] || '';
};

/**
 * Поверхня картки адміна: світла, зі смужкою кольору ролі зліва — та сама
 * мова, що в рядку стрічки матчингу. Доти тлом був градієнт, і картка без
 * відомої йому ролі (зокрема `sm`) брала колір за місцем у списку, тобто
 * колір не означав нічого. Без ролі смужка нейтральна.
 */
export const roleCard = role => {
  const stripe = getAdminRoleColor(role) || 'var(--km-border)';
  return {
    position: 'relative',
    boxSizing: 'border-box',
    width: '100%',
    marginBottom: '12px',
    paddingLeft: '4px',
    overflow: 'hidden',
    color: 'var(--km-text)',
    backgroundColor: 'var(--km-card)',
    backgroundImage: `linear-gradient(${stripe}, ${stripe})`,
    backgroundSize: '4px 100%',
    backgroundRepeat: 'no-repeat',
    border: '1px solid var(--km-border)',
    borderRadius: 'var(--km-radius)',
    boxShadow: 'var(--km-shadow)',
  };
};

export const OrangeBtn = styled.button`
  padding: 0 12px;
  height: 30px;
  border: 1.5px solid #e5e5e5;
  background: #fff;
  color: #444;
  border-radius: 8px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  transition: border-color 0.15s, background 0.15s, color 0.15s, transform 0.15s;

  &:hover {
    background: #FFF3E0;
    border-color: #FF8C00;
    color: #CC5500;
  }

  &:active {
    transform: scale(0.97);
  }
`;

// Стилізація прихованого інпута
export const HiddenInput = styled.input`
  display: none;
`;

// Кастомна стилізація для лейбла
export const StyledLabel = styled.label`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 29px; /* Встановіть ширину, яка визначатиме розмір кнопки */
  height: 29px; /* Встановіть висоту, яка повинна дорівнювати ширині */
  padding: 3px; /* Видаліть внутрішні відступи */
  border: none;
  background-color: ${color.accent5};
  color: white;
  border-radius: 50px;
  cursor: pointer;
  font-size: 12px;
  flex: 0 1 auto;
  transition: background-color 0.3s ease, box-shadow 0.3s ease;
  margin-right: 10px;

  &:hover {
    background-color: ${color.accent}; /* Колір кнопки при наведенні */
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1); /* Тінь при наведенні */
  }

  &:active {
    transform: scale(0.98); /* Легкий ефект при натисканні */
  }
`;

const factPill = css`
  display: inline-flex;
  justify-content: center;
  align-items: center;
  padding: 1px 7px;
  border: none;
  border-radius: 6px;
  background-color: var(--km-success-bg);
  color: var(--km-success-text);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 18px;
  text-align: center;
`;

export const AttentionDiv = styled.div`
  ${factPill}
`;

export const AttentionButton = styled.button`
  ${factPill}
  font-family: inherit;
  cursor: pointer;
`;

export const CardMenuBtn = styled.button`
  border: none;
  background-color: ${color.accent5};
  color: white;
  border-radius: 5px;
  cursor: pointer;
  font-size: 12px;
  flex: 0 1 auto;
  transition: background-color 0.3s ease, box-shadow 0.3s ease;
  padding: 3px 6px;
  position: absolute;
  top: 73px;
  right: 10px;
  z-index: 999;

  &:hover {
    background-color: ${color.accent}; /* Колір кнопки при наведенні */
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1); /* Тінь при наведенні */
  }

  &:active {
    transform: scale(0.98); /* Легкий ефект при натисканні */
  }
`;

// Поле картки адміна: дата дзвінка й циклу, роль, джерело контакту.
export const CardInput = styled.input`
  box-sizing: border-box;
  height: 30px;
  min-width: 0;
  padding: 0 8px;
  border: 1px solid var(--km-border);
  border-radius: 8px;
  outline: none;
  background-color: var(--km-card);
  color: var(--km-text);
  font-size: 13px;
  font-variant-numeric: tabular-nums;

  &::placeholder {
    color: var(--km-muted);
    opacity: 1;
  }

  &:focus {
    border-color: var(--km-accent);
    box-shadow: 0 0 0 3px var(--km-accent-ring);
  }
`;

// Вибір в один дотик усередині картки («3д», «T», «IgF»): підпис без рамки,
// межу тримає спільна доріжка.
export const CardChoiceButton = styled.button`
  height: 30px;
  min-width: 27px;
  padding: 0 4px;
  border: none;
  border-radius: 8px;
  background: ${({ $active }) => ($active ? 'var(--km-fill)' : 'none')};
  color: ${({ $active, $quiet }) => ($quiet && !$active ? 'var(--km-muted)' : 'var(--km-text)')};
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    color: var(--km-accent);
  }

  &:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--km-accent-ring);
  }
`;

export const uiTokens = {
  colors: {
    pageBg: 'var(--km-bg)',
    cardBg: 'var(--km-card)',
    textPrimary: 'var(--km-text)',
    textSecondary: 'var(--km-muted)',
    border: 'var(--km-border)',
    borderFocus: 'var(--km-accent)',
    accent: 'var(--km-accent)',
    danger: 'var(--km-danger)',
    mutedBg: 'color-mix(in srgb, var(--km-text) 6%, var(--km-card))',
  },
  radius: {
    sm: '8px',
    md: '12px',
    lg: '14px',
    xl: '18px',
  },
  spacing: {
    xs: '6px',
    sm: '10px',
    md: '14px',
    lg: '18px',
    xl: '24px',
  },
  shadow: {
    card: '0 12px 30px rgba(15, 23, 42, 0.08)',
    focus: '0 0 0 3px rgba(47, 109, 246, 0.16)',
  },
  typography: {
    fontSizeSm: '12px',
    fontSizeMd: '14px',
    fontSizeLg: '16px',
  },
};
