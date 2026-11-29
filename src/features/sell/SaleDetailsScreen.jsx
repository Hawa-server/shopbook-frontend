// One sale's details (FE7 part B, Epic 3 AC25): everything its confirmation showed (the receipt), the
// customer, its sync state, and its flags in words: only the flags the server let this person see (a flag
// they may not see isn't in the row at all, api.md). Corrections beneath it come with FE9. There is NO edit
// or delete (AC23): a confirmed sale never changes. The receipt can be sent again.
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
import Screen from '../../components/Screen.jsx';
import Banner from '../../components/Banner.jsx';
import StatusChip from '../../components/StatusChip.jsx';

// The sale flags api.md lists, in the order shown (Enums, "sale flag").
const FLAGS = ['belowZeroOnArrival', 'overCreditLimit', 'belowCost', 'olderPrice', 'roundedLine', 'methodDisabled', 'afterDayClose', 'clockSkew'];

export default function SaleDetailsScreen() {
  const { t } = useT();
  const { saleId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const sale = useSale(openBusiness?.id, saleId);
  const data = useSellData(openBusiness?.id);
  const team = useTeamNames(openBusiness?.id);
  if (sale === undefined || !data) return <Screen title={t('sales.details')} back />;
  if (!sale) return <Screen title={t('sales.details')} back><Banner tone="info">{t('product.notFound')}</Banner></Screen>;
  const country = findCountry(reference, openBusiness?.country);
  const customer = sale.customerId ? data.customers.find((c) => c.id === sale.customerId) ?? null : null;
  const who = whoMade(sale.recordedBy, { myUserId: me?.user?.id, team });
  const flags = FLAGS.filter((f) => sale.flags?.[f] === true);

  return (
    <Screen title={t('sales.details')} subtitle={sale.receiptNumber} back>
      <div className="flex flex-wrap gap-1.5">
        {sale.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
        {sale.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
        {flags.map((f) => (
          <StatusChip key={f} kind={f === 'belowCost' || f === 'overCreditLimit' || f === 'belowZeroOnArrival' ? 'attention' : 'low'} label={t(`sale.flag.${f}`)} />
        ))}
      </div>
      {customer && <p className="text-body">{t('sell.customer.forName', { name: customer.name })}</p>}
      <ReceiptCard sale={sale} settings={data.settings} business={openBusiness} country={country} servedBy={t(who.key, who.params)} />
      <SendReceipt sale={sale} customer={customer} settings={data.settings} business={openBusiness} country={country} />
    </Screen>
  );
}
