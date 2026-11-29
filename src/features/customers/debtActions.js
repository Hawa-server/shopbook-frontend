// Saving customers and debts (FE8 part A; api.md customer.upsert and repayment.create).
//
// Repayments and their reversals are PERMANENT records: written once, never edited or deleted (Decision
// 4-9: a wrong one is reversed in full, then the right one recorded). Each is saved with its receipt number
// (the phone's shared counter, db/receiptCounter.js) and its outbox operation in ONE Dexie transaction, so
// it works offline and is all or nothing. Customers are editable records: an edit sends only the fields
// that changed, with the version the phone had (`baseVersion`); the screens show unsent changes on top.

import { getBusinessDb } from '../../db/businessDb.js';
import { takeReceiptNumber } from '../../db/receiptCounter.js';
import { saveWithOperations } from '../../sync/outbox.js';
import { SYNC_STATE } from '../../sync/records.js';

export { NotRegisteredError } from '../../db/receiptCounter.js';

// Adds a customer (anyone, AC1) or edits one (owner and manager, AC5–AC9: `baseVersion` = the version
// being edited; `fields`: only what changed). Returns the customer's id.
export async function saveCustomer(businessId, { customerId = crypto.randomUUID(), baseVersion = null, fields }) {
  if (baseVersion != null && Object.keys(fields).length === 0) return customerId;
  await saveWithOperations(getBusinessDb(businessId), [{ type: 'customer.upsert', payload: { customerId, baseVersion, fields } }]);
  return customerId;
}

// Saves a repayment (or, with `corrects`, the reversal of an earlier one), with its receipt number, in one
// transaction. `repayment`: { customerId, amountMinor, method, note } for a repayment; for a reversal
// { corrects: the original repayment, reason }. Returns { repaymentId, receiptNumber }.
export async function saveRepayment(businessId, { customerId, amountMinor, method, note, corrects = null, reason = null, userId }) {
  const db = getBusinessDb(businessId);
  const repaymentId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  // The payload is completed inside the transaction (the receipt number), in this same object.
  const payload = corrects
    ? { repaymentId, receiptNumber: null, customerId: corrects.customerId, correctsRepaymentId: corrects.id, correctionReason: reason, recordedAt }
    : { repaymentId, receiptNumber: null, customerId, amountMinor, method, recordedAt };
  if (!corrects && note) payload.note = note;
  let receiptNumber = null;
  await saveWithOperations(db, [{ type: 'repayment.create', payload, ref: { table: 'repayments', id: repaymentId } }], {
    tables: ['repayments', 'meta'],
    write: async () => {
      const taken = await takeReceiptNumber(db);
      receiptNumber = taken.receiptNumber;
      payload.receiptNumber = receiptNumber;
      await db.repayments.add({
        id: repaymentId, customerId: payload.customerId, deviceId: taken.deviceId, receiptNumber,
        // A reversal cancels the original in full: the server copies its amount and method (shown the same).
        amountMinor: corrects ? corrects.amountMinor : amountMinor, method: corrects ? corrects.method : method,
        note: corrects ? null : note || null, correctsRepaymentId: corrects?.id ?? null, correctionReason: reason,
        flags: null, recordedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
      });
    },
  });
  return { repaymentId, receiptNumber };
}
