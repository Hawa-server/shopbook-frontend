// Saving a confirmed sale (FE7, Epic 3 AC18–AC19; api.md sale.create).
//
// A sale is a PERMANENT record: there is no function anywhere to change or delete one (AC23); mistakes are
// fixed with returns and exchanges (FE9). Everything is saved in ONE Dexie transaction, so it's all or
// nothing and works offline:
//   - the receipt number: this phone's code and its counter, read and increased inside the transaction, so
//     two quick sales can never share a number, and a number is never reused (even if the sale is refused);
//   - the sale itself (lines and payments inside it, with copies of each product's name, size and unit, as
//     the server keeps them), marked "Not sent yet";
//   - one `sale` stock movement per line, with the line's id as its id (api.md), so stock goes down at once
//     and the pulled copy later replaces this one;
//   - the stock levels worked out again, and the outbox operation;
//   - a customer added in the middle of the sale (AC15): its customer.upsert goes into the outbox just BEFORE
//     the sale, in the same transaction, so the server always has the customer before the sale names it.

import { getBusinessDb } from '../../db/businessDb.js';
import { NotRegisteredError, takeReceiptNumber } from '../../db/receiptCounter.js';
import { saveWithOperations } from '../../sync/outbox.js';
import { SYNC_STATE } from '../../sync/records.js';
import { STOCK_TABLES, levelKey, recomputeLevels } from '../../sync/stockLevels.js';

// Re-exported so the Sell screens can tell "not registered" apart from other failures.
export { NotRegisteredError };

// Saves a sale. `payload`: from sellRules.salePayload (items already have their itemId; payments their
// paymentId). `lines`: the worked-out lines (for the copies of names and units). `newCustomer`: { customerId,
// fields: { name, phone, language } } when the customer was added during this sale, else null. Returns
// { saleId, receiptNumber }.
export async function saveSale(businessId, { payload, lines, userId, newCustomer = null }) {
  const db = getBusinessDb(businessId);
  const saleId = crypto.randomUUID();
  // The operation keeps this same object: it's completed inside the transaction (receipt number) before
  // the outbox row is written.
  const opPayload = { saleId, receiptNumber: null, ...payload };
  let receipt = null;
  const ops = [];
  if (newCustomer) ops.push({ type: 'customer.upsert', payload: { customerId: newCustomer.customerId, baseVersion: null, fields: newCustomer.fields } });
  ops.push({ type: 'sale.create', payload: opPayload, ref: { table: 'sales', id: saleId } });
  await saveWithOperations(db, ops, {
    tables: [...STOCK_TABLES, 'sales', 'meta'],
    write: async () => {
      const taken = await takeReceiptNumber(db);
      receipt = taken.receiptNumber;
      opPayload.receiptNumber = receipt;

      const byId = new Map(lines.map((l) => [l.itemId, l]));
      await db.sales.add({
        id: saleId, receiptNumber: receipt, locationId: payload.locationId, deviceId: taken.deviceId,
        customerId: payload.customerId, priceType: payload.priceType,
        subtotalMinor: payload.subtotalMinor, paidMinor: payload.paidMinor, creditMinor: payload.creditMinor,
        flags: null, recordedBy: userId, recordedAt: payload.recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
        items: payload.items.map((item) => {
          const line = byId.get(item.itemId);
          return {
            id: item.itemId, productId: item.productId, sizeId: item.sizeId, productName: line.product.name,
            sizeLabel: line.size?.label ?? null, unit: line.product.unit, unitLabel: line.product.unitLabel ?? null,
            unitScale: line.scale, quantityUnits: item.quantityUnits, setPriceMinor: item.setPriceMinor,
            agreedPriceMinor: item.agreedPriceMinor, lineTotalMinor: item.lineTotalMinor, priceNote: item.priceNote ?? null,
          };
        }),
        payments: payload.payments.map((p) => ({ id: p.paymentId, method: p.method, amountMinor: p.amountMinor })),
      });
      for (const item of payload.items) {
        await db.stockMovements.add({
          id: item.itemId, locationId: payload.locationId, productId: item.productId, sizeId: item.sizeId,
          quantityUnits: -item.quantityUnits, type: 'sale', saleId, reason: null, note: null, flags: null,
          recordedAt: payload.recordedAt, receivedAt: null, recordedBy: userId, syncState: SYNC_STATE.PENDING,
        });
      }
      await recomputeLevels(db, payload.items.map((i) => levelKey(i.productId, i.sizeId)));
    },
  });
  return { saleId, receiptNumber: receipt };
}
