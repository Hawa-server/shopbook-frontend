// The rules for closing the day (FE11 part B, Epic 6 AC7–AC10; api.md dayClose.create), as plain functions:
// no React, no Dexie, tested in closeRules.test.js.
//
// A close is a PERMANENT record: what was counted for each payment method next to what the phone expected at
// that moment (the day rule, with the "Change I started with"). A wrong close is never changed: the same day
// is closed AGAIN, naming the close it replaces and why. Records that reach the server after a close still
// count on their day; the close never changes, and "Arrived after closing" explains the difference.

import { shiftDay } from '../../lib/dates.js';
import { dayFigures } from '../../lib/dayRule.js';
import { ruleInput } from './dayLists.js';

export const CLOSE_DAYS_BACK = 7; // api.md: today or up to 7 days back, never the future
export const DIFFERENCE_REASONS = ['wrong_change', 'expense_not_recorded', 'counted_wrong', 'unknown', 'other'];

// Whether a day can be closed (or closed again) from this phone today.
export const canCloseDay = (day, today) => day <= today && day >= shiftDay(today, -CLOSE_DAYS_BACK);

// The "Change I started with" to offer: the latest close's (of any day), or nothing (api.md: "Fill it in
// from the last close's startingCashMinor; the person can change it").
export function lastStartingCash(allCloses) {
  const latest = [...allCloses].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
  return latest?.startingCashMinor ?? null;
}

// The close's lines: one per method the phone expects (the business's methods, plus any other that appears),
// each with what was counted (`counted`: { method: minor or null }) and the difference (counted − expected).
export function closeLines(methods, counted) {
  return methods.map((m) => {
    const countedMinor = counted[m.method] ?? null;
    return { method: m.method, expectedMinor: m.expectedMinor, countedMinor, differenceMinor: countedMinor == null ? null : countedMinor - m.expectedMinor };
  });
}

// What's wrong before confirming, as { field: dictionary key }; empty when fine. `reasons`: { method: reason },
// `notes`: { method: text }. A difference needs a reason; "Other" needs a note; closing again needs a reason.
export function closeProblems({ lines, reasons = {}, reasonNotes = {}, notes = '', closingAgain, replaceReason = '', startingCash }) {
  const found = {};
  if (startingCash && !startingCash.ok) found.startingCash = startingCash.error;
  for (const l of lines) {
    if (l.countedMinor == null) { found[`counted:${l.method}`] = 'close.error.counted'; continue; }
    if (l.differenceMinor !== 0 && !reasons[l.method]) found[`reason:${l.method}`] = 'close.error.reason';
    const note = (reasonNotes[l.method] ?? '').trim();
    if (l.differenceMinor !== 0 && reasons[l.method] === 'other' && !note) found[`note:${l.method}`] = 'close.error.note';
    if (note.length > 200) found[`note:${l.method}`] = 'stock.error.noteLong';
  }
  if (notes.trim().length > 200) found.notes = 'stock.error.noteLong';
  if (closingAgain && !replaceReason.trim()) found.replaceReason = 'close.error.replaceReason';
  if (replaceReason.trim().length > 200) found.replaceReason = 'stock.error.noteLong';
  return found;
}

// The dayClose.create lines (api.md): a reason and note only when counted ≠ expected; a note only for "other".
export function payloadLines(lines, reasons = {}, reasonNotes = {}) {
  return lines.map((l) => {
    const line = { method: l.method, expectedMinor: l.expectedMinor, countedMinor: l.countedMinor };
    if (l.differenceMinor !== 0) {
      line.differenceReason = reasons[l.method];
      line.differenceNote = reasons[l.method] === 'other' ? reasonNotes[l.method].trim() : null;
    }
    return line;
  });
}

// "Arrived after closing" (api.md GET /api/reports/day `arrivedAfterClose`), worked out on the phone: the
// day's sales, corrections, repayments and expenses that reached the server AFTER the close in effect did
// (by `receivedAt`). Per method, what they add to the expected amount (`lateMinor`: the day rule on just those
// records) next to that close's difference; when they're equal the late records explain it. Null while the
// close itself hasn't reached the server (it has no `receivedAt` yet), or when the day isn't closed.
export function arrivedAfterClose({ close, date, timeZone, paymentMethods, rows }) {
  if (!close?.receivedAt) return null;
  const late = (r) => r.receivedAt && r.receivedAt > close.receivedAt;
  const lateRows = {
    sales: rows.sales.filter(late), corrections: rows.corrections.filter(late), repayments: rows.repayments.filter(late),
    expenses: rows.expenses.filter(late), openingDebts: [], debtWriteOffs: [],
  };
  const input = ruleInput({ date, timeZone, paymentMethods, startingCashMinor: null, rows: lateRows, owner: false });
  const figures = dayFigures(input);
  const count = input.sales.length + input.corrections.length + input.repayments.length + input.expenses.length;
  const methods = figures.methods.map((m) => {
    const line = (close.lines ?? []).find((l) => l.method === m.method);
    return { method: m.method, lateMinor: m.expectedMinor, closeDifferenceMinor: line ? line.countedMinor - line.expectedMinor : 0 };
  });
  return { count, methods, explains: count > 0 && methods.every((m) => m.lateMinor === m.closeDifferenceMinor) };
}
