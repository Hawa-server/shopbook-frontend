// The receipt as a text message (FE7 part B, Epic 3 AC21), for WhatsApp or SMS, in the CUSTOMER's language
// (Epic 3 AC39), or the business's default language for a sale without a customer (owner's decision,
// 21 Nov 2026). Shop name, receipt number, date, every line, total, paid, still owed, the receipt note.
// Names and units are the copies kept with the sale. Plain text only (the person taps Send themselves).
import { translate } from '../../i18n/translate.js';
import { dateNames } from '../../i18n/dateNames.js';
import { formatMoney } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { quantityText } from '../products/quantityText.js';

// `language`: the language to write in; `business`: { name, currency, timezone }; `settings`: the business
// settings (businessName, receiptNote); `paymentName(code, t)`: a payment method's name in that language.
export function receiptText(sale, { language, business, settings, paymentName }) {
  const t = (key, params) => translate(language, key, params);
  const money = (minor) => formatMoney(minor, business.currency);
  const lines = [
    settings.businessName ?? business.name,
    t('receipt.number', { receipt: sale.receiptNumber }),
    `${formatDay(sale.recordedAt, business.timezone, dateNames(t))} ${formatTime(sale.recordedAt, business.timezone)}`,
    '',
  ];
  for (const item of sale.items) {
    const unitOf = { unit: item.unit, unitLabel: item.unitLabel, unitScale: item.unitScale };
    const qty = item.unitScale === 2 ? quantityText(item.quantityUnits, unitOf, t) : formatQuantityNumber(item.quantityUnits, 1);
    lines.push(`${item.productName}${item.sizeLabel ? ` · ${item.sizeLabel}` : ''}`);
    lines.push(`${qty} × ${money(item.agreedPriceMinor)} = ${money(item.lineTotalMinor)}`);
  }
  lines.push('', t('receipt.total', { amount: money(sale.subtotalMinor) }));
  for (const p of sale.payments) lines.push(t('receipt.paid', { method: paymentName(p.method, t), amount: money(p.amountMinor) }));
  if (sale.creditMinor > 0) lines.push(t('receipt.owed', { amount: money(sale.creditMinor) }));
  if (settings.receiptNote) lines.push('', settings.receiptNote);
  return lines.join('\n');
}

// The links that open WhatsApp or the SMS app with the message ready (app plan "Customer messages"). The
// number is international (E.164) without the "+" for WhatsApp; the person taps Send in that app.
export const whatsAppLink = (e164, text) => `https://wa.me/${e164.replace(/^\+/, '')}?text=${encodeURIComponent(text)}`;
export const smsLink = (e164, text) => `sms:${e164}?body=${encodeURIComponent(text)}`;
