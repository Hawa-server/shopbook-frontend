// Reading one business day for Today (FE11), live from the phone's database so it works offline: the day's
// records, worked out with the day rule (lib/dayRule.js, the server's exact rule), plus price changes, things
// to check, stock losses and the day's closes (dayLists.js).
// A sales associate's phone only holds their own records (the server sends nothing else), so the same code
// gives them their own day (AC13). Costs are used only on the owner's phone (profit is owner-only).

import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb } from '../../db/businessDb.js';
import { businessDay } from '../../lib/dates.js';
import { dayFigures } from '../../lib/dayRule.js';
import { countResult } from '../../lib/stockRule.js';
import { countsAsSaved } from '../../sync/records.js';
import { anyUnsent, closesOfDay, priceChanges, ruleInput, stockLosses, thingsToCheck } from './dayLists.js';
import { arrivedAfterClose } from './closeRules.js';

// A business day can start up to ~14 hours before or end after the UTC day: look a day either side by
// `recordedAt`, then keep the rows whose business day is the one asked for.
function windowOf(date) {
  const start = Date.parse(`${date}T00:00:00Z`);
  return [new Date(start - 86_400_000).toISOString(), new Date(start + 2 * 86_400_000).toISOString()];
}

// One day for Today, live (re-worked out whenever a record changes).
export function useDay(businessId, date, { timeZone, role }) {
  return useLiveQuery(() => (businessId && date ? loadDay(getBusinessDb(businessId), date, { timeZone, role }) : null), [businessId, date, timeZone, role]);
}

// Works out one day from this phone's database: the figures (day rule), the lists, and the closes. Not a
// hook, so the walk-through can compare it with the server's GET /api/reports/day for the same day.
export async function loadDay(db, date, { timeZone, role }) {
    const [from, to] = windowOf(date);
    const byTime = (table) => table.where('recordedAt').between(from, to).toArray();
    const [sales, corrections, repayments, openingDebts, debtWriteOffs, stockMovements, stockCounts, expenses, dayCloses, settings, outbox, products, sizes, attention] = await Promise.all([
      byTime(db.sales), byTime(db.corrections), byTime(db.repayments), byTime(db.openingDebts), byTime(db.debtWriteOffs),
      byTime(db.stockMovements), byTime(db.stockCounts),
      db.expenses.where('businessDate').equals(date).toArray(),
      db.dayCloses.where('businessDate').equals(date).toArray(),
      db.settings.get('business'), db.outbox.orderBy('seq').toArray(), db.products.toArray(), db.sizes.toArray(),
      db.needsAttention.count(),
    ]);
    let shown = settings ?? {};
    for (const op of outbox) if (op.type === 'settings.update') shown = { ...shown, ...op.payload.changes };
    const paymentMethods = shown.paymentMethods ?? ['cash'];
    const rows = { sales, corrections, repayments, openingDebts, debtWriteOffs, stockMovements, expenses };
    const owner = role === 'owner';
    const staff = role === 'owner' || role === 'manager';

    // The original sale of each return or exchange (its receipt number, for "Refund to check: … on sale
    // K7M-0042"), and, for the owner, the cost of the line an item coming back came from (a sale line, or an
    // item that went out in an exchange), from the original sale and its other corrections (any day).
    const lineCosts = new Map();
    const saleReceipts = new Map();
    for (const saleId of [...new Set(corrections.map((c) => c.originalSaleId))]) {
      const [original, ofSale] = await Promise.all([db.sales.get(saleId), owner ? db.corrections.where('originalSaleId').equals(saleId).toArray() : []]);
      if (original) saleReceipts.set(saleId, original.receiptNumber);
      if (!owner) continue;
      for (const i of original?.items ?? []) lineCosts.set(i.id, i.unitCostMinor ?? null);
      for (const c of ofSale) for (const i of c.items ?? []) if (i.direction === 'out') lineCosts.set(i.id, i.unitCostMinor ?? null);
    }
    const productById = new Map(products.map((p) => [p.id, p]));
    const sizeById = new Map(sizes.map((s) => [s.id, s]));
    const costNow = (productId, sizeId) => (sizeId ? sizeById.get(sizeId)?.costMinor : null) ?? productById.get(productId)?.costMinor ?? null;

    const { closes, inEffect } = closesOfDay(dayCloses, date);
    const figures = dayFigures(ruleInput({
      date, timeZone, paymentMethods, startingCashMinor: inEffect?.startingCashMinor ?? null, rows, owner,
      costOfLine: (id) => lineCosts.get(id) ?? null, costNow,
    }));

    // Counts of the day (owner and manager): each worked out with the stock rule from every row of its size.
    const countResults = [];
    if (staff) {
      for (const count of stockCounts.filter(countsAsSaved)) {
        const sameSize = (r) => (r.sizeId ?? null) === (count.sizeId ?? null) && countsAsSaved(r);
        const [moves, counts] = await Promise.all([
          db.stockMovements.where('productId').equals(count.productId).filter(sameSize).toArray(),
          db.stockCounts.where('productId').equals(count.productId).filter(sameSize).toArray(),
        ]);
        countResults.push({ count, ...countResult(count, moves, counts) });
      }
    }

    return {
      date, figures, paymentMethods, closes, inEffect, allCloses: await db.dayCloses.toArray(),
      afterClose: staff ? arrivedAfterClose({ close: inEffect, date, timeZone, paymentMethods, rows }) : null,
      updating: anyUnsent({ date, timeZone, rows }),
      sales: sales.filter((s) => countsAsSaved(s)).filter((s) => businessDay(s.recordedAt, timeZone) === date).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
      priceChanges: priceChanges(sales, date, timeZone),
      toCheck: staff ? thingsToCheck({ date, timeZone, rows, countChecks: countResults, closes }) : [],
      losses: staff ? stockLosses({ date, timeZone, movements: stockMovements, countResults }) : { removals: [], shortCounts: [] },
      productById, sizeById, saleReceipts, needsAttention: attention,
    };
}
