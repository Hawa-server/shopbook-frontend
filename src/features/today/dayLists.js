// What Today shows besides the day rule's figures (FE11, Epic 6; api.md GET /api/reports/day lists the same
// things): price changes, things to check, stock losses, the close in effect, and turning the phone's rows
// into the day rule's input. Plain functions (no React, no Dexie), tested in dayLists.test.js.
//
// Every row here is one this phone HOLDS: the server sends each person only what they may see (a flag a
// person may not see isn't in the row at all), so showing what's in a row never shows too much.

import { businessDay } from '../../lib/dates.js';
import { countsAsSaved, SYNC_STATE } from '../../sync/records.js';

const onDay = (date, timeZone) => (row) => businessDay(row.recordedAt, timeZone) === date && countsAsSaved(row);

// The day rule's input from the rows this phone holds (refused ones left out).
// Costs (owner only; the rule's profit): a sale line's `unitCostMinor` from the server's row; for an item
// coming back in a correction, the cost of the line it came from (`costOfLine(id)`: a sale line or an item
// that went out in an exchange). For a record NOT SENT YET the server hasn't set a cost: the owner's phone
// uses the product's (or size's) current cost price (`costNow(productId, sizeId)`), which is what the server
// will set, so profit doesn't read "incomplete" for a sale made a minute ago. Other roles pass no costs.
export function ruleInput({ date, timeZone, paymentMethods, startingCashMinor, rows, owner, costOfLine = () => null, costNow = () => null }) {
  const isOn = onDay(date, timeZone);
  const cost = (item, pending) => {
    if (!owner) return null;
    if (item.unitCostMinor != null) return item.unitCostMinor;
    return pending ? costNow(item.productId, item.sizeId ?? null) : null;
  };
  return {
    date, timeZone, paymentMethods, startingCashMinor,
    sales: rows.sales.filter(isOn).map((s) => ({
      recordedBy: s.recordedBy, recordedAt: s.recordedAt, subtotalMinor: s.subtotalMinor, creditMinor: s.creditMinor ?? 0,
      payments: (s.payments ?? []).map((p) => ({ method: p.method, amountMinor: p.amountMinor })),
      items: (s.items ?? []).map((i) => ({ quantityUnits: i.quantityUnits, unitScale: i.unitScale ?? 1, lineTotalMinor: i.lineTotalMinor, unitCostMinor: cost(i, s.syncState === SYNC_STATE.PENDING) })),
    })),
    corrections: rows.corrections.filter(isOn).map((c) => ({
      type: c.type, recordedBy: c.recordedBy, recordedAt: c.recordedAt, valueInMinor: c.valueInMinor, valueOutMinor: c.valueOutMinor ?? 0,
      refundMinor: c.refundMinor ?? 0, refundMethod: c.refundMethod ?? null, noRefundMinor: c.noRefundMinor ?? 0,
      extraPaidMinor: c.extraPaidMinor ?? 0, extraPaidMethod: c.extraPaidMethod ?? null, extraCreditMinor: c.extraCreditMinor ?? 0,
      items: (c.items ?? []).map((i) => ({
        direction: i.direction, condition: i.condition ?? null, quantityUnits: i.quantityUnits, unitScale: i.unitScale ?? 1,
        unitCostMinor: !owner ? null
          : i.direction === 'in' ? costOfLine(i.originalSaleItemId ?? i.originalCorrectionItemId) ?? (c.syncState === SYNC_STATE.PENDING ? costNow(i.productId, i.sizeId ?? null) : null)
          : cost(i, c.syncState === SYNC_STATE.PENDING),
      })),
    })),
    repayments: rows.repayments.filter(isOn).map((r) => ({ recordedBy: r.recordedBy, recordedAt: r.recordedAt, amountMinor: r.amountMinor, method: r.method, correctsRepaymentId: r.correctsRepaymentId ?? null })),
    expenses: rows.expenses.filter((e) => e.businessDate === date && countsAsSaved(e)).map((e) => ({ recordedBy: e.recordedBy, businessDate: e.businessDate, amountMinor: e.amountMinor, method: e.method, correctsExpenseId: e.correctsExpenseId ?? null })),
    openingDebts: rows.openingDebts.filter(isOn).map((d) => ({ recordedAt: d.recordedAt, amountMinor: d.amountMinor, correctsOpeningDebtId: d.correctsOpeningDebtId ?? null })),
    debtWriteOffs: rows.debtWriteOffs.filter(isOn).map((w) => ({ recordedAt: w.recordedAt, amountMinor: w.amountMinor, correctsDebtWriteOffId: w.correctsDebtWriteOffId ?? null })),
  };
}

// Whether any of the day's records is still on this phone only ("Updating…", AC14).
export function anyUnsent({ date, timeZone, rows }) {
  const pending = (r) => r.syncState === SYNC_STATE.PENDING;
  const isOn = (r) => businessDay(r.recordedAt, timeZone) === date;
  return ['sales', 'corrections', 'repayments', 'openingDebts', 'debtWriteOffs'].some((k) => rows[k].some((r) => pending(r) && isOn(r)))
    || rows.expenses.some((e) => pending(e) && e.businessDate === date);
}

// Sale lines of the day whose agreed price differs from the set price (AC5), oldest first, with the sale.
export function priceChanges(sales, date, timeZone) {
  return sales.filter(onDay(date, timeZone))
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    .flatMap((sale) => (sale.items ?? []).filter((i) => i.agreedPriceMinor !== i.setPriceMinor).map((item) => ({ sale, item })));
}

// The day's flagged records (AC6), oldest first: { type, record, flags }. `type` as api.md's "things to
// check type": sale, correction, repayment, expense, stockMovement (a removal), stockCount (countCheck),
// dayClose. Only flags that are TRUE in the row (the server leaves out what this person may not see).
// `countChecks`: [{ count, needsCheck }] for the day's counts (worked out with the stock rule).
export function thingsToCheck({ date, timeZone, rows, countChecks = [], closes = [] }) {
  const isOn = onDay(date, timeZone);
  const raised = (row) => Object.entries(row.flags ?? {}).filter(([, on]) => on === true).map(([name]) => name);
  const out = [];
  const add = (type, record, flags) => { if (flags.length) out.push({ type, record, flags }); };
  for (const r of rows.sales.filter(isOn)) add('sale', r, raised(r));
  for (const r of rows.corrections.filter(isOn)) add('correction', r, raised(r));
  for (const r of rows.repayments.filter(isOn)) add('repayment', r, raised(r));
  for (const r of rows.expenses.filter((e) => e.businessDate === date && countsAsSaved(e))) add('expense', r, raised(r));
  for (const r of rows.stockMovements.filter((m) => m.type === 'removal' && isOn(m))) add('stockMovement', r, raised(r));
  for (const { count, needsCheck } of countChecks) if (isOn(count)) add('stockCount', count, needsCheck ? ['countCheck'] : []);
  for (const r of closes) add('dayClose', r, raised(r));
  return out.sort((a, b) => a.record.recordedAt.localeCompare(b.record.recordedAt));
}

// The day's stock losses (api.md report `stock`): removals (reason and note) and counts that came up short.
// `countResults`: [{ count, differenceUnits }]. Not taken off profit (they're shown on their own).
export function stockLosses({ date, timeZone, movements, countResults }) {
  const isOn = onDay(date, timeZone);
  return {
    removals: movements.filter((m) => m.type === 'removal' && isOn(m)).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)),
    shortCounts: countResults.filter((r) => isOn(r.count) && r.differenceUnits < 0).sort((a, b) => a.count.recordedAt.localeCompare(b.count.recordedAt)),
  };
}

// The day's closes, latest first (highest closeNumber; this phone's unsent one, which has none yet, first of
// all), and the one in effect (the first). A refused close doesn't count.
export function closesOfDay(closes, date) {
  const mine = closes.filter((c) => c.businessDate === date && countsAsSaved(c));
  const number = (c) => (c.closeNumber == null ? Infinity : c.closeNumber);
  const sorted = mine.sort((a, b) => number(b) - number(a) || b.recordedAt.localeCompare(a.recordedAt));
  return { closes: sorted, inEffect: sorted[0] ?? null };
}
