import { listPrograms } from './donorPrograms';
import {
  buildProgramFeed,
  normalizeProgramFeedSort,
  programFeedKey,
  PROGRAM_FEED_SORTS,
} from './programFeed';

const rates = { usd: 41, eur: 48, rateDate: '2026-12-10' };

const program = (id, type, final, extra = {}) => ({
  id,
  type,
  location: extra.location || 'Київ',
  requirements: extra.requirements || {},
  payments: { final: { amount: final, currency: 'USD' }, ...(extra.payments || {}) },
});

const owner = (id, programsAt, list) => ({
  id,
  card: { userId: id, name: id },
  programsAt,
  programs: listPrograms(Object.fromEntries(list.map(item => [item.id, item]))),
});

// Одна й та сама база для обох ролей: різняться лише програми свого типу.
const owners = [
  owner('agA', 300, [
    program('sm1', 'sm', 26000),
    program('ed1', 'ed', 2000, { requirements: { ageTo: 29 } }),
  ]),
  owner('agB', 100, [
    program('sm2', 'sm', 30000, { requirements: { ageTo: 30 } }),
    program('sm3', 'sm', 22000, { payments: { twins: { amount: 9000, currency: 'USD' } } }),
    program('ed2', 'ed', 3000),
  ]),
  owner('agC', 200, [program('sm4', 'sm', 24000, { requirements: { rh: '+' } })]),
  owner('agD', 50, []),
];

const facts = { age: 31, rh: '', births: 1, csections: 0 };

describe('buildProgramFeed', () => {
  it('сортування в порядку рейки, невідоме — типове', () => {
    expect(PROGRAM_FEED_SORTS).toEqual(['fit', 'new', 'max', 'guaranteed']);
    expect(normalizeProgramFeedSort('payout')).toBe('fit');
  });

  it('«Підходять мені»: групи за збігом, усередині — вища гарантована сума', () => {
    const feed = buildProgramFeed({ owners, viewerType: 'sm', facts, rates });
    const keys = Object.fromEntries(feed.groups.map(group => [group.key, group.items.map(item => item.program.id)]));
    expect(keys).toEqual({ match: ['sm1', 'sm3'], uncertain: ['sm4'], later: [], mismatch: ['sm2'] });
    expect(feed.bestKey).toBe(programFeedKey('agA', 'sm1'));
    expect(feed.matched).toBe(2);
    expect(feed.total).toBe(4);
  });

  it('той самий алгоритм для донорки — лише її тип програм', () => {
    const feed = buildProgramFeed({ owners, viewerType: 'ed', facts, rates });
    expect(feed.groups.find(group => group.key === 'match').items.map(item => item.program.id)).toEqual(['ed2']);
    expect(feed.groups.find(group => group.key === 'mismatch').items.map(item => item.program.id)).toEqual(['ed1']);
    // Одна підхожа — без позначки «найвища»: порівнювати нема з чим.
    expect(feed.bestKey).toBe('');
    expect(feed.ownersWithoutPrograms.map(item => item.id)).toEqual(['agC', 'agD']);
  });

  it('«Нові», «З доплатами», «Гарантовано» — один список без груп', () => {
    const order = sort => buildProgramFeed({ owners, viewerType: 'sm', facts, rates, sort }).items.map(item => item.program.id);
    expect(order('new')).toEqual(['sm1', 'sm4', 'sm2', 'sm3']);
    expect(order('guaranteed')).toEqual(['sm2', 'sm1', 'sm4', 'sm3']);
    expect(order('max')).toEqual(['sm3', 'sm2', 'sm1', 'sm4']);
    expect(buildProgramFeed({ owners, viewerType: 'sm', facts, sort: 'new' }).bestKey).toBe('');
  });

  it('схована програма й схована агенція — різні речі', () => {
    const feed = buildProgramFeed({
      owners,
      viewerType: 'sm',
      facts,
      rates,
      hiddenProgramKeys: [programFeedKey('agB', 'sm2')],
      hiddenOwnerIds: ['agA', 'agD'],
    });
    const ids = feed.items.map(item => item.program.id);
    // Агенцію A сховано, а її програма лишилась.
    expect(ids).toContain('sm1');
    expect(ids).not.toContain('sm2');
    expect(feed.hiddenPrograms).toBe(1);
    // Агенція без програм, яку сховали, зникає зі списку «без програм».
    expect(feed.ownersWithoutPrograms.map(item => item.id)).toEqual([]);
    expect(feed.hiddenOwners).toBe(1);
  });

  it('без анкети читача — усе «може підходити», без лічильника збігу', () => {
    const feed = buildProgramFeed({ owners, viewerType: 'sm', rates });
    expect(feed.matched).toBeNull();
    expect(feed.groups.find(group => group.key === 'uncertain').items).toHaveLength(4);
  });
});
