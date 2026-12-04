// Close the day (FE11 part B, Epic 6 AC7–AC10; api.md dayClose.create). Owner and manager. Works offline.
// - "Change I started with" (cash only), filled in from the last close; it's added to the expected cash.
// - One line per payment method: what the phone expects (the day rule, from the records on this phone) and a
//   box for what was counted. A difference needs a reason (Gave wrong change, Expense not recorded, Counted
//   wrong, Don't know, Other with a note), shown in words: "GH₵ 5.00 short" / "GH₵ 5.00 over".
// - Notes (optional), then a one-tap confirmation: a close can't be changed.
// - Close again (the day is already closed): the same screen, saying which close it replaces, with a reason.
// Only today and the 7 days before can be closed (api.md); the expected amounts include only what has reached
// this phone, so a record still on another phone shows later under "Arrived after closing".

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney, formatMoneyPlain } from '../../lib/money.js';
import { businessDay, formatDay, formatTime } from '../../lib/dates.js';
import { paymentName } from '../sell/receiptWords.js';
import { useExpenseData } from '../expenses/expenseData.js';
import { useDay } from './dayData.js';
import { DIFFERENCE_REASONS, canCloseDay, closeLines, closeProblems, lastStartingCash, payloadLines } from './closeRules.js';
import { saveDayClose } from './closeActions.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

export default function CloseDayScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { date } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const tz = openBusiness?.timezone;
  const today = businessDay(new Date(serverNow()), tz);
  const data = useDay(openBusiness?.id, date, { timeZone: tz, role: openBusiness?.role });
  const place = useExpenseData(openBusiness?.id);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(false);
  const [formError, setFormError] = useState(null);
  const currency = openBusiness?.currency;
  const country = findCountry(reference, openBusiness?.country);
  const money = (m) => formatMoney(m, currency);
  const dayName = date === today ? t('sales.today') : formatDay(`${date}T12:00:00Z`, 'UTC', dateNames(t));
  const closingAgain = Boolean(data?.inEffect);
  const title = t(closingAgain ? 'close.again' : 'close.title');

  if (!data || !place) return <FormScreen title={title} subtitle={dayName} back />;
  if (!canCloseDay(date, today)) return <FormScreen title={title} subtitle={dayName} back><Banner tone="info">{t('close.tooOld')}</Banner></FormScreen>;
  if (!form) {
    const start = data.inEffect?.startingCashMinor ?? lastStartingCash(data.allCloses);
    setForm({ start: start == null ? '' : formatMoneyPlain(start, currency), counted: {}, reasons: {}, reasonNotes: {}, notes: '', replaceReason: '' });
    return <FormScreen title={title} subtitle={dayName} back />;
  }

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setConfirm(false); setFormError(null); };
  const setIn = (key, method, value) => set({ [key]: { ...form[key], [method]: value } });
  const start = readMoneyField(form.start, currency, { optional: true });
  const startMinor = start.ok ? start.minor ?? 0 : 0;
  const hasCash = data.figures.methods.some((m) => m.method === 'cash');
  // Expected per method with THIS close's change started with (the day rule adds it to cash only).
  const methods = data.figures.methods.map((m) => ({ ...m, expectedMinor: m.expectedMinor - m.startingCashMinor + (m.method === 'cash' ? startMinor : 0) }));
  const counted = Object.fromEntries(methods.map((m) => {
    const r = readMoneyField(form.counted[m.method] ?? '', currency);
    return [m.method, r.ok ? r.minor : null];
  }));
  const lines = closeLines(methods, counted);
  const differenceWords = (d) => (d === 0 ? t('close.matches') : d < 0 ? t('close.short', { amount: money(-d) }) : t('close.over', { amount: money(d) }));

  function review() {
    const found = closeProblems({ lines, reasons: form.reasons, reasonNotes: form.reasonNotes, notes: form.notes, closingAgain, replaceReason: form.replaceReason, startingCash: start });
    for (const m of methods) {
      const r = readMoneyField(form.counted[m.method] ?? '', currency);
      if (!r.ok && (form.counted[m.method] ?? '').trim()) found[`counted:${m.method}`] = r.error;
    }
    setErrors(Object.fromEntries(Object.entries(found).map(([k, key]) => [k, t(key)])));
    if (Object.keys(found).length === 0) setConfirm(true);
  }

  async function save() {
    try {
      await saveDayClose(openBusiness.id, {
        businessDate: date, startingCashMinor: hasCash && start.minor != null ? start.minor : null,
        lines: payloadLines(lines, form.reasons, form.reasonNotes), notes: form.notes,
        replaces: data.inEffect, replaceReason: form.replaceReason, locationId: place.locationId, userId: me.user.id,
      });
      navigate(date === today ? '/today' : `/today?day=${date}`, { replace: true });
    } catch {
      setConfirm(false);
      setFormError(t('errors.unexpected'));
    }
  }

  return (
    <FormScreen
      title={title}
      subtitle={dayName}
      back
      onSubmit={review}
      actions={
        <>
          {formError && <Banner tone="danger">{formError}</Banner>}
          <Button type="submit" full disabled={!place.locationId}>{t('sell.continue')}</Button>
        </>
      }
    >
      {!place.locationId && <Banner tone="info">{t('expense.noShopYet')}</Banner>}
      {closingAgain && (
        <Banner tone="info">{t('close.replaces', { time: formatTime(data.inEffect.recordedAt, tz) })}</Banner>
      )}
      {data.updating && <Banner tone="info">{t('close.unsent')}</Banner>}
      <p className="text-secondary text-muted">{t('close.onlyThisPhone')}</p>
      {hasCash && (
        <MoneyField label={t('close.start')} hint={t('close.startHint')} currency={currency} value={form.start} onChange={(v) => set({ start: v })} optional error={errors.startingCash} />
      )}
      {lines.map((l) => (
        <FormSection key={l.method} title={paymentName(l.method, t, country)}>
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-body">{t('close.expected')}</span>
            <span className="text-money-lg font-extrabold tabular">{money(l.expectedMinor)}</span>
          </p>
          <MoneyField label={t('close.counted')} currency={currency} value={form.counted[l.method] ?? ''} onChange={(v) => setIn('counted', l.method, v)} error={errors[`counted:${l.method}`]} />
          {l.differenceMinor != null && (
            <p className={`text-body font-semibold ${l.differenceMinor === 0 ? 'text-paid' : 'text-danger'}`}>{differenceWords(l.differenceMinor)}</p>
          )}
          {l.differenceMinor != null && l.differenceMinor !== 0 && (
            <>
              <ChoiceButtons
                label={t('close.why')} options={DIFFERENCE_REASONS} value={form.reasons[l.method] ?? null}
                onChange={(r) => setIn('reasons', l.method, r)} labelOf={(r) => t(`close.reason.${r}.label`)} error={errors[`reason:${l.method}`]}
              />
              {form.reasons[l.method] === 'other' && (
                <Field label={t('close.whatHappened')} value={form.reasonNotes[l.method] ?? ''} onChange={(e) => setIn('reasonNotes', l.method, e.target.value)} error={errors[`note:${l.method}`]} maxLength={200} autoComplete="off" />
              )}
            </>
          )}
        </FormSection>
      ))}
      <Field label={t('close.notes')} hint={t('field.optional')} value={form.notes} onChange={(e) => set({ notes: e.target.value })} error={errors.notes} maxLength={200} autoComplete="off" />
      {closingAgain && (
        <Field label={t('close.replaceReason')} value={form.replaceReason} onChange={(e) => set({ replaceReason: e.target.value })} error={errors.replaceReason} maxLength={200} autoComplete="off" />
      )}

      {confirm && (
        <ConfirmSheet title={t(closingAgain ? 'close.confirmAgainTitle' : 'close.confirmTitle', { day: dayName })} confirmLabel={t(closingAgain ? 'close.confirmAgain' : 'close.confirm')} note={t('close.permanent')} onConfirm={save} onClose={() => setConfirm(false)}>
          <ul className="flex flex-col gap-1.5">
            {lines.map((l) => (
              <li key={l.method} className="flex flex-col">
                <span className="flex justify-between gap-3"><span className="font-semibold">{paymentName(l.method, t, country)}</span><span className="tabular">{t('close.countedOf', { counted: money(l.countedMinor), expected: money(l.expectedMinor) })}</span></span>
                <span className={l.differenceMinor === 0 ? 'text-secondary text-paid' : 'text-secondary text-danger'}>
                  {differenceWords(l.differenceMinor)}{l.differenceMinor !== 0 ? ` · ${t(`close.reason.${form.reasons[l.method]}.label`)}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {closingAgain && <p className="text-body">{t('repay.reason', { reason: form.replaceReason.trim() })}</p>}
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
