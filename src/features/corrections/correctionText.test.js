// Tests for the return / exchange receipt message (FE9): an exchange lists what came back and what went out
// with each value, how the difference was settled, and "Even swap" when nothing changed hands.
import { describe, expect, it } from 'vitest';
import { correctionText } from './correctionText.js';

const currency = { code: 'GHS', symbol: 'GH₵', minorUnits: 2, symbolPosition: 'before', symbolSpace: '\u00a0', decimalSeparator: '.', groupSeparator: ',' };
const business = { name: 'Ama Shoes', currency, timezone: 'Africa/Accra' };
const item = (direction, sizeLabel, price) => ({ id: sizeLabel, direction, productName: 'Black sandal', sizeLabel, unit: 'pair', unitScale: 1, quantityUnits: 1, priceMinor: price, lineValueMinor: price });
const base = {
  type: 'exchange', receiptNumber: 'K7M-0052', recordedAt: '2026-11-30T10:00:00.000Z',
  debtReducedMinor: 0, refundMinor: 0, keptAsCreditMinor: 0, noRefundMinor: 0, extraPaidMinor: 0, extraPaidMethod: null, extraCreditMinor: 0,
};
const text = (c) => correctionText(c, { language: 'en', business, settings: {}, saleReceipt: 'K7M-0050', paymentName: (code) => (code === 'cash' ? 'Cash' : 'MoMo') });

describe('exchange receipt message', () => {
  it('an even swap of size 40 for 41', () => {
    const msg = text({ ...base, valueInMinor: 12000, valueOutMinor: 12000, items: [item('in', '40', 12000), item('out', '41', 12000)] });
    expect(msg).toContain('Exchange for K7M-0050');
    expect(msg).toMatch(/Coming back:\nBlack sandal · 40\n1 × GH₵\s120\.00 = GH₵\s120\.00/);
    expect(msg).toMatch(/Going out:\nBlack sandal · 41\n1 × GH₵\s120\.00 = GH₵\s120\.00/);
    expect(msg).toContain('Even swap: nothing to pay or give back.');
  });
  it('a dearer swap says what was paid now and what went on credit', () => {
    const msg = text({ ...base, valueInMinor: 12000, valueOutMinor: 15000, extraPaidMinor: 1000, extraPaidMethod: 'cash', extraCreditMinor: 2000, items: [item('in', '40', 12000), item('out', '41', 15000)] });
    expect(msg).toContain('Paid GH₵\u00a010.00 in Cash');
    expect(msg).toContain('GH₵\u00a020.00 on credit');
    expect(msg).not.toContain('Even swap');
  });
  it('a return has no "Coming back" heading and no going-out part', () => {
    const msg = text({ ...base, type: 'return', valueInMinor: 12000, valueOutMinor: 0, refundMinor: 12000, refundMethod: 'cash', items: [item('in', '40', 12000)] });
    expect(msg).toContain('Return for K7M-0050');
    expect(msg).not.toContain('Coming back');
    expect(msg).not.toContain('Going out');
  });
});
