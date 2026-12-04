// Pausing reminders for a customer (FE8 part B, Epic 5 AC8; owner and manager): a customer edit that sets
// `remindersPausedUntil` (a business date; the customer is due again ON it) or clears it (null) to end the
// pause early. Saved offline like any customer edit; it never changes what they owe.
import { saveCustomer } from './debtActions.js';

export function customerUpsertPause(businessId, customer, untilDate) {
  return saveCustomer(businessId, { customerId: customer.id, baseVersion: customer.version ?? null, fields: { remindersPausedUntil: untilDate } });
}
