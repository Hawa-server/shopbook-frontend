// One customer's page (FE8 part A; design.md §7.3; Epic 4 AC7, AC9, AC11, AC16, AC24, AC25).
// - Summary card: "Owes" or "In credit" in words, the balance large (the server's figure with this phone's
//   unsent records on top, "Updating…"), the limit, and the phone number.
// - Record a repayment (main button, everyone) and Edit (owner and manager).
// - Repayments this phone holds, newest first (owner and manager: all of them; a sales associate: their
//   own, AC21): each with its receipt number, method, who and when; "More than was owed" when the server
//   flagged it overpaid (owner and manager); "Corrected" with the reason under a reversed one; and Reverse
//   (owner and manager) on a repayment that isn't a reversal and hasn't been reversed (Decision 4-9).
// - The server's warning when another customer has the same phone number (AC3).
// Part B: "Oldest unpaid: 12 days", "Reminder sent 3 days ago" and "Reminders paused until 5 Dec" (owner and
// manager); Send reminder (owner and manager: recorded, Epic 5 AC4) or Send balance (associates: never recorded,
// AC7); History; Owed before Tabova and Pause reminders (owner and manager); Write off (owner); and the debts
// brought forward and write-offs with Reverse (Decision 4-9: owner and manager; write-offs owner only).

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
import { recordReminder, saveOpeningDebt, saveWriteOff } from './debtActions.js';
import { balanceText, customerLanguage, reminderText } from './messages.js';
import { sentWords } from './RemindTodayScreen.jsx';
import SendToCustomer from './SendToCustomer.jsx';
import Sheet from '../../components/Sheet.jsx';
import { serverNow } from '../../api/clock.js';
import { businessDay, shiftDay } from '../../lib/dates.js';
import { reminderStatus } from '../../lib/reminderRule.js';
import { customerUpsertPause } from './pause.js';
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
      {canManage && <ReminderFacts customer={customer} data={data} />}
      {canManage ? (
        <SendToCustomer
          customer={customer} country={country} whatsAppLabel={t('customers.sendReminder')} smsLabel={t('remind.sms')}
          text={() => reminderText(customer, { language: customerLanguage(customer, data.settings), business: openBusiness, settings: data.settings, owesMinor: customer.owesMinor })}
          beforeOpen={(channel) => recordReminder(openBusiness.id, { customerId: customer.id, channel, userId: me.user.id })}
        />
      ) : (
        <SendToCustomer
          customer={customer} country={country} whatsAppLabel={t('customers.sendBalance')} smsLabel={t('sell.sendSms')}
          text={() => balanceText(customer, { language: customerLanguage(customer, data.settings), business: openBusiness, settings: data.settings, owesMinor: customer.owesMinor })}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => navigate(`/customers/${customer.id}/history`)}>{canManage ? t('history.title') : t('history.yoursShort')}</Button>
        {canManage && <Button variant="secondary" onClick={() => navigate(`/customers/${customer.id}/edit`)}>{t('customers.edit')}</Button>}
        {canManage && <Button variant="secondary" onClick={() => navigate(`/customers/${customer.id}/owed-before`)}>{t('owedBefore.title', { app: t('app.name') })}</Button>}
        {canManage && <PauseButton customer={customer} businessId={openBusiness.id} />}
        {role === 'owner' && customer.owesMinor > 0 && <Button variant="secondary" onClick={() => navigate(`/customers/${customer.id}/write-off`)}>{t('writeOff.title')}</Button>}
      </div>
      {canManage && <DebtRecords customer={customer} data={data} role={role} />}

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

// Owner and manager: how long the oldest debt has been unpaid, when a reminder was last sent (from the
// reminder rule's own reading of the records), and a pause.
function ReminderFacts({ customer, data }) {
  const { t } = useT();
  const { openBusiness } = useAuth();
  const tz = openBusiness.timezone;
  const now = new Date(serverNow());
  const status = reminderStatus(customer, data.remindersFor(customer.id), now, tz);
  const paused = customer.remindersPausedUntil && businessDay(now, tz) < customer.remindersPausedUntil;
  const lines = [];
  if (status.daysOwed != null) lines.push(t('customers.oldestUnpaid', { count: status.daysOwed }));
  if (status.lastRemindedAt) lines.push(sentWords(status.lastRemindedAt, now, tz, t));
  if (paused) lines.push(t('customers.pausedUntil', { date: formatDay(`${customer.remindersPausedUntil}T12:00:00Z`, 'UTC', dateNames(t)) }));
  if (lines.length === 0) return null;
  return <p className="text-secondary text-muted">{lines.join(' · ')}</p>;
}

// Pause reminders until a date (owner and manager, Epic 5 AC8): the customer stays off Remind today until that
// date (due again ON it); End pause stops it early. Never changes what they owe. Saved offline as a customer edit.
function PauseButton({ customer, businessId }) {
  const { t } = useT();
  const { openBusiness } = useAuth();
  const today = businessDay(new Date(serverNow()), openBusiness.timezone);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [error, setError] = useState(null);
  const paused = customer.remindersPausedUntil && today < customer.remindersPausedUntil;
  if (paused) {
    return <Button variant="secondary" onClick={() => customerUpsertPause(businessId, customer, null)}>{t('customers.endPause')}</Button>;
  }
  return (
    <>
      <Button variant="secondary" onClick={() => { setOpen(true); setDate(''); setError(null); }}>{t('customers.pause')}</Button>
      {open && (
        <Sheet open title={t('customers.pause')} onClose={() => setOpen(false)} footer={<Button full onClick={async () => { if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= today) return setError(t('customers.pauseError')); await customerUpsertPause(businessId, customer, date); setOpen(false); }}>{t('common.save')}</Button>}>
          <Field label={t('customers.pauseUntil')} type="date" min={shiftDay(today, 1)} value={date} onChange={(e) => { setDate(e.target.value); setError(null); }} error={error} hint={t('customers.pauseHint')} />
        </Sheet>
      )}
    </>
  );
}

// Debts brought forward and write-offs this phone holds for the customer, newest first, each with Reverse
// when allowed (debts brought forward: owner and manager; write-offs: owner only; once only, never a
// reversal) and "Corrected"/"Reversed" with the reason on the original.
function DebtRecords({ customer, data, role }) {
  const { t } = useT();
  const { openBusiness, me } = useAuth();
  const [reversing, setReversing] = useState(null); // { kind, record }
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const money = (m) => formatMoney(m, openBusiness.currency);
  const kinds = [
    { kind: 'opening', field: 'correctsOpeningDebtId', all: data.openingDebts, title: t('owedBefore.title', { app: t('app.name') }), mayReverse: role === 'owner' || role === 'manager', mark: t('repay.corrected') },
    { kind: 'writeOff', field: 'correctsDebtWriteOffId', all: data.debtWriteOffs, title: t('writeOff.listTitle'), mayReverse: role === 'owner', mark: t('history.reversed') },
  ];

  async function reverse() {
    if (!reason.trim() || reason.trim().length > 200) { setError(t('repay.reverse.reasonError')); throw new Error('no reason'); }
    const { kind, record } = reversing;
    if (kind === 'opening') await saveOpeningDebt(openBusiness.id, { corrects: record, reason: reason.trim(), userId: me.user.id });
    else await saveWriteOff(openBusiness.id, { corrects: record, correctionReason: reason.trim(), userId: me.user.id });
    setReversing(null);
  }

  return (
    <>
      {kinds.map(({ kind, field, all, title, mayReverse, mark }) => {
        const mine = all.filter((r) => r.customerId === customer.id).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
        if (mine.length === 0) return null;
        return (
          <section key={kind} className="flex flex-col gap-2">
            <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{title}</h2>
            <ul className="flex flex-col gap-2">
              {mine.map((r) => {
                const isReversal = Boolean(r[field]);
                const reversal = reversalOf(r, all, field);
                return (
                  <li key={r.id} className="flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-item font-semibold">{isReversal ? t('debt.reversal') : kind === 'opening' ? t('debt.since', { date: formatDay(`${r.owedSince}T12:00:00Z`, 'UTC', dateNames(t)) }) : t(`writeOff.reason.${r.reason}.label`)}</span>
                      <span className="text-item font-bold tabular">{(kind === 'opening') !== isReversal ? '+' : '−'} {money(r.amountMinor)}</span>
                    </div>
                    {r.note && !isReversal && <p className="text-body text-ink-2">{r.note}</p>}
                    {isReversal && r.correctionReason && <p className="text-body">{t('repay.reason', { reason: r.correctionReason })}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      {r.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
                      {reversal && <StatusChip kind="low" label={mark} />}
                    </div>
                    {reversal?.correctionReason && <p className="text-secondary text-ink-2">{t('repay.reason', { reason: reversal.correctionReason })}</p>}
                    {mayReverse && canReverse(r, all, data.outbox, field) && (
                      <Button variant="quiet" size="sm" onClick={() => { setReversing({ kind, record: r }); setReason(''); setError(null); }}>{t('repay.reverse')}</Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {reversing && (
        <ConfirmSheet title={t('repay.reverse')} confirmLabel={t('repay.reverse')} note={t('repay.reverse.note')} onConfirm={() => reverse().catch(() => {})} onClose={() => setReversing(null)}>
          <p className="text-body">{t(reversing.kind === 'opening' ? 'debt.reverseOpening' : 'debt.reverseWriteOff', { amount: money(reversing.record.amountMinor), name: customer.name })}</p>
          <Field label={t('repay.reverse.reasonLabel')} value={reason} onChange={(e) => { setReason(e.target.value); setError(null); }} error={error} maxLength={200} autoComplete="off" />
        </ConfirmSheet>
      )}
    </>
  );
}
