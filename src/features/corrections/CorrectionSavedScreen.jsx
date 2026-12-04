// A return's or exchange's page (FE9, Epic 3 AC32): "Return saved: K7M-0051" / "Exchange saved: K7M-0052", "Saved on this phone · sends when
// online" until sent, what came back and how it was settled, and Send receipt on WhatsApp or SMS in the
// customer's language (a number can be typed for a sale without a customer; it isn't kept). Permanent: no
// edit, delete or reversal (a mistake is fixed with a new sale, api.md).
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { SYNC_STATE } from '../../sync/records.js';
import { paymentName } from '../sell/receiptWords.js';
import { useSale, useSellData } from '../sell/sellData.js';
import { customerLanguage } from '../customers/messages.js';
import SendToCustomer from '../customers/SendToCustomer.jsx';
import { useCorrection } from './correctionData.js';
import { correctionText } from './correctionText.js';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Icon from '../../components/Icon.jsx';
import StatusChip from '../../components/StatusChip.jsx';

export default function CorrectionSavedScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { correctionId } = useParams();
  const { openBusiness, reference } = useAuth();
  const correction = useCorrection(openBusiness?.id, correctionId);
  const sale = useSale(openBusiness?.id, correction?.originalSaleId);
  const data = useSellData(openBusiness?.id);
  const country = findCountry(reference, openBusiness?.country);
  if (correction === undefined || !data) return <Screen title={t('ret.titleOne')} />;
  if (!correction) return <Screen title={t('ret.titleOne')} back><Banner tone="info">{t('product.notFound')}</Banner></Screen>;
  const isExchange = correction.type === 'exchange';
  const money = (m) => formatMoney(m, openBusiness.currency);
  const customer = correction.customerId ? data.customers.find((c) => c.id === correction.customerId) ?? { id: correction.customerId, name: '' } : { name: '' };

  return (
    <Screen title={t(isExchange ? 'exch.title' : 'ret.titleOne')} subtitle={sale?.receiptNumber} action={<Button variant="secondary" full onClick={() => navigate(`/sell/sales/${correction.originalSaleId}`, { replace: true })}>{t('repay.done')}</Button>}>
      <div role="status" className="flex flex-col items-center gap-2 py-2 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-paid-soft text-paid"><Icon name="check" size={36} /></span>
        <p className="text-title font-bold">{t(isExchange ? 'exch.saved' : 'ret.saved', { receipt: correction.receiptNumber.replace('-', '‑') })}</p>
        {correction.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sell.savedOffline')} />}
        {correction.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
      </div>
      <CorrectionSummary correction={correction} country={country} money={money} />
      <SendToCustomer
        customer={customer}
        country={country}
        whatsAppLabel={t('sell.sendWhatsApp')}
        smsLabel={t('sell.sendSms')}
        text={() => correctionText(correction, { language: customerLanguage(customer, data.settings), business: openBusiness, settings: data.settings, saleReceipt: sale?.receiptNumber ?? '', paymentName: (code, tt) => paymentName(code, tt, country) })}
      />
    </Screen>
  );
}

// What came back (and, for an exchange, what went out) and how it was settled, in words. Shared with the
// sale's details, where every correction is shown beneath the sale.
export function CorrectionSummary({ correction, country, money }) {
  const { t } = useT();
  const items = correction.items ?? [];
  return (
    <section className="flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3">
      {items.filter((i) => i.direction === 'in').map((i) => (
        <p key={i.id} className="flex justify-between gap-3 text-body">
          <span>{t('ret.back', { qty: formatQuantityNumber(i.quantityUnits, i.unitScale ?? 1), name: `${i.productName}${i.sizeLabel ? ` · ${i.sizeLabel}` : ''}` })} · {t(`ret.condition.${i.condition ?? 'restock'}`)}</span>
          <span className="tabular">{money(i.lineValueMinor)}</span>
        </p>
      ))}
      {items.filter((i) => i.direction === 'out').map((i) => (
        <p key={i.id} className="flex justify-between gap-3 text-body">
          <span>{t('exch.out', { qty: formatQuantityNumber(i.quantityUnits, i.unitScale ?? 1), name: `${i.productName}${i.sizeLabel ? ` · ${i.sizeLabel}` : ''}` })}</span>
          <span className="tabular">{money(i.lineValueMinor)}</span>
        </p>
      ))}
      {correction.debtReducedMinor > 0 && <p className="text-secondary text-ink-2">{t('ret.receipt.offDebt', { amount: money(correction.debtReducedMinor) })}</p>}
      {correction.refundMinor > 0 && <p className="text-secondary text-ink-2">{t('ret.receipt.back', { amount: money(correction.refundMinor), method: paymentName(correction.refundMethod, t, country) })}</p>}
      {correction.keptAsCreditMinor > 0 && <p className="text-secondary text-ink-2">{t('ret.receipt.credit', { amount: money(correction.keptAsCreditMinor) })}</p>}
      {correction.noRefundMinor > 0 && <p className="text-secondary text-ink-2">{t('ret.receipt.none', { amount: money(correction.noRefundMinor) })}</p>}
      {correction.extraPaidMinor > 0 && <p className="text-secondary text-ink-2">{t('exch.paid', { amount: money(correction.extraPaidMinor), method: paymentName(correction.extraPaidMethod, t, country) })}</p>}
      {correction.extraCreditMinor > 0 && <p className="text-secondary text-ink-2">{t('exch.credit', { amount: money(correction.extraCreditMinor) })}</p>}
    </section>
  );
}
