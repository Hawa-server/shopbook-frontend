// A return's or exchange's receipt as a text message (FE9, Epic 3 AC32), for WhatsApp or SMS, in the
// CUSTOMER's language (or the business's default language for a sale without a customer): the shop, this
// receipt's number and date, which sale it corrects, each item that came back (and, for an exchange, each
// that went out) with its value, and how it was settled.
import { translate } from '../../i18n/translate.js';
import { dateNames } from '../../i18n/dateNames.js';
import { formatMoney } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { quantityText } from '../products/quantityText.js';

export function correctionText(correction, { language, business, settings, saleReceipt, paymentName }) {
  const t = (key, params) => translate(language, key, params);
  const money = (m) => formatMoney(m, business.currency);
  const lines = [
    settings.businessName ?? business.name,
    t('receipt.number', { receipt: correction.receiptNumber }),
    `${formatDay(correction.recordedAt, business.timezone, dateNames(t))} ${formatTime(correction.recordedAt, business.timezone)}`,
    t(correction.type === 'exchange' ? 'exch.receipt.of' : 'ret.receipt.of', { receipt: saleReceipt }),
    '',
  ];
  const itemLines = (item) => {
    const unitOf = { unit: item.unit, unitLabel: item.unitLabel, unitScale: item.unitScale };
    const qty = item.unitScale === 2 ? quantityText(item.quantityUnits, unitOf, t) : formatQuantityNumber(item.quantityUnits, 1);
    return [`${item.productName}${item.sizeLabel ? ` · ${item.sizeLabel}` : ''}`, `${qty} × ${money(item.priceMinor)} = ${money(item.lineValueMinor)}`];
  };
  const outItems = correction.items.filter((i) => i.direction === 'out');
  if (outItems.length) lines.push(t('exch.receipt.back'));
  for (const item of correction.items.filter((i) => i.direction === 'in')) lines.push(...itemLines(item));
  lines.push('', t('ret.receipt.value', { amount: money(correction.valueInMinor) }));
  if (outItems.length) {
    lines.push('', t('exch.receipt.out'));
    for (const item of outItems) lines.push(...itemLines(item));
    lines.push('', t('exch.receipt.valueOut', { amount: money(correction.valueOutMinor) }));
  }
  if (correction.debtReducedMinor > 0) lines.push(t('ret.receipt.offDebt', { amount: money(correction.debtReducedMinor) }));
  if (correction.refundMinor > 0) lines.push(t('ret.receipt.back', { amount: money(correction.refundMinor), method: paymentName(correction.refundMethod, t) }));
  if (correction.keptAsCreditMinor > 0) lines.push(t('ret.receipt.credit', { amount: money(correction.keptAsCreditMinor) }));
  if (correction.noRefundMinor > 0) lines.push(t('ret.receipt.none', { amount: money(correction.noRefundMinor) }));
  if (correction.extraPaidMinor > 0) lines.push(t('exch.paid', { amount: money(correction.extraPaidMinor), method: paymentName(correction.extraPaidMethod, t) }));
  if (correction.extraCreditMinor > 0) lines.push(t('exch.credit', { amount: money(correction.extraCreditMinor) }));
  if (outItems.length && correction.valueInMinor === correction.valueOutMinor) lines.push(t('exch.even'));
  return lines.join('\n');
}
