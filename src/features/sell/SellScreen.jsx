// Sell (FE7, Epic 3 AC1–AC7; design.md §7.1): the fastest screen in the app.
// - Retail / Wholesale for the whole sale (AC7).
// - "Find a product"; with the search empty, "Most sold this week" first (AC1), then every product.
// - Product cards: name, how many left, the price for the switch, "In sale" with a green border. Hidden
//   products and removed sizes are never offered (AC5).
// - Tapping a product with sizes opens its sizes (price and stock each); tapping a size adds it with
//   quantity 1 (AC2). A product without sizes is added straight away; a yard product opens the half-yard
//   quantity sheet (design.md, changed 21 Nov 2026). Stock at 0 or below never blocks: "Stock shows 0: tell
//   the manager" (AC6).
// - At the bottom: how many items and the total, then Review sale. "Today's sales" opens the list (AC24).
// - An unfinished sale kept from before the app was closed comes back, with "Start again" to clear it.
// A phone that isn't registered for this business can't make receipt numbers, so it can't sell until it is
// ("Register this phone to sell (needs internet once)"); the register button is in the notice above.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatMoney } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { setPrice } from '../../lib/saleRule.js';
import { stockStatus } from '../../lib/stockRule.js';
import { activeSizesOf, searchProducts, totalUnits } from '../products/catalog.js';
import { quantityText } from '../products/quantityText.js';
import { StockChip } from '../products/ProductListScreen.jsx';
import { readQuantityBox } from '../stock/stockLists.js';
import { useSellData } from './sellData.js';
import { useSellCart } from './SellCart.jsx';
import { lineKey, saleLines, totalsOf } from './sellRules.js';
import Screen from '../../components/Screen.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Sheet from '../../components/Sheet.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';

const PAGE = 50;

export default function SellScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness } = useAuth();
  const data = useSellData(openBusiness?.id);
  const { cart, restored, add, setPriceType, reset } = useSellCart();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [sizesOf, setSizesOf] = useState(null); // the product whose sizes are open
  const [yardsOf, setYardsOf] = useState(null); // the yard product whose quantity sheet is open
  const [notice, setNotice] = useState(null);
  const currency = openBusiness?.currency;

  const catalog = data?.catalog;
  const forSale = useMemo(() => (catalog ? searchProducts(catalog.products, { query, showHidden: false }) : []), [catalog, query]);
  if (!data) return <Screen title={t('sell.title')} subtitle={openBusiness?.name} />;

  const levels = catalog.levels;
  const find = { product: (id) => catalog.products.find((p) => p.id === id), size: (id) => catalog.sizes.find((s) => s.id === id) };
  const lines = saleLines(cart.lines.filter((l) => find.product(l.productId)), cart.priceType, find);
  const { subtotalMinor } = totalsOf(lines, []);
  const itemCount = lines.length;

  // Adds a product or size to the sale, with the stock warning when the phone shows 0 or less (AC6).
  function addToSale(product, size, units) {
    add(product.id, size?.id ?? null, units);
    const left = levels.get(lineKey(product.id, size?.id ?? null)) ?? 0;
    setNotice(left <= 0 ? { tone: 'info', text: t('sell.stockZero') } : { tone: 'success', text: t('sell.added', { name: size ? `${product.name} · ${size.label}` : product.name }) });
  }
  // Tapping a product card (AC2).
  function choose(product) {
    const sizes = activeSizesOf(catalog.sizes, product.id);
    if (sizes.length > 0) return setSizesOf(product);
    if ((product.unitScale ?? 1) === 2) return setYardsOf(product);
    return addToSale(product, null, 1);
  }

  const card = (product) => {
    const sizes = activeSizesOf(catalog.sizes, product.id);
    const units = totalUnits(product, sizes, levels);
    const inThisSale = cart.lines.filter((l) => l.productId === product.id).reduce((n, l) => n + l.quantityUnits, 0);
    return (
      <li key={product.id}>
        <button
          type="button"
          onClick={() => choose(product)}
          className={`flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft ${inThisSale ? 'outline-2 outline-primary' : ''}`}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-item font-semibold">{product.name}</span>
            <span className="block text-secondary text-muted">{t('stock.left', { qty: quantityText(units, product, t) })}</span>
            <span className="mt-1 flex flex-wrap gap-1.5">
              <StockChip status={stockStatus(units, product, catalog.threshold)} />
              {inThisSale > 0 && <span className="text-secondary font-bold text-primary">{t('sell.inSale', { qty: quantityText(inThisSale, product, t) })}</span>}
            </span>
          </span>
          <span className="flex flex-col items-end gap-1">
            <span className="text-item font-bold tabular">{formatMoney(setPrice(cart.priceType, product, null), currency)}</span>
            <span aria-hidden="true" className="flex size-tap items-center justify-center rounded-full bg-primary text-paper text-[1.75rem] leading-none">+</span>
          </span>
        </button>
      </li>
    );
  };

  const popular = query.trim() ? [] : data.mostSold.map((id) => forSale.find((p) => p.id === id)).filter(Boolean);

  return (
    <Screen
      title={t('sell.title')}
      subtitle={openBusiness?.name}
      action={
        itemCount > 0 ? (
          <div className="flex flex-col gap-1 rounded-card bg-paper p-3 shadow-[0_-2px_12px_rgb(0_0_0/0.08)]">
            <p className="flex items-baseline justify-between gap-2">
              <span className="text-body font-semibold">{t('sell.items', { count: itemCount })}</span>
              <span className="text-money-lg font-extrabold tabular">{formatMoney(subtotalMinor, currency)}</span>
            </p>
            <Button full onClick={() => navigate('/sell/review')}>
              {t('sell.review')}
            </Button>
          </div>
        ) : null
      }
    >
      {!data.registered ? (
        <EmptyState icon="lock" message={t('sell.registerFirst')} />
      ) : (
        <>
          <Button variant="quiet" size="sm" onClick={() => navigate('/sell/sales')}>
            {t('sales.title')}
          </Button>
          <div role="group" aria-label={t('sell.priceType')} className="grid grid-cols-2 gap-2">
            {['retail', 'wholesale'].map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={cart.priceType === type}
                onClick={() => setPriceType(type)}
                className={`min-h-tap rounded-input border-[1.5px] font-bold ${cart.priceType === type ? 'border-primary bg-primary text-paper' : 'border-input-line bg-paper text-ink'}`}
              >
                {t(`sell.priceType.${type}`)}
              </button>
            ))}
          </div>
          {restored && cart.lines.length > 0 && (
            <Banner tone="info" action={<Button variant="secondary" size="sm" onClick={reset}>{t('sell.startAgain')}</Button>}>
              {t('sell.restored')}
            </Banner>
          )}
          {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
          <Field label={t('product.find')} value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} type="search" autoComplete="off" />

          {forSale.length === 0 ? (
            <EmptyState icon="box" message={query.trim() ? t('product.noMatch', { query: query.trim() }) : t('sell.empty')} />
          ) : (
            <>
              {popular.length > 0 && (
                <>
                  <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('sell.mostSold')}</h2>
                  <ul className="flex flex-col gap-2">{popular.map(card)}</ul>
                  <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('sell.allProducts')}</h2>
                </>
              )}
              <ul className="flex flex-col gap-2">{forSale.slice(0, shown).map(card)}</ul>
              {forSale.length > shown && (
                <Button variant="secondary" full onClick={() => setShown((n) => n + PAGE)}>
                  {t('stock.showMore')}
                </Button>
              )}
            </>
          )}
        </>
      )}

      {sizesOf && (
        <Sheet open title={sizesOf.name} onClose={() => setSizesOf(null)}>
          <ul className="flex flex-col gap-2">
            {activeSizesOf(catalog.sizes, sizesOf.id).map((size) => {
              const left = levels.get(lineKey(sizesOf.id, size.id)) ?? 0;
              return (
                <li key={size.id}>
                  <button
                    type="button"
                    onClick={() => { addToSale(sizesOf, size, 1); setSizesOf(null); }}
                    className="flex min-h-tap w-full items-center gap-3 rounded-input border-[1.5px] border-input-line bg-paper px-4 py-2 text-left active:bg-primary-soft"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-item font-bold">{size.label}</span>
                      <span className="block text-secondary text-muted">{t('stock.left', { qty: quantityText(left, sizesOf, t) })}</span>
                    </span>
                    <span className="text-item font-bold tabular">{formatMoney(setPrice(cart.priceType, sizesOf, size), currency)}</span>
                    <Icon name="chevron" />
                  </button>
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}
      {yardsOf && <YardsSheet product={yardsOf} onClose={() => setYardsOf(null)} onAdd={(units) => { addToSale(yardsOf, null, units); setYardsOf(null); }} />}
    </Screen>
  );
}

// How many yards (design.md: yard products only): − / number / + in half yards, and Add to sale.
function YardsSheet({ product, onClose, onAdd }) {
  const { t } = useT();
  const [text, setText] = useState('1');
  const [error, setError] = useState(null);
  const step = (delta) => {
    const r = readQuantityBox(text, 2, { allowZero: true });
    const units = Math.max((r.ok && r.units != null ? r.units : 0) + delta, 1);
    setText(formatQuantityNumber(units, 2));
  };
  function addIt() {
    const r = readQuantityBox(text, 2, { required: true });
    if (!r.ok) return setError(t(r.error));
    onAdd(r.units);
  }
  return (
    <Sheet open title={product.name} onClose={onClose} footer={<Button full onClick={addIt}>{t('sell.addToSale')}</Button>}>
      <div className="flex items-end gap-2">
        <Button variant="secondary" onClick={() => step(-1)} aria-label={t('sell.less')}>−</Button>
        <Field className="flex-1" label={t('sell.howManyYards')} value={text} onChange={(e) => { setText(e.target.value); setError(null); }} error={error} inputMode="decimal" autoComplete="off" />
        <Button variant="secondary" onClick={() => step(1)} aria-label={t('sell.more')}>+</Button>
      </div>
    </Sheet>
  );
}
