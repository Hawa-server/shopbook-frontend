// A size's stock history (Epic 2: AC25). Owner and manager only. Newest first: every movement (starting
// stock, added, sold, returned, exchanged, removed) and every count, with the date and time, who made it,
// the quantity, the reason and the note. A count shows its difference worked out by the stock rule (it
// corrects itself when late records arrive) and "Check this count" when a record near it arrived late.
//
// Built from the rows this phone pulled (works offline). Names come from the `teamMember` rows the server
// sends to the owner and managers ("You" for this person's own records).

import { useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { SYNC_STATE } from '../../sync/records.js';
import { useCatalog } from '../products/productData.js';
import { quantityText } from '../products/quantityText.js';
import { useTeamNames, useSizeRecords } from './stockData.js';
import { historyEntries, signedQuantity, whoMade } from './stockLists.js';
import Screen from '../../components/Screen.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import EmptyState from '../../components/EmptyState.jsx';

export default function SizeHistoryScreen() {
  const { t } = useT();
  const { productId, sizeId: sizeParam } = useParams();
  const sizeId = sizeParam === '-' ? null : sizeParam;
  const { openBusiness, me } = useAuth();
  const catalog = useCatalog(openBusiness?.id);
  const records = useSizeRecords(openBusiness?.id, productId, sizeId);
  const team = useTeamNames(openBusiness?.id);
  const product = catalog?.products.find((p) => p.id === productId);
  const size = catalog?.sizes.find((s) => s.id === sizeId);
  const timezone = openBusiness?.timezone;

  if (!catalog || !records || !product) return <Screen title={t('stock.history.title')} back />;
  const scale = product.unitScale ?? 1;
  const entries = historyEntries(records.movements, records.counts);
  const who = (recordedBy) => {
    const w = whoMade(recordedBy, { myUserId: me?.user?.id, team });
    return t(w.key, w.params);
  };

  return (
    <Screen title={t('stock.history.title')} subtitle={size ? `${product.name} · ${t('stock.sizeLabel', { size: size.label })}` : product.name} back>
      {entries.length === 0 ? (
        <EmptyState icon="box" message={t('stock.history.none')} />
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map(({ kind, row, result }) => (
            <li key={row.id} className="flex flex-col gap-1 rounded-card bg-paper px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-item font-semibold">{kind === 'count' ? t('stock.history.count') : t(`stock.type.${row.type ?? 'restock'}`)}</span>
                <span className="text-item font-bold tabular">
                  {kind === 'count' ? quantityText(row.countedUnits, product, t) : signedQuantity(row.quantityUnits, scale)}
                </span>
              </div>
              {kind === 'count' && (
                <p className="text-body">
                  {result.differenceUnits === 0
                    ? t('stock.count.correct')
                    : t('stock.count.result', { counted: formatQuantityNumber(row.countedUnits, scale), expected: formatQuantityNumber(result.expectedUnits, scale), diff: signedQuantity(result.differenceUnits, scale) })}
                </p>
              )}
              {row.reason && (
                <p className="text-body">{t(kind === 'count' ? `stock.countReason.${row.reason}.label` : `stock.removal.${row.reason}.label`)}</p>
              )}
              {row.note && <p className="text-body text-ink-2">{row.note}</p>}
              <p className="text-secondary text-muted">
                {who(row.recordedBy)} · {formatDay(row.recordedAt, timezone, dateNames(t))} {formatTime(row.recordedAt, timezone)}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {row.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
                {row.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
                {kind === 'count' && result.needsCheck && <StatusChip kind="low" label={t('stock.history.checkCount')} />}
                {row.flags?.belowZeroOnArrival && <StatusChip kind="low" label={t('stock.flag.belowZeroOnArrival')} />}
                {row.flags?.clockSkew && <StatusChip kind="low" label={t('stock.flag.clockSkew')} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}
