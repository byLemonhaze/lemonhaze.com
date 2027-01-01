import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeSalesSummary, getSalesIndex } from '../src/modules/sales-ledger.js';

const sheet = JSON.parse(readFileSync(
    new URL('../public/data/sales-master/historical-sales-sheet.json', import.meta.url),
    'utf8',
));

test('sales sheet includes reconciled Satoshi and latest Gentlemen trades', () => {
    assert.equal(sheet.rowCount, sheet.rows.length);
    assert.equal(sheet.rows.length, 1746);

    const satoshi = sheet.rows.filter((row) => row.collectionSlug === 'satoshi-by-lemonhaze');
    const satoshiSecondary = satoshi.filter((row) => row.saleType === 'secondary');
    const satoshiPrimary = satoshi.filter((row) => row.saleType === 'primary');
    assert.equal(satoshi.length, 43);
    assert.equal(satoshiSecondary.length, 42);
    assert.ok(satoshiSecondary.every((row) => row.source === 'satflow' || row.source === 'ord.net+satflow'));
    assert.equal(satoshiPrimary.length, 1);
    assert.equal(satoshiPrimary[0].source, 'reconstructed-issuance');
    assert.equal(satoshiPrimary[0].priceBTC, 0.08929222);
    assert.equal(satoshiPrimary[0].bundleCount, 110);

    const gentlemenTrade = sheet.rows.find((row) => (
        row.transactionId === '1ec36a0b25b8d5936a293e72dce44e4696158c9c1ca430bc670225816aebe1b5'
    ));
    assert.equal(gentlemenTrade?.collectionSlug, 'gentlemen-by-lemonhaze');
    assert.equal(gentlemenTrade?.saleType, 'secondary');
    assert.equal(gentlemenTrade?.priceBTC, 0.11);
    assert.equal(gentlemenTrade?.settlementPriceBTC, 0.10723255);
    assert.equal(gentlemenTrade?.timestamp, '2026-07-26T09:23:56.480Z');
});

test('records Éclosion and recent Ord.net resale coverage without reclassifying primary sales', () => {
    const eclosion = sheet.rows.find((row) => (
        row.inscriptionId === 'aaf0e314aab67783d7e92b0987b0c34ae610b41f64aa1ff7cae8c4fbeebf9029i0'
    ));
    assert.deepEqual(eclosion, {
        entryType: 'inscription-sale',
        inscriptionId: 'aaf0e314aab67783d7e92b0987b0c34ae610b41f64aa1ff7cae8c4fbeebf9029i0',
        collectionSlug: 'eclosion-amsterdam-blooms',
        collectionName: 'Eclosion 1/1 - Amsterdam Blooms',
        artworkName: 'Eclosion 1/1 - Amsterdam Blooms',
        timestamp: '2024-01-26T14:37:31.000Z',
        saleType: 'primary',
        priceBTC: 0.08,
        source: 'gamma-activity+mempool',
        transactionId: '3001ba37187ae1512e4381171caafa2db2074c580b716d7d73a458f4ab828d4d',
        marketplace: 'gamma',
        priceBasis: 'gross',
    });

    const ordnetRows = sheet.rows.filter((row) => row.source === 'ord.net-public-insights');
    assert.equal(ordnetRows.length, 69);
    assert.ok(ordnetRows.every((row) => row.saleType === 'secondary'));
    const manufacturedRows = sheet.rows.filter((row) => row.collectionSlug === 'manufactured-by-lemonhaze');
    const manufacturedResales = manufacturedRows.filter((row) => row.saleType === 'secondary');
    const manufacturedPrimary = manufacturedRows.filter((row) => row.saleType === 'primary');
    assert.equal(manufacturedRows.length, 593);
    assert.equal(manufacturedResales.length, 384);
    assert.equal(manufacturedResales.filter((row) => row.source === 'ord.net-public-insights').length, 61);
    assert.equal(manufacturedResales.filter((row) => row.source === 'historical-sales-archive').length, 282);
    assert.equal(manufacturedPrimary.length, 209);
    assert.equal(
        Number(manufacturedPrimary.reduce((sum, row) => sum + row.priceBTC, 0).toFixed(8)),
        0.8752861,
    );
    assert.ok(manufacturedPrimary.every((row) => (
        row.source === 'documented-release-primary' && row.priceBasis === 'gross'
    )));
    assert.equal(
        manufacturedRows.filter((row) => row.source === 'bestinslot-v2api').length,
        0,
    );
    assert.equal(sheet.marketplaceCoverage.length, 51);
    assert.equal(
        sheet.marketplaceCoverage.find((row) => row.collectionSlug === 'manufactured-by-lemonhaze')?.volumeBTC,
        7.09636048,
    );
});

test('print launch bundles stay primary while marketplace trades are resales', () => {
    const expectedUnitPrices = new Map([
        ['deprivation-by-lemonhaze', 0.00069],
        ['mirage-by-lemonhaze', 0.00169],
        ['prints-trilogy-by-lemonhaze', 0.00169],
        ['minute-papillon-editions-by-lemonhaze', 0.00222],
    ]);

    for (const [slug, unitPrice] of expectedUnitPrices) {
        const rows = sheet.rows.filter((row) => row.collectionSlug === slug);
        const marketplaceTrades = rows.filter((row) => row.entryType === 'inscription-sale');
        const launchBundles = rows.filter((row) => (
            row.entryType === 'bundle-sale' && row.saleType === 'primary'
        ));

        assert.ok(marketplaceTrades.length > 0);
        assert.ok(marketplaceTrades.every((row) => row.saleType === 'secondary'));
        assert.ok(launchBundles.length > 0);
        assert.ok(launchBundles.every((row) => row.unitPriceBTC === unitPrice));
    }
});

test('canonical CSV carries the same reconciled sale rows', () => {
    const csv = readFileSync(
        new URL('../public/data/sales-master/historical-sales-sheet.csv', import.meta.url),
        'utf8',
    );
    const [header, ...lines] = csv.trimEnd().split('\n');

    assert.match(header, /^entryType,inscriptionId,collectionSlug/);
    assert.equal(lines.length, sheet.rows.length);
    assert.match(
        csv,
        /gentlemen-by-lemonhaze,Gentlemen,Gentleman Nº10,2026-07-26T09:23:56\.480Z,secondary,0\.11/,
    );
});


test('the September reconciliation remains in the modal index after later sales', async () => {
    const recent = sheet.rows.filter(row => (
        Date.parse(row.timestamp) >= Date.parse('2026-07-27T03:00:49.184Z')
        && Date.parse(row.timestamp) < Date.parse('2026-09-07T12:07:12.336Z')
    ));
    assert.equal(recent.length, 11);
    assert.equal(new Set(recent.map(row => `${row.transactionId}:${row.inscriptionId}`)).size, 11);
    assert.equal(new Set(recent.map(row => row.transactionId)).size, 8);
    assert.ok(recent.every(row => row.saleType === 'secondary' && row.settlementPriceBTC > 0));
    assert.equal(recent.reduce((sum, row) => sum + Math.round(row.priceBTC * 1e8), 0), 1226000);
    const originalFetch = globalThis.fetch;
    try {
        globalThis.fetch = async () => ({ ok: true, json: async () => sheet });
        const index = await getSalesIndex();
        for (const sale of recent) {
            const history = index.inscriptions[sale.inscriptionId];
            assert.equal(history.filter(row => row.transactionId === sale.transactionId).length, 1);
            assert.ok(Date.parse(history[0].timestamp) >= Date.parse(sale.timestamp));
            assert.ok(history.length > 1, 'Existing artwork history remains available');
        }
        const summary = computeSalesSummary(index);
        assert.equal(summary.primaryBtc, 5.18710608);
        assert.equal(summary.secondaryBtc, 10.43583859);
        assert.equal(summary.secondarySales, 822);
        assert.equal(summary.collections.find(row => row.slug === 'manufactured-by-lemonhaze').totalBtc, 7.09930878);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('dated secondary trades reconcile by inscription, transaction and Eastern year', () => {
    const periods = [
        ['2025-10-20T23:41:14.191Z', '2026-01-01T05:00:00Z', 26, 26, 5296581],
        ['2026-01-01T05:00:00Z', '2027-01-01T05:00:00Z', 107, 104, 21752788],
    ];
    for (const [start, end, fills, transactions, sats] of periods) {
        const sales = sheet.rows.filter(row => row.entryType === 'inscription-sale'
            && row.saleType === 'secondary' && Date.parse(row.timestamp) >= Date.parse(start)
            && Date.parse(row.timestamp) < Date.parse(end));
        assert.equal(sales.length, fills);
        assert.ok(sales.every(row => /^[a-f0-9]{64}$/.test(row.transactionId) && row.marketplace));
        assert.equal(new Set(sales.map(row => row.transactionId)).size, transactions);
        assert.equal(new Set(sales.map(row => `${row.transactionId}:${row.inscriptionId}`)).size, fills);
        assert.equal(sales.reduce((sum, row) => sum + Math.round(row.priceBTC * 1e8), 0), sats);
    }
});
