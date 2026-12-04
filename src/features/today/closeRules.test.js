// Tests for closing the day (FE11 part B): which days can be closed, the change started with from the last
// close, the lines and their differences, the checks before confirming, the payload lines, and "Arrived after
// closing" (records that reached the server after the close, and whether they explain the difference).
import { describe, expect, it } from 'vitest';
import { arrivedAfterClose, canCloseDay, closeLines, closeProblems, lastStartingCash, payloadLines } from './closeRules.js';

describe('which day, and the change started with', () => {
  it('today or up to 7 days back, never the future', () => {
    expect(canCloseDay('2026-12-01', '2026-12-01')).toBe(true);
    expect(canCloseDay('2026-11-24', '2026-12-01')).toBe(true);
    expect(canCloseDay('2026-11-23', '2026-12-01')).toBe(false);
    expect(canCloseDay('2026-12-02', '2026-12-01')).toBe(false);
  });
  it('offers the latest close\'s change started with (any day)', () => {
    expect(lastStartingCash([{ recordedAt: '2026-11-29T18:00:00Z', startingCashMinor: 1000 }, { recordedAt: '2026-11-30T18:00:00Z', startingCashMinor: 2000 }])).toBe(2000);
    expect(lastStartingCash([])).toBeNull();
  });
});

describe('the lines and the checks', () => {
  const methods = [{ method: 'cash', expectedMinor: 15500 }, { method: 'mobile_money', expectedMinor: 9000 }];
  it('differences are counted − expected', () => {
    expect(closeLines(methods, { cash: 15000, mobile_money: 9000 }).map((l) => l.differenceMinor)).toEqual([-500, 0]);
  });
  it('every method must be counted; a difference needs a reason; "Other" needs a note; closing again needs a reason', () => {
    const lines = closeLines(methods, { cash: 15000, mobile_money: null });
    expect(closeProblems({ lines })).toEqual({ 'counted:mobile_money': 'close.error.counted', 'reason:cash': 'close.error.reason' });
    const all = closeLines(methods, { cash: 15000, mobile_money: 9000 });
    expect(closeProblems({ lines: all, reasons: { cash: 'other' } })).toEqual({ 'note:cash': 'close.error.note' });
    expect(closeProblems({ lines: all, reasons: { cash: 'wrong_change' }, closingAgain: true })).toEqual({ replaceReason: 'close.error.replaceReason' });
    expect(closeProblems({ lines: all, reasons: { cash: 'wrong_change' }, closingAgain: true, replaceReason: 'Counted again' })).toEqual({});
  });
  it('the payload has a reason and note only where counted ≠ expected, and a note only for "Other"', () => {
    const lines = closeLines(methods, { cash: 15000, mobile_money: 9000 });
    expect(payloadLines(lines, { cash: 'wrong_change', mobile_money: 'unknown' }, { cash: 'x' })).toEqual([
      { method: 'cash', expectedMinor: 15500, countedMinor: 15000, differenceReason: 'wrong_change', differenceNote: null },
      { method: 'mobile_money', expectedMinor: 9000, countedMinor: 9000 },
    ]);
    expect(payloadLines(lines, { cash: 'other' }, { cash: ' Gave GH₵ 5 to the porter ' })[0].differenceNote).toBe('Gave GH₵ 5 to the porter');
  });
});

describe('arrived after closing', () => {
  const close = { receivedAt: '2026-12-01T18:05:10.000Z', lines: [{ method: 'cash', expectedMinor: 15500, countedMinor: 18500 }, { method: 'mobile_money', expectedMinor: 9000, countedMinor: 9000 }] };
  const sale = (id, receivedAt, amount) => ({ id, recordedBy: 'u1', recordedAt: '2026-12-01T17:00:00.000Z', receivedAt, subtotalMinor: amount, creditMinor: 0, payments: [{ method: 'cash', amountMinor: amount }], items: [] });
  const rows = (sales) => ({ sales, corrections: [], repayments: [], expenses: [], openingDebts: [], debtWriteOffs: [] });
  const base = { close, date: '2026-12-01', timeZone: 'Africa/Accra', paymentMethods: ['cash', 'mobile_money'] };
  it('a sale that reached the server after the close explains a GH₵ 30.00 cash difference', () => {
    const out = arrivedAfterClose({ ...base, rows: rows([sale('a', '2026-12-01T17:00:05.000Z', 9999), sale('b', '2026-12-01T19:00:00.000Z', 3000)]) });
    expect(out).toEqual({ count: 1, methods: [{ method: 'cash', lateMinor: 3000, closeDifferenceMinor: 3000 }, { method: 'mobile_money', lateMinor: 0, closeDifferenceMinor: 0 }], explains: true });
  });
  it('nothing while the close itself hasn\'t reached the server; a record not sent yet isn\'t "late"', () => {
    expect(arrivedAfterClose({ ...base, close: { ...close, receivedAt: null }, rows: rows([]) })).toBeNull();
    expect(arrivedAfterClose({ ...base, rows: rows([sale('c', null, 500)]) }).count).toBe(0);
  });
});

// Saving a close (FE11 part B) against a fake IndexedDB: the close and its operation together; closing again
// names the close in effect; the server's close number, replaced close and flags come back.
import 'fake-indexeddb/auto';
import { getBusinessDb } from '../../db/businessDb.js';
import { applyPushResult } from '../../sync/push.js';
import { saveDayClose } from './closeActions.js';

describe('saving a close', () => {
  it('saves the close with its operation; closing again names the close in effect; the server\'s answer comes back', async () => {
    const businessId = crypto.randomUUID();
    const db = getBusinessDb(businessId);
    const lines = [{ method: 'cash', expectedMinor: 15500, countedMinor: 15000, differenceReason: 'wrong_change', differenceNote: null }];
    const first = await saveDayClose(businessId, { businessDate: '2026-12-01', startingCashMinor: 2000, lines, notes: '', locationId: 'loc', userId: 'u1' });
    const [op1] = await db.outbox.toArray();
    expect(op1.payload).toMatchObject({ dayCloseId: first, businessDate: '2026-12-01', startingCashMinor: 2000, notes: null, replacesDayCloseId: null, replaceReason: null, lines });
    expect(await db.dayCloses.get(first)).toMatchObject({ closeNumber: null, syncState: 'pending', lines: [{ differenceMinor: -500 }] });
    await applyPushResult(db, op1, { opId: op1.opId, status: 'saved', result: { dayCloseId: first, closeNumber: 1, replacesDayCloseId: null, flags: { closedTwice: false, clockSkew: false } } });
    expect(await db.dayCloses.get(first)).toMatchObject({ closeNumber: 1, flags: { closedTwice: false } });
    const again = await saveDayClose(businessId, { businessDate: '2026-12-01', startingCashMinor: 2000, lines: [{ method: 'cash', expectedMinor: 15500, countedMinor: 15500 }], notes: 'Recounted', replaces: { id: first }, replaceReason: ' Counted the drawer again ', locationId: 'loc', userId: 'u1' });
    const op2 = (await db.outbox.toArray()).find((o) => o.payload.dayCloseId === again);
    expect(op2.payload).toMatchObject({ replacesDayCloseId: first, replaceReason: 'Counted the drawer again', notes: 'Recounted' });
  });
});
