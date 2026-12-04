// Tests for the debt rules (FE8 part A): this phone's unsent records on top of the server's balance, the
// repayment warning (never a block), which records can be reversed, and shared phone numbers.
import { describe, expect, it } from 'vitest';
import { canReverse, hasUnsentFor, repaymentCheck, reversalOf, samePhone, unsentChangeFor } from './debtRules.js';

describe('unsent records on top of the server\'s balance', () => {
  const originals = { repayments: new Map([['r0', { id: 'r0', amountMinor: 50000 }]]), openingDebts: new Map([['o0', { amountMinor: 30000 }]]), debtWriteOffs: new Map([['w0', { amountMinor: 1000 }]]) };
  const ops = [
    { type: 'sale.create', payload: { customerId: 'c1', creditMinor: 12000 } },
    { type: 'repayment.create', payload: { customerId: 'c1', amountMinor: 5000 } },
    { type: 'repayment.create', payload: { customerId: 'c1', correctsRepaymentId: 'r0' } }, // undoes 500.00 paid
    { type: 'openingDebt.create', payload: { customerId: 'c1', amountMinor: 2000 } },
    { type: 'openingDebt.create', payload: { customerId: 'c1', correctsOpeningDebtId: 'o0' } },
    { type: 'debtWriteOff.create', payload: { customerId: 'c1', amountMinor: 700 } },
    { type: 'debtWriteOff.create', payload: { customerId: 'c1', correctsDebtWriteOffId: 'w0' } },
    { type: 'sale.create', payload: { customerId: 'c2', creditMinor: 99999 } },
    { type: 'customer.upsert', payload: { customerId: 'c1', fields: {} } },
  ];
  it('adds credit, takes off repayments and write-offs, and a reversal undoes its original in full', () => {
    expect(unsentChangeFor('c1', ops, originals)).toBe(12000 - 5000 + 50000 + 2000 - 30000 - 700 + 1000);
    expect(hasUnsentFor('c1', ops)).toBe(true);
    expect(hasUnsentFor('c3', ops)).toBe(false);
  });
});

describe('a repayment is never blocked', () => {
  it('within what is owed: no warning', () => expect(repaymentCheck(5000, 12000)).toEqual({ overMinor: 0, owesAfterMinor: 7000 }));
  it('more than owed: the extra becomes credit', () => expect(repaymentCheck(15000, 12000)).toEqual({ overMinor: 3000, owesAfterMinor: -3000 }));
  it('nothing owed: all of it is extra', () => expect(repaymentCheck(1000, 0)).toEqual({ overMinor: 1000, owesAfterMinor: -1000 }));
});

describe('reversals (Decision 4-9)', () => {
  const field = 'correctsRepaymentId';
  const a = { id: 'a' };
  const b = { id: 'b' };
  const reversalOfA = { id: 'x', correctsRepaymentId: 'a', correctionReason: 'Typed 500' };
  it('can reverse an original once; never a reversal; not while one is waiting to be sent', () => {
    expect(canReverse(a, [a, b, reversalOfA], [], field)).toBe(false);
    expect(canReverse(b, [a, b, reversalOfA], [], field)).toBe(true);
    expect(canReverse(reversalOfA, [a, b, reversalOfA], [], field)).toBe(false);
    expect(canReverse(b, [a, b], [{ payload: { correctsRepaymentId: 'b' } }], field)).toBe(false);
    expect(reversalOf(a, [a, b, reversalOfA], field)).toBe(reversalOfA);
  });
});

describe('the same phone number (AC3)', () => {
  it('finds another customer with the number, never the one being edited', () => {
    const customers = [{ id: 'c1', name: 'Ama Mensah', phone: '+233245551234' }, { id: 'c2', name: 'Kofi', phone: null }];
    expect(samePhone(customers, '+233245551234')?.name).toBe('Ama Mensah');
    expect(samePhone(customers, '+233245551234', 'c1')).toBeNull();
    expect(samePhone(customers, null)).toBeNull();
  });
});
