// Repayment saved (FE8 part A, Epic 4 AC11, AC14): "Repayment saved: K7M-0043", "Saved on this phone ·
// sends when online" until sent, what was paid and what's owed now, Send receipt on WhatsApp (main) or by
// SMS in the CUSTOMER's language (a number can be typed if none is saved; it isn't kept), and Done.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { getBusinessDb } from '../../db/businessDb.js';
import { formatMoney } from '../../lib/money.js';
import { typedToE164 } from '../../lib/phone.js';
import { SYNC_STATE } from '../../sync/records.js';
import { paymentName } from '../sell/receiptWords.js';
import { smsLink, whatsAppLink } from '../sell/receiptText.js';
import { useCustomers } from './customerData.js';
import { repaymentText } from './repaymentText.js';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Sheet from '../../components/Sheet.jsx';
import Field from '../../components/Field.jsx';
import Icon from '../../components/Icon.jsx';
import StatusChip from '../../components/StatusChip.jsx';

export default function RepaymentSavedScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { customerId, repaymentId } = useParams();
  const { openBusiness, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const repayment = useLiveQuery(async () => (openBusiness?.id ? (await getBusinessDb(openBusiness.id).repayments.get(repaymentId)) ?? null : null), [openBusiness?.id, repaymentId]);
  const [asking, setAsking] = useState(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState(null);
  const country = findCountry(reference, openBusiness?.country);
  const currency = openBusiness?.currency;
  if (!data || repayment === undefined) return <Screen title={t('repay.title')} />;
  const customer = data.customers.find((c) => c.id === customerId);
  if (!repayment || !customer) return <Screen title={t('repay.title')} back><Banner tone="info">{t('product.notFound')}</Banner></Screen>;

  // Opens WhatsApp or SMS with the receipt in the customer's language (same window: no pop-ups).
  function open(channel, e164) {
    const text = repaymentText(repayment, {
      language: customer.language ?? data.settings.defaultLanguage ?? 'en', business: openBusiness, settings: data.settings,
      customerName: customer.name, owesAfterMinor: customer.owesMinor,
      reversesReceipt: data.originals.repayments.get(repayment.correctsRepaymentId)?.receiptNumber,
      paymentName: (code, tt) => paymentName(code, tt, country),
    });
    window.location.href = channel === 'whatsapp' ? whatsAppLink(e164, text) : smsLink(e164, text);
  }
  const saved = customer.phone ?? (customer.typedPhone ? typedToE164(customer.typedPhone, country) : null);
  const start = (channel) => (saved ? open(channel, saved) : setAsking(channel));

  return (
    <Screen title={t('repay.title')} subtitle={customer.name} action={<Button variant="secondary" full onClick={() => navigate(`/customers/${customer.id}`, { replace: true })}>{t('repay.done')}</Button>}>
      <div role="status" className="flex flex-col items-center gap-2 py-2 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-paid-soft text-paid"><Icon name="check" size={36} /></span>
        <p className="text-title font-bold">{t('repay.saved', { receipt: repayment.receiptNumber.replace('-', '‑') })}</p>
        {repayment.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sell.savedOffline')} />}
      </div>
      <section className="flex flex-col gap-2 rounded-summary bg-paper p-4 text-center">
        <p className="text-money-lg font-extrabold tabular">{formatMoney(repayment.amountMinor, currency)}</p>
        <p className="text-body">{paymentName(repayment.method, t, country)}</p>
        <p className="text-body font-semibold">
          {customer.owesMinor > 0 ? t('repay.owesNow', { name: customer.name, amount: formatMoney(customer.owesMinor, currency) }) : customer.owesMinor < 0 ? t('customers.shopOwes', { name: customer.name, amount: formatMoney(-customer.owesMinor, currency) }) : t('repay.owesNothing', { name: customer.name })}
        </p>
      </section>
      <Button full onClick={() => start('whatsapp')}>{t('sell.sendWhatsApp')}</Button>
      <Button variant="secondary" full onClick={() => start('sms')}>{t('sell.sendSms')}</Button>
      {asking && (
        <Sheet open title={t('sell.whichNumber')} onClose={() => setAsking(null)} footer={<Button full onClick={() => { const e = typedToE164(typed, country); if (!e) return setError(t('errors.field.phone')); setAsking(null); open(asking, e); }}>{t('sell.openToSend')}</Button>}>
          <Field label={t('sell.customer.phone')} hint={t('sell.numberHint')} value={typed} onChange={(e) => { setTyped(e.target.value); setError(null); }} error={error} type="tel" inputMode="tel" autoComplete="off" />
        </Sheet>
      )}
    </Screen>
  );
}
