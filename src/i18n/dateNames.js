// Day and month names in the person's language, for lib/dates.js formatDay (which has no React and no
// dictionary of its own). From the dictionaries, like every other word the app shows.

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Returns { days: [Sun…Sat], months: [Jan…Dec] } through `t`.
export function dateNames(t) {
  return { days: DAYS.map((d) => t(`date.day.${d}`)), months: MONTHS.map((m) => t(`date.month.${m}`)) };
}
