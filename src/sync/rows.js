// Where each kind of pulled row is stored on the phone (api.md "Pull rows").
//
// A row with an ID the phone already has REPLACES its local copy: the server is in charge. Only the
// fields the server sent are stored (it already removed what this person's role may not see).
// A row type this app doesn't know (a server newer than the app) is NOT skipped: the pull stops without
// moving its cursor, so those rows are fetched again once the app is updated (pull.js).

export class UnknownRowTypeError extends Error {
  constructor(type) {
    super(`Unknown pull row type "${type}"`);
    this.rowType = type;
  }
}

// row type → how to store it. Each gets the database and the row's `data`. A pulled row replaces the
// phone's own unsent copy with the same id (for a stock movement, that's how "Not sent yet" becomes sent).
const STORE = {
  settings: (db, data) => db.settings.put({ ...data, key: 'business' }),
  location: (db, data) => db.locations.put(data),
  membership: (db, data) => db.memberships.put(data),
  device: (db, data) => db.devices.put(data),
  // A person's name (owner and managers only; never a phone number or email). Keyed by userId: a newer row
  // replaces the old one; `active: false` after removal, and the name still shows on what they recorded.
  teamMember: (db, data) => db.teamMembers.put(data),
  product: (db, data) => db.products.put(data), // costMinor is only in the owner's rows (api.md, AC20)
  size: (db, data) => db.sizes.put(data),
  stockMovement: (db, data) => db.stockMovements.put(data),
  stockCount: (db, data) => db.stockCounts.put(data),
  // A sale with its lines and payments inside (associates receive only their own). It never changes, so
  // the row replaces this phone's own unsent copy (same id) once and that's it.
  sale: (db, data) => db.sales.put(data),
  // A customer: the server's balance and limit (the phone never works out a balance).
  customer: (db, data) => db.customers.put(data),
  // Debt records (BE9, BE13): permanent, so each row only ever replaces this phone's own unsent copy. Who
  // receives what is the server's job (associates: only their own repayments, never a reversal).
  repayment: (db, data) => db.repayments.put(data),
  debtWriteOff: (db, data) => db.debtWriteOffs.put(data),
  openingDebt: (db, data) => db.openingDebts.put(data),
  reminder: (db, data) => db.reminders.put(data),
  // A return or exchange (BE10), with its items inside; never changed, so it only ever replaces this phone's
  // own unsent copy (same id). Associates receive the ones they recorded or that correct their own sales.
  correction: (db, data) => db.corrections.put(data),
  // Expenses (BE11): categories are editable (the server's latest version replaces the local copy); expenses
  // are permanent (a row only ever replaces this phone's own unsent copy). Associates receive only their own
  // expenses, never a reversal.
  expenseCategory: (db, data) => db.expenseCategories.put(data),
  expense: (db, data) => db.expenses.put(data),
  // A day close (BE12; owner and managers): stored from FE10 so a close never stops this phone pulling;
  // shown from FE11.
  dayClose: (db, data) => db.dayCloses.put(data),
};

// The tables any pulled row may write to (the pull transaction must include them all), and the stock levels
// recalculated in that same transaction.
export const PULL_TABLES = ['settings', 'locations', 'memberships', 'teamMembers', 'devices', 'products', 'sizes', 'stockMovements', 'stockCounts', 'stockLevels', 'sales', 'customers', 'repayments', 'debtWriteOffs', 'openingDebts', 'reminders', 'corrections', 'expenseCategories', 'expenses', 'dayCloses', 'meta'];

// Throws UnknownRowTypeError if any row in the page has a type this app can't store.
export function checkRowTypes(rows) {
  for (const row of rows) if (!STORE[row.type]) throw new UnknownRowTypeError(row.type);
}

// Stores one row (inside the pull's transaction).
export function storeRow(db, row) {
  return STORE[row.type](db, { ...row.data, serverSeq: row.serverSeq });
}

// The stock levels a page's rows affect (their product and size), to recalculate in the same transaction.
export function stockKeysOf(rows, levelKey) {
  return rows.filter((r) => r.type === 'stockMovement' || r.type === 'stockCount').map((r) => levelKey(r.data.productId, r.data.sizeId));
}
