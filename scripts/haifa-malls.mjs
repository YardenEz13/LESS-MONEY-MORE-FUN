#!/usr/bin/env node
/**
 * Haifa & Haifa-metro malls sync and coverage report.
 *
 * Covers the non-Azrieli malls in Haifa / Krayot (Azrieli Haifa is handled by
 * `scripts/azrieli-mall.mjs --mall haifa`), reading ONLY `robots.txt`-allowed pages:
 *   - `myofer.co.il/malls/grand-kenyon-haifa` (+ `/stores?page=1..N`) — Ofer Grand Canyon Haifa
 *   - `myofer.co.il/malls/huzot` (+ `/stores?page=1..N`)              — Ofer Hutzot HaMifratz Outlet
 *   - `myofer.co.il/malls/kiryon-kiryat-bialik` (+ `/stores?page=1..N`) — Ofer HaKiryon
 *   - `cinemall.co.il/business-sitemap.xml`                            — Cinemall Lev HaMifratz
 *
 * Mall-scoped MyOfer coupons, gift cards, and sales bind to mall-scoped merchants
 * (`<venueId>_ofer_<storeId>`) so offers never leak across malls, while chain-wide
 * club benefits (Max, Max Kranot, Max Tmura, Cal, Cal Extra, etc.) link to the
 * exact Haifa malls where each chain has a verified physical branch.
 *
 * Usage:
 *   node scripts/haifa-malls.mjs --sync --write --write-report docs/haifa-malls-coverage.md
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  decodeHtml,
  distanceMeters,
  isBenefitLive,
  isMallScopedMerchantId,
  looseNorm,
  mapAzrieliCategories,
  matchStoreToMerchants,
} from './azrieli-mall.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

export const MYOFER_HAIFA_MALLS = [
  {
    slug: 'grand-kenyon-haifa',
    venueId: 'grand_kanyon_haifa',
    shortHe: 'גרנד קניון חיפה',
    city: 'חיפה',
    lat: 32.7897,
    lng: 35.0078,
  },
  {
    slug: 'huzot',
    venueId: 'hutzot_hamifratz',
    shortHe: 'חוצות המפרץ',
    city: 'חיפה',
    lat: 32.8097,
    lng: 35.0535,
  },
  {
    slug: 'kiryon-kiryat-bialik',
    venueId: 'kiryon_kiryat_bialik',
    shortHe: 'עופר הקריון',
    city: 'קריית ביאליק',
    lat: 32.8421,
    lng: 35.0909,
  },
];

export const CINEMALL_HAIFA = {
  venueId: 'cinemall_haifa',
  shortHe: 'סינמול לב המפרץ',
  city: 'חיפה',
  lat: 32.7931,
  lng: 35.0368,
};

/**
 * Hand-verified in-store `unmapped_*` merchants (from Kranot, Cal, Max, Teachers,
 * and major clubs) matched against the official store directories of the Haifa malls.
 */
export const HAIFA_UNMAPPED_PROMOTIONS = {
  grand_kanyon_haifa: [
    { id: 'unmapped_רשת_חנויות_h_m', name: 'רשת חנויות H&M', categories: ['fashion'], label: 'רשת אופנה' },
    { id: 'unmapped_רשת_חנויות_שילב', name: 'רשת חנויות שילב', categories: ['fashion'], label: 'רשת מוצרי תינוקות' },
    { id: 'unmapped_קרייזי_ליין', name: 'קרייזי ליין', categories: ['fashion'], label: 'רשת אופנת נשים' },
    {
      id: 'unmapped_אינפיניטי_כארד',
      name: 'אינפיניטי כארד',
      categories: ['home', 'fashion'],
      label: 'תו קנייה ורדינון / נעמן / הום סטייל / בוניטה דה מאס',
    },
    { id: 'unmapped_מר_פרעצל', name: 'מר פרעצל', categories: ['dining'], label: 'רשת פרעצל' },
    { id: 'unmapped_בורגראנץ', name: "בורגראנץ'", categories: ['dining'], label: 'רשת המבורגריות' },
    { id: 'unmapped_מגנוליה', name: 'מגנוליה', categories: ['fashion'], label: 'רשת תכשיטים' },
    { id: 'unmapped_סאני_תקשורת_סמסונג', name: 'סאני תקשורת - סמסונג', categories: ['electronics'], label: 'סלולר ואלקטרוניקה' },
    {
      id: 'unmapped_מקדונלד_ס_אורבניקה_דומינוס_topten_ו_rebar',
      name: "מקדונלד'ס, אורבניקה, דומינוס, TOPTEN ו-rebar",
      categories: ['dining', 'fashion'],
      label: 'קאשבק ברשתות הקניון',
    },
    { id: 'unmapped_topten', name: 'TOPTEN', categories: ['fashion'], label: 'רשת אקססוריז ותכשיטים' },
    { id: 'unmapped_קבוצת_dream_card', name: 'קבוצת DREAM CARD', categories: ['fashion', 'home', 'beauty'], label: 'תו קנייה לקבוצת FOX / Dream Card' },
    { id: 'unmapped_dream_card_gift_card', name: 'DREAM CARD GIFT CARD', categories: ['fashion', 'home', 'beauty'], label: 'גיפט קארד לקבוצת FOX / Dream Card' },
    { id: 'unmapped_buyme_all', name: 'BUYME ALL', categories: ['fashion', 'dining', 'home', 'beauty'], label: 'שובר רב-רשתי למימוש בחנויות הקניון' },
  ],
  hutzot_hamifratz: [
    { id: 'unmapped_רשת_חנויות_שילב', name: 'רשת חנויות שילב', categories: ['fashion'], label: 'רשת מוצרי תינוקות' },
    { id: 'unmapped_קרייזי_ליין', name: 'קרייזי ליין', categories: ['fashion'], label: 'רשת אופנת נשים' },
    {
      id: 'unmapped_אינפיניטי_כארד',
      name: 'אינפיניטי כארד',
      categories: ['home', 'fashion'],
      label: 'תו קנייה ורדינון / נעמן / הום סטייל / בוניטה דה מאס',
    },
    { id: 'unmapped_בורגראנץ', name: "בורגראנץ'", categories: ['dining'], label: 'רשת המבורגריות' },
    { id: 'unmapped_מגנוליה', name: 'מגנוליה', categories: ['fashion'], label: 'רשת תכשיטים' },
    {
      id: 'unmapped_מקדונלד_ס_אורבניקה_דומינוס_topten_ו_rebar',
      name: "מקדונלד'ס, אורבניקה, דומינוס, TOPTEN ו-rebar",
      categories: ['dining', 'fashion'],
      label: 'קאשבק ברשתות הקניון',
    },
    { id: 'unmapped_topten', name: 'TOPTEN', categories: ['fashion'], label: 'רשת אקססוריז ותכשיטים' },
    { id: 'unmapped_קבוצת_dream_card', name: 'קבוצת DREAM CARD', categories: ['fashion', 'home', 'beauty'], label: 'תו קנייה לקבוצת FOX / Dream Card' },
    { id: 'unmapped_dream_card_gift_card', name: 'DREAM CARD GIFT CARD', categories: ['fashion', 'home', 'beauty'], label: 'גיפט קארד לקבוצת FOX / Dream Card' },
    { id: 'unmapped_buyme_all', name: 'BUYME ALL', categories: ['fashion', 'dining', 'home', 'beauty'], label: 'שובר רב-רשתי למימוש בחנויות הקניון' },
  ],
  kiryon_kiryat_bialik: [
    { id: 'unmapped_רשת_חנויות_h_m', name: 'רשת חנויות H&M', categories: ['fashion'], label: 'רשת אופנה' },
    { id: 'unmapped_רשת_חנויות_שילב', name: 'רשת חנויות שילב', categories: ['fashion'], label: 'רשת מוצרי תינוקות' },
    { id: 'unmapped_קרייזי_ליין', name: 'קרייזי ליין', categories: ['fashion'], label: 'רשת אופנת נשים' },
    {
      id: 'unmapped_אינפיניטי_כארד',
      name: 'אינפיניטי כארד',
      categories: ['home', 'fashion'],
      label: 'תו קנייה ורדינון / נעמן / הום סטייל / בוניטה דה מאס',
    },
    { id: 'unmapped_בורגראנץ', name: "בורגראנץ'", categories: ['dining'], label: 'רשת המבורגריות' },
    { id: 'unmapped_מגנוליה', name: 'מגנוליה', categories: ['fashion'], label: 'רשת תכשיטים' },
    { id: 'unmapped_סאני_תקשורת_סמסונג', name: 'סאני תקשורת - סמסונג', categories: ['electronics'], label: 'סלולר ואלקטרוניקה' },
    { id: 'unmapped_גיפט_קארד_נטען_billabong', name: 'גיפט קארד נטען - billabong', categories: ['fashion'], label: 'רשת אופנה וגלישה' },
    {
      id: 'unmapped_מקדונלד_ס_אורבניקה_דומינוס_topten_ו_rebar',
      name: "מקדונלד'ס, אורבניקה, דומינוס, TOPTEN ו-rebar",
      categories: ['dining', 'fashion'],
      label: 'קאשבק ברשתות הקניון',
    },
    { id: 'unmapped_topten', name: 'TOPTEN', categories: ['fashion'], label: 'רשת אקססוריז ותכשיטים' },
    { id: 'unmapped_קבוצת_dream_card', name: 'קבוצת DREAM CARD', categories: ['fashion', 'home', 'beauty'], label: 'תו קנייה לקבוצת FOX / Dream Card' },
    { id: 'unmapped_dream_card_gift_card', name: 'DREAM CARD GIFT CARD', categories: ['fashion', 'home', 'beauty'], label: 'גיפט קארד לקבוצת FOX / Dream Card' },
    { id: 'unmapped_buyme_all', name: 'BUYME ALL', categories: ['fashion', 'dining', 'home', 'beauty'], label: 'שובר רב-רשתי למימוש בחנויות הקניון' },
  ],
  cinemall_haifa: [
    { id: 'unmapped_planet', name: 'PLANET', categories: ['leisure'], label: 'קולנוע YES Planet' },
    {
      id: 'unmapped_מקדונלד_ס_אורבניקה_דומינוס_topten_ו_rebar',
      name: "מקדונלד'ס, אורבניקה, דומינוס, TOPTEN ו-rebar",
      categories: ['dining', 'fashion'],
      label: 'קאשבק ברשתות הקניון',
    },
    { id: 'unmapped_topten', name: 'TOPTEN', categories: ['fashion'], label: 'רשת אקססוריז ותכשיטים' },
    { id: 'unmapped_קבוצת_dream_card', name: 'קבוצת DREAM CARD', categories: ['fashion', 'home', 'beauty'], label: 'תו קנייה לקבוצת FOX / Dream Card' },
    { id: 'unmapped_dream_card_gift_card', name: 'DREAM CARD GIFT CARD', categories: ['fashion', 'home', 'beauty'], label: 'גיפט קארד לקבוצת FOX / Dream Card' },
    { id: 'unmapped_buyme_all', name: 'BUYME ALL', categories: ['fashion', 'dining', 'home', 'beauty'], label: 'שובר רב-רשתי למימוש בחנויות הקניון' },
  ],
};

/** Wallet profile used in the Haifa coverage report: Kranot + Cal + Max + Teachers + Public. */
export const USER_WALLET_PROGRAMS = [
  'max',
  'max_back',
  'my_max',
  'max_kranot',
  'max_tmura',
  'cal',
  'cal_cash_pro',
  'calextra_discounts',
  'shotrim',
  'amit_kranot_benefits_card',
  'irgoon_hamorim_benefits',
  'ashmoret_membership',
  'public',
];

export function extractNextData(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html);
  if (!m) throw new Error('Missing __NEXT_DATA__ script tag');
  return JSON.parse(m[1]);
}

/** Extract deduplicated active deals across all `homePageFeed` sections of a MyOfer mall page. */
export function parseMyOferDeals(nextData) {
  const feed = nextData?.props?.pageProps?.homePageFeed ?? [];
  const seen = new Set();
  const out = [];
  for (const section of feed) {
    for (const d of section.deals ?? []) {
      if (!d || d.id == null || d.isActive === false) continue;
      const id = String(d.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        type: Number(d.type ?? 1),
        section: String(section.title ?? '').trim(),
        store_id: String(d.store?.id ?? d.chainId ?? id),
        store: String(d.store?.name ?? '').trim(),
        category: d.store?.category?.title ?? null,
        title: decodeHtml(d.details?.title ?? ''),
        subtitle: decodeHtml(d.details?.subtitle ?? ''),
        terms: decodeHtml(d.details?.finePrints ?? ''),
        valid_until: Number(d.expirationTs)
          ? new Date(Number(d.expirationTs) * 1000).toISOString()
          : null,
        source_url: `https://myofer.co.il/deals/${id}`,
      });
    }
  }
  return out;
}

const parseNum = (s) => Number(String(s).replace(/,/g, ''));

/**
 * Infer `@sbr/core` categories for a MyOfer deal from its official store
 * category plus store/title keywords (especially multi-brand `MY BEST OFER`
 * gift cards and leisure venues like Hot Cinema / Holmes Place).
 */
export function inferMallDealCategories(deal) {
  const out = new Set(mapAzrieliCategories(deal.category ? [deal.category] : []));
  const text = `${deal.store ?? ''} ${deal.title ?? ''}`;
  if (/golf\s*&\s*co|soltam|סולתם|food\s*appeal|פוד\s*אפיל|כלי\s*בית|ורדינון|נעמן/i.test(text)) {
    out.add('home');
  }
  if (/golf|castro|קסטרו|אקסטרא|extra\s*retail|itay|mega\s*sport|מגה\s*ספורט|jack\s*kuba|ג['’]אמפ|jump|עונות/i.test(text)) {
    out.add('fashion');
  }
  if (/סטימצקי|steimatzky|צומת\s*ספרים/i.test(text)) {
    out.add('books');
  }
  if (/cinema|קולנוע|holmes\s*place|הולמס\s*פלייס|פעלטון|מציאות\s*מדומה|ספא|הופע|מופע|סטנדאפ/i.test(text)) {
    out.add('leisure');
  }
  return [...out];
}

/** Verified categories for existing mall-linked merchants that shipped without one. */
const KNOWN_MALL_MERCHANT_CATEGORIES = {
  easy_9117245: ['fashion'],
  unmapped_rebar: ['dining'],
  unmapped_ארקפה: ['dining'],
  unmapped_פעלטון: ['leisure'],
  unmapped_yolo: ['home', 'leisure'],
};

/**
 * Deterministically parse a MyOfer deal into a strict `Benefit`, or null when no
 * unambiguous saving/rate is stated.
 */
export function parseMyOferDealToBenefit({ deal, mall, merchantId, merchantName, now }) {
  const title = deal.title;
  const subtitle = deal.subtitle ?? '';
  const terms = deal.terms ?? '';
  if (!title) return null;
  if (deal.valid_until && new Date(deal.valid_until) < now) return null;

  let type = null;
  let value = null;
  let minSpend = null;
  let requiresVoucher = deal.type === 0 || deal.type === 2 ? true : null;

  // 1. Discounted gift card: "גיפט קארד של קבוצת GOLF ב-₪80 בשווי ₪100"
  const gc =
    /ב-?\s*₪?\s*([\d,]+(?:\.\d+)?)\s*₪?\s*בשווי\s*₪?\s*([\d,]+(?:\.\d+)?)/.exec(title);
  if (gc) {
    const pay = parseNum(gc[1]);
    const face = parseNum(gc[2]);
    const saving = Math.round((face - pay) * 100) / 100;
    if (Number.isFinite(saving) && saving > 0 && face > 0) {
      type = 'gift_card';
      value = saving;
      minSpend = face;
      requiresVoucher = true;
    }
  }

  // 2. Price delta: "ב-₪19 במקום ₪33" / "ב-₪3.40 ל-100 גר' במקום ₪5.50"
  if (!type) {
    const delta =
      /ב-?\s*₪?\s*([\d,]+(?:\.\d+)?)\s*(?:₪|ש["״']ח)?(?:\s+ל-[^ב]+)?\s*במקום\s*₪?\s*([\d,]+(?:\.\d+)?)/.exec(
        title,
      );
    if (delta) {
      const pay = parseNum(delta[1]);
      const orig = parseNum(delta[2]);
      const saving = Math.round((orig - pay) * 100) / 100;
      if (Number.isFinite(saving) && saving > 0) {
        type = 'fixed';
        value = saving;
      }
    }
  }

  // 3. Spend-and-pay: "קנה ב-₪500, שלם ₪350"
  if (!type) {
    const spendPay =
      /קנה\s+ב-?\s*₪?\s*([\d,]+(?:\.\d+)?)\s*₪?\s*,?\s*שלם\s*₪?\s*([\d,]+(?:\.\d+)?)/.exec(
        title,
      );
    if (spendPay) {
      const basket = parseNum(spendPay[1]);
      const pay = parseNum(spendPay[2]);
      const saving = Math.round((basket - pay) * 100) / 100;
      if (Number.isFinite(saving) && saving > 0 && basket > 0) {
        type = 'fixed';
        value = saving;
        minSpend = basket;
      }
    }
  }

  // 4. BOGO: "1+1" or "2+2 מתנה"
  if (!type && /(?:^|\s)(?:1\s*\+\s*1|2\s*\+\s*2\s*מתנה)(?:\s|$)/.test(title)) {
    type = 'bogo';
    value = 1;
  }

  // 5. Percentage off (never 2nd-item-only or "על היתרה" / club-triple promos)
  if (!type && !/פריט שני|על הפריט השני|הזוג השני|זוג שני|ספר שני|הנחת מועדון/.test(title)) {
    const pct = /(?:עד\s*)?(\d+(?:\.\d+)?)\s*%\s*הנחה/.exec(title);
    if (pct) {
      const rate = Number(pct[1]);
      if (Number.isFinite(rate) && rate > 0 && rate <= 100) {
        type = 'percent';
        value = rate;
      }
    }
  }

  if (!type || value == null) return null;

  const combined = `${title} ${subtitle} ${terms}`;
  const stacksWithClub = /כולל כפל מבצעים|בנוסף להנחות הקיימות/.test(combined)
    ? true
    : /אין כפל מבצעים|ללא כפל מבצעים|לא כולל כפל מבצעים/.test(combined)
      ? false
      : null;

  const usageLimit = /מימוש אחד ללקוח|מוגבל להטבה אחת|קופון אחד ללקוח/.test(terms)
    ? 'הטבה אחת ללקוח'
    : null;

  const prefix =
    type === 'gift_card'
      ? `שובר MyOfer (${mall.shortHe})`
      : deal.type === 2
        ? `קופון MyOfer (${mall.shortHe})`
        : `מבצע ${mall.shortHe}`;
  const detail = subtitle ? `${title} — ${subtitle}` : title;
  const rawTextSummary =
    type === 'fixed' || type === 'gift_card'
      ? `${prefix}: ${detail} (חיסכון ₪${value})`
      : `${prefix}: ${detail}`;

  return {
    id: `${mall.venueId}_ofer_${deal.id}`,
    program_id: 'public',
    merchant_id: merchantId,
    merchant_name: merchantName,
    google_place_id: null,
    type,
    value,
    conditions: {
      min_spend: minSpend,
      max_discount: null,
      valid_days: null,
      valid_hours: null,
      channel: 'in_store',
      stacks_with_club: stacksWithClub,
      exclusions: null,
      raw_text_summary: rawTextSummary,
      usage_limit: usageLimit,
      requires_voucher: requiresVoucher,
    },
    valid_from: null,
    valid_until: deal.valid_until,
    source_url: deal.source_url,
    last_verified_at: now.toISOString(),
    confidence_score: 0.95,
    reviewed_by_human: false,
  };
}

async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

async function fetchMyOferAllStores(slug) {
  const first = extractNextData(await fetchHtml(`https://myofer.co.il/malls/${slug}/stores?page=1`));
  const sp = first?.props?.pageProps ?? {};
  const maxPages = Number(sp.maxPagesForStores ?? 1);
  const all = [...(sp.entities ?? [])];
  for (let p = 2; p <= maxPages; p += 1) {
    const next = extractNextData(await fetchHtml(`https://myofer.co.il/malls/${slug}/stores?page=${p}`));
    all.push(...(next?.props?.pageProps?.entities ?? []));
  }
  const seen = new Set();
  return all
    .filter((s) => s?.id != null && !seen.has(s.id) && seen.add(s.id))
    .map((s) => ({
      store_id: String(s.id),
      title: String(s.name ?? '').trim(),
      brand_title: String(s.metaTitle ?? '')
        .replace(/עופר גרנד קניון חיפה|חוצות המפרץ אאוטלט|עופר הקריון קריית ביאליק/g, '')
        .trim() || null,
      search_words: [],
      categories: s.category?.title ? [s.category.title] : [],
    }));
}

async function fetchCinemallStores() {
  const xml = await fetchHtml('https://cinemall.co.il/business-sitemap.xml');
  return [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => {
    const slug = decodeURIComponent(m[1])
      .replace(/^https?:\/\/cinemall\.co\.il\/עסק\//, '')
      .replace(/\/$/, '');
    const title = slug.replace(/-/g, ' ').trim();
    return { store_id: slug, title, brand_title: null, search_words: [], categories: [] };
  });
}

function buildHaifaReport({ venues, merchants, benefits, storeCounts, now }) {
  const haifaVenueIds = [
    'azrieli_haifa',
    'grand_kanyon_haifa',
    'hutzot_hamifratz',
    'kiryon_kiryat_bialik',
    'cinemall_haifa',
  ];
  const userSet = new Set(USER_WALLET_PROGRAMS);
  const merchantById = new Map(merchants.map((m) => [m.id, m]));

  const lines = [
    '# Haifa & Krayot Malls — Coverage Report (Kranot, Cal, Max, Teachers + Public)',
    '',
    `Generated on \`${now.toISOString().slice(0, 10)}\` from official \`robots.txt\`-allowed directories (\`azrielimalls.co.il\`, \`myofer.co.il\`, \`cinemall.co.il\`).`,
    '',
    '## Summary Across All 5 Haifa / Krayot Malls',
    '',
    '| Mall | Venue ID | Official Stores | Linked Merchants | Live Offers (Your Cards + Public) | Live Card Offers | Live Public Mall Offers |',
    '|---|---|---:|---:|---:|---:|---:|',
  ];

  const mallDetails = [];
  for (const vid of haifaVenueIds) {
    const venue = venues.find((v) => v.id === vid);
    if (!venue) continue;
    const inVenue = merchants.filter(
      (m) =>
        (m.venue_ids ?? []).includes(vid) ||
        (m.branches ?? []).some((b) => distanceMeters(venue, b) <= venue.radius_m),
    );
    const inIds = new Set(inVenue.map((m) => m.id));
    const liveAll = benefits.filter((b) => inIds.has(b.merchant_id) && isBenefitLive(b, now));
    const liveUser = liveAll.filter((b) => userSet.has(b.program_id));
    const liveUserCard = liveUser.filter((b) => b.program_id !== 'public');
    const livePublic = liveUser.filter((b) => b.program_id === 'public');

    // Deduplicate card offers that list the same deal under parent+child cards (e.g. max + max_back + max_tmura)
    const distinctCardStores = new Set(liveUserCard.map((b) => b.merchant_id)).size;
    const distinctPubStores = new Set(livePublic.map((b) => b.merchant_id)).size;

    lines.push(
      `| ${venue.name} | \`${vid}\` | ${storeCounts[vid] ?? '—'} | ${inVenue.length} | **${liveUser.length}** | ${liveUserCard.length} (${distinctCardStores} merchants) | ${livePublic.length} (${distinctPubStores} stores) |`,
    );
    mallDetails.push({ venue, liveUserCard, livePublic });
  }

  // Card status table
  lines.push(
    '',
    '## Your Cards & Clubs Status',
    '',
    '| Card / Club | Program ID | Catalog Status | Live Offers (Total) | Live in Haifa Malls | Notes |',
    '|---|---|---|---:|---:|---|',
  );
  const haifaMerchantIds = new Set();
  for (const vid of haifaVenueIds) {
    const venue = venues.find((v) => v.id === vid);
    if (!venue) continue;
    for (const m of merchants) {
      if ((m.venue_ids ?? []).includes(vid) || (m.branches ?? []).some((b) => distanceMeters(venue, b) <= venue.radius_m)) {
        haifaMerchantIds.add(m.id);
      }
    }
  }
  const cardMeta = [
    ['Max', 'max', 'Open (`max.co.il`)', 'Tsomet Sfarim 5%, Mr. Pretzels 10%, HOT Cinema 1+1, Movieland, Haifa Cinematheque'],
    ['Max Back', 'max_back', 'Open (`max.co.il`)', 'Inherits Max + MyMAX offers'],
    ['My MAX', 'my_max', 'Open (`max.co.il`)', 'Inherits Max'],
    ['Max Kranot (קרנות)', 'max_kranot', 'Open (`max.co.il/cards/kranot`)', 'Inherits Max + Movieland + Haifa Cinematheque'],
    ['Max Tmura (ארגון המורים)', 'max_tmura', 'Open (`max.co.il/cards/tmura`)', 'Irgun HaMorim credit card; inherits Max + Mr. Pretzels 10% + Tsomet Sfarim 5% + Movieland'],
    ['Cal (כאל)', 'cal', 'Open (`cal-online.co.il`)', '10% cashback at McDonald\'s, Urbanica, Domino\'s, TOPTEN, rebar'],
    ['Cash Cal Pro', 'cal_cash_pro', 'Open (`cal-online.co.il`)', 'Inherits Cal + 1%–1.25% cashback'],
    ['Cal Extra', 'calextra_discounts', 'Open (`cal-online.co.il`)', 'Dream Card ₪245/₪300, H&M ₪269/₪300, Shilav ₪69/₪100, Crazy Line ₪169/₪200, Infinity (Vardinon/Naaman) ₪120/₪150, Burgeranch, Domino\'s'],
    ['Kranot HaShotrim Portal', 'shotrim', 'Blocked (`kranot.org.il` HTTP 403)', '70 older easy.co.il rows stale (2026-09-10); bot-blocked — not bypassed'],
    ['Kranot Hatavot Portal', 'amit_kranot_benefits_card', 'Blocked (`kranot.org.il` HTTP 403)', '54 older easy.co.il rows stale (2026-09-10); bot-blocked — not bypassed'],
    ['Irgun HaMorim Portal', 'irgoon_hamorim_benefits', 'Blocked (`igm.org.il` HTTP 403)', '12 older rows stale (2026-09-10); Max Tmura card covers active Max offers'],
    ['Ashmoret (הסתדרות המורים)', 'ashmoret_membership', 'Blocked (`ashmoret-itu.co.il` Cloudflare 403)', '99 older easy.co.il rows stale (2026-09-10); Cloudflare-walled — not bypassed'],
    ['Public Mall Deals & Gift Cards', 'public', 'Open (`azrielimalls.co.il` + `myofer.co.il`)', 'Azrieli Haifa coupons/sales + MyOfer 20%–30% Golf/Castro/Steimatzky/Tsomet/Food Appeal/Mega Sport gift cards & coupons'],
  ];
  for (const [label, pid, status, note] of cardMeta) {
    const liveAll = benefits.filter((b) => b.program_id === pid && isBenefitLive(b, now));
    const liveHaifa = liveAll.filter((b) => haifaMerchantIds.has(b.merchant_id));
    lines.push(`| ${label} | \`${pid}\` | ${status} | ${liveAll.length} | ${liveHaifa.length} | ${note} |`);
  }

  for (const { venue, liveUserCard, livePublic } of mallDetails) {
    lines.push('', `## ${venue.name} (\`${venue.id}\`)`, '');
    const cardByM = new Map();
    for (const b of liveUserCard) {
      const e = cardByM.get(b.merchant_id) ?? { name: merchantById.get(b.merchant_id)?.name ?? b.merchant_name, progs: new Set(), sample: b.conditions.raw_text_summary };
      e.progs.add(b.program_id);
      cardByM.set(b.merchant_id, e);
    }
    lines.push(`### Your Card Offers (${cardByM.size} merchants, ${liveUserCard.length} rows)`, '');
    for (const e of cardByM.values()) {
      lines.push(`- **${e.name}** (\`${[...e.progs].join(', ')}\`) — ${e.sample}`);
    }
    lines.push('', `### Live Public Mall Offers (${livePublic.length})`, '');
    if (livePublic.length === 0) {
      lines.push('_No public coupon feed on this mall\'s website._');
    } else {
      for (const b of livePublic.slice(0, 20)) {
        const until = b.valid_until ? ` *(until ${b.valid_until.slice(0, 10)})*` : '';
        lines.push(`- **${b.merchant_name}** — ${b.conditions.raw_text_summary}${until}`);
      }
      if (livePublic.length > 20) lines.push(`- _…plus ${livePublic.length - 20} more live public offers._`);
    }
  }

  return `${lines.join('\n')}\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const argVal = (flag, fallback) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : fallback;
  };
  const doSync = args.includes('--sync');
  const doWrite = args.includes('--write');
  const reportPath = argVal('--write-report', null);
  const now = new Date();

  const [rawMerchants, benefits, venues] = await Promise.all([
    readFile('data/merchants.json', 'utf8').then(JSON.parse),
    readFile('data/benefits.json', 'utf8').then(JSON.parse),
    readFile('data/venues.json', 'utf8').then(JSON.parse),
  ]);

  let merchants = rawMerchants;
  let nextBenefits = benefits;
  let merchantsDirty = false;
  let benefitsDirty = false;

  const ensureInVenue = (merchant, mall, radiusM) => {
    let changed = false;
    if (!merchant.venue_ids.includes(mall.venueId)) {
      merchant.venue_ids.push(mall.venueId);
      changed = true;
    }
    const branches = merchant.branches ?? (merchant.branches = []);
    if (!branches.some((br) => distanceMeters(mall, br) <= radiusM)) {
      branches.push({ lat: mall.lat, lng: mall.lng, city: mall.city });
      changed = true;
    }
    return changed;
  };

  // Fetch all 3 MyOfer malls + Cinemall in parallel
  const [oferResults, cineStores] = await Promise.all([
    Promise.all(
      MYOFER_HAIFA_MALLS.map(async (mall) => {
        const [rootHtml, stores] = await Promise.all([
          fetchHtml(`https://myofer.co.il/malls/${mall.slug}`),
          fetchMyOferAllStores(mall.slug),
        ]);
        const deals = parseMyOferDeals(extractNextData(rootHtml));
        return { mall, stores, deals };
      }),
    ),
    fetchCinemallStores(),
  ]);

  const storeCounts = { azrieli_haifa: 153, cinemall_haifa: cineStores.length };
  for (const r of oferResults) storeCounts[r.mall.venueId] = r.stores.length;

  if (doSync) {
    const merchantById = new Map(merchants.map((m) => [m.id, m]));
    const merchantByLoose = new Map();
    for (const m of merchants) {
      const k = looseNorm(m.name);
      if (!merchantByLoose.has(k)) merchantByLoose.set(k, []);
      merchantByLoose.get(k).push(m);
    }

    let linked = 0;
    let promoted = 0;

    // 1. Add real Haifa coordinates to Cinematheque Haifa (Shderot HaNassi 142)
    const cineHaifa = merchantById.get('cinematheque_haifa');
    if (cineHaifa) {
      const branches = cineHaifa.branches ?? (cineHaifa.branches = []);
      if (!branches.some((b) => distanceMeters({ lat: 32.8029, lng: 34.9849 }, b) <= 200)) {
        branches.push({ lat: 32.8029, lng: 34.9849, city: 'חיפה' });
        merchantsDirty = true;
      }
    }

    // Backfill verified categories on mall-linked merchants that lacked one
    for (const [mid, cats] of Object.entries(KNOWN_MALL_MERCHANT_CATEGORIES)) {
      const m = merchantById.get(mid);
      if (m && (!m.categories || m.categories.length === 0)) {
        m.categories = [...cats];
        merchantsDirty = true;
      }
    }

    // 2. Link existing merchants & promote verified unmapped merchants across all 4 malls
    const mallBatches = [
      ...oferResults.map((r) => ({ mall: r.mall, stores: r.stores })),
      { mall: CINEMALL_HAIFA, stores: cineStores },
    ];
    for (const { mall, stores } of mallBatches) {
      const venue = venues.find((v) => v.id === mall.venueId);
      if (!venue) throw new Error(`Missing venue ${mall.venueId} in data/venues.json`);

      for (const store of stores) {
        for (const m of matchStoreToMerchants(store, merchantByLoose)) {
          if (ensureInVenue(m, mall, venue.radius_m)) {
            linked += 1;
            merchantsDirty = true;
          }
        }
      }

      for (const promo of HAIFA_UNMAPPED_PROMOTIONS[mall.venueId] ?? []) {
        const existing = merchantById.get(promo.id);
        if (existing) {
          if (ensureInVenue(existing, mall, venue.radius_m)) {
            linked += 1;
            merchantsDirty = true;
          }
        } else {
          const created = {
            id: promo.id,
            name: promo.name,
            domains: [],
            venue_ids: [mall.venueId],
            branches: [{ lat: mall.lat, lng: mall.lng, city: mall.city }],
            categories: promo.categories,
            label: promo.label,
          };
          merchants.push(created);
          merchantById.set(created.id, created);
          promoted += 1;
          merchantsDirty = true;
        }
      }
    }

    // 3. Sync MyOfer public deals & gift cards onto mall-scoped `<venueId>_ofer_<storeId>` merchants
    const activeScopedIds = new Set();
    const incomingDeals = [];
    let createdScoped = 0;

    for (const { mall, deals } of oferResults) {
      const venue = venues.find((v) => v.id === mall.venueId);
      for (const deal of deals) {
        const probe = parseMyOferDealToBenefit({
          deal,
          mall,
          merchantId: '__probe__',
          merchantName: deal.store || 'probe',
          now,
        });
        if (!probe) continue;

        const scopedId = `${mall.venueId}_ofer_${deal.store_id}`;
        activeScopedIds.add(scopedId);
        const dealCats = inferMallDealCategories(deal);
        let m = merchantById.get(scopedId);
        if (!m) {
          const storeLabel = deal.store || 'MyOfer';
          m = {
            id: scopedId,
            name: `${storeLabel} (${mall.shortHe})`,
            domains: [],
            venue_ids: [mall.venueId],
            branches: [{ lat: mall.lat, lng: mall.lng, city: mall.city }],
            categories: dealCats,
            label: deal.category ?? mall.shortHe,
          };
          merchants.push(m);
          merchantById.set(scopedId, m);
          createdScoped += 1;
          merchantsDirty = true;
        } else {
          if (ensureInVenue(m, mall, venue.radius_m)) merchantsDirty = true;
          const prevCats = m.categories ?? (m.categories = []);
          for (const c of dealCats) {
            if (!prevCats.includes(c)) {
              prevCats.push(c);
              merchantsDirty = true;
            }
          }
        }

        const benefit = parseMyOferDealToBenefit({
          deal,
          mall,
          merchantId: m.id,
          merchantName: m.name,
          now,
        });
        if (benefit) incomingDeals.push(benefit);
      }
    }

    const oferPrefixes = MYOFER_HAIFA_MALLS.map((m) => `${m.venueId}_ofer_`);
    const kept = benefits.filter(
      (b) => !(b.program_id === 'public' && oferPrefixes.some((p) => b.id.startsWith(p))),
    );
    const prevCount = benefits.length - kept.length;
    nextBenefits = [...kept, ...incomingDeals];
    benefitsDirty = true;

    const referencedIds = new Set(nextBenefits.map((b) => b.merchant_id));
    const beforeLen = merchants.length;
    merchants = merchants.filter((m) => {
      if (oferPrefixes.some((p) => m.id.startsWith(p)) && !activeScopedIds.has(m.id) && !referencedIds.has(m.id)) {
        return false;
      }
      return true;
    });
    if (merchants.length !== beforeLen) merchantsDirty = true;

    console.log(
      `haifa malls sync: linked=${linked}, promoted=${promoted}, myofer public offers ${prevCount} -> ${incomingDeals.length} (+${createdScoped} scoped merchants)`,
    );
  }

  if (doWrite) {
    if (merchantsDirty) {
      await writeFile('data/merchants.json', `${JSON.stringify(merchants, null, 2)}\n`, 'utf8');
      console.log(`wrote data/merchants.json (${merchants.length} merchants)`);
    }
    if (benefitsDirty) {
      await writeFile('data/benefits.json', `${JSON.stringify(nextBenefits, null, 2)}\n`, 'utf8');
      console.log(`wrote data/benefits.json (${nextBenefits.length} benefits)`);
    }
  } else if (doSync) {
    console.log('dry run — pass --write to apply');
  }

  const md = buildHaifaReport({ venues, merchants, benefits: nextBenefits, storeCounts, now });
  if (reportPath) {
    const abs = resolve(reportPath);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, md, 'utf8');
    console.log(`wrote report -> ${reportPath}`);
  } else {
    console.log(`\n${md}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
