// Tests for the receipt message (FE7 part B, AC21): in the customer's language, every line in one format,
// total, payments, what's still owed, and the WhatsApp and SMS links.
import { describe, expect, it } from 'vitest';
import { receiptText, smsLink, whatsAppLink } from './receiptText.js';

const currency = { code: 'GHS', symbol: 'GH₵', minorUnits: 2, symbolPosition: 'before', symbolSpace: '\u00a0', decimalSeparator: '.', groupSeparator: ',' };
const business = { name: 'Ama Fabrics', currency, timezone: 'Africa/Accra' };
const sale = {
  receiptNumber: 'K7M-0042', recordedAt: '2026-11-03T14:15:00.000Z', subtotalMinor: 12753, creditMinor: 2753,
  items: [
    { productName: 'Black sandal', sizeLabel: '42', unit: 'pair', unitScale: 1, quantityUnits: 1, agreedPriceMinor: 12000, lineTotalMinor: 12000 },
    { productName: 'Lace', sizeLabel: null, unit: 'yard', unitScale: 2, quantityUnits: 1, agreedPriceMinor: 1505, lineTotalMinor: 753 },
  ],
  payments: [{ method: 'cash', amountMinor: 10000 }],
};
const pay = (code, t) => t(`payment.${code}`);

describe('receipt text', () => {
  it('writes every line, the total, the payment and what is still owed, in English', () => {
    const text = receiptText(sale, { language: 'en', business, settings: { businessName: 'Ama Fabrics', receiptNote: 'Thank you' }, paymentName: pay });
    expect(text).toContain('Receipt K7M-0042');
    expect(text).toContain('Tue 3 Nov');
    expect(text).toContain('Black sandal · 42\n1 × GH₵ 120.00 = GH₵ 120.00');
    expect(text).toContain('Lace\n0.5 yards × GH₵ 15.05 = GH₵ 7.53');
    expect(text).toContain('Total: GH₵ 127.53');
    expect(text).toContain('Paid (Cash): GH₵ 100.00');
    expect(text).toContain('Still owed: GH₵ 27.53');
    expect(text.endsWith('Thank you')).toBe(true);
  });
  it('is written in the customer\'s language (Twi), names and amounts as they are', () => {
    const text = receiptText(sale, { language: 'tw', business, settings: {}, paymentName: pay });
    expect(text).toContain('Krataa K7M-0042');
    expect(text).toContain('Benada 3 Obubuo');
    expect(text).toContain('Black sandal · 42');
    expect(text).not.toContain('Total:');
  });
  it('opens WhatsApp without the "+" and SMS with it, the message encoded', () => {
    expect(whatsAppLink('+233245551234', 'Hi & bye')).toBe('https://wa.me/233245551234?text=Hi%20%26%20bye');
    expect(smsLink('+233245551234', 'Hi')).toBe('sms:+233245551234?body=Hi');
  });
});
