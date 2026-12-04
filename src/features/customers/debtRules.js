// The rules behind customers' balances and debts on the phone (FE8, Epic 4), as plain functions: no React,
// no Dexie, tested in debtRules.test.js.
//
// The phone NEVER works out a balance itself (api.md "How a customer's balance is worked out"): it shows the
// server's `balanceMinor`, with this phone's own UNSENT records laid on top, labelled "Updating…".

// What this phone's unsent records will change in a customer's balance (+ owed, − paid), from the outbox:
//   a sale's credit part +; a repayment −; a debt brought forward +; a write-off −;
//   and a reversal undoes its original in full (the original's amount, from `originals`).
// `originals`: { repayments, openingDebts, debtWriteOffs }: Maps of id → record the phone has.
export function unsentChangeFor(customerId, outboxOps, originals = {}) {
  const amountOf = (map, id) => map?.get(id)?.amountMinor ?? 0;
  let change = 0;
  for (const op of outboxOps) {
    const p = op.payload ?? {};
    if (p.customerId !== customerId) continue;
    if (op.type === 'sale.create') change += p.creditMinor ?? 0;
    else if (op.type === 'repayment.create') change += p.correctsRepaymentId ? amountOf(originals.repayments, p.correctsRepaymentId) : -(p.amountMinor ?? 0);
    else if (op.type === 'openingDebt.create') change += p.correctsOpeningDebtId ? -amountOf(originals.openingDebts, p.correctsOpeningDebtId) : (p.amountMinor ?? 0);
    else if (op.type === 'debtWriteOff.create') change += p.correctsDebtWriteOffId ? amountOf(originals.debtWriteOffs, p.correctsDebtWriteOffId) : -(p.amountMinor ?? 0);
    // A return or exchange: its debt part and kept credit lower the balance; an exchange's credit part raises it.
    else if (op.type === 'correction.create') change += (p.extraCreditMinor ?? 0) - (p.debtReducedMinor ?? 0) - (p.keptAsCreditMinor ?? 0);
  }
  return change;
}

// Whether this phone has unsent records for a customer (then the balance shows "Updating…").
export const hasUnsentFor = (customerId, outboxOps) =>
  outboxOps.some((op) => ['sale.create', 'repayment.create', 'openingDebt.create', 'debtWriteOff.create', 'correction.create'].includes(op.type) && op.payload?.customerId === customerId);

// A repayment against what the phone shows owed (AC11–AC13, as changed by the owner on 25 Nov 2026): it is
// NEVER blocked. When it's more than the phone shows owed, the confirmation warns, and the extra becomes
// credit (the server saves it and flags `overpaid`, Decision 4-5). Returns { overMinor, owesAfterMinor }.
export function repaymentCheck(amountMinor, owesMinor) {
  const owesAfterMinor = owesMinor - amountMinor;
  return { overMinor: Math.max(amountMinor - Math.max(owesMinor, 0), 0), owesAfterMinor };
}

// Whether a permanent record can be reversed (Decision 4-9): not a reversal itself, not already reversed by
// a record the phone has, and no reversal of it waiting in the outbox. `field`: the name of the "corrects…"
// field (correctsRepaymentId, correctsOpeningDebtId, correctsDebtWriteOffId).
export function canReverse(record, sameKind, outboxOps, field) {
  if (record[field]) return false;
  if (sameKind.some((r) => r[field] === record.id)) return false;
  return !outboxOps.some((op) => op.payload?.[field] === record.id);
}

// The reversal of a record, if the phone has one (to show "Corrected" / "Reversed" and the reason).
export const reversalOf = (record, sameKind, field) => sameKind.find((r) => r[field] === record.id) ?? null;

// Another customer who already has this phone number (AC3: "Ama Mensah already has this number"), or null.
// `e164`: the number typed, in international form; customers' saved numbers are already in that form.
export function samePhone(customers, e164, exceptId = null) {
  if (!e164) return null;
  return customers.find((c) => c.id !== exceptId && (c.phone === e164 || c.typedE164 === e164)) ?? null;
}
