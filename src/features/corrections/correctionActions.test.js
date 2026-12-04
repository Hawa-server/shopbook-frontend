// Tests for saving a return (FE9 part A) against a fake IndexedDB: the correction, its stock movements and its
// operation together; a receipt number from the shared counter; a damaged item comes back and is removed; a
// refused return gives the stock back; the parts sent always add up.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getBusinessDb, setMeta } from '../../db/businessDb.js';
import { applyPushResult } from '../../sync/push.js';
import { SYNC_STATE } from '../../sync/records.js';
import { levelKey } from '../../sync/stockLevels.js';
import { saveExchange, saveReturn } from './correctionActions.js';
import { returnablesOf, settleExchange, settleReturn } from './correctionRules.js';

const line = (id, productId, q, price, extra = {}) => ({ id, productId, sizeId: null, productName: `P ${productId}`, unit: 'pair', unitScale: 1, quantityUnits: q, agreedPriceMinor: price, ...extra });
const sale = { id: 's1', customerId: 'c1', creditMinor: 0, paidMinor: 24000, items: [line('l1', 'p1', 2, 12000)] };

async function shop() {
  const businessId = crypto.randomUUID();
  const db = getBusinessDb(businessId);
  await setMeta(db, 'device', { deviceId: 'd1', deviceCode: 'K7M' });
  await setMeta(db, 'receiptCounter', 50);
  return { businessId, db };
}
const level = async (db) => (await db.stockLevels.get(levelKey('p1', null)))?.units ?? 0;

describe('saving a return', () => {
  it('saves the correction, its stock movement and its operation; stock goes back up; receipt from the shared counter', async () => {
    const { businessId, db } = await shop();
    const settlement = settleReturn({ valueMinor: 12000, debtLeftMinor: 0, paidLeftMinor: 24000, choice: 'cash', hasCustomer: true });
    const { correctionId, receiptNumber } = await saveReturn(businessId, { sale, items: [{ line: sale.items[0], quantityUnits: 1, priceMinor: 12000, condition: 'restock' }], settlement, reason: 'wrong_size', note: '', customerId: 'c1', locationId: 'loc', userId: 'u1' });
    expect(receiptNumber).toBe('K7M-0051');
    expect(await level(db)).toBe(1);
    const [op] = await db.outbox.toArray();
    expect(op.payload).toMatchObject({ correctionId, type: 'return', receiptNumber: 'K7M-0051', saleId: 's1', customerId: 'c1', reason: 'wrong_size', valueInMinor: 12000, debtReducedMinor: 0, refundMinor: 12000, refundMethod: 'cash', keptAsCreditMinor: 0, noRefundMinor: 0 });
    expect(op.payload.items[0]).toEqual({ itemId: op.payload.items[0].itemId, saleItemId: 'l1', quantityUnits: 1, priceMinor: 12000, condition: 'restock' });
    const p = op.payload;
    expect(p.debtReducedMinor + p.refundMinor + p.keptAsCreditMinor + p.noRefundMinor).toBe(p.valueInMinor);
    expect((await db.corrections.get(correctionId)).items[0]).toMatchObject({ direction: 'in', originalSaleItemId: 'l1', productName: 'P p1' });
  });

  it('a damaged item comes back and is removed in the same step: stock unchanged, the loss recorded', async () => {
    const { businessId, db } = await shop();
    const settlement = settleReturn({ valueMinor: 12000, debtLeftMinor: 0, paidLeftMinor: 24000, choice: 'none', hasCustomer: true });
    await saveReturn(businessId, { sale, items: [{ line: sale.items[0], quantityUnits: 1, priceMinor: 12000, condition: 'damaged' }], settlement, reason: 'faulty', note: 'Broken strap', customerId: 'c1', locationId: 'loc', userId: 'u1' });
    const moves = await db.stockMovements.toArray();
    expect(moves.map((m) => [m.type, m.quantityUnits, m.reason ?? null]).sort()).toEqual([['removal', -1, 'damaged'], ['return_in', 1, null]]);
    expect(await level(db)).toBe(0);
    const [op] = await db.outbox.toArray();
    expect(op.payload.items[0].removalId).toBe(moves.find((m) => m.type === 'removal').id);
    expect(op.payload).toMatchObject({ noRefundMinor: 12000, note: 'Broken strap' });
  });

  it('a refused return gives the stock back and stops counting', async () => {
    const { businessId, db } = await shop();
    const settlement = settleReturn({ valueMinor: 12000, debtLeftMinor: 0, paidLeftMinor: 24000, choice: 'cash', hasCustomer: true });
    const { correctionId } = await saveReturn(businessId, { sale, items: [{ line: sale.items[0], quantityUnits: 2, priceMinor: 6000, priceNote: 'Worn', condition: 'restock' }], settlement, reason: 'changed_mind', note: '', customerId: 'c1', locationId: 'loc', userId: 'u1' });
    expect(await level(db)).toBe(2);
    const [op] = await db.outbox.toArray();
    await applyPushResult(db, op, { status: 'rejected', error: { code: 'CORRECTION_TOTALS_MISMATCH', message: 'x' } });
    expect((await db.corrections.get(correctionId)).syncState).toBe(SYNC_STATE.NOT_ACCEPTED);
    expect(await level(db)).toBe(0);
    expect((await db.needsAttention.toArray())[0]).toMatchObject({ code: 'CORRECTION_TOTALS_MISMATCH', appProblem: true });
  });
});

// FE9 part B. Done when: "an exchange of size 40 for 41 updates both stock lines".
describe('saving an exchange', () => {
  const sized = { id: 's2', customerId: 'c1', creditMinor: 0, paidMinor: 12000, priceType: 'retail', recordedAt: '2026-11-20T10:00:00.000Z',
    items: [line('l40', 'p1', 1, 12000, { sizeId: 'z40', sizeLabel: '40' })] };
  const product = { id: 'p1', name: 'P p1', unit: 'pair', unitScale: 1, version: 4 };
  const size41 = { id: 'z41', label: '41', version: 2 };
  const out41 = (price = 12000, extra = {}) => ({ itemId: crypto.randomUUID(), productId: 'p1', sizeId: 'z41', product, size: size41, scale: 1, quantityUnits: 1, setPriceMinor: 12000, agreedPriceMinor: price, lineTotalMinor: price, needsNote: price !== 12000, priceNote: '', ...extra });
  const editOps = { products: new Map(), sizes: new Map() };
  const sizeLevel = async (db, sizeId) => (await db.stockLevels.get(levelKey('p1', sizeId)))?.units ?? 0;

  it('size 40 for 41 at the same price: 40 goes up, 41 goes down, everything 0, priced like a sale line', async () => {
    const { businessId, db } = await shop();
    const outLine = out41();
    const settlement = settleExchange({ valueInMinor: 12000, valueOutMinor: 12000, debtLeftMinor: 0, paidLeftMinor: 12000, hasCustomer: true });
    const { correctionId, receiptNumber } = await saveExchange(businessId, { sale: sized, items: [{ line: sized.items[0], quantityUnits: 1, priceMinor: 12000, condition: 'restock' }], outLines: [outLine], editOps, settlement, reason: 'wrong_size', note: '', customerId: 'c1', locationId: 'loc', userId: 'u1' });
    expect(receiptNumber).toBe('K7M-0051');
    expect(await sizeLevel(db, 'z40')).toBe(1);
    expect(await sizeLevel(db, 'z41')).toBe(-1);
    const moves = await db.stockMovements.toArray();
    expect(moves.map((m) => [m.type, m.sizeId, m.quantityUnits]).sort()).toEqual([['exchange_in', 'z40', 1], ['exchange_out', 'z41', -1]]);
    const [op] = await db.outbox.toArray();
    expect(op.payload).toMatchObject({ type: 'exchange', valueInMinor: 12000, valueOutMinor: 12000, extraPaidMinor: 0, extraPaidMethod: null, extraCreditMinor: 0, debtReducedMinor: 0, refundMinor: 0, keptAsCreditMinor: 0, noRefundMinor: 0 });
    expect(op.payload.outItems).toEqual([{ itemId: outLine.itemId, productId: 'p1', sizeId: 'z41', quantityUnits: 1, productVersion: 4, sizeVersion: 2, setPriceMinor: 12000, agreedPriceMinor: 12000, lineTotalMinor: 12000 }]);
    const row = await db.corrections.get(correctionId);
    expect(row.items.map((i) => [i.direction, i.sizeLabel])).toEqual([['in', '40'], ['out', '41']]);
    expect(row.items[1]).toMatchObject({ priceMinor: 12000, lineValueMinor: 12000, productVersion: 4, setPriceMinor: 12000 });
  });

  it('dearer, part on credit: the extra fields add up; a changed price sends its note; an unsent edit names its opId', async () => {
    const { businessId, db } = await shop();
    const outLine = out41(15000, { priceNote: 'Better leather ' });
    const settlement = settleExchange({ valueInMinor: 12000, valueOutMinor: 15000, debtLeftMinor: 0, paidLeftMinor: 12000, hasCustomer: true, payChoice: 'part', partPaidMinor: 1000, partMethod: 'cash' });
    await saveExchange(businessId, { sale: sized, items: [{ line: sized.items[0], quantityUnits: 1, priceMinor: 12000, condition: 'restock' }], outLines: [outLine], editOps: { products: new Map([['p1', 'op-7']]), sizes: new Map() }, settlement, reason: 'wrong_size', note: '', customerId: 'c1', locationId: 'loc', userId: 'u1' });
    const [op] = await db.outbox.toArray();
    expect(op.payload).toMatchObject({ extraPaidMinor: 1000, extraPaidMethod: 'cash', extraCreditMinor: 2000 });
    expect(op.payload.outItems[0]).toMatchObject({ productEditOpId: 'op-7', sizeVersion: 2, priceNote: 'Better leather' });
    expect(op.payload.outItems[0].productVersion).toBeUndefined();
  });

  it('goods that went out in an exchange can come back later, sent as exchangeItemId', async () => {
    const { businessId, db } = await shop();
    const exchange = { id: 'x1', receiptNumber: 'K7M-0040', originalSaleId: 's2', type: 'exchange', recordedAt: '2026-11-21T10:00:00.000Z',
      items: [{ id: 'o41', direction: 'out', productId: 'p1', sizeId: 'z41', productName: 'P p1', sizeLabel: '41', unit: 'pair', unitScale: 1, quantityUnits: 1, priceMinor: 12000 }] };
    const back = returnablesOf(sized, [exchange]).find((r) => r.id === 'o41');
    const settlement = settleReturn({ valueMinor: 12000, debtLeftMinor: 0, paidLeftMinor: 12000, choice: 'cash', hasCustomer: true });
    const { correctionId } = await saveReturn(businessId, { sale: sized, items: [{ line: back, quantityUnits: 1, priceMinor: 12000, condition: 'restock' }], settlement, reason: 'changed_mind', note: '', customerId: 'c1', locationId: 'loc', userId: 'u1' });
    const [op] = await db.outbox.toArray();
    expect(op.payload.items[0]).toEqual({ itemId: op.payload.items[0].itemId, exchangeItemId: 'o41', quantityUnits: 1, priceMinor: 12000, condition: 'restock' });
    expect((await db.corrections.get(correctionId)).items[0]).toMatchObject({ originalSaleItemId: null, originalCorrectionItemId: 'o41' });
    expect(await sizeLevel(db, 'z41')).toBe(1);
  });

  it('a refused exchange gives both stock lines back', async () => {
    const { businessId, db } = await shop();
    const settlement = settleExchange({ valueInMinor: 12000, valueOutMinor: 12000, debtLeftMinor: 0, paidLeftMinor: 12000, hasCustomer: true });
    await saveExchange(businessId, { sale: sized, items: [{ line: sized.items[0], quantityUnits: 1, priceMinor: 12000, condition: 'restock' }], outLines: [out41()], editOps, settlement, reason: 'wrong_size', note: '', customerId: 'c1', locationId: 'loc', userId: 'u1' });
    const [op] = await db.outbox.toArray();
    await applyPushResult(db, op, { status: 'rejected', error: { code: 'FORBIDDEN', message: 'x' } });
    expect([await sizeLevel(db, 'z40'), await sizeLevel(db, 'z41')]).toEqual([0, 0]);
  });
});
