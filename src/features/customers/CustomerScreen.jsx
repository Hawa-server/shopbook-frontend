// One customer's page (FE8 part A; design.md §7.3; Epic 4 AC7, AC9, AC11, AC16, AC24, AC25).
// - Summary card: "Owes" or "In credit" in words, the balance large (the server's figure with this phone's
//   unsent records on top, "Updating…"), the limit, and the phone number.
// - Record a repayment (main button, everyone) and Edit (owner and manager).
// - Repayments this phone holds, newest first (owner and manager: all of them; a sales associate: their
//   own, AC21): each with its receipt number, method, who and when; "More than was owed" when the server
//   flagged it overpaid (owner and manager); "Corrected" with the reason under a reversed one; and Reverse
//   (owner and manager) on a repayment that isn't a reversal and hasn't been reversed (Decision 4-9).
// - The server's warning when another customer has the same phone number (AC3).
// Part B adds the full history (from the server, with the balance after each), Send balance or reminder,
// write-offs, debts brought forward and pausing reminders.

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney } from '../../lib/money.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { formatPhoneLocal } from '../../lib/phone.js';
import { SYNC_STATE } from '../../sync/records.js';
import { useTeamNames } from '../stock/stockData.js';
import { whoMade } from '../stock/stockLists.js';
import { paymentName } from '../sell/receiptWords.js';
import { dismissCustomerWarning, useCustomers } from './customerData.js';
import { NotRegisteredError, saveRepayment } from './debtActions.js';
import { canReverse, reversalOf } from './debtRules.js';
import BalanceChips from './BalanceChips.jsx';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Field from '../../components/Field.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import StatusChip from '../../components/StatusChip.jsx';

export default function CustomerScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const team = useTeamNames(openBusiness?.id);
  const [reversing, setReversing] = useState(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(null);
  const [message, setMessage] = useState(null);
  const role = openBusiness?.role;
  const canManage = role === 'owner' || role === 'manager';
  const currency = openBusiness?.currency;
  const tz = openBusiness?.timezone;
  const country = findCountry(reference, openBusiness?.country);

  if (!data) return <Screen title={t('customers.title')} back />;
  const customer = data.customers.find((c) => c.id === customerId);
  if (!customer) return <Screen title={t('customers.title')} back><Banner tone="info">{t('product.notFound')}</Banner></Screen>;
  const repayments = data.repayments.filter((r) => r.customerId === customerId && r.syncState !== SYNC_STATE.NOT_ACCEPTED).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  const warning = data.warnings.get(customerId);
  const field = 'correctsRepaymentId';

  // Records the reversal (owner and manager), then offers to record the right amount.
  async function reverse() {
    if (!reason.trim() || reason.trim().length > 200) { setReasonError(t('repay.reverse.reasonError')); throw new Error('no reason'); }
    try {
      const { receiptNumber } = await saveRepayment(openBusiness.id, { corrects: reversing, reason: reason.trim(), userId: me.user.id });
      setReversing(null);
      setMessage({ tone: 'success', text: t('repay.reverse.done', { receipt: receiptNumber, original: reversing.receiptNumber }), offerNew: true });
    } catch (error) {
      setReversing(null);
      setMessage({ tone: 'danger', text: error instanceof NotRegisteredError ? t('sell.registerFirst') : t('errors.unexpected') });
    }
  }

  return (
    <Screen
      title={customer.name}
      subtitle={customer.phone ? formatPhoneLocal(customer.phone, country) : customer.typedPhone ?? undefined}
      back
      action={<Button full onClick={() => navigate(`/customers/${customer.id}/repay`)}>{t('repay.record')}</Button>}
    >
      {message && (
        <Banner tone={message.tone} action={message.offerNew ? <Button variant="secondary" size="sm" onClick={() => navigate(`/customers/${customer.id}/repay`)}>{t('repay.recordRight')}</Button> : null}>
          {message.text}
        </Banner>
      )}
      {warning && (
        <Banner tone="info" action={<Button variant="quiet" size="sm" onClick={() => dismissCustomerWarning(openBusiness.id, customer.id)}>{t('common.ok')}</Button>}>
          {t('customers.serverSamePhone')}
        </Banner>
      )}
      <section className="flex flex-col gap-2 rounded-summary bg-paper p-4">
        <BalanceChips owesMinor={customer.owesMinor} updating={customer.updating} currency={currency} />
        <p className="text-money-xl font-extrabold tabular">{formatMoney(Math.abs(customer.owesMinor), currency)}</p>
        {customer.owesMinor < 0 && <p className="text-body font-semibold">{t('customers.shopOwes', { name: customer.name, amount: formatMoney(-customer.owesMinor, currency) })}</p>}
        <p className="text-secondary text-muted">
          {customer.creditLimitMinor == null ? t('customers.limitNone') : t('customers.limitIs', { amount: formatMoney(customer.creditLimitMinor, currency) })}
        </p>
        {customer.isHidden && <StatusChip kind="low" label={t('customers.hidden')} />}
      </section>
      {canManage && <Button variant="secondary" full onClick={() => navigate(`/customers/${customer.id}/edit`)}>{t('customers.edit')}</Button>}

      <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('repay.list')}</h2>
      {repayments.length === 0 && <p className="text-body text-ink-2">{t('repay.none')}</p>}
      <ul className="flex flex-col gap-2">
        {repayments.map((r) => {
          const who = whoMade(r.recordedBy, { myUserId: me?.user?.id, team });
          const reversal = reversalOf(r, data.repayments, field);
          const isReversal = Boolean(r[field]);
          return (
            <li key={r.id} className="flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-item font-semibold">{isReversal ? t('repay.reversalOf', { receipt: data.originals.repayments.get(r[field])?.receiptNumber ?? '' }) : t('repay.title')}</span>
                <span className="text-item font-bold tabular">{isReversal ? '+' : '−'} {formatMoney(r.amountMinor, currency)}</span>
              </div>
              <p className="text-secondary text-muted tabular">
                {r.receiptNumber} · {paymentName(r.method, t, country)} · {t(who.key, who.params)} · {formatDay(r.recordedAt, tz, dateNames(t))} {formatTime(r.recordedAt, tz)}
              </p>
              {r.note && <p className="text-body text-ink-2">{r.note}</p>}
              {isReversal && r.correctionReason && <p className="text-body">{t('repay.reason', { reason: r.correctionReason })}</p>}
              <div className="flex flex-wrap gap-1.5">
                {r.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
                {canManage && r.flags?.overpaid && <StatusChip kind="attention" label={t('repay.flag.overpaid')} />}
                {reversal && <StatusChip kind="low" label={t('repay.corrected')} />}
              </div>
              {reversal?.correctionReason && <p className="text-secondary text-ink-2">{t('repay.reason', { reason: reversal.correctionReason })}</p>}
              {canManage && canReverse(r, data.repayments, data.outbox, field) && (
                <Button variant="quiet" size="sm" onClick={() => { setReversing(r); setReason(''); setReasonError(null); }}>{t('repay.reverse')}</Button>
              )}
            </li>
          );
        })}
      </ul>

      {reversing && (
        <ConfirmSheet
          title={t('repay.reverse')}
          confirmLabel={t('repay.reverse')}
          note={t('repay.reverse.note')}
          onConfirm={() => reverse().catch(() => {})}
          onClose={() => setReversing(null)}
        >
          <p className="text-body">{t('repay.reverse.confirm', { receipt: reversing.receiptNumber, amount: formatMoney(reversing.amountMinor, currency), name: customer.name })}</p>
          <Field label={t('repay.reverse.reasonLabel')} value={reason} onChange={(e) => { setReason(e.target.value); setReasonError(null); }} error={reasonError} maxLength={200} autoComplete="off" />
        </ConfirmSheet>
      )}
    </Screen>
  );
}
