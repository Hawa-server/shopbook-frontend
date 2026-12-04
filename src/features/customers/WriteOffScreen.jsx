// Write off a debt (FE8 part B, Epic 4 AC22–AC23, Decision 4-1; the OWNER only): an amount (at most what the
// phone shows owed), a reason (Moved away, Died, Disputed, Other with a note), a confirmation, then saved
// offline as a permanent record. It counts as a loss in the owner's figures. A wrong one is reversed in full
// from the customer's page (AC23b), never edited.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatMoney, formatMoneyPlain } from '../../lib/money.js';
import { useCustomers } from './customerData.js';
import { saveWriteOff } from './debtActions.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

// api.md write-off `reason` values, in the order people see them.
const REASONS = ['moved', 'died', 'disputed', 'other'];

export default function WriteOffScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { openBusiness, me } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(null);
  if (!data) return <FormScreen title={t('writeOff.title')} back />;
  const customer = data.customers.find((c) => c.id === customerId);
  if (!customer) return <FormScreen title={t('writeOff.title')} back><Banner tone="info">{t('product.notFound')}</Banner></FormScreen>;
  const currency = openBusiness.currency;
  const money = (m) => formatMoney(m, currency);

  function review() {
    const found = {};
    const r = readMoneyField(amount, currency);
    if (!r.ok) found.amount = t(r.error);
    else if (r.minor < 1) found.amount = t('repay.error.amount');
    else if (r.minor > customer.owesMinor) found.amount = t('writeOff.error.more', { name: customer.name, amount: money(Math.max(customer.owesMinor, 0)) });
    if (!reason) found.reason = t('stock.error.chooseReason');
    if (reason === 'other' && !note.trim()) found.note = t('stock.error.noteRequired');
    if (note.trim().length > 200) found.note = t('stock.error.noteLong');
    setErrors(found);
    if (Object.keys(found).length) return;
    setConfirm({ amountMinor: r.minor });
  }

  async function save() {
    await saveWriteOff(openBusiness.id, { customerId: customer.id, amountMinor: confirm.amountMinor, reason, note: note.trim(), userId: me.user.id });
    navigate(`/customers/${customer.id}`, { replace: true });
  }

  return (
    <FormScreen title={t('writeOff.title')} subtitle={customer.name} back onSubmit={review} actions={<Button type="submit" full>{t('writeOff.title')}</Button>}>
      <p className="text-body">{t('repay.owesNow', { name: customer.name, amount: money(Math.max(customer.owesMinor, 0)) })}</p>
      <FormSection>
        <MoneyField label={t('writeOff.amount')} currency={currency} value={amount} onChange={setAmount} error={errors.amount} />
        {customer.owesMinor > 0 && (
          <Button variant="secondary" size="sm" onClick={() => setAmount(formatMoneyPlain(customer.owesMinor, currency).replaceAll(currency.groupSeparator, ''))}>{t('writeOff.all')}</Button>
        )}
        <ChoiceButtons label={t('stock.reasonLabel')} options={REASONS} value={reason} onChange={setReason} labelOf={(r) => t(`writeOff.reason.${r}.label`)} error={errors.reason} />
        <Field label={t('stock.note')} hint={reason === 'other' ? undefined : t('field.optional')} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} maxLength={200} autoComplete="off" />
      </FormSection>
      {confirm && (
        <ConfirmSheet title={t('writeOff.confirmTitle')} confirmLabel={t('writeOff.title')} note={t('writeOff.permanent')} onConfirm={save} onClose={() => setConfirm(null)}>
          <p className="text-body font-semibold">{t('writeOff.confirmLine', { name: customer.name, amount: money(confirm.amountMinor), reason: t(`writeOff.reason.${reason}.label`) })}</p>
          {note.trim() && <p className="text-secondary text-muted">{note.trim()}</p>}
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
