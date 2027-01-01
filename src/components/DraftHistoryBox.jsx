import styled from 'styled-components';
import { formPanelCss } from './formPanelStyles';

// Згорнутий журнал під полями форми адміна: «Історія змін чернетки» й «Рішення».
export const DraftHistoryBox = styled.details`
  ${formPanelCss}
  font-size: 13px;

  summary { padding: 10px 0; cursor: pointer; font-size: 15px; font-weight: 700; }
`;

export const DraftHistoryRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  padding: 6px 0;
  border-top: 1px solid var(--km-border);
  overflow-wrap: anywhere;

  span:first-child { color: var(--km-muted); font-size: 12px; }
`;

export const DraftHistoryNote = styled.p`
  margin: 8px 0 0;
  color: var(--km-muted);
`;
