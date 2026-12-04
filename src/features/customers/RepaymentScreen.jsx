// Record a repayment (FE8 part A, Epic 4 AC11–AC13, AC24; everyone: Decision F-17). An amount (Pays
// everything fills in what the phone shows owed), Cash or MoMo (only the business's switched-on methods),
// an optional note (e.g. a MoMo reference). The confirmation says it in words with the customer's NAME
// (never "she"): "Ama pays GH₵ 50.00 by MoMo. Ama will then owe GH₵ 70.00."
// More than the phone shows owed is NOT blocked (the owner's decision of 25 Nov 2026; Decision 4-5): it
// warns "This phone shows Ama owes GH₵ 120.00. Record GH₵ 150.00 anyway? The extra GH₵ 30.00 becomes credit."
// and saves on confirm; the server saves it and flags it overpaid. Saved offline with a receipt number.

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney, formatMoneyPlain } from '../../lib/money.js';
import { paymentName } from '../sell/receiptWords.js';
import { useCustomers } from './customerData.js';
import { NotRegisteredError, saveRepayment } from './debtActions.js';
import { repaymentCheck } from './debtRules.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

export default function RepaymentScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(null);
  const [formError, setFormError] = useState(null);
  const currency = openBusiness?.currency;
  const country = findCountry(reference, openBusiness?.country);

  if (!data) return <FormScreen title={t('repay.record')} back />;
  const customer = data.customers.find((c) => c.id === customerId);
  if (!customer) return <FormScreen title={t('repay.record')} back><Banner tone="info">{t('product.notFound')}</Banner></FormScreen>;
  const methods = (data.settings.paymentMethods ?? openBusiness?.paymentMethods ?? ['cash']).filter((m) => m === 'cash' || m === 'mobile_money');
  const chosen = methods.length === 1 ? methods[0] : method;
  const money = (minor) => formatMoney(minor, currency);

  function review() {
    const found = {};
    const r = readMoneyField(amount, currency);
    if (!r.ok) found.amount = t(r.error);
    else if (r.minor < 1) found.amount = t('repay.error.amount');
    if (!chosen) found.method = t('sell.error.choosePayment');
    if (note.trim().length > 200) found.note = t('stock.error.noteLong');
    setErrors(found);
    if (Object.keys(found).length) return;
    setConfirm({ amountMinor: r.minor, ...repaymentCheck(r.minor, customer.owesMinor) });
  }

  async function save() {
    try {
      const { repaymentId } = await saveRepayment(openBusiness.id, { customerId: customer.id, amountMinor: confirm.amountMinor, method: chosen, note: note.trim(), userId: me.user.id });
      navigate(`/customers/${customer.id}/repayments/${repaymentId}`, { replace: true });
    } catch (error) {
      setConfirm(null);
      setFormError(error instanceof NotRegisteredError ? t('sell.registerFirst') : t('errors.unexpected'));
    }
  }

  const after = confirm?.owesAfterMinor ?? 0;
  return (
    <FormScreen
      title={t('repay.record')}
      subtitle={customer.name}
      back
      onSubmit={review}
      actions={
        <>
          {formError && <Banner tone="danger">{formError}</Banner>}
          <Button type="submit" full>{t('sell.continue')}</Button>
        </>
      }
    >
      <p className="text-body">
        {customer.owesMinor > 0 ? t('repay.owesNow', { name: customer.name, amount: money(customer.owesMinor) }) : customer.owesMinor < 0 ? t('customers.shopOwes', { name: customer.name, amount: money(-customer.owesMinor) }) : t('repay.owesNothing', { name: customer.name })}
        {customer.updating ? ` · ${t('sell.customer.updating')}` : ''}
      </p>
      <FormSection>
        <MoneyField label={t('repay.amount')} currency={currency} value={amount} onChange={(v) => { setAmount(v); setErrors({}); }} error={errors.amount} />
        {customer.owesMinor > 0 && (
          <Button variant="secondary" size="sm" onClick={() => setAmount(formatMoneyPlain(customer.owesMinor, currency).replaceAll(currency.groupSeparator, ''))}>
            {t('repay.everything')}
          </Button>
        )}
        {methods.length > 1 && <ChoiceButtons label={t('sell.howPaid')} options={methods} value={method} onChange={setMethod} labelOf={(m) => paymentName(m, t, country)} error={errors.method} />}
        <Field label={t('stock.note')} hint={t('repay.noteHint')} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} maxLength={200} autoComplete="off" />
      </FormSection>

      {confirm && (
        <ConfirmSheet
          title={t('repay.confirmTitle')}
          confirmLabel={t('repay.confirm')}
          note={t('repay.permanent')}
          warning={confirm.overMinor > 0 ? t('repay.over', { name: customer.name, owes: money(Math.max(customer.owesMinor, 0)), amount: money(confirm.amountMinor), extra: money(confirm.overMinor) }) : null}
          onConfirm={save}
          onClose={() => setConfirm(null)}
        >
          <p className="text-body font-semibold">
            {t('repay.confirmLine', { name: customer.name, amount: money(confirm.amountMinor), method: paymentName(chosen, t, country) })}{' '}
            {after > 0 ? t('repay.willOwe', { name: customer.name, amount: money(after) }) : after < 0 ? t('repay.willBeInCredit', { name: customer.name, amount: money(-after) }) : t('repay.willOweNothing', { name: customer.name })}
          </p>
          {note.trim() && <p className="text-secondary text-muted">{note.trim()}</p>}
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
