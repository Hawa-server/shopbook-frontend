// The rules of a sale on the phone (FE7, Epic 3 AC1–AC19), as plain functions: the lines in the sale with
// their set price, agreed price and total (by api.md's sale rule), which price version each line names, the
// payment split, the checks before confirming, "Most sold this week", and receipt numbers.
// No React, no Dexie, so everything here is tested in sellRules.test.js.

import { lineTotal, needsPriceNote, saleTotals, setPrice } from '../../lib/saleRule.js';
import { countsAsSaved } from '../../sync/records.js';

export const MAX_ITEMS = 100; // api.md sale.create: 1–100 lines
export const MAX_QUANTITY = 100000; // per line, in the product's unit
export const QUICK_NOTES = ['bargained', 'regular', 'damaged', 'bulk']; // backlog Epic 3 AC9

// The key of a line in the sale: one line per product and size.
export const lineKey = (productId, sizeId) => `${productId}:${sizeId ?? ''}`;

// Which price version a line names (api.md sale.create): the product's (and size's) `version` the phone
// shows, or, when this phone edited it and the edit isn't confirmed yet, that edit's opId. `editOps`:
// { products: Map(productId → opId), sizes: Map(sizeId → opId) } of the latest UNSENT edit of each.
export function priceRef(product, size, editOps) {
  const ref = {};
  const productOp = editOps.products.get(product.id);
  if (productOp) ref.productEditOpId = productOp;
  else ref.productVersion = product.version;
  if (size) {
    const sizeOp = editOps.sizes.get(size.id);
    if (sizeOp) ref.sizeEditOpId = sizeOp;
    else ref.sizeVersion = size.version;
  }
  return ref;
}

// The latest unsent product and size edit of each, from the outbox (in order): what priceRef needs.
export function editOpsFrom(outboxOps) {
  const products = new Map();
  const sizes = new Map();
  for (const op of outboxOps) {
    if (op.type === 'product.upsert') products.set(op.payload.productId, op.opId);
    if (op.type === 'size.upsert') sizes.set(op.payload.sizeId, op.opId);
  }
  return { products, sizes };
}

// The sale's lines, worked out: each cart line { productId, sizeId, quantityUnits, agreedPriceMinor (null
// = the set price), priceNote } with its product, size, set price, agreed price, total (rounded by the sale
// rule) and whether it needs a note. `find`: { product(id), size(id) } from the catalogue.
export function saleLines(cart, priceType, find) {
  return cart.map((line) => {
    const product = find.product(line.productId);
    const size = line.sizeId ? find.size(line.sizeId) : null;
    const scale = product.unitScale ?? 1;
    const setPriceMinor = setPrice(priceType, product, size);
    const agreedPriceMinor = line.agreedPriceMinor ?? setPriceMinor;
    const { lineTotalMinor, rounded } = lineTotal(line.quantityUnits, agreedPriceMinor, scale);
    return {
      ...line, product, size, scale, setPriceMinor, agreedPriceMinor, lineTotalMinor, rounded,
      needsNote: needsPriceNote(agreedPriceMinor, setPriceMinor),
      // "Below the wholesale price" (AC10) only when there is a wholesale price to be below.
      belowWholesale: (size?.wholesaleMinor ?? product.wholesaleMinor) != null && agreedPriceMinor < (size?.wholesaleMinor ?? product.wholesaleMinor),
    };
  });
}

// What's wrong with the lines before continuing, by line key: a missing note for a changed price (AC9), or a
// quantity out of range. Empty when everything is fine.
export function lineProblems(lines) {
  const problems = {};
  for (const l of lines) {
    if (l.quantityUnits < 1 || l.quantityUnits > MAX_QUANTITY * l.scale) problems[l.key] = 'sell.error.quantity';
    else if (l.needsNote && !(l.priceNote ?? '').trim()) problems[l.key] = 'sell.error.noteNeeded';
    else if ((l.priceNote ?? '').trim().length > 200) problems[l.key] = 'stock.error.noteLong';
  }
  return problems;
}

// The ways to pay this business offers (AC12), from its switched-on methods: each method alone, "cash and
// MoMo" when both are on, then Credit (all on credit) and Part-paid (some now, the rest on credit).
export function paymentChoices(methods) {
  const on = methods.filter((m) => m === 'cash' || m === 'mobile_money');
  const choices = [...on];
  if (on.includes('cash') && on.includes('mobile_money')) choices.push('both');
  choices.push('credit', 'part');
  return choices;
}

// Whether a choice puts any of the sale on credit (then a customer is required, AC15).
export const isCredit = (choice) => choice === 'credit' || choice === 'part';

// The payments for a choice (AC13), or an error key. `amounts`: { cash, mobile_money } in minor units for
// "both"; { partMethod, part } for part-paid. A free sale (total 0) has no payments. Amounts must add up to
// the total exactly; part-paid is at least 1 and less than the total (the rest is credit); all on credit has
// no payment.
export function paymentsFor(choice, totalMinor, amounts = {}) {
  if (totalMinor === 0) return { payments: [] };
  if (choice === 'credit') return { payments: [] };
  if (choice === 'part') {
    const part = amounts.part ?? 0;
    if (!amounts.partMethod) return { error: 'sell.error.partMethod' };
    if (part < 1 || part >= totalMinor) return { error: 'sell.error.partAmount' };
    return { payments: [{ method: amounts.partMethod, amountMinor: part }] };
  }
  if (choice === 'cash' || choice === 'mobile_money') return { payments: [{ method: choice, amountMinor: totalMinor }] };
  if (choice === 'both') {
    const cash = amounts.cash ?? 0;
    const momo = amounts.mobile_money ?? 0;
    if (cash < 1 || momo < 1) return { error: 'sell.error.bothAmounts' };
    if (cash + momo !== totalMinor) return { error: 'sell.error.mustAddUp' };
    return { payments: [{ method: 'cash', amountMinor: cash }, { method: 'mobile_money', amountMinor: momo }] };
  }
  return { error: 'sell.error.choosePayment' };
}

// Change to give (AC14): what the customer handed over minus the cash part, or null when nothing (or too
// little) was typed. Only the sale amount is ever recorded as paid.
export function changeToGive(receivedMinor, cashMinor) {
  if (receivedMinor == null || receivedMinor < cashMinor) return null;
  return receivedMinor - cashMinor;
}

// The sale's totals (sale rule 3).
export const totalsOf = (lines, payments) => saleTotals(lines.map((l) => l.lineTotalMinor), payments.map((p) => p.amountMinor));

// "Most sold this week" (AC1): products in this phone's sales of the last 7 days, most lines first, ties by
// name. A refused sale doesn't count. Only products still for sale are kept by the screen.
export function mostSold(sales, now = Date.now(), limit = 8) {
  const since = now - 7 * 86_400_000;
  const counts = new Map();
  for (const sale of sales) {
    if (!countsAsSaved(sale) || Date.parse(sale.recordedAt) < since) continue;
    for (const item of sale.items ?? []) counts.set(item.productId, (counts.get(item.productId) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([productId]) => productId);
}

// A receipt number (api.md: K7M-0001…); the counter itself lives in db/receiptCounter.js.
export { formatReceiptNumber as receiptNumber } from '../../db/receiptCounter.js';

// The sale.create payload (api.md), without saleId and receiptNumber (made in the saving transaction).
export function salePayload({ lines, payments, priceType, customerId = null, locationId, editOps, recordedAt }) {
  const items = lines.map((l) => {
    const item = {
      itemId: l.itemId, productId: l.productId, sizeId: l.sizeId ?? null, quantityUnits: l.quantityUnits,
      ...priceRef(l.product, l.size, editOps),
      setPriceMinor: l.setPriceMinor, agreedPriceMinor: l.agreedPriceMinor, lineTotalMinor: l.lineTotalMinor,
    };
    if (l.needsNote) item.priceNote = l.priceNote.trim();
    return item;
  });
  const totals = totalsOf(lines, payments);
  return {
    locationId, customerId, priceType, items,
    payments: payments.map((p) => ({ paymentId: p.paymentId, method: p.method, amountMinor: p.amountMinor })),
    ...totals, recordedAt,
  };
}
