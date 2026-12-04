// A day's expenses (FE10, Epic 6b), opened from the Expenses row on Today (FE11): Add expense, then the day's
// expenses with their totals for Cash and MoMo, and the
// arrows for earlier days (as on the sales list). Each shows what it was for, the amount, how it was paid,
// who recorded it, the time, "Not sent yet" until sent, and its flags. A reversed expense shows "Reversed"
// and the reason, with the reversal beside it; a reversal counts on its own day (api.md), so a reversal of an
// earlier day's expense shows on its own, saying what it reversed.
// Owner and manager: Reverse (with a reason; then "Record the right amount"), and Categories. A sales
// associate's phone only has their own expenses, and they're told to ask the manager to correct one.

import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney } from '../../lib/money.js';
import { businessDay, formatDay, formatTime, shiftDay } from '../../lib/dates.js';
import { SYNC_STATE } from '../../sync/records.js';
import { useTeamNames } from '../stock/stockData.js';
import { whoMade } from '../stock/stockLists.js';
import { paymentName } from '../sell/receiptWords.js';
import { expenseTitle, useExpenseData } from '../expenses/expenseData.js';
import { canReverseExpense, dayExpenses } from '../expenses/expenseRules.js';
import { reverseExpense } from '../expenses/expenseActions.js';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Field from '../../components/Field.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

// The expense flags api.md lists (Enums, "expense flag"); the words are the same as a sale's.
const FLAGS = ['methodDisabled', 'afterDayClose', 'clockSkew'];

export default function TodayExpensesScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const { openBusiness, me, reference } = useAuth();
  const tz = openBusiness?.timezone;
  const today = businessDay(new Date(serverNow()), tz);
  const { date } = useParams();
  const [day, setDay] = useState(/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && date <= today ? date : today);
  const [reversing, setReversing] = useState(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(null);
  const [rightAmountFor, setRightAmountFor] = useState(null);
  const data = useExpenseData(openBusiness?.id);
  const team = useTeamNames(openBusiness?.id);
  const country = findCountry(reference, openBusiness?.country);
  const money = (m) => formatMoney(m, openBusiness?.currency);
  const dayLabel = day === today ? t('sales.today') : formatDay(`${day}T12:00:00Z`, 'UTC', dateNames(t));
  const mayReverse = openBusiness?.role === 'owner' || openBusiness?.role === 'manager';
  const notice = location.state?.notice;

  if (!data) return <Screen title={t('today.expenses')} subtitle={dayLabel} back />;
  const { entries, byMethod, totalMinor } = dayExpenses(data.expenses, day);
  const methods = Object.keys(byMethod);

  async function reverse() {
    const text = reason.trim();
    if (!text || text.length > 200) { setReasonError(t('expense.reasonError')); return; }
    const original = reversing;
    await reverseExpense(openBusiness.id, { original, reason: text, timeZone: tz, locationId: data.locationId, userId: me.user.id });
    setReversing(null);
    setRightAmountFor(original.id);
  }

  const chips = (e) => (
    <span className="flex flex-wrap gap-1.5">
      {e.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
      {e.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
      {FLAGS.filter((f) => e.flags?.[f] === true).map((f) => <StatusChip key={f} kind="low" label={t(`sale.flag.${f}`)} />)}
    </span>
  );
  const line = (e) => {
    const who = whoMade(e.recordedBy, { myUserId: me?.user?.id, team });
    return `${paymentName(e.method, t, country)} · ${formatTime(e.recordedAt, tz)} · ${t(who.key, who.params)}`;
  };

  return (
    <Screen title={t('today.expenses')} subtitle={dayLabel} back>
      {notice && <Banner tone="success">{notice}</Banner>}
      <Button full onClick={() => navigate('/today/expenses/new')}>{t('expense.add')}</Button>
      {rightAmountFor && (
        <Banner tone="info" action={<Button variant="secondary" size="sm" onClick={() => navigate(`/today/expenses/new?from=${rightAmountFor}`)}>{t('expense.recordRight')}</Button>}>
          {t('expense.reversedNow')}
        </Banner>
      )}
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => setDay(shiftDay(day, -1))} aria-label={t('sales.dayBefore')}><Icon name="back" /></Button>
        <p className="text-center text-item font-semibold">{dayLabel}</p>
        <Button variant="secondary" size="sm" onClick={() => setDay(shiftDay(day, 1))} disabled={day >= today} aria-label={t('sales.dayAfter')}><Icon name="chevron" /></Button>
      </div>

      <section className="flex flex-col gap-2">
        {mayReverse && <Button variant="quiet" size="sm" onClick={() => navigate('/today/expenses/categories')}>{t('expense.categories')}</Button>}
        {entries.length === 0 ? (
          <EmptyState icon="calendar" message={t('expense.none')} />
        ) : (
          <>
            <div className="flex flex-col gap-1 rounded-card bg-paper px-4 py-3">
              {methods.map((m) => (
                <p key={m} className="flex items-baseline justify-between gap-2 text-body">
                  <span>{paymentName(m, t, country)}</span><span className="font-semibold tabular">{money(byMethod[m])}</span>
                </p>
              ))}
              <p className="flex items-baseline justify-between gap-2">
                <span className="text-body font-semibold">{t('expense.total')}</span>
                <span className="text-money-lg font-extrabold tabular">{money(totalMinor)}</span>
              </p>
            </div>
            <ul className="flex flex-col gap-2">
              {entries.map(({ expense: e, reversal, original }) => {
                const isReversal = Boolean(e.correctsExpenseId);
                const title = expenseTitle(e, data.categories);
                return (
                  <li key={e.id} className="flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 text-item font-semibold">{isReversal ? t('expense.reversal') : title}</span>
                      <span className="text-item font-bold tabular">{isReversal ? '+ ' : ''}{money(e.amountMinor)}</span>
                    </div>
                    {isReversal && <p className="text-body">{original ? t('expense.reversalOf', { what: expenseTitle(original, data.categories), day: formatDay(`${original.businessDate}T12:00:00Z`, 'UTC', dateNames(t)) }) : title}</p>}
                    {!isReversal && e.categoryId && e.description && <p className="text-body text-ink-2">{e.description}</p>}
                    {isReversal && e.correctionReason && <p className="text-body">{t('repay.reason', { reason: e.correctionReason })}</p>}
                    <p className="text-secondary text-muted">{line(e)}</p>
                    {chips(e)}
                    {reversal && (
                      <div className="flex flex-col gap-1 border-l-4 border-line pl-3">
                        <StatusChip kind="low" label={t('expense.reversed')} />
                        {reversal.correctionReason && <p className="text-body">{t('repay.reason', { reason: reversal.correctionReason })}</p>}
                        <p className="text-secondary text-muted">{line(reversal)}</p>
                        {chips(reversal)}
                      </div>
                    )}
                    {mayReverse && canReverseExpense(e, data.expenses, data.outbox) && (
                      <Button variant="quiet" size="sm" onClick={() => { setReversing(e); setReason(''); setReasonError(null); setRightAmountFor(null); }}>{t('expense.reverse')}</Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {!mayReverse && <p className="text-secondary text-muted">{t('expense.askManager')}</p>}
          </>
        )}
      </section>

      {reversing && (
        <ConfirmSheet title={t('expense.reverseTitle')} confirmLabel={t('expense.reverse')} note={t('expense.reverseNote')} onConfirm={reverse} onClose={() => setReversing(null)}>
          <p className="text-body">{t('expense.reverseText', { amount: money(reversing.amountMinor), what: expenseTitle(reversing, data.categories) })}</p>
          <Field label={t('expense.reverseReason')} value={reason} onChange={(ev) => { setReason(ev.target.value); setReasonError(null); }} error={reasonError} maxLength={200} autoComplete="off" />
        </ConfirmSheet>
      )}
    </Screen>
  );
}
