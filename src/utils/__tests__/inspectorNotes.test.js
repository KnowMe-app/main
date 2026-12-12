import { inspectorNotePath, planInspectorNoteTransfer } from '../inspectorNotes';

const SRC = '-P8bEL6LOgZucCK8iP8C';
const DST = 'AA2980';

describe('inspectorNotes', () => {
  it('лежить під карткою, а не під власником у multiData/comments', () => {
    expect(inspectorNotePath(DST)).toBe('multiData/inspectorNotes/AA2980');
  });

  it('переносить нотатку на порожню картку з датою і знімає з дубля', () => {
    const { patch, moved } = planInspectorNoteTransfer({
      sourceCardId: SRC, targetCardId: DST, source: { text: 'аналіз', updatedAt: 10 }, target: null,
    });
    expect(moved).toBe(true);
    expect(patch).toEqual({
      [inspectorNotePath(DST)]: { text: 'аналіз', updatedAt: 10 },
      [inspectorNotePath(SRC)]: null,
    });
  });

  it('зливає з нотаткою отримувача, бере новішу дату', () => {
    const { patch } = planInspectorNoteTransfer({
      sourceCardId: SRC, targetCardId: DST, source: { text: 'стара', updatedAt: 10 }, target: { text: 'нова', updatedAt: 20 },
    });
    expect(patch[inspectorNotePath(DST)]).toEqual({ text: 'нова\n\nстара', updatedAt: 20 });
    expect(patch[inspectorNotePath(SRC)]).toBeNull();
  });

  it('не дублює текст, що вже є, але знімає з дубля', () => {
    const { patch, moved } = planInspectorNoteTransfer({
      sourceCardId: SRC, targetCardId: DST, source: { text: 'те саме', updatedAt: 10 }, target: { text: 'те саме', updatedAt: 20 },
    });
    expect(moved).toBe(false);
    expect(patch).toEqual({ [inspectorNotePath(SRC)]: null });
  });

  it('нічого не планує без нотатки чи для тієї самої картки', () => {
    expect(planInspectorNoteTransfer({ sourceCardId: SRC, targetCardId: DST, source: null, target: null }).patch).toEqual({});
    expect(planInspectorNoteTransfer({ sourceCardId: SRC, targetCardId: SRC, source: { text: 'x' } }).patch).toEqual({});
  });
});
