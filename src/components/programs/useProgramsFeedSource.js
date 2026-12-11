import { useEffect, useMemo, useState } from 'react';
import { PROGRAMS_OWNER_ROLES, hasVisibleProgramsOwnerRole, resolveCardPrograms } from '../../utils/donorPrograms';
import { ensureProgramsForCards, readCardProgramsAt, useProgramsVersion } from '../../utils/programsStore';
import { readPublishedFeedIndex } from '../../utils/publishedFeedIndex';

/**
 * Звідки вкладка «Програми» бере власників (11.12).
 *
 * Перелік опублікованих (`matchingFeedIndex`, ~15 КБ) каже про кожну
 * опубліковану картку роль і версію програм (`p` → `programsAt`), тож
 * читаються лише картки й програми тих, у кого програми є, — їх одиниці, а
 * агенцій у стрічці сотні. Картки агенцій без програм дочитуються порціями,
 * коли список до них доходить (`ownersLimit`).
 *
 * Поки перелік не перебудовано з полем `p` (старі записи його не мають, нові
 * пише тригер), версії програм у ньому немає ні в кого — тоді дочитуються
 * картки всіх організацій (агенції й клініки): лише так видно, у кого
 * програми є. Батьки без `p` не дочитуються — опублікованих батьків багато,
 * а програми в них рідкість.
 */
export const PROGRAM_ORGANISATION_ROLES = Object.freeze(['ag', 'cl']);

export const splitProgramOwnerEntries = index => {
  const owners = [];
  if (!index?.entries) return { withPrograms: [], organisations: [], hasProgramsField: false };
  index.entries.forEach((entry, id) => {
    const roles = entry.roles || [];
    if (!roles.some(role => PROGRAMS_OWNER_ROLES.includes(role))) return;
    owners.push({ id, date: entry.date, programsAt: entry.programsAt || 0, organisation: roles.some(role => PROGRAM_ORGANISATION_ROLES.includes(role)) });
  });
  owners.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const hasProgramsField = owners.some(owner => owner.programsAt > 0);
  return {
    hasProgramsField,
    withPrograms: hasProgramsField ? owners.filter(owner => owner.programsAt > 0) : owners.filter(owner => owner.organisation),
    organisations: owners.filter(owner => owner.organisation),
  };
};

export const useProgramsFeedSource = ({ enabled, hydrateCards, ownersLimit = 10, contactsById = null }) => {
  // `attempted` — ідентифікатори, які вже просили дочитати: картки, якої
  // нема (видалена, а індекс ще старий), не просимо знову по колу.
  const [state, setState] = useState({ status: 'idle', cards: {}, split: null, attempted: {} });
  const programsVersion = useProgramsVersion();

  useEffect(() => {
    if (!enabled || typeof hydrateCards !== 'function') return undefined;
    let cancelled = false;
    setState(previous => ({ ...previous, status: previous.split ? previous.status : 'loading' }));
    (async () => {
      const index = await readPublishedFeedIndex();
      if (cancelled) return;
      if (!index) {
        setState(previous => ({ ...previous, status: 'unavailable' }));
        return;
      }
      const split = splitProgramOwnerEntries(index);
      const cards = await hydrateCards(split.withPrograms.map(owner => owner.id)).catch(() => ({}));
      if (cancelled) return;
      await ensureProgramsForCards(Object.values(cards || {}));
      if (cancelled) return;
      setState(previous => ({ ...previous, status: 'ready', split, cards: { ...previous.cards, ...(cards || {}) } }));
    })();
    return () => { cancelled = true; };
  }, [enabled, hydrateCards]);

  // Агенції без програм — порціями, коли список до них доходить.
  const pendingOwnerIds = useMemo(() => {
    if (!state.split) return [];
    const programIds = new Set(state.split.withPrograms.map(owner => owner.id));
    return state.split.organisations
      .filter(owner => !programIds.has(owner.id) || !state.split.hasProgramsField)
      .slice(0, ownersLimit)
      .map(owner => owner.id)
      .filter(id => !state.cards[id] && !state.attempted[id]);
  }, [ownersLimit, state.attempted, state.cards, state.split]);

  useEffect(() => {
    if (!enabled || !pendingOwnerIds.length || typeof hydrateCards !== 'function') return undefined;
    let cancelled = false;
    const markAttempted = cards => setState(previous => ({
      ...previous,
      cards: cards ? { ...previous.cards, ...cards } : previous.cards,
      attempted: pendingOwnerIds.reduce((acc, id) => ({ ...acc, [id]: true }), { ...previous.attempted }),
    }));
    hydrateCards(pendingOwnerIds).then(cards => {
      if (!cancelled) markAttempted(cards);
    }).catch(() => {
      if (!cancelled) markAttempted(null);
    });
    return () => { cancelled = true; };
  }, [enabled, hydrateCards, pendingOwnerIds]);

  const owners = useMemo(() => {
    if (!state.split) return [];
    const seen = new Set();
    const list = [];
    const push = id => {
      if (seen.has(id)) return;
      const raw = state.cards[id];
      if (!raw) return;
      seen.add(id);
      const card = contactsById?.[id] ? { ...raw, ...contactsById[id] } : raw;
      const hasPrograms = readCardProgramsAt(card) > 0 && hasVisibleProgramsOwnerRole(card);
      list.push({
        id,
        card,
        programsAt: readCardProgramsAt(card),
        programs: hasPrograms ? resolveCardPrograms(card).programs : [],
      });
    };
    state.split.withPrograms.forEach(owner => push(owner.id));
    state.split.organisations.forEach(owner => push(owner.id));
    return list;
    // programsVersion: програми дочитано — перерахувати.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactsById, programsVersion, state.cards, state.split]);

  // Ще є агенції, чиї картки не дочитано: «Показати ще» під списком.
  const hasMoreOwners = Boolean(state.split) && state.split.hasProgramsField
    && state.split.organisations.filter(owner => !(owner.programsAt > 0)).length > ownersLimit;

  return { status: state.status, owners, hasMoreOwners };
};
