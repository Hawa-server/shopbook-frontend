// Showing times and days in the BUSINESS's time zone (api.md: business dates use me.businesses[].timezone),
// written the way design.md asks: "2:15 pm", "Tue 3 Nov". Dates aren't money, so the browser's own
// date formatting is fine here; only the time zone must be the shop's, not the phone's.

// "10:42 am" for an ISO time, in the given IANA time zone (e.g. Africa/Accra).
export function formatTime(iso, timeZone) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(date).replace(/\s?([ap])\.?m\.?$/i, ' $1m').toLowerCase();
}

// English day and month names, used when no names are given (tests, and the English dictionary's own).
const ENGLISH_NAMES = {
  days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// "Tue 3 Nov" for an ISO time, in the given time zone. The day and month NAMES come from the person's
// language (`names` = { days: [Sun…Sat], months: [Jan…Dec] }, from i18n/dateNames.js), so a Twi screen
// says "Benada 3 Obubuo"; the browser only works out which day it is in the shop's time zone.
export function formatDay(iso, timeZone, names = ENGLISH_NAMES) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  return `${names.days[WEEKDAY_INDEX[parts.weekday]]} ${parts.day} ${names.months[Number(parts.month) - 1]}`;
}

// Whole days between an ISO time and now (0 = less than a day).
export function daysSince(iso, now = Date.now()) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 0;
  return Math.floor((now - then) / 86_400_000);
}

// The shop's business day of a moment, "YYYY-MM-DD", in the business's time zone (a sale at 23:30 UTC may
// already be tomorrow in the shop). For grouping sales by day.
export function businessDay(iso, timeZone) {
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(date);
}

// The day before or after a "YYYY-MM-DD" business day (calendar arithmetic only, no time zones involved).
export function shiftDay(day, delta) {
  const [y, m, d] = day.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + delta));
  return next.toISOString().slice(0, 10);
}
