// Tests for what Today shows besides the figures (FE11): the day rule's input from the phone's rows (costs
// for the owner only; an unsent record uses today's cost price; refused records left out), "Updating…",
// price changes, things to check (only raised flags), stock losses, and the close in effect.
import { describe, expect, it } from 'vitest';
import { dayFigures } from '../../lib/dayRule.js';
import { anyUnsent, closesOfDay, priceChanges, ruleInput, stockLosses, thingsToCheck } from './dayLists.js';

const tz = 'Africa/Accra';
const date = '2026-12-01';
const at = (h) => `2026-12-01T${String(h).padStart(2, '0')}:00:00.000Z`;
const empty = { sales: [], corrections: [], repayments: [], expenses: [], openingDebts: [], debtWriteOffs: [], stockMovements: [] };
const sale = (id, extra = {}) => ({
  id, receiptNumber: `K7M-00${id}`, recordedBy: 'u1', recordedAt: at(9), subtotalMinor: 12000, creditMinor: 0, flags: null,
  payments: [{ method: 'cash', amountMinor: 12000 }],
  items: [{ id: `${id}-1`, productId: 'p1', sizeId: null, quantityUnits: 1, unitScale: 1, setPriceMinor: 12000, agreedPriceMinor: 12000, lineTotalMinor: 12000, unitCostMinor: 8000 }],
  ...extra,
});

describe('the day rule\'s input from the phone\'s rows', () => {
  it('owner: costs from the rows; an unsent sale uses today\'s cost price; a refused sale is left out', () => {
    const rows = { ...empty, sales: [
      sale('1'),
      sale('2', { syncState: 'pending', items: [{ id: '2-1', productId: 'p1', sizeId: null, quantityUnits: 1, unitScale: 1, setPriceMinor: 12000, agreedPriceMinor: 12000, lineTotalMinor: 12000 }] }),
      sale('3', { syncState: 'notAccepted' }),
    ] };
    const input = ruleInput({ date, timeZone: tz, paymentMethods: ['cash'], startingCashMinor: null, rows, owner: true, costNow: () => 7000 });
    const out = dayFigures(input);
    expect(out.salesCount).toBe(2);
    expect(out.profit).toMatchObject({ salesProfitMinor: 4000 + 5000, incomplete: false });
  });
  it('not the owner: no costs at all (profit isn\'t shown)', () => {
    const input = ruleInput({ date, timeZone: tz, paymentMethods: ['cash'], startingCashMinor: null, rows: { ...empty, sales: [sale('1')] }, owner: false });
    expect(input.sales[0].items[0].unitCostMinor).toBeNull();
  });
  it('an item coming back takes the cost of the line it came from', () => {
    const corr = { type: 'return', recordedBy: 'u1', recordedAt: at(10), valueInMinor: 12000, refundMinor: 12000, refundMethod: 'cash',
      items: [{ direction: 'in', condition: 'restock', quantityUnits: 1, unitScale: 1, originalSaleItemId: '1-1', productId: 'p1' }] };
    const input = ruleInput({ date, timeZone: tz, paymentMethods: ['cash'], startingCashMinor: null, rows: { ...empty, sales: [sale('1')], corrections: [corr] }, owner: true, costOfLine: (id) => (id === '1-1' ? 8000 : null) });
    expect(dayFigures(input).profit).toMatchObject({ salesProfitMinor: 4000, correctionsMinor: -4000, profitMinor: 0, incomplete: false });
  });
  it('says "Updating…" only when a record of THAT day is unsent', () => {
    expect(anyUnsent({ date, timeZone: tz, rows: { ...empty, sales: [sale('1', { syncState: 'pending' })] } })).toBe(true);
    expect(anyUnsent({ date, timeZone: tz, rows: { ...empty, sales: [sale('1', { syncState: 'pending', recordedAt: '2026-11-30T09:00:00.000Z' })] } })).toBe(false);
    expect(anyUnsent({ date, timeZone: tz, rows: { ...empty, expenses: [{ businessDate: date, syncState: 'pending' }] } })).toBe(true);
  });
});

describe('the lists', () => {
  it('price changes: only lines whose agreed price differs from the set price', () => {
    const changed = sale('2', { items: [{ id: '2-1', setPriceMinor: 12000, agreedPriceMinor: 10000, priceNote: 'Bargained' }, { id: '2-2', setPriceMinor: 500, agreedPriceMinor: 500 }] });
    expect(priceChanges([sale('1'), changed], date, tz).map((x) => x.item.id)).toEqual(['2-1']);
  });
  it('things to check: only raised flags, oldest first; counts to check; closes', () => {
    const rows = {
      ...empty,
      sales: [sale('1', { recordedAt: at(11), flags: { belowCost: true, clockSkew: false } }), sale('2', { flags: { clockSkew: false } })],
      corrections: [{ id: 'c1', recordedAt: at(10), flags: { refundCheck: true } }],
      stockMovements: [{ id: 'm1', type: 'removal', recordedAt: at(8), flags: { belowZeroOnArrival: true } }, { id: 'm2', type: 'sale', recordedAt: at(8), flags: { belowZeroOnArrival: true } }],
    };
    const list = thingsToCheck({ date, timeZone: tz, rows, countChecks: [{ count: { id: 'k1', recordedAt: at(12) }, needsCheck: true }, { count: { id: 'k2', recordedAt: at(12) }, needsCheck: false }], closes: [{ id: 'd1', recordedAt: at(18), flags: { closedTwice: true } }] });
    expect(list.map((x) => [x.type, x.record.id, x.flags.join()])).toEqual([
      ['stockMovement', 'm1', 'belowZeroOnArrival'], ['correction', 'c1', 'refundCheck'], ['sale', '1', 'belowCost'], ['stockCount', 'k1', 'countCheck'], ['dayClose', 'd1', 'closedTwice'],
    ]);
  });
  it('stock losses: the day\'s removals and short counts', () => {
    const losses = stockLosses({ date, timeZone: tz, movements: [{ id: 'm1', type: 'removal', recordedAt: at(8) }, { id: 'm2', type: 'restock', recordedAt: at(8) }], countResults: [{ count: { recordedAt: at(9) }, differenceUnits: -2 }, { count: { recordedAt: at(9) }, differenceUnits: 1 }] });
    expect(losses.removals.map((m) => m.id)).toEqual(['m1']);
    expect(losses.shortCounts.map((r) => r.differenceUnits)).toEqual([-2]);
  });
  it('the close in effect is the highest closeNumber; this phone\'s unsent close comes first; a refused one never counts', () => {
    const closes = [{ id: 'a', businessDate: date, closeNumber: 1, recordedAt: at(17) }, { id: 'b', businessDate: date, closeNumber: 2, recordedAt: at(18) }, { id: 'x', businessDate: date, closeNumber: null, recordedAt: at(19), syncState: 'notAccepted' }];
    expect(closesOfDay(closes, date).inEffect.id).toBe('b');
    expect(closesOfDay([...closes, { id: 'mine', businessDate: date, closeNumber: null, recordedAt: at(19), syncState: 'pending' }], date).closes.map((c) => c.id)).toEqual(['mine', 'b', 'a']);
    expect(closesOfDay(closes, '2026-12-02').inEffect).toBeNull();
  });
});
