// Tests for saving expenses (FE10) against a fake IndexedDB: an expense and its operation together; a
// ready-made category is added (BEFORE the expense in the outbox) only when the shop has none with that name;
// a reversal sends only the reversal fields but shows the original's amount; a saved one takes the server's
// business day and flags; a category edit sends only what changed.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getBusinessDb } from '../../db/businessDb.js';
import { applyPushResult } from '../../sync/push.js';
import { SYNC_STATE } from '../../sync/records.js';
import { NoShopYetError, editCategory, reverseExpense, saveExpense } from './expenseActions.js';

async function shop() {
  const businessId = crypto.randomUUID();
  return { businessId, db: getBusinessDb(businessId) };
}
const common = { timeZone: 'Africa/Accra', locationId: 'loc', userId: 'u1' };

describe('saving an expense', () => {
  it('a ready-made category used for the first time is added first, then the expense, in one step', async () => {
    const { businessId, db } = await shop();
    const id = await saveExpense(businessId, { ...common, amountMinor: 2000, method: 'cash', starterName: 'Porters', description: '  Two   porters ' });
    const ops = await db.outbox.orderBy('seq').toArray();
    expect(ops.map((o) => o.type)).toEqual(['expenseCategory.upsert', 'expense.create']);
    const categoryId = ops[0].payload.categoryId;
    expect(ops[0].payload).toEqual({ categoryId, baseVersion: null, fields: { name: 'Porters' } });
    expect(ops[1].payload).toEqual({ expenseId: id, locationId: 'loc', categoryId, description: 'Two porters', amountMinor: 2000, method: 'cash', spentOn: null, recordedAt: ops[1].payload.recordedAt });
    expect(await db.expenses.get(id)).toMatchObject({ categoryId, syncState: SYNC_STATE.PENDING, correctsExpenseId: null });
    expect((await db.expenses.get(id)).businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('uses the shop\'s own category with that name (capitals and spaces ignored) instead of adding another', async () => {
    const { businessId, db } = await shop();
    await db.expenseCategories.put({ id: 'c9', name: 'PORTERS', isActive: true, version: 3 });
    await saveExpense(businessId, { ...common, amountMinor: 500, method: 'mobile_money', starterName: 'Porters', description: '', spentOn: '2026-11-28' });
    const ops = await db.outbox.toArray();
    expect(ops.map((o) => o.type)).toEqual(['expense.create']);
    expect(ops[0].payload).toMatchObject({ categoryId: 'c9', description: null, spentOn: '2026-11-28' });
    expect((await db.expenses.toArray())[0].businessDate).toBe('2026-11-28');
  });

  it('never saves an expense (or a reversal) before the phone knows its shop: the server would refuse it', async () => {
    const { businessId, db } = await shop();
    await expect(saveExpense(businessId, { ...common, locationId: null, amountMinor: 150, method: 'cash', starterName: 'Market levy' })).rejects.toBeInstanceOf(NoShopYetError);
    await expect(reverseExpense(businessId, { ...common, locationId: null, original: { id: 'e1', amountMinor: 1, method: 'cash' }, reason: 'x' })).rejects.toBeInstanceOf(NoShopYetError);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.expenses.count()).toBe(0);
    expect(await db.expenseCategories.count()).toBe(0);
  });

  it('takes the server\'s business day and flags once saved', async () => {
    const { businessId, db } = await shop();
    const id = await saveExpense(businessId, { ...common, amountMinor: 500, method: 'cash', description: 'Water' });
    const [op] = await db.outbox.toArray();
    await applyPushResult(db, op, { opId: op.opId, status: 'saved', result: { expenseId: id, businessDate: '2026-11-29', flags: { clockSkew: true } } });
    expect(await db.expenses.get(id)).toMatchObject({ businessDate: '2026-11-29', flags: { clockSkew: true } });
  });
});

describe('reversing an expense', () => {
  it('sends only the reversal fields; shows the original\'s amount, method and category; counts on its own day', async () => {
    const { businessId, db } = await shop();
    const original = { id: 'e1', categoryId: 'c1', description: 'Levy', amountMinor: 20000, method: 'cash', businessDate: '2026-11-20' };
    const id = await reverseExpense(businessId, { ...common, original, reason: ' Typed 200 instead of 20 ' });
    const [op] = await db.outbox.toArray();
    expect(op.payload).toEqual({ expenseId: id, locationId: 'loc', correctsExpenseId: 'e1', correctionReason: 'Typed 200 instead of 20', recordedAt: op.payload.recordedAt });
    const row = await db.expenses.get(id);
    expect(row).toMatchObject({ amountMinor: 20000, method: 'cash', categoryId: 'c1', correctsExpenseId: 'e1' });
    expect(row.businessDate).not.toBe('2026-11-20');
  });

  it('a refused reversal is marked "Not accepted" and goes to Needs attention', async () => {
    const { businessId, db } = await shop();
    const id = await reverseExpense(businessId, { ...common, original: { id: 'e1', amountMinor: 1, method: 'cash' }, reason: 'x' });
    const [op] = await db.outbox.toArray();
    await applyPushResult(db, op, { opId: op.opId, status: 'rejected', error: { code: 'ALREADY_REVERSED', message: 'Already reversed' } });
    expect((await db.expenses.get(id)).syncState).toBe(SYNC_STATE.NOT_ACCEPTED);
    expect((await db.needsAttention.toArray())[0]).toMatchObject({ code: 'ALREADY_REVERSED' });
  });
});

describe('categories', () => {
  it('an edit sends only what changed, with the version the phone had; a duplicate-name warning is kept', async () => {
    const { businessId, db } = await shop();
    await db.expenseCategories.put({ id: 'c1', name: 'Porter', isActive: true, version: 2 });
    await editCategory(businessId, { id: 'c1', name: 'Porter', version: 2 }, { name: ' Porters  fee ' });
    const [op] = await db.outbox.toArray();
    expect(op.payload).toEqual({ categoryId: 'c1', baseVersion: 2, fields: { name: 'Porters fee' } });
    await applyPushResult(db, op, { opId: op.opId, status: 'saved', result: { categoryId: 'c1', version: 3, warnings: [{ code: 'EXPENSE_CATEGORY_DUPLICATE', categoryId: 'c7' }] } });
    expect(await db.expenseCategories.get('c1')).toMatchObject({ name: 'Porters fee', version: 3 });
    expect((await db.syncWarnings.get('c1')).warnings[0].code).toBe('EXPENSE_CATEGORY_DUPLICATE');
  });
});
