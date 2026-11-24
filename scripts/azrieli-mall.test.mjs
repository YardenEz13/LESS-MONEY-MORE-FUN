/**
 * Unit tests for `scripts/azrieli-mall.mjs` (offline, zero network calls).
 *
 * Covers the things that would silently corrupt the catalog if broken:
 *   - React Flight UTF-8 byte-counted `T<hexLen>` text chunk resolution (`$57`/`$58`)
 *   - `brands_idArr` keys-not-values category mapping
 *   - Conservative price-delta saving math (never copying a price as a saving)
 *   - Skipping 2nd-item-only sales & expired coupons
 *   - Extracting conditions (stacking, weekday restrictions, voucher requirement, exclusions)
 *
 * Run: node scripts/azrieli-mall.test.mjs
 */
import assert from 'node:assert/strict';
import {
  AZRIELI_MALLS,
  VERIFIED_STORE_ALIASES,
  extractNextFlight,
  looseNorm,
  mapAzrieliCategories,
  parseCouponsFromFlight,
  parseOfferToBenefit,
  parseSalesFromFlight,
  parseStoresFromFlight,
} from './azrieli-mall.mjs';

const wrapChunk = (payload) => `<script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`;

// 1. Flight parser resolves UTF-8 byte-counted `T<hexLen>` text chunks with Hebrew bytes
{
  const hebrewTerms = '<p>אין כפל מבצעים.\nתקף בימים א\'-ה\' בלבד.</p>';
  const byteLenHex = Buffer.byteLength(hebrewTerms, 'utf8').toString(16);
  const couponFrame = JSON.stringify([
    '$',
    '$L19',
    '1-56981',
    {
      item: {
        id: '56981',
        brand_id: '20',
        title: 'מק רויאל ב-20 ₪ במקום 40 ₪',
        terms: '$58',
        valid_from_ts: '1795478400',
        valid_until_ts: '1796070600',
      },
      trackingProps: { item_type: 'coupon', item_store: "מקדונלד'ס" },
    },
  ]);
  const html =
    wrapChunk(`58:T${byteLenHex},${hebrewTerms}`) +
    wrapChunk(`3a:${couponFrame}\n`);
  const flight = extractNextFlight(html);
  const coupons = parseCouponsFromFlight(flight, 'tel-aviv');
  assert.equal(coupons.length, 1);
  assert.equal(coupons[0].id, '56981');
  assert.match(coupons[0].terms, /אין כפל מבצעים/);
  assert.match(coupons[0].terms, /א'-ה'/);
}

// 2. Store parser reads `Object.keys(brands_idArr)` (brand ids), NOT sort-order values
{
  const payload = JSON.stringify({
    stores: [{ id: '660', title: 'ZARA', brand_id: '6' }],
    brands: [{ id: '6', title: 'ZARA', search_words: 'זארה', multi_azrieli_discount: '5', malls_array: [1, 3] }],
    categories: [
      { id: '1', title: 'אופנת נשים', brands_idArr: { '6': '2' } },
      { id: '2', title: 'מסעדות', brands_idArr: { '99': '6' } }, // sort order 6 must NOT match brand 6
    ],
  });
  const flight = extractNextFlight(wrapChunk(`1:${payload}\n`));
  const { stores } = parseStoresFromFlight(flight);
  assert.equal(stores.length, 1);
  assert.deepEqual(stores[0].categories, ['אופנת נשים']);
  assert.deepEqual(mapAzrieliCategories(stores[0].categories), ['fashion']);
}

// 3. Sales parser filters to the requested mallId and deduplicates
{
  const makeCard = (id, malls, allMalls = false) => ({
    item: {
      id: String(id),
      brand_id: '19',
      title: '40% הנחה',
      malls_idArr: malls,
      all_malls: allMalls,
      valid_until_ts: '1796070600',
    },
    trackingProps: { item_type: 'sale', item_store: 'FOX home' },
  });
  const payload = JSON.stringify([makeCard(100, [1, 15]), makeCard(100, [1, 15]), makeCard(200, [3]), makeCard(300, [], true)]);
  const flight = extractNextFlight(wrapChunk(`2:${payload}\n`));
  const sales = parseSalesFromFlight(flight, 1);
  assert.deepEqual(
    sales.map((s) => s.id),
    ['100', '300'],
  );
}

// 4. Offer -> Benefit conversion: conservative savings, conditions, exclusions, and safe skips
{
  const now = new Date('2026-11-24T12:00:00Z');
  const mall = AZRIELI_MALLS['tel-aviv'];

  // Range reference price uses lower bound (39 - 20 = 19, not 46 - 20 = 26)
  const sushi = parseOfferToBenefit({
    offer: {
      id: '56888',
      brand_id: '419',
      store: 'אושי אושי',
      title: 'רול אינסייד אאוט לבחירה ב-20 ₪ במקום 39-46 ₪',
      terms: 'אין כפל מבצעים והנחות. מוגבל להטבה אחת ללקוח. לא תקף במשלוחים.',
      valid_from: '2026-11-24T00:00:00.000Z',
      valid_until: '2026-11-30T21:50:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/malls/tel-aviv/coupons/56888',
    },
    kind: 'coupon',
    mall,
    merchantId: 'unmapped_אושי_אושי',
    merchantName: 'אושי אושי',
    now,
  });
  assert.equal(sushi.type, 'fixed');
  assert.equal(sushi.value, 19);
  assert.equal(sushi.program_id, 'public');
  assert.equal(sushi.conditions.requires_voucher, true);
  assert.equal(sushi.conditions.stacks_with_club, false);
  assert.equal(sushi.conditions.channel, 'in_store');
  assert.deepEqual(sushi.conditions.exclusions, ['משלוחים']);

  // Weekday restriction extracted cleanly
  const bk = parseOfferToBenefit({
    offer: {
      id: '56719',
      brand_id: '426',
      store: 'בורגר קינג',
      title: 'ארוחת וופר ב-42 ₪ במקום 57 ₪',
      terms: "תקף בימים א'-ה' בלבד. לא כולל תן ביס וסיבוס, לא תקף במשלוחים. לא כולל כפל מבצעים.",
      valid_from: '2026-11-02T00:00:00.000Z',
      valid_until: '2026-11-30T21:50:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/malls/tel-aviv/coupons/56719',
    },
    kind: 'coupon',
    mall,
    merchantId: 'burger_king',
    merchantName: 'ברגר קינג',
    now,
  });
  assert.equal(bk.value, 15);
  assert.deepEqual(bk.conditions.valid_days, [1, 2, 3, 4, 5]);
  assert.deepEqual(bk.conditions.exclusions, ['תן ביס וסיבוס', 'משלוחים']);

  // Stackable sale
  const stackSale = parseOfferToBenefit({
    offer: {
      id: '11507',
      brand_id: '1678',
      store: 'עדה לזורגן',
      title: '5% הנחה בנוסף להנחות הקיימות',
      terms: '',
      valid_from: '2026-11-23T00:00:00.000Z',
      valid_until: '2026-12-31T21:50:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/offers',
    },
    kind: 'sale',
    mall,
    merchantId: 'azrieli_brand_1678',
    merchantName: 'עדה לזורגן',
    now,
  });
  assert.equal(stackSale.type, 'percent');
  assert.equal(stackSale.value, 5);
  assert.equal(stackSale.conditions.stacks_with_club, true);
  assert.equal(stackSale.conditions.requires_voucher, null);

  // 2nd-item-only sale is skipped rather than overstated as flat 60%
  const secondItem = parseOfferToBenefit({
    offer: {
      id: '11506',
      brand_id: '144',
      store: 'מגה ספורט',
      title: 'פריט שני ב-60% הנחה על מגוון פריטי ביגוד',
      terms: '',
      valid_from: '2026-11-23T00:00:00.000Z',
      valid_until: '2026-11-30T21:50:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/offers',
    },
    kind: 'sale',
    mall,
    merchantId: 'easy_1742292',
    merchantName: 'מגה ספורט',
    now,
  });
  assert.equal(secondItem, null);

  // Shelf price without a reference price is skipped (never copied as a saving)
  const shelfPrice = parseOfferToBenefit({
    offer: {
      id: '10667',
      brand_id: '134',
      store: 'אירוקה',
      title: 'משקפי ראייה ב-199 ₪ כל השנה',
      terms: '',
      valid_from: '2026-01-19T00:00:00.000Z',
      valid_until: '2026-12-31T21:50:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/offers',
    },
    kind: 'sale',
    mall,
    merchantId: 'easy_3538881',
    merchantName: 'Erroca',
    now,
  });
  assert.equal(shelfPrice, null);

  // Spend-and-pay sale sets exact min_spend and saving delta
  const leeCooper = parseOfferToBenefit({
    offer: {
      id: '11484',
      brand_id: '88',
      store: 'לי קופר',
      title: 'קנה ב-500 ₪, שלם 350 ₪',
      terms: '',
      valid_from: '2026-11-20T00:00:00.000Z',
      valid_until: '2026-12-03T21:50:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/offers',
    },
    kind: 'sale',
    mall: AZRIELI_MALLS.haifa,
    merchantId: 'azrieli_haifa_brand_88',
    merchantName: 'לי קופר (עזריאלי חיפה)',
    now,
  });
  assert.equal(leeCooper.type, 'fixed');
  assert.equal(leeCooper.value, 150);
  assert.equal(leeCooper.conditions.min_spend, 500);

  // "לא כולל שישי" maps to [1,2,3,4,5,7]
  const noFri = parseOfferToBenefit({
    offer: {
      id: '56803',
      brand_id: '900',
      store: "חומוס ברדיצ'ב",
      title: 'מנת חומוס ב-20 ₪ במקום 40 ₪ * בישיבה בלבד * לא כולל שישי',
      terms: '',
      valid_from: '2026-11-24T00:00:00.000Z',
      valid_until: '2026-11-30T21:50:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/malls/haifa/coupons/56803',
    },
    kind: 'coupon',
    mall: AZRIELI_MALLS.haifa,
    merchantId: 'azrieli_haifa_brand_900',
    merchantName: "חומוס ברדיצ'ב (עזריאלי חיפה)",
    now,
  });
  assert.equal(noFri.value, 20);
  assert.deepEqual(noFri.conditions.valid_days, [1, 2, 3, 4, 5, 7]);

  // Expired offer is skipped
  const expired = parseOfferToBenefit({
    offer: {
      id: '999',
      brand_id: '1',
      store: 'FOX',
      title: '40% הנחה',
      terms: '',
      valid_from: '2026-01-01T00:00:00.000Z',
      valid_until: '2026-11-01T00:00:00.000Z',
      source_url: 'https://www.azrielimalls.co.il/offers',
    },
    kind: 'sale',
    mall,
    merchantId: 'fox',
    merchantName: 'FOX',
    now,
  });
  assert.equal(expired, null);
}

// 5. Every key and target in VERIFIED_STORE_ALIASES must already be looseNorm'd
for (const [k, vals] of VERIFIED_STORE_ALIASES.entries()) {
  assert.equal(k, looseNorm(k), `alias key "${k}" must be looseNorm'd`);
  for (const v of vals) {
    assert.equal(v, looseNorm(v), `alias target "${v}" must be looseNorm'd`);
  }
}

console.log('azrieli-mall: ok');
