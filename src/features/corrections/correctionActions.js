// Saving a return or an exchange (FE9; api.md correction.create, type "return" or "exchange").
//
// A correction is a PERMANENT record: never edited or deleted, and there is no reversal of a correction
// (api.md: a mistaken return is fixed with a new sale). The original sale never changes; it shows the
// correction beneath it. Everything is saved in ONE Dexie transaction, so it works offline and is all or
// nothing:
//   - the receipt number (the phone's shared counter, db/receiptCounter.js);
//   - the correction, its items inside (with copies of each line's product name, size and unit, as the
//     server keeps them), marked "Not sent yet";
//   - a `return_in` stock movement per item coming back (`exchange_in` in an exchange; its id = the item's
//     id), and for a DAMAGED item a `removal` (reason damaged, id = its removalId) in the same step, so stock
//     stays right and the loss shows (Decision 3-9);
//   - in an exchange, an `exchange_out` movement per item going out (negative; its id = the item's id), so
//     both stock lines change at once (size 40 back up, size 41 down);
//   - the stock levels worked out again, and the outbox operation.
// An item coming back is a sale line (sent as saleItemId) or an item that went out in an earlier exchange of
// the same sale (sent as exchangeItemId); correctionRules.returnablesOf marks which with `from`.

import { getBusinessDb } from '../../db/businessDb.js';
import { takeReceiptNumber } from '../../db/receiptCounter.js';
import { saveWithOperations } from '../../sync/outbox.js';
import { SYNC_STATE } from '../../sync/records.js';
import { STOCK_TABLES, levelKey, recomputeLevels } from '../../sync/stockLevels.js';
import { lineTotal } from '../../lib/saleRule.js';
import { priceRef } from '../sell/sellRules.js';

export { NotRegisteredError } from '../../db/receiptCounter.js';

// A return: `sale`: the original sale (with its lines); `items`: [{ line (from returnablesOf, or a sale
// line), quantityUnits, priceMinor, priceNote, condition: 'restock' | 'damaged' }]; `settlement`: from
// correctionRules.settleReturn; `reason`, `note`; `customerId`: the sale's own customer (or null).
// Returns { correctionId, receiptNumber }.
export const saveReturn = (businessId, args) => saveCorrection(businessId, { ...args, type: 'return' });

// An exchange: as a return, plus `outLines` (worked out by sellRules.saleLines at the original sale's price
// type, each with its itemId), `editOps` (for the price version each names) and `settlement` from
// correctionRules.settleExchange (the return parts and the extra paid / on credit).
export const saveExchange = (businessId, args) => saveCorrection(businessId, { ...args, type: 'exchange' });

async function saveCorrection(businessId, { type, sale, items, outLines = [], editOps, settlement, reason, note, customerId, locationId, userId }) {
  const db = getBusinessDb(businessId);
  const isExchange = type === 'exchange';
  const correctionId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const withIds = items.map((i) => ({
    ...i, itemId: crypto.randomUUID(), removalId: i.condition === 'damaged' ? crypto.randomUUID() : null,
    lineValueMinor: lineTotal(i.quantityUnits, i.priceMinor, i.line.unitScale ?? 1).lineTotalMinor,
  }));
  const valueInMinor = withIds.reduce((sum, i) => sum + i.lineValueMinor, 0);
  const valueOutMinor = outLines.reduce((sum, l) => sum + l.lineTotalMinor, 0);
  // The operation keeps this same object; the receipt number is filled in inside the transaction.
  const payload = {
    correctionId, type, receiptNumber: null, locationId, saleId: sale.id, customerId: customerId ?? null, reason,
    items: withIds.map((i) => {
      const source = i.line.from === 'exchange' ? { exchangeItemId: i.line.id } : { saleItemId: i.line.id };
      const item = { itemId: i.itemId, ...source, quantityUnits: i.quantityUnits, priceMinor: i.priceMinor, condition: i.condition };
      if (i.priceNote) item.priceNote = i.priceNote;
      if (i.removalId) item.removalId = i.removalId;
      return item;
    }),
    valueInMinor, debtReducedMinor: settlement.debtReducedMinor, refundMinor: settlement.refundMinor,
    keptAsCreditMinor: settlement.keptAsCreditMinor, noRefundMinor: settlement.noRefundMinor, recordedAt,
  };
  if (note) payload.note = note;
  if (settlement.refundMinor > 0) payload.refundMethod = settlement.refundMethod;
  if (isExchange) {
    // Items going out, priced exactly like a sale's lines (api.md sale.create), at the original sale's price type.
    payload.outItems = outLines.map((l) => {
      const item = {
        itemId: l.itemId, productId: l.productId, sizeId: l.sizeId ?? null, quantityUnits: l.quantityUnits,
        ...priceRef(l.product, l.size, editOps), setPriceMinor: l.setPriceMinor, agreedPriceMinor: l.agreedPriceMinor, lineTotalMinor: l.lineTotalMinor,
      };
      if (l.needsNote) item.priceNote = l.priceNote.trim();
      return item;
    });
    payload.valueOutMinor = valueOutMinor;
    payload.extraPaidMinor = settlement.extraPaidMinor;
    payload.extraPaidMethod = settlement.extraPaidMinor > 0 ? settlement.extraPaidMethod : null;
    payload.extraCreditMinor = settlement.extraCreditMinor;
  }
  let receiptNumber = null;

  await saveWithOperations(db, [{ type: 'correction.create', payload, ref: { table: 'corrections', id: correctionId } }], {
    tables: [...STOCK_TABLES, 'corrections', 'meta'],
    write: async () => {
      const taken = await takeReceiptNumber(db);
      receiptNumber = taken.receiptNumber;
      payload.receiptNumber = receiptNumber;
      await db.corrections.add({
        id: correctionId, receiptNumber, type, locationId, deviceId: taken.deviceId, originalSaleId: sale.id,
        customerId: customerId ?? null, reason, note: note || null, valueInMinor, valueOutMinor,
        debtReducedMinor: settlement.debtReducedMinor, refundMinor: settlement.refundMinor, refundMethod: settlement.refundMethod ?? null,
        keptAsCreditMinor: settlement.keptAsCreditMinor, noRefundMinor: settlement.noRefundMinor,
        extraPaidMinor: payload.extraPaidMinor ?? 0, extraPaidMethod: payload.extraPaidMethod ?? null, extraCreditMinor: payload.extraCreditMinor ?? 0, flags: null,
        recordedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
        items: withIds.map((i) => ({
          id: i.itemId, direction: 'in',
          originalSaleItemId: i.line.from === 'exchange' ? null : i.line.id, originalCorrectionItemId: i.line.from === 'exchange' ? i.line.id : null, productId: i.line.productId, sizeId: i.line.sizeId ?? null,
          productName: i.line.productName, sizeLabel: i.line.sizeLabel ?? null, unit: i.line.unit, unitLabel: i.line.unitLabel ?? null, unitScale: i.line.unitScale ?? 1,
          quantityUnits: i.quantityUnits, priceMinor: i.priceMinor, lineValueMinor: i.lineValueMinor, priceNote: i.priceNote || null, condition: i.condition,
          productVersion: null, sizeVersion: null, setPriceMinor: null,
        })).concat(outLines.map((l) => ({
          id: l.itemId, direction: 'out', originalSaleItemId: null, originalCorrectionItemId: null, productId: l.productId, sizeId: l.sizeId ?? null,
          productName: l.product.name, sizeLabel: l.size?.label ?? null, unit: l.product.unit, unitLabel: l.product.unitLabel ?? null, unitScale: l.scale,
          quantityUnits: l.quantityUnits, priceMinor: l.agreedPriceMinor, lineValueMinor: l.lineTotalMinor, priceNote: l.needsNote ? l.priceNote.trim() : null, condition: null,
          productVersion: l.product.version ?? null, sizeVersion: l.size?.version ?? null, setPriceMinor: l.setPriceMinor,
        }))),
      });
      for (const i of withIds) {
        const base = { locationId, productId: i.line.productId, sizeId: i.line.sizeId ?? null, correctionId, flags: null, note: null, recordedAt, receivedAt: null, recordedBy: userId, syncState: SYNC_STATE.PENDING };
        await db.stockMovements.add({ ...base, id: i.itemId, type: isExchange ? 'exchange_in' : 'return_in', reason: null, quantityUnits: i.quantityUnits });
        if (i.removalId) await db.stockMovements.add({ ...base, id: i.removalId, type: 'removal', reason: 'damaged', quantityUnits: -i.quantityUnits });
      }
      for (const l of outLines) {
        await db.stockMovements.add({
          id: l.itemId, locationId, productId: l.productId, sizeId: l.sizeId ?? null, correctionId, type: 'exchange_out', reason: null,
          quantityUnits: -l.quantityUnits, flags: null, note: null, recordedAt, receivedAt: null, recordedBy: userId, syncState: SYNC_STATE.PENDING,
        });
      }
      await recomputeLevels(db, [
        ...withIds.map((i) => levelKey(i.line.productId, i.line.sizeId ?? null)),
        ...outLines.map((l) => levelKey(l.productId, l.sizeId ?? null)),
      ]);
    },
  });
  return { correctionId, receiptNumber };
}
