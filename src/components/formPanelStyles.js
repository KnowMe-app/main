import { css } from 'styled-components';

// Розділ форми адміна (`ProfileForm`): блоки полів, «Додати поле», журнали й
// «Усі дані картки в базі». Форма живе всередині відкритої картки, тож розділ —
// не окрема картка, а її продовження: лінія зверху, ті самі поля, що в `TopBlock`.
export const formPanelCss = css`
  padding: 6px 12px;
  border-top: 1px solid var(--km-border);
  color: var(--km-text);
`;
