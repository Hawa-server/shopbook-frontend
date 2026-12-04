// The Low stock list (Epic 2: AC21, AC22). Owner and manager only. Every size that's low or out of stock,
// most urgent first (out of stock, then the lowest compared with its level), each with its words ("Low
// stock", "Out of stock": never colour alone). Hidden products and products with warnings off are left out.
// Tapping one opens the product, where Stock in is the main action.

import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useCatalog } from '../products/productData.js';
import { quantityText } from '../products/quantityText.js';
import { StockChip } from '../products/ProductListScreen.jsx';
import { allStockLines } from './stockData.js';
import { lowStockList } from './stockLists.js';
import Screen from '../../components/Screen.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

export default function LowStockScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness } = useAuth();
  const catalog = useCatalog(openBusiness?.id);
  if (!catalog) return <Screen title={t('stock.low.title')} back />;
  const lines = lowStockList(allStockLines(catalog), catalog.threshold);

  return (
    <Screen title={t('stock.low.title')} subtitle={openBusiness?.name} back>
      {lines.length === 0 ? (
        <EmptyState icon="box" message={t('stock.low.none')} />
      ) : (
        <ul className="flex flex-col gap-2">
          {lines.map((line) => (
            <li key={line.key}>
              <button type="button" onClick={() => navigate(`/stock/${line.product.id}`)} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
                <span className="min-w-0 flex-1">
                  <span className="block text-item font-semibold">{line.product.name}</span>
                  <span className="block text-secondary text-muted">
                    {line.size ? `${t('stock.sizeLabel', { size: line.size.label })} · ` : ''}
                    {t('stock.left', { qty: quantityText(line.units, line.product, t) })}
                  </span>
                  <span className="mt-1 flex">
                    <StockChip status={line.status} />
                  </span>
                </span>
                <Icon name="chevron" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}
