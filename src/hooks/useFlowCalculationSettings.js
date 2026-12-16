// Підключення окремих налаштувань розрахунків до React.
// Ще не монтується на /flow: спочатку потрібен живий baseline.
import { useEffect, useMemo, useState } from 'react';
import {
  clearFlowCalculationSettings,
  normalizeFlowCalculationSettings,
  readFlowCalculationSettings,
  writeFlowCalculationSettings,
} from 'utils/flowCalculationSettings';

const deviceStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const useFlowCalculationSettings = (ownerId, {
  canEdit = false,
  storage = deviceStorage(),
} = {}) => {
  const initial = useMemo(() => ({
    ownerId,
    storage,
    ...readFlowCalculationSettings(storage, ownerId),
  }), [ownerId, storage]);
  const [snapshot, setSnapshot] = useState(initial);
  useEffect(() => setSnapshot(initial), [initial]);
  // Навіть до ефекту після перемикання власника показуємо лише його дані.
  const visible = snapshot.ownerId === ownerId && snapshot.storage === storage ? snapshot : initial;
  const saveSettings = value => {
    if (!canEdit || !['ok', 'empty'].includes(visible.status)) return false;
    const settings = normalizeFlowCalculationSettings(value);
    if (!settings || !writeFlowCalculationSettings(storage, ownerId, settings)) return false;
    setSnapshot({ ownerId, storage, status: 'ok', settings });
    return true;
  };

  // Лише після окремого підтвердження користувачем; не при помилці читання.
  const resetSettings = () => {
    if (!canEdit || !clearFlowCalculationSettings(storage, ownerId)) return false;
    setSnapshot({ ownerId, storage, ...readFlowCalculationSettings(storage, ownerId) });
    return true;
  };

  return { settings: visible.settings, status: visible.status, saveSettings, resetSettings };
};
