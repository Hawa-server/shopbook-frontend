// Tests for saving customers and repayments (FE8 part A) against a fake IndexedDB: a repayment and its
// reversal take receipt numbers from the SAME counter as sales; a reversal sends no amount (the server copies
// the original's) but shows it; a saved repayment brings the server's balance and flags back.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getBusinessDb, setMeta } from '../../db/businessDb.js';
import { applyPushResult } from '../../sync/push.js';
import { SYNC_STATE } from '../../sync/records.js';
import { saveCustomer, saveRepayment } from './debtActions.js';

async function shop() {
  const businessId = crypto.randomUUID();
  const db = getBusinessDb(businessId);
  await setMeta(db, 'device', { deviceId: 'd1', deviceCode: 'K7M' });
  await setMeta(db, 'receiptCounter', 41); // sales already used up to K7M-0041
  await db.customers.put({ id: 'c1', name: 'Ama', phone: null, balanceMinor: 12000, creditLimitMinor: null, version: 2 });
  return { businessId, db };
}

describe('repayments', () => {
  it('a repayment takes the next number from the counter sales use, and is saved with its operation', async () => {
    const { businessId, db } = await shop();
    const { repaymentId, receiptNumber } = await saveRepayment(businessId, { customerId: 'c1', amountMinor: 5000, method: 'mobile_money', note: 'MoMo ref 8812', userId: 'u1' });
    expect(receiptNumber).toBe('K7M-0042');
    expect(await db.repayments.get(repaymentId)).toMatchObject({ amountMinor: 5000, method: 'mobile_money', syncState: SYNC_STATE.PENDING });
    const [op] = await db.outbox.toArray();
    expect(op.payload).toEqual({ repaymentId, receiptNumber: 'K7M-0042', customerId: 'c1', amountMinor: 5000, method: 'mobile_money', note: 'MoMo ref 8812', recordedAt: op.payload.recordedAt });
  });

  it('a reversal sends no amount or method (the server copies them) but the phone shows the original\'s', async () => {
    const { businessId, db } = await shop();
    const first = await saveRepayment(businessId, { customerId: 'c1', amountMinor: 50000, method: 'cash', userId: 'u1' });
    const original = await db.repayments.get(first.repaymentId);
    const rev = await saveRepayment(businessId, { corrects: original, reason: 'Typed 500 instead of 50', userId: 'u1' });
    expect(rev.receiptNumber).toBe('K7M-0043');
    const op = (await db.outbox.orderBy('seq').toArray()).at(-1);
    expect(op.payload).toMatchObject({ customerId: 'c1', correctsRepaymentId: first.repaymentId, correctionReason: 'Typed 500 instead of 50' });
    expect(op.payload.amountMinor).toBeUndefined();
    expect(op.payload.method).toBeUndefined();
    expect(await db.repayments.get(rev.repaymentId)).toMatchObject({ amountMinor: 50000, method: 'cash', correctsRepaymentId: first.repaymentId });
  });

  it('once saved, the customer shows the server\'s balance and the repayment its flags (overpaid)', async () => {
    const { businessId, db } = await shop();
    const { repaymentId } = await saveRepayment(businessId, { customerId: 'c1', amountMinor: 15000, method: 'cash', userId: 'u1' });
    const [op] = await db.outbox.toArray();
    await applyPushResult(db, op, { status: 'saved', result: { repaymentId, receiptNumber: 'K7M-0042', balanceMinor: -3000, flags: { overpaid: true } } });
    expect((await db.customers.get('c1')).balanceMinor).toBe(-3000);
    expect(await db.repayments.get(repaymentId)).toMatchObject({ syncState: SYNC_STATE.SENT, flags: { overpaid: true } });
  });
});

describe('customers', () => {
  it('an edit sends only what changed, with the version the phone had; nothing changed sends nothing', async () => {
    const { businessId, db } = await shop();
    await saveCustomer(businessId, { customerId: 'c1', baseVersion: 2, fields: { phone: '024 555 1234' } });
    await saveCustomer(businessId, { customerId: 'c1', baseVersion: 2, fields: {} });
    const ops = await db.outbox.toArray();
    expect(ops).toHaveLength(1);
    expect(ops[0].payload).toEqual({ customerId: 'c1', baseVersion: 2, fields: { phone: '024 555 1234' } });
  });
  it('the server\'s "same phone number" warning is kept for the customer\'s page', async () => {
    const { businessId, db } = await shop();
    const id = await saveCustomer(businessId, { fields: { name: 'Esi', phone: '024 555 1234', language: 'en' } });
    const [op] = await db.outbox.toArray();
    await applyPushResult(db, op, { status: 'saved', result: { customerId: id, version: 1, warnings: [{ code: 'CUSTOMER_PHONE_DUPLICATE', customerId: 'c1' }] } });
    expect(await db.customers.get(id)).toMatchObject({ name: 'Esi', typedPhone: '024 555 1234', version: 1, balanceMinor: 0 });
    expect(await db.syncWarnings.get(id)).toMatchObject({ entity: 'customer' });
  });
});

describe('debts brought forward, write-offs and reminders (part B)', () => {
  it('a debt brought forward for a customer added in the same step: the customer goes first', async () => {
    const { businessId, db } = await shop();
    const { saveOpeningDebt } = await import('./debtActions.js');
    await saveOpeningDebt(businessId, { customerId: 'c-new', amountMinor: 30000, owedSince: '2026-10-11', note: 'From the notebook', userId: 'u1', newCustomer: { customerId: 'c-new', fields: { name: 'Yaw', phone: null, language: 'en' } } });
    const ops = await db.outbox.orderBy('seq').toArray();
    expect(ops.map((o) => o.type)).toEqual(['customer.upsert', 'openingDebt.create']);
    expect(ops[1].payload).toMatchObject({ customerId: 'c-new', amountMinor: 30000, owedSince: '2026-10-11', note: 'From the notebook' });
    expect(await db.openingDebts.count()).toBe(1);
  });
  it('a write-off reversal sends no amount or reason (the server copies them), but the phone shows them', async () => {
    const { businessId, db } = await shop();
    const { saveWriteOff } = await import('./debtActions.js');
    const id = await saveWriteOff(businessId, { customerId: 'c1', amountMinor: 50000, reason: 'moved', note: '', userId: 'u1' });
    const original = await db.debtWriteOffs.get(id);
    const revId = await saveWriteOff(businessId, { corrects: original, correctionReason: 'Wrong amount', userId: 'u1' });
    const op = (await db.outbox.orderBy('seq').toArray()).at(-1);
    expect(op.payload).toMatchObject({ customerId: 'c1', correctsDebtWriteOffId: id, correctionReason: 'Wrong amount' });
    expect(op.payload.amountMinor).toBeUndefined();
    expect(op.payload.reason).toBeUndefined();
    expect(await db.debtWriteOffs.get(revId)).toMatchObject({ amountMinor: 50000, reason: 'moved' });
  });
  it('a reminder is kept on the phone at once (so Remind today drops the customer, offline too)', async () => {
    const { businessId, db } = await shop();
    const { recordReminder } = await import('./debtActions.js');
    await recordReminder(businessId, { customerId: 'c1', channel: 'sms', userId: 'u1' });
    const [row] = await db.reminders.toArray();
    expect(row).toMatchObject({ customerId: 'c1', channel: 'sms', syncState: SYNC_STATE.PENDING });
    const [op] = await db.outbox.toArray();
    expect(op).toMatchObject({ type: 'reminder.record', payload: { customerId: 'c1', channel: 'sms', recordedAt: row.recordedAt } });
  });
  it('a saved debt brought forward brings the server\'s new balance back', async () => {
    const { businessId, db } = await shop();
    const { saveOpeningDebt } = await import('./debtActions.js');
    await saveOpeningDebt(businessId, { customerId: 'c1', amountMinor: 30000, owedSince: '2026-10-11', userId: 'u1' });
    const [op] = await db.outbox.toArray();
    await applyPushResult(db, op, { status: 'saved', result: { openingDebtId: op.payload.openingDebtId, balanceMinor: 42000 } });
    expect((await db.customers.get('c1')).balanceMinor).toBe(42000);
  });
});
