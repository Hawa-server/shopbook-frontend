// A repayment receipt as a text message (FE8, Epic 4 AC14), for WhatsApp or SMS, in the CUSTOMER's language:
// the shop's name, receipt number and date, how much was paid and how, and what they owe now (or are owed).
// A reversal says which receipt it cancels. Plain text; the person taps Send in WhatsApp themselves.
import { translate } from '../../i18n/translate.js';
import { dateNames } from '../../i18n/dateNames.js';
import { formatMoney } from '../../lib/money.js';
import { formatDay, formatTime } from '../../lib/dates.js';

// `owesAfterMinor`: what the phone shows they owe after it (+ owes, − in credit).
export function repaymentText(repayment, { language, business, settings, customerName, owesAfterMinor, reversesReceipt, paymentName }) {
  const t = (key, params) => translate(language, key, params);
  const money = (minor) => formatMoney(minor, business.currency);
  const lines = [
    settings.businessName ?? business.name,
    t('receipt.number', { receipt: repayment.receiptNumber }),
    `${formatDay(repayment.recordedAt, business.timezone, dateNames(t))} ${formatTime(repayment.recordedAt, business.timezone)}`,
    '',
    customerName,
  ];
  if (repayment.correctsRepaymentId) lines.push(t('repay.receipt.reversal', { receipt: reversesReceipt ?? '' }));
  else lines.push(t('repay.receipt.paid', { amount: money(repayment.amountMinor), method: paymentName(repayment.method, t) }));
  if (owesAfterMinor > 0) lines.push(t('repay.receipt.owes', { amount: money(owesAfterMinor) }));
  else if (owesAfterMinor < 0) lines.push(t('repay.receipt.inCredit', { amount: money(-owesAfterMinor) }));
  else lines.push(t('repay.receipt.paidInFull'));
  return lines.join('\n');
}
