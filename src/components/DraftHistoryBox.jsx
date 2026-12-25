import styled from 'styled-components';

// Згорнутий журнал над формою адміна: «Історія змін чернетки» й «Рішення».
export const DraftHistoryBox = styled.details`
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid var(--km-border);
  border-radius: 10px;
  background: var(--km-card);
  color: var(--km-text);
  font-size: 13px;

  summary { cursor: pointer; font-weight: 700; }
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
