// More → Business settings (FE13 part A, Epic 0 AC45; design.md §7 screen 6). Works offline; every phone
// updates after its next sync. The OWNER changes them; managers and associates see the same screen with plain
// values, no chevrons and no Save.
// - "On every receipt": business name, shop phone number, receipt note.
// - "How the shop works": the language for customers' messages, Ways to pay (at least one always on; switching
//   one off says that offline phones may still record it), then tappable rows that open a sheet: low-stock
//   level, return period, credit limit for new customers.
// The form is compared with what the person STARTED from (`start`), never the latest copy, so a change that
// arrives from another phone while this screen is open isn't undone by Save.

import { useState } from 'react';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney } from '../../lib/money.js';
import { LANGUAGE_TAGS } from '../../i18n/languages.js';
import { paymentName } from '../sell/receiptWords.js';
import { formFrom, methodsSwitchedOff, settingsChanges } from './settingsRules.js';
import { saveSettings, useBusinessSettings } from './settingsData.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import Checkbox from '../../components/Checkbox.jsx';
import Sheet from '../../components/Sheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Icon from '../../components/Icon.jsx';

// The rows that open a sheet: form field → dictionary key of its label.
const ROWS = { lowStockThreshold: 'settings.low', returnPeriodDays: 'settings.days', defaultCreditLimit: 'settings.limit' };

export default function BusinessSettingsScreen() {
  const { openBusiness } = useAuth();
  const { t } = useT();
  const data = useBusinessSettings(openBusiness?.id);
  if (!data) return <FormScreen title={t('settings.title')} back />;
  if (data.version == null) return <FormScreen title={t('settings.title')} back><Banner tone="info">{t('expense.noShopYet')}</Banner></FormScreen>;
  return openBusiness.role === 'owner' ? <OwnerSettings data={data} /> : <PlainSettings settings={data.settings} />;
}

// What the number and limit rows show.
function useValues() {
  const { t } = useT();
  const { openBusiness } = useAuth();
  return {
    low: (n) => t('settings.lowValue', { n }),
    days: (count) => t('settings.daysValue', { count }),
    limit: (minor) => (minor == null ? t('settings.noLimit') : formatMoney(minor, openBusiness.currency)),
  };
}

// Managers and associates: plain values.
function PlainSettings({ settings: s }) {
  const { t } = useT();
  const { openBusiness, reference } = useAuth();
  const country = findCountry(reference, openBusiness.country);
  const values = useValues();
  const line = (label, value) => (
    <p className="flex items-baseline justify-between gap-3 py-1">
      <span className="text-body text-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-body font-semibold">{value}</span>
    </p>
  );
  return (
    <FormScreen title={t('settings.title')} back>
      <FormSection title={t('settings.onReceipts')}>
        {line(t('settings.name'), s.businessName)}
        {line(t('settings.phone'), s.receiptPhone ?? '—')}
        {line(t('settings.note'), s.receiptNote ?? '—')}
      </FormSection>
      <FormSection title={t('settings.howShopWorks')}>
        {line(t('settings.language'), t(`language.${s.defaultLanguage}`))}
        {line(t('settings.waysToPay'), s.paymentMethods.map((m) => paymentName(m, t, country)).join(', '))}
        {line(t(ROWS.lowStockThreshold), values.low(s.lowStockThreshold))}
        {line(t(ROWS.returnPeriodDays), values.days(s.returnPeriodDays))}
        {line(t(ROWS.defaultCreditLimit), values.limit(s.defaultCreditLimitMinor))}
      </FormSection>
      <p className="text-secondary text-muted">{t('settings.footer')}</p>
    </FormScreen>
  );
}

// The owner's form.
function OwnerSettings({ data }) {
  const { t } = useT();
  const { openBusiness, reference } = useAuth();
  const currency = openBusiness.currency;
  const country = findCountry(reference, openBusiness.country);
  const values = useValues();
  const [start, setStart] = useState({ settings: data.settings, version: data.version });
  const [form, setForm] = useState(() => formFrom(data.settings, currency));
  const [sheet, setSheet] = useState(null); // { field, value, error }
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState(null);
  const countryMethods = country?.paymentMethods?.map((m) => m.code) ?? start.settings.paymentMethods;
  const rules = { currency, countryMethods };
  const { changes, problems } = settingsChanges(start.settings, form, rules);
  const switchedOff = methodsSwitchedOff(start.settings, changes);
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setNotice(null); setErrors({}); };

  async function save() {
    setErrors(Object.fromEntries(Object.entries(problems).map(([field, key]) => [field, t(key)])));
    if (Object.keys(problems).length) return;
    if (Object.keys(changes).length === 0) return setNotice({ tone: 'info', text: t('settings.nothingChanged') });
    await saveSettings(openBusiness.id, { baseVersion: start.version, changes });
    // The next edit starts from what was just saved.
    setStart({ settings: { ...start.settings, ...changes }, version: data.version });
    setNotice({ tone: 'success', text: t('settings.saved') });
  }

  // The sheet's own Save only puts the value in the form, and only when it's valid.
  function keepSheet() {
    const key = settingsChanges(start.settings, { ...form, [sheet.field]: sheet.value }, rules).problems[sheet.field];
    if (key) return setSheet({ ...sheet, error: t(key) });
    set({ [sheet.field]: sheet.value });
    setSheet(null);
  }
  const shown = {
    lowStockThreshold: () => values.low(Number(form.lowStockThreshold)),
    returnPeriodDays: () => values.days(Number(form.returnPeriodDays)),
    defaultCreditLimit: () => values.limit(readMoneyField(form.defaultCreditLimit, currency, { optional: true }).minor),
  };

  return (
    <FormScreen
      title={t('settings.title')}
      back
      onSubmit={save}
      actions={
        <>
          {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
          <Button type="submit" full>{t('settings.save')}</Button>
        </>
      }
    >
      <FormSection title={t('settings.onReceipts')}>
        <Field label={t('settings.name')} value={form.businessName} onChange={(e) => set({ businessName: e.target.value })} error={errors.businessName} maxLength={60} autoComplete="off" />
        <Field label={t('settings.phone')} hint={t('field.optional')} type="tel" inputMode="tel" value={form.receiptPhone} onChange={(e) => set({ receiptPhone: e.target.value })} error={errors.receiptPhone} maxLength={20} autoComplete="off" />
        <Field label={t('settings.note')} hint={t('field.optional')} value={form.receiptNote} onChange={(e) => set({ receiptNote: e.target.value })} error={errors.receiptNote} maxLength={120} autoComplete="off" />
      </FormSection>
      <FormSection title={t('settings.howShopWorks')}>
        <ChoiceButtons label={t('settings.language')} options={LANGUAGE_TAGS} value={form.defaultLanguage} onChange={(defaultLanguage) => set({ defaultLanguage })} labelOf={(tag) => t(`language.${tag}`)} />
        <div role="group" aria-label={t('settings.waysToPay')} className="flex flex-col gap-1.5">
          <span className="text-[0.9375rem] font-semibold">{t('settings.waysToPay')}</span>
          {countryMethods.map((m) => {
            const on = form.paymentMethods.includes(m);
            return (
              <Checkbox key={m} checked={on} onChange={(next) => set({ paymentMethods: next ? [...form.paymentMethods, m] : form.paymentMethods.filter((x) => x !== m) })}>
                {paymentName(m, t, country)}
              </Checkbox>
            );
          })}
          {problems.paymentMethods && <Banner tone="danger">{t(problems.paymentMethods)}</Banner>}
          {switchedOff.length > 0 && <Banner tone="info">{t('settings.switchedOff')}</Banner>}
        </div>
        <ul className="divide-y divide-line">
          {Object.entries(ROWS).map(([field, label]) => (
            <li key={field}>
              <button type="button" onClick={() => setSheet({ field, value: form[field], error: null })} className="flex min-h-tap w-full items-center gap-3 py-2 text-left">
                <span className="min-w-0 flex-1 text-body">{t(label)}</span>
                <span className="text-body font-semibold tabular">{shown[field]()}</span>
                <Icon name="chevron" />
              </button>
            </li>
          ))}
        </ul>
      </FormSection>
      <p className="text-secondary text-muted">{t('settings.footer')}</p>

      {sheet && (
        <Sheet open title={t(ROWS[sheet.field])} onClose={() => setSheet(null)} footer={<Button full onClick={keepSheet}>{t('common.save')}</Button>}>
          {sheet.field === 'defaultCreditLimit' ? (
            <MoneyField label={t(ROWS[sheet.field])} hint={t('settings.limitHint')} currency={currency} value={sheet.value} onChange={(value) => setSheet({ ...sheet, value, error: null })} error={sheet.error} optional />
          ) : (
            <Field label={t(ROWS[sheet.field])} hint={t(`${ROWS[sheet.field]}Hint`)} inputMode="numeric" value={sheet.value} onChange={(e) => setSheet({ ...sheet, value: e.target.value, error: null })} error={sheet.error} autoComplete="off" />
          )}
        </Sheet>
      )}
    </FormScreen>
  );
}
