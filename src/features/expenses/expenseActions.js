// Saving expenses and expense categories (FE10, Epic 6b; api.md expenseCategory.upsert and expense.create).
//
// An expense is a PERMANENT record: there's no function anywhere to change or delete one. A wrong one is
// REVERSED in full (owner and manager, with a reason; the reversal copies its amount, method, category and
// description, as the server does), then the right amount is recorded as a new expense.
// Everything is saved with its outbox operation in ONE Dexie transaction, so it works offline and is all or
// nothing. No receipt number (api.md: "No receipt").
//
// Ready-made categories (api.md "Starter categories"): the first time one is used, the phone looks for a
// category with that name (capitals and spaces ignored) and uses it; only if there's none does it add one,
// with its expenseCategory.upsert BEFORE the expense.create in the outbox (the server must have the category
// before an expense names it).

import { getBusinessDb } from '../../db/businessDb.js';
import { businessDay } from '../../lib/dates.js';
import { saveWithOperations } from '../../sync/outbox.js';
import { SYNC_STATE } from '../../sync/records.js';
import { findCategoryByName, tidyName } from './expenseRules.js';

// Thrown when this phone doesn't know the shop yet (no `location` row: it hasn't finished its first sync).
// The server refuses an expense without its shop, so it is never saved that way (found in the FE10
// walk-through: an expense made seconds after a new phone signed in was refused).
export class NoShopYetError extends Error {}

// Saves an expense. `categoryId`: a category the business has, or null; `starterName`: the name of a
// ready-made category (in the person's language) when one was chosen instead; `spentOn`: an earlier business
// day ('YYYY-MM-DD') or null for today; `timeZone`: the business's (for the day it counts on until the server
// says). Returns the expenseId.
export async function saveExpense(businessId, { amountMinor, method, categoryId = null, starterName = null, description, spentOn = null, timeZone, locationId, userId }) {
  if (!locationId) throw new NoShopYetError();
  const db = getBusinessDb(businessId);
  const ops = [];
  let newCategory = null;
  if (!categoryId && starterName) {
    const existing = findCategoryByName(await db.expenseCategories.toArray(), starterName);
    if (existing) categoryId = existing.id;
    else {
      newCategory = { id: crypto.randomUUID(), name: tidyName(starterName) };
      categoryId = newCategory.id;
      ops.push({ type: 'expenseCategory.upsert', payload: { categoryId, baseVersion: null, fields: { name: newCategory.name } }, ref: { table: 'expenseCategories', id: categoryId } });
    }
  }
  const expenseId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const text = tidyName(description) || null;
  const payload = { expenseId, locationId, categoryId, description: text, amountMinor, method, spentOn, recordedAt };
  ops.push({ type: 'expense.create', payload, ref: { table: 'expenses', id: expenseId } });
  await saveWithOperations(db, ops, {
    tables: ['expenses', 'expenseCategories'],
    write: async () => {
      if (newCategory) await db.expenseCategories.add({ ...newCategory, isActive: true, version: null, syncState: SYNC_STATE.PENDING });
      await db.expenses.add({
        id: expenseId, locationId, categoryId, description: text, amountMinor, method, spentOn,
        businessDate: spentOn ?? businessDay(recordedAt, timeZone), correctsExpenseId: null, correctionReason: null,
        flags: null, recordedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
      });
    },
  });
  return expenseId;
}

// Reverses an expense in full (owner and manager). The payload sends ONLY the reversal fields (api.md: "A
// reversal sends nothing else"); the local copy shows the original's amount, method, category and
// description, as the server's row will. It counts on today (its own day). Returns the reversal's id.
export async function reverseExpense(businessId, { original, reason, timeZone, locationId, userId }) {
  if (!locationId) throw new NoShopYetError();
  const db = getBusinessDb(businessId);
  const expenseId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const payload = { expenseId, locationId, correctsExpenseId: original.id, correctionReason: tidyName(reason), recordedAt };
  await saveWithOperations(db, [{ type: 'expense.create', payload, ref: { table: 'expenses', id: expenseId } }], {
    tables: ['expenses'],
    write: () => db.expenses.add({
      id: expenseId, locationId, categoryId: original.categoryId, description: original.description, amountMinor: original.amountMinor,
      method: original.method, spentOn: null, businessDate: businessDay(recordedAt, timeZone), correctsExpenseId: original.id,
      correctionReason: payload.correctionReason, flags: null, recordedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
    }),
  });
  return expenseId;
}

// Renames a category, or hides it / shows it again (owner and manager): only the changed fields, with the
// version the phone had. Never deleted; past expenses keep showing its name.
export async function editCategory(businessId, category, fields) {
  if (Object.keys(fields).length === 0) return;
  const db = getBusinessDb(businessId);
  const clean = { ...fields };
  if ('name' in clean) clean.name = tidyName(clean.name);
  await saveWithOperations(db, [{ type: 'expenseCategory.upsert', payload: { categoryId: category.id, baseVersion: category.version ?? null, fields: clean }, ref: { table: 'expenseCategories', id: category.id } }], {
    tables: ['expenseCategories'],
    write: () => db.expenseCategories.update(category.id, clean),
  });
}
