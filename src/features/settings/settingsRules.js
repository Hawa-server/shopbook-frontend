// The rules for Business settings (FE13 part A, Epic 0 AC45; api.md settings.update), as plain functions:
// no React, no Dexie, tested in settingsRules.test.js.
//
// Settings are an EDITABLE record ("last change received wins, with history"): the phone sends only the fields
// that changed, with the version it started from. Only the owner can change them (staff see them read-only).

import { formatMoneyPlain } from '../../lib/money.js';
import { readMoneyField } from '../../components/MoneyField.jsx';

// What the form starts from: the settings as shown (the server's plus this phone's unsent changes).
export function formFrom(settings, currency) {
  const minor = settings.defaultCreditLimitMinor;
  return {
    businessName: settings.businessName ?? '',
    receiptPhone: settings.receiptPhone ?? '',
    receiptNote: settings.receiptNote ?? '',
    defaultLanguage: settings.defaultLanguage ?? 'en',
    paymentMethods: [...(settings.paymentMethods ?? ['cash'])],
    lowStockThreshold: String(settings.lowStockThreshold ?? 3),
    returnPeriodDays: String(settings.returnPeriodDays ?? 7),
    defaultCreditLimit: minor == null ? '' : formatMoneyPlain(minor, currency),
  };
}

const tidy = (text) => String(text ?? '').trim().replace(/\s+/g, ' ');
const wholeNumber = (text, max) => (/^\d+$/.test(String(text).trim()) && Number(text) <= max ? Number(text) : null);

// The changes to send (only fields that differ from `settings`) and what's wrong, as { field: dictionary key }.
// `settings`: what the person STARTED from, not the latest copy: a change that arrived from the owner's other
// phone meanwhile must never be sent back as if it had been undone here.
// `countryMethods`: the payment-method codes offered in the business's country, in their order.
export function settingsChanges(settings, form, { currency, countryMethods }) {
  const problems = {};
  const next = {};
  const name = tidy(form.businessName);
  if (!name || name.length > 60) problems.businessName = 'settings.error.name';
  else next.businessName = name;
  const phone = tidy(form.receiptPhone);
  if (phone.length > 20) problems.receiptPhone = 'settings.error.phone';
  else next.receiptPhone = phone || null;
  const note = tidy(form.receiptNote);
  if (note.length > 120) problems.receiptNote = 'settings.error.note';
  else next.receiptNote = note || null;
  next.defaultLanguage = form.defaultLanguage;
  // Ways to pay: at least one always on, in the country's order.
  const methods = countryMethods.filter((m) => form.paymentMethods.includes(m));
  if (methods.length === 0) problems.paymentMethods = 'settings.error.methods';
  else next.paymentMethods = methods;
  const low = wholeNumber(form.lowStockThreshold, 100000);
  if (low == null) problems.lowStockThreshold = 'settings.error.low';
  else next.lowStockThreshold = low;
  const days = wholeNumber(form.returnPeriodDays, 365);
  if (days == null) problems.returnPeriodDays = 'settings.error.days';
  else next.returnPeriodDays = days;
  const limit = readMoneyField(form.defaultCreditLimit, currency, { optional: true });
  if (!limit.ok) problems.defaultCreditLimit = limit.error;
  else next.defaultCreditLimitMinor = limit.minor;

  const changes = {};
  for (const [key, value] of Object.entries(next)) {
    let before = settings[key] ?? null;
    // The same ways to pay in another order isn't a change.
    if (key === 'paymentMethods') before = [...countryMethods.filter((m) => (before ?? []).includes(m))];
    if (JSON.stringify(before) !== JSON.stringify(value)) changes[key] = value;
  }
  return { changes, problems };
}

// The ways to pay being switched OFF by these changes (to warn that offline phones may still record them).
export const methodsSwitchedOff = (settings, changes) =>
  changes.paymentMethods ? (settings.paymentMethods ?? []).filter((m) => !changes.paymentMethods.includes(m)) : [];
