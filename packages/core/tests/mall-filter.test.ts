import { describe, expect, it } from 'vitest';
import {
  activeDrawerFilterCount,
  computeMallFacets,
  DEFAULT_MALL_FILTER,
  filterMallEvaluations,
  groupEvaluationsByStore,
  hasAnyMallFilter,
  mallStoreDisplayName,
  rankBenefits,
  toggleFilterItem,
  type Benefit,
  type MallFilterContext,
  type Merchant,
} from '../src/index';

const NOW = new Date('2026-11-24T12:00:00Z');

const MERCHANTS: Merchant[] = [
  {
    id: 'mcdonalds',
    name: "מקדונלד'ס",
    domains: [],
    venue_ids: ['azrieli_haifa'],
    branches: [],
    categories: ['dining'],
    label: 'רשת המבורגרים',
  },
  {
    id: 'azrieli_haifa_brand_20',
    name: 'מקדונלדס (עזריאלי חיפה)',
    domains: [],
    venue_ids: ['azrieli_haifa'],
    branches: [],
    categories: ['dining'],
    label: 'קופון עזריאלי חיפה',
  },
  {
    id: 'tsomet_sfarim',
    name: 'צומת ספרים',
    domains: [],
    venue_ids: ['azrieli_haifa'],
    branches: [],
    categories: ['books'],
    label: 'רשת חנויות ספרים',
  },
  {
    id: 'grand_kanyon_haifa_ofer_1',
    name: 'Lee Cooper (גרנד קניון חיפה)',
    domains: [],
    venue_ids: ['grand_kanyon_haifa'],
    branches: [],
    categories: ['fashion'],
    label: 'אופנה',
  },
  {
    id: 'grand_kanyon_haifa_ofer_gc',
    name: 'MY BEST OFER (גרנד קניון חיפה)',
    domains: [],
    venue_ids: ['grand_kanyon_haifa'],
    branches: [],
    categories: [],
    label: 'שובר קניון',
  },
  {
    id: 'golf_online',
    name: 'Golf&Kids',
    domains: [],
    venue_ids: ['grand_kanyon_haifa'],
    branches: [],
    categories: ['fashion'],
    label: 'אופנה',
  },
];

function makeBenefit(overrides: Partial<Benefit> & Pick<Benefit, 'id' | 'merchant_id' | 'merchant_name'>): Benefit {
  return {
    program_id: 'max',
    google_place_id: null,
    type: 'percent',
    value: 10,
    conditions: {
      min_spend: null,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'in_store',
      stacks_with_club: true,
      exclusions: null,
      raw_text_summary: '10% הנחה בסניפים',
      usage_limit: null,
      requires_voucher: false,
    },
    valid_from: null,
    valid_until: null,
    source_url: 'https://example.com/offer',
    last_verified_at: '2026-11-23T10:00:00Z',
    confidence_score: 0.95,
    reviewed_by_human: false,
    ...overrides,
  };
}

const BENEFITS: Benefit[] = [
  makeBenefit({
    id: 'b_tsomet_max',
    program_id: 'max',
    merchant_id: 'tsomet_sfarim',
    merchant_name: 'צומת ספרים',
    type: 'percent',
    value: 5,
    conditions: {
      min_spend: null,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'both',
      stacks_with_club: false,
      exclusions: null,
      raw_text_summary: '5% הנחה במעמד החיוב בצומת ספרים',
      usage_limit: null,
      requires_voucher: false,
    },
  }),
  makeBenefit({
    id: 'b_mcd_cal',
    program_id: 'cal',
    merchant_id: 'mcdonalds',
    merchant_name: "מקדונלד'ס",
    type: 'cashback',
    value: 10,
    conditions: {
      min_spend: null,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'in_store',
      stacks_with_club: true,
      exclusions: null,
      raw_text_summary: "10% קאשבק במקדונלד'ס",
      usage_limit: null,
      requires_voucher: false,
    },
  }),
  makeBenefit({
    id: 'b_mcd_pub',
    program_id: 'public',
    merchant_id: 'azrieli_haifa_brand_20',
    merchant_name: 'מקדונלדס (עזריאלי חיפה)',
    type: 'fixed',
    value: 20,
    valid_until: '2026-11-28T20:00:00Z',
    conditions: {
      min_spend: null,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'in_store',
      stacks_with_club: false,
      exclusions: null,
      raw_text_summary: 'מק רויאל ב-20 ₪ במקום 40 ₪',
      usage_limit: null,
      requires_voucher: true,
    },
  }),
  makeBenefit({
    id: 'b_leecooper_spend',
    program_id: 'public',
    merchant_id: 'grand_kanyon_haifa_ofer_1',
    merchant_name: 'Lee Cooper (גרנד קניון חיפה)',
    type: 'fixed',
    value: 150,
    valid_until: '2026-12-03T20:00:00Z',
    conditions: {
      min_spend: 500,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'in_store',
      stacks_with_club: false,
      exclusions: null,
      raw_text_summary: 'קנה ב-₪500, שלם ₪350',
      usage_limit: null,
      requires_voucher: false,
    },
  }),
  makeBenefit({
    id: 'b_myofer_gc',
    program_id: 'public',
    merchant_id: 'grand_kanyon_haifa_ofer_gc',
    merchant_name: 'MY BEST OFER (גרנד קניון חיפה)',
    type: 'gift_card',
    value: 20,
    valid_until: '2028-01-03T20:00:00Z',
    conditions: {
      min_spend: 100,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'in_store',
      stacks_with_club: true,
      exclusions: null,
      raw_text_summary: 'גיפט קארד של קבוצת GOLF ב-₪80 בשווי ₪100',
      usage_limit: null,
      requires_voucher: true,
    },
  }),
  makeBenefit({
    id: 'b_golf_online',
    program_id: 'calextra_discounts',
    merchant_id: 'golf_online',
    merchant_name: 'Golf&Kids',
    type: 'gift_card',
    value: 45,
    conditions: {
      min_spend: 300,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'online',
      stacks_with_club: true,
      exclusions: null,
      raw_text_summary: 'תו קנייה ב-255 ₪ במקום 300 ₪ למימוש באתר',
      usage_limit: null,
      requires_voucher: true,
    },
  }),
];

const CTX: MallFilterContext = {
  merchantsById: new Map(MERCHANTS.map((m) => [m.id, m])),
  programNames: {
    max: 'Max',
    cal: 'כאל',
    calextra_discounts: 'כ.א.ל Extra',
    public: 'פתוח לכולם',
  },
  now: NOW,
};

function evaluateAll(opts: { includeOnline?: boolean; cartAmount?: number | null } = {}) {
  const ranked = rankBenefits(
    BENEFITS,
    {
      now: NOW,
      ownedProgramIds: ['max', 'cal', 'calextra_discounts', 'public'],
      channel: opts.includeOnline ? undefined : 'in_store',
      cartAmount: opts.cartAmount ?? undefined,
    },
    { hideBlocked: false },
  );
  return {
    live: ranked.filter((e) => e.status !== 'blocked'),
    notNow: ranked.filter((e) => e.status === 'blocked'),
  };
}

describe('mallFilter', () => {
  it('defaults to in_store channel, putting online-only vouchers into notNow until includeOnline is toggled', () => {
    const inStore = evaluateAll({ includeOnline: false });
    expect(inStore.live.map((e) => e.benefit.id)).not.toContain('b_golf_online');
    expect(inStore.notNow.map((e) => e.benefit.id)).toContain('b_golf_online');

    const withOnline = evaluateAll({ includeOnline: true });
    expect(withOnline.live.map((e) => e.benefit.id)).toContain('b_golf_online');
  });

  it('searches raw_text_summary as well as merchant and program names', () => {
    const { live, notNow } = evaluateAll();
    const res = filterMallEvaluations(live, notNow, { ...DEFAULT_MALL_FILTER, query: 'GOLF' }, CTX);
    expect(res.live.map((e) => e.benefit.id)).toEqual(['b_myofer_gc']);
    // Online Golf&Kids still shows under filtered notNow so shopper sees why it is blocked
    expect(res.notNow.map((e) => e.benefit.id)).toEqual(['b_golf_online']);
  });

  it('filters by categories including fallback other for uncategorized merchants', () => {
    const { live, notNow } = evaluateAll();
    const dining = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, categories: ['dining'] },
      CTX,
    );
    expect(dining.live.map((e) => e.benefit.id).sort()).toEqual(['b_mcd_cal', 'b_mcd_pub']);

    const other = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, categories: ['other'] },
      CTX,
    );
    expect(other.live.map((e) => e.benefit.id)).toEqual(['b_myofer_gc']);
  });

  it('splits my_cards vs mall_public and filters by specific programIds and benefit types', () => {
    const { live, notNow } = evaluateAll();
    const cardsOnly = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, source: 'my_cards' },
      CTX,
    );
    expect(cardsOnly.live.map((e) => e.benefit.id).sort()).toEqual(['b_mcd_cal', 'b_tsomet_max']);

    const publicGiftCards = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, source: 'mall_public', types: ['gift_card'] },
      CTX,
    );
    expect(publicGiftCards.live.map((e) => e.benefit.id)).toEqual(['b_myofer_gc']);

    const calOnly = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, programIds: ['cal'] },
      CTX,
    );
    expect(calOnly.live.map((e) => e.benefit.id)).toEqual(['b_mcd_cal']);
  });

  it('filters by readiness, noVoucherOnly, stackableOnly, and endingSoonOnly', () => {
    const { live, notNow } = evaluateAll();
    const ready = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, readyOnly: true },
      CTX,
    );
    expect(ready.live.map((e) => e.benefit.id).sort()).toEqual(['b_mcd_cal', 'b_tsomet_max']);

    const noVoucher = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, noVoucherOnly: true },
      CTX,
    );
    expect(noVoucher.live.map((e) => e.benefit.id)).not.toContain('b_mcd_pub');
    expect(noVoucher.live.map((e) => e.benefit.id)).not.toContain('b_myofer_gc');

    const stackable = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, stackableOnly: true },
      CTX,
    );
    expect(stackable.live.map((e) => e.benefit.id).sort()).toEqual(['b_mcd_cal', 'b_myofer_gc']);

    const endingSoon = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, endingSoonOnly: true },
      CTX,
    );
    expect(endingSoon.live.map((e) => e.benefit.id)).toEqual(['b_mcd_pub']);
  });

  it('resolves min_spend gates and exact savings when cartAmount is set', () => {
    const low = evaluateAll({ cartAmount: 200 });
    // Lee Cooper needs ₪500 -> blocked at ₪200; MyOfer GC needs ₪100 -> live
    expect(low.live.map((e) => e.benefit.id)).not.toContain('b_leecooper_spend');
    expect(low.notNow.map((e) => e.benefit.id)).toContain('b_leecooper_spend');
    expect(low.live.map((e) => e.benefit.id)).toContain('b_myofer_gc');

    const high = evaluateAll({ cartAmount: 500 });
    const lee = high.live.find((e) => e.benefit.id === 'b_leecooper_spend');
    expect(lee).toBeDefined();
    expect(lee!.actionsRequired).toHaveLength(0);
    expect(lee!.estimatedSavingIls).toBe(150);
    expect(lee!.isEstimate).toBe(false);
  });

  it('sorts by saving_ils, saving_rate, ending_soon, and store_az', () => {
    const { live, notNow } = evaluateAll({ cartAmount: 500 });

    const byIls = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, sortBy: 'saving_ils' },
      CTX,
    );
    expect(byIls.live[0]!.benefit.id).toBe('b_leecooper_spend'); // ₪150

    const byRate = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, sortBy: 'saving_rate' },
      CTX,
    );
    expect(byRate.live[0]!.benefit.id).toBe('b_leecooper_spend'); // 150/500 = 30%
    expect(byRate.live[1]!.benefit.id).toBe('b_myofer_gc'); // 20/100 = 20%

    const byExpiry = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, sortBy: 'ending_soon' },
      CTX,
    );
    expect(byExpiry.live[0]!.benefit.id).toBe('b_mcd_pub'); // 2026-11-28
    expect(byExpiry.live[1]!.benefit.id).toBe('b_leecooper_spend'); // 2026-12-03

    const byStore = filterMallEvaluations(
      live,
      notNow,
      { ...DEFAULT_MALL_FILTER, sortBy: 'store_az' },
      CTX,
    );
    expect(byStore.live.map((e) => mallStoreDisplayName(e.benefit.merchant_id, e.benefit.merchant_name))[0]).toBe(
      "מקדונלד'ס",
    );
  });

  it('computes cross-filtered facet counts accurately without zeroing sibling choices', () => {
    const { live } = evaluateAll();
    const state = { ...DEFAULT_MALL_FILTER, categories: ['dining' as const] };
    const facets = computeMallFacets(live, state, CTX);

    // Categories omit their own filter so books/fashion/other still show real counts
    expect(facets.categories.find((c) => c.value === 'dining')?.count).toBe(2);
    expect(facets.categories.find((c) => c.value === 'books')?.count).toBe(1);
    expect(facets.categories.find((c) => c.value === 'fashion')?.count).toBe(1);
    expect(facets.categories.find((c) => c.value === 'other')?.count).toBe(1);

    // Sources reflect the active dining category (1 card + 1 public = 2)
    expect(facets.sources).toEqual({ all: 2, my_cards: 1, mall_public: 1 });
  });

  it('groups mall-scoped and chain offers for the same store into one MallStoreGroup', () => {
    const { live } = evaluateAll();
    const groups = groupEvaluationsByStore(live, CTX.merchantsById);
    const mcd = groups.find((g) => g.name.includes('מקדונלד'));
    expect(mcd).toBeDefined();
    expect(mcd!.evaluations).toHaveLength(2);
    expect(mcd!.readyCount).toBe(1);
  });

  it('tracks active drawer filter count and toggleFilterItem cleanly', () => {
    expect(hasAnyMallFilter(DEFAULT_MALL_FILTER)).toBe(false);
    expect(activeDrawerFilterCount(DEFAULT_MALL_FILTER)).toBe(0);

    const toggled = toggleFilterItem(['dining'], 'fashion');
    expect(toggled).toEqual(['dining', 'fashion']);
    expect(toggleFilterItem(toggled, 'dining')).toEqual(['fashion']);

    const filtered = {
      ...DEFAULT_MALL_FILTER,
      readyOnly: true,
      cartAmount: 200,
      types: ['gift_card' as const],
      sortBy: 'ending_soon' as const,
    };
    expect(activeDrawerFilterCount(filtered)).toBe(4);
    expect(hasAnyMallFilter(filtered)).toBe(true);
  });
});
