// A value-level view of what editors proposed for a draft, grouped by the
// field each proposal touches. The review UI renders every proposal inside the
// questionnaire, right under the field that owns it, instead of in a separate
// list far away from the data it changes - so this module turns the two
// backend shapes (pending overlays and the change journal) into one flat row
// per value, ordered oldest first.

import { getOverlayListReviewValues, getOverlayReviewFields, sortOverlaysByAppliedOrder } from './multiAccountEdits';

const hasKey = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);

const toValues = value => (Array.isArray(value) ? value : [value])
  .map(item => String(item ?? '').trim())
  .filter(Boolean);

const uniq = values => Array.from(new Set(values));

const buildArrayChange = (added, removed) => (added.length || removed.length
  ? {
    ...(added.length ? { added } : {}),
    ...(removed.length ? { removed } : {}),
  }
  : null);

// One row per value inside a single overlay/journal change:
//   { from: 'Ім'я6', to: 'Ім'я7' } -> заміна Ім'я7 (було Ім'я6)
//   { from: 'Київ', to: '' }       -> пропозиція видалити Київ
//   { added: [a, b], removed: [c] } -> два додані значення і одне видалене
export const buildChangeValueRows = change => {
  if (!change || typeof change !== 'object' || change.discarded) return [];

  if (hasKey(change, 'to') || hasKey(change, 'from')) {
    const [nextValue] = toValues(change.to);
    const [previousValue] = toValues(change.from);
    if (nextValue) return [{ kind: 'replaced', value: nextValue, previousValue: previousValue || '' }];
    if (previousValue) return [{ kind: 'removed', value: previousValue, previousValue: '' }];
    return [];
  }

  const list = getOverlayListReviewValues({ ...change, added: change.added ?? change.add });
  const added = uniq(toValues(list.added));
  const removed = uniq(toValues(list.removed));
  const operationKind = !list.pairs.length && added.length && removed.length ? 'replaced' : null;

  return [
    ...list.pairs.map(replacement => ({
      kind: 'replaced',
      value: String(replacement.to ?? '').trim(),
      previousValue: String(replacement.from ?? '').trim(),
      replacement,
    })),
    ...added.map(value => ({
      kind: operationKind || 'added', sourceKind: 'added', value, previousValue: '',
    })),
    ...removed.filter(value => !added.includes(value))
      .map(value => ({
        kind: operationKind || 'removed', sourceKind: 'removed', value, previousValue: '',
      })),
  ];
};

// Pending proposals per field. Overlays are replayed oldest first, so the rows
// of a field read as a timeline: the last one is the newest proposal.
export const buildPendingFieldEdits = (overlaysByEditor = {}) => sortOverlaysByAppliedOrder(overlaysByEditor)
  .reduce((result, overlay) => {
    Object.entries(getOverlayReviewFields(overlay.expectedCurrent ?? overlay)).forEach(([fieldName, change]) => {
      buildChangeValueRows(change).forEach(row => {
        if (!result[fieldName]) result[fieldName] = [];
        const replacementKey = row.replacement ? `::${JSON.stringify(row.replacement)}` : '';
        result[fieldName].push({
          key: `${overlay.editorUserId}::${fieldName}::${row.kind}::${row.value}${replacementKey}`,
          fieldName,
          change,
          editorUserId: overlay.editorUserId,
          updatedAt: Number(overlay.updatedAt) || 0,
          ...row,
        });
      });
    });
    return result;
  }, {});

// Already processed versions per field, oldest first. Repeats of the same
// value are dropped: a field that was re-saved unchanged has one version, not
// one per save.
export const buildFieldVersionHistory = (entries = []) => {
  const versionsByValue = {};

  return [...entries]
    .sort((a, b) => Number(a.at || 0) - Number(b.at || 0))
    .reduce((result, entry) => {
      const fieldName = entry?.fieldName;
      if (!fieldName) return result;

      buildChangeValueRows(entry.change).forEach((row, index) => {
        const normalizedValue = String(row.value ?? '').trim();
        if (!versionsByValue[fieldName]) versionsByValue[fieldName] = new Map();
        // Addition/removal are implementation details of applying an overlay.
        // The timeline is value-based: keep the first chronological occurrence
        // and do not turn a later operation on that value into another version.
        // Keep the later transitions on that row, though: revisiting A after
        // A -> B -> A must not lose the backend entries that complete the chain.
        if (!normalizedValue) return;
        const versionKey = row.replacement ? JSON.stringify(row.replacement) : normalizedValue;
        const transition = {
          backendEntryId: entry.backendEntryId || entry.entryId || '',
          historySource: entry.historySource || 'overlay',
          previousValue: row.previousValue,
          kind: row.kind,
          at: Number(entry.at) || 0,
          ...(row.replacement && { replacement: row.replacement }),
        };
        const existing = versionsByValue[fieldName].get(versionKey);
        if (existing) {
          existing.transitions.push(transition);
          existing.currentKind = row.kind;
          return;
        }

        if (!result[fieldName]) result[fieldName] = [];
        const version = {
          key: `${entry.entryId || `${fieldName}-${entry.at}`}-${index}`,
          fieldName,
          at: Number(entry.at) || 0,
          action: entry.action || 'edit',
          revision: entry.revision,
          editorUserId: entry.editorUserId || entry.actorUid || entry.createdBy || '',
          backendEntryId: entry.backendEntryId || entry.entryId || '',
          historySource: entry.historySource || 'overlay',
          transitions: [transition],
          ...row,
          currentKind: row.kind,
        };
        versionsByValue[fieldName].set(versionKey, version);
        result[fieldName].push(version);
      });

      return result;
    }, {});
};

// Versions the field already shows - as its current value or as a pending
// proposal - are not history, they are the present. Hiding them keeps the
// timeline to what was actually superseded.
export const dropVersionsPresentIn = (versionRows = [], values = []) => {
  const present = new Set(values.map(value => String(value ?? '').trim()).filter(Boolean));
  return versionRows.filter(row => !present.has(row.value));
};

// The journal entries whose value is still on the card. They are not
// superseded, but the reviewer still needs to see who entered the current
// value and when - otherwise a draft whose edits were all additions shows
// "Історія правок (3)" above an empty timeline.
export const pickVersionsPresentIn = (versionRows = [], values = []) => {
  const present = new Set(values.map(value => String(value ?? '').trim()).filter(Boolean));
  return versionRows.filter(row => present.has(row.value));
};

// Splits an editor's change into the part being settled now (one value) and
// the part that stays pending. Accepting one of three added phone numbers must
// not silently drop the other two.
export const splitOverlayChangeValue = (change, row) => {
  if (!change || typeof change !== 'object' || !row) return { settled: null, remaining: null };

  if (hasKey(change, 'to') || hasKey(change, 'from')) {
    return { settled: { from: change.from ?? '', to: change.to ?? '' }, remaining: null };
  }

  const added = uniq(toValues(change.added ?? change.add));
  const removed = uniq(toValues(change.removed));

  // A combined array operation is presented as a replacement, but settling
  // one row must still preserve whether that value came from its removed side.
  if (row.sourceKind === 'removed' || (removed.includes(row.value) && !added.includes(row.value))) {
    return {
      settled: { removed: [row.value] },
      remaining: buildArrayChange(added, removed.filter(value => value !== row.value)),
    };
  }

  return {
    settled: { added: [row.value] },
    remaining: buildArrayChange(added.filter(value => value !== row.value), removed),
  };
};

// Accepting a corrected value: the admin fixed the format in place, so what
// lands on the card is what they typed, not what the editor proposed.
export const withEditedValue = (settled, row, editedValue) => {
  const value = String(editedValue ?? '').trim();
  if (!settled || !value || value === row?.value) return settled;

  if (hasKey(settled, 'to')) return { from: settled.from ?? '', to: value };
  if (settled.added) return { added: [value] };

  return settled;
};

// "Видалити" on a proposal means the value must not be on the card at all -
// neither the proposed one nor the one it was about to replace.
export const buildRemovalChange = row => ({
  removed: uniq([row?.value, row?.previousValue].map(value => String(value ?? '').trim()).filter(Boolean)),
});
