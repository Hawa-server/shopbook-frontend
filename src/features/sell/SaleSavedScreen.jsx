// Sale saved (FE7, Epic 3 AC19–AC20; design.md §7.2): a green tick and "Sale saved: K7M-0042", "Saved on this
// phone · sends when online" until it's sent, the receipt card, Send receipt on WhatsApp (main) or by SMS,
// and New sale (Sell is already empty). There is no edit or delete here, or anywhere.
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { SYNC_STATE } from '../../sync/records.js';
import { useSale, useSellData } from './sellData.js';
import ReceiptCard from './ReceiptCard.jsx';
import SendReceipt from './SendReceipt.jsx';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Icon from '../../components/Icon.jsx';
import StatusChip from '../../components/StatusChip.jsx';

export default function SaleSavedScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { saleId } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const sale = useSale(openBusiness?.id, saleId);
  const data = useSellData(openBusiness?.id);
  if (sale === undefined || !data) return <Screen title={t('sell.title')} />;
  if (!sale) return <Screen title={t('sell.title')}><Banner tone="info">{t('product.notFound')}</Banner></Screen>;
  const pending = sale.syncState === SYNC_STATE.PENDING;

  return (
    <Screen
      title={t('sell.title')}
      subtitle={openBusiness?.name}
      action={
        <Button variant="secondary" full onClick={() => navigate('/sell', { replace: true })}>
          {t('sell.newSale')}
        </Button>
      }
    >
      <div role="status" className="flex flex-col items-center gap-2 py-2 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-paid-soft text-paid">
          <Icon name="check" size={36} />
        </span>
        {/* A non-breaking hyphen (display only) keeps "KBC-0004" on one line; the saved number is unchanged. */}
        <p className="text-title font-bold">{t('sell.saved', { receipt: sale.receiptNumber.replace('-', '\u2011') })}</p>
        {pending && <StatusChip kind="pending" label={t('sell.savedOffline')} />}
        {sale.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
      </div>
      <ReceiptCard sale={sale} settings={data.settings} business={openBusiness} country={findCountry(reference, openBusiness?.country)} servedBy={me?.user?.name} />
      <SendReceipt
        sale={sale}
        customer={sale.customerId ? data.customers.find((c) => c.id === sale.customerId) ?? null : null}
        settings={data.settings}
        business={openBusiness}
        country={findCountry(reference, openBusiness?.country)}
      />
    </Screen>
  );
}
