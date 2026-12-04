// Reading customers and their debts for the screens (FE8), live from the phone's database, so it works
// offline: the customers (with ones added or edited on this phone and not sent yet laid on top), their
// repayments, this phone's unsent operations (for "Updating…" balances), the server's warnings (another
// customer with the same number), the business settings, whether this phone can make receipt numbers, and
// (FE8 part B) debts brought forward, write-offs and reminders: refused ones ("Not accepted") left out, so
// they never count (a refused reminder never hides a customer from Remind today).

import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb, getMeta } from '../../db/businessDb.js';
import { countsAsSaved } from '../../sync/records.js';
import { customersWithPending } from '../sell/customerRules.js';
import { hasUnsentFor, unsentChangeFor } from './debtRules.js';

export function useCustomers(businessId) {
  return useLiveQuery(async () => {
    if (!businessId) return null;
    const db = getBusinessDb(businessId);
    const [rows, outbox, repayments, openingDebts, debtWriteOffs, warnings, settings, device, reminders] = await Promise.all([
      db.customers.toArray(), db.outbox.orderBy('seq').toArray(), db.repayments.toArray(), db.openingDebts.toArray(),
      db.debtWriteOffs.toArray(), db.syncWarnings.toArray(), db.settings.get('business'), getMeta(db, 'device'), db.reminders.toArray(),
    ]);
    let shownSettings = settings ?? {};
    for (const op of outbox) if (op.type === 'settings.update') shownSettings = { ...shownSettings, ...op.payload.changes };
    const originals = {
      repayments: new Map(repayments.map((r) => [r.id, r])),
      openingDebts: new Map(openingDebts.map((r) => [r.id, r])),
      debtWriteOffs: new Map(debtWriteOffs.map((r) => [r.id, r])),
    };
    // Every customer with what the phone SHOWS they owe: the server's balance + this phone's unsent records.
    const customers = customersWithPending(rows, outbox, shownSettings.defaultCreditLimitMinor ?? null).map((c) => ({
      ...c,
      owesMinor: (c.balanceMinor ?? 0) + unsentChangeFor(c.id, outbox, originals),
      updating: Boolean(c.pending) || hasUnsentFor(c.id, outbox),
    }));
    // Each customer's reminder times (pulled ones and this phone's unsent ones), for the reminder rule.
    const reminderTimes = new Map();
    for (const r of reminders.filter(countsAsSaved)) reminderTimes.set(r.customerId, [...(reminderTimes.get(r.customerId) ?? []), r.recordedAt]);
    return {
      customers, outbox, repayments, originals, settings: shownSettings, registered: Boolean(device?.deviceCode),
      openingDebts: openingDebts.filter(countsAsSaved), debtWriteOffs: debtWriteOffs.filter(countsAsSaved),
      remindersFor: (customerId) => reminderTimes.get(customerId) ?? [],
      warnings: new Map(warnings.filter((w) => w.entity === 'customer').map((w) => [w.id, w])),
    };
  }, [businessId]);
}

// Forgets a warning from the server once the person has seen it.
export const dismissCustomerWarning = (businessId, id) => getBusinessDb(businessId).syncWarnings.delete(id);
