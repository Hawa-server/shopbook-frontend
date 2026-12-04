// Tests for the stock lists and words (FE6): reading quantity boxes, a product's worst size, the filters,
// the Low stock and Check the shelf lists, which movements took a size below zero, the history and names,
// and that everything stays fast with 2,000 products (AC17).

import { describe, expect, it } from 'vitest';
import {
  belowZeroCauses,
  belowZeroList,
  historyEntries,
  lowStockList,
  matchesStockFilter,
  productStockSummary,
  readQuantityBox,
  stockLines,
  whoMade,
} from './stockLists.js';

const shoe = { id: 'p1', name: 'Black sandal', unit: 'pair', unitScale: 1, isHidden: false, lowStockWarnings: true, lowStockLevelUnits: null };
const lace = { id: 'p2', name: 'Lace', unit: 'yard', unitScale: 2, isHidden: false, lowStockWarnings: true, lowStockLevelUnits: null };
const sizes = [
  { id: 's40', label: '40' },
  { id: 's41', label: '41' },
  { id: 's42', label: '42' },
];
const at = (minute) => `2026-11-10T10:${String(minute).padStart(2, '0')}:00.000Z`;

describe('readQuantityBox', () => {
  it('reads whole units, and half yards for yard products', () => {
    expect(readQuantityBox('5', 1)).toEqual({ ok: true, units: 5 });
    expect(readQuantityBox('2.5', 2)).toEqual({ ok: true, units: 5 });
    expect(readQuantityBox('2.5', 1)).toEqual({ ok: false, error: 'quantity.error.format' });
    expect(readQuantityBox('2.3', 2)).toEqual({ ok: false, error: 'quantity.error.halfOnly' });
  });
  it('treats an empty box as nothing, unless a number is required', () => {
    expect(readQuantityBox('  ', 1)).toEqual({ ok: true, units: null });
    expect(readQuantityBox('', 1, { required: true })).toEqual({ ok: false, error: 'stock.error.enterQuantity' });
  });
  it('allows 0 only for counts', () => {
    expect(readQuantityBox('0', 1, { allowZero: true })).toEqual({ ok: true, units: 0 });
    expect(readQuantityBox('0', 1, { required: true })).toEqual({ ok: false, error: 'stock.error.atLeastOne' });
  });
  it('refuses more than 100,000 in the product unit', () => {
    expect(readQuantityBox('100000', 1)).toEqual({ ok: true, units: 100000 });
    expect(readQuantityBox('100001', 1).ok).toBe(false);
    expect(readQuantityBox('100000', 2)).toEqual({ ok: true, units: 200000 });
  });
});

describe('a product row and the filters', () => {
  const levels = new Map([['p1:s40', 5], ['p1:s41', 0], ['p1:s42', 2], ['p2:', 7]]);
  it('shows the worst size, naming the sizes when only some have it', () => {
    const summary = productStockSummary(stockLines(shoe, sizes, levels, 3));
    expect(summary.status).toBe('out');
    expect(summary.labels).toEqual(['41']);
    expect(matchesStockFilter(summary, 'low')).toBe(true);
    expect(matchesStockFilter(summary, 'out')).toBe(true);
    expect(matchesStockFilter(summary, 'belowZero')).toBe(false);
    expect(matchesStockFilter(summary, 'all')).toBe(true);
  });
  it('compares yard products with the level in whole yards', () => {
    // 7 half yards = 3.5 yards: above the business level of 3 yards (6 half yards).
    expect(productStockSummary(stockLines(lace, [], levels, 3)).status).toBe('ok');
    expect(productStockSummary(stockLines(lace, [], new Map([['p2:', 6]]), 3)).status).toBe('low');
  });
});

describe('the Low stock list', () => {
  it('puts out of stock first, then the lowest against its level, and leaves out hidden and switched-off products', () => {
    const big = { ...shoe, id: 'p3', name: 'Big level', lowStockLevelUnits: 20 };
    const hidden = { ...shoe, id: 'p4', name: 'Hidden', isHidden: true };
    const off = { ...shoe, id: 'p5', name: 'Off', lowStockWarnings: false };
    const levels = new Map([['p1:s40', 1], ['p1:s41', 0], ['p1:s42', 3], ['p3:', 10], ['p4:', 0], ['p5:', 0]]);
    const lines = [...stockLines(shoe, sizes, levels, 3), ...stockLines(big, [], levels, 3), ...stockLines(hidden, [], levels, 3), ...stockLines(off, [], levels, 3)];
    expect(lowStockList(lines, 3).map((l) => l.key)).toEqual(['p1:s41', 'p1:s40', 'p3:', 'p1:s42']);
  });
});

describe('Check the shelf', () => {
  it('lists sizes below zero, furthest first', () => {
    const levels = new Map([['p1:s40', -1], ['p1:s41', -3], ['p1:s42', 2]]);
    expect(belowZeroList(stockLines(shoe, sizes, levels, 3)).map((l) => l.key)).toEqual(['p1:s41', 'p1:s40']);
  });
  it('names the movements that took it below zero in the current stretch only', () => {
    const movements = [
      { id: 'm1', quantityUnits: 2, recordedAt: at(0) },
      { id: 'm2', quantityUnits: -3, recordedAt: at(1), type: 'sale' }, // 2 → −1
      { id: 'm3', quantityUnits: 5, recordedAt: at(2), type: 'restock' }, // → 4: back above zero
      { id: 'm4', quantityUnits: -4, recordedAt: at(3), type: 'sale' }, // → 0
      { id: 'm5', quantityUnits: -2, recordedAt: at(4), type: 'sale' }, // → −2
      { id: 'm6', quantityUnits: -1, recordedAt: at(5), type: 'sale' }, // → −3
    ];
    expect(belowZeroCauses(movements, []).map((m) => m.id)).toEqual(['m5', 'm6']);
  });
  it('is empty once a count brings it back, and ignores refused records', () => {
    const movements = [{ id: 'm1', quantityUnits: -2, recordedAt: at(0) }];
    expect(belowZeroCauses(movements, [{ id: 'c1', countedUnits: 3, recordedAt: at(1) }])).toEqual([]);
    expect(belowZeroCauses([{ ...movements[0], syncState: 'notAccepted' }], [])).toEqual([]);
  });
});

describe('the history', () => {
  it('lists movements and counts newest first, each count with its worked-out difference', () => {
    const movements = [
      { id: 'a1', quantityUnits: 10, recordedAt: at(0), type: 'opening' },
      { id: 'a2', quantityUnits: -3, recordedAt: at(5), type: 'sale' },
    ];
    const counts = [{ id: 'c1', countedUnits: 6, recordedAt: at(10) }];
    const entries = historyEntries(movements, counts);
    expect(entries.map((e) => e.row.id)).toEqual(['c1', 'a2', 'a1']);
    expect(entries[0].result).toMatchObject({ expectedUnits: 7, differenceUnits: -1 });
  });
  it('says You, the name from the teamMember rows (even after removal), or Someone else if it has not arrived', () => {
    const team = [{ userId: 'u2', name: 'Kofi', active: true }, { userId: 'u3', name: 'Ama', active: false }];
    expect(whoMade('u1', { myUserId: 'u1', team })).toEqual({ key: 'stock.who.you', params: {} });
    expect(whoMade('u2', { myUserId: 'u1', team })).toEqual({ key: 'stock.who.named', params: { name: 'Kofi' } });
    expect(whoMade('u3', { myUserId: 'u1', team })).toEqual({ key: 'stock.who.named', params: { name: 'Ama' } });
    expect(whoMade('u9', { myUserId: 'u1', team })).toEqual({ key: 'stock.who.someone', params: {} });
  });
});

describe('speed with 2,000 products (AC17)', () => {
  it('builds every line, the summaries, a filter and the low list in well under a second', () => {
    const products = [];
    const levels = new Map();
    const sizesOf = new Map();
    for (let i = 0; i < 2000; i += 1) {
      const product = { ...shoe, id: `p${i}`, name: `Product ${i}` };
      products.push(product);
      const own = sizes.map((s) => ({ ...s, id: `${product.id}-${s.id}` }));
      sizesOf.set(product.id, own);
      own.forEach((s, j) => levels.set(`${product.id}:${s.id}`, (i + j) % 7));
    }
    const started = performance.now();
    const all = products.map((p) => stockLines(p, sizesOf.get(p.id), levels, 3));
    const shown = all.map(productStockSummary).filter((s) => matchesStockFilter(s, 'low'));
    const low = lowStockList(all.flat(), 3);
    const took = performance.now() - started;
    expect(shown.length).toBeGreaterThan(0);
    expect(low.length).toBeGreaterThan(0);
    expect(took).toBeLessThan(200);
  });
});
