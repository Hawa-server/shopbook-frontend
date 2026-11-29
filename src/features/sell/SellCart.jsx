// The sale being built (FE7): its lines, Retail or Wholesale, how it's paid, and the customer, shared by the
// Sell and Review screens.
//
// An unfinished sale must survive the app being closed briefly (app plan FE7), so every change is also kept
// in the open business's own database (`meta.saleDraft`), and read back when the app opens again. It is
// cleared when the sale is saved or cancelled. It's not a record and is never sent: just the screen's state.
//
// A line: { key, productId, sizeId, quantityUnits, agreedPriceMinor (null = the set price), priceNote }.
// The customer: { id, name, isNew, fields } (isNew: added during this sale; `fields` are what will be sent).

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { getBusinessDb, getMeta, setMeta } from '../../db/businessDb.js';
import { lineKey, MAX_ITEMS } from './sellRules.js';

const CartContext = createContext(null);

const EMPTY = { priceType: 'retail', lines: [], customer: null, payment: { choice: null, cash: '', mobile_money: '', received: '', part: '', partMethod: null } };

export function SellCartProvider({ children }) {
  const { openBusiness } = useAuth();
  const businessId = openBusiness?.id ?? null;
  const [cart, setCart] = useState(EMPTY);
  const [restored, setRestored] = useState(false); // whether this cart came back from a saved draft
  const loadedFor = useRef(null); // the business whose draft has been read (don't save before reading)

  // Reads the saved draft when the app opens (or the open business changes).
  useEffect(() => {
    let stop = false;
    loadedFor.current = null;
    setCart(EMPTY);
    setRestored(false);
    if (!businessId) return undefined;
    getMeta(getBusinessDb(businessId), 'saleDraft').then((draft) => {
      if (stop) return;
      if (draft?.lines?.length) {
        setCart({ ...EMPTY, ...draft, payment: { ...EMPTY.payment, ...draft.payment } });
        setRestored(true);
      }
      loadedFor.current = businessId;
    });
    return () => {
      stop = true;
    };
  }, [businessId]);

  // Keeps every change on the phone (after the draft was read, so an empty cart never overwrites it).
  useEffect(() => {
    if (!businessId || loadedFor.current !== businessId) return;
    const db = getBusinessDb(businessId);
    if (cart.lines.length === 0 && !cart.customer) db.meta.delete('saleDraft');
    else setMeta(db, 'saleDraft', cart);
  }, [cart, businessId]);

  const actions = useMemo(
    () => ({
      // Adds `units` of a product (and size), or adds them to the line already in the sale (AC2, AC4).
      add(productId, sizeId, units) {
        setCart((c) => {
          const key = lineKey(productId, sizeId);
          if (c.lines.some((l) => l.key === key)) {
            return { ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, quantityUnits: l.quantityUnits + units } : l)) };
          }
          if (c.lines.length >= MAX_ITEMS) return c;
          return { ...c, lines: [...c.lines, { key, productId, sizeId, quantityUnits: units, agreedPriceMinor: null, priceNote: '' }] };
        });
      },
      setQuantity(key, quantityUnits) {
        setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, quantityUnits } : l)) }));
      },
      // The agreed price (null = back to the set price) and its note (AC8, AC9).
      setPrice(key, agreedPriceMinor, priceNote) {
        setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, agreedPriceMinor, priceNote } : l)) }));
      },
      remove(key) {
        setCart((c) => ({ ...c, lines: c.lines.filter((l) => l.key !== key) }));
      },
      // Retail or Wholesale for the whole sale (AC7): agreed prices go back to the new set prices.
      setPriceType(priceType) {
        setCart((c) => ({ ...c, priceType, lines: c.lines.map((l) => ({ ...l, agreedPriceMinor: null, priceNote: '' })) }));
      },
      setPayment(patch) {
        setCart((c) => ({ ...c, payment: { ...c.payment, ...patch } }));
      },
      // The customer for this sale (AC15, AC17), or null.
      setCustomer(customer) {
        setCart((c) => ({ ...c, customer }));
      },
      // After saving (or cancelling): an empty sale (AC20), and the kept draft is removed.
      reset() {
        setCart(EMPTY);
        setRestored(false);
      },
    }),
    [],
  );

  const value = useMemo(() => ({ cart, restored, ...actions }), [cart, restored, actions]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

// The sale being built, and the functions that change it.
export function useSellCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error('useSellCart must be used inside <SellCartProvider>');
  return value;
}
