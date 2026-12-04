// Customers in a sale (FE7 part B, Epic 3 AC15–AC17), as plain functions: the customers to choose from
// (the server's, plus any added on this phone and not sent yet), searching them, the credit this phone
// hasn't sent yet for a customer, and the credit-limit check.
//
// The phone never works out a balance (api.md "How a customer's balance is worked out"): it shows the
// server's `balanceMinor` with this phone's own UNSENT credit on top, labelled "Updating…".

// The customers to show: the pulled rows, with customers added on this phone (an unsent customer.upsert
// with baseVersion null) laid on top as "Not sent yet" (balance 0, the business's default limit).
export function customersWithPending(serverRows, outboxOps, defaultLimitMinor = null) {
  const byId = new Map(serverRows.map((c) => [c.id, c]));
  for (const op of outboxOps) {
    if (op.type !== 'customer.upsert') continue;
    const { customerId, fields } = op.payload;
    const current = byId.get(customerId);
    byId.set(customerId, current
      ? { ...current, ...fields, pending: true }
      : { id: customerId, name: fields.name, phone: null, typedPhone: fields.phone ?? null, language: fields.language, isHidden: false, balanceMinor: 0, creditLimitMinor: defaultLimitMinor, pending: true });
  }
  return [...byId.values()];
}

// Search by name or phone digits (AC15), hidden customers left out, by name.
export function searchCustomers(customers, query) {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/[^\d]/g, '');
  return customers
    .filter((c) => !c.isHidden)
    .filter((c) => !q || c.name.toLowerCase().includes(q) || (digits.length >= 3 && `${c.phone ?? ''}${c.typedPhone ?? ''}`.replace(/[^\d]/g, '').includes(digits.replace(/^0/, ''))))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The credit part of this phone's sales for a customer that haven't reached the server yet (in the outbox).
export function unsentCreditFor(customerId, outboxOps) {
  return outboxOps
    .filter((op) => op.type === 'sale.create' && op.payload.customerId === customerId)
    .reduce((sum, op) => sum + (op.payload.creditMinor ?? 0), 0);
}

// The credit-limit check (AC16, Decision 3-3): what the balance would become with this sale's credit, and
// whether that's over the customer's limit (null = no limit). Associates are stopped; owner and manager may
// continue (the server then flags the sale "Over credit limit").
export function creditCheck(customer, unsentMinor, creditMinor) {
  const newBalanceMinor = (customer.balanceMinor ?? 0) + unsentMinor + creditMinor;
  const limit = customer.creditLimitMinor ?? null;
  return { newBalanceMinor, limitMinor: limit, over: creditMinor > 0 && limit != null && newBalanceMinor > limit };
}
