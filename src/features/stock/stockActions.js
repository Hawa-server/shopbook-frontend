// Saving stock (Epic 2, FE6; api.md stock.create and stockCount.create): a delivery (stock in), taking stock
// out with a reason, and a count of what's on the shelf.
//
// These are PERMANENT records: written once, never edited or deleted (a mistake is balanced by another
// movement or a new count). Each save writes the records, their outbox operations and the stock levels they
// change in ONE Dexie transaction (sync/outbox.js), so it works offline and is all-or-nothing. A record the
// server later refuses is marked "Not accepted" and stops counting (sync/push.js); it's never deleted.

import { getBusinessDb, getMeta } from '../../db/businessDb.js';
import { saveWithOperations } from '../../sync/outbox.js';
import { SYNC_STATE } from '../../sync/records.js';
import { STOCK_TABLES, levelKey, recomputeLevels } from '../../sync/stockLevels.js';

export class NoShopError extends Error {}

// Thrown (and nothing saved) when a count now differs from the phone's stock but has no reason.
export class CountChangedError extends Error {
  constructor(baselineUnits) {
    super('The stock changed while counting');
    this.baselineUnits = baselineUnits;
  }
}

// A stock movement made on this phone and its operation: `type` opening, restock or removal; `units`
// positive (the phone's own row is signed like the server's: a removal is negative); `reason` and `note`
// as api.md allows (a reason only for removals).
export function stockMovement({ productId, sizeId, units, type, reason = null, note = null, locationId, userId }) {
  if (!locationId) throw new NoShopError('No shop (location) on this phone yet');
  const movementId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const signed = type === 'removal' ? -units : units;
  const row = {
    id: movementId, locationId, productId, sizeId, quantityUnits: signed, type, reason, note,
    recordedAt, receivedAt: null, recordedBy: userId, flags: null, syncState: SYNC_STATE.PENDING,
  };
  const payload = { movementId, type, locationId, productId, sizeId, quantityUnits: units, recordedAt };
  if (type === 'removal') payload.reason = reason;
  if (note) payload.note = note;
  return { row, op: { type: 'stock.create', payload, ref: { table: 'stockMovements', id: movementId } } };
}

// Writes movements (and optional other operations, e.g. a cost price change) in one transaction, with the
// stock levels worked out again from the records.
async function saveMovements(businessId, movements, extraOps = []) {
  const db = getBusinessDb(businessId);
  await saveWithOperations(db, [...extraOps, ...movements.map((m) => m.op)], {
    tables: STOCK_TABLES,
    write: async () => {
      for (const m of movements) await db.stockMovements.add(m.row);
      await recomputeLevels(db, movements.map((m) => levelKey(m.row.productId, m.row.sizeId)));
    },
  });
}

// Stock in (AC1–AC5): one `restock` per size with a quantity (`lines`: [{ sizeId, units }], empty boxes
// already left out). The owner may change the product's cost price on the same screen (`costMinor`, or
// undefined for no change): that's a product edit, saved in the same transaction, before the movements.
export async function addDelivery(businessId, { product, lines, note, costMinor, locationId, userId }) {
  const movements = lines.map((l) => stockMovement({ productId: product.id, sizeId: l.sizeId, units: l.units, type: 'restock', note: note || null, locationId, userId }));
  const extra = costMinor === undefined
    ? []
    : [{ type: 'product.upsert', payload: { productId: product.id, baseVersion: product.version ?? null, fields: { costMinor } } }];
  await saveMovements(businessId, movements, extra);
}

// Take out (AC6–AC8): one `removal` with its reason (and a note, required for "other"). The screen warns
// when it's more than the phone shows; the server saves it anyway and flags below zero (Decision 2-3 as
// changed by the owner on 17 Nov 2026).
export async function takeOut(businessId, { product, sizeId, units, reason, note, locationId, userId }) {
  await saveMovements(businessId, [stockMovement({ productId: product.id, sizeId, units, type: 'removal', reason, note: note || null, locationId, userId })]);
}

// A count (AC10–AC12, Story 2.9): saves WHAT IS ON THE SHELF, with what this phone showed for that size and
// its pull cursor at that moment, both read inside the same transaction. The difference is never sent: it's
// worked out with the stock rule (and corrects itself when late records arrive). `reason` only when the
// count differs from what the phone showed. Returns the number the phone showed (baselineUnits).
export async function recordCount(businessId, { product, sizeId, countedUnits, reason, note, locationId, userId }) {
  if (!locationId) throw new NoShopError('No shop (location) on this phone yet');
  const db = getBusinessDb(businessId);
  const countId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const key = levelKey(product.id, sizeId);
  let baselineUnits = 0;
  // The payload needs the baseline and cursor, which are read inside the transaction. The outbox row keeps
  // this same object, so filling it in there (before the row is added) is what gets saved and sent.
  const payload = {};
  const op = { type: 'stockCount.create', payload, ref: { table: 'stockCounts', id: countId } };
  await saveWithOperations(db, [op], {
    tables: [...STOCK_TABLES, 'meta'],
    write: async () => {
      baselineUnits = (await db.stockLevels.get(key))?.units ?? 0;
      const baselineCursor = (await getMeta(db, 'cursor')) ?? 0;
      const differs = countedUnits !== baselineUnits;
      // The stock changed since the screen showed it (a pull landed) and now differs without a reason:
      // stop (nothing is saved) so the screen can show the new number and ask for a reason.
      if (differs && !reason) throw new CountChangedError(baselineUnits);
      Object.assign(payload, { countId, locationId, productId: product.id, sizeId, countedUnits, baselineUnits, baselineCursor, recordedAt });
      if (differs) payload.reason = reason;
      if (note) payload.note = note;
      await db.stockCounts.add({
        id: countId, locationId, productId: product.id, sizeId, countedUnits, baselineUnits, baselineCursor,
        reason: differs ? reason : null, note: note || null, recordedAt, receivedAt: null, recordedBy: userId, syncState: SYNC_STATE.PENDING,
      });
      await recomputeLevels(db, [key]);
    },
  });
  return baselineUnits;
}
