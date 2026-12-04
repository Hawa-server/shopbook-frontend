// Reading what the expense screens need (FE10), live from the phone's database so they work offline: the
// categories, the expenses (the server's plus this phone's unsent ones), the unsent operations (to know what
// can still be reversed), the business's switched-on payment methods, the shop's location, and the server's
// warnings about category names. An associate's phone only ever has their own expenses (the server sends
// nothing else), so their lists show only their own.
import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb } from '../../db/businessDb.js';

export function useExpenseData(businessId) {
  return useLiveQuery(async () => {
    if (!businessId) return null;
    const db = getBusinessDb(businessId);
    const [categories, expenses, outbox, settings, locations, warnings] = await Promise.all([
      db.expenseCategories.toArray(),
      db.expenses.toArray(),
      db.outbox.orderBy('seq').toArray(),
      db.settings.get('business'),
      db.locations.toArray(),
      db.syncWarnings.toArray(),
    ]);
    // Unsent settings changes laid on top, like everywhere else (a method switched off a moment ago).
    let shown = settings ?? {};
    for (const op of outbox) if (op.type === 'settings.update') shown = { ...shown, ...op.payload.changes };
    return {
      categories: categories.sort((a, b) => a.name.localeCompare(b.name)),
      expenses,
      outbox,
      settings: shown,
      locationId: locations.find((l) => l.type === 'shop')?.id ?? locations[0]?.id ?? null,
      duplicateNames: new Set(warnings.filter((w) => w.entity === 'expenseCategory').map((w) => w.id)),
    };
  }, [businessId]);
}

// The name to show for an expense: its category's (hidden ones included), else its description.
export function expenseTitle(expense, categories) {
  const category = expense.categoryId ? categories.find((c) => c.id === expense.categoryId) : null;
  return category?.name ?? expense.description ?? '';
}
