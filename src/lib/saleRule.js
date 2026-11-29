// The sale rule (api.md "The sale rule (server and phone)"): how every number of a sale is worked out, the
// same way on the phone and the server. Whole numbers only (minor units, e.g. pesewas), never floating
// point. The server recalculates everything and refuses a sale whose figures differ
// (SALE_TOTALS_MISMATCH), so this file must follow api.md exactly; saleRule.test.js checks it against
// api.md's shared fixtures, read from the file itself.
// No React, no Dexie: plain functions.

// 1. The set price of a line, from the product and size versions the phone has:
//    retail: the size's own retail price, else the product's;
//    wholesale: the size's own wholesale, else the product's wholesale, else the retail price from above.
export function setPrice(priceType, product, size) {
  const retail = size?.retailMinor ?? product.retailMinor;
  if (priceType !== 'wholesale') return retail;
  return size?.wholesaleMinor ?? product.wholesaleMinor ?? retail;
}

// 2. A line's total: quantityUnits × agreedPriceMinor ÷ unitScale, rounded to the nearest minor unit, halves
//    up, in integers: floor((2 × q × p + scale) / (2 × scale)). `rounded` is true when the exact amount had a
//    half (a half yard at an odd price): the line is saved anyway and the server flags it `roundedLine`.
//    The largest line (200,000 half yards at 100,000,000) stays well inside safe integers (4 × 10^13).
export function lineTotal(quantityUnits, agreedPriceMinor, unitScale = 1) {
  const twice = 2 * quantityUnits * agreedPriceMinor;
  const lineTotalMinor = Math.floor((twice + unitScale) / (2 * unitScale));
  return { lineTotalMinor, rounded: (quantityUnits * agreedPriceMinor) % unitScale !== 0 };
}

// 3. The sale's totals: subtotal = Σ line totals, paid = Σ payments, credit = subtotal − paid (never below 0;
//    the screens never let paid go above the subtotal).
export function saleTotals(lineTotals, paymentAmounts) {
  const subtotalMinor = lineTotals.reduce((sum, n) => sum + n, 0);
  const paidMinor = paymentAmounts.reduce((sum, n) => sum + n, 0);
  return { subtotalMinor, paidMinor, creditMinor: Math.max(subtotalMinor - paidMinor, 0) };
}

// 4. A line whose agreed price differs from its set price needs a note.
export const needsPriceNote = (agreedPriceMinor, setPriceMinor) => agreedPriceMinor !== setPriceMinor;
