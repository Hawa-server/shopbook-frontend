// Remind today (FE8 part B, Epic 5 AC1–AC6; owner and manager). Built ON THE PHONE with api.md's reminder rule
// (lib/reminderRule.js), so it works offline from the last sync: every customer who owes, whose oldest debt
// is at least 7 days old, who hasn't had a reminder in the last 7 days and isn't paused; oldest debt first,
// each with what they owe (the server's figure), "Owed for N days" and "Reminder sent N days ago".
// Tapping WhatsApp or SMS records "Send was tapped" FIRST (offline too; the customer leaves the list at once),
// then opens the reminder in the customer's language. "No number": type one, or Add a number.
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { serverNow } from '../../api/clock.js';
import { formatMoney } from '../../lib/money.js';
import { businessDay } from '../../lib/dates.js';
import { daysBetween, remindToday } from '../../lib/reminderRule.js';
import { useCustomers } from './customerData.js';
import { recordReminder } from './debtActions.js';
import { customerLanguage, reminderText } from './messages.js';
import SendToCustomer from './SendToCustomer.jsx';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import StatusChip from '../../components/StatusChip.jsx';

// "Reminder sent today" / "Reminder sent 3 days ago" (business dates), or null.
export function sentWords(lastRemindedAt, now, timeZone, t) {
  if (!lastRemindedAt) return null;
  const days = daysBetween(businessDay(lastRemindedAt, timeZone), businessDay(now, timeZone));
  return days <= 0 ? t('remind.sentToday') : t('remind.sentDaysAgo', { count: days });
}

export default function RemindTodayScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness, me, reference } = useAuth();
  const data = useCustomers(openBusiness?.id);
  const country = findCountry(reference, openBusiness?.country);
  const tz = openBusiness?.timezone;
  if (!data) return <Screen title={t('remind.title')} back />;
  const now = new Date(serverNow());
  const due = remindToday(data.customers, data.remindersFor, now, tz);

  return (
    <Screen title={t('remind.title')} subtitle={openBusiness?.name} back>
      <p className="text-body text-ink-2">{t('remind.hint')}</p>
      {due.length === 0 && <EmptyState icon="people" message={t('remind.none')} />}
      <ul className="flex flex-col gap-2">
        {due.map(({ customer, daysOwed, lastRemindedAt }) => {
          const noNumber = !customer.phone && !customer.typedPhone;
          return (
            <li key={customer.id} className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
              <button type="button" onClick={() => navigate(`/customers/${customer.id}`)} className="flex items-baseline justify-between gap-3 text-left">
                <span className="text-item font-semibold">{customer.name}</span>
                <span className="text-item font-bold tabular">{formatMoney(customer.balanceMinor, openBusiness.currency)}</span>
              </button>
              <p className="text-secondary text-muted">
                {t('remind.owedFor', { count: daysOwed })}
                {lastRemindedAt ? ` · ${sentWords(lastRemindedAt, now, tz, t)}` : ''}
              </p>
              {noNumber && (
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip kind="low" label={t('remind.noNumber')} />
                  <Button variant="quiet" size="sm" onClick={() => navigate(`/customers/${customer.id}/edit`)}>{t('remind.addNumber')}</Button>
                </div>
              )}
              <SendToCustomer
                compact
                customer={customer}
                country={country}
                whatsAppLabel={t('remind.whatsApp')}
                smsLabel={t('remind.sms')}
                text={() => reminderText(customer, { language: customerLanguage(customer, data.settings), business: openBusiness, settings: data.settings, owesMinor: customer.balanceMinor })}
                beforeOpen={(channel) => recordReminder(openBusiness.id, { customerId: customer.id, channel, userId: me.user.id })}
              />
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}
