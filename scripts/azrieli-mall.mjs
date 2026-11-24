#!/usr/bin/env node
/**
 * Azrieli mall directory, coverage audit, and live public-coupon sync.
 *
 * Reads ONLY paths allowed by `azrielimalls.co.il/robots.txt`:
 *   - `/malls/<slug>/stores`   (store directory, brands, search aliases, categories)
 *   - `/malls/<slug>/coupons`  (mall-specific public coupons with exact dates & terms)
 *   - `/offers`                (chain-wide & mall-specific sales)
 * Never touches `/map`, `/login`, or `/personal-area`.
 *
 * Mall-exclusive coupons and sales attach to mall-scoped merchants
 * (`<venueId>_brand_<brandId>`, e.g. `"מקדונלד'ס (עזריאלי חיפה)"`) whose
 * `venue_ids` and `branches` contain ONLY that mall — so an Azrieli Tel Aviv
 * coupon never leaks into Azrieli Haifa or Grand Canyon Haifa.
 *
 * Modes:
 *   node scripts/azrieli-mall.mjs --mall haifa                         # dry-run report
 *   node scripts/azrieli-mall.mjs --mall haifa --sync-merchants --sync-coupons --write
 *   node scripts/azrieli-mall.mjs --mall tel-aviv --sync-merchants --sync-coupons --write --write-report docs/azrieli-tlv-coverage.md
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ORIGIN = 'https://www.azrielimalls.co.il';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

/** Supported Azrieli malls mapped to tracked `data/venues.json` ids. */
export const AZRIELI_MALLS = {
  'tel-aviv': {
    mallId: 1,
    slug: 'tel-aviv',
    venueId: 'azrieli_tlv',
    shortHe: 'עזריאלי ת״א',
    city: 'תל אביב יפו',
    lat: 32.0741,
    lng: 34.7922,
  },
  haifa: {
    mallId: 9,
    slug: 'haifa',
    venueId: 'azrieli_haifa',
    shortHe: 'עזריאלי חיפה',
    city: 'חיפה',
    lat: 32.7897,
    lng: 34.9652,
  },
  ayalon: {
    mallId: 3,
    slug: 'ayalon',
    venueId: 'ayalon_mall',
    shortHe: 'עזריאלי איילון',
    city: 'רמת גן',
    lat: 32.0846,
    lng: 34.8003,
  },
  jerusalem: {
    mallId: 4,
    slug: 'jerusalem',
    venueId: 'malha_mall',
    shortHe: 'עזריאלי ירושלים',
    city: 'ירושלים',
    lat: 31.7513,
    lng: 35.1877,
  },
};

/** Byte-for-byte the app's rule (packages/extraction/src/store.ts). */
export const appNorm = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s'"׳״־-]+/g, '');

/** Looser key used only for cross-referencing mall store titles against catalog names. */
export const looseNorm = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s'"׳״־\-–.,&!/()’]+/g, '');

/**
 * Hand-verified spelling bridges between mall store titles and existing
 * `data/merchants.json` names (Hebrew/English or sub-brand variants).
 * Every key and target MUST already be `looseNorm`'d (enforced by tests).
 */
export const VERIFIED_STORE_ALIASES = new Map([
  ['aldo', ['נעליאלדו']],
  ['flyingtigercopenhagen', ['flyingtiger']],
  ['legostorepopup', ['לגוסטור']],
  ['בורגרקינג', ['ברגרקינג']],
  ['בורגרראנץ', ['בורגראנץ']],
  ['מחסניחשמלדיגיטל', ['מחסניחשמל']],
  ['מלוןקראוןפלאזה', ['קראוןפלזהסיטיסנטר']],
  ['הולמספלייס', ['הולמספלייסספא']],
  ['go', ['גוקנטינהאסייתית']],
  ['פרטנר', ['מרכזישירותפרטנר']],
  ['סמסונג', ['סמסונגסלולר', 'סאניתקשורתסמסונג']],
  ['samsung', ['סמסונגסלולר', 'סאניתקשורתסמסונג']],
  ['sweetime', ['סוויטטיים', 'sweetime']],
  ['גולדה', ['גולדה', 'גולדהגלידה']],
  ['ilmakiage', ['אילמקיאג']],
  ['sogood', ['סונול']],
  ['mangoנשים', ['mango']],
  ['hm', ['רשתחנויותhm']],
  ['שילב', ['שילב', 'רשתחנויותשילב']],
  ['בילבונג', ['billabong', 'גיפטקארדנטעןbillabong']],
  ['crazyline', ['קרייזיליין']],
  ['movieland', ['מובילנדכרטיסזוגיכיבודבמזנון']],
  ['castro', ['קסטרו']],
  ['castrohome', ['קסטרו']],
  ['hotcinema', ['הוטסינמהhotcinema']],
  ['mrpretzels', ['mrpretzels', 'מרפרעצל']],
  ['dominospizza', ['דומינוס', 'דומינוספיצה']],
  ['mcdonalds', ['מקדונלדס']],
  ['mcdonaldsכשר', ['מקדונלדס']],
  ['urbanica', ['אורבניקה']],
  ['urbanicastation', ['אורבניקה']],
  ['laline', ['ללין']],
  ['magnolia', ['מגנוליה']],
  ['steimatzky', ['סטימצקי']],
  ['golf', ['golf']],
  ['golfco', ['golfco']],
  ['golfkids', ['golfkids']],
  ['גולף', ['golf']],
  ['גולףkids', ['golfkids']],
  ['erroca', ['erroca']],
  ['errocabysuperpharm', ['erroca']],
  ['americaneagle', ['אמריקןאיגל']],
  ['delta', ['דלתא']],
  ['cafecafe', ['קפהקפה']],
  ['rebarמשקאותבריאות', ['rebar']],
  ['טופטן', ['topten']],
]);

const SHARED_PROMOTIONS = {
  hm: { id: 'unmapped_רשת_חנויות_h_m', name: 'רשת חנויות H&M', categories: ['fashion'], label: 'רשת אופנה' },
  oshi: { id: 'unmapped_אושי_אושי', name: 'אושי אושי', categories: ['dining'], label: 'רשת מסעדות סושי' },
  magnolia: { id: 'unmapped_מגנוליה', name: 'מגנוליה', categories: ['fashion'], label: 'רשת תכשיטים' },
  shilav: { id: 'unmapped_רשת_חנויות_שילב', name: 'רשת חנויות שילב', categories: ['fashion'], label: 'רשת מוצרי תינוקות' },
  samsung: { id: 'unmapped_סאני_תקשורת_סמסונג', name: 'סאני תקשורת - סמסונג', categories: ['electronics'], label: 'סלולר ואלקטרוניקה' },
  burgeranch: { id: 'unmapped_בורגראנץ', name: "בורגראנץ'", categories: ['dining'], label: 'רשת המבורגריות' },
  calCashback5: {
    id: 'unmapped_מקדונלד_ס_אורבניקה_דומינוס_topten_ו_rebar',
    name: "מקדונלד'ס, אורבניקה, דומינוס, TOPTEN ו-rebar",
    categories: ['dining', 'fashion'],
    label: 'קאשבק ברשתות הקניון',
  },
  topten: { id: 'unmapped_topten', name: 'TOPTEN', categories: ['fashion'], label: 'רשת אקססוריז ותכשיטים' },
  billabongGc: { id: 'unmapped_גיפט_קארד_נטען_billabong', name: 'גיפט קארד נטען - billabong', categories: ['fashion'], label: 'רשת אופנה וגלישה' },
  dreamCardCal: {
    id: 'unmapped_קבוצת_dream_card',
    name: 'קבוצת DREAM CARD',
    categories: ['fashion', 'home', 'beauty'],
    label: 'תו קנייה לקבוצת FOX / Dream Card',
  },
  dreamCardMeshek: {
    id: 'unmapped_dream_card_gift_card',
    name: 'DREAM CARD GIFT CARD',
    categories: ['fashion', 'home', 'beauty'],
    label: 'גיפט קארד לקבוצת FOX / Dream Card',
  },
  buymeAll: {
    id: 'unmapped_buyme_all',
    name: 'BUYME ALL',
    categories: ['fashion', 'dining', 'home', 'beauty'],
    label: 'שובר רב-רשתי למימוש בחנויות הקניון',
  },
  crazyLine: { id: 'unmapped_קרייזי_ליין', name: 'קרייזי ליין', categories: ['fashion'], label: 'רשת אופנת נשים' },
  infinityCard: {
    id: 'unmapped_אינפיניטי_כארד',
    name: 'אינפיניטי כארד',
    categories: ['home', 'fashion'],
    label: 'תו קנייה ורדינון / נעמן / הום סטייל / בוניטה דה מאס',
  },
  movieland: {
    id: 'unmapped_מובילנד_כרטיס_זוגי_כיבוד_במזנון',
    name: 'מובילנד כרטיס זוגי + כיבוד במזנון',
    categories: ['leisure'],
    label: 'בית קולנוע Movieland',
  },
};

/**
 * Hand-verified `unmapped_*` merchant_ids in `data/benefits.json` belonging to
 * real physical stores (or verified multi-brand gift cards) inside each Azrieli mall.
 */
export const VERIFIED_UNMAPPED_PROMOTIONS = {
  azrieli_tlv: [
    SHARED_PROMOTIONS.hm,
    SHARED_PROMOTIONS.oshi,
    SHARED_PROMOTIONS.magnolia,
    SHARED_PROMOTIONS.shilav,
    SHARED_PROMOTIONS.samsung,
    SHARED_PROMOTIONS.burgeranch,
    SHARED_PROMOTIONS.calCashback5,
    SHARED_PROMOTIONS.topten,
    SHARED_PROMOTIONS.billabongGc,
    SHARED_PROMOTIONS.dreamCardCal,
    SHARED_PROMOTIONS.dreamCardMeshek,
    SHARED_PROMOTIONS.buymeAll,
  ],
  azrieli_haifa: [
    SHARED_PROMOTIONS.oshi,
    SHARED_PROMOTIONS.magnolia,
    SHARED_PROMOTIONS.shilav,
    SHARED_PROMOTIONS.burgeranch,
    SHARED_PROMOTIONS.calCashback5,
    SHARED_PROMOTIONS.topten,
    SHARED_PROMOTIONS.crazyLine,
    SHARED_PROMOTIONS.infinityCard,
    SHARED_PROMOTIONS.movieland,
    SHARED_PROMOTIONS.dreamCardCal,
    SHARED_PROMOTIONS.dreamCardMeshek,
    SHARED_PROMOTIONS.buymeAll,
  ],
};

/**
 * Hand-typed `venue_ids` entries proven absent from an official store directory
 * AND with no branch within the venue radius.
 */
export const VERIFIED_VENUE_REMOVALS = {
  azrieli_tlv: new Set(['ksp', 'terminalx', 'castro']),
};

const NAMED_ENTITIES = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

export function decodeHtml(html) {
  return String(html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z][a-z0-9]*);/gi, (whole, name) => NAMED_ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse Next.js App Router Flight chunks embedded in `self.__next_f.push([1,"..."])`.
 * Handles UTF-8 byte-counted `T<hexByteLen>,` text chunks referenced via `$<hexId>`.
 */
export function extractNextFlight(html) {
  const parts = [];
  const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      parts.push(JSON.parse(`"${m[1]}"`));
    } catch {
      parts.push(m[1]);
    }
  }
  const buf = Buffer.from(parts.join(''), 'utf8');
  const textRefs = new Map();
  const jsonChunks = [];

  let pos = 0;
  while (pos < buf.length) {
    while (pos < buf.length && (buf[pos] === 0x0a || buf[pos] === 0x0d)) pos += 1;
    if (pos >= buf.length) break;

    const colon = buf.indexOf(0x3a, pos);
    if (colon === -1) break;
    const id = buf.subarray(pos, colon).toString('utf8');
    if (!/^[0-9a-f]+$/i.test(id)) {
      const nl = buf.indexOf(0x0a, pos);
      pos = nl === -1 ? buf.length : nl + 1;
      continue;
    }

    const afterColon = colon + 1;
    if (buf[afterColon] === 0x54 /* 'T' */) {
      const comma = buf.indexOf(0x2c, afterColon + 1);
      if (comma !== -1 && comma - afterColon <= 12) {
        const hexLen = buf.subarray(afterColon + 1, comma).toString('ascii');
        if (/^[0-9a-f]+$/i.test(hexLen)) {
          const byteLen = Number.parseInt(hexLen, 16);
          const payloadStart = comma + 1;
          const payloadEnd = Math.min(buf.length, payloadStart + byteLen);
          textRefs.set(`$${id}`, buf.subarray(payloadStart, payloadEnd).toString('utf8'));
          pos = payloadEnd;
          continue;
        }
      }
    }

    const nl = buf.indexOf(0x0a, afterColon);
    const lineEnd = nl === -1 ? buf.length : nl;
    const raw = buf.subarray(afterColon, lineEnd).toString('utf8');
    if (raw.startsWith('[') || raw.startsWith('{')) {
      try {
        jsonChunks.push({ id, data: JSON.parse(raw) });
      } catch {
        // Ignore partial frames
      }
    }
    pos = lineEnd + 1;
  }

  const resolveRefs = (node) => {
    if (typeof node === 'string') return textRefs.get(node) ?? node;
    if (Array.isArray(node)) return node.map(resolveRefs);
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) out[k] = resolveRefs(v);
      return out;
    }
    return node;
  };

  return { textRefs, jsonChunks: jsonChunks.map((c) => ({ id: c.id, data: resolveRefs(c.data) })) };
}

function collectNodes(node, pred, out = []) {
  if (Array.isArray(node)) {
    for (const v of node) collectNodes(v, pred, out);
  } else if (node && typeof node === 'object') {
    if (pred(node)) out.push(node);
    for (const v of Object.values(node)) collectNodes(v, pred, out);
  }
  return out;
}

/** Extract stores, brands, and properly-keyed categories from `/malls/<slug>/stores`. */
export function parseStoresFromFlight(flight) {
  const holder = collectNodes(
    flight.jsonChunks,
    (o) => Array.isArray(o.stores) && Array.isArray(o.brands) && Array.isArray(o.categories),
  )[0];
  if (!holder) throw new Error('Could not find stores/brands/categories in Azrieli RSC payload');

  const brandById = new Map(holder.brands.map((b) => [String(b.id), b]));
  const categoriesByBrandId = new Map();
  for (const cat of holder.categories) {
    const brandIds = Array.isArray(cat.brands_idArr)
      ? cat.brands_idArr.map(String)
      : cat.brands_idArr && typeof cat.brands_idArr === 'object'
        ? Object.keys(cat.brands_idArr)
        : [];
    for (const bid of brandIds) {
      if (!categoriesByBrandId.has(bid)) categoriesByBrandId.set(bid, []);
      categoriesByBrandId.get(bid).push(cat.title);
    }
  }

  const stores = holder.stores.map((s) => {
    const brand = brandById.get(String(s.brand_id)) ?? null;
    const searchWords = String(brand?.search_words ?? '')
      .split(/[,،;|/]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2);
    return {
      store_id: String(s.id),
      brand_id: String(s.brand_id),
      title: String(s.title ?? '').trim(),
      brand_title: brand?.title ? String(brand.title).trim() : null,
      search_words: searchWords,
      categories: categoriesByBrandId.get(String(s.brand_id)) ?? [],
      multi_azrieli_discount: Number(brand?.multi_azrieli_discount ?? 0) || 0,
      malls_array: Array.isArray(brand?.malls_array) ? brand.malls_array.map(Number) : [],
    };
  });

  return { stores, brandById, categories: holder.categories };
}

/** Extract deduplicated mall coupons from `/malls/<slug>/coupons`. */
export function parseCouponsFromFlight(flight, mallSlug) {
  const nodes = collectNodes(
    flight.jsonChunks,
    (o) => o.item && o.trackingProps?.item_type === 'coupon' && o.item.id != null,
  );
  const byId = new Map();
  for (const n of nodes) {
    const it = n.item;
    const id = String(it.id);
    if (byId.has(id)) continue;
    const validFrom = Number(it.valid_from_ts)
      ? new Date(Number(it.valid_from_ts) * 1000).toISOString()
      : null;
    const validUntil = Number(it.valid_until_ts)
      ? new Date(Number(it.valid_until_ts) * 1000).toISOString()
      : null;
    byId.set(id, {
      id,
      brand_id: String(it.brand_id ?? ''),
      store: String(n.trackingProps?.item_store ?? '').trim(),
      title: decodeHtml(it.title || n.trackingProps?.item_name || ''),
      terms: decodeHtml(it.terms ?? ''),
      valid_from: validFrom,
      valid_until: validUntil,
      source_url: `${ORIGIN}/malls/${mallSlug}/coupons/${id}`,
    });
  }
  return [...byId.values()];
}

/** Extract deduplicated mall sales for `mallId` from `/offers`. */
export function parseSalesFromFlight(flight, mallId) {
  const nodes = collectNodes(
    flight.jsonChunks,
    (o) => o.item && o.trackingProps?.item_type === 'sale' && o.item.id != null,
  );
  const byId = new Map();
  for (const n of nodes) {
    const it = n.item;
    const id = String(it.id);
    if (byId.has(id)) continue;
    const malls = Array.isArray(it.malls_idArr) ? it.malls_idArr.map(Number) : [];
    if (!it.all_malls && !malls.includes(Number(mallId))) continue;
    const validFrom = Number(it.valid_from_ts)
      ? new Date(Number(it.valid_from_ts) * 1000).toISOString()
      : null;
    const validUntil = Number(it.valid_until_ts)
      ? new Date(Number(it.valid_until_ts) * 1000).toISOString()
      : null;
    byId.set(id, {
      id,
      brand_id: String(it.brand_id ?? n.brand?.id ?? ''),
      store: String(n.trackingProps?.item_store || n.brand?.title || '').trim(),
      title: decodeHtml(it.title || n.trackingProps?.item_name || ''),
      terms: decodeHtml(it.terms ?? it.description ?? ''),
      valid_from: validFrom,
      valid_until: validUntil,
      source_url: `${ORIGIN}/offers`,
    });
  }
  return [...byId.values()];
}

const parseNum = (s) => Number(String(s).replace(/,/g, ''));

/** Map Hebrew mall category labels to the closed `MerchantCategory` enum. */
export function mapAzrieliCategories(hebrewCategories) {
  const out = new Set();
  for (const c of hebrewCategories ?? []) {
    if (/מסעדות|קפה|מזון|מאפ|גליד|ממתק|פודיז/.test(c)) out.add('dining');
    if (/אופנ|הלבשה|הנעלה|תכשיט|תיקים|אקססוריז|משקפי|אופטיקה|הנעל|שעונים|בגדי|נעלי/.test(c)) out.add('fashion');
    if (/קוסמטיקה|יופי|בישום|טיפוח/.test(c)) out.add('beauty');
    if (/פארם/.test(c)) out.add('pharmacy');
    if (/חשמל|מחשבים|סלולר/.test(c)) out.add('electronics');
    if (/לבית|טקסטיל|כלי בית|ריהוט|מטבח/.test(c)) out.add('home');
    if (/ספרים|ציוד משרדי/.test(c)) out.add('books');
    if (/פנאי|מתנות|קולנוע|כושר|ילדים|תרבות|תינוקות|אטרקצ|מציאות מדומה|בידור|ספא|משחקי/.test(c)) out.add('leisure');
    if (/סופרמרקט/.test(c)) out.add('grocery');
  }
  return [...out];
}

/**
 * Deterministically parse an Azrieli coupon or sale into a Benefit, or null when
 * no unambiguous discount/saving is stated (never copies a shelf price as a saving).
 */
export function parseOfferToBenefit({ offer, kind, mall, merchantId, merchantName, now }) {
  const title = offer.title;
  const terms = offer.terms ?? '';
  if (!title) return null;
  if (offer.valid_until && new Date(offer.valid_until) < now) return null;

  let type = null;
  let value = null;
  let minSpend = null;

  // 1. Price delta: "ב-20 ₪ במקום 39-46 ₪" OR "ב-₪20 במקום ₪40"
  const delta =
    /ב-?\s*₪?\s*([\d,]+(?:\.\d+)?)\s*(?:₪|ש["״']ח)?(?:\s+ל-[^ב]+)?\s*במקום\s*₪?\s*([\d,]+(?:\.\d+)?)(?:\s*[-/]\s*₪?\s*[\d,]+(?:\.\d+)?)?\s*(?:₪|ש["״']ח)?/.exec(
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

  // 2. Spend-and-pay: "קנה ב-500 ₪, שלם 350 ₪" / "קנה ב-₪500, שלם ₪350"
  if (!type) {
    const spendPay =
      /קנה\s+ב-?\s*₪?\s*([\d,]+(?:\.\d+)?)\s*(?:₪|ש["״']ח)?\s*,?\s*שלם\s*₪?\s*([\d,]+(?:\.\d+)?)/.exec(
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

  // 3. BOGO: "1+1" or "2+2 מתנה"
  if (!type && /(?:^|\s)(?:1\s*\+\s*1|2\s*\+\s*2\s*מתנה)(?:\s|$)/.test(title)) {
    type = 'bogo';
    value = 1;
  }

  // 4. Gift card bonus: "מקבלים כרטיס DREAMCARD בשווי 100 ₪"
  if (!type) {
    const gc = /מקבלים\s+כרטיס\s+\S+\s+בשווי\s*₪?\s*([\d,]+(?:\.\d+)?)\s*₪?/.exec(title);
    if (gc) {
      const amount = parseNum(gc[1]);
      if (Number.isFinite(amount) && amount > 0) {
        type = 'gift_card';
        value = amount;
      }
    }
  }

  // 5. Percentage off (never 2nd-item-only promos like "פריט שני ב-60% הנחה")
  if (!type && !/פריט שני|על הפריט השני|ספר שני|זוג שני|הזוג השני/.test(title)) {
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

  const combined = `${title} ${terms}`;
  const stacksWithClub = /בנוסף להנחות הקיימות|כולל כפל מבצעים/.test(combined)
    ? true
    : /אין כפל מבצעים|לא כולל כפל מבצעים/.test(combined)
      ? false
      : null;

  let validDays = null;
  if (/בימים\s*א['׳"]?\s*[-–]\s*ה['׳"]?/.test(combined)) {
    validDays = [1, 2, 3, 4, 5];
  } else if (/לא כולל שישי/.test(combined)) {
    validDays = [1, 2, 3, 4, 5, 7];
  }

  const channel = /באתר או באפליקצי/.test(terms) ? 'both' : 'in_store';

  const usageLimit = /עד 2 קופונים ללקוח ברשתות שונות/.test(terms)
    ? 'מימוש אחד ברשת, עד 2 קופונים ללקוח ברשתות שונות'
    : /מוגבל להטבה אחת ללקוח/.test(terms)
      ? 'הטבה אחת ללקוח'
      : null;

  const exclusions = [];
  if (/לא כולל תן ביס וסיבוס|סיבוס\/ תן ביס/.test(terms)) exclusions.push('תן ביס וסיבוס');
  if (/לא תקף במשלוחים|אינו תקף במשלוחים/.test(terms)) exclusions.push('משלוחים');
  if (/לא תקף בתפריט לילה/.test(terms)) exclusions.push('תפריט לילה');
  if (/לא כולל המבורגר צמחוני/.test(terms)) exclusions.push('המבורגר צמחוני ווופר טבעוני');
  if (/לא כולל הטבות מועדון דרים קארד/.test(terms)) exclusions.push('הטבות מועדון דרים קארד');

  const prefix = kind === 'coupon' ? `קופון ${mall.shortHe}` : `מבצע ${mall.shortHe}`;
  const rawTextSummary =
    type === 'fixed' ? `${prefix}: ${title} (חיסכון ₪${value})` : `${prefix}: ${title}`;

  return {
    id: `${mall.venueId}_${kind}_${offer.id}`,
    program_id: 'public',
    merchant_id: merchantId,
    merchant_name: merchantName,
    google_place_id: null,
    type,
    value,
    conditions: {
      min_spend: minSpend,
      max_discount: null,
      valid_days: validDays,
      valid_hours: null,
      channel,
      stacks_with_club: stacksWithClub,
      exclusions: exclusions.length > 0 ? exclusions : null,
      raw_text_summary: rawTextSummary,
      usage_limit: usageLimit,
      requires_voucher: kind === 'coupon' ? true : null,
    },
    valid_from: offer.valid_from,
    valid_until: offer.valid_until,
    source_url: offer.source_url,
    last_verified_at: now.toISOString(),
    confidence_score: 0.95,
    reviewed_by_human: false,
  };
}

export function distanceMeters(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Check if a benefit is currently live (not stale, expired, rejected, or low-confidence). */
export function isBenefitLive(b, now) {
  const ageDays = (now - new Date(b.last_verified_at)) / 86_400_000;
  const staleLimit = b.program_id === 'public' ? 21 : 45;
  if (ageDays > staleLimit) return false;
  if (b.valid_from && new Date(b.valid_from) > now) return false;
  if (b.valid_until && new Date(b.valid_until) < now) return false;
  if (b.verification?.state === 'rejected') return false;
  if (b.confidence_score < 0.85 && !b.reviewed_by_human && b.verification?.state !== 'confirmed') {
    return false;
  }
  return true;
}

/** True when a merchant id is a mall-scoped coupon/sale bucket rather than a chain record. */
export const isMallScopedMerchantId = (id) =>
  /_brand_\d+$|_ofer_\d+$|^azrieli_brand_\d+$/.test(id);

/** Match a mall store record against canonical (non-mall-scoped) `data/merchants.json` entries. */
export function matchStoreToMerchants(store, merchantByLoose) {
  const candidates = new Set();
  for (const name of [store.title, store.brand_title, ...(store.search_words ?? [])].filter(Boolean)) {
    const key = looseNorm(name);
    if (!key) continue;
    candidates.add(key);
    for (const alias of VERIFIED_STORE_ALIASES.get(key) ?? []) candidates.add(alias);
  }

  const hits = new Map();
  const priority = new Set();
  for (const name of [store.title, store.brand_title].filter(Boolean)) {
    const key = looseNorm(name);
    if (!key) continue;
    priority.add(key);
    for (const alias of VERIFIED_STORE_ALIASES.get(key) ?? []) priority.add(alias);
  }
  for (const key of priority) {
    for (const m of merchantByLoose.get(key) ?? []) {
      if (!isMallScopedMerchantId(m.id)) hits.set(m.id, m);
    }
  }
  if (hits.size === 0) {
    for (const key of candidates) {
      for (const m of merchantByLoose.get(key) ?? []) {
        if (!isMallScopedMerchantId(m.id)) hits.set(m.id, m);
      }
    }
  }
  return [...hits.values()];
}

async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

function buildReportMarkdown({ mall, venue, stores, merchants, benefits, coupons, sales, now }) {
  const merchantById = new Map(merchants.map((m) => [m.id, m]));
  const merchantByLoose = new Map();
  for (const m of merchants) {
    const k = looseNorm(m.name);
    if (!merchantByLoose.has(k)) merchantByLoose.set(k, []);
    merchantByLoose.get(k).push(m);
  }
  const benefitsByMerchant = new Map();
  for (const b of benefits) {
    if (!benefitsByMerchant.has(b.merchant_id)) benefitsByMerchant.set(b.merchant_id, []);
    benefitsByMerchant.get(b.merchant_id).push(b);
  }

  const isInVenue = (m) =>
    (m.venue_ids ?? []).includes(venue.id) ||
    (m.branches ?? []).some((br) => distanceMeters(venue, br) <= venue.radius_m);

  const venueMerchants = merchants.filter(isInVenue);
  const venueMerchantIds = new Set(venueMerchants.map((m) => m.id));
  const venueBenefits = benefits.filter((b) => venueMerchantIds.has(b.merchant_id));
  const venueLiveBenefits = venueBenefits.filter((b) => isBenefitLive(b, now));
  const venueLivePublic = venueLiveBenefits.filter((b) => b.program_id === 'public');
  const venueLiveClub = venueLiveBenefits.filter((b) => b.program_id !== 'public');

  const liveByProgram = new Map();
  for (const b of venueLiveBenefits) {
    liveByProgram.set(b.program_id, (liveByProgram.get(b.program_id) ?? 0) + 1);
  }

  const rows = stores.map((s) => {
    const ms = matchStoreToMerchants(s, merchantByLoose);
    const scoped = merchantById.get(`${mall.venueId}_brand_${s.brand_id}`);
    const allMatched = scoped ? [...ms, scoped] : ms;
    const linked = allMatched.some(isInVenue);
    const allB = allMatched.flatMap((m) => benefitsByMerchant.get(m.id) ?? []);
    const liveB = allB.filter((b) => isBenefitLive(b, now));
    const liveClub = liveB.filter((b) => b.program_id !== 'public');
    const livePub = liveB.filter((b) => b.program_id === 'public');
    return { store: s, merchants: allMatched, linked, allB, liveB, liveClub, livePub };
  });

  const liveLinked = rows.filter((r) => r.linked && r.liveB.length > 0);
  const staleLinked = rows.filter((r) => r.linked && r.liveB.length === 0 && r.allB.length > 0);
  const unlinkedWithBenefits = rows.filter((r) => !r.linked && r.allB.length > 0);
  const noBenefits = rows.filter((r) => r.allB.length === 0);
  const multiStores = stores.filter((s) => s.multi_azrieli_discount > 0);

  const lines = [
    `# ${venue.name} — Coverage Report`,
    '',
    `Generated on \`${now.toISOString().slice(0, 10)}\` directly from \`${ORIGIN}/malls/${mall.slug}/stores\`, \`/malls/${mall.slug}/coupons\`, and \`/offers\` (all allowed by \`robots.txt\`).`,
    '',
    '## Summary',
    '',
    '| Metric | Count |',
    '|---|---:|',
    `| Official stores in ${venue.name} | ${stores.length} |`,
    `| Stores firing live benefits today (linked + fresh) | ${liveLinked.length} |`,
    `| Stores linked with stale-only benefits (need club refresh) | ${staleLinked.length} |`,
    `| Stores matched in catalog but NOT linked to \`${venue.id}\` | ${unlinkedWithBenefits.length} |`,
    `| Stores with 0 benefits in catalog | ${noBenefits.length} |`,
    `| Total linked merchants in \`${venue.id}\` (incl. mall-scoped coupons & multi-brand cards) | ${venueMerchants.length} |`,
    `| Live benefits at \`${venue.id}\` today (total / club / public) | ${venueLiveBenefits.length} (${venueLiveClub.length} club + ${venueLivePublic.length} public) |`,
    `| Live mall coupons & sales parsed from azrielimalls.co.il | ${coupons.length} coupons, ${sales.length} sales |`,
    `| Stores offering Multi-Azrieli Gift Card discount (5%–10%) | ${multiStores.length} |`,
    '',
    '## Live Benefits by Program',
    '',
    '| Program | Live offers |',
    '|---|---:|',
    ...[...liveByProgram.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([p, n]) => `| \`${p}\` | ${n} |`),
    '',
    `## 1. Stores Firing Live Benefits Today (${liveLinked.length})`,
    '',
    '| Store | Merchant ID(s) | Live Club | Live Public | Stale | Programs |',
    '|---|---|---:|---:|---:|---|',
    ...liveLinked
      .sort((a, b) => b.liveB.length - a.liveB.length)
      .map((r) => {
        const progs = [...new Set(r.liveB.map((b) => b.program_id))].slice(0, 5).join(', ');
        return `| ${r.store.title} | ${r.merchants.map((m) => `\`${m.id}\``).join(', ')} | ${r.liveClub.length} | ${r.livePub.length} | ${r.allB.length - r.liveB.length} | ${progs} |`;
      }),
    '',
    `## 2. Multi-Brand Cards & Vouchers Linked to \`${venue.id}\``,
    '',
    '| Merchant | Live Offers | Programs |',
    '|---|---:|---|',
    ...[
      'unmapped_קבוצת_dream_card',
      'unmapped_dream_card_gift_card',
      'unmapped_מקדונלד_ס_אורבניקה_דומינוס_topten_ו_rebar',
      'unmapped_אינפיניטי_כארד',
      'unmapped_buyme_all',
    ]
      .filter((id) => merchantById.has(id) && isInVenue(merchantById.get(id)))
      .map((id) => {
        const m = merchantById.get(id);
        const live = (benefitsByMerchant.get(id) ?? []).filter((b) => isBenefitLive(b, now));
        return `| ${m.name} (\`${id}\`) | ${live.length} | ${[...new Set(live.map((b) => b.program_id))].join(', ')} |`;
      }),
    '',
    `## 3. Linked Stores with Stale-Only Benefits (${staleLinked.length})`,
    '',
    staleLinked.map((r) => `- **${r.store.title}** (${r.allB.length} stale)`).join('\n') || '_None._',
    '',
    `## 4. Stores Matched in Catalog but Not Linked (${unlinkedWithBenefits.length})`,
    '',
    unlinkedWithBenefits
      .map((r) => `- **${r.store.title}** → ${r.merchants.map((m) => `\`${m.id}\``).join(', ')} (${r.allB.length} benefits)`)
      .join('\n') || '_None — all matched stores are linked._',
    '',
    `## 5. Stores with 0 Benefits in Catalog (${noBenefits.length})`,
    '',
    noBenefits
      .map((r) => {
        const multi = r.store.multi_azrieli_discount ? ` *(Multi-Azrieli ${r.store.multi_azrieli_discount}%)*` : '';
        return `- ${r.store.title}${multi}`;
      })
      .join('\n'),
    '',
  ];

  return `${lines.join('\n')}\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const argVal = (flag, fallback) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : fallback;
  };

  const mallSlug = argVal('--mall', 'tel-aviv');
  const mall = AZRIELI_MALLS[mallSlug];
  if (!mall) {
    console.error(`Unknown --mall "${mallSlug}". Supported: ${Object.keys(AZRIELI_MALLS).join(', ')}`);
    process.exit(1);
  }

  const doWrite = args.includes('--write');
  const syncMerchants = args.includes('--sync-merchants');
  const syncCoupons = args.includes('--sync-coupons');
  const reportPath = argVal('--write-report', null);
  const now = new Date();

  const [storesHtml, couponsHtml, offersHtml, rawMerchants, benefits, venues] = await Promise.all([
    fetchHtml(`${ORIGIN}/malls/${mall.slug}/stores`),
    fetchHtml(`${ORIGIN}/malls/${mall.slug}/coupons`),
    fetchHtml(`${ORIGIN}/offers`),
    readFile('data/merchants.json', 'utf8').then(JSON.parse),
    readFile('data/benefits.json', 'utf8').then(JSON.parse),
    readFile('data/venues.json', 'utf8').then(JSON.parse),
  ]);

  let merchants = rawMerchants;
  const venue = venues.find((v) => v.id === mall.venueId);
  if (!venue) throw new Error(`Venue ${mall.venueId} missing from data/venues.json`);

  const { stores } = parseStoresFromFlight(extractNextFlight(storesHtml));
  const coupons = parseCouponsFromFlight(extractNextFlight(couponsHtml), mall.slug);
  const sales = parseSalesFromFlight(extractNextFlight(offersHtml), mall.mallId);

  let merchantsDirty = false;
  let benefitsDirty = false;

  const rebuildLooseIndex = () => {
    const idx = new Map();
    for (const m of merchants) {
      const k = looseNorm(m.name);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(m);
    }
    return idx;
  };

  const ensureInMall = (merchant) => {
    let changed = false;
    if (!merchant.venue_ids.includes(mall.venueId)) {
      merchant.venue_ids.push(mall.venueId);
      changed = true;
    }
    const branches = merchant.branches ?? (merchant.branches = []);
    if (!branches.some((br) => distanceMeters(mall, br) <= venue.radius_m)) {
      branches.push({ lat: mall.lat, lng: mall.lng, city: mall.city });
      changed = true;
    }
    return changed;
  };

  if (syncMerchants) {
    const merchantById = new Map(merchants.map((m) => [m.id, m]));
    const merchantByLoose = rebuildLooseIndex();
    let linkedCount = 0;
    let promotedCount = 0;
    let removedCount = 0;

    const removals = VERIFIED_VENUE_REMOVALS[mall.venueId] ?? new Set();
    for (const id of removals) {
      const m = merchantById.get(id);
      if (!m) continue;
      const before = m.venue_ids.length;
      m.venue_ids = m.venue_ids.filter((v) => v !== mall.venueId);
      if (m.venue_ids.length !== before) {
        removedCount += 1;
        merchantsDirty = true;
      }
    }

    for (const store of stores) {
      for (const m of matchStoreToMerchants(store, merchantByLoose)) {
        if (ensureInMall(m)) {
          linkedCount += 1;
          merchantsDirty = true;
        }
      }
    }

    for (const promo of VERIFIED_UNMAPPED_PROMOTIONS[mall.venueId] ?? []) {
      const existing = merchantById.get(promo.id);
      if (existing) {
        if (ensureInMall(existing)) {
          linkedCount += 1;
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
        promotedCount += 1;
        merchantsDirty = true;
      }
    }

    console.log(
      `merchants sync (${mall.venueId}): linked=${linkedCount}, promoted=${promotedCount}, removed_false_positives=${removedCount}`,
    );
  }

  let nextBenefits = benefits;
  if (syncCoupons) {
    const merchantById = new Map(merchants.map((m) => [m.id, m]));
    const storeByBrandId = new Map(stores.map((s) => [s.brand_id, s]));
    const activeScopedIds = new Set();
    let createdScoped = 0;

    // Mall-exclusive coupons & sales always bind to a mall-scoped merchant so they
    // never leak into other malls where the same national chain has a branch.
    const resolveMallScopedMerchant = (offer) => {
      const store = storeByBrandId.get(offer.brand_id);
      const id = `${mall.venueId}_brand_${offer.brand_id}`;
      activeScopedIds.add(id);
      const existing = merchantById.get(id);
      const mappedCats = mapAzrieliCategories([
        ...(store?.categories ?? []),
        store?.title ?? '',
        offer.store ?? '',
      ]);
      if (existing) {
        if (ensureInMall(existing)) merchantsDirty = true;
        if ((!existing.categories || existing.categories.length === 0) && mappedCats.length > 0) {
          existing.categories = mappedCats;
          merchantsDirty = true;
        }
        return existing;
      }
      const displayName = `${store?.title || offer.store} (${mall.shortHe})`;
      const created = {
        id,
        name: displayName,
        domains: [],
        venue_ids: [mall.venueId],
        branches: [{ lat: mall.lat, lng: mall.lng, city: mall.city }],
        categories: mappedCats,
        label: store?.categories?.[0] ?? mall.shortHe,
      };
      merchants.push(created);
      merchantById.set(id, created);
      createdScoped += 1;
      merchantsDirty = true;
      return created;
    };

    const incoming = [];
    for (const [kind, list] of [
      ['coupon', coupons],
      ['sale', sales],
    ]) {
      for (const offer of list) {
        const probe = parseOfferToBenefit({
          offer,
          kind,
          mall,
          merchantId: '__probe__',
          merchantName: offer.store || 'probe',
          now,
        });
        if (!probe) continue;
        const m = resolveMallScopedMerchant(offer);
        const b = parseOfferToBenefit({
          offer,
          kind,
          mall,
          merchantId: m.id,
          merchantName: m.name,
          now,
        });
        if (b) incoming.push(b);
      }
    }

    const prefix = `${mall.venueId}_`;
    const kept = benefits.filter(
      (b) => !(b.program_id === 'public' && (b.id.startsWith(`${prefix}coupon_`) || b.id.startsWith(`${prefix}sale_`))),
    );
    const prevCount = benefits.length - kept.length;
    nextBenefits = [...kept, ...incoming];
    benefitsDirty = true;

    // Prune retired mall-scoped merchants for this mall (and legacy unscoped `azrieli_brand_*`)
    // that no remaining benefit points to.
    const referencedIds = new Set(nextBenefits.map((b) => b.merchant_id));
    const scopedPrefix = `${mall.venueId}_brand_`;
    const beforeLen = merchants.length;
    merchants = merchants.filter((m) => {
      if (m.id.startsWith(scopedPrefix) && !activeScopedIds.has(m.id) && !referencedIds.has(m.id)) {
        return false;
      }
      if (m.id.startsWith('azrieli_brand_') && !referencedIds.has(m.id)) {
        return false;
      }
      return true;
    });
    if (merchants.length !== beforeLen) merchantsDirty = true;

    console.log(
      `public offers sync (${mall.venueId}): ${prevCount} -> ${incoming.length} live offers ` +
        `(${incoming.filter((b) => b.id.includes('_coupon_')).length} coupons, ` +
        `${incoming.filter((b) => b.id.includes('_sale_')).length} sales; +${createdScoped} scoped merchants)`,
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
  } else if (syncMerchants || syncCoupons) {
    console.log('dry run — pass --write to apply changes to data/');
  }

  const md = buildReportMarkdown({
    mall,
    venue,
    stores,
    merchants,
    benefits: nextBenefits,
    coupons,
    sales,
    now,
  });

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
