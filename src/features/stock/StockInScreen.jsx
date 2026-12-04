// Stock in: a delivery (Epic 2: AC1–AC5). Owner and manager only. One quantity box per size, in their
// natural order; an empty box means none of that size arrived, and a delivery with nothing in it can't be
// saved. An optional note (for example the supplier). The owner can change the cost price on the same screen
// (Decision 2-1: the cost lives on the product); a manager never sees a cost field. A confirmation says
// exactly what will be added, because stock records are permanent. Works offline.

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatMoney } from '../../lib/money.js';
import { useCatalog } from '../products/productData.js';
import { activeSizesOf } from '../products/catalog.js';
import { quantityText } from '../products/quantityText.js';
import { NoShopError, addDelivery } from './stockActions.js';
import { readQuantityBox } from './stockLists.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import MoneyField, { readMoneyField } from '../../components/MoneyField.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';

export default function StockInScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { productId } = useParams();
  const { openBusiness, me } = useAuth();
  const catalog = useCatalog(openBusiness?.id);
  const isOwner = openBusiness?.role === 'owner';
  const currency = openBusiness?.currency;
  const [boxes, setBoxes] = useState({});
  const [note, setNote] = useState('');
  const [cost, setCost] = useState('');
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(null); // { lines, costMinor }
  const [formError, setFormError] = useState(null);

  const product = catalog?.products.find((p) => p.id === productId);
  if (!catalog || !product) return <FormScreen title={t('stock.in.title')} back />;
  const sizes = activeSizesOf(catalog.sizes, product.id);
  const slots = sizes.length ? sizes.map((s) => ({ sizeId: s.id, label: s.label })) : [{ sizeId: null, label: null }];
  const scale = product.unitScale ?? 1;
  const slotKey = (slot) => slot.sizeId ?? 'one';

  // Checks the boxes, the note and the cost, then opens the confirmation.
  function review() {
    const found = {};
    const lines = [];
    for (const slot of slots) {
      const r = readQuantityBox(boxes[slotKey(slot)], scale);
      if (!r.ok) found[slotKey(slot)] = t(r.error);
      else if (r.units) lines.push({ ...slot, units: r.units });
    }
    if (!Object.keys(found).length && lines.length === 0) found.form = t(slots.length > 1 ? 'stock.error.noneEntered' : 'stock.error.enterQuantity');
    if (note.trim().length > 200) found.note = t('stock.error.noteLong');
    let costMinor;
    if (isOwner && cost.trim()) {
      const r = readMoneyField(cost, currency);
      if (!r.ok) found.cost = t(r.error);
      else if (r.minor !== product.costMinor) costMinor = r.minor;
    }
    setErrors(found);
    if (Object.keys(found).length) return;
    setConfirm({ lines, costMinor });
  }

  // Saves the delivery (offline is fine) and goes back to the product.
  async function save() {
    try {
      await addDelivery(openBusiness.id, { product, lines: confirm.lines, note: note.trim(), costMinor: confirm.costMinor, locationId: catalog.locationId, userId: me.user.id });
      navigate(`/stock/${product.id}`, { replace: true, state: { done: 'stock.in.done' } });
    } catch (error) {
      setConfirm(null);
      setFormError(error instanceof NoShopError ? t('product.error.noShop') : t('errors.unexpected'));
    }
  }

  return (
    <FormScreen
      title={t('stock.in.title')}
      subtitle={product.name}
      back
      onSubmit={review}
      actions={
        <>
          {(formError || errors.form) && <Banner tone="danger">{formError || errors.form}</Banner>}
          <Button type="submit" full>
            {t('stock.in.confirm')}
          </Button>
        </>
      }
    >
      <FormSection>
        <p className="text-secondary text-muted">{t('stock.in.hint')}</p>
        {slots.map((slot) => (
          <Field
            key={slotKey(slot)}
            label={slot.label ? t('stock.sizeLabel', { size: slot.label }) : t('stock.in.quantity')}
            hint={t('stock.left', { qty: quantityText(catalog.levels.get(`${product.id}:${slot.sizeId ?? ''}`) ?? 0, product, t) })}
            value={boxes[slotKey(slot)] ?? ''}
            onChange={(e) => setBoxes((b) => ({ ...b, [slotKey(slot)]: e.target.value }))}
            error={errors[slotKey(slot)]}
            inputMode="decimal"
            autoComplete="off"
          />
        ))}
      </FormSection>
      <FormSection>
        <Field label={t('stock.note')} hint={t('stock.in.noteHint')} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} maxLength={200} autoComplete="off" />
        {isOwner && (
          <MoneyField
            label={t('stock.in.cost')}
            currency={currency}
            value={cost}
            onChange={setCost}
            error={errors.cost}
            optional
            hint={product.costMinor == null ? t('stock.in.costHintNone') : t('stock.in.costHint', { amount: formatMoney(product.costMinor, currency) })}
          />
        )}
      </FormSection>

      {confirm && (
        <ConfirmSheet title={t('stock.in.confirmTitle')} confirmLabel={t('stock.in.confirm')} note={t('stock.permanentNote')} onConfirm={save} onClose={() => setConfirm(null)}>
          <ul className="flex flex-col gap-1.5 text-body">
            {confirm.lines.map((line) => (
              <li key={line.sizeId ?? 'one'} className="font-semibold">
                {line.label ? t('stock.in.confirmLine', { qty: quantityText(line.units, product, t), size: line.label }) : `${quantityText(line.units, product, t)} · ${product.name}`}
              </li>
            ))}
          </ul>
          {confirm.costMinor !== undefined && <p className="text-body">{t('stock.in.confirmCost', { amount: formatMoney(confirm.costMinor, currency) })}</p>}
          {note.trim() && <p className="text-secondary text-muted">{note.trim()}</p>}
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
