// The ONE place that opens WhatsApp or the SMS app (docs/app-plan.md "Customer messages"): it opens with the
// message ready, in this same window (no pop-ups, which also keeps it working in the Play Store app), and the
// person taps Send there. Nothing is ever sent by itself.
// In the PRACTICE SHOP nothing opens, even for a number typed while practising (owner's decision, 4 Dec 2026):
// a practice message must never reach a real person. The message is shown as a preview instead.
// sendMessage.test.js fails if any other file opens WhatsApp or SMS itself.

const whatsAppLink = (e164, text) => `https://wa.me/${e164.replace(/^\+/, '')}?text=${encodeURIComponent(text)}`;
const smsLink = (e164, text) => `sms:${e164}?body=${encodeURIComponent(text)}`;
const goTo = (url) => { window.location.href = url; };

// Sends a customer a message from `business`. Returns true when WhatsApp or SMS was opened, false in the
// practice shop (then the screen shows the preview).
export function openCustomerMessage({ business, channel, e164, text }, go = goTo) {
  if (business.isPractice) return false;
  go(channel === 'whatsapp' ? whatsAppLink(e164, text) : smsLink(e164, text));
  return true;
}

// Help → Report a problem: to the app's support, not a customer, so it works in the practice shop too.
export const openSupportMessage = (number, text, go = goTo) => go(whatsAppLink(number, text));
