// What goes out in an exchange (FE9 part B, Epic 3 AC31): any product or size the shop sells, priced EXACTLY
// like a sale's line (api.md correction.create `outItems`): at the ORIGINAL sale's price type (retail or
// wholesale), the set price unless changed, and a changed price needs a note (the same quick notes as Sell).
// - "Add what goes out" opens a sheet like Sell's: find a product; a product with sizes shows its sizes
//   (price and stock each). Hidden products and removed sizes are never offered.
// - Each line: − / + (half yards for yard products, starting at 1 yard), the price, and Remove.
// - Stock at 0 or below never blocks (as when selling): "Stock shows 0: tell the manager." The server flags
//   it `belowZeroOnArrival`.
// The parent keeps the lines ({ key, itemId, productId, sizeId, quantityUnits, priceText, priceNote }) and
// works them out with sellRules.saleLines; this component only edits them.

import { useMemo, useState } from 'react';
import { useT } from '../../i18n/t.js';
import { formatMoney, formatMoneyPlain } from '../../lib/money.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { setPrice } from '../../lib/saleRule.js';
import { activeSizesOf, searchProducts } from '../products/catalog.js';
import { quantityText } from '../products/quantityText.js';
import { QUICK_NOTES, lineKey } from '../sell/sellRules.js';
import MoneyField from '../../components/MoneyField.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import Sheet from '../../components/Sheet.jsx';
import Icon from '../../components/Icon.jsx';

const SHOWN = 30;

// `lines`: the parent's raw lines; `worked`: the same lines from saleLines (same order), for totals and
// whether a note is needed; `onChange(lines)`; `errors`: by line key.
export default function GoingOut({ catalog, priceType, currency, lines, worked, onChange, errors = {} }) {
  const { t } = useT();
  const [picking, setPicking] = useState(false);
  const [sizesOf, setSizesOf] = useState(null);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState(null);
  const products = useMemo(() => searchProducts(catalog.products, { query, showHidden: false }), [catalog, query]);
  const money = (m) => formatMoney(m, currency);
  const quickWords = QUICK_NOTES.map((k) => t(`sell.note.${k}`));

  const update = (key, patch) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // Adds a product (or one of its sizes); a second tap on the same one adds to its quantity.
  function add(product, size) {
    const key = lineKey(product.id, size?.id ?? null);
    const step = product.unitScale ?? 1; // a yard product starts at 1 yard (2 half-yard units)
    const existing = lines.find((l) => l.key === key);
    if (existing) update(key, { quantityUnits: existing.quantityUnits + step });
    else onChange([...lines, { key, itemId: crypto.randomUUID(), productId: product.id, sizeId: size?.id ?? null, quantityUnits: step, priceText: '', priceNote: '' }]);
    const left = catalog.levels.get(key) ?? 0;
    setNotice(left <= 0 ? t('sell.stockZero') : null);
    setSizesOf(null);
    setPicking(false);
    setQuery('');
  }

  function choose(product) {
    if (activeSizesOf(catalog.sizes, product.id).length > 0) {
      setPicking(false); // one sheet at a time: the sizes replace the product list
      return setSizesOf(product);
    }
    return add(product, null);
  }

  return (
    <div className="flex flex-col gap-2">
      {notice && <Banner tone="info">{notice}</Banner>}
      {errors.items && <Banner tone="danger">{errors.items}</Banner>}
      <ul className="flex flex-col gap-2">
        {worked.map((w, index) => {
          const raw = lines[index];
          const scale = w.scale;
          const name = w.size ? `${w.product.name} · ${w.size.label}` : w.product.name;
          return (
            <li key={raw.key} className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-item font-semibold">{name}</span>
                <span className="text-item font-bold tabular">{money(w.lineTotalMinor)}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => update(raw.key, { quantityUnits: Math.max(raw.quantityUnits - 1, 1) })} disabled={raw.quantityUnits <= 1} aria-label={t('sell.less')}>−</Button>
                <span className="min-w-16 text-center text-item font-bold tabular" aria-live="polite">{formatQuantityNumber(raw.quantityUnits, scale)}</span>
                <Button variant="secondary" size="sm" onClick={() => update(raw.key, { quantityUnits: raw.quantityUnits + 1 })} aria-label={t('sell.more')}>+</Button>
                <Button variant="quiet" size="sm" onClick={() => onChange(lines.filter((l) => l.key !== raw.key))}>{t('sell.removeLine')}</Button>
              </div>
              <MoneyField
                label={t('sell.agreedPrice')} hint={t('exch.priceHint', { price: formatMoneyPlain(w.setPriceMinor, currency) })}
                currency={currency} value={raw.priceText} onChange={(priceText) => update(raw.key, { priceText })} optional error={errors[`price:${raw.key}`]}
              />
              {w.needsNote && (
                <>
                  <ChoiceButtons
                    label={t('sell.noteLabel')} options={QUICK_NOTES} value={QUICK_NOTES[quickWords.indexOf(raw.priceNote)] ?? null}
                    onChange={(k) => update(raw.key, { priceNote: t(`sell.note.${k}`) })} labelOf={(k) => t(`sell.note.${k}`)}
                  />
                  <Field label={t('sell.note.ownLabel')} value={raw.priceNote} onChange={(e) => update(raw.key, { priceNote: e.target.value })} maxLength={200} autoComplete="off" error={errors[`note:${raw.key}`]} />
                </>
              )}
            </li>
          );
        })}
      </ul>
      <Button variant="secondary" full onClick={() => setPicking(true)}>{t('exch.add')}</Button>

      {picking && (
        <Sheet open title={t('exch.pick')} onClose={() => { setPicking(false); setQuery(''); }}>
          <Field label={t('product.find')} value={query} onChange={(e) => setQuery(e.target.value)} type="search" autoComplete="off" />
          {products.length === 0 && <p className="text-body text-muted">{query.trim() ? t('product.noMatch', { query: query.trim() }) : t('sell.empty')}</p>}
          <ul className="flex flex-col gap-2">
            {products.slice(0, SHOWN).map((product) => (
              <li key={product.id}>
                <button type="button" onClick={() => choose(product)} className="flex min-h-tap w-full items-center gap-3 rounded-input border-[1.5px] border-input-line bg-paper px-4 py-2 text-left active:bg-primary-soft">
                  <span className="min-w-0 flex-1 text-item font-semibold">{product.name}</span>
                  <span className="text-item font-bold tabular">{money(setPrice(priceType, product, null))}</span>
                  <Icon name="chevron" />
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {sizesOf && (
        <Sheet open title={sizesOf.name} onClose={() => setSizesOf(null)}>
          <ul className="flex flex-col gap-2">
            {activeSizesOf(catalog.sizes, sizesOf.id).map((size) => {
              const left = catalog.levels.get(lineKey(sizesOf.id, size.id)) ?? 0;
              return (
                <li key={size.id}>
                  <button type="button" onClick={() => add(sizesOf, size)} className="flex min-h-tap w-full items-center gap-3 rounded-input border-[1.5px] border-input-line bg-paper px-4 py-2 text-left active:bg-primary-soft">
                    <span className="min-w-0 flex-1">
                      <span className="block text-item font-bold">{size.label}</span>
                      <span className="block text-secondary text-muted">{t('stock.left', { qty: quantityText(left, sizesOf, t) })}</span>
                    </span>
                    <span className="text-item font-bold tabular">{money(setPrice(priceType, sizesOf, size))}</span>
                    <Icon name="chevron" />
                  </button>
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}
    </div>
  );
}
