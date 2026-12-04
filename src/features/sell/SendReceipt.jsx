// Send receipt (FE7 part B, Epic 3 AC21; design.md §7.2): "Send receipt on WhatsApp" (main) and "Send by SMS".
// The receipt is written in the customer's language, or the business's default language when the sale has no
// customer (owner's decision, 21 Nov 2026). The buttons, the typed number and the practice shop's preview are
// shared with every other message to a customer (SendToCustomer.jsx).
import { useT } from '../../i18n/t.js';
import SendToCustomer from '../customers/SendToCustomer.jsx';
import { receiptText } from './receiptText.js';
import { paymentName } from './receiptWords.js';

// `customer`: the sale's customer row (or null); `settings`, `business`, `country` for the receipt text.
export default function SendReceipt({ sale, customer, settings, business, country }) {
  const { t } = useT();
  const language = customer?.language ?? settings.defaultLanguage ?? 'en';
  return (
    <SendToCustomer
      customer={customer}
      country={country}
      whatsAppLabel={t('sell.sendWhatsApp')}
      smsLabel={t('sell.sendSms')}
      text={() => receiptText(sale, { language, business, settings, paymentName: (code, tt) => paymentName(code, tt, country) })}
    />
  );
}
