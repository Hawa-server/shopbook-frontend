// Today (FE11 part A, Epic 6; design.md §7 screens 4 and 7, in the owner's order of 30 Nov 2026). Worked out
// on the phone with the day rule, offline (api.md: the server's day report is the same rule, used as the
// check). Arrows go back to past days (AC12). "Updating…" while this phone has unsent records of the day.
//
// Owner and manager ("Today"; the header says "Closed" or "Not closed yet"):
//   1. Sales summary: sales and how many, then money by method (Cash, MoMo, On credit), debts collected,
//      refunds, expenses, debts brought forward (never sales).
//   2. Profit (OWNER only, "Only you can see this"; "Incomplete: cost price missing" links to Cost price
//      needed). Debts written off are a separate line, "Not taken off profit above".
//   3. Owed to you, with how many to remind today (today only).
//   4. To check, only when there's something: refunds to check, counts to check, other things to check, low
//      stock, Needs attention. Each a tappable row.
//   5. By person, price changes, stock losses, expenses: tappable rows to their own lists.
//   Part B: the close in effect under the summary ("Closed again: …", "Arrived after closing"), a row for
//   earlier closes, and Close the day / Close again fixed at the bottom (today and the 7 days before).
// Sales associate ("My day", design.md screen 7): their OWN sales only (their phone holds nothing else), "Cash
// in your hand should be GH₵ …", their sales, their expenses, and New sale at the bottom. No profit, no
// checks, no other people.

import { useNavigate, useSearchParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney } from '../../lib/money.js';
import { businessDay, formatDay, formatTime, shiftDay } from '../../lib/dates.js';
import { remindToday } from '../../lib/reminderRule.js';
import { SYNC_STATE } from '../../sync/records.js';
import { paymentName } from '../sell/receiptWords.js';
import { useCustomers } from '../customers/customerData.js';
import { useLowStockCount } from '../stock/stockData.js';
import { useDay } from './dayData.js';
import { checkGroups } from './checkWords.js';
import { canCloseDay } from './closeRules.js';
import { useTeamNames } from '../stock/stockData.js';
import { whoMade } from '../stock/stockLists.js';
import DayCloseCard from './DayCloseCard.jsx';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export default function TodayScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { openBusiness, me, reference } = useAuth();
  const tz = openBusiness?.timezone;
  const role = openBusiness?.role;
  const staff = role === 'owner' || role === 'manager';
  const today = businessDay(new Date(serverNow()), tz);
  const asked = params.get('day');
  const day = asked && ISO_DAY.test(asked) && asked < today ? asked : today;
  const data = useDay(openBusiness?.id, day, { timeZone: tz, role });
  const debts = useCustomers(staff && day === today ? openBusiness?.id : null);
  const lowStock = useLowStockCount(openBusiness?.id, day === today ? role : null);
  const team = useTeamNames(openBusiness?.id);
  const who = (userId) => { const w = whoMade(userId, { myUserId: me?.user?.id, team }); return t(w.key, w.params); };
  const country = findCountry(reference, openBusiness?.country);
  const money = (m) => formatMoney(m, openBusiness?.currency);
  const dayName = day === today ? t('sales.today') : formatDay(`${day}T12:00:00Z`, 'UTC', dateNames(t));
  const title = staff ? t('today.title') : t('today.myDay');
  const subtitle = staff ? `${openBusiness?.name} · ${dayName}` : `${me?.user?.name ?? ''} · ${dayName}`;
  const goDay = (d) => setParams(d === today ? {} : { day: d }, { replace: true });

  if (!data) return <Screen title={title} subtitle={subtitle} />;
  const f = data.figures;
  const mine = f.byPerson.find((p) => p.userId === me?.user?.id);
  const cashInHand = (mine?.methods.find((m) => m.method === 'cash')?.inMinor ?? 0) - (mine?.methods.find((m) => m.method === 'cash')?.outMinor ?? 0);
  const salesBy = (method) => f.methods.find((m) => m.method === method)?.salesMinor ?? 0;
  const groups = checkGroups(data.toCheck);
  const owed = debts ? debts.customers.filter((c) => !c.isHidden && c.owesMinor > 0) : [];
  const toRemind = debts ? remindToday(debts.customers, debts.remindersFor, new Date(serverNow()).toISOString(), tz).length : 0;
  const checkRows = [
    groups.refunds.length > 0 && { key: 'refunds', label: t('today.refundsToCheck', { count: groups.refunds.length }), to: `/today/${day}/checks` },
    groups.counts.length > 0 && { key: 'counts', label: t('today.countsToCheck', { count: groups.counts.length }), to: `/today/${day}/checks` },
    groups.others.length > 0 && { key: 'others', label: t('today.otherChecks', { count: groups.others.length }), to: `/today/${day}/checks` },
    staff && lowStock > 0 && { key: 'low', label: t('today.lowStock', { count: lowStock }), to: '/stock/low' },
    data.needsAttention > 0 && { key: 'attention', label: t('today.needsAttention', { count: data.needsAttention }), to: '/more/sync' },
  ].filter(Boolean);

  // A row that opens a list: label on the left, the value and a chevron on the right (design.md §7).
  const row = (key, label, value, to) => (
    <li key={key}>
      <button type="button" onClick={() => navigate(to)} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
        <span className="min-w-0 flex-1 text-item font-semibold">{label}</span>
        {value != null && <span className="text-item font-bold tabular">{value}</span>}
        <Icon name="chevron" />
      </button>
    </li>
  );
  const line = (label, amount, strong = false) => (
    <p className="flex items-baseline justify-between gap-3">
      <span className={strong ? 'text-body font-semibold' : 'text-body'}>{label}</span>
      <span className={`tabular ${strong ? 'text-item font-bold' : 'font-semibold'}`}>{money(amount)}</span>
    </p>
  );

  return (
    <Screen
      title={title}
      subtitle={subtitle}
      action={
        staff
          ? (data && canCloseDay(day, today) ? <Button full onClick={() => navigate(`/today/${day}/close`)}>{t(data.inEffect ? 'close.again' : 'close.title')}</Button> : null)
          : (day === today ? <Button full onClick={() => navigate('/sell')}>{t('today.newSale')}</Button> : null)
      }
    >
      <div className="flex flex-wrap gap-1.5">
        {staff && (data.inEffect ? <StatusChip kind="paid" label={t('today.closed')} /> : <StatusChip kind="low" label={t('today.notClosed')} />)}
        {data.updating && <StatusChip kind="pending" label={t('today.updating')} />}
      </div>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => goDay(shiftDay(day, -1))} aria-label={t('sales.dayBefore')}><Icon name="back" /></Button>
        <p className="text-center text-item font-semibold">{dayName}</p>
        <Button variant="secondary" size="sm" onClick={() => goDay(shiftDay(day, 1))} disabled={day >= today} aria-label={t('sales.dayAfter')}><Icon name="chevron" /></Button>
      </div>

      {/* 1. Sales summary */}
      <section className="flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3">
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-body font-semibold">{t(staff ? 'today.sales' : 'today.mySales', { count: f.salesCount })}</span>
          <span className="text-money-lg font-extrabold tabular">{money(f.salesMinor)}</span>
        </p>
        {data.paymentMethods.map((m) => <div key={m}>{line(paymentName(m, t, country), salesBy(m))}</div>)}
        {f.methods.filter((m) => !data.paymentMethods.includes(m.method) && m.salesMinor !== 0).map((m) => <div key={m.method}>{line(paymentName(m.method, t, country), m.salesMinor)}</div>)}
        {line(t('today.onCredit'), f.creditGivenMinor)}
        {f.collectedMinor !== 0 && line(t('today.collected'), f.collectedMinor)}
        {f.refundsMinor !== 0 && line(t('today.refunds'), f.refundsMinor)}
        {f.expensesMinor !== 0 && line(t('today.expenses'), f.expensesMinor)}
        {staff && f.broughtForwardMinor !== 0 && line(t('today.broughtForward'), f.broughtForwardMinor)}
        {!staff && (
          <p className="mt-1 flex items-baseline justify-between gap-3 border-t border-line pt-2">
            <span className="text-body font-semibold">{t('today.cashInHand')}</span>
            <span className="text-item font-bold tabular">{money(cashInHand)}</span>
          </p>
        )}
      </section>

      {/* The close in effect (owner and manager), with the earlier ones a tap away */}
      {staff && data.inEffect && (
        <>
          <DayCloseCard close={data.inEffect} afterClose={data.afterClose} who={who} timeZone={tz} currency={openBusiness.currency} country={country} />
          {data.closes.length > 1 && <ul className="flex flex-col gap-2">{row('closes', t('close.earlierRow', { count: data.closes.length - 1 }), null, `/today/${day}/closes`)}</ul>}
        </>
      )}

      {/* 2. Profit (owner only) */}
      {role === 'owner' && (
        <section className="flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3">
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-body font-semibold">{t(day === today ? 'today.profitToday' : 'today.profit')}</span>
            <span className="text-money-lg font-extrabold tabular">{money(f.profit.profitMinor)}</span>
          </p>
          <p className="text-secondary text-muted">{t('today.onlyYou')}</p>
          {f.profit.incomplete && (
            <button type="button" onClick={() => navigate('/stock/cost-needed')} className="flex min-h-tap items-center gap-2 text-left text-body font-semibold text-primary">
              <Icon name="warning" size={20} /><span className="flex-1">{t('today.incomplete')}</span><Icon name="chevron" />
            </button>
          )}
          {f.writtenOffMinor !== 0 && (
            <p className="flex items-baseline justify-between gap-3 border-t border-line pt-2 text-body">
              <span>{t('today.writtenOff')}<span className="block text-secondary text-muted">{t('today.notTakenOff')}</span></span>
              <span className="font-semibold tabular">{money(f.writtenOffMinor)}</span>
            </p>
          )}
        </section>
      )}

      {/* 3. Owed to you (today only) */}
      {staff && day === today && debts && (
        <ul className="flex flex-col gap-2">
          {row('owed', <>{t('today.owedToYou')}{toRemind > 0 && <span className="block text-secondary font-normal text-muted">{t('today.toRemind', { count: toRemind })}</span>}</>, money(owed.reduce((sum, c) => sum + c.owesMinor, 0)), toRemind > 0 ? '/customers/remind' : '/customers')}
        </ul>
      )}

      {/* 4. To check (only when there's something) */}
      {checkRows.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('today.toCheck')}</h2>
          <ul className="flex flex-col gap-2">{checkRows.map((r) => row(r.key, <span className="flex items-center gap-2"><Icon name="warning" size={20} className="text-danger" />{r.label}</span>, null, r.to))}</ul>
        </section>
      )}

      {/* 5. The day's lists */}
      <ul className="flex flex-col gap-2">
        {staff && row('people', t('today.byPerson'), f.byPerson.length || null, `/today/${day}/people`)}
        {staff && row('prices', t('today.priceChanges'), data.priceChanges.length || null, `/today/${day}/prices`)}
        {staff && row('stock', t('today.stockLosses'), (data.losses.removals.length + data.losses.shortCounts.length) || null, `/today/${day}/stock`)}
        {row('expenses', t('today.expenses'), money(f.expensesMinor), `/today/${day}/expenses`)}
      </ul>

      {/* The associate's own sales (design.md screen 7) */}
      {!staff && (
        <section className="flex flex-col gap-2">
          <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('today.mySalesList')}</h2>
          {data.sales.length === 0 && <EmptyState icon="bag" message={t('sales.none')} />}
          <ul className="flex flex-col gap-2">
            {data.sales.map((sale) => (
              <li key={sale.id}>
                <button type="button" onClick={() => navigate(`/sell/sales/${sale.id}`)} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
                  <span className="min-w-0 flex-1">
                    <span className="block text-item font-semibold tabular">{sale.receiptNumber} · {formatTime(sale.recordedAt, tz)}</span>
                    {sale.creditMinor > 0 && <span className="block text-secondary text-muted">{t('sales.onCredit')}</span>}
                    {sale.syncState === SYNC_STATE.PENDING && <span className="mt-1 flex"><StatusChip kind="pending" label={t('sync.notSentYet')} /></span>}
                  </span>
                  <span className="text-item font-bold tabular">{money(sale.subtotalMinor)}</span>
                  <Icon name="chevron" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Screen>
  );
}
