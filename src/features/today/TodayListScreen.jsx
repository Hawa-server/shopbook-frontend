// The lists behind Today's rows (FE11 part A; owner and manager), one screen for one day:
// - `people`: by person (AC: "sales by who recorded them"): sales and how many, credit given, collected,
//   refunds, expenses, and each person's money in and out by method.
// - `prices`: price changes to review (AC5): each changed line with the set and agreed price, the note, who
//   sold it and the receipt; tapping opens the sale.
// - `stock`: stock losses: removals (reason and note) and counts that came up short. "Not taken off profit".
// - `checks`: things to check (AC6), oldest first, each in words; tapping opens the record.
// - `closes` (part B): every close of the day, latest first: the one in effect, then the earlier ones beneath.
// Everything comes from the same worked-out day as Today (dayData.js), offline.

import { useNavigate, useParams } from 'react-router';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { findCountry } from '../../api/reference.js';
import { formatMoney } from '../../lib/money.js';
import { formatDay, formatTime } from '../../lib/dates.js';
import { formatQuantityNumber } from '../../lib/quantity.js';
import { paymentName } from '../sell/receiptWords.js';
import { useTeamNames } from '../stock/stockData.js';
import { signedQuantity, whoMade } from '../stock/stockLists.js';
import { useDay } from './dayData.js';
import { checkLines, checkPath, checkTitle } from './checkWords.js';
import Screen from '../../components/Screen.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Icon from '../../components/Icon.jsx';
import DayCloseCard from './DayCloseCard.jsx';

const TITLES = { people: 'today.byPerson', prices: 'today.priceChanges', stock: 'today.stockLosses', checks: 'today.toCheck', closes: 'close.allTitle' };

export default function TodayListScreen({ kind }) {
  const { t } = useT();
  const navigate = useNavigate();
  const { date } = useParams();
  const { openBusiness, me, reference } = useAuth();
  const tz = openBusiness?.timezone;
  const data = useDay(openBusiness?.id, date, { timeZone: tz, role: openBusiness?.role });
  const team = useTeamNames(openBusiness?.id);
  const country = findCountry(reference, openBusiness?.country);
  const money = (m) => formatMoney(m, openBusiness?.currency);
  const who = (userId) => { const w = whoMade(userId, { myUserId: me?.user?.id, team }); return t(w.key, w.params); };
  const subtitle = formatDay(`${date}T12:00:00Z`, 'UTC', dateNames(t));
  const title = t(TITLES[kind]);
  if (!data) return <Screen title={title} subtitle={subtitle} back />;
  const card = 'flex flex-col gap-1.5 rounded-card bg-paper px-4 py-3';
  const pair = (label, value) => (
    <p className="flex items-baseline justify-between gap-3 text-body"><span>{label}</span><span className="font-semibold tabular">{value}</span></p>
  );
  const productName = (productId, sizeId) => {
    const p = data.productById.get(productId);
    const s = sizeId ? data.sizeById.get(sizeId) : null;
    return p ? `${p.name}${s ? ` · ${s.label}` : ''}` : '';
  };

  let content = null;
  if (kind === 'people') {
    content = data.figures.byPerson.length === 0 ? <EmptyState icon="calendar" message={t('today.nobody')} /> : (
      <ul className="flex flex-col gap-2">
        {data.figures.byPerson.map((p) => (
          <li key={p.userId} className={card}>
            <p className="text-item font-semibold">{who(p.userId)}</p>
            {pair(t('today.sales', { count: p.salesCount }), money(p.salesMinor))}
            {p.creditGivenMinor !== 0 && pair(t('today.onCredit'), money(p.creditGivenMinor))}
            {p.collectedMinor !== 0 && pair(t('today.collected'), money(p.collectedMinor))}
            {p.refundsMinor !== 0 && pair(t('today.refunds'), money(p.refundsMinor))}
            {p.expensesMinor !== 0 && pair(t('today.expenses'), money(p.expensesMinor))}
            {p.methods.map((m) => (
              <p key={m.method} className="text-secondary text-muted">{t('today.inOut', { method: paymentName(m.method, t, country), in: money(m.inMinor), out: money(m.outMinor) })}</p>
            ))}
          </li>
        ))}
      </ul>
    );
  } else if (kind === 'prices') {
    content = data.priceChanges.length === 0 ? <EmptyState icon="bag" message={t('today.noPriceChanges')} /> : (
      <ul className="flex flex-col gap-2">
        {data.priceChanges.map(({ sale, item }) => (
          <li key={item.id}>
            <button type="button" onClick={() => navigate(`/sell/sales/${sale.id}`)} className={`${card} w-full text-left active:bg-primary-soft`}>
              <span className="flex items-baseline justify-between gap-3">
                <span className="text-item font-semibold">{item.productName}{item.sizeLabel ? ` · ${item.sizeLabel}` : ''}</span>
                <Icon name="chevron" />
              </span>
              <span className="text-body">{t('sell.agreedAndSet', { agreed: money(item.agreedPriceMinor), set: money(item.setPriceMinor) })}</span>
              {item.priceNote && <span className="text-body text-ink-2">{t('repay.reason', { reason: item.priceNote })}</span>}
              <span className="text-secondary text-muted">{sale.receiptNumber} · {formatTime(sale.recordedAt, tz)} · {who(sale.recordedBy)}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  } else if (kind === 'stock') {
    const { removals, shortCounts } = data.losses;
    content = removals.length + shortCounts.length === 0 ? <EmptyState icon="box" message={t('today.noLosses')} /> : (
      <>
        <p className="text-secondary text-muted">{t('today.notTakenOff')}</p>
        <ul className="flex flex-col gap-2">
          {removals.map((m) => {
            const scale = data.productById.get(m.productId)?.unitScale ?? 1;
            return (
              <li key={m.id}>
                <button type="button" onClick={() => navigate(`/stock/${m.productId}/history/${m.sizeId ?? '-'}`)} className={`${card} w-full text-left active:bg-primary-soft`}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-item font-semibold">{productName(m.productId, m.sizeId)}</span>
                    <span className="font-bold tabular">{signedQuantity(m.quantityUnits, scale)}</span>
                  </span>
                  <span className="text-body">{t(`stock.removal.${m.reason}.label`)}{m.note ? ` · ${m.note}` : ''}</span>
                  <span className="text-secondary text-muted">{formatTime(m.recordedAt, tz)} · {who(m.recordedBy)}</span>
                </button>
              </li>
            );
          })}
          {shortCounts.map((r) => {
            const product = data.productById.get(r.count.productId);
            const found = formatQuantityNumber(r.count.countedUnits, product?.unitScale ?? 1);
            const expected = formatQuantityNumber(r.expectedUnits, product?.unitScale ?? 1);
            return (
              <li key={r.count.id}>
                <button type="button" onClick={() => navigate(`/stock/${r.count.productId}/history/${r.count.sizeId ?? '-'}`)} className={`${card} w-full text-left active:bg-primary-soft`}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-item font-semibold">{productName(r.count.productId, r.count.sizeId)}</span>
                    <span className="font-bold tabular">{signedQuantity(r.differenceUnits, product?.unitScale ?? 1)}</span>
                  </span>
                  <span className="text-body">{t('today.countShort', { found, expected })}</span>
                  <span className="text-secondary text-muted">{formatTime(r.count.recordedAt, tz)} · {who(r.count.recordedBy)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </>
    );
  } else if (kind === 'closes') {
    content = data.closes.length === 0 ? <EmptyState icon="calendar" message={t('close.none')} /> : (
      <div className="flex flex-col gap-2">
        {data.closes.map((c, i) => (
          <DayCloseCard key={c.id} close={c} afterClose={i === 0 ? data.afterClose : null} earlier={i > 0} who={who} timeZone={tz} currency={openBusiness.currency} country={country} />
        ))}
      </div>
    );
  } else {
    const words = { t, saleReceipts: data.saleReceipts, productById: data.productById, sizeById: data.sizeById, money, methodName: (code) => paymentName(code, t, country) };
    content = data.toCheck.length === 0 ? <EmptyState icon="check" message={t('today.nothingToCheck')} /> : (
      <ul className="flex flex-col gap-2">
        {data.toCheck.map((item) => {
          const to = checkPath(item, date);
          const inner = (
            <>
              <span className="flex items-baseline justify-between gap-3">
                <span className="text-item font-semibold">{checkTitle(item, words)}</span>
                {to && <Icon name="chevron" />}
              </span>
              {checkLines(item, words).map((text) => (
                <span key={text} className="flex items-start gap-1.5 text-body"><Icon name="warning" size={18} className="mt-0.5 text-danger" /><span>{text}</span></span>
              ))}
              <span className="text-secondary text-muted">{formatTime(item.record.recordedAt, tz)} · {who(item.record.recordedBy ?? item.record.closedBy)}</span>
            </>
          );
          return (
            <li key={`${item.type}:${item.record.id}`}>
              {to ? <button type="button" onClick={() => navigate(to)} className={`${card} w-full text-left active:bg-primary-soft`}>{inner}</button> : <div className={card}>{inner}</div>}
            </li>
          );
        })}
      </ul>
    );
  }

  return <Screen title={title} subtitle={subtitle} back>{content}</Screen>;
}
