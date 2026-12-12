import { appendComparisonText } from './comparisonValues';
import { READONLY_ADMIN_UIDS } from './accessLevel';

/**
 * Нотатки інспектора — окреме сховище, не `multiData/comments`.
 *
 * `multiData/comments/{власник}/{картка}` — особисті нотатки адмінів: кожен
 * бачить свою у полі вводу, а чужі — лише тих, кого має в
 * `multiDataAccessUserIds`. Пояснення інспектора (раннер Telegram-партій:
 * «[чернетка-аналіз …]», рядки-джерела, «перевірити») туди не вписувались:
 * блок картки показував їх лише на чернетці (автор — інспектор), а після
 * переносу на готову анкету нотатка зникала з очей, бо інспектор не був ні в
 * списку доступу, ні серед авторів пропозицій цієї картки. Тепер нотатка
 * інспектора лежить під карткою (`multiData/inspectorNotes/{cardId}`), її
 * бачать усі адміни на будь-якій картці окремим рядком, і з власною нотаткою
 * адміна вона не змішується.
 *
 * Той самий шлях пишуть `scripts/proposalIntake.cjs` (раннер) і
 * `scripts/inspectorNotesMigration.cjs` (перенос старих нотаток) — вони не
 * імпортують цей модуль, тож рядок продубльовано там явно.
 */
export const INSPECTOR_NOTES_ROOT = 'multiData/inspectorNotes';
export const INSPECTOR_NOTE_AUTHOR_UID = READONLY_ADMIN_UIDS[0];

export const inspectorNotePath = cardId => `${INSPECTOR_NOTES_ROOT}/${cardId}`;

export const inspectorNoteText = value => (typeof value?.text === 'string' ? value.text.trim() : '');

/**
 * План переносу нотатки інспектора з `sourceCardId` на `targetCardId` (дубль
 * закривають): на порожню картку — як є, з датою; на картку зі своєю
 * нотаткою — тексти зливаються (`appendComparisonText`), дата новіша. З
 * дубля нотатка знімається завжди, навіть коли текст уже є на отримувачі.
 */
export const planInspectorNoteTransfer = ({ sourceCardId, targetCardId, source, target }) => {
  const patch = {};
  if (!sourceCardId || !targetCardId || sourceCardId === targetCardId) return { patch, moved: false };
  const sourceText = inspectorNoteText(source);
  let moved = false;
  if (sourceText) {
    const targetText = inspectorNoteText(target);
    const merged = appendComparisonText(targetText, sourceText);
    if (merged !== targetText) {
      const updatedAt = Math.max(Number(source?.updatedAt) || 0, Number(target?.updatedAt) || 0) || Date.now();
      patch[inspectorNotePath(targetCardId)] = { text: merged, updatedAt };
      moved = true;
    }
  }
  if (source !== undefined && source !== null) patch[inspectorNotePath(sourceCardId)] = null;
  return { patch, moved };
};
