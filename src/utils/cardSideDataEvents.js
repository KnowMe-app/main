import React from 'react';

/**
 * «Дані картки поза анкетою змінились» — нотатки, відгуки, доповнення.
 *
 * Картка списку читає їх сама, раз на свій id. Порівняння ⇆ переносить їх між
 * двома картками, вже намальованими під таблицею, і без сигналу нотатка
 * лишалась на дублі, а на отримувачі не зʼявлялась до перезавантаження.
 */
const listeners = new Set();

export const notifyCardSideDataChanged = (...cardIds) => {
  listeners.forEach(listener => listener(cardIds));
};

/** Лічильник для залежностей ефекту: росте, коли дані цієї картки змінились. */
export const useCardSideDataVersion = cardId => {
  const [version, setVersion] = React.useState(0);
  React.useEffect(() => {
    if (!cardId) return undefined;
    const listener = cardIds => { if (cardIds.includes(cardId)) setVersion(previous => previous + 1); };
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, [cardId]);
  return version;
};
