// Return items and Exchange items (FE9, Epic 3 AC26–AC37). From a sale's details. One screen, two kinds:
// `kind="return"` (part A) and `kind="exchange"` (part B), because what comes back works the same in both.
// - Who: owner and manager on any sale; a sales associate only on their OWN sales ("Ask the manager"
//   otherwise; the server refuses it too, Decision 3-4).
// - Coming back: each line of the sale, then each item that went out in an earlier exchange of it ("From
//   exchange K7M-0060"), with what's left to return (more is stopped, owner's decision 30 Nov 2026); − / +
//   (half yards for yard products); Back in stock or Damaged; the value starts at the price it was sold (or
//   went out) at and can be LOWERED with a note, never raised.
// - Exchange only: Going out (GoingOut.jsx), priced like a sale line at the original sale's price type.
// - A reason (Wrong size, Wrong item, Faulty, Customer changed mind, Seller's mistake, Other with a note).
// - Settling it, shown in words before confirming:
//     return, or an exchange where less goes out: first off what's still owed on this sale (automatic), then
//     the person's choice for the rest: money back (switched-on methods, up to what was paid for this sale),
//     kept as credit (needs the sale's customer), or no refund (needs a note) (Decision 3-10);
//     an exchange where MORE goes out: the customer pays the difference now, on credit, or part now and the
//     rest on credit (credit needs the sale's customer);
//     an even swap: nothing to pay or give back.
// - Past the return period: "This sale is 12 days old" in the confirmation (an exchanged item counts from
//   the exchange's date; the server flags it for the owner).
// Saved offline with its own receipt number; then the correction's own page with Send receipt.

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney, formatMoneyPlain } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { lineTotal } from '../../lib/saleRule.js';
import { paymentName } from '../sell/receiptWords.js';
import { useSale, useSellData } from '../sell/sellData.js';
import { saleLines } from '../sell/sellRules.js';
import { useCustomers } from '../customers/customerData.js';
import { useSaleCorrections } from './correctionData.js';
import { NotRegisteredError, saveExchange, saveReturn } from './correctionActions.js';
import { debtLeftOnSale, leftToReturn, oldestPeriod, paidLeftForSale, returnablesOf, settleExchange } from './correctionRules.js';
import GoingOut from './GoingOut.jsx';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import EmptyState from '../../components/EmptyState.jsx';

// api.md correction `reason` values, in the order people see them.
export const REASONS = ['wrong_size', 'wrong_item', 'faulty', 'changed_mind', 'seller_mistake', 'other'];

export default function CorrectionScreen({ kind = 'return' }) {
  const { t } = useT();
  const navigate = useNavigate();
  const { saleId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const sale = useSale(openBusiness?.id, saleId);
  const corrections = useSaleCorrections(openBusiness?.id, saleId);
  const sell = useSellData(openBusiness?.id);
  const debts = useCustomers(openBusiness?.id);
  const [picked, setPicked] = useState({}); // returnable id → { units, condition, price (text, '' = as sold), priceNote }
  const [outRaw, setOutRaw] = useState([]); // exchange: what goes out (GoingOut.jsx)
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState('');
  const [choice, setChoice] = useState(null); // the rest of a return: cash, mobile_money, credit, none
  const [payChoice, setPayChoice] = useState(null); // a dearer exchange: cash, mobile_money, credit, part
  const [partMethod, setPartMethod] = useState(null);
  const [partText, setPartText] = useState('');
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(null);
  const [formError, setFormError] = useState(null);
  const isExchange = kind === 'exchange';
  const title = t(isExchange ? 'exch.titleItems' : 'ret.title');
  const country = findCountry(reference, openBusiness?.country);
  const currency = openBusiness?.currency;
  const money = (m) => formatMoney(m, currency);

  if (sale === undefined || !corrections || !sell || !debts) return <FormScreen title={title} back />;
  if (!sale) return <FormScreen title={title} back><Banner tone="info">{t('product.notFound')}</Banner></FormScreen>;
  if (openBusiness.role === 'associate' && sale.recordedBy !== me.user.id) {
    return <FormScreen title={title} back><EmptyState icon="lock" message={t('ret.askManager')} /></FormScreen>;
  }

  const customer = sale.customerId ? debts.customers.find((c) => c.id === sale.customerId) ?? null : null;
  const hasCustomer = Boolean(sale.customerId);
  const methods = (sell.settings.paymentMethods ?? openBusiness.paymentMethods ?? ['cash']).filter((m) => m === 'cash' || m === 'mobile_money');
  const lines = returnablesOf(sale, corrections).map((line) => ({ line, left: leftToReturn(line, corrections) }));
  const pickOf = (id) => picked[id] ?? { units: 0, condition: 'restock', price: '', priceNote: '' };
  const set = (id, patch) => { setPicked((p) => ({ ...p, [id]: { ...pickOf(id), ...patch } })); setConfirm(null); };

  // The items coming back with their value per unit (as sold, or lower with a note) and their total.
  const chosen = lines.filter(({ line }) => pickOf(line.id).units > 0).map(({ line }) => {
    const p = pickOf(line.id);
    const r = p.price.trim() ? readMoneyField(p.price, currency) : { ok: true, minor: line.agreedPriceMinor };
    const priceMinor = r.ok ? r.minor : line.agreedPriceMinor;
    return { line, quantityUnits: p.units, condition: p.condition, priceMinor, priceOk: r.ok, priceNote: p.priceNote.trim(), lower: priceMinor < line.agreedPriceMinor, higher: priceMinor > line.agreedPriceMinor, valueMinor: lineTotal(p.units, priceMinor, line.unitScale ?? 1).lineTotalMinor };
  });
  const valueInMinor = chosen.reduce((sum, i) => sum + i.valueMinor, 0);

  // What goes out (exchange), worked out exactly like a sale's lines at the original sale's price type.
  const find = { product: (id) => sell.catalog.products.find((p) => p.id === id), size: (id) => sell.catalog.sizes.find((s) => s.id === id) };
  const outKept = outRaw.filter((l) => find.product(l.productId));
  const outParsed = outKept.map((l) => {
    const r = l.priceText.trim() ? readMoneyField(l.priceText, currency) : { ok: true, minor: null };
    return { ...l, agreedPriceMinor: r.ok ? r.minor : null, priceOk: r.ok, priceError: r.error };
  });
  const outLines = saleLines(outParsed, sale.priceType ?? 'retail', find);
  const valueOutMinor = isExchange ? outLines.reduce((sum, l) => sum + l.lineTotalMinor, 0) : 0;

  const debtLeftMinor = debtLeftOnSale(sale, corrections, customer?.owesMinor ?? 0);
  const paidLeftMinor = paidLeftForSale(sale, corrections);
  const partRead = readMoneyField(partText, currency);
  const settlement = settleExchange({
    valueInMinor, valueOutMinor, debtLeftMinor, paidLeftMinor, choice, hasCustomer,
    payChoice, partPaidMinor: partRead.ok ? partRead.minor : 0, partMethod,
  });
  const giveBackMinor = Math.max(valueInMinor - valueOutMinor, 0); // a return, or a cheaper exchange
  const payMinor = Math.max(valueOutMinor - valueInMinor, 0); // a dearer exchange
  const restMinor = giveBackMinor - settlement.debtReducedMinor;
  const name = customer?.name ?? t('ret.theCustomer');
  const returnChoices = [...methods, ...(hasCustomer ? ['credit'] : []), 'none'];
  const payChoices = [...methods, ...(hasCustomer ? ['credit', 'part'] : [])];

  // The split in words: "GH₵ 40.00 off what Ama owes for this sale, GH₵ 60.00 back in cash."
  const splitWords = () => {
    const parts = [];
    if (settlement.debtReducedMinor) parts.push(t('ret.split.debt', { amount: money(settlement.debtReducedMinor), name }));
    if (settlement.refundMinor) parts.push(t('ret.split.back', { amount: money(settlement.refundMinor), method: paymentName(settlement.refundMethod, t, country) }));
    if (settlement.keptAsCreditMinor) parts.push(t('ret.split.credit', { amount: money(settlement.keptAsCreditMinor), name }));
    if (settlement.noRefundMinor) parts.push(t('ret.split.none', { amount: money(settlement.noRefundMinor) }));
    if (settlement.extraPaidMinor) parts.push(t('exch.split.paid', { amount: money(settlement.extraPaidMinor), method: paymentName(settlement.extraPaidMethod, t, country) }));
    if (settlement.extraCreditMinor) parts.push(t('exch.split.credit', { amount: money(settlement.extraCreditMinor), name }));
    if (parts.length === 0) return t('exch.even');
    return parts.join(', ');
  };

  function review() {
    const found = {};
    if (chosen.length === 0) found.items = t(isExchange ? 'exch.error.nothingBack' : 'ret.error.nothing');
    for (const i of chosen) {
      if (!i.priceOk || i.higher) found[`price:${i.line.id}`] = t('ret.error.higher', { amount: money(i.line.agreedPriceMinor) });
      else if (i.lower && !i.priceNote) found[`price:${i.line.id}`] = t('ret.error.noteLower');
    }
    if (isExchange) {
      if (outLines.length === 0) found.outItems = t('exch.error.nothingOut');
      outLines.forEach((l) => {
        if (!l.priceOk) found[`price:${l.key}`] = t(l.priceError);
        else if (l.needsNote && !(l.priceNote ?? '').trim()) found[`note:${l.key}`] = t('sell.error.noteNeeded');
        else if ((l.priceNote ?? '').trim().length > 200) found[`note:${l.key}`] = t('stock.error.noteLong');
      });
      if (payMinor > 0 && settlement.error) found.pay = t(settlement.error, { amount: money(payMinor) });
    }
    if (!reason) found.reason = t('stock.error.chooseReason');
    if (reason === 'other' && !note.trim()) found.note = t('stock.error.noteRequired');
    if (restMinor > 0 && !choice) found.choice = t('ret.error.choose');
    if (settlement.noRefundMinor > 0 && !note.trim()) found.note = t('ret.error.noRefundNote');
    if (note.trim().length > 200) found.note = t('stock.error.noteLong');
    setErrors(found);
    if (Object.keys(found).length) return;
    // The oldest item decides: a sale line counts from the sale, an exchanged item from its exchange.
    const period = oldestPeriod(chosen.map((i) => i.line), serverNow(), openBusiness.timezone, sell.settings.returnPeriodDays ?? 7);
    setConfirm({ period });
  }

  async function save() {
    try {
      const common = {
        sale, settlement, reason, note: note.trim(), customerId: sale.customerId ?? null, locationId: sell.catalog.locationId, userId: me.user.id,
        items: chosen.map((i) => ({ line: i.line, quantityUnits: i.quantityUnits, priceMinor: i.priceMinor, priceNote: i.lower ? i.priceNote : '', condition: i.condition })),
      };
      const { correctionId } = isExchange
        ? await saveExchange(openBusiness.id, { ...common, outLines, editOps: sell.editOps })
        : await saveReturn(openBusiness.id, common);
      navigate(`/sell/corrections/${correctionId}`, { replace: true });
    } catch (error) {
      setConfirm(null);
      setFormError(error instanceof NotRegisteredError ? t('sell.registerFirst') : t('errors.unexpected'));
    }
  }

  const changed = (fn) => (value) => { fn(value); setConfirm(null); };

  return (
    <FormScreen
      title={title}
      subtitle={sale.receiptNumber}
      back
      onSubmit={review}
      actions={
        <>
          {formError && <Banner tone="danger">{formError}</Banner>}
          <p className="flex items-baseline justify-between"><span className="font-semibold">{t('ret.value')}</span><span className="text-money-lg font-extrabold tabular">{money(valueInMinor)}</span></p>
          {isExchange && <p className="flex items-baseline justify-between"><span className="font-semibold">{t('exch.valueOut')}</span><span className="text-money-lg font-extrabold tabular">{money(valueOutMinor)}</span></p>}
          <Button type="submit" full>{t('sell.continue')}</Button>
        </>
      }
    >
      {isExchange && <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('exch.comingBack')}</h2>}
      {errors.items && <Banner tone="danger">{errors.items}</Banner>}
      <ul className="flex flex-col gap-2">
        {lines.map(({ line, left }) => {
          const p = pickOf(line.id);
          const scale = line.unitScale ?? 1;
          return (
            <li key={line.id} className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-item font-semibold">{line.productName}{line.sizeLabel ? ` · ${line.sizeLabel}` : ''}</span>
                <span className="text-secondary text-muted tabular">{t(line.from === 'exchange' ? 'exch.wentOutAt' : 'ret.soldAt', { price: money(line.agreedPriceMinor) })}</span>
              </div>
              {line.from === 'exchange' && <p className="text-secondary font-semibold text-ink-2">{t('exch.fromExchange', { receipt: line.exchangeReceipt })}</p>}
              <p className="text-secondary text-muted">{t('ret.left', { qty: formatQuantityNumber(left, scale), sold: formatQuantityNumber(line.quantityUnits, scale) })}</p>
              {left === 0 ? (
                <p className="text-secondary font-semibold text-ink-2">{t('ret.allBack')}</p>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => set(line.id, { units: Math.max(p.units - 1, 0) })} disabled={p.units === 0} aria-label={t('sell.less')}>−</Button>
                    <span className="min-w-16 text-center text-item font-bold tabular" aria-live="polite">{formatQuantityNumber(p.units, scale)}</span>
                    <Button variant="secondary" size="sm" onClick={() => set(line.id, { units: Math.min(p.units + 1, left) })} disabled={p.units >= left} aria-label={t('sell.more')}>+</Button>
                  </div>
                  {p.units > 0 && (
                    <>
                      <ChoiceButtons label={t('ret.condition')} options={['restock', 'damaged']} value={p.condition} onChange={(condition) => set(line.id, { condition })} labelOf={(c) => t(`ret.condition.${c}`)} />
                      <MoneyField label={t('ret.price')} hint={t('ret.priceHint', { price: formatMoneyPlain(line.agreedPriceMinor, currency) })} currency={currency} value={p.price} onChange={(price) => set(line.id, { price })} optional error={errors[`price:${line.id}`]} />
                      {chosen.find((i) => i.line.id === line.id)?.lower && <Field label={t('ret.priceNote')} value={p.priceNote} onChange={(e) => set(line.id, { priceNote: e.target.value })} maxLength={200} autoComplete="off" />}
                    </>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>

      {isExchange && (
        <>
          <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('exch.goingOut')}</h2>
          <GoingOut
            catalog={sell.catalog} priceType={sale.priceType ?? 'retail'} currency={currency}
            lines={outKept} worked={outLines} onChange={changed(setOutRaw)} errors={{ ...errors, items: errors.outItems }}
          />
        </>
      )}

      <FormSection>
        <ChoiceButtons label={t('stock.reasonLabel')} options={REASONS} value={reason} onChange={changed(setReason)} labelOf={(r) => t(`ret.reason.${r}.label`)} error={errors.reason} />
        <Field label={t('stock.note')} hint={reason === 'other' || settlement.noRefundMinor > 0 ? undefined : t('field.optional')} value={note} onChange={(e) => { setNote(e.target.value); setConfirm(null); }} error={errors.note} maxLength={200} autoComplete="off" />
      </FormSection>

      {(valueInMinor > 0 || valueOutMinor > 0) && (
        <FormSection title={t('ret.settle')}>
          {isExchange && payMinor > 0 && (
            <>
              <ChoiceButtons
                label={t('exch.customerPays', { amount: money(payMinor) })} options={payChoices} value={payChoice} onChange={changed(setPayChoice)} error={errors.pay}
                labelOf={(c) => (c === 'credit' ? t('exch.pay.credit') : c === 'part' ? t('exch.pay.part') : t('exch.pay.now', { method: paymentName(c, t, country) }))}
              />
              {!hasCustomer && <p className="text-secondary text-muted">{t('exch.noCredit')}</p>}
              {payChoice === 'part' && (
                <>
                  <ChoiceButtons label={t('exch.partMethod')} options={methods} value={partMethod} onChange={changed(setPartMethod)} labelOf={(m) => paymentName(m, t, country)} />
                  <MoneyField label={t('exch.partAmount')} currency={currency} value={partText} onChange={changed(setPartText)} />
                </>
              )}
            </>
          )}
          {settlement.debtReducedMinor > 0 && <p className="text-body">{t('ret.offDebtFirst', { amount: money(settlement.debtReducedMinor), name })}</p>}
          {restMinor > 0 && (
            <ChoiceButtons label={t('ret.restHow', { amount: money(restMinor) })} options={returnChoices} value={choice} onChange={changed(setChoice)}
              labelOf={(c) => (c === 'credit' ? t('ret.choice.credit') : c === 'none' ? t('ret.choice.none') : t('ret.choice.back', { method: paymentName(c, t, country) }))} error={errors.choice} />
          )}
          {settlement.capped && <Banner tone="info">{t('ret.capped', { amount: money(paidLeftMinor) })}</Banner>}
          {((restMinor === 0 && payMinor === 0) || (restMinor > 0 && choice) || (payMinor > 0 && !settlement.error)) && <p className="text-body font-semibold">{splitWords()}</p>}
        </FormSection>
      )}

      {confirm && (
        <ConfirmSheet
          title={t(isExchange ? 'exch.confirmTitle' : 'ret.confirmTitle')} confirmLabel={t(isExchange ? 'exch.confirm' : 'ret.confirm')}
          note={t(isExchange ? 'exch.permanent' : 'ret.permanent')}
          warning={confirm.period.late ? t('ret.late', { count: confirm.period.daysOld }) : null}
          onConfirm={save} onClose={() => setConfirm(null)}
        >
          <ul className="flex flex-col gap-1.5">
            {chosen.map((i) => (
              <li key={i.line.id} className="flex justify-between gap-3">
                <span>{t('ret.back', { qty: formatQuantityNumber(i.quantityUnits, i.line.unitScale ?? 1), name: `${i.line.productName}${i.line.sizeLabel ? ` · ${i.line.sizeLabel}` : ''}` })} · {t(`ret.condition.${i.condition}`)}</span>
                <span className="font-semibold tabular">{money(i.valueMinor)}</span>
              </li>
            ))}
            {outLines.map((l) => (
              <li key={l.key} className="flex justify-between gap-3">
                <span>{t('exch.out', { qty: formatQuantityNumber(l.quantityUnits, l.scale), name: l.size ? `${l.product.name} · ${l.size.label}` : l.product.name })}</span>
                <span className="font-semibold tabular">{money(l.lineTotalMinor)}</span>
              </li>
            ))}
          </ul>
          <p className="text-body font-semibold">{splitWords()}</p>
          <p className="text-secondary text-muted">{t(`ret.reason.${reason}.label`)}{note.trim() ? ` · ${note.trim()}` : ''}</p>
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
