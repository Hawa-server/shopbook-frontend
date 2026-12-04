// Owed before Tabova: a debt brought forward from the notebook (FE8 part B, Epic 4 AC27–AC30, Decision 4-8;
// owner and manager). An amount, the date the debt started (today or earlier, never the future: the date
// picker stops at today in the shop's time zone), and an optional note; a confirmation, then saved offline.
// It counts in the balance, Who owes, the debt's age and reminders, never in a day's sales or profit.
// Two ways in: from a customer's page (`/customers/:id/owed-before`), or "Add debts from your notebook"
// (`/customers/notebook`), which also lets you pick or add the customer and then "Save and add another".
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney } from '../../lib/money.js';
import { businessDay, formatDay } from '../../lib/dates.js';
import { useCustomers } from './customerData.js';
import { saveOpeningDebt } from './debtActions.js';
import CustomerSheet from '../sell/CustomerSheet.jsx';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

export default function OwedBeforeScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const country = findCountry(reference, openBusiness?.country);
  const today = businessDay(new Date(serverNow()), openBusiness?.timezone);
  const [chosen, setChosen] = useState(null); // notebook: { id, name, isNew, fields }
  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState('');
  const [since, setSince] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(null);
  const [message, setMessage] = useState(null);
  const notebook = !customerId;
  if (!data) return <FormScreen title={t('owedBefore.title', { app: t('app.name') })} back />;
  const fixed = customerId ? data.customers.find((c) => c.id === customerId) : null;
  const customer = fixed ? { id: fixed.id, name: fixed.name, isNew: false } : chosen;
  const money = (m) => formatMoney(m, openBusiness.currency);

  function review() {
    const found = {};
    if (!customer) found.customer = t('owedBefore.error.customer');
    const r = readMoneyField(amount, openBusiness.currency);
    if (!r.ok) found.amount = t(r.error);
    else if (r.minor < 1) found.amount = t('repay.error.amount');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) found.since = t('owedBefore.error.date');
    else if (since > today) found.since = t('owedBefore.error.future');
    if (note.trim().length > 200) found.note = t('stock.error.noteLong');
    setErrors(found);
    if (Object.keys(found).length) return;
    setConfirm({ amountMinor: r.minor });
  }

  async function save() {
    await saveOpeningDebt(openBusiness.id, {
      customerId: customer.id, amountMinor: confirm.amountMinor, owedSince: since, note: note.trim(), userId: me.user.id,
      newCustomer: customer.isNew ? { customerId: customer.id, fields: customer.fields } : null,
    });
    const done = t('owedBefore.done', { name: customer.name, amount: money(confirm.amountMinor) });
    setConfirm(null);
    if (!notebook) return navigate(`/customers/${customer.id}`, { replace: true });
    // Notebook: ready for the next one.
    setMessage(done); setChosen(null); setAmount(''); setSince(''); setNote('');
  }

  return (
    <FormScreen
      title={notebook ? t('owedBefore.notebookTitle') : t('owedBefore.title', { app: t('app.name') })}
      subtitle={customer?.name}
      back
      onSubmit={review}
      actions={<Button type="submit" full>{notebook ? t('owedBefore.saveAndNext') : t('common.save')}</Button>}
    >
      {message && <Banner tone="success">{message}</Banner>}
      <p className="text-body text-ink-2">{t('owedBefore.hint')}</p>
      {notebook && (
        <FormSection>
          {customer ? (
            <p className="text-item font-semibold">{customer.name}</p>
          ) : null}
          <Button variant="secondary" full onClick={() => setPicking(true)}>{customer ? t('sell.customer.change') : t('sell.customer.choose')}</Button>
          {errors.customer && <Banner tone="danger">{errors.customer}</Banner>}
        </FormSection>
      )}
      <FormSection>
        <MoneyField label={t('owedBefore.amount')} currency={openBusiness.currency} value={amount} onChange={setAmount} error={errors.amount} />
        <Field label={t('owedBefore.since')} hint={t('owedBefore.sinceHint')} type="date" max={today} value={since} onChange={(e) => setSince(e.target.value)} error={errors.since} />
        <Field label={t('stock.note')} hint={t('field.optional')} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} maxLength={200} autoComplete="off" />
      </FormSection>

      {picking && (
        <CustomerSheet customers={data.customers} outbox={data.outbox} currency={openBusiness.currency} country={country} defaultLanguage={data.settings.defaultLanguage ?? 'en'}
          onChoose={(c) => { setChosen(c); setPicking(false); setMessage(null); }} onClose={() => setPicking(false)} />
      )}
      {confirm && (
        <ConfirmSheet title={t('owedBefore.confirmTitle')} confirmLabel={t('owedBefore.confirm')} note={t('owedBefore.permanent')} onConfirm={save} onClose={() => setConfirm(null)}>
          <p className="text-body font-semibold">{t('owedBefore.confirmLine', { name: customer.name, amount: money(confirm.amountMinor), since: formatDay(`${since}T12:00:00Z`, 'UTC', dateNames(t)) })}</p>
          {note.trim() && <p className="text-secondary text-muted">{note.trim()}</p>}
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
