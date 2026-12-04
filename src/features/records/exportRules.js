// The rules for Download my records (FE13 part A, Epic 0 AC38; api.md GET /api/export/:kind.csv), as plain
// functions, tested in exportRules.test.js.
import { daysBetween } from '../../lib/reminderRule.js';

export const WHOLE_FILES = ['products', 'customers']; // everything, no dates
export const DATED_FILES = ['sales', 'repayments', 'expenses']; // need From and To
export const MAX_DAYS = 366; // api.md: inclusive, at most 366 days

// The dates offered first: the 1st of this month to today (business dates, 'YYYY-MM-DD').
export const firstDates = (today) => ({ from: `${today.slice(0, 8)}01`, to: today });

// What's wrong with the dates, as a dictionary key, or null.
export function datesProblem({ from, to }, today) {
  const real = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!real(from) || !real(to)) return 'records.error.dates';
  if (to < from) return 'records.error.order';
  if (to > today) return 'records.error.future';
  if (daysBetween(from, to) + 1 > MAX_DAYS) return 'records.error.tooLong';
  return null;
}

// The request path, signed exactly as sent (with its query string).
export const exportPath = (kind, { from, to }) =>
  DATED_FILES.includes(kind) ? `/api/export/${kind}.csv?from=${from}&to=${to}` : `/api/export/${kind}.csv`;
