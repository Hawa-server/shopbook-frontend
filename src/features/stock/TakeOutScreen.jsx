// Take out stock (Epic 2: AC6–AC8). Owner and manager only. Choose the size (each shows what this phone has),
// how many, and a reason: Damaged, Lost or stolen, Returned to supplier, Used or given away, or Other (which
// needs a note). A confirmation repeats it in words ("Remove 2 × Black sandal, size 42: Damaged").
//
// Taking out more than the phone shows is NOT blocked (the owner's decision of 17 Nov 2026; the server saves
// it and flags below zero): the confirmation warns "This phone shows only 3 in stock. Take out 5 anyway?"
// and saves only if the person confirms. Works offline. Once saved it can't be changed, only balanced.

import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { useCatalog } from '../products/productData.js';
import { activeSizesOf } from '../products/catalog.js';
import { quantityText } from '../products/quantityText.js';
import { NoShopError, takeOut } from './stockActions.js';
import { readQuantityBox } from './stockLists.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';

// api.md removal `reason` values, in the order people see them.
const REASONS = ['damaged', 'lost', 'supplier_return', 'used', 'other'];

export default function TakeOutScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { productId } = useParams();
  const [params] = useSearchParams();
  const { openBusiness, me } = useAuth();
  const catalog = useCatalog(openBusiness?.id);
  const [sizeId, setSizeId] = useState(params.get('size'));
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(null); // { units, shown, label }
  const [formError, setFormError] = useState(null);

  const product = catalog?.products.find((p) => p.id === productId);
  if (!catalog || !product) return <FormScreen title={t('stock.out.title')} back />;
  const sizes = activeSizesOf(catalog.sizes, product.id);
  const scale = product.unitScale ?? 1;
  const levelOf = (id) => catalog.levels.get(`${product.id}:${id ?? ''}`) ?? 0;

  // Checks everything, then opens the confirmation (with the warning when it's more than the phone shows).
  function review() {
    const found = {};
    if (sizes.length && !sizes.some((s) => s.id === sizeId)) found.size = t('stock.error.chooseSize');
    const q = readQuantityBox(quantity, scale, { required: true });
    if (!q.ok) found.quantity = t(q.error);
    if (!reason) found.reason = t('stock.error.chooseReason');
    if (reason === 'other' && !note.trim()) found.note = t('stock.error.noteRequired');
    if (note.trim().length > 200) found.note = t('stock.error.noteLong');
    setErrors(found);
    if (Object.keys(found).length) return;
    const chosen = sizes.length ? sizeId : null;
    setConfirm({ sizeId: chosen, units: q.units, shown: levelOf(chosen), label: sizes.find((s) => s.id === chosen)?.label ?? null });
  }

  // Saves the removal (offline is fine) and goes back to the product.
  async function save() {
    try {
      await takeOut(openBusiness.id, { product, sizeId: confirm.sizeId, units: confirm.units, reason, note: note.trim(), locationId: catalog.locationId, userId: me.user.id });
      navigate(`/stock/${product.id}`, { replace: true, state: { done: 'stock.out.done' } });
    } catch (error) {
      setConfirm(null);
      setFormError(error instanceof NoShopError ? t('product.error.noShop') : t('errors.unexpected'));
    }
  }

  const reasonText = reason ? t(`stock.removal.${reason}.label`) : '';
  const number = (units) => formatQuantityNumber(units, scale);

  return (
    <FormScreen
      title={t('stock.out.title')}
      subtitle={product.name}
      back
      onSubmit={review}
      actions={
        <>
          {formError && <Banner tone="danger">{formError}</Banner>}
          <Button type="submit" full>
            {t('stock.out.confirm')}
          </Button>
        </>
      }
    >
      <FormSection>
        {sizes.length > 0 && (
          <ChoiceButtons
            label={t('stock.chooseSize')}
            options={sizes.map((s) => s.id)}
            value={sizeId}
            onChange={setSizeId}
            labelOf={(id) => `${sizes.find((s) => s.id === id).label} · ${quantityText(levelOf(id), product, t)}`}
            error={errors.size}
          />
        )}
        <Field
          label={t('stock.out.quantity')}
          hint={sizes.length ? undefined : t('stock.left', { qty: quantityText(levelOf(null), product, t) })}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          error={errors.quantity}
          inputMode="decimal"
          autoComplete="off"
        />
      </FormSection>
      <FormSection>
        <ChoiceButtons label={t('stock.reasonLabel')} options={REASONS} value={reason} onChange={setReason} labelOf={(r) => t(`stock.removal.${r}.label`)} error={errors.reason} />
        <Field label={t('stock.note')} hint={reason === 'other' ? undefined : t('field.optional')} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} maxLength={200} autoComplete="off" />
      </FormSection>

      {confirm && (
        <ConfirmSheet
          title={t('stock.out.confirmTitle')}
          confirmLabel={t('stock.out.confirm')}
          note={t('stock.permanentNote')}
          warning={confirm.units > confirm.shown ? t('stock.out.moreThanShown', { shown: number(Math.max(confirm.shown, 0)), want: number(confirm.units) }) : null}
          onConfirm={save}
          onClose={() => setConfirm(null)}
        >
          <p className="text-body font-semibold">
            {confirm.label
              ? t('stock.out.confirmLine', { qty: number(confirm.units), name: product.name, size: confirm.label, reason: reasonText })
              : t('stock.out.confirmLineOne', { qty: number(confirm.units), name: product.name, reason: reasonText })}
          </p>
          {note.trim() && <p className="text-secondary text-muted">{note.trim()}</p>}
        </ConfirmSheet>
      )}
    </FormScreen>
  );
}
