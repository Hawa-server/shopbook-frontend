// WhatsApp (main) and SMS buttons that open a message to a customer ready to send: sale, repayment, return and
// exchange receipts, reminders and balances. With no saved number, one can be typed for this message only (it
// isn't kept). `customer` may be null (a sale without one). `text()` builds the message when it's needed.
// `beforeOpen(channel)` runs first and is awaited (a reminder must be saved BEFORE the page leaves for WhatsApp).
// In the practice shop nothing opens (lib/sendMessage.js): the message is shown as a preview, and `beforeOpen`
// runs when the preview is closed (recording a reminder takes the customer off the list, preview and all).
import { useState } from 'react';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { typedToE164 } from '../../lib/phone.js';
import { openCustomerMessage } from '../../lib/sendMessage.js';
import Banner from '../../components/Banner.jsx';
import Button from '../../components/Button.jsx';
import Sheet from '../../components/Sheet.jsx';
import Field from '../../components/Field.jsx';

export default function SendToCustomer({ customer, country, text, whatsAppLabel, smsLabel, beforeOpen, compact = false }) {
  const { t } = useT();
  const { openBusiness } = useAuth();
  const [asking, setAsking] = useState(null); // 'whatsapp' | 'sms' while asking for a number
  const [typed, setTyped] = useState('');
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null); // practice shop: { channel, text }
  const saved = customer?.phone ?? (customer?.typedPhone ? typedToE164(customer.typedPhone, country) : null);

  async function open(channel, e164) {
    const message = text();
    if (openBusiness.isPractice) return setPreview({ channel, text: message });
    if (beforeOpen) await beforeOpen(channel);
    openCustomerMessage({ business: openBusiness, channel, e164, text: message });
  }
  const start = (channel) => (saved ? open(channel, saved) : setAsking(channel));

  // Uses the number just typed.
  function sendTyped() {
    const e164 = typedToE164(typed, country);
    if (!e164) return setError(t('errors.field.phone'));
    setAsking(null);
    open(asking, e164);
  }
  function closePreview() {
    const { channel } = preview;
    setPreview(null);
    beforeOpen?.(channel);
  }

  return (
    <div className={compact ? 'grid grid-cols-2 gap-2' : 'flex flex-col gap-2'}>
      <Button size={compact ? 'sm' : undefined} full onClick={() => start('whatsapp')}>{whatsAppLabel}</Button>
      <Button size={compact ? 'sm' : undefined} variant="secondary" full onClick={() => start('sms')}>{smsLabel}</Button>
      {asking && (
        <Sheet open title={t('sell.whichNumber')} onClose={() => setAsking(null)} footer={<Button full onClick={sendTyped}>{t('sell.openToSend')}</Button>}>
          <Field label={t('sell.customer.phone')} hint={t('sell.numberHint')} value={typed} onChange={(e) => { setTyped(e.target.value); setError(null); }} error={error} type="tel" inputMode="tel" autoComplete="off" />
        </Sheet>
      )}
      {preview && (
        <Sheet open title={t('practice.previewTitle')} onClose={closePreview} footer={<Button full onClick={closePreview}>{t('common.close')}</Button>}>
          <div className="flex flex-col gap-3">
            <Banner tone="info">{t('practice.notSent')}</Banner>
            <p className="whitespace-pre-wrap break-words rounded-card bg-ground p-4 text-body">{preview.text}</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}
