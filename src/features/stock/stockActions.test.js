// Tests for saving stock (FE6) against a fake IndexedDB: each save writes its records, its outbox operations
// and the new stock level together; removals are stored signed but sent positive; a count sends what was
// counted with what the phone showed and its cursor, never a difference; a refused count stops counting.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getBusinessDb, setMeta } from '../../db/businessDb.js';
import { applyPushResult } from '../../sync/push.js';
import { SYNC_STATE } from '../../sync/records.js';
import { levelKey } from '../../sync/stockLevels.js';
import { CountChangedError, addDelivery, recordCount, takeOut } from './stockActions.js';

const shoe = { id: 'p1', name: 'Black sandal', unit: 'pair', unitScale: 1, version: 3 };
const base = { locationId: 'l1', userId: 'u1' };

// A new, empty business database for each test.
function freshDb() {
  const businessId = crypto.randomUUID();
  return { businessId, db: getBusinessDb(businessId) };
}
const level = async (db, sizeId) => (await db.stockLevels.get(levelKey('p1', sizeId)))?.units;

describe('stock in', () => {
  it('saves one restock per size with a quantity, and the owner\'s new cost first, in one go', async () => {
    const { businessId, db } = freshDb();
    await addDelivery(businessId, { ...base, product: shoe, lines: [{ sizeId: 's40', units: 5 }, { sizeId: 's41', units: 3 }], note: 'Kofi supplies', costMinor: 9000 });
    const ops = await db.outbox.orderBy('seq').toArray();
    expect(ops.map((o) => o.type)).toEqual(['product.upsert', 'stock.create', 'stock.create']);
    expect(ops[0].payload).toEqual({ productId: 'p1', baseVersion: 3, fields: { costMinor: 9000 } });
    expect(ops[1].payload).toMatchObject({ type: 'restock', sizeId: 's40', quantityUnits: 5, note: 'Kofi supplies' });
    expect(ops[1].payload.reason).toBeUndefined();
    expect(await level(db, 's40')).toBe(5);
    expect(await level(db, 's41')).toBe(3);
    expect((await db.stockMovements.toArray()).every((m) => m.syncState === SYNC_STATE.PENDING)).toBe(true);
  });

  it('sends no product change when the cost is left alone', async () => {
    const { businessId, db } = freshDb();
    await addDelivery(businessId, { ...base, product: shoe, lines: [{ sizeId: null, units: 2 }], costMinor: undefined });
    expect((await db.outbox.toArray()).map((o) => o.type)).toEqual(['stock.create']);
  });
});

describe('take out', () => {
  it('stores the removal as minus on the phone, sends it positive with its reason, and may go below zero', async () => {
    const { businessId, db } = freshDb();
    await addDelivery(businessId, { ...base, product: shoe, lines: [{ sizeId: 's42', units: 3 }] });
    await takeOut(businessId, { ...base, product: shoe, sizeId: 's42', units: 5, reason: 'damaged', note: '' });
    const removal = (await db.outbox.orderBy('seq').toArray()).at(-1);
    expect(removal.payload).toMatchObject({ type: 'removal', quantityUnits: 5, reason: 'damaged' });
    expect(removal.payload.note).toBeUndefined();
    expect((await db.stockMovements.get(removal.payload.movementId)).quantityUnits).toBe(-5);
    expect(await level(db, 's42')).toBe(-2);
  });
});

describe('count', () => {
  it('sends what was counted, what the phone showed and its cursor; never a difference', async () => {
    const { businessId, db } = freshDb();
    await setMeta(db, 'cursor', 120);
    await addDelivery(businessId, { ...base, product: shoe, lines: [{ sizeId: 's40', units: 10 }] });
    const shown = await recordCount(businessId, { ...base, product: shoe, sizeId: 's40', countedUnits: 8, reason: 'lost_or_stolen', note: '' });
    expect(shown).toBe(10);
    const op = (await db.outbox.orderBy('seq').toArray()).at(-1);
    expect(op.type).toBe('stockCount.create');
    expect(op.payload).toMatchObject({ countedUnits: 8, baselineUnits: 10, baselineCursor: 120, reason: 'lost_or_stolen' });
    expect(Object.keys(op.payload)).not.toContain('differenceUnits');
    expect(await level(db, 's40')).toBe(8);
  });

  it('a matching count is "Checked, correct": no reason is sent', async () => {
    const { businessId, db } = freshDb();
    await addDelivery(businessId, { ...base, product: shoe, lines: [{ sizeId: 's40', units: 4 }] });
    await recordCount(businessId, { ...base, product: shoe, sizeId: 's40', countedUnits: 4, reason: 'damaged' });
    const op = (await db.outbox.orderBy('seq').toArray()).at(-1);
    expect(op.payload.reason).toBeUndefined();
  });

  it('saves nothing when the stock changed and the count now differs without a reason', async () => {
    const { businessId, db } = freshDb();
    await addDelivery(businessId, { ...base, product: shoe, lines: [{ sizeId: 's40', units: 6 }] });
    const before = await db.outbox.count();
    await expect(recordCount(businessId, { ...base, product: shoe, sizeId: 's40', countedUnits: 4, reason: null })).rejects.toBeInstanceOf(CountChangedError);
    expect(await db.outbox.count()).toBe(before);
    expect(await db.stockCounts.count()).toBe(0);
  });

  it('a refused count no longer counts: the level is worked out again without it', async () => {
    const { businessId, db } = freshDb();
    await addDelivery(businessId, { ...base, product: shoe, lines: [{ sizeId: 's40', units: 6 }] });
    await recordCount(businessId, { ...base, product: shoe, sizeId: 's40', countedUnits: 2, reason: 'damaged' });
    expect(await level(db, 's40')).toBe(2);
    const op = (await db.outbox.orderBy('seq').toArray()).at(-1);
    await applyPushResult(db, op, { status: 'rejected', error: { code: 'FORBIDDEN', message: 'x' } });
    expect((await db.stockCounts.get(op.payload.countId)).syncState).toBe(SYNC_STATE.NOT_ACCEPTED);
    expect(await level(db, 's40')).toBe(6);
  });
});
