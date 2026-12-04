// Reading what the Sell screens need (FE7), live from the phone's database so selling works offline:
// the catalogue (from FE5), the latest unsent product and size edits (for price versions), the products
// sold most this week, the business's settings (payment methods, receipt details, default language),
// whether this phone can make receipt numbers (registered for this business), the customers (with any added
// on this phone laid on top), and the unsent operations (for credit not sent yet: "Updating…").

import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb, getMeta } from '../../db/businessDb.js';
import { businessDay } from '../../lib/dates.js';
import { useCatalog } from '../products/productData.js';
import { editOpsFrom, mostSold } from './sellRules.js';
import { customersWithPending } from './customerRules.js';

export function useSellData(businessId) {
  const catalog = useCatalog(businessId);
  const extra = useLiveQuery(async () => {
    if (!businessId) return null;
    const db = getBusinessDb(businessId);
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const [outbox, recent, settings, device, customers] = await Promise.all([
      db.outbox.orderBy('seq').toArray(),
      db.sales.where('recordedAt').above(weekAgo).toArray(),
      db.settings.get('business'),
      getMeta(db, 'device'),
      db.customers.toArray(),
    ]);
    // Unsent settings changes laid on top, like everywhere else.
    let shown = settings ?? {};
    for (const op of outbox) if (op.type === 'settings.update') shown = { ...shown, ...op.payload.changes };
    return {
      editOps: editOpsFrom(outbox), mostSold: mostSold(recent), settings: shown, registered: Boolean(device?.deviceCode),
      outbox, customers: customersWithPending(customers, outbox, shown.defaultCreditLimitMinor ?? null),
    };
  }, [businessId]);
  if (!catalog || !extra) return null;
  return { catalog, ...extra };
}

// One sale, live (for the Sale saved screen). Without an id yet (a correction's page while the correction
// is still loading) it's null rather than asking Dexie for `undefined`, which throws.
export function useSale(businessId, saleId) {
  return useLiveQuery(async () => (businessId && saleId ? (await getBusinessDb(businessId).sales.get(saleId)) ?? null : null), [businessId, saleId]);
}

// The sales of one business day (in the shop's time zone), newest first, for the sales list (AC24). This
// phone holds only what the server sent it plus its own unsent sales, so an associate sees only their own.
export function useDaySales(businessId, day, timeZone) {
  return useLiveQuery(async () => {
    if (!businessId) return null;
    // A business day can start up to ~14 hours before or end after the UTC day: look a day either side.
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString();
    const to = new Date(Date.parse(`${day}T00:00:00Z`) + 2 * 86_400_000).toISOString();
    const rows = await getBusinessDb(businessId).sales.where('recordedAt').between(from, to).toArray();
    return rows.filter((s) => businessDay(s.recordedAt, timeZone) === day).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }, [businessId, day, timeZone]);
}
