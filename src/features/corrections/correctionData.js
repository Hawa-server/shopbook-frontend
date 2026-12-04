// Reading returns and exchanges for the screens (FE9), live from the phone's database (offline):
// every correction of one sale (newest first), one correction, and finding a sale by its receipt number.
import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb } from '../../db/businessDb.js';

// The corrections of one sale, newest first (refused ones included: the screens mark them "Not accepted").
export function useSaleCorrections(businessId, saleId) {
  return useLiveQuery(async () => {
    if (!businessId || !saleId) return null;
    const rows = await getBusinessDb(businessId).corrections.where('originalSaleId').equals(saleId).toArray();
    return rows.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }, [businessId, saleId]);
}

// One correction, or null.
export function useCorrection(businessId, correctionId) {
  return useLiveQuery(async () => (businessId ? (await getBusinessDb(businessId).corrections.get(correctionId)) ?? null : null), [businessId, correctionId]);
}

// The sale with this receipt number on this phone (any case, spaces ignored), or null (AC26).
export async function findSaleByReceipt(businessId, text) {
  const wanted = String(text ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!wanted) return null;
  const db = getBusinessDb(businessId);
  return (await db.sales.where('receiptNumber').equals(wanted).first()) ?? null;
}
