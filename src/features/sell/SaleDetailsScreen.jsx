// One sale's details (FE7 part B, Epic 3 AC25): everything its confirmation showed (the receipt), the
// customer, its sync state, and its flags in words: only the flags the server let this person see (a flag
// they may not see isn't in the row at all, api.md). Corrections beneath it come with FE9. There is NO edit
// or delete (AC23): a confirmed sale never changes. The receipt can be sent again.
// FE9: the sale's state ("Partly returned", "Returned", "Exchanged"), every correction beneath it with the
// flags this person may see, and Return items / Exchange items (owner and manager on any sale; a sales
// associate on their own; while anything is left to come back, counting goods that went out in an exchange).
import { useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { SYNC_STATE } from '../../sync/records.js';
import { useTeamNames } from '../stock/stockData.js';
import { whoMade } from '../stock/stockLists.js';
import { useSale, useSellData } from './sellData.js';
import ReceiptCard from './ReceiptCard.jsx';
import SendReceipt from './SendReceipt.jsx';
import { useNavigate } from 'react-router';
import { formatMoney } from '../../lib/money.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useSaleCorrections } from '../corrections/correctionData.js';
import { anythingLeft, saleState } from '../corrections/correctionRules.js';
import { CorrectionSummary } from '../corrections/CorrectionSavedScreen.jsx';
import Button from '../../components/Button.jsx';
import Screen from '../../components/Screen.jsx';
import Banner from '../../components/Banner.jsx';
import StatusChip from '../../components/StatusChip.jsx';

// The sale flags api.md lists, in the order shown (Enums, "sale flag").
const FLAGS = ['belowZeroOnArrival', 'overCreditLimit', 'belowCost', 'olderPrice', 'roundedLine', 'methodDisabled', 'afterDayClose', 'clockSkew'];
// A correction's flags (api.md Enums, "correction flag"): the return ones have their own words; the others
// say the same as a sale's. Only those in the row are shown (a flag this person may not see isn't there).
const CORRECTION_FLAGS = ['overReturn', 'refundCheck', 'afterReturnPeriod', 'belowZeroOnArrival', 'belowCost', 'olderPrice', 'roundedLine', 'methodDisabled', 'afterDayClose', 'clockSkew'];
const RETURN_FLAG_WORDS = new Set(['overReturn', 'refundCheck', 'afterReturnPeriod']);

export default function SaleDetailsScreen() {
  const { t } = useT();
  const { saleId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const sale = useSale(openBusiness?.id, saleId);
  const data = useSellData(openBusiness?.id);
  const team = useTeamNames(openBusiness?.id);
  const corrections = useSaleCorrections(openBusiness?.id, saleId);
  const navigate = useNavigate();
  if (sale === undefined || !data) return <Screen title={t('sales.details')} back />;
  if (!sale) return <Screen title={t('sales.details')} back><Banner tone="info">{t('product.notFound')}</Banner></Screen>;
  const country = findCountry(reference, openBusiness?.country);
  const customer = sale.customerId ? data.customers.find((c) => c.id === sale.customerId) ?? null : null;
  const who = whoMade(sale.recordedBy, { myUserId: me?.user?.id, team });
  const flags = FLAGS.filter((f) => sale.flags?.[f] === true);
  const state = saleState(sale, corrections ?? []);
  const anyLeft = anythingLeft(sale, corrections ?? []);
  const mayCorrect = openBusiness.role !== 'associate' || sale.recordedBy === me.user.id;
  const money = (m) => formatMoney(m, openBusiness.currency);

  return (
    <Screen title={t('sales.details')} subtitle={sale.receiptNumber} back>
      <div className="flex flex-wrap gap-1.5">
        {sale.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
        {sale.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
        {state && <StatusChip kind="low" label={t(`ret.state.${state}`)} />}
        {flags.map((f) => (
          <StatusChip key={f} kind={f === 'belowCost' || f === 'overCreditLimit' || f === 'belowZeroOnArrival' ? 'attention' : 'low'} label={t(`sale.flag.${f}`)} />
        ))}
      </div>
      {customer && <p className="text-body">{t('sell.customer.forName', { name: customer.name })}</p>}
      <ReceiptCard sale={sale} settings={data.settings} business={openBusiness} country={country} servedBy={t(who.key, who.params)} />
      <SendReceipt sale={sale} customer={customer} settings={data.settings} business={openBusiness} country={country} />
      {sale.syncState !== SYNC_STATE.NOT_ACCEPTED && anyLeft && (
        mayCorrect
          ? (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => navigate(`/sell/sales/${sale.id}/return`)}>{t('ret.title')}</Button>
              <Button variant="secondary" onClick={() => navigate(`/sell/sales/${sale.id}/exchange`)}>{t('exch.titleItems')}</Button>
            </div>
          )
          : <Banner tone="info">{t('ret.askManager')}</Banner>
      )}
      {(corrections ?? []).length > 0 && <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('ret.corrections')}</h2>}
      {(corrections ?? []).map((c) => (
        <button key={c.id} type="button" onClick={() => navigate(`/sell/corrections/${c.id}`)} className="flex flex-col gap-1 text-left">
          <span className="text-item font-semibold">
            {t(c.type === 'exchange' ? 'exch.title' : 'ret.titleOne')} · {c.receiptNumber} · {formatDay(c.recordedAt, openBusiness.timezone, dateNames(t))} {formatTime(c.recordedAt, openBusiness.timezone)}
          </span>
          {c.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
          {c.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
          {CORRECTION_FLAGS.filter((f) => c.flags?.[f] === true).map((f) => <StatusChip key={f} kind="attention" label={t(RETURN_FLAG_WORDS.has(f) ? `ret.flag.${f}` : `sale.flag.${f}`)} />)}
          <CorrectionSummary correction={c} country={country} money={money} />
        </button>
      ))}
    </Screen>
  );
}
