// A customer's history (FE8 part B, Epic 4 AC20, AC21).
// - Owner and manager: from the server (api.md GET /api/customers/:customerId/history): every sale, repayment,
//   write-off and debt brought forward, and each reversal, newest first, with the BALANCE AFTER each one (only
//   the server can work those out). It needs internet: offline it says so and shows the balance the phone has.
// - A sales associate: "Your sales with this customer", from their own phone (they only ever receive their
//   own sales and repayments), with "Sales by others aren't shown here." and the current balance.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { businessRequest } from '../../api/business.js';
import { getBusinessDb } from '../../db/businessDb.js';
import { formatMoney } from '../../lib/money.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { countsAsSaved } from '../../sync/records.js';
import { paymentName } from '../sell/receiptWords.js';
import { useCustomers } from './customerData.js';
import BalanceChips from './BalanceChips.jsx';
import Screen from '../../components/Screen.jsx';
import Banner from '../../components/Banner.jsx';
import Button from '../../components/Button.jsx';
import StatusChip from '../../components/StatusChip.jsx';

export default function CustomerHistoryScreen() {
  const { t } = useT();
  const { customerId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const canManage = openBusiness?.role === 'owner' || openBusiness?.role === 'manager';
  const [state, setState] = useState({ loading: canManage });
  const country = findCountry(reference, openBusiness?.country);
  const tz = openBusiness?.timezone;
  const money = (m) => formatMoney(m, openBusiness?.currency);
  const when = (iso) => `${formatDay(iso, tz, dateNames(t))} ${formatTime(iso, tz)}`;

  // Owner and manager: ask the server.
  async function load() {
    setState({ loading: true });
    const result = await businessRequest(openBusiness.id, `/api/customers/${encodeURIComponent(customerId)}/history`);
    if (result.kind === 'ok') setState({ entries: result.data.entries ?? [] });
    else setState({ error: result.kind === 'network' ? t('history.needsInternet') : t('errors.temporary') });
  }
  useEffect(() => {
    if (canManage && openBusiness?.id) load();
  }, [openBusiness?.id, customerId, canManage]);

  // A sales associate: their own sales and repayments with this customer, from the phone.
  const own = useLiveQuery(async () => {
    if (canManage || !openBusiness?.id) return null;
    const db = getBusinessDb(openBusiness.id);
    const [sales, repayments] = await Promise.all([db.sales.where('customerId').equals(customerId).toArray(), db.repayments.where('customerId').equals(customerId).toArray()]);
    return [
      ...sales.filter(countsAsSaved).filter((s) => s.recordedBy === me.user.id).map((s) => ({ type: 'sale', id: s.id, receiptNumber: s.receiptNumber, amountMinor: s.subtotalMinor, creditMinor: s.creditMinor, recordedAt: s.recordedAt })),
      ...repayments.filter(countsAsSaved).filter((r) => r.recordedBy === me.user.id && !r.correctsRepaymentId).map((r) => ({ type: 'repayment', id: r.id, receiptNumber: r.receiptNumber, amountMinor: r.amountMinor, method: r.method, recordedAt: r.recordedAt })),
    ].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }, [canManage, openBusiness?.id, customerId]);

  const customer = data?.customers.find((c) => c.id === customerId);
  const reversed = new Map((state.entries ?? []).filter((e) => e.reversesId).map((e) => [e.reversesId, e]));

  return (
    <Screen title={canManage ? t('history.title') : t('history.yours')} subtitle={customer?.name} back>
      {customer && (
        <div className="flex items-center justify-between gap-3 rounded-card bg-paper px-4 py-3">
          <BalanceChips owesMinor={customer.owesMinor} updating={customer.updating} currency={openBusiness.currency} />
          <span className="text-item font-bold tabular">{money(Math.abs(customer.owesMinor))}</span>
        </div>
      )}
      {!canManage && <p className="text-secondary text-muted">{t('history.othersHidden')}</p>}
      {state.loading && <Banner tone="info">{t('common.wait')}</Banner>}
      {state.error && <Banner tone="info" action={<Button variant="secondary" size="sm" onClick={load}>{t('confirm.tryAgain')}</Button>}>{state.error}</Banner>}
      <ul className="flex flex-col gap-2">
        {(canManage ? state.entries ?? [] : own ?? []).map((e) => (
          <li key={e.id} className="flex flex-col gap-1 rounded-card bg-paper px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-item font-semibold">{t(`history.type.${e.type}`)}{e.receiptNumber ? ` · ${e.receiptNumber}` : ''}</span>
              <span className="text-item font-bold tabular">
                {e.balanceChangeMinor != null ? `${e.balanceChangeMinor > 0 ? '+' : e.balanceChangeMinor < 0 ? '−' : ''} ${money(Math.abs(e.balanceChangeMinor))}` : money(e.amountMinor)}
              </span>
            </div>
            <p className="text-secondary text-muted">
              {e.method ? `${paymentName(e.method, t, country)} · ` : ''}{e.recordedBy?.name ? `${e.recordedBy.name} · ` : ''}{when(e.effectiveAt ?? e.recordedAt)}
            </p>
            {e.type === 'sale' && e.balanceChangeMinor == null && e.creditMinor > 0 && <p className="text-secondary text-ink-2">{t('history.onCredit', { amount: money(e.creditMinor) })}</p>}
            {e.reversesReceiptNumber && <p className="text-body">{t('history.cancels', { receipt: e.reversesReceiptNumber })}</p>}
            {e.reason && <p className="text-body">{t('repay.reason', { reason: e.reason })}</p>}
            {e.note && <p className="text-body text-ink-2">{e.note}</p>}
            {reversed.has(e.id) && <StatusChip kind="low" label={e.type === 'repayment' || e.type === 'opening_debt' ? t('repay.corrected') : t('history.reversed')} />}
            {e.balanceAfterMinor != null && <p className="text-secondary font-semibold">{t('history.balanceAfter', { amount: e.balanceAfterMinor < 0 ? `−${money(-e.balanceAfterMinor)}` : money(e.balanceAfterMinor) })}</p>}
          </li>
        ))}
      </ul>
      {(canManage ? state.entries?.length === 0 : own?.length === 0) && <p className="text-body text-ink-2">{t('history.none')}</p>}
    </Screen>
  );
}
