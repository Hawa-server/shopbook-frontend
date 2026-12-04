// The rules for returns (FE9 part A, Epic 3 AC26–AC37; api.md correction.create), as plain functions: no
// React, no Dexie, tested in correctionRules.test.js. Exchanges (part B) build on the same functions.
//
// The phone works with WHAT IT KNOWS (owner's decision, 30 Nov 2026): the server decides which sale a
// repayment paid off, so "what's still owed on this sale" is the phone's best estimate. That's safe: the
// server never refuses a return for it; it turns any extra into credit for the customer, or flags "Refund
// to check" for the owner.

import { lineTotal } from '../../lib/saleRule.js';
import { businessDay } from '../../lib/dates.js';
import { daysBetween } from '../../lib/reminderRule.js';
import { countsAsSaved } from '../../sync/records.js';

// The corrections of one sale that count (a refused one doesn't).
const ofSale = (sale, corrections) => corrections.filter((c) => c.originalSaleId === sale.id && countsAsSaved(c));

// How much of a sale line (or of an item that went out in an exchange) has come back already, in units, from
// every correction the phone has. An item coming back names one or the other (api.md), and ids are UUIDs.
export function returnedSoFar(itemId, corrections) {
  let units = 0;
  for (const c of corrections) {
    if (!countsAsSaved(c)) continue;
    for (const item of c.items ?? []) {
      if (item.direction === 'in' && (item.originalSaleItemId ?? item.originalCorrectionItemId) === itemId) units += item.quantityUnits;
    }
  }
  return units;
}

// Everything of one sale that can come back (FE9 part B; api.md `exchangeItemId`, since 25 Nov 2026): its own
// lines, then the items that went out in its earlier exchanges (the bag a customer got in an exchange can be
// returned later, by the same rules). Each is shaped like a sale line, plus:
//   `from`: 'sale' (sent as saleItemId) or 'exchange' (sent as exchangeItemId);
//   `agreedPriceMinor`: the price it was sold or went out at (the most a return can give per unit);
//   `recordedAt`: the sale's or the exchange's date (the return period counts from it).
// A refused exchange doesn't count (its goods never went out as far as the server knows).
export function returnablesOf(sale, corrections) {
  const fromSale = sale.items.map((line) => ({ ...line, from: 'sale', recordedAt: sale.recordedAt }));
  const fromExchanges = ofSale(sale, corrections)
    .filter((c) => c.type === 'exchange')
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    .flatMap((c) => (c.items ?? []).filter((i) => i.direction === 'out').map((i) => ({
      id: i.id, productId: i.productId, sizeId: i.sizeId ?? null, productName: i.productName, sizeLabel: i.sizeLabel ?? null,
      unit: i.unit, unitLabel: i.unitLabel ?? null, unitScale: i.unitScale ?? 1, quantityUnits: i.quantityUnits,
      agreedPriceMinor: i.priceMinor, from: 'exchange', exchangeReceipt: c.receiptNumber, recordedAt: c.recordedAt,
    })));
  return [...fromSale, ...fromExchanges];
}

// What's left to return of each line (AC27): sold minus everything already returned that the phone knows.
// The phone stops more than this (owner's decision, 30 Nov 2026); the server catches two phones doing it
// offline and flags "overReturn".
export const leftToReturn = (line, corrections) => Math.max(line.quantityUnits - returnedSoFar(line.id, corrections), 0);

// The sale's state from its corrections (api.md): "exchanged" if any is an exchange, "returned" when every
// line is fully back, "partly" otherwise, or null with no corrections.
export function saleState(sale, corrections) {
  const mine = ofSale(sale, corrections);
  if (mine.length === 0) return null;
  if (mine.some((c) => c.type === 'exchange')) return 'exchanged';
  return sale.items.every((line) => leftToReturn(line, mine) === 0) ? 'returned' : 'partly';
}

// Whether anything of a sale can still come back (to offer Return items and Exchange items).
export const anythingLeft = (sale, corrections) => returnablesOf(sale, corrections).some((r) => leftToReturn(r, corrections) > 0);

// The phone's best estimate of what's still owed on THIS sale (AC30 step 1): its credit part, plus the credit
// part of its exchanges, minus what earlier corrections of it already took off; never more than the customer
// owes in total right now (`customerOwesMinor`: server balance + this phone's unsent records). 0 without a
// customer.
export function debtLeftOnSale(sale, corrections, customerOwesMinor) {
  if (!sale.customerId) return 0;
  const mine = ofSale(sale, corrections);
  const raw = sale.creditMinor + mine.reduce((sum, c) => sum + (c.extraCreditMinor ?? 0) - (c.debtReducedMinor ?? 0), 0);
  return Math.max(Math.min(raw, customerOwesMinor ?? 0), 0);
}

// What was paid for this sale and not yet given back (AC30 step 2's limit): its payments, plus money paid in
// its exchanges, minus refunds already given. Repayments of its debt can't be tied to it on the phone.
export function paidLeftForSale(sale, corrections) {
  const mine = ofSale(sale, corrections);
  return Math.max(sale.paidMinor + mine.reduce((sum, c) => sum + (c.extraPaidMinor ?? 0) - (c.refundMinor ?? 0), 0), 0);
}

// The value of the items coming back: each by the sale rule (quantity × price ÷ unit scale, rounded halves
// up), added up. `items`: [{ quantityUnits, priceMinor, unitScale }].
export const valueIn = (items) => items.reduce((sum, i) => sum + lineTotal(i.quantityUnits, i.priceMinor, i.unitScale ?? 1).lineTotalMinor, 0);

// Splits the value coming back (Decision 3-10, AC30), with what the phone knows:
//   1. off what's still owed on this sale first (automatic, not a choice);
//   2. the rest as the person chooses: 'cash' or 'mobile_money' back (up to what was paid for this sale),
//      'credit' (kept for the customer's next purchase), or 'none' (no refund, with a note);
//   3. money back beyond what was paid can't be given: that part becomes credit when there's a customer,
//      otherwise no refund.
// Returns { debtReducedMinor, refundMinor, refundMethod, keptAsCreditMinor, noRefundMinor, capped }: the parts
// always add up to the value exactly (`capped`: some of the money back had to go elsewhere).
export function settleReturn({ valueMinor, debtLeftMinor, paidLeftMinor, choice, hasCustomer }) {
  const debtReducedMinor = Math.min(valueMinor, Math.max(debtLeftMinor, 0));
  let rest = valueMinor - debtReducedMinor;
  const out = { debtReducedMinor, refundMinor: 0, refundMethod: null, keptAsCreditMinor: 0, noRefundMinor: 0, capped: false };
  if (rest === 0) return out;
  if (choice === 'cash' || choice === 'mobile_money') {
    out.refundMinor = Math.min(rest, Math.max(paidLeftMinor, 0));
    out.refundMethod = out.refundMinor > 0 ? choice : null;
    rest -= out.refundMinor;
    if (rest > 0) {
      out.capped = true;
      if (hasCustomer) out.keptAsCreditMinor = rest;
      else out.noRefundMinor = rest;
    }
  } else if (choice === 'credit' && hasCustomer) {
    out.keptAsCreditMinor = rest;
  } else {
    out.noRefundMinor = rest;
  }
  return out;
}

// Splits an exchange (api.md "The two directions of an exchange"):
//   - what goes out is worth MORE: the customer pays the difference now (`payChoice` 'cash' / 'mobile_money'),
//     on credit ('credit', needs the sale's customer), or part now and the rest on credit ('part', with
//     `partPaidMinor` from 1 to the difference − 1 paid in `partMethod`, needs the customer);
//   - worth LESS: the difference is settled exactly like a return (settleReturn, with `choice`);
//   - the same: an even swap, everything 0.
// Returns the return parts (as settleReturn) plus { diffMinor (out − in), extraPaidMinor, extraPaidMethod,
// extraCreditMinor, error }: `error` is a dictionary key when the payment choice can't be used.
export function settleExchange({ valueInMinor, valueOutMinor, debtLeftMinor, paidLeftMinor, choice, payChoice, partPaidMinor, partMethod, hasCustomer }) {
  const diffMinor = valueOutMinor - valueInMinor;
  const none = { debtReducedMinor: 0, refundMinor: 0, refundMethod: null, keptAsCreditMinor: 0, noRefundMinor: 0, capped: false };
  const out = { ...none, diffMinor, extraPaidMinor: 0, extraPaidMethod: null, extraCreditMinor: 0, error: null };
  if (diffMinor < 0) return { ...out, ...settleReturn({ valueMinor: -diffMinor, debtLeftMinor, paidLeftMinor, choice, hasCustomer }) };
  if (diffMinor === 0) return out;
  if (payChoice === 'cash' || payChoice === 'mobile_money') return { ...out, extraPaidMinor: diffMinor, extraPaidMethod: payChoice };
  if ((payChoice === 'credit' || payChoice === 'part') && !hasCustomer) return { ...out, error: 'exch.error.needsCustomer' };
  if (payChoice === 'credit') return { ...out, extraCreditMinor: diffMinor };
  if (payChoice === 'part') {
    const part = partPaidMinor ?? 0;
    if (partMethod !== 'cash' && partMethod !== 'mobile_money') return { ...out, error: 'sell.error.partMethod' };
    if (part < 1 || part >= diffMinor) return { ...out, error: 'exch.error.partAmount' };
    return { ...out, extraPaidMinor: part, extraPaidMethod: partMethod, extraCreditMinor: diffMinor - part };
  }
  return { ...out, error: 'exch.error.choosePay' };
}

// How old the sale is, in business days, and whether that's past the return period (AC36, Decision 3-2):
// the phone warns "This sale is 12 days old" and asks to confirm; the server flags it for the owner.
// `from`: the sale, or an item from returnablesOf (an exchanged item counts from the EXCHANGE's date).
export function returnPeriodCheck(from, now, timeZone, returnPeriodDays = 7) {
  const daysOld = daysBetween(businessDay(from.recordedAt, timeZone), businessDay(now, timeZone));
  return { daysOld, late: daysOld > returnPeriodDays };
}

// The return period for everything chosen: the oldest item decides ("This sale is 12 days old").
export function oldestPeriod(items, now, timeZone, returnPeriodDays = 7) {
  return items.map((i) => returnPeriodCheck(i, now, timeZone, returnPeriodDays))
    .reduce((worst, p) => (p.daysOld > worst.daysOld ? p : worst), { daysOld: 0, late: false });
}
