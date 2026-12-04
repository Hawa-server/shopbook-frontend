// Reading stock for the screens (FE6). Screens never touch Dexie directly: they read through these live
// queries, which update the moment a save or a pull changes the records, and work offline.

import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb } from '../../db/businessDb.js';
import { useCatalog } from '../products/productData.js';
import { activeSizesOf } from '../products/catalog.js';
import { belowZeroCauses, lowStockList, stockLines } from './stockLists.js';

// Every stock line (each active size, or a product without sizes) of every product, from the catalogue.
export function allStockLines(catalog) {
  return catalog.products.flatMap((p) => stockLines(p, activeSizesOf(catalog.sizes, p.id), catalog.levels, catalog.threshold));
}

// How many sizes are low or out of stock, for the badge on the Stock tab (owner and manager only; null for
// others, so no badge shows).
export function useLowStockCount(businessId, role) {
  const catalog = useCatalog(role === 'owner' || role === 'manager' ? businessId : null);
  if (!catalog) return null;
  return lowStockList(allStockLines(catalog), catalog.threshold).length;
}

// One size's movements and counts (or a product without sizes: sizeId null), for its history.
export function useSizeRecords(businessId, productId, sizeId) {
  return useLiveQuery(async () => {
    if (!businessId) return null;
    const db = getBusinessDb(businessId);
    const same = (row) => (row.sizeId ?? null) === (sizeId ?? null);
    const [movements, counts] = await Promise.all([
      db.stockMovements.where('productId').equals(productId).filter(same).toArray(),
      db.stockCounts.where('productId').equals(productId).filter(same).toArray(),
    ]);
    return { movements, counts };
  }, [businessId, productId, sizeId]);
}

// For Check the shelf: the movements that took each below-zero size there, by level key.
export function useBelowZeroCauses(businessId, lines) {
  const keys = lines.map((l) => l.key).join(',');
  return useLiveQuery(async () => {
    if (!businessId) return null;
    const db = getBusinessDb(businessId);
    const out = new Map();
    for (const line of lines) {
      const same = (row) => (row.sizeId ?? null) === (line.size?.id ?? null);
      const [movements, counts] = await Promise.all([
        db.stockMovements.where('productId').equals(line.product.id).filter(same).toArray(),
        db.stockCounts.where('productId').equals(line.product.id).filter(same).toArray(),
      ]);
      out.set(line.key, belowZeroCauses(movements, counts));
    }
    return out;
  }, [businessId, keys]);
}

// The names of the business's people (`teamMember` rows: owner and managers), to say who made a record.
export function useTeamNames(businessId) {
  return useLiveQuery(async () => (businessId ? getBusinessDb(businessId).teamMembers.toArray() : []), [businessId]) ?? [];
}
