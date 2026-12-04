// Review the sale (FE7, Epic 3 AC3–AC4, AC8–AC14, AC18–AC20; design.md §7.1).
// - Each line: − / + or typed quantity (half yards for yard products, AC3, AC38), Remove (AC4), and Change
//   price: the agreed price with the set price still visible, a quick note (Bargained, Regular customer,
//   Damaged item, Bulk buyer) or Type my own, required when the price changed (AC8, AC9); "Below the
//   wholesale price" in words (AC10). A cost is never shown or sent.
// - Totals by api.md's sale rule: a half yard at an odd price shows its ROUNDED amount before confirming.
// - Payment: only the business's switched-on methods; Cash (with "Received" and the change to give, AC14),
//   MoMo, Cash and MoMo with two amounts that must add up exactly (AC13), Credit, or Part-paid (an amount
//   now, the rest on credit) (AC12).
// - Customer (part B): required for any credit, optional otherwise (AC15, AC17); chosen or added without
//   leaving the sale. Credit limit (AC16): "This takes Ama to GH₵ 650.00, over the limit of GH₵ 500.00": a
//   sales associate can't continue on credit; the owner or a manager can (the server flags the sale).
// - Continue opens the confirmation (AC18): every item, the total, the payment, "A confirmed sale can't be
//   changed.", Back and Confirm sale. Confirming saves on the phone at once, even offline (AC19).

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney, formatMoneyPlain } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { quantityText } from '../products/quantityText.js';
import { readQuantityBox } from '../stock/stockLists.js';
import { useSellData } from './sellData.js';
import { useSellCart } from './SellCart.jsx';
import { NotRegisteredError, saveSale } from './saleActions.js';
import { QUICK_NOTES, changeToGive, isCredit, lineProblems, paymentChoices, paymentsFor, saleLines, salePayload, totalsOf } from './sellRules.js';
import { paymentName } from './receiptWords.js';
import { creditCheck } from './customerRules.js';
import { unsentChangeFor } from '../customers/debtRules.js';
import CustomerSheet from './CustomerSheet.jsx';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Sheet from '../../components/Sheet.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import StatusChip from '../../components/StatusChip.jsx';

export default function ReviewSaleScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness, me, reference } = useAuth();
  const data = useSellData(openBusiness?.id);
  const { cart, setQuantity, setPrice, remove, setPayment, setCustomer, reset } = useSellCart();
  const [choosingCustomer, setChoosingCustomer] = useState(false);
  const [pricing, setPricing] = useState(null); // the line whose price sheet is open
  const [problems, setProblems] = useState({});
  const [payError, setPayError] = useState(null);
  const [confirm, setConfirm] = useState(null); // { lines, payments, totals }
  const [formError, setFormError] = useState(null);
  const currency = openBusiness?.currency;
  const country = findCountry(reference, openBusiness?.country);

  if (!data) return <FormScreen title={t('sell.reviewTitle')} back />;
  const { catalog } = data;
  const find = { product: (id) => catalog.products.find((p) => p.id === id), size: (id) => catalog.sizes.find((s) => s.id === id) };
  const lines = saleLines(cart.lines.filter((l) => find.product(l.productId)), cart.priceType, find);
  const total = totalsOf(lines, []).subtotalMinor;
  const methods = data.settings.paymentMethods ?? openBusiness?.paymentMethods ?? ['cash'];
  const choices = paymentChoices(methods);
  const choice = choices.includes(cart.payment.choice) ? cart.payment.choice : null;
  const money = (text) => readMoneyField(text, currency, { optional: true });
  const cashPart = choice === 'cash' ? total : choice === 'both' ? (money(cart.payment.cash).minor ?? 0) : 0;
  const received = money(cart.payment.received);
  const change = received.ok ? changeToGive(received.minor, cashPart) : null;

  if (lines.length === 0) {
    return (
      <FormScreen title={t('sell.reviewTitle')} back actions={<Button full onClick={() => navigate('/sell', { replace: true })}>{t('sell.backToSell')}</Button>}>
        <EmptyState icon="bag" message={t('sell.nothingYet')} />
      </FormScreen>
    );
  }

  // − / + by one unit (a whole item, or half a yard).
  const step = (line, delta) => setQuantity(line.key, Math.max(line.quantityUnits + delta, 1));

  // Checks the lines and the payment, then opens the confirmation.
  function review() {
    setFormError(null);
    const found = lineProblems(lines);
    setProblems(found);
    let payments = [];
    if (total > 0) {
      if (!choice) return setPayError(t('sell.error.choosePayment'));
      const amounts = {
        cash: money(cart.payment.cash).minor ?? 0, mobile_money: money(cart.payment.mobile_money).minor ?? 0,
        part: money(cart.payment.part).minor ?? 0, partMethod: methods.includes(cart.payment.partMethod) ? cart.payment.partMethod : (methods.length === 1 ? methods[0] : null),
      };
      const result = paymentsFor(choice, total, amounts);
      if (result.error) return setPayError(t(result.error));
      payments = result.payments;
    }
    // Any credit needs a customer (AC15); then the credit limit (AC16).
    const creditMinor = totalsOf(lines, payments).creditMinor;
    let overLimit = null;
    if (creditMinor > 0) {
      if (!cart.customer) return setPayError(t('sell.error.needCustomer'));
      const check = creditCheck(customerRow(cart.customer), unsentChangeFor(cart.customer.id, data.outbox), creditMinor);
      if (check.over) {
        overLimit = t('sell.overLimit', { name: cart.customer.name, balance: formatMoney(check.newBalanceMinor, currency), limit: formatMoney(check.limitMinor, currency) });
        if (openBusiness.role === 'associate') return setPayError(`${overLimit} ${t('sell.overLimitStop')}`);
      }
    }
    setPayError(null);
    if (Object.keys(found).length) return;
    const withIds = lines.map((l) => ({ ...l, itemId: crypto.randomUUID() }));
    const paid = payments.map((p) => ({ ...p, paymentId: crypto.randomUUID() }));
    setConfirm({ lines: withIds, payments: paid, totals: totalsOf(withIds, paid), overLimit });
  }

  // Saves the sale on the phone (offline is fine) and shows "Sale saved".
  async function save() {
    try {
      const payload = salePayload({
        lines: confirm.lines, payments: confirm.payments, priceType: cart.priceType, customerId: cart.customer?.id ?? null,
        locationId: catalog.locationId, editOps: data.editOps, recordedAt: new Date().toISOString(),
      });
      const newCustomer = cart.customer?.isNew ? { customerId: cart.customer.id, fields: cart.customer.fields } : null;
      const { saleId } = await saveSale(openBusiness.id, { payload, lines: confirm.lines, userId: me.user.id, newCustomer });
      reset();
      navigate(`/sell/saved/${saleId}`, { replace: true });
    } catch (error) {
      setConfirm(null);
      setFormError(error instanceof NotRegisteredError ? t('sell.registerFirst') : t('errors.unexpected'));
    }
  }

  const levelOf = (line) => catalog.levels.get(line.key) ?? 0;
  // The customer's row (server balance and limit), or for one added during this sale: nothing owed yet and
  // the business's default limit (the server copies it in when the customer is saved).
  function customerRow(customer) {
    if (customer.isNew) return { balanceMinor: 0, creditLimitMinor: data.settings.defaultCreditLimitMinor ?? null };
    return data.customers.find((c) => c.id === customer.id) ?? { balanceMinor: 0, creditLimitMinor: null };
  }
  const chosenOwes = cart.customer ? (customerRow(cart.customer).balanceMinor ?? 0) + unsentChangeFor(cart.customer.id, data.outbox) : 0;
  const chosenUpdating = cart.customer ? cart.customer.isNew || unsentChangeFor(cart.customer.id, data.outbox) !== 0 : false;

  return (
    <FormScreen
      title={t('sell.reviewTitle')}
      subtitle={t(`sell.priceType.${cart.priceType}`)}
      back
      onSubmit={review}
      actions={
        <>
          {formError && <Banner tone="danger">{formError}</Banner>}
          <p className="flex items-baseline justify-between">
            <span className="text-body font-semibold">{t('sell.total')}</span>
            <span className="text-money-lg font-extrabold tabular">{formatMoney(total, currency)}</span>
          </p>
          <Button type="submit" full>
            {t('sell.continue')}
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-2">
        {lines.map((line) => (
          <li key={line.key} className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-item font-semibold">
                {line.product.name}
                {line.size ? ` · ${line.size.label}` : ''}
              </span>
              <span className="text-item font-bold tabular">{formatMoney(line.lineTotalMinor, currency)}</span>
            </div>
            <QuantityRow line={line} onStep={(d) => step(line, d)} onType={(units) => setQuantity(line.key, units)} />
            <p className="text-secondary text-muted tabular">
              {line.agreedPriceMinor !== line.setPriceMinor
                ? t('sell.agreedAndSet', { agreed: formatMoney(line.agreedPriceMinor, currency), set: formatMoney(line.setPriceMinor, currency) })
                : t('sell.eachPrice', { price: formatMoney(line.setPriceMinor, currency) })}
              {line.needsNote && line.priceNote ? ` · ${line.priceNote}` : ''}
            </p>
            {line.belowWholesale && <Banner tone="info">{t('sell.belowWholesale')}</Banner>}
            {levelOf(line) - line.quantityUnits < 0 && <p className="text-secondary font-semibold text-low">{t('sell.stockZero')}</p>}
            {problems[line.key] && <Banner tone="danger">{t(problems[line.key])}</Banner>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPricing(line)}>
                {t('sell.changePrice')}
              </Button>
              <Button variant="quiet" size="sm" onClick={() => remove(line.key)}>
                {t('sell.removeLine')}
              </Button>
            </div>
          </li>
        ))}
      </ul>

      {total > 0 && (
        <FormSection title={t('sell.payment')}>
          <ChoiceButtons
            label={t('sell.howPaid')}
            options={choices}
            value={choice}
            onChange={(c) => { setPayment({ choice: c }); setPayError(null); }}
            labelOf={(c) => paymentName(c, t, country)}
            error={payError}
          />
          {choice === 'both' && (
            <>
              <MoneyField label={paymentName('cash', t, country)} currency={currency} value={cart.payment.cash} onChange={(cash) => setPayment({ cash })} />
              <MoneyField label={paymentName('mobile_money', t, country)} currency={currency} value={cart.payment.mobile_money} onChange={(v) => setPayment({ mobile_money: v })} />
            </>
          )}
          {choice === 'part' && (
            <>
              {methods.length > 1 && (
                <ChoiceButtons label={t('sell.partHow')} options={methods} value={cart.payment.partMethod} onChange={(m) => setPayment({ partMethod: m })} labelOf={(m) => paymentName(m, t, country)} />
              )}
              <MoneyField label={t('sell.partNow')} currency={currency} value={cart.payment.part} onChange={(v) => setPayment({ part: v })} />
              {money(cart.payment.part).minor > 0 && money(cart.payment.part).minor < total && (
                <p className="text-body font-semibold">{t('sell.restOnCredit', { amount: formatMoney(total - money(cart.payment.part).minor, currency) })}</p>
              )}
            </>
          )}
          {(choice === 'cash' || choice === 'both') && (
            <>
              <MoneyField label={t('sell.received')} hint={t('field.optional')} currency={currency} value={cart.payment.received} onChange={(v) => setPayment({ received: v })} optional />
              {change != null && (
                <p role="status" className="text-title font-bold tabular">
                  {t('sell.change', { received: formatMoney(received.minor, currency), change: formatMoney(change, currency) })}
                </p>
              )}
            </>
          )}
        </FormSection>
      )}

      {/* The customer: required for credit (AC15), optional otherwise (AC17). */}
      <FormSection title={isCredit(choice) ? t('sell.customer.title') : t('sell.customer.optional')}>
        {cart.customer ? (
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="block text-item font-semibold">{cart.customer.name}</span>
              <span className="mt-1 flex flex-wrap gap-1.5">
                {cart.customer.isNew && <StatusChip kind="pending" label={t('sell.customer.new')} />}
                {chosenOwes > 0 && <StatusChip kind="owes" label={t('sell.customer.owes', { amount: formatMoney(chosenOwes, currency) })} />}
                {chosenUpdating && !cart.customer.isNew && <StatusChip kind="pending" label={t('sell.customer.updating')} />}
              </span>
            </span>
            <Button variant="quiet" size="sm" onClick={() => setCustomer(null)}>{t('sell.removeLine')}</Button>
          </div>
        ) : null}
        <Button variant="secondary" full onClick={() => setChoosingCustomer(true)}>
          {cart.customer ? t('sell.customer.change') : t('sell.customer.choose')}
        </Button>
      </FormSection>

      {choosingCustomer && (
        <CustomerSheet
          customers={data.customers}
          outbox={data.outbox}
          currency={currency}
          country={country}
          defaultLanguage={data.settings.defaultLanguage ?? 'en'}
          onChoose={(c) => { setCustomer(c); setChoosingCustomer(false); setPayError(null); }}
          onClose={() => setChoosingCustomer(false)}
        />
      )}

      {pricing && (
        <PriceSheet
          line={lines.find((l) => l.key === pricing.key) ?? pricing}
          currency={currency}
          onClose={() => setPricing(null)}
          onSave={(agreed, note) => { setPrice(pricing.key, agreed, note); setPricing(null); setProblems({}); }}
        />
      )}

      {confirm && (
        <ConfirmSheet title={t('sell.confirmTitle')} confirmLabel={t('sell.confirmSale')} cancelLabel={t('common.back')} note={t('sell.cantChange')} warning={confirm.overLimit} onConfirm={save} onClose={() => setConfirm(null)}>
          <ul className="flex flex-col gap-2">
            {confirm.lines.map((l) => (
              <li key={l.key} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold">{l.product.name}{l.size ? ` · ${l.size.label}` : ''}</span>
                  <span className="block text-secondary text-muted tabular">{lineText(l, currency, t)}</span>
                  {l.needsNote && <span className="block text-secondary text-muted">{l.priceNote}</span>}
                </span>
                <span className="font-bold tabular">{formatMoney(l.lineTotalMinor, currency)}</span>
              </li>
            ))}
          </ul>
          <p className="flex items-baseline justify-between border-t border-line pt-2">
            <span className="font-semibold">{t('sell.total')}</span>
            <span className="text-money-lg font-extrabold tabular">{formatMoney(confirm.totals.subtotalMinor, currency)}</span>
          </p>
          {confirm.payments.map((p) => (
            <p key={p.paymentId} className="flex justify-between text-body">
              <span>{paymentName(p.method, t, country)}</span>
              <span className="tabular">{formatMoney(p.amountMinor, currency)}</span>
            </p>
          ))}
          {confirm.totals.creditMinor > 0 && (
            <p className="flex justify-between text-body font-semibold">
              <span>{t('sell.onCredit')}</span>
              <span className="tabular">{formatMoney(confirm.totals.creditMinor, currency)}</span>
            </p>
          )}
          {cart.customer && <p className="text-body">{t('sell.customer.forName', { name: cart.customer.name })}</p>}
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}

// "1 × GH₵ 120.00", or for yard products "2.5 yards × GH₵ 35.00" (design.md: one receipt-line format).
export function lineText(line, currency, t) {
  const qty = line.scale === 2 ? quantityText(line.quantityUnits, line.product, t) : formatQuantityNumber(line.quantityUnits, 1);
  return `${qty} × ${formatMoney(line.agreedPriceMinor, currency)}`;
}

// − / quantity / + for one line; typing is read when the box loses focus (whole units or half yards).
function QuantityRow({ line, onStep, onType }) {
  const { t } = useT();
  const [text, setText] = useState(null);
  const shown = text ?? formatQuantityNumber(line.quantityUnits, line.scale);
  const [error, setError] = useState(null);
  function commit() {
    if (text == null) return;
    const r = readQuantityBox(text, line.scale, { required: true });
    if (!r.ok) return setError(t(r.error));
    setError(null);
    setText(null);
    onType(r.units);
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => { setText(null); onStep(-1); }} aria-label={t('sell.less')} disabled={line.quantityUnits <= 1}>−</Button>
        <input
          aria-label={t('sell.quantity', { name: line.product.name })}
          value={shown}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          inputMode="decimal"
          autoComplete="off"
          className="min-h-tap w-20 rounded-input border-[1.5px] border-input-line bg-paper text-center text-body font-bold tabular"
        />
        <Button variant="secondary" size="sm" onClick={() => { setText(null); onStep(1); }} aria-label={t('sell.more')}>+</Button>
        <span className="text-secondary text-muted">{line.scale === 2 ? t('product.unit.yard') : ''}</span>
      </div>
      {error && <p className="text-secondary font-semibold text-danger">{error}</p>}
    </div>
  );
}

// Change price (AC8–AC10): the agreed price (the set price stays visible), and the note it needs.
function PriceSheet({ line, currency, onClose, onSave }) {
  const { t } = useT();
  // The agreed price as typed text (no symbol, no grouping), or empty when it's the set price.
  const startText = line.agreedPriceMinor === line.setPriceMinor ? '' : formatMoneyPlain(line.agreedPriceMinor, currency).replaceAll(currency.groupSeparator, '');
  const [price, setPriceText] = useState(startText);
  const quickWords = QUICK_NOTES.map((k) => t(`sell.note.${k}`));
  const [note, setNote] = useState(line.priceNote ?? '');
  const [own, setOwn] = useState(Boolean(line.priceNote) && !quickWords.includes(line.priceNote));
  const [error, setError] = useState(null);
  const read = readMoneyField(price, currency, { optional: true });
  const agreed = read.ok ? read.minor : null;
  const changed = agreed != null && agreed !== line.setPriceMinor;

  function save() {
    if (!read.ok) return setError(t(read.error));
    if (!changed) return onSave(null, '');
    if (!note.trim()) return setError(t('sell.error.noteNeeded'));
    if (note.trim().length > 200) return setError(t('stock.error.noteLong'));
    onSave(agreed, note.trim());
  }

  return (
    <Sheet open title={t('sell.changePriceFor', { name: line.product.name })} onClose={onClose} footer={<Button full onClick={save}>{t('common.save')}</Button>}>
      <div className="flex flex-col gap-4">
        <p className="text-body">{t('sell.setPrice', { price: formatMoney(line.setPriceMinor, currency) })}</p>
        <MoneyField label={t('sell.agreedPrice')} currency={currency} value={price} onChange={(v) => { setPriceText(v); setError(null); }} optional hint={t('sell.agreedHint')} />
        {changed && (
          <>
            <ChoiceButtons
              label={t('sell.noteLabel')}
              options={[...QUICK_NOTES, 'own']}
              value={own ? 'own' : QUICK_NOTES[quickWords.indexOf(note)] ?? null}
              onChange={(k) => { if (k === 'own') { setOwn(true); setNote(''); } else { setOwn(false); setNote(t(`sell.note.${k}`)); } setError(null); }}
              labelOf={(k) => (k === 'own' ? t('sell.note.own') : t(`sell.note.${k}`))}
            />
            {own && <Field label={t('sell.note.ownLabel')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoComplete="off" />}
          </>
        )}
        {error && <Banner tone="danger">{error}</Banner>}
      </div>
    </Sheet>
  );
}
