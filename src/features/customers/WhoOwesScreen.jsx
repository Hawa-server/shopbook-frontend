// Who owes (FE8 part B, Epic 4 AC17–AC19, AC25; owner and manager only). The total owed at the top, then every
// customer who owes, sorted by Most owed or Owed longest, each with the amount and how long ("12 days"),
// "Over limit" and "30+ days" in words; below, customers in credit (the shop owes them). Figures are the
// server's with this phone's unsent records on top ("Updating…"). Sales associates never see this list.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { serverNow } from '../../api/clock.js';
import { formatMoney } from '../../lib/money.js';
import { businessDay } from '../../lib/dates.js';
import { daysBetween } from '../../lib/reminderRule.js';
import { useCustomers } from './customerData.js';
import BalanceChips from './BalanceChips.jsx';
import Screen from '../../components/Screen.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

export default function WhoOwesScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const [sort, setSort] = useState('most');
  if (!data) return <Screen title={t('owes.title')} back />;
  const tz = openBusiness.timezone;
  const today = businessDay(new Date(serverNow()), tz);
  const daysOf = (c) => (c.oldestUnpaidAt ? daysBetween(businessDay(c.oldestUnpaidAt, tz), today) : null);
  const owing = data.customers.filter((c) => !c.isHidden && c.owesMinor > 0);
  owing.sort(sort === 'most' ? (a, b) => b.owesMinor - a.owesMinor || a.name.localeCompare(b.name) : (a, b) => (daysOf(b) ?? -1) - (daysOf(a) ?? -1) || b.owesMinor - a.owesMinor);
  const inCredit = data.customers.filter((c) => !c.isHidden && c.owesMinor < 0);
  const total = owing.reduce((sum, c) => sum + c.owesMinor, 0);
  const money = (m) => formatMoney(m, openBusiness.currency);

  const row = (c) => {
    const days = daysOf(c);
    return (
      <li key={c.id}>
        <button type="button" onClick={() => navigate(`/customers/${c.id}`)} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
          <span className="min-w-0 flex-1">
            <span className="block text-item font-semibold">{c.name}</span>
            {days != null && c.owesMinor > 0 && <span className="block text-secondary text-muted">{t('owes.days', { count: days })}</span>}
            <span className="mt-1 flex flex-wrap gap-1.5">
              {c.creditLimitMinor != null && c.owesMinor > c.creditLimitMinor && <StatusChip kind="attention" label={t('owes.overLimit')} />}
              {days != null && days >= 30 && c.owesMinor > 0 && <StatusChip kind="low" label={t('owes.thirtyPlus')} />}
              {c.updating && <StatusChip kind="pending" label={t('sell.customer.updating')} />}
              {c.owesMinor < 0 && <BalanceChips owesMinor={c.owesMinor} updating={false} currency={openBusiness.currency} />}
            </span>
          </span>
          <span className="text-item font-bold tabular">{money(Math.abs(c.owesMinor))}</span>
          <Icon name="chevron" />
        </button>
      </li>
    );
  };

  return (
    <Screen title={t('owes.title')} subtitle={openBusiness.name} back>
      <section className="flex flex-col gap-1 rounded-summary bg-paper p-4">
        <span className="text-secondary text-muted">{t('owes.total', { count: owing.length })}</span>
        <span className="text-money-xl font-extrabold tabular">{money(total)}</span>
      </section>
      <div role="group" aria-label={t('owes.sort')} className="grid grid-cols-2 gap-2">
        {['most', 'longest'].map((s) => (
          <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={`min-h-tap rounded-input border-[1.5px] font-bold ${sort === s ? 'border-primary bg-primary text-paper' : 'border-input-line bg-paper text-ink'}`}>
            {t(`owes.sort.${s}`)}
          </button>
        ))}
      </div>
      {owing.length === 0 ? <EmptyState icon="people" message={t('owes.none')} /> : <ul className="flex flex-col gap-2">{owing.map(row)}</ul>}
      {inCredit.length > 0 && (
        <>
          <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('owes.inCredit')}</h2>
          <ul className="flex flex-col gap-2">{inCredit.map(row)}</ul>
        </>
      )}
    </Screen>
  );
}
