// Today's sales (FE7 part B, Epic 3 AC24): each sale's receipt number, time, total, how it was paid (or "on
// credit"), the customer, who recorded it, and "Not sent yet" until sent. Earlier days with the arrows.
// The phone only holds what the server sent it plus its own unsent sales, so a sales associate sees only
// their own sales. Tapping one opens its details.
// FE9: "Find a receipt" opens a sale by its receipt number (to return or exchange from it, AC26). A sales
// associate's phone only ever has their own sales, so a number it doesn't have says "Ask the manager"
// (owner's decision, 30 Nov 2026); for the owner and managers it says the number isn't on this phone.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney } from '../../lib/money.js';
import { businessDay, formatDay, formatTime, shiftDay } from '../../lib/dates.js';
import { SYNC_STATE } from '../../sync/records.js';
import { useTeamNames } from '../stock/stockData.js';
import { whoMade } from '../stock/stockLists.js';
import { useDaySales, useSellData } from './sellData.js';
import { findSaleByReceipt } from '../corrections/correctionData.js';
import Field from '../../components/Field.jsx';
import Banner from '../../components/Banner.jsx';
import { paymentName } from './receiptWords.js';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

export default function SalesListScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness, me, reference } = useAuth();
  const tz = openBusiness?.timezone;
  const today = businessDay(new Date(), tz);
  const [day, setDay] = useState(today);
  const [receipt, setReceipt] = useState('');
  const [findMessage, setFindMessage] = useState(null);
  const sales = useDaySales(openBusiness?.id, day, tz);
  const data = useSellData(openBusiness?.id);
  const team = useTeamNames(openBusiness?.id);
  const country = findCountry(reference, openBusiness?.country);
  const currency = openBusiness?.currency;
  const dayLabel = day === today ? t('sales.today') : formatDay(`${day}T12:00:00Z`, 'UTC', dateNames(t));
  const counted = (sales ?? []).filter((s) => s.syncState !== SYNC_STATE.NOT_ACCEPTED);
  const total = counted.reduce((sum, s) => sum + s.subtotalMinor, 0);
  const customerName = (id) => data?.customers.find((c) => c.id === id)?.name;

  return (
    <Screen title={t('sales.title')} subtitle={dayLabel} back>
      <form
        className="flex items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const found = await findSaleByReceipt(openBusiness.id, receipt);
          if (found) return navigate(`/sell/sales/${found.id}`);
          setFindMessage(openBusiness.role === 'associate' ? t('ret.askManager') : t('ret.notFound', { receipt: receipt.trim().toUpperCase() }));
        }}
      >
        <Field className="flex-1" label={t('ret.findReceipt')} value={receipt} onChange={(e) => { setReceipt(e.target.value); setFindMessage(null); }} autoComplete="off" autoCapitalize="characters" />
        <Button type="submit" variant="secondary" disabled={!receipt.trim()}>{t('ret.find')}</Button>
      </form>
      {findMessage && <Banner tone="info">{findMessage}</Banner>}
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => setDay(shiftDay(day, -1))} aria-label={t('sales.dayBefore')}>
          <Icon name="back" />
        </Button>
        <p className="text-center text-item font-semibold">{dayLabel}</p>
        <Button variant="secondary" size="sm" onClick={() => setDay(shiftDay(day, 1))} disabled={day >= today} aria-label={t('sales.dayAfter')}>
          <Icon name="chevron" />
        </Button>
      </div>
      {sales && (
        <p className="flex items-baseline justify-between rounded-card bg-paper px-4 py-3">
          <span className="text-body font-semibold">{t('sales.count', { count: counted.length })}</span>
          <span className="text-money-lg font-extrabold tabular">{formatMoney(total, currency)}</span>
        </p>
      )}
      {sales?.length === 0 && <EmptyState icon="bag" message={t('sales.none')} />}
      <ul className="flex flex-col gap-2">
        {(sales ?? []).map((sale) => {
          const who = whoMade(sale.recordedBy, { myUserId: me?.user?.id, team });
          const how = sale.creditMinor > 0 ? t('sales.onCredit') : sale.payments.map((p) => paymentName(p.method, t, country)).join(' + ');
          return (
            <li key={sale.id}>
              <button type="button" onClick={() => navigate(`/sell/sales/${sale.id}`)} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
                <span className="min-w-0 flex-1">
                  <span className="block text-item font-semibold tabular">{sale.receiptNumber} · {formatTime(sale.recordedAt, tz)}</span>
                  <span className="block text-secondary text-muted">
                    {how}{sale.customerId && customerName(sale.customerId) ? ` · ${customerName(sale.customerId)}` : ''} · {t(who.key, who.params)}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {sale.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
                    {sale.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
                  </span>
                </span>
                <span className="text-item font-bold tabular">{formatMoney(sale.subtotalMinor, currency)}</span>
                <Icon name="chevron" />
              </button>
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}
