// Add expense (FE10, Epic 6b): built to take under 10 seconds, all offline.
// - The amount, then what it was for: the usual categories first (most used lately), then the ready-made
//   ones in the person's language (Market levy, Transport, Porters…) that the shop doesn't have yet.
// - Paid with: Cash or MoMo (only switched-on methods; Cash is chosen to start with).
// - A description: optional when a category is chosen, required otherwise.
// - The day: Today, or "Earlier day" (yesterday back to 7 days ago, api.md spentOn).
// - A one-tap confirmation (owner's decision 30 Nov 2026), because a saved expense can't be changed: a mistake
//   is fixed by reversing it (owner and manager) and recording the right amount.
// A phone that hasn't finished its first sync doesn't know the shop yet: it says so and saves nothing.
// Everyone records expenses (owner's decision 30 Nov 2026). "Record the right amount" after a reversal opens
// this screen with `?from=<expenseId>`: the category, method, description and day are filled in from it.

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney } from '../../lib/money.js';
import { businessDay, formatDay } from '../../lib/dates.js';
import { paymentName } from '../sell/receiptWords.js';
import { useExpenseData } from './expenseData.js';
import { NoShopYetError, saveExpense } from './expenseActions.js';
import { categoryChoices, dayChoices, expenseProblems } from './expenseRules.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

const FIRST_SHOWN = 8; // categories shown before "Show all"

export default function AddExpenseScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { openBusiness, me, reference } = useAuth();
  const data = useExpenseData(openBusiness?.id);
  const tz = openBusiness?.timezone;
  const today = businessDay(new Date(serverNow()), tz);
  const [form, setForm] = useState(null); // filled once the data is here (so "from" can prefill it)
  const [showAll, setShowAll] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(false);
  const [formError, setFormError] = useState(null);
  const currency = openBusiness?.currency;
  const country = findCountry(reference, openBusiness?.country);

  if (!data) return <FormScreen title={t('expense.title')} back />;
  const methods = (data.settings.paymentMethods ?? openBusiness.paymentMethods ?? ['cash']).filter((m) => m === 'cash' || m === 'mobile_money');
  const days = dayChoices(today);
  if (!form) {
    // "Record the right amount": start from the reversed expense (never its amount: that was the mistake).
    const from = params.get('from') ? data.expenses.find((e) => e.id === params.get('from')) : null;
    const fromCategory = from?.categoryId && data.categories.find((c) => c.id === from.categoryId && c.isActive !== false);
    setForm({
      amount: '', choice: fromCategory ? `category:${fromCategory.id}` : null,
      method: from && methods.includes(from.method) ? from.method : methods.includes('cash') ? 'cash' : methods[0],
      description: from?.description ?? '', day: from && days.includes(from.businessDate) ? from.businessDate : today,
    });
    if (from && from.businessDate !== today && days.includes(from.businessDate)) setEarlier(true);
    return <FormScreen title={t('expense.title')} back />;
  }

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setConfirm(false); setFormError(null); };
  const choices = categoryChoices(data.categories, data.expenses, (key) => t(`expense.starter.${key}`));
  const keyOf = (c) => (c.kind === 'category' ? `category:${c.category.id}` : `starter:${c.key}`);
  const chosen = choices.find((c) => keyOf(c) === form.choice) ?? null;
  const shownChoices = showAll ? choices : choices.slice(0, FIRST_SHOWN);
  if (chosen && !shownChoices.includes(chosen)) shownChoices.push(chosen);
  const amount = readMoneyField(form.amount, currency);
  const dayLabel = (day) => (day === today ? t('expense.day.today') : day === days[1] ? t('expense.day.yesterday') : formatDay(`${day}T12:00:00Z`, 'UTC', dateNames(t)));
  const what = chosen ? (chosen.kind === 'category' ? chosen.category.name : chosen.name) : form.description.trim();

  function review() {
    if (!data.locationId) return setFormError(t('expense.noShopYet'));
    const found = expenseProblems({ amount, minorUnits: currency?.minorUnits ?? 2, hasCategory: Boolean(chosen), description: form.description, method: form.method, methods });
    setErrors(Object.fromEntries(Object.entries(found).map(([field, key]) => [field, t(key)])));
    if (Object.keys(found).length === 0) setConfirm(true);
  }

  async function save() {
    try {
      await saveExpense(openBusiness.id, {
        amountMinor: amount.minor, method: form.method,
        categoryId: chosen?.kind === 'category' ? chosen.category.id : null, starterName: chosen?.kind === 'starter' ? chosen.name : null,
        description: form.description, spentOn: form.day === today ? null : form.day,
        timeZone: tz, locationId: data.locationId, userId: me.user.id,
      });
      navigate(`/today/${form.day}/expenses`, { replace: true, state: { notice: t('expense.saved') } });
    } catch (error) {
      setConfirm(false);
      setFormError(error instanceof NoShopYetError ? t('expense.noShopYet') : t('errors.unexpected'));
    }
  }

  return (
    <FormScreen
      title={t('expense.title')}
      back
      onSubmit={review}
      actions={
        <>
          {formError && <Banner tone="danger">{formError}</Banner>}
          <Button type="submit" full disabled={!data.locationId}>{t('sell.continue')}</Button>
        </>
      }
    >
      {!data.locationId && <Banner tone="info">{t('expense.noShopYet')}</Banner>}
      <MoneyField label={t('expense.amount')} currency={currency} value={form.amount} onChange={(v) => set({ amount: v })} error={errors.amount} />
      <ChoiceButtons
        label={t('expense.category')} options={shownChoices.map(keyOf)} value={form.choice}
        onChange={(choice) => set({ choice: form.choice === choice ? null : choice })}
        labelOf={(key) => { const c = choices.find((x) => keyOf(x) === key); return c.kind === 'category' ? c.category.name : c.name; }}
        error={errors.category}
      />
      {!showAll && choices.length > FIRST_SHOWN && <Button variant="quiet" size="sm" onClick={() => setShowAll(true)}>{t('expense.showAll')}</Button>}
      {methods.length > 1 && (
        <ChoiceButtons label={t('expense.method')} options={methods} value={form.method} onChange={(method) => set({ method })} labelOf={(m) => paymentName(m, t, country)} error={errors.method} />
      )}
      <Field label={t('expense.description')} hint={chosen ? t('field.optional') : t('expense.descriptionHint')} value={form.description} onChange={(e) => set({ description: e.target.value })} error={errors.description} maxLength={200} autoComplete="off" />
      <FormSection>
        {earlier ? (
          <ChoiceButtons label={t('expense.day')} options={days} value={form.day} onChange={(day) => set({ day })} labelOf={dayLabel} />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-body"><span className="font-semibold">{t('expense.day')}</span> {t('expense.day.today')}</p>
            <Button variant="quiet" size="sm" onClick={() => setEarlier(true)}>{t('expense.day.earlier')}</Button>
          </div>
        )}
      </FormSection>

      {confirm && (
        <ConfirmSheet title={t('expense.confirmTitle')} confirmLabel={t('expense.confirm')} note={t('expense.permanent')} onConfirm={save} onClose={() => setConfirm(false)}>
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-item font-semibold">{what}</span>
            <span className="text-money-lg font-extrabold tabular">{formatMoney(amount.minor, currency)}</span>
          </p>
          {chosen && form.description.trim() && <p className="text-body text-ink-2">{form.description.trim()}</p>}
          <p className="text-body">{paymentName(form.method, t, country)} · {dayLabel(form.day)}</p>
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
