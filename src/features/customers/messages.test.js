// Tests for the messages to customers (FE8 part B): a polite reminder and the balance, in the customer's
// language, with their name, the shop's name, the amount and (for reminders) since when.
import { describe, expect, it } from 'vitest';
import { balanceText, customerLanguage, reminderText } from './messages.js';

const currency = { code: 'GHS', symbol: 'GH₵', minorUnits: 2, symbolPosition: 'before', symbolSpace: ' ', decimalSeparator: '.', groupSeparator: ',' };
const business = { name: 'Ama Fabrics', currency, timezone: 'Africa/Accra' };
const esi = { name: 'Esi', language: 'tw', oldestUnpaidAt: '2026-11-03T09:00:00.000Z' };

describe('messages to customers', () => {
  it('writes the reminder in the customer\'s language, with the shop, amount and date', () => {
    expect(reminderText(esi, { language: 'en', business, settings: {}, owesMinor: 30000 }))
      .toBe('Hello Esi, this is Ama Fabrics. A friendly reminder that you owe GH₵ 300.00, since Tue 3 Nov. Thank you.');
    expect(reminderText(esi, { language: 'tw', business, settings: { businessName: 'Ama Shop' }, owesMinor: 30000 }))
      .toBe('Agoo Esi, yɛfiri Ama Shop. Yɛrekae wo sɛ wode GH₵ 300.00 ka fi Benada 3 Obubuo. Yɛda wo ase.');
  });
  it('says the balance three ways: owes, in credit, nothing', () => {
    const opts = { language: 'en', business, settings: {} };
    expect(balanceText(esi, { ...opts, owesMinor: 1500 })).toContain('Your balance with us is GH₵ 15.00.');
    expect(balanceText(esi, { ...opts, owesMinor: -2000 })).toContain('We owe you GH₵ 20.00');
    expect(balanceText(esi, { ...opts, owesMinor: 0 })).toContain('You owe nothing.');
  });
  it('uses the customer\'s language, else the business\'s, else English', () => {
    expect(customerLanguage({ language: 'tw' }, {})).toBe('tw');
    expect(customerLanguage({}, { defaultLanguage: 'tw' })).toBe('tw');
    expect(customerLanguage({}, {})).toBe('en');
  });
});
