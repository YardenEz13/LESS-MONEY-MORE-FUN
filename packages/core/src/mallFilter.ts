import { displayMerchantName } from './format';
import { isUpperBound, PUBLIC_PROGRAM_ID, savingRate, type Evaluation } from './matching';
import { matchesQuery, normalizeForSearch } from './search';
import type { Benefit, BenefitType, Merchant, MerchantCategory } from './types';

export type MallCategoryFilter = MerchantCategory | 'other';
export type MallSourceFilter = 'all' | 'my_cards' | 'mall_public';
export type MallSortBy =
  | 'recommended'
  | 'saving_ils'
  | 'saving_rate'
  | 'ending_soon'
  | 'store_az';
export type MallViewMode = 'tickets' | 'stores';

export interface MallFilterState {
  query: string;
  categories: MallCategoryFilter[];
  source: MallSourceFilter;
  programIds: string[];
  types: BenefitType[];
  readyOnly: boolean;
  noVoucherOnly: boolean;
  stackableOnly: boolean;
  endingSoonOnly: boolean;
  includeOnline: boolean;
  cartAmount: number | null;
  sortBy: MallSortBy;
  viewMode: MallViewMode;
}

export const DEFAULT_MALL_FILTER: MallFilterState = {
  query: '',
  categories: [],
  source: 'all',
  programIds: [],
  types: [],
  readyOnly: false,
  noVoucherOnly: false,
  stackableOnly: false,
  endingSoonOnly: false,
  includeOnline: false,
  cartAmount: null,
  sortBy: 'recommended',
  viewMode: 'tickets',
};

export const MALL_SPEND_PRESETS = [50, 100, 200, 350, 500] as const;

export const MALL_CATEGORY_ORDER: readonly MallCategoryFilter[] = [
  'dining',
  'fashion',
  'home',
  'beauty',
  'pharmacy',
  'books',
  'leisure',
  'electronics',
  'grocery',
  'fuel',
  'other',
];

export const MALL_CATEGORY_LABELS: Record<MallCategoryFilter, string> = {
  dining: 'אוכל וקפה',
  fashion: 'אופנה',
  home: 'בית',
  beauty: 'ביוטי',
  pharmacy: 'פארם',
  books: 'ספרים',
  leisure: 'פנאי וקולנוע',
  electronics: 'אלקטרוניקה',
  grocery: 'סופר',
  fuel: 'דלק',
  other: 'אחר',
};

export const MALL_TYPE_ORDER: readonly BenefitType[] = [
  'percent',
  'fixed',
  'gift_card',
  'bogo',
  'cashback',
];

export const MALL_TYPE_LABELS: Record<BenefitType, string> = {
  percent: '% הנחה',
  fixed: '₪ הנחה',
  gift_card: 'שובר / גיפט קארד',
  bogo: '1+1 / מתנה',
  cashback: 'קאשבק',
};

export const MALL_SORT_ORDER: readonly MallSortBy[] = [
  'recommended',
  'saving_ils',
  'saving_rate',
  'ending_soon',
  'store_az',
];

export const MALL_SORT_LABELS: Record<MallSortBy, string> = {
  recommended: 'מומלץ',
  saving_ils: 'הכי הרבה ₪',
  saving_rate: '% גבוה',
  ending_soon: 'נגמר קרוב',
  store_az: 'א-ב חנויות',
};

export interface MallFilterContext {
  merchantsById: ReadonlyMap<string, Merchant>;
  programNames: Readonly<Record<string, string>>;
  now: Date;
  merchantLine?: (merchantId: string) => string | null;
}

export interface MallFacetOption<T extends string> {
  value: T;
  label: string;
  count: number;
}

export interface MallProgramFacet {
  id: string;
  name: string;
  count: number;
  isPublic: boolean;
}

export interface MallFacets {
  categories: Array<MallFacetOption<MallCategoryFilter>>;
  sources: { all: number; my_cards: number; mall_public: number };
  programs: MallProgramFacet[];
  types: Array<MallFacetOption<BenefitType>>;
  flags: {
    readyOnly: number;
    noVoucherOnly: number;
    stackableOnly: number;
    endingSoonOnly: number;
  };
}

export interface MallStoreGroup {
  key: string;
  name: string;
  trade: string | null;
  categories: MallCategoryFilter[];
  evaluations: Evaluation[];
  best: Evaluation;
  readyCount: number;
}

const MALL_SCOPED_ID = /_(?:brand|ofer)_\d+$/;

/** Toggle one item in a multi-select array without mutating the original. */
export function toggleFilterItem<T>(items: readonly T[], value: T): T[] {
  return items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
}

/** Categories a merchant belongs to, falling back to `'other'` so nothing is unfilterable. */
export function merchantCategoriesOf(merchant: Merchant | undefined): MallCategoryFilter[] {
  return merchant && merchant.categories.length > 0 ? [...merchant.categories] : ['other'];
}

/** True when a benefit has an expiry date within `withinDays` from `now`. */
export function isEndingSoon(benefit: Pick<Benefit, 'valid_until'>, now: Date, withinDays = 7): boolean {
  if (!benefit.valid_until) return false;
  const diffMs = new Date(benefit.valid_until).getTime() - now.getTime();
  return diffMs >= 0 && diffMs <= withinDays * 86_400_000;
}

/** Strip a mall-scoped merchant's parenthetical mall suffix when already inside that mall. */
export function mallStoreDisplayName(merchantId: string, merchantName: string): string {
  const clean = displayMerchantName(merchantName);
  if (!MALL_SCOPED_ID.test(merchantId)) return clean;
  return clean.replace(/\s*\([^)]+\)\s*$/, '').trim() || clean;
}

/** Number of non-default constraints active inside the collapsible filter/sort drawer. */
export function activeDrawerFilterCount(state: MallFilterState): number {
  let count = 0;
  count += state.programIds.length;
  count += state.types.length;
  if (state.readyOnly) count += 1;
  if (state.noVoucherOnly) count += 1;
  if (state.stackableOnly) count += 1;
  if (state.endingSoonOnly) count += 1;
  if (state.includeOnline) count += 1;
  if (state.cartAmount != null) count += 1;
  if (state.sortBy !== 'recommended') count += 1;
  return count;
}

/** True when any filter (search, category, source, or drawer constraint) differs from defaults. */
export function hasAnyMallFilter(state: MallFilterState): boolean {
  return (
    state.query.trim() !== '' ||
    state.categories.length > 0 ||
    state.source !== 'all' ||
    activeDrawerFilterCount(state) > 0
  );
}

type FacetOmit = 'categories' | 'source' | 'programIds' | 'types';

/**
 * Evaluate whether one benefit evaluation satisfies `state`.
 *
 * `omit` skips one facet so cross-filtered facet counts can show what tapping
 * another option in that same facet would produce. `forNotNow` skips readiness
 * and ending-soon checks so the "לא עכשיו" fold still reveals why an offer at a
 * filtered store/category/spend was blocked.
 */
export function matchesMallFilter(
  evaluation: Evaluation,
  state: MallFilterState,
  ctx: MallFilterContext,
  options: { omit?: FacetOmit; forNotNow?: boolean } = {},
): boolean {
  const { benefit } = evaluation;
  const merchant = ctx.merchantsById.get(benefit.merchant_id);
  const { omit, forNotNow = false } = options;

  if (state.query.trim() !== '') {
    const matched = matchesQuery(
      [
        benefit.merchant_name,
        merchant?.name,
        merchant?.label,
        ctx.merchantLine?.(benefit.merchant_id),
        ctx.programNames[benefit.program_id],
        benefit.conditions.raw_text_summary,
      ],
      state.query,
    );
    if (!matched) return false;
  }

  if (omit !== 'categories' && state.categories.length > 0) {
    const cats = merchantCategoriesOf(merchant);
    if (!state.categories.some((c) => cats.includes(c))) return false;
  }

  if (omit !== 'source' && state.source !== 'all') {
    const isPublic = benefit.program_id === PUBLIC_PROGRAM_ID;
    if (state.source === 'mall_public' && !isPublic) return false;
    if (state.source === 'my_cards' && isPublic) return false;
  }

  if (omit !== 'programIds' && state.programIds.length > 0) {
    if (!state.programIds.includes(benefit.program_id)) return false;
  }

  if (omit !== 'types' && state.types.length > 0) {
    if (!state.types.includes(benefit.type)) return false;
  }

  if (state.noVoucherOnly && benefit.conditions.requires_voucher) {
    return false;
  }

  if (state.stackableOnly && benefit.conditions.stacks_with_club !== true) {
    return false;
  }

  if (!forNotNow) {
    if (state.readyOnly && evaluation.actionsRequired.length > 0) return false;
    if (state.endingSoonOnly && !isEndingSoon(benefit, ctx.now)) return false;
  }

  return true;
}

/**
 * Re-order already-ranked mall evaluations according to the user's chosen sort.
 * `'recommended'` keeps `@sbr/core`'s `rankBenefits` order untouched.
 */
export function sortMallEvaluations(
  evaluations: readonly Evaluation[],
  sortBy: MallSortBy,
): Evaluation[] {
  if (sortBy === 'recommended') return [...evaluations];

  const indexed = evaluations.map((evaluation, index) => ({ evaluation, index }));
  indexed.sort((a, b) => {
    const ea = a.evaluation;
    const eb = b.evaluation;
    switch (sortBy) {
      case 'saving_ils': {
        const diff = eb.estimatedSavingIls - ea.estimatedSavingIls;
        if (diff !== 0) return diff;
        return a.index - b.index;
      }
      case 'saving_rate': {
        // Guaranteed percentage/rate always outranks an upper-bound ("עד X%") ceiling.
        const rateOf = (e: Evaluation): [number, number] => {
          const r = savingRate(e.benefit);
          if (r == null) return [0, -1];
          return isUpperBound(e.benefit) ? [1, r] : [2, r];
        };
        const [tierA, rA] = rateOf(ea);
        const [tierB, rB] = rateOf(eb);
        if (tierB !== tierA) return tierB - tierA;
        if (rB !== rA) return rB - rA;
        const valDiff = eb.estimatedSavingIls - ea.estimatedSavingIls;
        if (valDiff !== 0) return valDiff;
        return a.index - b.index;
      }
      case 'ending_soon': {
        const tsA = ea.benefit.valid_until ? new Date(ea.benefit.valid_until).getTime() : Infinity;
        const tsB = eb.benefit.valid_until ? new Date(eb.benefit.valid_until).getTime() : Infinity;
        if (tsA !== tsB) return tsA - tsB;
        return a.index - b.index;
      }
      case 'store_az': {
        const nameA = mallStoreDisplayName(ea.benefit.merchant_id, ea.benefit.merchant_name);
        const nameB = mallStoreDisplayName(eb.benefit.merchant_id, eb.benefit.merchant_name);
        const cmp = nameA.localeCompare(nameB, 'he');
        if (cmp !== 0) return cmp;
        return a.index - b.index;
      }
    }
  });
  return indexed.map((entry) => entry.evaluation);
}

/**
 * Filter and sort mall live + not-now evaluations in one call.
 */
export function filterMallEvaluations(
  live: readonly Evaluation[],
  notNow: readonly Evaluation[],
  state: MallFilterState,
  ctx: MallFilterContext,
): { live: Evaluation[]; notNow: Evaluation[] } {
  const filteredLive = live.filter((e) => matchesMallFilter(e, state, ctx));
  const filteredNotNow = notNow.filter((e) =>
    matchesMallFilter(e, state, ctx, { forNotNow: true }),
  );
  return {
    live: sortMallEvaluations(filteredLive, state.sortBy),
    notNow: filteredNotNow,
  };
}

/**
 * Cross-filtered facet counts for the mall's live offers.
 * Each facet excludes only itself when counting so switching or adding a chip
 * shows accurate counts rather than collapsing sibling choices to zero.
 */
export function computeMallFacets(
  live: readonly Evaluation[],
  state: MallFilterState,
  ctx: MallFilterContext,
): MallFacets {
  const catCounts = new Map<MallCategoryFilter, number>();
  for (const e of live) {
    if (!matchesMallFilter(e, state, ctx, { omit: 'categories' })) continue;
    const merchant = ctx.merchantsById.get(e.benefit.merchant_id);
    for (const c of merchantCategoriesOf(merchant)) {
      catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    }
  }
  const categories: Array<MallFacetOption<MallCategoryFilter>> = MALL_CATEGORY_ORDER.filter(
    (c) => (catCounts.get(c) ?? 0) > 0 || state.categories.includes(c),
  ).map((c) => ({
    value: c,
    label: MALL_CATEGORY_LABELS[c],
    count: catCounts.get(c) ?? 0,
  }));

  let srcAll = 0;
  let srcCards = 0;
  let srcPublic = 0;
  for (const e of live) {
    if (!matchesMallFilter(e, state, ctx, { omit: 'source' })) continue;
    srcAll += 1;
    if (e.benefit.program_id === PUBLIC_PROGRAM_ID) srcPublic += 1;
    else srcCards += 1;
  }

  const progCounts = new Map<string, number>();
  for (const e of live) {
    if (!matchesMallFilter(e, state, ctx, { omit: 'programIds' })) continue;
    const pid = e.benefit.program_id;
    progCounts.set(pid, (progCounts.get(pid) ?? 0) + 1);
  }
  for (const pid of state.programIds) {
    if (!progCounts.has(pid)) progCounts.set(pid, 0);
  }
  const programs: MallProgramFacet[] = [...progCounts.entries()]
    .map(([id, count]) => ({
      id,
      name: id === PUBLIC_PROGRAM_ID ? 'מבצעי קניון' : (ctx.programNames[id] ?? id),
      count,
      isPublic: id === PUBLIC_PROGRAM_ID,
    }))
    .sort((a, b) => {
      if (a.isPublic !== b.isPublic) return a.isPublic ? 1 : -1;
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, 'he');
    });

  const typeCounts = new Map<BenefitType, number>();
  for (const e of live) {
    if (!matchesMallFilter(e, state, ctx, { omit: 'types' })) continue;
    typeCounts.set(e.benefit.type, (typeCounts.get(e.benefit.type) ?? 0) + 1);
  }
  const types: Array<MallFacetOption<BenefitType>> = MALL_TYPE_ORDER.filter(
    (t) => (typeCounts.get(t) ?? 0) > 0 || state.types.includes(t),
  ).map((t) => ({
    value: t,
    label: MALL_TYPE_LABELS[t],
    count: typeCounts.get(t) ?? 0,
  }));

  // Condition flag counts reflect how many offers matching the current non-flag
  // filters satisfy each toggle.
  const baseForFlags = live.filter((e) =>
    matchesMallFilter(
      e,
      {
        ...state,
        readyOnly: false,
        noVoucherOnly: false,
        stackableOnly: false,
        endingSoonOnly: false,
      },
      ctx,
    ),
  );
  const flags = {
    readyOnly: baseForFlags.filter((e) => e.actionsRequired.length === 0).length,
    noVoucherOnly: baseForFlags.filter((e) => !e.benefit.conditions.requires_voucher).length,
    stackableOnly: baseForFlags.filter((e) => e.benefit.conditions.stacks_with_club === true).length,
    endingSoonOnly: baseForFlags.filter((e) => isEndingSoon(e.benefit, ctx.now)).length,
  };

  return {
    categories,
    sources: { all: srcAll, my_cards: srcCards, mall_public: srcPublic },
    programs,
    types,
    flags,
  };
}

/**
 * Group filtered live evaluations by store inside the mall.
 * Merges mall-scoped coupon merchants ("ורדינון (עזריאלי חיפה)") with canonical
 * chain entries ("ורדינון") when their normalized store name matches.
 */
export function groupEvaluationsByStore(
  evaluations: readonly Evaluation[],
  merchantsById: ReadonlyMap<string, Merchant>,
): MallStoreGroup[] {
  const groups = new Map<string, MallStoreGroup>();
  for (const evaluation of evaluations) {
    const { benefit } = evaluation;
    const merchant = merchantsById.get(benefit.merchant_id);
    const name = mallStoreDisplayName(benefit.merchant_id, benefit.merchant_name);
    const key = normalizeForSearch(name) || benefit.merchant_id;
    const existing = groups.get(key);
    const cats = merchantCategoriesOf(merchant);
    if (!existing) {
      groups.set(key, {
        key,
        name,
        trade: merchant?.label ?? null,
        categories: cats,
        evaluations: [evaluation],
        best: evaluation,
        readyCount: evaluation.actionsRequired.length === 0 ? 1 : 0,
      });
    } else {
      existing.evaluations.push(evaluation);
      if (evaluation.actionsRequired.length === 0) existing.readyCount += 1;
      if (!existing.trade && merchant?.label) existing.trade = merchant.label;
      for (const c of cats) {
        if (c !== 'other' && !existing.categories.includes(c)) {
          existing.categories = existing.categories.filter((x) => x !== 'other');
          existing.categories.push(c);
        }
      }
    }
  }
  return [...groups.values()];
}
