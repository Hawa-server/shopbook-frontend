// A sale's receipt (design.md §7.2): the business name and shop phone (Business settings), the receipt number
// and time, every line in ONE format (first line product · size; second line quantity × unit price, with the
// unit only for yard products; the amount on the right), the total, how it was paid, any amount still owed,
// the receipt note, and "Served by …". Names and units are the copies kept with the sale, never the
// product's current name.
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { formatMoney } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { formatPhoneLocal } from '../../lib/phone.js';
import { quantityText } from '../products/quantityText.js';
import { paymentName } from './receiptWords.js';

export default function ReceiptCard({ sale, settings, business, country, servedBy }) {
  const { t } = useT();
  const currency = business.currency;
  const tz = business.timezone;
  return (
    <section aria-label={t('sell.receipt')} className="flex flex-col gap-3 rounded-summary bg-paper p-4">
      <div className="text-center">
        <p className="text-title font-bold">{settings.businessName ?? business.name}</p>
        {settings.receiptPhone && <p className="text-secondary text-muted tabular">{formatPhoneLocal(settings.receiptPhone, country)}</p>}
        <p className="text-secondary text-muted tabular">
          {sale.receiptNumber} · {formatDay(sale.recordedAt, tz, dateNames(t))} {formatTime(sale.recordedAt, tz)}
        </p>
      </div>
      <ul className="flex flex-col gap-2 border-y border-line py-3">
        {sale.items.map((item) => {
          const unitOf = { unit: item.unit, unitLabel: item.unitLabel, unitScale: item.unitScale };
          const qty = item.unitScale === 2 ? quantityText(item.quantityUnits, unitOf, t) : formatQuantityNumber(item.quantityUnits, 1);
          return (
            <li key={item.id} className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block font-semibold">{item.productName}{item.sizeLabel ? ` · ${item.sizeLabel}` : ''}</span>
                <span className="block text-secondary text-muted tabular">{qty} × {formatMoney(item.agreedPriceMinor, currency)}</span>
              </span>
              <span className="font-semibold tabular">{formatMoney(item.lineTotalMinor, currency)}</span>
            </li>
          );
        })}
      </ul>
      <p className="flex items-baseline justify-between">
        <span className="font-semibold">{t('sell.total')}</span>
        <span className="text-money-lg font-extrabold tabular">{formatMoney(sale.subtotalMinor, currency)}</span>
      </p>
      {sale.payments.map((p) => (
        <p key={p.id} className="flex justify-between text-body">
          <span>{paymentName(p.method, t, country)}</span>
          <span className="tabular">{formatMoney(p.amountMinor, currency)}</span>
        </p>
      ))}
      {sale.creditMinor > 0 && (
        <p className="flex justify-between text-body font-semibold">
          <span>{t('sell.stillOwed')}</span>
          <span className="tabular">{formatMoney(sale.creditMinor, currency)}</span>
        </p>
      )}
      {settings.receiptNote && <p className="text-center text-secondary text-ink-2">{settings.receiptNote}</p>}
      {servedBy && <p className="text-center text-secondary text-muted">{t('sell.servedBy', { name: servedBy })}</p>}
    </section>
  );
}
