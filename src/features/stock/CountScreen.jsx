// Count stock (Epic 2: AC10–AC12, Story 2.9). Owner and manager only. Choose the size, type the number ON
// THE SHELF, then Check. The phone's own number is hidden until the person has typed theirs (the owner's
// decision of 17 Nov 2026), so they count what is really there instead of copying the screen. Then it
// shows "Counted 4, expected 6: −2"; when the numbers differ a reason is required (Damaged, Lost or stolen,
// Miscounted before, Other with a note); when they match it's saved as "Checked, correct".
//
// What's saved is the number counted, with what the phone showed and its pull cursor (stockActions
// recordCount); the difference is never sent, it's worked out by the stock rule. FE11's day close reuses
// this screen. Works offline.

import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { useCatalog } from '../products/productData.js';
import { activeSizesOf } from '../products/catalog.js';
import { quantityText } from '../products/quantityText.js';
import { CountChangedError, NoShopError, recordCount } from './stockActions.js';
import { readQuantityBox, signedQuantity } from './stockLists.js';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';

// api.md count `reason` values, in the order people see them.
const REASONS = ['damaged', 'lost_or_stolen', 'miscounted_before', 'other'];

export default function CountScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { productId } = useParams();
  const [params] = useSearchParams();
  const { openBusiness, me } = useAuth();
  const catalog = useCatalog(openBusiness?.id);
  const [sizeId, setSizeId] = useState(params.get('size'));
  const [counted, setCounted] = useState('');
  const [checked, setChecked] = useState(null); // { units } once Check is tapped; null hides the phone's number
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const product = catalog?.products.find((p) => p.id === productId);
  if (!catalog || !product) return <FormScreen title={t('stock.count.title')} back />;
  const sizes = activeSizesOf(catalog.sizes, product.id);
  const scale = product.unitScale ?? 1;
  const chosen = sizes.length ? sizeId : null;
  const expected = catalog.levels.get(`${product.id}:${chosen ?? ''}`) ?? 0; // live: follows pulls while open
  const differs = checked != null && checked.units !== expected;

  // Changing the size or the number hides the phone's number again, so a new count starts blind.
  const reset = () => {
    setChecked(null);
    setReason(null);
    setMessage(null);
  };

  // First tap: check what was typed and show the result. Second tap: save.
  async function submit() {
    if (checked == null) {
      const found = {};
      if (sizes.length && !sizes.some((s) => s.id === sizeId)) found.size = t('stock.error.chooseSize');
      const q = readQuantityBox(counted, scale, { required: true, allowZero: true });
      if (!q.ok) found.counted = t(q.error);
      setErrors(found);
      if (Object.keys(found).length) return;
      setChecked({ units: q.units });
      return;
    }
    const found = {};
    if (differs && !reason) found.reason = t('stock.error.chooseReason');
    if (differs && reason === 'other' && !note.trim()) found.note = t('stock.error.noteRequired');
    if (note.trim().length > 200) found.note = t('stock.error.noteLong');
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await recordCount(openBusiness.id, { product, sizeId: chosen, countedUnits: checked.units, reason: differs ? reason : null, note: differs ? note.trim() : '', locationId: catalog.locationId, userId: me.user.id });
      navigate(`/stock/${product.id}`, { replace: true, state: { done: 'stock.count.done' } });
    } catch (error) {
      setBusy(false);
      if (error instanceof CountChangedError) setMessage(t('stock.count.changed', { qty: quantityText(error.baselineUnits, product, t) }));
      else setMessage(error instanceof NoShopError ? t('product.error.noShop') : t('errors.unexpected'));
    }
  }

  const number = (units) => formatQuantityNumber(units, scale);

  return (
    <FormScreen
      title={t('stock.count.title')}
      subtitle={product.name}
      back
      onSubmit={submit}
      actions={
        <>
          {message && <Banner tone="danger">{message}</Banner>}
          <Button type="submit" full disabled={busy}>
            {busy ? t('common.wait') : checked == null ? t('stock.count.check') : t('stock.count.save')}
          </Button>
          {checked != null && (
            <Button variant="quiet" full onClick={() => { reset(); setCounted(''); }}>
              {t('stock.count.again')}
            </Button>
          )}
        </>
      }
    >
      <FormSection>
        {/* Sizes show their names only: no stock numbers on this screen until the count is typed. */}
        {sizes.length > 0 && (
          <ChoiceButtons
            label={t('stock.chooseSize')}
            options={sizes.map((s) => s.id)}
            value={sizeId}
            onChange={(id) => { setSizeId(id); reset(); }}
            labelOf={(id) => sizes.find((s) => s.id === id).label}
            error={errors.size}
          />
        )}
        <Field
          label={t('stock.count.onShelf')}
          hint={t('stock.count.hint')}
          value={counted}
          onChange={(e) => { setCounted(e.target.value); reset(); }}
          error={errors.counted}
          inputMode="decimal"
          autoComplete="off"
        />
      </FormSection>

      {checked != null && (
        <FormSection>
          <p role="status" className="text-title font-bold tabular">
            {differs
              ? t('stock.count.result', { counted: number(checked.units), expected: number(expected), diff: signedQuantity(checked.units - expected, scale) })
              : t('stock.count.correct')}
          </p>
          {differs && (
            <>
              <ChoiceButtons label={t('stock.reasonLabel')} options={REASONS} value={reason} onChange={setReason} labelOf={(r) => t(`stock.countReason.${r}.label`)} error={errors.reason} />
              <Field label={t('stock.note')} hint={reason === 'other' ? undefined : t('field.optional')} value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} maxLength={200} autoComplete="off" />
            </>
          )}
          <p className="text-secondary text-muted">{t('stock.permanentNote')}</p>
        </FormSection>
      )}
    </FormScreen>
  );
}
