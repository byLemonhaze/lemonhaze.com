import test from "node:test";
import assert from "node:assert/strict";

import {
  computeSalesSummary,
  formatBtc,
  formatBtcCompact,
  formatUsdToday,
  parseSalesTimestampMs,
} from "../src/modules/sales-ledger.js";

test("computeSalesSummary uses explicit sale types and avoids aggregate resale double counting", () => {
  const summary = computeSalesSummary({
    summaryRows: [
      {
        priceBTC: "0.1",
        saleType: "primary",
        collectionSlug: "best-before",
      },
      {
        priceBTC: "0.2",
        saleType: "secondary",
        collectionSlug: "best-before",
      },
      {
        priceBTC: "0.05",
        collectionSlug: "manufactured",
      },
      {
        priceBTC: "0.07",
        collectionSlug: "manufactured",
      },
      {
        entryType: "bundle-sale",
        bundleCount: 33,
        priceBTC: "0.33",
        saleType: "primary",
        collectionSlug: "prints",
      },
      {
        entryType: "bundle-sale",
        aggregateSalesCount: 8,
        priceBTC: "0.5",
        saleType: "secondary",
        collectionSlug: "prints",
        source: "manual-aggregate",
      },
      {
        priceBTC: "not-a-number",
        saleType: "secondary",
        collectionSlug: "ignored",
      },
    ],
  });

  assert.equal(summary.primaryBtc, 0.43);
  assert.equal(summary.secondaryBtc, 0.2);
  assert.equal(summary.totalBtc, 0.63);
  assert.equal(summary.primarySales, 2);
  assert.equal(summary.secondarySales, 1);
  assert.equal(summary.includedSales, 3);
  assert.equal(summary.excludedAggregateRows, 1);
  assert.equal(summary.unclassifiedSales, 2);
  assert.deepEqual(summary.collections, [
    {
      slug: "prints",
      sales: 1,
      primarySales: 1,
      secondarySales: 0,
      primaryBtc: 0.33,
      secondaryBtc: 0,
      totalBtc: 0.33,
    },
    {
      slug: "best-before",
      sales: 2,
      primarySales: 1,
      secondarySales: 1,
      primaryBtc: 0.1,
      secondaryBtc: 0.2,
      totalBtc: 0.3,
    },
  ]);
});

test("sales ledger formatters handle valid and invalid values", () => {
  assert.equal(formatBtc(1.23), "1.23");
  assert.equal(formatBtcCompact(1.23456), "1.2346");
  assert.equal(formatBtcCompact(0.001), "0.001");
  assert.equal(formatBtc("invalid"), "—");
  assert.equal(formatUsdToday(0.5, 100000), "$50,000");
  assert.equal(formatUsdToday("invalid", 100000), "—");
  assert.equal(parseSalesTimestampMs("1711843200"), 1711843200000);
  assert.equal(
    parseSalesTimestampMs("2025-01-01 00:00:00 UTC"),
    Date.parse("2025-01-01T00:00:00Z"),
  );
});

test("legacy relative sale dates preserve units including minutes and months", (t) => {
  const now = Date.UTC(2027, 0, 1);
  t.mock.method(Date, 'now', () => now);
  const day = 86_400_000;
  const examples = [
    ['1 second ago', 1000], ['2 mins', 120000], ['3hrs', 10800000],
    ['502d', 502 * day], ['2 weeks', 14 * day], ['1 mo', 30.4375 * day],
    ['2 months ago', 60.875 * day], ['1yr', 365.25 * day],
  ];
  for (const [label, delta] of examples) {
    assert.equal(parseSalesTimestampMs(label), now - delta, label);
  }
});

test("collection coverage raises resale volume without fabricating a trade count", () => {
  const summary = computeSalesSummary({
    summaryRows: [
      { priceBTC: 0.1, saleType: 'primary', collectionSlug: 'manufactured-by-lemonhaze' },
      { priceBTC: 0.2, saleType: 'secondary', collectionSlug: 'manufactured-by-lemonhaze' },
    ],
    marketplaceCoverage: [
      { collectionSlug: 'manufactured-by-lemonhaze', volumeBTC: 0.8 },
    ],
  });

  assert.equal(summary.primaryBtc, 0.1);
  assert.equal(summary.secondaryBtc, 0.7);
  assert.equal(summary.secondarySales, 1);
  assert.equal(summary.totalBtc, 0.8);
});

test("trades missing from an audited snapshot raise its floor exactly once", () => {
  const collectionSlug = 'deprivation-by-lemonhaze';
  const asOf = '2027-01-01T12:00:00Z';
  const rows = [
    { collectionSlug, saleType: 'secondary', priceBTC: 0.1 },
    { collectionSlug, saleType: 'secondary', priceBTC: 0.03, outsideOrdNetSnapshot: asOf },
  ];
  function volume(volumeBTC, stamp) {
    return computeSalesSummary({
      summaryRows: rows,
      marketplaceCoverage: [{ collectionSlug: 'deprivation-prints-by-lemonhaze', volumeBTC, asOf: stamp }],
    }).secondaryBtc;
  }
  assert.equal(volume(0.2, asOf), 0.23);
  assert.equal(volume(0.04, asOf), 0.13);
  assert.equal(volume(0.23, '2027-01-02T12:00:00Z'), 0.23);
});
