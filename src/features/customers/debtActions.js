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

// A debt brought forward from the notebook (owner and manager, AC27, Decision 4-8): an amount, the business
// date it started (`owedSince`, may be in the past, never the future) and an optional note; or, with
// `corrects`, the full reversal of a wrong one (AC29). `newCustomer` ({ customerId, fields }): a customer
// added in the same step (the notebook screen): saved just BEFORE the debt, in the same transaction.
// Not a sale: it never counts in a day's sales or profit. No receipt number.
export async function saveOpeningDebt(businessId, { customerId, amountMinor, owedSince, note, corrects = null, reason = null, newCustomer = null, userId }) {
  const db = getBusinessDb(businessId);
  const openingDebtId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const payload = corrects
    ? { openingDebtId, customerId: corrects.customerId, correctsOpeningDebtId: corrects.id, correctionReason: reason, recordedAt }
    : { openingDebtId, customerId, amountMinor, owedSince, recordedAt };
  if (!corrects && note) payload.note = note;
  const ops = [];
  if (newCustomer) ops.push({ type: 'customer.upsert', payload: { customerId: newCustomer.customerId, baseVersion: null, fields: newCustomer.fields } });
  ops.push({ type: 'openingDebt.create', payload, ref: { table: 'openingDebts', id: openingDebtId } });
  await saveWithOperations(db, ops, {
    tables: ['openingDebts'],
    write: () => db.openingDebts.add({
      id: openingDebtId, customerId: payload.customerId, amountMinor: corrects ? corrects.amountMinor : amountMinor,
      owedSince: corrects ? corrects.owedSince : owedSince, note: corrects ? null : note || null,
      correctsOpeningDebtId: corrects?.id ?? null, correctionReason: reason, recordedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
    }),
  });
  return openingDebtId;
}

// A write-off (OWNER only, AC22, Decision 4-1): an amount (at most what's owed), a reason (moved, died,
// disputed, other: other needs a note); or, with `corrects`, the full reversal of a wrong one (AC23b).
export async function saveWriteOff(businessId, { customerId, amountMinor, reason, note, corrects = null, correctionReason = null, userId }) {
  const db = getBusinessDb(businessId);
  const writeOffId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const payload = corrects
    ? { writeOffId, customerId: corrects.customerId, correctsDebtWriteOffId: corrects.id, correctionReason, recordedAt }
    : { writeOffId, customerId, amountMinor, reason, recordedAt };
  if (!corrects && note) payload.note = note;
  await saveWithOperations(db, [{ type: 'debtWriteOff.create', payload, ref: { table: 'debtWriteOffs', id: writeOffId } }], {
    tables: ['debtWriteOffs'],
    write: () => db.debtWriteOffs.add({
      id: writeOffId, customerId: payload.customerId, amountMinor: corrects ? corrects.amountMinor : amountMinor,
      reason: corrects ? corrects.reason : reason, note: corrects ? corrects.note : note || null,
      correctsDebtWriteOffId: corrects?.id ?? null, correctionReason, recordedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
    }),
  });
  return writeOffId;
}

// "Send was tapped" on a reminder (owner and manager, Epic 5 AC4): recorded at once on this phone (so the
// customer leaves Remind today straight away, offline too) and sent with the next sync. It only means Send
// was tapped: the app can't know if WhatsApp or SMS delivered it. Never changes a balance.
export async function recordReminder(businessId, { customerId, channel, userId }) {
  const db = getBusinessDb(businessId);
  const reminderId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  await saveWithOperations(db, [{ type: 'reminder.record', payload: { reminderId, customerId, channel, recordedAt }, ref: { table: 'reminders', id: reminderId } }], {
    tables: ['reminders'],
    write: () => db.reminders.add({ id: reminderId, customerId, channel, flags: null, recordedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING }),
  });
  return reminderId;
}
