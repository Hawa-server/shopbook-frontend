// Tests for saving a sale (FE7 part A) against a fake IndexedDB: everything in one go; two quick sales never
// share a receipt number; stock goes down at once; a refused sale's stock comes back; an unregistered phone
// saves nothing.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getBusinessDb, setMeta } from '../../db/businessDb.js';
import { applyPushResult } from '../../sync/push.js';
import { SYNC_STATE } from '../../sync/records.js';
import { levelKey } from '../../sync/stockLevels.js';
import { addDelivery } from '../stock/stockActions.js';
import { NotRegisteredError, saveSale } from './saleActions.js';
import { editOpsFrom, saleLines, salePayload } from './sellRules.js';

const shoe = { id: 'p1', name: 'Black sandal', unit: 'pair', unitScale: 1, retailMinor: 12000, wholesaleMinor: null, version: 3 };
const find = { product: () => shoe, size: () => null };

// A fresh business database with a registered phone (code K7M) and 5 pairs in stock.
async function shop() {
  const businessId = crypto.randomUUID();
  const db = getBusinessDb(businessId);
  await setMeta(db, 'device', { deviceId: 'd1', deviceCode: 'K7M' });
  await addDelivery(businessId, { product: shoe, lines: [{ sizeId: null, units: 5 }], locationId: 'l1', userId: 'u1' });
  return { businessId, db };
}
// Builds what the Sell screen builds for one line of `qty` pairs paid in cash.
function oneSale(qty) {
  const lines = saleLines([{ key: 'p1:', productId: 'p1', sizeId: null, quantityUnits: qty, agreedPriceMinor: null, itemId: crypto.randomUUID() }], 'retail', find);
  const total = lines[0].lineTotalMinor;
  const payload = salePayload({ lines, payments: [{ paymentId: crypto.randomUUID(), method: 'cash', amountMinor: total }], priceType: 'retail', locationId: 'l1', editOps: editOpsFrom([]), recordedAt: new Date().toISOString() });
  return { payload, lines };
}
const level = async (db) => (await db.stockLevels.get(levelKey('p1', null))).units;

describe('saving a sale', () => {
  it('saves the sale, its stock movement and its operation together; stock goes down at once', async () => {
    const { businessId, db } = await shop();
    const { saleId, receiptNumber } = await saveSale(businessId, { ...oneSale(2), userId: 'u1' });
    expect(receiptNumber).toBe('K7M-0001');
    const sale = await db.sales.get(saleId);
    expect(sale).toMatchObject({ receiptNumber: 'K7M-0001', subtotalMinor: 24000, syncState: SYNC_STATE.PENDING });
    expect(sale.items[0]).toMatchObject({ productName: 'Black sandal', quantityUnits: 2 });
    const movement = await db.stockMovements.get(sale.items[0].id);
    expect(movement).toMatchObject({ type: 'sale', quantityUnits: -2, saleId });
    expect(await level(db)).toBe(3);
    const op = (await db.outbox.orderBy('seq').toArray()).at(-1);
    expect(op).toMatchObject({ type: 'sale.create', payload: { saleId, receiptNumber: 'K7M-0001', paidMinor: 24000 } });
  });

  it('two sales saved at the same moment get different receipt numbers', async () => {
    const { businessId } = await shop();
    const [a, b] = await Promise.all([saveSale(businessId, { ...oneSale(1), userId: 'u1' }), saveSale(businessId, { ...oneSale(1), userId: 'u1' })]);
    expect(new Set([a.receiptNumber, b.receiptNumber])).toEqual(new Set(['K7M-0001', 'K7M-0002']));
  });

  it('a sale the server saves marks its stock movement sent; a refused one gives the stock back', async () => {
    const { businessId, db } = await shop();
    const first = await saveSale(businessId, { ...oneSale(1), userId: 'u1' });
    const second = await saveSale(businessId, { ...oneSale(2), userId: 'u1' });
    const ops = (await db.outbox.orderBy('seq').toArray()).filter((o) => o.type === 'sale.create');
    await applyPushResult(db, ops[0], { status: 'saved', result: { saleId: first.saleId } });
    await applyPushResult(db, ops[1], { status: 'rejected', error: { code: 'SALE_TOTALS_MISMATCH', message: 'x' } });
    const firstItem = (await db.sales.get(first.saleId)).items[0].id;
    const secondItem = (await db.sales.get(second.saleId)).items[0].id;
    expect((await db.stockMovements.get(firstItem)).syncState).toBe(SYNC_STATE.SENT);
    expect((await db.stockMovements.get(secondItem)).syncState).toBe(SYNC_STATE.NOT_ACCEPTED);
    expect((await db.sales.get(second.saleId)).syncState).toBe(SYNC_STATE.NOT_ACCEPTED);
    expect(await level(db)).toBe(4); // 5 − 1; the refused 2 count no more
  });

  it('an unregistered phone saves nothing and uses no receipt number', async () => {
    const { businessId, db } = await shop();
    await db.meta.delete('device');
    const before = await db.outbox.count();
    await expect(saveSale(businessId, { ...oneSale(1), userId: 'u1' })).rejects.toBeInstanceOf(NotRegisteredError);
    expect(await db.outbox.count()).toBe(before);
    expect(await db.sales.count()).toBe(0);
    expect(await level(db)).toBe(5);
  });

  it('a customer added during the sale is sent just before the sale, in the same save; the sale names them', async () => {
    const { businessId, db } = await shop();
    const { payload, lines } = oneSale(1);
    const credit = { ...payload, customerId: 'c-new', payments: [], paidMinor: 0, creditMinor: payload.subtotalMinor };
    await saveSale(businessId, { payload: credit, lines, userId: 'u1', newCustomer: { customerId: 'c-new', fields: { name: 'Esi', phone: null, language: 'en' } } });
    const ops = (await db.outbox.orderBy('seq').toArray()).slice(-2);
    expect(ops.map((o) => o.type)).toEqual(['customer.upsert', 'sale.create']);
    expect(ops[0].payload).toEqual({ customerId: 'c-new', baseVersion: null, fields: { name: 'Esi', phone: null, language: 'en' } });
    expect(ops[1].payload).toMatchObject({ customerId: 'c-new', creditMinor: 12000, paidMinor: 0 });
  });
});
