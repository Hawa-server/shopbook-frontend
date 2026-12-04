// The day rule (api.md "The day rule (server and phone)"): a business day's money, worked out the SAME way
// as the server's GET /api/reports/day, so Today works offline and closing the day never needs a connection.
// Plain integers throughout (minor units); days are business dates in the business's time zone.
// Tested against the shared fixtures in api.md (dayRule.test.js), in any order of the rows.
//
// What it gets: the rows this phone holds (owner and manager: everything pulled; a sales associate: only
// their own), plus this phone's own unsent records. The figures only include what has reached this phone.

import { businessDay } from './dates.js';
import { lineTotal } from './saleRule.js';

const zeroFigures = () => ({ salesCount: 0, salesMinor: 0, creditGivenMinor: 0, collectedMinor: 0, refundsMinor: 0, expensesMinor: 0 });
const zeroMethod = (method) => ({ method, startingCashMinor: 0, salesMinor: 0, collectedMinor: 0, extraPaidMinor: 0, refundsMinor: 0, expensesMinor: 0, expectedMinor: 0 });

// A line's cost by the sale rule's rounding (quantity × unit cost ÷ unit scale, halves up), or null when the
// cost is missing (then profit is "incomplete" and the line adds nothing).
const lineCost = (item) => (item.unitCostMinor == null ? null : lineTotal(item.quantityUnits, item.unitCostMinor, item.unitScale ?? 1).lineTotalMinor);

// The methods in the rule's order: the business's own first (in its order), then any other that appears
// (one switched off since), alphabetically.
function orderMethods(seen, paymentMethods) {
  const others = [...seen].filter((m) => !paymentMethods.includes(m)).sort();
  return [...paymentMethods, ...others];
}

// Works out one business day. `input`: { date, timeZone, paymentMethods, startingCashMinor, sales,
// corrections, repayments, expenses, openingDebts, debtWriteOffs } with the fields api.md lists. Rows of other
// days are ignored. Returns exactly the shape of api.md's fixtures' `expect`.
export function dayFigures(input) {
  const { date, timeZone, paymentMethods = [], startingCashMinor = null } = input;
  const onDay = (row) => businessDay(row.recordedAt, timeZone) === date;
  const sign = (reversed) => (reversed ? -1 : 1);

  const totals = { ...zeroFigures(), broughtForwardMinor: 0, writtenOffMinor: 0 };
  const methods = new Map();
  const people = new Map();
  const profit = { salesProfitMinor: 0, correctionsMinor: 0, expensesMinor: 0, incomplete: false };

  const method = (m) => { if (!methods.has(m)) methods.set(m, zeroMethod(m)); return methods.get(m); };
  const person = (userId) => {
    if (!people.has(userId)) people.set(userId, { userId, ...zeroFigures(), methods: new Map() });
    return people.get(userId);
  };
  const personMethod = (p, m) => { if (!p.methods.has(m)) p.methods.set(m, { method: m, inMinor: 0, outMinor: 0 }); return p.methods.get(m); };

  // 1–4. Sales: count, total, credit; each payment by method; by person; profit per line.
  for (const sale of (input.sales ?? []).filter(onDay)) {
    const p = person(sale.recordedBy);
    totals.salesCount += 1; totals.salesMinor += sale.subtotalMinor; totals.creditGivenMinor += sale.creditMinor ?? 0;
    p.salesCount += 1; p.salesMinor += sale.subtotalMinor; p.creditGivenMinor += sale.creditMinor ?? 0;
    for (const pay of sale.payments ?? []) {
      method(pay.method).salesMinor += pay.amountMinor;
      personMethod(p, pay.method).inMinor += pay.amountMinor;
    }
    for (const item of sale.items ?? []) {
      const cost = lineCost(item);
      if (cost == null) profit.incomplete = true;
      else profit.salesProfitMinor += item.lineTotalMinor - cost;
    }
  }

  // Returns and exchanges: refunds out, money paid in an exchange in, an exchange's credit part is credit
  // given; profit: what went out minus what came back, the value not refunded, the cost of goods back IN
  // STOCK (a damaged item's cost doesn't come back), minus the cost of goods going out.
  for (const c of (input.corrections ?? []).filter(onDay)) {
    const p = person(c.recordedBy);
    totals.refundsMinor += c.refundMinor ?? 0; p.refundsMinor += c.refundMinor ?? 0;
    totals.creditGivenMinor += c.extraCreditMinor ?? 0; p.creditGivenMinor += c.extraCreditMinor ?? 0;
    if (c.refundMinor > 0) { method(c.refundMethod).refundsMinor += c.refundMinor; personMethod(p, c.refundMethod).outMinor += c.refundMinor; }
    if (c.extraPaidMinor > 0) { method(c.extraPaidMethod).extraPaidMinor += c.extraPaidMinor; personMethod(p, c.extraPaidMethod).inMinor += c.extraPaidMinor; }
    let value = (c.valueOutMinor ?? 0) - (c.valueInMinor ?? 0) + (c.noRefundMinor ?? 0);
    for (const item of c.items ?? []) {
      const counts = item.direction === 'out' || item.condition === 'restock';
      if (!counts) continue;
      const cost = lineCost(item);
      if (cost == null) { profit.incomplete = true; continue; }
      value += item.direction === 'out' ? -cost : cost;
    }
    profit.correctionsMinor += value;
  }

  // Repayments collected (a reversal subtracts, on its own day).
  for (const r of (input.repayments ?? []).filter(onDay)) {
    const amount = sign(r.correctsRepaymentId) * r.amountMinor;
    const p = person(r.recordedBy);
    totals.collectedMinor += amount; p.collectedMinor += amount;
    method(r.method).collectedMinor += amount;
    personMethod(p, r.method).inMinor += amount;
  }

  // Expenses count on their businessDate (a reversal subtracts, on its own day).
  for (const e of (input.expenses ?? []).filter((x) => x.businessDate === date)) {
    const amount = sign(e.correctsExpenseId) * e.amountMinor;
    const p = person(e.recordedBy);
    totals.expensesMinor += amount; p.expensesMinor += amount;
    method(e.method).expensesMinor += amount;
    personMethod(p, e.method).outMinor += amount;
  }

  // Debts brought forward and write-offs: their own lines, never sales, never profit.
  for (const d of (input.openingDebts ?? []).filter(onDay)) totals.broughtForwardMinor += sign(d.correctsOpeningDebtId) * d.amountMinor;
  for (const w of (input.debtWriteOffs ?? []).filter(onDay)) totals.writtenOffMinor += sign(w.correctsDebtWriteOffId) * w.amountMinor;

  // Expected per method: startingCash (cash only) + sales + collected + extra paid − refunds − expenses.
  for (const m of paymentMethods) method(m);
  const methodList = orderMethods(methods.keys(), paymentMethods).map((m) => {
    const row = methods.get(m);
    row.startingCashMinor = m === 'cash' ? startingCashMinor ?? 0 : 0;
    row.expectedMinor = row.startingCashMinor + row.salesMinor + row.collectedMinor + row.extraPaidMinor - row.refundsMinor - row.expensesMinor;
    return row;
  });

  profit.expensesMinor = totals.expensesMinor;
  const byPerson = [...people.values()]
    .sort((a, b) => a.userId.localeCompare(b.userId))
    .map((p) => ({ ...p, methods: orderMethods(p.methods.keys(), paymentMethods).filter((m) => p.methods.has(m)).map((m) => p.methods.get(m)) }));

  return {
    date, ...totals, methods: methodList, byPerson,
    profit: { salesProfitMinor: profit.salesProfitMinor, correctionsMinor: profit.correctionsMinor, expensesMinor: profit.expensesMinor, profitMinor: profit.salesProfitMinor + profit.correctionsMinor - profit.expensesMinor, incomplete: profit.incomplete },
  };
}
