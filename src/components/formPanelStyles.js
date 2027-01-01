import { css } from 'styled-components';

// Картка розділу у формі адміна (`ProfileForm`): блоки полів, «Додати поле»,
// журнали й «Усі дані картки в базі» — одна поверхня, та сама, що в `TopBlock`.
export const formPanelCss = css`
  padding: 6px 14px;
  border: 1px solid var(--km-border);
  border-radius: var(--km-radius);
  background: var(--km-card);
  color: var(--km-text);
`;
