// Send receipt (FE7 part B, Epic 3 AC21; design.md §7.2): "Send receipt on WhatsApp" (main) and "Send by
// SMS". The receipt is written in the customer's language, or the business's default language when the sale
// has no customer (owner's decision, 21 Nov 2026). With no saved phone number, the person types one; it's
// used for this message only and never stored. WhatsApp or the SMS app opens with the message ready, and
// the person taps Send there: nothing is sent automatically (app plan "Customer messages").

import { useState } from 'react';
import { useT } from '../../i18n/t.js';
import { typedToE164 } from '../../lib/phone.js';
import { receiptText, smsLink, whatsAppLink } from './receiptText.js';
import { paymentName } from './receiptWords.js';
import Button from '../../components/Button.jsx';
import Sheet from '../../components/Sheet.jsx';
import Field from '../../components/Field.jsx';

// `customer`: the sale's customer row (or null); `settings`, `business`, `country` for the receipt text.
export default function SendReceipt({ sale, customer, settings, business, country }) {
  const { t } = useT();
  const [asking, setAsking] = useState(null); // 'whatsapp' | 'sms' while asking for a number
  const [typed, setTyped] = useState('');
  const [error, setError] = useState(null);
  const savedNumber = customer?.phone ?? (customer?.typedPhone ? typedToE164(customer.typedPhone, country) : null);
  const language = customer?.language ?? settings.defaultLanguage ?? 'en';

  // Opens WhatsApp or the SMS app with the receipt ready (in this same window: no pop-ups or new tabs,
  // which also keeps it working in the Play Store app).
  function open(channel, e164) {
    const text = receiptText(sale, { language, business, settings, paymentName: (code, tt) => paymentName(code, tt, country) });
    window.location.href = channel === 'whatsapp' ? whatsAppLink(e164, text) : smsLink(e164, text);
  }
  function start(channel) {
    if (savedNumber) return open(channel, savedNumber);
    setAsking(channel);
  }
  function sendTyped() {
    const e164 = typedToE164(typed, country);
    if (!e164) return setError(t('errors.field.phone'));
    setAsking(null);
    open(asking, e164);
  }

  return (
    <div className="flex flex-col gap-2">
      <Button full onClick={() => start('whatsapp')}>{t('sell.sendWhatsApp')}</Button>
      <Button variant="secondary" full onClick={() => start('sms')}>{t('sell.sendSms')}</Button>
      {asking && (
        <Sheet open title={t('sell.whichNumber')} onClose={() => setAsking(null)} footer={<Button full onClick={sendTyped}>{t('sell.openToSend')}</Button>}>
          <Field label={t('sell.customer.phone')} hint={t('sell.numberHint')} value={typed} onChange={(e) => { setTyped(e.target.value); setError(null); }} error={error} type="tel" inputMode="tel" autoComplete="off" />
        </Sheet>
      )}
    </div>
  );
}
