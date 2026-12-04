// Check the shelf (Epic 2: AC24). Owner and manager only. Every size below zero (two phones sold the same
// last items offline, or a removal went past what the phone showed), the furthest below first, with the
// records that took it below zero (what, how many, who, when), and two ways to fix it: Count now and Stock
// in. A size leaves this list by itself once a count or a delivery brings it back to zero or above.
// Receipt numbers of the sales come with FE7, when the app keeps sales.

import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatDay, formatTime } from '../../lib/dates.js';
import { useCatalog } from '../products/productData.js';
import { quantityText } from '../products/quantityText.js';
import { StockChip } from '../products/ProductListScreen.jsx';
import { allStockLines, useBelowZeroCauses, useTeamNames } from './stockData.js';
import { belowZeroList, signedQuantity, whoMade } from './stockLists.js';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import EmptyState from '../../components/EmptyState.jsx';

export default function CheckShelfScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness, me } = useAuth();
  const catalog = useCatalog(openBusiness?.id);
  const lines = catalog ? belowZeroList(allStockLines(catalog)) : [];
  const causes = useBelowZeroCauses(openBusiness?.id, lines);
  const team = useTeamNames(openBusiness?.id);
  const timezone = openBusiness?.timezone;
  if (!catalog) return <Screen title={t('stock.shelf.title')} back />;

  const who = (recordedBy) => {
    const w = whoMade(recordedBy, { myUserId: me?.user?.id, team });
    return t(w.key, w.params);
  };
  const sizeQuery = (line) => (line.size ? `?size=${line.size.id}` : '');

  return (
    <Screen title={t('stock.shelf.title')} subtitle={openBusiness?.name} back>
      {lines.length === 0 ? (
        <EmptyState icon="box" message={t('stock.shelf.none')} />
      ) : (
        <>
          <p className="text-body text-ink-2">{t('stock.shelf.hint')}</p>
          <ul className="flex flex-col gap-2">
            {lines.map((line) => (
              <li key={line.key} className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-item font-semibold">
                    {line.product.name}
                    {line.size ? ` · ${t('stock.sizeLabel', { size: line.size.label })}` : ''}
                  </span>
                  <strong className="tabular">{quantityText(line.units, line.product, t)}</strong>
                </div>
                <StockChip status={line.status} />
                {causes?.get(line.key)?.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-secondary font-semibold text-muted">{t('stock.shelf.took')}</span>
                    <ul className="flex flex-col gap-0.5 text-secondary text-ink-2">
                      {causes.get(line.key).map((m) => (
                        <li key={m.id}>
                          {t(`stock.type.${m.type ?? 'sale'}`)} {signedQuantity(m.quantityUnits, line.product.unitScale ?? 1)} · {who(m.recordedBy)} · {formatDay(m.recordedAt, timezone, dateNames(t))} {formatTime(m.recordedAt, timezone)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" size="sm" onClick={() => navigate(`/stock/${line.product.id}/count${sizeQuery(line)}`)}>
                    {t('stock.shelf.countNow')}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => navigate(`/stock/${line.product.id}/in`)}>
                    {t('stock.in')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Screen>
  );
}
