// One day close, in words (FE11 part B; api.md `dayClose` rows): who closed and when, "Closed again: <reason>"
// when it replaced an earlier close, each method's counted amount next to what was expected with the
// difference and its reason, the change started with, the notes, and the close's flags ("Closed twice: check
// which count is right"). Shown on Today for the close in effect, and on the closes list for every close.
// `afterClose` (the close in effect only): "N records arrived after closing: GH₵ 30.00 cash. That explains
// the difference."

import { useT } from '../../i18n/t.js';
import { formatMoney } from '../../lib/money.js';
import { formatTime } from '../../lib/dates.js';
import { SYNC_STATE } from '../../sync/records.js';
import { paymentName } from '../sell/receiptWords.js';
import StatusChip from '../../components/StatusChip.jsx';

export default function DayCloseCard({ close, afterClose = null, who, timeZone, currency, country, earlier = false }) {
  const { t } = useT();
  const money = (m) => formatMoney(m, currency);
  const flags = Object.entries(close.flags ?? {}).filter(([, on]) => on === true).map(([f]) => f);
  const late = afterClose?.methods.filter((m) => m.lateMinor !== 0) ?? [];
  return (
    <section className={`flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3 ${earlier ? 'opacity-80' : ''}`}>
      <p className="text-item font-semibold">{t(earlier ? 'close.earlier' : 'close.closedBy', { time: formatTime(close.recordedAt, timeZone), name: who(close.closedBy) })}</p>
      <span className="flex flex-wrap gap-1.5">
        {close.syncState === SYNC_STATE.PENDING && <StatusChip kind="pending" label={t('sync.notSentYet')} />}
        {close.syncState === SYNC_STATE.NOT_ACCEPTED && <StatusChip kind="attention" label={t('attention.notAccepted')} />}
        {flags.map((f) => <StatusChip key={f} kind="attention" label={t(`day.flag.${f}`)} />)}
      </span>
      {close.replaceReason && <p className="text-body">{t('close.againReason', { reason: close.replaceReason })}</p>}
      {(close.lines ?? []).map((l) => {
        const d = l.countedMinor - l.expectedMinor;
        return (
          <div key={l.method} className="flex flex-col">
            <p className="flex items-baseline justify-between gap-3 text-body">
              <span className="font-semibold">{paymentName(l.method, t, country)}</span>
              <span className="tabular">{t('close.countedOf', { counted: money(l.countedMinor), expected: money(l.expectedMinor) })}</span>
            </p>
            <p className={`text-secondary ${d === 0 ? 'text-paid' : 'text-danger'}`}>
              {d === 0 ? t('close.matches') : d < 0 ? t('close.short', { amount: money(-d) }) : t('close.over', { amount: money(d) })}
              {l.differenceReason ? ` · ${t(`close.reason.${l.differenceReason}.label`)}` : ''}{l.differenceNote ? ` · ${l.differenceNote}` : ''}
            </p>
          </div>
        );
      })}
      {close.startingCashMinor != null && <p className="text-secondary text-muted">{t('close.startWas', { amount: money(close.startingCashMinor) })}</p>}
      {close.notes && <p className="text-body text-ink-2">{close.notes}</p>}
      {afterClose && afterClose.count > 0 && (
        <p className="border-t border-line pt-2 text-body">
          {t('close.arrivedAfter', { count: afterClose.count, amounts: late.map((m) => `${money(m.lateMinor)} ${paymentName(m.method, t, country)}`).join(', ') })}
          {afterClose.explains ? ` ${t('close.explains')}` : ''}
        </p>
      )}
    </section>
  );
}
