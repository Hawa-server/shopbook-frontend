// Tests for "Refund to check" in words (FE11, api.md `refundExcessMinor` since 30 Nov 2026): with the amount
// over the rules, flagged only for debt still owed (0), and the older wording when the server gave no amount.
import { describe, expect, it } from 'vitest';
import { checkLines } from './checkWords.js';
import { translate } from '../../i18n/translate.js';

const t = (key, params) => translate('en', key, params);
const words = { t, saleReceipts: new Map([['s1', 'K7M-0042']]), money: (m) => `GH₵ ${(m / 100).toFixed(2)}`, methodName: (c) => (c === 'cash' ? 'Cash' : 'MoMo') };
const item = (extra) => ({ type: 'correction', flags: ['refundCheck'], record: { receiptNumber: 'K7M-0051', originalSaleId: 's1', refundMethod: 'cash', ...extra } });

describe('refund to check in words', () => {
  it('says how much more went back than was paid, and how', () => {
    expect(checkLines(item({ refundExcessMinor: 10000 }), words)).toEqual(['Refund to check: GH₵ 100.00 more was given back in Cash than was paid for sale K7M-0042']);
  });
  it('flagged only because the sale\'s debt was still owed', () => {
    expect(checkLines(item({ refundExcessMinor: 0 }), words)).toEqual(["Refund to check: return K7M-0051 on sale K7M-0042 gave money back while the sale's debt was still owed"]);
  });
  it('a correction saved before the server kept the amount keeps the earlier wording', () => {
    expect(checkLines(item({ refundExcessMinor: null }), words)).toEqual(['Refund to check: return K7M-0051 on sale K7M-0042 gave back more than was paid for it']);
  });
});
