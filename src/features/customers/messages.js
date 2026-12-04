// Messages to a customer (FE8 part B), written in the CUSTOMER's language (Epic 4 AC26, Epic 5 AC3; English
// when a text isn't translated yet): a polite reminder of what they owe and since when (owner and manager),
// and "Send balance" (everyone; for associates it's not a reminder and is never recorded as one). Plain text:
// the person taps Send in WhatsApp or SMS themselves; nothing is ever sent automatically.
import { translate } from '../../i18n/translate.js';
import { dateNames } from '../../i18n/dateNames.js';
import { formatMoney } from '../../lib/money.js';
import { formatDay } from '../../lib/dates.js';

// The language to write to a customer in: theirs, else the business's default, else English.
export const customerLanguage = (customer, settings) => customer.language ?? settings.defaultLanguage ?? 'en';

// "Hello Ama, this is Ama Fabrics. A friendly reminder that you owe GH₵ 300.00, since Tue 3 Nov. Thank you."
export function reminderText(customer, { language, business, settings, owesMinor }) {
  const t = (key, params) => translate(language, key, params);
  const since = customer.oldestUnpaidAt ? formatDay(customer.oldestUnpaidAt, business.timezone, dateNames(t)) : null;
  return t(since ? 'message.reminder' : 'message.reminderNoDate', {
    name: customer.name, shop: settings.businessName ?? business.name, amount: formatMoney(owesMinor, business.currency), since,
  });
}

// What they owe (or are owed) right now.
export function balanceText(customer, { language, business, settings, owesMinor }) {
  const t = (key, params) => translate(language, key, params);
  const params = { name: customer.name, shop: settings.businessName ?? business.name, amount: formatMoney(Math.abs(owesMinor), business.currency) };
  if (owesMinor > 0) return t('message.balanceOwes', params);
  if (owesMinor < 0) return t('message.balanceCredit', params);
  return t('message.balanceNothing', params);
}
