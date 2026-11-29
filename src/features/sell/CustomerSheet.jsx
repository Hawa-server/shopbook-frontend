// Choosing the customer for a sale (FE7 part B, Epic 3 AC15, AC17) without leaving the sale: search by name
// or phone number, or add a new customer with a name and an optional phone number. A new customer is saved
// with the sale (customerRules / saleActions), not before: nothing is written until the sale is confirmed.
// Each customer shows what they owe from the server, with this phone's unsent credit on top ("Updating…").

import { useState } from 'react';
import { useT } from '../../i18n/t.js';
import { formatMoney } from '../../lib/money.js';
import { formatPhoneLocal } from '../../lib/phone.js';
import { searchCustomers } from './customerRules.js';
import { unsentChangeFor } from '../customers/debtRules.js';
import Sheet from '../../components/Sheet.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import StatusChip from '../../components/StatusChip.jsx';

// `customers`: from useSellData; `outbox`: for unsent credit; `onChoose(customer)`: { id, name, isNew, fields }.
export default function CustomerSheet({ customers, outbox, currency, country, defaultLanguage, onChoose, onClose }) {
  const { t } = useT();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState(null);
  const found = searchCustomers(customers, query).slice(0, 30);

  // A new customer: a name (1–80 characters) and an optional phone number (the server reads it with the
  // business's country). Their receipts use the business's language until someone changes it (FE8).
  function addNew() {
    const tidy = name.trim().replace(/\s+/g, ' ');
    if (!tidy || tidy.length > 80) return setError(t('sell.customer.nameError'));
    onChoose({ id: crypto.randomUUID(), name: tidy, isNew: true, fields: { name: tidy, phone: phone.trim() || null, language: defaultLanguage } });
  }

  return (
    <Sheet open title={t('sell.customer.choose')} onClose={onClose}>
      {adding ? (
        <div className="flex flex-col gap-4">
          <Field label={t('sell.customer.name')} value={name} onChange={(e) => { setName(e.target.value); setError(null); }} error={error} maxLength={80} autoComplete="off" />
          <Field label={t('sell.customer.phone')} hint={t('field.optional')} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="off" />
          <Button full onClick={addNew}>{t('sell.customer.useNew')}</Button>
          <Button variant="quiet" full onClick={() => setAdding(false)}>{t('common.back')}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label={t('sell.customer.find')} value={query} onChange={(e) => setQuery(e.target.value)} type="search" autoComplete="off" />
          <Button variant="secondary" full onClick={() => { setAdding(true); setName(query.replace(/[\d+]/g, '').trim()); }}>
            {t('sell.customer.addNew')}
          </Button>
          <ul className="flex flex-col gap-2">
            {found.map((c) => {
              const unsent = unsentChangeFor(c.id, outbox);
              const owes = (c.balanceMinor ?? 0) + unsent;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onChoose({ id: c.id, name: c.name, isNew: false })}
                    className="flex min-h-tap w-full items-center gap-3 rounded-input border-[1.5px] border-input-line bg-paper px-4 py-2 text-left active:bg-primary-soft"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-item font-semibold">{c.name}</span>
                      {c.phone && <span className="block text-secondary text-muted tabular">{formatPhoneLocal(c.phone, country)}</span>}
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      {owes > 0 && <StatusChip kind="owes" label={t('sell.customer.owes', { amount: formatMoney(owes, currency) })} />}
                      {owes < 0 && <StatusChip kind="paid" label={t('sell.customer.inCredit', { amount: formatMoney(-owes, currency) })} />}
                      {(unsent !== 0 || c.pending) && <StatusChip kind="pending" label={t('sell.customer.updating')} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {found.length === 0 && <p className="text-body text-ink-2">{t('sell.customer.none')}</p>}
        </div>
      )}
    </Sheet>
  );
}
