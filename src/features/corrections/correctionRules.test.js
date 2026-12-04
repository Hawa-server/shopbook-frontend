// Tests for the return rules (FE9 part A): what's left to return, the sale's state, the phone's best estimate
// of what's owed and paid on a sale, the settlement order (debt first, then money back up to what was paid,
// then credit or no refund) always adding up exactly, values by the sale rule, and the return period.
import { describe, expect, it } from 'vitest';
import { anythingLeft, debtLeftOnSale, leftToReturn, oldestPeriod, paidLeftForSale, returnPeriodCheck, returnablesOf, returnedSoFar, saleState, settleExchange, settleReturn, valueIn } from './correctionRules.js';

const sale = {
  id: 's1', customerId: 'c1', creditMinor: 4000, paidMinor: 8000, recordedAt: '2026-11-10T10:00:00.000Z',
  items: [{ id: 'l1', quantityUnits: 2 }, { id: 'l2', quantityUnits: 1 }],
};
const ret = (items, extra = {}) => ({ originalSaleId: 's1', type: 'return', items: items.map(([line, q]) => ({ direction: 'in', originalSaleItemId: line, quantityUnits: q })), ...extra });

describe('what can still come back', () => {
  it('subtracts every earlier return the phone has, and ignores a refused one', () => {
    const corrections = [ret([['l1', 1]]), ret([['l1', 1]], { syncState: 'notAccepted' })];
    expect(returnedSoFar('l1', corrections)).toBe(1);
    expect(leftToReturn(sale.items[0], corrections)).toBe(1);
    expect(leftToReturn(sale.items[1], corrections)).toBe(1);
  });
  it('says Partly returned, Returned or Exchanged', () => {
    expect(saleState(sale, [])).toBeNull();
    expect(saleState(sale, [ret([['l1', 1]])])).toBe('partly');
    expect(saleState(sale, [ret([['l1', 2], ['l2', 1]])])).toBe('returned');
    expect(saleState(sale, [ret([['l1', 1]], { type: 'exchange' })])).toBe('exchanged');
  });
});

describe('the phone\'s best estimate of what is owed and paid on the sale', () => {
  it('takes earlier corrections into account and never goes above what the customer owes now', () => {
    const corrections = [ret([['l1', 1]], { debtReducedMinor: 1000, refundMinor: 500 }), ret([], { type: 'exchange', extraCreditMinor: 300, extraPaidMinor: 200 })];
    expect(debtLeftOnSale(sale, corrections, 99999)).toBe(4000 + 300 - 1000);
    expect(debtLeftOnSale(sale, corrections, 2000)).toBe(2000); // the customer only owes 2,000 in total now
    expect(debtLeftOnSale({ ...sale, customerId: null }, corrections, 99999)).toBe(0);
    expect(paidLeftForSale(sale, corrections)).toBe(8000 + 200 - 500);
  });
});

describe('settling a return (Decision 3-10, AC30)', () => {
  const total = (s) => s.debtReducedMinor + s.refundMinor + s.keptAsCreditMinor + s.noRefundMinor;
  it('takes the debt off first, then money back as chosen', () => {
    const s = settleReturn({ valueMinor: 10000, debtLeftMinor: 4000, paidLeftMinor: 8000, choice: 'cash', hasCustomer: true });
    expect(s).toMatchObject({ debtReducedMinor: 4000, refundMinor: 6000, refundMethod: 'cash', keptAsCreditMinor: 0, noRefundMinor: 0, capped: false });
    expect(total(s)).toBe(10000);
  });
  it('never gives back more than was paid: the rest becomes credit (with a customer) or no refund (without)', () => {
    const withC = settleReturn({ valueMinor: 10000, debtLeftMinor: 0, paidLeftMinor: 3000, choice: 'mobile_money', hasCustomer: true });
    expect(withC).toMatchObject({ refundMinor: 3000, refundMethod: 'mobile_money', keptAsCreditMinor: 7000, capped: true });
    const without = settleReturn({ valueMinor: 10000, debtLeftMinor: 0, paidLeftMinor: 3000, choice: 'cash', hasCustomer: false });
    expect(without).toMatchObject({ refundMinor: 3000, noRefundMinor: 7000, capped: true });
    expect(total(withC)).toBe(10000);
    expect(total(without)).toBe(10000);
  });
  it('kept as credit, no refund, and all of it off the debt', () => {
    expect(settleReturn({ valueMinor: 5000, debtLeftMinor: 0, paidLeftMinor: 5000, choice: 'credit', hasCustomer: true })).toMatchObject({ keptAsCreditMinor: 5000 });
    expect(settleReturn({ valueMinor: 5000, debtLeftMinor: 0, paidLeftMinor: 5000, choice: 'credit', hasCustomer: false })).toMatchObject({ noRefundMinor: 5000 });
    expect(settleReturn({ valueMinor: 5000, debtLeftMinor: 0, paidLeftMinor: 5000, choice: 'none', hasCustomer: true })).toMatchObject({ noRefundMinor: 5000 });
    expect(settleReturn({ valueMinor: 3000, debtLeftMinor: 4000, paidLeftMinor: 0, choice: 'cash', hasCustomer: true })).toMatchObject({ debtReducedMinor: 3000, refundMinor: 0, refundMethod: null });
  });
});

describe('values and the return period', () => {
  it('values each item by the sale rule (half yards rounded halves up)', () => {
    expect(valueIn([{ quantityUnits: 1, priceMinor: 11000, unitScale: 1 }, { quantityUnits: 1, priceMinor: 1505, unitScale: 2 }])).toBe(11000 + 753);
  });
  it('counts business days from the sale to today against the return period', () => {
    expect(returnPeriodCheck(sale, '2026-11-17T09:00:00.000Z', 'Africa/Accra', 7)).toEqual({ daysOld: 7, late: false });
    expect(returnPeriodCheck(sale, '2026-11-22T09:00:00.000Z', 'Africa/Accra', 7)).toEqual({ daysOld: 12, late: true });
  });
});

// FE9 part B: exchanges, and returning goods that went out in an exchange.
const exch = (inItems, outItems, extra = {}) => ({
  id: 'x1', receiptNumber: 'K7M-0060', originalSaleId: 's1', type: 'exchange', recordedAt: '2026-11-20T10:00:00.000Z',
  items: [
    ...inItems.map(([line, q]) => ({ direction: 'in', originalSaleItemId: line, quantityUnits: q })),
    ...outItems.map(([id, q, price]) => ({ id, direction: 'out', productId: 'p9', sizeId: 'z41', productName: 'Sandal', sizeLabel: '41', unit: 'pair', unitScale: 1, quantityUnits: q, priceMinor: price })),
  ],
  ...extra,
});

describe('what can come back after an exchange', () => {
  it('offers the sale lines, then what went out in its exchanges, at the price it went out at and dated from the exchange', () => {
    const corrections = [exch([['l2', 1]], [['o1', 1, 9000]])];
    const all = returnablesOf(sale, corrections);
    expect(all.map((r) => [r.id, r.from])).toEqual([['l1', 'sale'], ['l2', 'sale'], ['o1', 'exchange']]);
    expect(all[2]).toMatchObject({ agreedPriceMinor: 9000, recordedAt: '2026-11-20T10:00:00.000Z', exchangeReceipt: 'K7M-0060' });
  });
  it('counts what came back of an exchanged item by originalCorrectionItemId, and ignores a refused exchange', () => {
    const back = { originalSaleId: 's1', type: 'return', items: [{ direction: 'in', originalCorrectionItemId: 'o1', quantityUnits: 1 }] };
    const corrections = [exch([['l2', 1]], [['o1', 1, 9000]]), back];
    const o1 = returnablesOf(sale, corrections).find((r) => r.id === 'o1');
    expect(leftToReturn(o1, corrections)).toBe(0);
    expect(returnablesOf(sale, [exch([], [['o2', 1, 1]], { syncState: 'notAccepted' })]).map((r) => r.id)).toEqual(['l1', 'l2']);
  });
  it('knows when nothing at all is left', () => {
    expect(anythingLeft(sale, [])).toBe(true);
    expect(anythingLeft(sale, [ret([['l1', 2], ['l2', 1]])])).toBe(false);
    expect(anythingLeft(sale, [exch([['l1', 2], ['l2', 1]], [['o1', 1, 9000]])])).toBe(true);
  });
  it('the oldest item chosen decides the return period', () => {
    const items = [{ recordedAt: '2026-11-10T10:00:00.000Z' }, { recordedAt: '2026-11-20T10:00:00.000Z' }];
    expect(oldestPeriod(items, '2026-11-22T10:00:00.000Z', 'Africa/Accra', 7)).toEqual({ daysOld: 12, late: true });
    expect(oldestPeriod([items[1]], '2026-11-22T10:00:00.000Z', 'Africa/Accra', 7)).toEqual({ daysOld: 2, late: false });
  });
});

describe('settling an exchange (api.md "The two directions of an exchange")', () => {
  const base = { debtLeftMinor: 0, paidLeftMinor: 12000, hasCustomer: true };
  const addsUp = (s, valueInMinor, valueOutMinor) => {
    expect(s.extraPaidMinor + s.extraCreditMinor).toBe(Math.max(valueOutMinor - valueInMinor, 0));
    expect(s.debtReducedMinor + s.refundMinor + s.keptAsCreditMinor + s.noRefundMinor).toBe(Math.max(valueInMinor - valueOutMinor, 0));
  };
  it('an even swap (size 40 for 41 at the same price) has everything 0', () => {
    const s = settleExchange({ ...base, valueInMinor: 12000, valueOutMinor: 12000 });
    expect(s).toMatchObject({ diffMinor: 0, extraPaidMinor: 0, extraCreditMinor: 0, debtReducedMinor: 0, refundMinor: 0, error: null });
    addsUp(s, 12000, 12000);
  });
  it('dearer: the customer pays the difference now, on credit, or part now and the rest on credit', () => {
    const now = settleExchange({ ...base, valueInMinor: 10000, valueOutMinor: 15000, payChoice: 'mobile_money' });
    expect(now).toMatchObject({ extraPaidMinor: 5000, extraPaidMethod: 'mobile_money', extraCreditMinor: 0 });
    addsUp(now, 10000, 15000);
    const credit = settleExchange({ ...base, valueInMinor: 10000, valueOutMinor: 15000, payChoice: 'credit' });
    expect(credit).toMatchObject({ extraPaidMinor: 0, extraCreditMinor: 5000 });
    const part = settleExchange({ ...base, valueInMinor: 10000, valueOutMinor: 15000, payChoice: 'part', partPaidMinor: 2000, partMethod: 'cash' });
    expect(part).toMatchObject({ extraPaidMinor: 2000, extraPaidMethod: 'cash', extraCreditMinor: 3000 });
    addsUp(part, 10000, 15000);
  });
  it('dearer: credit needs the sale\'s customer; part-paid needs an amount in range and a method; a choice is needed', () => {
    expect(settleExchange({ ...base, hasCustomer: false, valueInMinor: 1, valueOutMinor: 2, payChoice: 'credit' }).error).toBe('exch.error.needsCustomer');
    expect(settleExchange({ ...base, valueInMinor: 10000, valueOutMinor: 15000, payChoice: 'part', partPaidMinor: 5000, partMethod: 'cash' }).error).toBe('exch.error.partAmount');
    expect(settleExchange({ ...base, valueInMinor: 10000, valueOutMinor: 15000, payChoice: 'part', partPaidMinor: 100 }).error).toBe('sell.error.partMethod');
    expect(settleExchange({ ...base, valueInMinor: 10000, valueOutMinor: 15000 }).error).toBe('exch.error.choosePay');
  });
  it('cheaper: the difference is settled exactly like a return (off this sale\'s debt first)', () => {
    const s = settleExchange({ ...base, debtLeftMinor: 1000, valueInMinor: 15000, valueOutMinor: 10000, choice: 'cash' });
    expect(s).toMatchObject({ diffMinor: -5000, debtReducedMinor: 1000, refundMinor: 4000, refundMethod: 'cash', extraPaidMinor: 0, extraCreditMinor: 0 });
    addsUp(s, 15000, 10000);
  });
  it('an exchange put on credit counts in what is still owed on the sale, and money paid in it can go back later', () => {
    const credit = exch([['l1', 1]], [['o1', 1, 9000]], { extraCreditMinor: 3000, extraPaidMinor: 2000, debtReducedMinor: 0, refundMinor: 0 });
    expect(debtLeftOnSale(sale, [credit], 100000)).toBe(7000);
    expect(paidLeftForSale(sale, [credit])).toBe(10000);
  });
});
