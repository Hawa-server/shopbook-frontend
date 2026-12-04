// Tests for the selling rules (FE7 part A): lines and totals by the sale rule, price versions (including an
// unsent edit), notes for changed prices, the below-wholesale warning, payments, change, most sold, and
// receipt numbers.

import { describe, expect, it } from 'vitest';
import { changeToGive, editOpsFrom, lineProblems, mostSold, paymentChoices, paymentsFor, receiptNumber, saleLines, salePayload } from './sellRules.js';

const shoe = { id: 'p1', name: 'Black sandal', unit: 'pair', unitScale: 1, retailMinor: 12000, wholesaleMinor: 10000, version: 3 };
const lace = { id: 'p2', name: 'Lace', unit: 'yard', unitScale: 2, retailMinor: 1505, wholesaleMinor: null, version: 1 };
const s42 = { id: 's42', productId: 'p1', label: '42', retailMinor: 14000, wholesaleMinor: null, version: 2 };
const find = { product: (id) => ({ p1: shoe, p2: lace })[id], size: (id) => ({ s42 })[id] };

describe('lines', () => {
  it('fills the set price from retail or wholesale, rounds half yards, and shows the rounded total', () => {
    const cart = [
      { key: 'a', productId: 'p1', sizeId: 's42', quantityUnits: 2, agreedPriceMinor: null },
      { key: 'b', productId: 'p2', sizeId: null, quantityUnits: 1, agreedPriceMinor: null },
    ];
    const retail = saleLines(cart, 'retail', find);
    expect(retail.map((l) => [l.setPriceMinor, l.lineTotalMinor, l.rounded])).toEqual([[14000, 28000, false], [1505, 753, true]]);
    const wholesale = saleLines(cart, 'wholesale', find);
    expect(wholesale[0].setPriceMinor).toBe(10000); // the size has no wholesale: the product's
    expect(wholesale[1].setPriceMinor).toBe(1505); // no wholesale anywhere: the retail price
  });
  it('needs a note when the price changed, and warns only below a real wholesale price', () => {
    const [shoeLine, laceLine] = saleLines([
      { key: 'a', productId: 'p1', sizeId: null, quantityUnits: 1, agreedPriceMinor: 9000, priceNote: '' },
      { key: 'b', productId: 'p2', sizeId: null, quantityUnits: 2, agreedPriceMinor: 1000, priceNote: 'Bargained' },
    ], 'retail', find);
    expect(shoeLine).toMatchObject({ needsNote: true, belowWholesale: true });
    expect(laceLine).toMatchObject({ needsNote: true, belowWholesale: false });
    expect(lineProblems([shoeLine, laceLine])).toEqual({ a: 'sell.error.noteNeeded' });
  });
});

describe('price versions', () => {
  it('names the version the phone shows, or the opId of an edit not sent yet', () => {
    const editOps = editOpsFrom([{ type: 'size.upsert', opId: 'op-size', payload: { sizeId: 's42' } }, { type: 'stock.create', opId: 'x', payload: {} }]);
    const lines = saleLines([{ key: 'a', productId: 'p1', sizeId: 's42', quantityUnits: 1, agreedPriceMinor: null, itemId: 'i1' }], 'retail', find);
    const payload = salePayload({ lines, payments: [{ paymentId: 'pay1', method: 'cash', amountMinor: 14000 }], priceType: 'retail', locationId: 'l1', editOps, recordedAt: 't' });
    expect(payload.items[0]).toMatchObject({ productVersion: 3, sizeEditOpId: 'op-size', setPriceMinor: 14000, lineTotalMinor: 14000 });
    expect(payload.items[0].sizeVersion).toBeUndefined();
    expect(payload.items[0].priceNote).toBeUndefined();
    expect(payload).toMatchObject({ subtotalMinor: 14000, paidMinor: 14000, creditMinor: 0, customerId: null });
    expect(JSON.stringify(payload)).not.toMatch(/cost/i); // the phone never sends a cost
  });
});

describe('payments', () => {
  it('offers only the business\'s switched-on methods, and both together only when both are on', () => {
    expect(paymentChoices(['cash', 'mobile_money'])).toEqual(['cash', 'mobile_money', 'both', 'credit', 'part']);
    expect(paymentChoices(['cash'])).toEqual(['cash', 'credit', 'part']);
  });
  it('makes amounts add up exactly; a free sale has no payment', () => {
    expect(paymentsFor('cash', 5000)).toEqual({ payments: [{ method: 'cash', amountMinor: 5000 }] });
    expect(paymentsFor('both', 5000, { cash: 3000, mobile_money: 2000 }).payments).toHaveLength(2);
    expect(paymentsFor('both', 5000, { cash: 3000, mobile_money: 1000 })).toEqual({ error: 'sell.error.mustAddUp' });
    expect(paymentsFor('both', 5000, { cash: 5000, mobile_money: 0 })).toEqual({ error: 'sell.error.bothAmounts' });
    expect(paymentsFor('cash', 0)).toEqual({ payments: [] });
  });
  it('credit has no payment; part-paid is more than 0 and less than the total', () => {
    expect(paymentsFor('credit', 5000)).toEqual({ payments: [] });
    expect(paymentsFor('part', 5000, { partMethod: 'mobile_money', part: 2000 })).toEqual({ payments: [{ method: 'mobile_money', amountMinor: 2000 }] });
    expect(paymentsFor('part', 5000, { partMethod: 'cash', part: 5000 })).toEqual({ error: 'sell.error.partAmount' });
    expect(paymentsFor('part', 5000, { partMethod: 'cash', part: 0 })).toEqual({ error: 'sell.error.partAmount' });
    expect(paymentsFor('part', 5000, { part: 1000 })).toEqual({ error: 'sell.error.partMethod' });
  });
  it('works out the change to give from what was handed over', () => {
    expect(changeToGive(20000, 17000)).toBe(3000);
    expect(changeToGive(15000, 17000)).toBeNull();
    expect(changeToGive(null, 17000)).toBeNull();
  });
});

describe('most sold and receipt numbers', () => {
  it('counts the last 7 days only, most lines first, and skips refused sales', () => {
    const now = Date.parse('2026-11-20T12:00:00.000Z');
    const sale = (day, ids, extra = {}) => ({ recordedAt: `2026-11-${day}T10:00:00.000Z`, items: ids.map((productId) => ({ productId })), ...extra });
    const sales = [sale('19', ['a', 'b']), sale('18', ['a']), sale('10', ['c', 'c', 'c']), sale('20', ['b', 'b', 'b'], { syncState: 'notAccepted' })];
    expect(mostSold(sales, now)).toEqual(['a', 'b']);
  });
  it('makes K7M-0001 style numbers', () => {
    expect(receiptNumber('K7M', 42)).toBe('K7M-0042');
    expect(receiptNumber('K7M', 12345)).toBe('K7M-12345');
  });
});
