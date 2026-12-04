// The rules for expenses on the phone (FE10, Epic 6b; api.md expenseCategory.upsert and expense.create), as
// plain functions: no React, no Dexie, tested in expenseRules.test.js.
//
// An expense is a PERMANENT record (never edited or deleted). A wrong one is reversed in full (owner and
// manager, with a reason), then the right amount is recorded as a new expense.

import { shiftDay } from '../../lib/dates.js';
import { countsAsSaved } from '../../sync/records.js';

// The ready-made categories (owner's decision, 30 Nov 2026), in the order offered. Each is a dictionary key
// (`expense.starter.<key>`), so its name is in the person's language; it only becomes a real category the
// first time it's used (api.md "Starter categories").
export const STARTER_CATEGORIES = ['market_levy', 'transport', 'porters', 'food', 'bags_packaging', 'phone_data', 'rent'];

export const MAX_AMOUNT_MAJOR = 1_000_000; // api.md: at most 1,000,000 in the business's currency
export const DAYS_BACK = 7; // api.md spentOn: today or up to 7 days back

// A category name as the server keeps it: trimmed, double spaces removed (api.md `fields.name`).
export const tidyName = (name) => String(name ?? '').trim().replace(/\s+/g, ' ');

// The key used to compare names: capitals and spaces ignored (api.md: "ignoring capitals and spaces").
export const nameKey = (name) => String(name ?? '').toLowerCase().replace(/\s+/g, '');

// The category this business already has with the same name (hidden ones included, so a hidden "Porters"
// is reused rather than added twice), or null.
export const findCategoryByName = (categories, name) => categories.find((c) => nameKey(c.name) === nameKey(name)) ?? null;

// What to offer, usual ones first (AC: "pick from my usual expenses"): the active categories, most used in
// the last 30 days first (then by name), then the ready-made ones the business doesn't have yet.
// `starterName(key)` gives a ready-made one's name in the person's language. Returns
// [{ kind: 'category', category } | { kind: 'starter', key, name }].
export function categoryChoices(categories, expenses, starterName, now = Date.now()) {
  const since = new Date(now - 30 * 86_400_000).toISOString();
  const uses = new Map();
  for (const e of expenses) {
    if (!e.categoryId || e.correctsExpenseId || !countsAsSaved(e) || e.recordedAt < since) continue;
    uses.set(e.categoryId, (uses.get(e.categoryId) ?? 0) + 1);
  }
  const active = categories.filter((c) => c.isActive !== false)
    .sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const starters = STARTER_CATEGORIES.map((key) => ({ kind: 'starter', key, name: starterName(key) }))
    .filter((s) => !findCategoryByName(categories, s.name));
  return [...active.map((category) => ({ kind: 'category', category })), ...starters];
}

// The days an expense can be for (api.md spentOn): today, yesterday… up to 7 days back, newest first.
export const dayChoices = (today) => Array.from({ length: DAYS_BACK + 1 }, (_, i) => shiftDay(today, -i));

// What's wrong with an expense before confirming, as { field: dictionary key }; empty when fine.
// `amount`: from readMoneyField ({ ok, minor, error }); `hasCategory`: a category or a ready-made one chosen.
export function expenseProblems({ amount, minorUnits = 2, hasCategory, description, method, methods }) {
  const found = {};
  if (!amount.ok) found.amount = amount.error;
  else if (amount.minor < 1) found.amount = 'expense.error.amount';
  else if (amount.minor > MAX_AMOUNT_MAJOR * 10 ** minorUnits) found.amount = 'expense.error.tooMuch';
  const text = tidyName(description);
  if (!hasCategory && !text) found.category = 'expense.error.categoryOrDescription';
  if (text.length > 200) found.description = 'stock.error.noteLong';
  if (!methods.includes(method)) found.method = 'expense.error.method';
  return found;
}

// Whether an expense can be reversed (owner and manager): not a reversal itself, not already reversed by a
// record the phone has, no reversal of it waiting to be sent, and not refused by the server.
export function canReverseExpense(expense, expenses, outboxOps) {
  if (expense.correctsExpenseId || !countsAsSaved(expense)) return false;
  if (expenses.some((e) => e.correctsExpenseId === expense.id && countsAsSaved(e))) return false;
  return !outboxOps.some((op) => op.type === 'expense.create' && op.payload?.correctsExpenseId === expense.id);
}

// The reversal of an expense, if the phone has one ("Reversed" and the reason beside the original).
export const reversalOfExpense = (expense, expenses) => expenses.find((e) => e.correctsExpenseId === expense.id && countsAsSaved(e)) ?? null;

// One day's expenses for the list (newest first): the expenses counted on that day (by `businessDate`), each
// with its reversal beside it (`reversal`, from any day), plus reversals made that day of expenses from
// other days (shown on their own, with what they reversed as `original` when the phone has it).
// Totals per payment method (api.md: a reversal counts on ITS own day, with its amount subtracted):
// { byMethod: { cash: 2000, … }, totalMinor }. A refused one doesn't count in the totals.
export function dayExpenses(expenses, day) {
  const counted = expenses.filter((e) => e.businessDate === day && countsAsSaved(e));
  const byMethod = {};
  for (const e of counted) byMethod[e.method] = (byMethod[e.method] ?? 0) + (e.correctsExpenseId ? -e.amountMinor : e.amountMinor);
  const totalMinor = Object.values(byMethod).reduce((sum, m) => sum + m, 0);
  const byId = new Map(expenses.map((e) => [e.id, e]));
  const entries = [];
  for (const e of expenses.filter((x) => x.businessDate === day)) {
    if (!e.correctsExpenseId) entries.push({ expense: e, reversal: reversalOfExpense(e, expenses) });
    else if (byId.get(e.correctsExpenseId)?.businessDate !== day) entries.push({ expense: e, original: byId.get(e.correctsExpenseId) ?? null });
  }
  entries.sort((a, b) => b.expense.recordedAt.localeCompare(a.expense.recordedAt));
  return { entries, byMethod, totalMinor };
}
