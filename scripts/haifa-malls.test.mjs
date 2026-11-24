/**
 * Offline unit tests for `scripts/haifa-malls.mjs`.
 *
 * Run: node scripts/haifa-malls.test.mjs
 */
import assert from 'node:assert/strict';
import {
  MYOFER_HAIFA_MALLS,
  extractNextData,
  inferMallDealCategories,
  parseMyOferDealToBenefit,
  parseMyOferDeals,
} from './haifa-malls.mjs';

const now = new Date('2026-11-24T12:00:00Z');
const gkh = MYOFER_HAIFA_MALLS[0];

// 1. __NEXT_DATA__ extraction and deduplication across feed sections
{
  const payload = {
    props: {
      pageProps: {
        homePageFeed: [
          {
            title: 'תווים ושוברים ',
            deals: [
              {
                id: 1903006,
                type: 0,
                isActive: true,
                expirationTs: 1830549600,
                store: { id: 2024856, name: 'MY BEST OFER ', category: { title: 'שונות' } },
                details: {
                  title: 'גיפט קארד של קבוצת GOLF ב-₪80 בשווי ₪100',
                  subtitle: '',
                  finePrints: '<p>אין כפל מבצעים.</p>',
                },
              },
            ],
          },
          {
            title: 'שופינג',
            deals: [
              // Duplicate id across sections is deduped
              { id: 1903006, type: 0, isActive: true, store: { id: 1, name: 'dup' }, details: { title: 'dup' } },
              { id: 9999999, type: 1, isActive: false, store: { id: 2, name: 'off' }, details: { title: '50% הנחה' } },
            ],
          },
        ],
      },
    },
  };
  const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;
  const deals = parseMyOferDeals(extractNextData(html));
  assert.equal(deals.length, 1);
  assert.equal(deals[0].id, '1903006');
  assert.equal(deals[0].store, 'MY BEST OFER');

  const benefit = parseMyOferDealToBenefit({
    deal: deals[0],
    mall: gkh,
    merchantId: 'grand_kanyon_haifa_ofer_2024856',
    merchantName: 'MY BEST OFER (גרנד קניון חיפה)',
    now,
  });
  assert.equal(benefit.type, 'gift_card');
  assert.equal(benefit.value, 20);
  assert.equal(benefit.conditions.min_spend, 100);
  assert.equal(benefit.conditions.requires_voucher, true);
  assert.equal(benefit.conditions.stacks_with_club, false);
  assert.equal(benefit.source_url, 'https://myofer.co.il/deals/1903006');
}

// 2. Price delta ("ב-₪19 במקום ₪33") computes exact saving
{
  const b = parseMyOferDealToBenefit({
    deal: {
      id: '2012299',
      type: 2,
      store: "בורגראנץ'",
      title: 'ארוחת ילדים ב-₪19 במקום ₪33',
      subtitle: '',
      terms: 'מימוש אחד ללקוח',
      valid_until: '2026-11-30T21:59:00.000Z',
      source_url: 'https://myofer.co.il/deals/2012299',
    },
    mall: gkh,
    merchantId: 'grand_kanyon_haifa_ofer_1',
    merchantName: "בורגראנץ' (גרנד קניון חיפה)",
    now,
  });
  assert.equal(b.type, 'fixed');
  assert.equal(b.value, 14);
  assert.equal(b.conditions.requires_voucher, true);
  assert.equal(b.conditions.usage_limit, 'הטבה אחת ללקוח');
}

// 3. Spend-and-pay ("קנה ב-₪500, שלם ₪350") sets exact min_spend and saving
{
  const b = parseMyOferDealToBenefit({
    deal: {
      id: '2012415',
      type: 1,
      store: 'Lee Cooper',
      title: 'קנה ב-₪500, שלם ₪350 ',
      subtitle: '',
      terms: '',
      valid_until: '2026-12-03T21:59:00.000Z',
      source_url: 'https://myofer.co.il/deals/2012415',
    },
    mall: gkh,
    merchantId: 'grand_kanyon_haifa_ofer_2',
    merchantName: 'Lee Cooper (גרנד קניון חיפה)',
    now,
  });
  assert.equal(b.type, 'fixed');
  assert.equal(b.value, 150);
  assert.equal(b.conditions.min_spend, 500);
}

// 4. 2nd-item promos and bare shelf prices are safely skipped
{
  const secondItem = parseMyOferDealToBenefit({
    deal: {
      id: '2012426',
      type: 1,
      store: 'NAUTICA',
      title: '50% הנחה על הפריט השני',
      subtitle: '',
      terms: '',
      valid_until: '2026-11-30T21:59:00.000Z',
      source_url: 'https://myofer.co.il/deals/2012426',
    },
    mall: gkh,
    merchantId: 'grand_kanyon_haifa_ofer_3',
    merchantName: 'NAUTICA (גרנד קניון חיפה)',
    now,
  });
  assert.equal(secondItem, null);

  const shelfPrice = parseMyOferDealToBenefit({
    deal: {
      id: '2012193',
      type: 1,
      store: 'תמנון',
      title: "כל מכנסי הג'ינס לנשים ולגברים ב-₪70",
      subtitle: '',
      terms: '',
      valid_until: '2026-11-30T21:59:00.000Z',
      source_url: 'https://myofer.co.il/deals/2012193',
    },
    mall: gkh,
    merchantId: 'grand_kanyon_haifa_ofer_4',
    merchantName: 'תמנון (גרנד קניון חיפה)',
    now,
  });
  assert.equal(shelfPrice, null);
}

// 5. Category inference maps MY BEST OFER gift cards & leisure venues cleanly
{
  assert.deepEqual(
    inferMallDealCategories({
      store: 'MY BEST OFER',
      category: 'שונות',
      title: 'גיפט קארד צומת ספרים ב-₪80 בשווי ₪100',
    }),
    ['books'],
  );
  assert.deepEqual(
    inferMallDealCategories({
      store: 'MY BEST OFER',
      category: 'שונות',
      title: 'גיפט קארד SOLTAM ב-₪80 בשווי ₪100',
    }),
    ['home'],
  );
  assert.deepEqual(
    inferMallDealCategories({
      store: 'Hot Cinema',
      category: 'שונות',
      title: 'כרטיס סרט ב-₪30',
    }),
    ['leisure'],
  );
}

console.log('haifa-malls: ok');
