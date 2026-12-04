// The reminder rule (api.md "The reminder rule (server and phone)"): who is due a reminder today in
// "Remind today" (Epic 5). Built on the phone from pulled rows, so it works offline; the server uses this
// exact rule for GET /api/reports/reminders (a check). reminderRule.test.js checks this copy against api.md's
// shared fixtures, read from the file itself.
//
// Days are BUSINESS DATES in the business's time zone, never UTC and never 24-hour periods: the days between
// two dates is how many midnights lie between them. No React, no Dexie.
import { businessDay } from './dates.js';

// Days from one "YYYY-MM-DD" to another (calendar arithmetic, no time zones).
export function daysBetween(fromDay, toDay) {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);
}

// Whether a customer is due a reminder today, how many days they've owed, and when they were last reminded.
// `customer`: { balanceMinor, oldestUnpaidAt, remindersPausedUntil }; `reminderTimes`: the recordedAt of every
// reminder for them (pulled ones AND this phone's unsent ones), in any order; `now`: the server-corrected time.
// Returns { due, daysOwed (null when nothing is owed), lastRemindedAt (null when never) }.
export function reminderStatus(customer, reminderTimes, now, timeZone) {
  const today = businessDay(now, timeZone);
  const owes = (customer.balanceMinor ?? 0) > 0;
  const daysOwed = owes && customer.oldestUnpaidAt ? daysBetween(businessDay(customer.oldestUnpaidAt, timeZone), today) : null;
  const lastRemindedAt = reminderTimes.reduce((latest, t) => (latest == null || Date.parse(t) > Date.parse(latest) ? t : latest), null);
  // 1. They owe. 2. The oldest unpaid debt is at least 7 days old. 3. No reminder in the last 7 days.
  // 4. Not paused ("until 5 Dec" means due again ON 5 Dec).
  const recent = lastRemindedAt != null && daysBetween(businessDay(lastRemindedAt, timeZone), today) < 7;
  const paused = customer.remindersPausedUntil != null && today < customer.remindersPausedUntil;
  return { due: owes && daysOwed != null && daysOwed >= 7 && !recent && !paused, daysOwed, lastRemindedAt };
}

// "Remind today": the due customers, oldest debt first (most days owed), then by name.
// `customers`: [{ id, name, … customer row }]; `remindersFor(id)`: that customer's reminder times.
export function remindToday(customers, remindersFor, now, timeZone) {
  return customers
    .filter((c) => !c.isHidden)
    .map((c) => ({ customer: c, ...reminderStatus(c, remindersFor(c.id), now, timeZone) }))
    .filter((r) => r.due)
    .sort((a, b) => b.daysOwed - a.daysOwed || a.customer.name.localeCompare(b.customer.name));
}
