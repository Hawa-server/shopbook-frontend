// The stock lists and words (Epic 2, FE6), as plain functions over plain rows: no React, no Dexie, so they
// are easy to test. Stock itself always comes from the shared stock rule (lib/stockRule.js) through the
// `stockLevels` the phone keeps ready (sync/stockLevels.js); nothing here stores or sends a number.

import { compareStockKey, countResult, stockStatus } from '../../lib/stockRule.js';
import { formatQuantityNumber, parseQuantity } from '../../lib/quantity.js';
import { countsAsSaved } from '../../sync/records.js';

// The most a stock line can hold, in the product's unit (api.md stock.create / stockCount.create).
export const MAX_QUANTITY = 100000;

// How serious each status is, to find a product's worst size.
const RANK = { ok: 0, low: 1, out: 2, belowZero: 3 };

// Reads one quantity box. Empty is allowed (returns units: null) unless `required`. `allowZero` for counts
// (0 on the shelf is a real answer); deliveries and removals need at least 1. Half yards for yard products.
// Returns { ok: true, units } or { ok: false, error } with a dictionary key.
export function readQuantityBox(text, scale, { allowZero = false, required = false } = {}) {
  if (String(text ?? '').trim() === '') return required ? { ok: false, error: 'stock.error.enterQuantity' } : { ok: true, units: null };
  const q = parseQuantity(text, scale);
  if (!q.ok) {
    if (q.error === 'halfOnly') return { ok: false, error: 'quantity.error.halfOnly' };
    if (q.error === 'tooLarge') return { ok: false, error: 'quantity.error.tooLarge' };
    return { ok: false, error: 'quantity.error.format' };
  }
  if (q.units > MAX_QUANTITY * scale) return { ok: false, error: 'quantity.error.tooLarge' };
  if (q.units === 0 && !allowZero) return required ? { ok: false, error: 'stock.error.atLeastOne' } : { ok: true, units: null };
  return { ok: true, units: q.units };
}

// One line per thing that has stock: each active size of a product, or the product itself when it has no
// sizes. `sizes` are active sizes only (catalog activeSizesOf). Returns [{ product, size, key, units, status }].
export function stockLines(product, sizes, levels, threshold) {
  if (sizes.length === 0) {
    const key = `${product.id}:`;
    const units = levels.get(key) ?? 0;
    return [{ product, size: null, key, units, status: stockStatus(units, product, threshold) }];
  }
  return sizes.map((size) => {
    const key = `${product.id}:${size.id}`;
    const units = levels.get(key) ?? 0;
    return { product, size, key, units, status: stockStatus(units, product, threshold) };
  });
}

// What a product's row shows (AC16, AC19: per size): its worst size's status, with the sizes concerned when
// only some sizes have it ("Out of stock: 41, 42"). `statuses` = every status among its lines (for filters).
export function productStockSummary(lines) {
  let worst = 'ok';
  for (const line of lines) if (RANK[line.status] > RANK[worst]) worst = line.status;
  const withWorst = lines.filter((l) => l.status === worst);
  const labels = worst !== 'ok' && withWorst.length < lines.length ? withWorst.map((l) => l.size?.label).filter(Boolean) : [];
  return { status: worst, labels, statuses: new Set(lines.map((l) => l.status)) };
}

// The list filters (AC14): All, Low, Out of stock, Below zero. A product matches when any of its sizes does.
export const STOCK_FILTERS = ['all', 'low', 'out', 'belowZero'];
export function matchesStockFilter(summary, filter) {
  return filter === 'all' || summary.statuses.has(filter);
}

// The Low stock list (AC21): every low or out-of-stock size, most urgent first: out of stock, then the
// lowest compared with its own level (whole-number maths, no fractions). Hidden products and products with
// warnings off are never in it (AC20, AC22). `lines` from stockLines for every product.
export function lowStockList(lines, threshold) {
  const levelOf = (line) => line.product.lowStockLevelUnits ?? (threshold ?? 3) * (line.product.unitScale ?? 1);
  return lines
    .filter((l) => (l.status === 'low' || l.status === 'out') && !l.product.isHidden && l.product.lowStockWarnings !== false)
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'out' ? -1 : 1;
      // a.units / levelA < b.units / levelB, compared as a.units × levelB < b.units × levelA.
      const diff = a.units * Math.max(levelOf(b), 1) - b.units * Math.max(levelOf(a), 1);
      return diff || a.product.name.localeCompare(b.product.name);
    });
}

// The Check the shelf list (AC24): every size below zero, the furthest below first.
export function belowZeroList(lines) {
  return lines.filter((l) => l.status === 'belowZero').sort((a, b) => a.units - b.units || a.product.name.localeCompare(b.product.name));
}

// Which movements took a size below zero (AC24): walking the rows in stock-key order with the stock rule
// (a count sets the level to what was counted), the movements that took stock out while it was below zero
// in the CURRENT stretch below zero. Empty when the size isn't below zero. Refused records don't count.
export function belowZeroCauses(movements, counts) {
  const rows = [
    ...movements.filter(countsAsSaved).map((m) => ({ kind: 'movement', row: m })),
    ...counts.filter(countsAsSaved).map((c) => ({ kind: 'count', row: c })),
  ].sort((a, b) => compareStockKey(a.row, b.row));
  let level = 0;
  let stretch = [];
  for (const { kind, row } of rows) {
    level = kind === 'count' ? row.countedUnits : level + row.quantityUnits;
    if (level >= 0) stretch = [];
    else if (kind === 'movement' && row.quantityUnits < 0) stretch.push(row);
  }
  return level < 0 ? stretch : [];
}

// A size's stock history (AC25), newest first: every movement and count, each count with its difference
// worked out by the stock rule (it changes when late records arrive) and "Check this count".
export function historyEntries(movements, counts) {
  const saved = movements.filter(countsAsSaved);
  const savedCounts = counts.filter(countsAsSaved);
  const entries = [
    ...movements.map((row) => ({ kind: 'movement', row })),
    ...counts.map((row) => ({ kind: 'count', row, result: countResult(row, saved, savedCounts) })),
  ];
  return entries.sort((a, b) => compareStockKey(b.row, a.row));
}

// Who made a record, in words (AC25): "You" for this person's own records, otherwise the name from the
// `teamMember` rows (owner and managers receive them; a removed person's name still shows). "Someone else"
// only if the name hasn't arrived yet. Returns { key, params } for t().
export function whoMade(recordedBy, { myUserId, team = [] }) {
  if (!recordedBy) return { key: 'stock.who.someone', params: {} };
  if (recordedBy === myUserId) return { key: 'stock.who.you', params: {} };
  const member = team.find((m) => m.userId === recordedBy);
  return member ? { key: 'stock.who.named', params: { name: member.name } } : { key: 'stock.who.someone', params: {} };
}

// A signed quantity for differences and movements: "+1", "−2", "0" (half yards without floating point).
export function signedQuantity(units, scale = 1) {
  const text = formatQuantityNumber(units, scale);
  return units > 0 ? `+${text}` : text;
}
