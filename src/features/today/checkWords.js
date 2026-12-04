// Things to check in words (FE11, Epic 6 AC6; api.md Enums: each record's flag words, and "things to check
// type"), and where tapping one goes. A refund to check (api.md `refundExcessMinor`, since 30 Nov 2026):
//   - an amount over the rules: "Refund to check: GH₵ 100.00 more was given back in Cash than was paid for
//     sale K7M-0042";
//   - 0: flagged only because the sale's debt was still owed when money went back;
//   - none (corrections saved before the server kept it): "… return K7M-0051 on sale K7M-0042 gave back more
//     than was paid for it" (the owner's wording of 30 Nov 2026).

// The dictionary key for one raised flag of one kind of record.
export function flagKey(type, flag) {
  if (flag === 'countCheck') return 'stock.history.checkCount';
  if (type === 'correction' && ['overReturn', 'refundCheck', 'afterReturnPeriod'].includes(flag)) return `ret.flag.${flag}`;
  if (type === 'repayment' && flag === 'overpaid') return 'repay.flag.overpaid';
  if (type === 'stockMovement') return `stock.flag.${flag}`;
  if (type === 'dayClose') return `day.flag.${flag}`;
  return `sale.flag.${flag}`;
}

// The kind of record in words ("Sale K7M-0042", "Count to check: Black sandal · 42").
export function checkTitle(item, { t, saleReceipts, productById, sizeById }) {
  const r = item.record;
  const product = (productId, sizeId) => {
    const p = productById.get(productId);
    const s = sizeId ? sizeById.get(sizeId) : null;
    return p ? `${p.name}${s ? ` · ${s.label}` : ''}` : '';
  };
  if (item.type === 'stockMovement' || item.type === 'stockCount') return `${t(`today.checkType.${item.type}`)}: ${product(r.productId, r.sizeId)}`;
  return [t(`today.checkType.${item.type}`), r.receiptNumber].filter(Boolean).join(' ');
}

// One line per raised flag. A refund to check names the sale, with the amount over the rules when the
// server gives it. `money(minor)` and `methodName(code)` format for this business.
export function checkLines(item, { t, saleReceipts, money, methodName }) {
  return item.flags.map((flag) => {
    if (item.type === 'correction' && flag === 'refundCheck') {
      const r = item.record;
      const sale = saleReceipts.get(r.originalSaleId) ?? '…';
      if (r.refundExcessMinor > 0) return t('today.refundCheckAmount', { amount: money(r.refundExcessMinor), method: methodName(r.refundMethod), sale });
      if (r.refundExcessMinor === 0) return t('today.refundCheckDebt', { receipt: r.receiptNumber, sale });
      return t('today.refundCheck', { receipt: r.receiptNumber, sale });
    }
    return t(flagKey(item.type, flag));
  });
}

// Where tapping a thing to check goes: the record's own page.
export function checkPath(item, date) {
  const r = item.record;
  switch (item.type) {
    case 'sale': return `/sell/sales/${r.id}`;
    case 'correction': return `/sell/corrections/${r.id}`;
    case 'repayment': return `/customers/${r.customerId}`;
    case 'expense': return `/today/${date}/expenses`;
    case 'stockMovement':
    case 'stockCount': return `/stock/${r.productId}/history/${r.sizeId ?? '-'}`;
    default: return null; // a day close is shown on Today itself
  }
}

// The groups shown as rows on Today: refunds to check, counts to check, and everything else.
export function checkGroups(items) {
  const refunds = items.filter((i) => i.type === 'correction' && i.flags.includes('refundCheck'));
  const counts = items.filter((i) => i.type === 'stockCount');
  const others = items.filter((i) => !refunds.includes(i) && !counts.includes(i));
  return { refunds, counts, others };
}
