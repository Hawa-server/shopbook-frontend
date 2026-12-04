// One local database per business: `shopbook-<businessId>` (docs/app-plan.md "Dexie tables").
//
// Every business gets its own copy of these tables, including its own outbox, sync cursor, device key
// and code, and receipt counter, so the real shop and the practice shop can never mix.
// FE1 only declares the schema. Opening the open business's database, the outbox and the sync engine
// arrive in FE3; the record shapes follow docs/api.md as each server task lists them.
//
// Schema rules (CLAUDE.md "Dexie versions"):
// - every change is a NEW version with an .upgrade(); old versions are never edited;
// - an upgrade NEVER clears `outbox` or `needsAttention` (they hold work not yet on the server).
//
// Index notes: the first name in each string is the primary key; the others are indexes for lookups.
// Only fields we search or sort by are indexed; every other field is stored all the same.

import Dexie from 'dexie';

// The database name for a business. One place, so a wipe can never delete the wrong one.
export function businessDbName(businessId) {
  if (!/^[0-9a-f-]{36}$/.test(businessId ?? '')) {
    throw new Error('businessDbName needs a business UUID');
  }
  return `shopbook-${businessId}`;
}

// Version 1 (FE1): every table from the app plan.
export const BUSINESS_SCHEMA_V1 = {
  // Products and prices (cost fields arrive only on the owner's phone)
  products: 'id, name, type, serverSeq',
  sizes: 'id, productId',
  priceVersions: 'key', // key = `${productId}:${sizeId ?? ''}` → version the phone holds
  // Stock
  stockMovements: 'id, productId, sizeId, recordedAt',
  stockCounts: 'id, productId, sizeId, recordedAt',
  stockLevels: 'key, productId', // key = `${productId}:${sizeId ?? ''}`; kept ready so lists open fast
  // Customers and money owed
  customers: 'id, name, phone',
  repayments: 'id, customerId, businessDate',
  openingDebts: 'id, customerId',
  // Sales and corrections (permanent: never edited or deleted)
  sales: 'id, receiptNumber, businessDate, customerId, recordedAt',
  saleItems: 'id, saleId, productId',
  salePayments: 'id, saleId',
  corrections: 'id, saleId, receiptNumber, businessDate',
  correctionItems: 'id, correctionId, originalSaleItemId',
  // Expenses and closing the day
  expenses: 'id, businessDate, categoryId',
  expenseCategories: 'id, name',
  dayCloses: 'id, businessDate',
  // Team and phones (owner)
  memberships: 'id, userId',
  devices: 'id',
  // Business settings
  settings: 'key',
  // Sync: operations waiting to be sent, oldest first. `seq` is auto-increasing so the order is exact
  // even when two operations are saved in the same millisecond; `opId` is unique.
  outbox: '++seq, &opId, nextTryAt',
  // Operations the server rejected, kept until the person marks them as seen
  needsAttention: '&opId, rejectedAt',
  // This business on this phone: sync cursor, last sync, device ID, code and key, receipt counter, my role
  meta: 'key',
};

// Version 2 (FE3): adds `locations` for the `location` rows the server sends from BE5 (api.md
// "Pull rows"). Only a new table, so no .upgrade() is needed and every existing row stays as it is.
// (Dexie: a later version lists only the tables it adds or changes.)
export const BUSINESS_SCHEMA_V2 = {
  locations: 'id',
};

// Version 3 (FE5): warnings the server sends with a saved product or size (api.md push `warnings`, e.g. a
// product added on another phone with the same name), kept until the person has seen them. A new table
// only: no .upgrade(), every existing row stays.
export const BUSINESS_SCHEMA_V3 = {
  syncWarnings: 'id',
};

// Version 4 (FE6): the names of the business's people (api.md `teamMember` pull rows, owner and managers),
// so stock history can say who recorded what. Keyed by userId. A new table only: no .upgrade(), and the
// outbox and "Needs attention" are untouched.
export const BUSINESS_SCHEMA_V4 = {
  teamMembers: 'userId',
};

// Version 5 (FE8): the debt records the server sends from BE9 and BE13 (api.md "Pull rows"): debt write-offs
// and reminders get their own tables (repayments and debts brought forward already had theirs from version
// 1). New tables only: no .upgrade(); the outbox and "Needs attention" are untouched.
export const BUSINESS_SCHEMA_V5 = {
  debtWriteOffs: 'id, customerId',
  reminders: 'id, customerId',
};

// Version 6 (FE9): returns and exchanges (api.md `correction` pull rows, BE10). The server's row names the
// original sale `originalSaleId` (version 1 indexed a `saleId` it never has), so the corrections table is
// re-declared with that index, to find a sale's corrections quickly. The table held nothing before FE9, so
// no .upgrade() is needed; the outbox and "Needs attention" are untouched.
export const BUSINESS_SCHEMA_V6 = {
  corrections: 'id, originalSaleId, receiptNumber',
};

// Version 7 (FE10): expenses (api.md `expense` pull rows, BE11) gain an index on `correctsExpenseId`, to find
// an expense's reversal quickly ("Reversed" beside the original). The expense, category and day-close tables
// themselves have existed since version 1 and held nothing before FE10, so no .upgrade() is needed; the
// outbox and "Needs attention" are untouched. (Day closes, BE12, are stored from now on and shown in FE11.)
export const BUSINESS_SCHEMA_V7 = {
  expenses: 'id, businessDate, categoryId, correctsExpenseId',
};

// Version 8 (FE11): Today works out a day from the rows the phone holds (api.md "The day rule"), so the
// permanent records it reads by date get a `recordedAt` index, to find one day's records quickly once there
// are months of them. Only indexes are added (Dexie builds them from the rows already there): no .upgrade(),
// no data changes; the outbox and "Needs attention" are untouched. Each table is re-declared in full.
export const BUSINESS_SCHEMA_V8 = {
  corrections: 'id, originalSaleId, receiptNumber, recordedAt',
  repayments: 'id, customerId, businessDate, recordedAt',
  openingDebts: 'id, customerId, recordedAt',
  debtWriteOffs: 'id, customerId, recordedAt',
};

// Creates (does not open) the Dexie database for one business with every version declared.
export function createBusinessDb(businessId) {
  const db = new Dexie(businessDbName(businessId));
  db.version(1).stores(BUSINESS_SCHEMA_V1);
  db.version(2).stores(BUSINESS_SCHEMA_V2);
  db.version(3).stores(BUSINESS_SCHEMA_V3);
  db.version(4).stores(BUSINESS_SCHEMA_V4);
  db.version(5).stores(BUSINESS_SCHEMA_V5);
  db.version(6).stores(BUSINESS_SCHEMA_V6);
  db.version(7).stores(BUSINESS_SCHEMA_V7);
  db.version(8).stores(BUSINESS_SCHEMA_V8);
  return db;
}

// The open databases, one per business, so the whole app shares one connection to each.
const openDbs = new Map();

// Returns the database for a business, opening it the first time it's asked for.
export function getBusinessDb(businessId) {
  if (!openDbs.has(businessId)) openDbs.set(businessId, createBusinessDb(businessId));
  return openDbs.get(businessId);
}

// Closes a business's database (when switching business or before deleting it).
export function closeBusinessDb(businessId) {
  const db = openDbs.get(businessId);
  if (db) {
    db.close();
    openDbs.delete(businessId);
  }
}

// Reads one value from a business's `meta` table (device, cursor, last sync…), or undefined.
export async function getMeta(db, key) {
  return (await db.meta.get(key))?.value;
}

// Saves one value in a business's `meta` table.
export function setMeta(db, key, value) {
  return db.meta.put({ key, value });
}
