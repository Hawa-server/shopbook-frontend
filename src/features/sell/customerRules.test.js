// Tests for customers in a sale (FE7 part B): customers added on this phone shown before they're sent,
// searching, unsent credit ("Updating…"), and the credit-limit check.
import { describe, expect, it } from 'vitest';
import { creditCheck, customersWithPending, searchCustomers, unsentCreditFor } from './customerRules.js';

const ama = { id: 'c1', name: 'Ama Owusu', phone: '+233245551234', balanceMinor: 45000, creditLimitMinor: 50000, isHidden: false };
const kofi = { id: 'c2', name: 'Kofi Mensah', phone: null, balanceMinor: 0, creditLimitMinor: null, isHidden: false };
const hidden = { id: 'c3', name: 'Ama Hidden', phone: null, balanceMinor: 0, creditLimitMinor: null, isHidden: true };

describe('customers', () => {
  it('lays a customer added on this phone on top, with nothing owed and the business\'s default limit', () => {
    const ops = [{ type: 'customer.upsert', payload: { customerId: 'c9', baseVersion: null, fields: { name: 'Esi', phone: '020 111 2222', language: 'tw' } } }];
    const all = customersWithPending([ama], ops, 30000);
    expect(all.find((c) => c.id === 'c9')).toMatchObject({ name: 'Esi', balanceMinor: 0, creditLimitMinor: 30000, pending: true, typedPhone: '020 111 2222' });
  });
  it('finds by name or by phone digits (local or international), and never shows hidden customers', () => {
    expect(searchCustomers([ama, kofi, hidden], 'ama').map((c) => c.id)).toEqual(['c1']);
    expect(searchCustomers([ama, kofi, hidden], '0245551234').map((c) => c.id)).toEqual(['c1']);
    expect(searchCustomers([ama, kofi, hidden], '').map((c) => c.id)).toEqual(['c1', 'c2']);
  });
});

describe('credit', () => {
  it('adds up this phone\'s unsent credit for a customer', () => {
    const ops = [
      { type: 'sale.create', payload: { customerId: 'c1', creditMinor: 3000 } },
      { type: 'sale.create', payload: { customerId: 'c2', creditMinor: 9000 } },
      { type: 'sale.create', payload: { customerId: 'c1', creditMinor: 2000 } },
    ];
    expect(unsentCreditFor('c1', ops)).toBe(5000);
  });
  it('is over the limit when server balance + unsent + this credit goes above it (AC16)', () => {
    expect(creditCheck(ama, 5000, 15000)).toEqual({ newBalanceMinor: 65000, limitMinor: 50000, over: true });
    expect(creditCheck(ama, 0, 5000)).toEqual({ newBalanceMinor: 50000, limitMinor: 50000, over: false }); // exactly at the limit
    expect(creditCheck(kofi, 0, 999999).over).toBe(false); // no limit
    expect(creditCheck(ama, 0, 0).over).toBe(false); // nothing on credit
  });
});
