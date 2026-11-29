// A customer's balance in words (design.md StatusChip: never colour alone): "Owes GH₵ 120.00", "In credit
// GH₵ 20.00" (the shop owes them), nothing when it's 0, and "Updating…" while this phone has unsent records
// for them (the figure includes those, the server hasn't confirmed it yet).
import { useT } from '../../i18n/t.js';
import { formatMoney } from '../../lib/money.js';
import StatusChip from '../../components/StatusChip.jsx';

export default function BalanceChips({ owesMinor, updating, currency }) {
  const { t } = useT();
  return (
    <span className="flex flex-wrap gap-1.5">
      {owesMinor > 0 && <StatusChip kind="owes" label={t('sell.customer.owes', { amount: formatMoney(owesMinor, currency) })} />}
      {owesMinor < 0 && <StatusChip kind="paid" label={t('sell.customer.inCredit', { amount: formatMoney(-owesMinor, currency) })} />}
      {updating && <StatusChip kind="pending" label={t('sell.customer.updating')} />}
    </span>
  );
}
