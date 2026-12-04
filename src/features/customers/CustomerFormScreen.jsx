// Add or edit a customer (FE8 part A, Epic 4 AC1–AC3, AC5, AC6, AC8, AC9).
// - Adding: anyone; name (required, up to 80 characters), an optional phone number, and their language for
//   receipts and messages (defaults to the business's). Saved at once, offline too.
// - Editing: owner and manager only (associates never see Edit; the server refuses it anyway). The credit
//   limit, or "No limit", is the OWNER's only (AC9); hiding is allowed only when they owe nothing (AC6).
// - Same phone number as another customer (AC3): "Ama Mensah already has this number", with Open Ama
//   Mensah or Save anyway (family members share phones). The server checks again and warns too.
// The phone number is read with the business's country before saving ("Enter a valid mobile number…").

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { LANGUAGE_TAGS } from '../../i18n/languages.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney, formatMoneyPlain } from '../../lib/money.js';
import { formatPhoneLocal, typedToE164 } from '../../lib/phone.js';
import { useCustomers } from './customerData.js';
import { saveCustomer } from './debtActions.js';
import { samePhone } from './debtRules.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import Checkbox from '../../components/Checkbox.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

export default function CustomerFormScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { openBusiness, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const country = findCountry(reference, openBusiness?.country);
  const currency = openBusiness?.currency;
  const isOwner = openBusiness?.role === 'owner';
  const existing = customerId ? data?.customers.find((c) => c.id === customerId) : null;
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [duplicate, setDuplicate] = useState(null); // the other customer with this number, once warned
  const [busy, setBusy] = useState(false);

  if (!data || (customerId && !existing)) return <FormScreen title={customerId ? t('customers.edit') : t('customers.add')} back />;
  const money = (minor) => (minor == null ? '' : formatMoneyPlain(minor, currency).replaceAll(currency.groupSeparator, ''));
  const shown = form ?? {
    name: existing?.name ?? '',
    phone: existing ? (existing.phone ? formatPhoneLocal(existing.phone, country) : existing.typedPhone ?? '') : '',
    language: existing?.language ?? data.settings.defaultLanguage ?? 'en',
    noLimit: existing ? existing.creditLimitMinor == null : data.settings.defaultCreditLimitMinor == null,
    limit: money(existing ? existing.creditLimitMinor : data.settings.defaultCreditLimitMinor),
    hidden: existing?.isHidden ?? false,
  };
  const set = (patch) => { setForm({ ...shown, ...patch }); setDuplicate(null); };

  // Checks, warns once about a shared number, then saves (offline is fine).
  async function submit(anyway = false) {
    const found = {};
    const name = shown.name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 80) found.name = t('sell.customer.nameError');
    const e164 = shown.phone.trim() ? typedToE164(shown.phone, country) : null;
    if (shown.phone.trim() && !e164) found.phone = t('errors.field.phone');
    let limitMinor;
    if (isOwner && !shown.noLimit) {
      const r = readMoneyField(shown.limit, currency);
      if (!r.ok) found.limit = t(r.error);
      else limitMinor = r.minor;
    }
    if (shown.hidden && !existing?.isHidden && existing && existing.owesMinor !== 0) {
      found.hidden = existing.owesMinor > 0
        ? t('customers.error.owes', { name: existing.name, amount: formatMoney(existing.owesMinor, currency) })
        : t('customers.error.inCredit', { name: existing.name, amount: formatMoney(-existing.owesMinor, currency) });
    }
    setErrors(found);
    if (Object.keys(found).length) return;
    // Warn about a shared number only when it's new: adding a customer, or changing their number (an edit
    // of something else must not ask again about a number that was already accepted).
    const numberChanged = !existing || (e164 ?? null) !== (existing.phone ?? (existing.typedPhone ? typedToE164(existing.typedPhone, country) : null));
    const other = numberChanged ? samePhone(data.customers, e164, existing?.id) : null;
    if (other && !anyway) return setDuplicate(other);

    const fields = { name, phone: shown.phone.trim() || null, language: shown.language };
    if (isOwner) fields.creditLimitMinor = shown.noLimit ? null : limitMinor;
    if (existing) fields.isHidden = shown.hidden;
    // An edit sends only what changed (compared with what the phone shows).
    if (existing) {
      const before = { name: existing.name, phone: existing.phone ? formatPhoneLocal(existing.phone, country) : existing.typedPhone ?? null, language: existing.language, creditLimitMinor: existing.creditLimitMinor ?? null, isHidden: existing.isHidden ?? false };
      for (const key of Object.keys(fields)) if (fields[key] === before[key]) delete fields[key];
      if (fields.phone !== undefined && e164 && e164 === existing.phone) delete fields.phone;
    }
    setBusy(true);
    const id = await saveCustomer(openBusiness.id, { customerId: existing?.id, baseVersion: existing ? existing.version ?? null : null, fields });
    navigate(`/customers/${id}`, { replace: true });
  }

  return (
    <FormScreen
      title={existing ? t('customers.edit') : t('customers.add')}
      subtitle={existing?.name}
      back
      onSubmit={() => submit(false)}
      actions={
        <>
          {duplicate && (
            <Banner tone="info" action={<div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" onClick={() => navigate(`/customers/${duplicate.id}`)}>{t('customers.open', { name: duplicate.name })}</Button><Button variant="quiet" size="sm" onClick={() => submit(true)}>{t('customers.saveAnyway')}</Button></div>}>
              {t('customers.samePhone', { name: duplicate.name })}
            </Banner>
          )}
          <Button type="submit" full disabled={busy}>{busy ? t('common.wait') : t('common.save')}</Button>
        </>
      }
    >
      <FormSection>
        <Field label={t('sell.customer.name')} value={shown.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} maxLength={80} autoComplete="off" />
        <Field label={t('sell.customer.phone')} hint={t('field.optional')} value={shown.phone} onChange={(e) => set({ phone: e.target.value })} error={errors.phone} type="tel" inputMode="tel" autoComplete="off" />
        <ChoiceButtons label={t('customers.language')} options={LANGUAGE_TAGS} value={shown.language} onChange={(language) => set({ language })} labelOf={(tag) => t(`language.${tag}`)} />
        <p className="text-secondary text-muted">{t('customers.languageHint')}</p>
      </FormSection>
      {isOwner && (
        <FormSection title={t('customers.limit')}>
          <Checkbox checked={shown.noLimit} onChange={(noLimit) => set({ noLimit })}>{t('customers.noLimit')}</Checkbox>
          {!shown.noLimit && <MoneyField label={t('customers.limitField')} currency={currency} value={shown.limit} onChange={(limit) => set({ limit })} error={errors.limit} />}
        </FormSection>
      )}
      {!isOwner && existing && (
        <p className="text-body text-ink-2">
          {existing.creditLimitMinor == null ? t('customers.limitNone') : t('customers.limitIs', { amount: formatMoney(existing.creditLimitMinor, currency) })}
        </p>
      )}
      {existing && (
        <FormSection>
          <Checkbox checked={shown.hidden} onChange={(hidden) => set({ hidden })} error={errors.hidden}>{t('customers.hide')}</Checkbox>
        </FormSection>
      )}
    </FormScreen>
  );
}
