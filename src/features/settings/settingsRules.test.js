// Tests for Business settings (FE13 part A): only what changed is sent; names and notes are tidied; ways to
// pay keep at least one and follow the country's order; numbers within api.md's limits; a switched-off way
// to pay is noticed (for the warning).
import { describe, expect, it } from 'vitest';
import { formFrom, methodsSwitchedOff, settingsChanges } from './settingsRules.js';

const currency = { code: 'GHS', symbol: 'GH₵', minorUnits: 2, symbolPosition: 'before', symbolSpace: ' ', decimalSeparator: '.', groupSeparator: ',' };
const settings = { businessName: 'Ama Fabrics', receiptPhone: null, receiptNote: null, defaultLanguage: 'en', paymentMethods: ['cash', 'mobile_money'], lowStockThreshold: 3, returnPeriodDays: 7, defaultCreditLimitMinor: null, version: 2 };
const opts = { currency, countryMethods: ['cash', 'mobile_money'] };

describe('business settings', () => {
  it('nothing changed: nothing to send', () => {
    expect(settingsChanges(settings, formFrom(settings, currency), opts)).toEqual({ changes: {}, problems: {} });
  });
  it('sends only what changed, tidied; an empty phone or note is null; the credit limit in minor units', () => {
    const form = { ...formFrom(settings, currency), businessName: '  Ama   Fabrics & Shoes ', receiptPhone: ' 024 123 4567 ', defaultCreditLimit: '500', returnPeriodDays: '14' };
    expect(settingsChanges(settings, form, opts)).toEqual({ changes: { businessName: 'Ama Fabrics & Shoes', receiptPhone: '024 123 4567', returnPeriodDays: 14, defaultCreditLimitMinor: 50000 }, problems: {} });
    const cleared = settingsChanges({ ...settings, receiptNote: 'Thank you', defaultCreditLimitMinor: 50000 }, { ...formFrom(settings, currency), receiptNote: '  ', defaultCreditLimit: '' }, opts);
    expect(cleared.changes).toEqual({ receiptNote: null, defaultCreditLimitMinor: null });
  });
  it('ways to pay: at least one, in the country\'s order; switching one off is noticed', () => {
    expect(settingsChanges(settings, { ...formFrom(settings, currency), paymentMethods: [] }, opts).problems).toEqual({ paymentMethods: 'settings.error.methods' });
    const r = settingsChanges(settings, { ...formFrom(settings, currency), paymentMethods: ['cash'] }, opts);
    expect(r.changes).toEqual({ paymentMethods: ['cash'] });
    expect(methodsSwitchedOff(settings, r.changes)).toEqual(['mobile_money']);
    expect(settingsChanges({ ...settings, paymentMethods: ['cash'] }, { ...formFrom(settings, currency), paymentMethods: ['mobile_money', 'cash'] }, opts).changes).toEqual({ paymentMethods: ['cash', 'mobile_money'] });
  });
  it('the same ways to pay in another order is not a change; a limit of GH₵ 1,000.00 comes back unchanged', () => {
    const start = { ...settings, paymentMethods: ['mobile_money', 'cash'], defaultCreditLimitMinor: 100000 };
    expect(formFrom(start, currency).defaultCreditLimit).toBe('1,000.00');
    expect(settingsChanges(start, formFrom(start, currency), opts)).toEqual({ changes: {}, problems: {} });
  });
  it('limits: a name 1–60, a phone up to 20, a note up to 120, whole numbers in range', () => {
    const bad = { ...formFrom(settings, currency), businessName: ' ', receiptPhone: '1'.repeat(21), receiptNote: 'x'.repeat(121), lowStockThreshold: '2.5', returnPeriodDays: '366', defaultCreditLimit: 'abc' };
    expect(Object.keys(settingsChanges(settings, bad, opts).problems).sort()).toEqual(['businessName', 'defaultCreditLimit', 'lowStockThreshold', 'receiptNote', 'receiptPhone', 'returnPeriodDays']);
  });
});
