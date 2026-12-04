// Push: sending the outbox to the server (api.md "POST /api/sync/push").
//
// Up to 200 operations, oldest first. The server answers ONE result per operation:
//   saved / duplicate → the server has it: store the result on the local record and remove the operation
//                       from the outbox, in one local transaction ("duplicate" = a retry whose first answer
//                       was lost; nothing was applied twice);
//   rejected          → refused for good: move it to "Needs attention" (marked "Not accepted") and mark its
//                       local record so it never counts as saved; never dropped silently.
// If the whole request fails (no network, timeout, 5xx…), NOTHING is changed: every operation stays in the
// outbox with its opId and is sent again later.

import { SYNC_STATE } from './records.js';
import { STOCK_TABLES, levelKey, recomputeLevels } from './stockLevels.js';

export const PUSH_BATCH = 200;

// Refusals api.md calls an APP bug (the phone sent something it should never send): shown as "App problem:
// tell the developer" so the person doesn't try to fix it themselves.
const APP_BUG_CODES = ['OP_ID_CONFLICT', 'ID_TAKEN', 'SALE_TOTALS_MISMATCH', 'CORRECTION_TOTALS_MISMATCH', 'PRICE_VERSION_MISMATCH', 'RECEIPT_NUMBER_TAKEN', 'RECEIPT_NUMBER_INVALID', 'PAYMENT_METHOD_UNKNOWN'];

// Keeps the server's warnings for a saved product or size (shown on its page until seen), or clears old ones.
async function keepWarnings(db, id, entity, warnings) {
  if (warnings?.length) await db.syncWarnings.put({ id, entity, warnings, at: new Date().toISOString() });
  else await db.syncWarnings.delete(id);
}

// For each operation type: how a "saved"/"duplicate" result updates the phone's own copy, so the screen
// shows what the server now holds without waiting for the next pull (and nothing vanishes if that pull fails).
const APPLY_SAVED = {
  // settings.update → the server's settings now include these changes, at the returned version.
  'settings.update': async (db, op, result) => {
    const current = (await db.settings.get('business')) ?? { key: 'business' };
    await db.settings.put({ ...current, ...op.payload.changes, version: result?.version ?? current.version, key: 'business' });
  },
  // product.upsert → the product now has these fields, at the returned version (the pull brings the full row).
  'product.upsert': async (db, op, result) => {
    const { productId, fields } = op.payload;
    const current = (await db.products.get(productId)) ?? { id: productId, isHidden: false, lowStockWarnings: true, lowStockLevelUnits: null, unitLabel: null, wholesaleMinor: null };
    const next = { ...current, ...fields, id: productId, version: result?.version ?? current.version };
    if (fields.unit) next.unitScale = fields.unit === 'yard' ? 2 : 1;
    await db.products.put(next);
    await keepWarnings(db, productId, 'product', result?.warnings);
  },
  // customer.upsert → the customer now has these fields at the returned version (a new one owes nothing yet;
  // the pull brings the server's full row: E.164 phone, limit, balance). The server's warnings (another
  // customer has this phone number) are kept to show on the customer's page.
  'customer.upsert': async (db, op, result) => {
    const { customerId, fields, baseVersion } = op.payload;
    const current = (await db.customers.get(customerId)) ?? { id: customerId, phone: null, isHidden: false, balanceMinor: 0, creditLimitMinor: null };
    const { phone, ...rest } = fields;
    const next = { ...current, ...rest, id: customerId, version: result?.version ?? current.version };
    if ('phone' in fields) next.typedPhone = phone; // typed text until the pull brings the server's E.164
    if (baseVersion == null && current.oldestUnpaidAt === undefined) next.oldestUnpaidAt = null;
    await db.customers.put(next);
    await keepWarnings(db, customerId, 'customer', result?.warnings);
  },
  // repayment.create → the customer's balance as the server now knows it, and the repayment's flags (e.g.
  // overpaid: "More than was owed: the customer is in credit").
  'repayment.create': async (db, op, result) => {
    if (result?.balanceMinor != null) await db.customers.update(op.payload.customerId, { balanceMinor: result.balanceMinor });
    if (result?.flags) await db.repayments.update(op.payload.repaymentId, { flags: result.flags });
  },
  // debt brought forward and write-off → the customer's balance as the server now knows it.
  'openingDebt.create': async (db, op, result) => {
    if (result?.balanceMinor != null) await db.customers.update(op.payload.customerId, { balanceMinor: result.balanceMinor });
  },
  'debtWriteOff.create': async (db, op, result) => {
    if (result?.balanceMinor != null) await db.customers.update(op.payload.customerId, { balanceMinor: result.balanceMinor });
  },
  // expenseCategory.upsert → the category now has these fields at the returned version; a warning that
  // another category has the same name (two phones added it offline) is kept to show on the categories screen.
  'expenseCategory.upsert': async (db, op, result) => {
    const { categoryId, fields } = op.payload;
    const current = (await db.expenseCategories.get(categoryId)) ?? { id: categoryId, isActive: true };
    await db.expenseCategories.put({ ...current, ...fields, id: categoryId, version: result?.version ?? current.version });
    await keepWarnings(db, categoryId, 'expenseCategory', result?.warnings);
  },
  // expense.create → the business day it counts on, as the server decided it, and its flags.
  'expense.create': async (db, op, result) => {
    const changes = {};
    if (result?.businessDate) changes.businessDate = result.businessDate;
    if (result?.flags) changes.flags = result.flags;
    if (Object.keys(changes).length) await db.expenses.update(op.payload.expenseId, changes);
  },
  // dayClose.create → the close's number for its day, the close it really replaced (the one in effect when it
  // arrived) and its flags (closedTwice: two phones closed the same day).
  'dayClose.create': async (db, op, result) => {
    const changes = {};
    if (result?.closeNumber != null) changes.closeNumber = result.closeNumber;
    if (result && 'replacesDayCloseId' in result) changes.replacesDayCloseId = result.replacesDayCloseId;
    if (result?.flags) changes.flags = result.flags;
    if (Object.keys(changes).length) await db.dayCloses.update(op.payload.dayCloseId, changes);
  },
  // size.upsert → the same for a size.
  'size.upsert': async (db, op, result) => {
    const { sizeId, productId, fields } = op.payload;
    const current = (await db.sizes.get(sizeId)) ?? { id: sizeId, productId, isActive: true, retailMinor: null, wholesaleMinor: null };
    await db.sizes.put({ ...current, ...fields, id: sizeId, productId, version: result?.version ?? current.version });
    await keepWarnings(db, sizeId, 'size', result?.warnings);
  },
};

// Tables a push result may touch (all included in each result's transaction).
const RESULT_TABLES = ['outbox', 'needsAttention', 'settings', 'products', 'sizes', 'syncWarnings', 'sales', 'customers', 'repayments', 'openingDebts', 'debtWriteOffs', 'reminders', 'corrections', 'expenseCategories', 'expenses', 'dayCloses', ...STOCK_TABLES];

// The stock movements a record made on this phone (ids), so they follow the record's own state: a sale's
// (one per line, id = the line's id); a correction's (one per item coming back, its damaged removal, and
// one per item going out in an exchange).
function movementIdsOf(op) {
  if (op.type === 'sale.create') return op.payload.items.map((i) => i.itemId);
  if (op.type === 'correction.create') {
    return [...op.payload.items.flatMap((i) => [i.itemId, i.removalId].filter(Boolean)), ...(op.payload.outItems ?? []).map((i) => i.itemId)];
  }
  return [];
}

// Applies one per-operation result in ONE local transaction.
export async function applyPushResult(db, op, result) {
  const tables = new Set(RESULT_TABLES);
  if (op.ref?.table) tables.add(op.ref.table);
  await db.transaction('rw', [...tables].map((t) => db.table(t)), async () => {
    if (result.status === 'saved' || result.status === 'duplicate') {
      await APPLY_SAVED[op.type]?.(db, op, result.result);
      if (op.ref) await db.table(op.ref.table).update(op.ref.id, { syncState: SYNC_STATE.SENT });
      for (const id of movementIdsOf(op)) await db.stockMovements.update(id, { syncState: SYNC_STATE.SENT });
    } else {
      await db.needsAttention.put({
        opId: op.opId,
        type: op.type,
        payload: op.payload,
        ref: op.ref ?? null,
        createdAt: op.createdAt,
        code: result.error?.code ?? 'UNKNOWN',
        message: result.error?.message ?? null,
        fields: result.error?.fields ?? null,
        appProblem: APP_BUG_CODES.includes(result.error?.code), // "App problem: tell the developer"
        state: SYNC_STATE.NOT_ACCEPTED,
        rejectedAt: new Date().toISOString(),
        seenAt: null,
      });
      if (op.ref) await db.table(op.ref.table).update(op.ref.id, { syncState: SYNC_STATE.NOT_ACCEPTED });
      // A refused stock record (movement or count) no longer counts: its size's stock is worked out again without it.
      if (op.type === 'stock.create' || op.type === 'stockCount.create') await recomputeLevels(db, [levelKey(op.payload.productId, op.payload.sizeId)]);
      // A refused sale: its stock movements stop counting too, so the stock goes back up (the goods' record is
      // in "Needs attention" for the person to sort out).
      const movementIds = movementIdsOf(op);
      if (movementIds.length) {
        const keys = [];
        for (const id of movementIds) {
          const m = await db.stockMovements.get(id);
          if (!m) continue;
          keys.push(levelKey(m.productId, m.sizeId));
          await db.stockMovements.update(id, { syncState: SYNC_STATE.NOT_ACCEPTED });
        }
        await recomputeLevels(db, keys);
      }
    }
    await db.outbox.delete(op.seq);
  });
}

// Sends one batch. Returns { kind: 'ok', sent, rejected, more } or { kind: 'failed', result }.
// `request` is the shared API helper (or a fake in tests); `device` = { deviceId, privateKey }.
export async function pushOnce(db, { businessId, device, request }) {
  const ops = await db.outbox.orderBy('seq').limit(PUSH_BATCH).toArray();
  if (ops.length === 0) return { kind: 'ok', sent: 0, rejected: 0, more: false };

  const result = await request('/api/sync/push', {
    method: 'POST',
    businessId,
    device,
    body: {
      deviceId: device.deviceId,
      operations: ops.map((op) => ({ opId: op.opId, type: op.type, recordedOnline: op.recordedOnline, payload: op.payload })),
    },
  });

  if (result.kind !== 'ok') {
    // Keep every operation; note the attempt so the status screen can show it.
    const note = result.code ?? (result.kind === 'network' ? result.reason : `HTTP_${result.status}`);
    await db.outbox.where('seq').anyOf(ops.map((o) => o.seq)).modify((op) => {
      op.attempts = (op.attempts ?? 0) + 1;
      op.lastError = note;
    });
    return { kind: 'failed', result };
  }

  // Match results to operations by opId (they come in the same order). An operation without a result
  // stays in the outbox and is simply sent again next time.
  const byOpId = new Map((result.data?.results ?? []).map((r) => [r.opId, r]));
  let sent = 0;
  let rejected = 0;
  for (const op of ops) {
    const r = byOpId.get(op.opId);
    if (!r || !['saved', 'duplicate', 'rejected'].includes(r.status)) continue;
    await applyPushResult(db, op, r);
    if (r.status === 'rejected') rejected += 1;
    else sent += 1;
  }
  return { kind: 'ok', sent, rejected, more: ops.length === PUSH_BATCH };
}
