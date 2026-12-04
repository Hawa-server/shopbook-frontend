// Words for payments and receipts (FE7): a payment method's name in the person's language (the app's own
// word when it has one, else the name GET /api/reference gives for the business's country, e.g. "MoMo").
import { hasText } from '../../i18n/translate.js';

export function paymentName(code, t, country) {
  if (hasText(`payment.${code}`)) return t(`payment.${code}`);
  return country?.paymentMethods?.find((m) => m.code === code)?.name ?? code;
}
