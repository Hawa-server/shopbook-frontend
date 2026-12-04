// The Customers tab (FE8 part A, Epic 4 AC1, AC4, AC7, AC19): find a customer by name or phone number as you
// type (offline, fast with 2,000 customers), each with what they owe or are owed in words and "Updating…"
// while this phone has unsent records for them, and Add customer (anyone). Hidden customers aren't listed.
// Owner and managers also get, at the top (part B): Who owes with the total, Remind today with how many are
// due (the reminder rule, offline), and "Add debts from your notebook" while the shop has none yet.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatPhoneLocal } from '../../lib/phone.js';
import { searchCustomers } from '../sell/customerRules.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney } from '../../lib/money.js';
import { remindToday } from '../../lib/reminderRule.js';
import { useCustomers } from './customerData.js';
import BalanceChips from './BalanceChips.jsx';
import Screen from '../../components/Screen.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

const PAGE = 50;

export default function CustomersScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const country = findCountry(reference, openBusiness?.country);
  const found = useMemo(() => (data ? searchCustomers(data.customers, query) : []), [data, query]);
  const add = <Button full onClick={() => navigate('/customers/new')}>{t('customers.add')}</Button>;

  if (!data) return <Screen title={t('customers.title')} subtitle={openBusiness?.name} action={add} />;
  const canManage = openBusiness?.role === 'owner' || openBusiness?.role === 'manager';
  const owing = data.customers.filter((c) => !c.isHidden && c.owesMinor > 0);
  const totalOwed = owing.reduce((sum, c) => sum + c.owesMinor, 0);
  const dueCount = canManage ? remindToday(data.customers, data.remindersFor, new Date(serverNow()), openBusiness.timezone).length : 0;
  const row = (icon, text, to, tone = '') => (
    <button type="button" onClick={() => navigate(to)} className={`flex min-h-tap items-center gap-3 rounded-card px-4 py-3 text-left font-semibold ${tone || 'bg-paper text-ink active:bg-primary-soft'}`}>
      <Icon name={icon} />
      <span className="flex-1">{text}</span>
      <Icon name="chevron" />
    </button>
  );
  return (
    <Screen title={t('customers.title')} subtitle={openBusiness?.name} action={add}>
      {canManage && row('wallet', t('owes.row', { amount: formatMoney(totalOwed, openBusiness.currency) }), '/customers/owing')}
      {canManage && dueCount > 0 && row('clock', t('remind.row', { count: dueCount }), '/customers/remind', 'bg-low-soft text-low')}
      {canManage && data.openingDebts.length === 0 && row('people', t('owedBefore.notebookRow'), '/customers/notebook')}
      <Field label={t('sell.customer.find')} value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} type="search" autoComplete="off" />
      {found.length === 0 ? (
        <EmptyState icon="people" message={query.trim() ? t('sell.customer.none') : t('customers.empty')} />
      ) : (
        <ul className="flex flex-col gap-2">
          {found.slice(0, shown).map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => navigate(`/customers/${c.id}`)} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
                <span className="min-w-0 flex-1">
                  <span className="block text-item font-semibold">{c.name}</span>
                  {(c.phone || c.typedPhone) && <span className="block text-secondary text-muted tabular">{c.phone ? formatPhoneLocal(c.phone, country) : c.typedPhone}</span>}
                  <span className="mt-1 flex"><BalanceChips owesMinor={c.owesMinor} updating={c.updating} currency={openBusiness.currency} /></span>
                </span>
                <Icon name="chevron" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length > shown && <Button variant="secondary" full onClick={() => setShown((n) => n + PAGE)}>{t('stock.showMore')}</Button>}
    </Screen>
  );
}
