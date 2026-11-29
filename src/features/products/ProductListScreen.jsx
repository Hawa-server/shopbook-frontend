// Stock tab → the product list (FE5), with FE6's stock on top of it.
// Search as you type (AC22, fast with 2,000 products: AC23), filter by type (Epic 1 AC24) and by stock (All,
// Low, Out of stock, Below zero: Epic 2 AC14; a product matches when any of its sizes does), each product's
// stock, its worst size's label with the sizes concerned ("Out of stock: 41"), and its retail price; "Not
// sent yet" on unsent ones. For the owner, "Cost price needed" (AC17). For owner and manager: "Check the
// shelf" and "Low stock" (Epic 2 AC21, AC24), show hidden products (AC28) and Add product. Sales associates
// only view (AC31). To stay fast on cheap phones (AC17), 50 rows show at first, then "Show more".

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useCatalog } from './productData.js';
import { PRODUCT_TYPES, activeSizesOf, searchProducts, totalUnits } from './catalog.js';
import { STOCK_FILTERS, belowZeroList, lowStockList, matchesStockFilter, productStockSummary, stockLines } from '../stock/stockLists.js';
import { quantityText } from './quantityText.js';
import Screen from '../../components/Screen.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import MoneyText from '../../components/MoneyText.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

// The chip for a stock level: never colour alone (design.md §6). Nothing when stock is fine.
// `sizes`: the size labels concerned, when only some sizes have this status ("Out of stock: 41, 42").
export function StockChip({ status, sizes = [] }) {
  const { t } = useT();
  const word = { belowZero: 'stock.status.belowZero', out: 'stock.status.out', low: 'stock.status.low' }[status];
  if (!word) return null;
  const label = sizes.length ? t('stock.statusWithSizes', { status: t(word), sizes: sizes.join(', ') }) : t(word);
  const kind = { belowZero: 'attention', out: 'owes', low: 'low' }[status];
  return <StatusChip kind={kind} label={label} />;
}

// A row that leads to a list needing attention (Cost price needed, Check the shelf, Low stock).
function AttentionRow({ tone, text, onOpen }) {
  const colours = tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-low-soft text-low';
  return (
    <button type="button" onClick={onOpen} className={`flex min-h-tap items-center gap-3 rounded-card px-4 py-3 text-left font-semibold ${colours}`}>
      <Icon name="warning" />
      <span className="flex-1">{text}</span>
      <Icon name="chevron" />
    </button>
  );
}

const PAGE = 50; // rows shown at first, and added by each "Show more"

// One product in the list: a real button that opens the product page.
function ProductRow({ product, units, summary, unsentStock, currency, onOpen }) {
  const { t } = useT();
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
        <span className="min-w-0 flex-1">
          <span className="block text-item font-semibold">{product.name}</span>
          <span className="block text-secondary text-muted">{t('stock.left', { qty: quantityText(units, product, t) })}</span>
          <span className="mt-1 flex flex-wrap gap-1.5">
            <StockChip status={summary.status} sizes={summary.labels} />
            {(product.pending || unsentStock) && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
          </span>
        </span>
        <MoneyText minor={product.retailMinor} currency={currency} />
      </button>
    </li>
  );
}

export default function ProductListScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness } = useAuth();
  const catalog = useCatalog(openBusiness?.id);
  const [query, setQuery] = useState('');
  const [type, setType] = useState(null);
  const [showHidden, setShowHidden] = useState(false);
  const [stockFilter, setStockFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const role = openBusiness?.role;
  const canEdit = role === 'owner' || role === 'manager';
  const isOwner = role === 'owner';

  // Each product's stock lines (sizes) and its row summary, worked out once per change.
  const rows = useMemo(() => {
    if (!catalog) return [];
    return searchProducts(catalog.products, { query, type, showHidden }).map((product) => {
      const sizes = activeSizesOf(catalog.sizes, product.id);
      const lines = stockLines(product, sizes, catalog.levels, catalog.threshold);
      return { product, lines, units: totalUnits(product, sizes, catalog.levels), summary: productStockSummary(lines) };
    });
  }, [catalog, query, type, showHidden]);
  const found = useMemo(() => rows.filter((r) => matchesStockFilter(r.summary, stockFilter)), [rows, stockFilter]);
  // Owner and manager: how many sizes need a look (every visible product, whatever the search).
  const attention = useMemo(() => {
    if (!catalog || !canEdit) return { shelf: 0, low: 0 };
    const all = catalog.products.flatMap((p) => stockLines(p, activeSizesOf(catalog.sizes, p.id), catalog.levels, catalog.threshold));
    return { shelf: belowZeroList(all).length, low: lowStockList(all, catalog.threshold).length };
  }, [catalog, canEdit]);
  const costNeeded = useMemo(() => (isOwner && catalog ? catalog.products.filter((p) => !p.isHidden && p.costMinor == null).length : 0), [catalog, isOwner]);

  const addAction = canEdit ? (
    <Button full onClick={() => navigate('/stock/new')}>
      {t('product.add')}
    </Button>
  ) : null;

  if (!catalog) return <Screen title={t('stock.title')} subtitle={openBusiness?.name} />;
  const noProducts = catalog.products.filter((p) => !p.isHidden).length === 0 && !showHidden;

  return (
    <Screen title={t('stock.title')} subtitle={openBusiness?.name} action={addAction}>
      {attention.shelf > 0 && <AttentionRow tone="danger" text={t('stock.checkShelfRow', { count: attention.shelf })} onOpen={() => navigate('/stock/check-shelf')} />}
      {attention.low > 0 && <AttentionRow tone="low" text={t('stock.lowRow', { count: attention.low })} onOpen={() => navigate('/stock/low')} />}
      {costNeeded > 0 && <AttentionRow tone="low" text={t('product.costNeeded', { count: costNeeded })} onOpen={() => navigate('/stock/cost-needed')} />}

      {noProducts ? (
        <EmptyState icon="box" message={t('product.none')} />
      ) : (
        <>
          <Field label={t('product.find')} value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} type="search" autoComplete="off" />
          <div role="group" aria-label={t('stock.filter.label')} className="flex flex-wrap gap-2">
            {STOCK_FILTERS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={stockFilter === value}
                onClick={() => { setStockFilter(value); setShown(PAGE); }}
                className={`min-h-tap rounded-full border-[1.5px] px-4 font-semibold ${stockFilter === value ? 'border-primary bg-primary text-paper' : 'border-input-line bg-paper text-ink'}`}
              >
                {t(`stock.filter.${value}`)}
              </button>
            ))}
          </div>
          <div role="group" aria-label={t('product.type')} className="flex flex-wrap gap-2">
            {[null, ...PRODUCT_TYPES].map((value) => (
              <button
                key={value ?? 'all'}
                type="button"
                aria-pressed={type === value}
                onClick={() => { setType(value); setShown(PAGE); }}
                className={`min-h-tap rounded-full border-[1.5px] px-4 font-semibold ${type === value ? 'border-primary bg-primary text-paper' : 'border-input-line bg-paper text-ink'}`}
              >
                {value ? t(`productType.${value}.label`) : t('productType.all.label')}
              </button>
            ))}
          </div>
          {canEdit && (
            <Button variant="quiet" size="sm" onClick={() => setShowHidden((v) => !v)}>
              {showHidden ? t('product.showVisible') : t('product.showHidden')}
            </Button>
          )}

          {found.length === 0 ? (
            <EmptyState
              icon="box"
              message={query ? t('product.noMatch', { query: query.trim() }) : t('product.noneHere')}
              actionLabel={canEdit && query.trim() ? t('product.addNamed', { name: query.trim() }) : undefined}
              onAction={() => navigate(`/stock/new?name=${encodeURIComponent(query.trim())}`)}
            />
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {found.slice(0, shown).map((row) => (
                  <ProductRow
                    key={row.product.id}
                    product={row.product}
                    units={row.units}
                    summary={row.summary}
                    unsentStock={catalog.unsentStockProducts.has(row.product.id)}
                    currency={openBusiness.currency}
                    onOpen={() => navigate(`/stock/${row.product.id}`)}
                  />
                ))}
              </ul>
              {found.length > shown && (
                <Button variant="secondary" full onClick={() => setShown((n) => n + PAGE)}>
                  {t('stock.showMore')}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </Screen>
  );
}
