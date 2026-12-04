// More → Phones (FE4; owner only). Every phone registered for this business: its name and code, whose it
// is, when it was last seen, and its state in words ("Active", "Paused for 15 minutes after failed checks").
// This phone is marked and has no Remove (design.md §7.5): a lost phone is removed from another one. "Remove this phone" (api.md DELETE /api/devices/:deviceId) is for a lost or stolen
// phone: the phone is cleared of this business's records the next time it connects, and anything still
// unsent on it is lost (the confirmation says so). Removed phones are listed under their own heading,
// collapsed at first. Needs internet to change anything; offline, the list is the one last pulled.

import { useState } from 'react';
import { useT } from '../../i18n/t.js';
import { dateNames } from '../../i18n/dateNames.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useSync } from '../../sync/SyncProvider.jsx';
import { useOnline } from '../../api/online.js';
import { daysSince, formatDay, formatTime } from '../../lib/dates.js';
import { usePhones } from './teamData.js';
import { revokeDevice } from './teamApi.js';
import { phoneState, splitPhones, teamFailure, toPhone } from './teamWords.js';
import Screen from '../../components/Screen.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import Icon from '../../components/Icon.jsx';

export default function PhonesScreen() {
  const { t } = useT();
  const { openBusiness } = useAuth();
  const { syncNow } = useSync();
  const online = useOnline();
  const businessId = openBusiness?.id;
  const timezone = openBusiness?.timezone;
  const { local, fresh, reload } = usePhones(businessId, online);
  const [showRemoved, setShowRemoved] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [message, setMessage] = useState(null);

  if (!local) return <Screen title={t('phones.title')} back />;
  const phones = (fresh ?? local.devices).map((row) => toPhone(row, (userId) => local.names.get(userId)));
  const { active, removed } = splitPhones(phones, local.myDeviceId);

  // "Last seen today 10:42", "Last seen Benada 17 Obubuo", or "Not seen yet".
  const seen = (iso) => {
    if (!iso) return t('phones.notSeen');
    const when = daysSince(iso) === 0 ? `${t('phones.today')} ${formatTime(iso, timezone)}` : formatDay(iso, timezone, dateNames(t));
    return t('phones.lastSeen', { when });
  };

  async function revoke() {
    const phone = removing;
    const result = await revokeDevice(businessId, phone.deviceId);
    setRemoving(null);
    if (result.kind !== 'ok') return setMessage({ tone: 'danger', text: teamFailure(result, t).form ?? t('errors.unexpected') });
    setMessage({ tone: 'success', text: t('phones.done', { name: phone.name }) });
    reload();
    syncNow(); // if it was this phone, the next sync clears it
  }

  // One phone's card.
  const card = (phone) => {
    const state = phoneState(phone);
    const mine = phone.deviceId === local.myDeviceId;
    return (
      <li key={phone.deviceId} className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-item font-semibold">{phone.name}</span>
          <span className="tabular text-secondary font-bold text-muted">{phone.deviceCode}</span>
        </div>
        <p className="text-secondary text-muted">
          {phone.personName ?? t('stock.who.someone')} · {seen(phone.lastSeenAt)}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {mine && <StatusChip kind="allSent" label={t('phones.thisPhone')} />}
          {state === 'active' && <StatusChip kind="pending" label={t('phones.state.active')} />}
          {state === 'paused' && <StatusChip kind="low" label={t('phones.state.paused')} />}
          {state === 'removed' && <StatusChip kind="owes" label={t('phones.state.removed')} />}
        </div>
        {state !== 'removed' && !mine && (
          <Button variant="danger" size="sm" disabled={!online} onClick={() => setRemoving(phone)}>
            {t('phones.remove')}
          </Button>
        )}
      </li>
    );
  };

  return (
    <Screen title={t('phones.title')} subtitle={openBusiness?.name} back>
      {!online && <Banner tone="info">{t('team.offline')}</Banner>}
      {!online && <p className="text-secondary font-semibold text-muted">{t('team.needsInternet')}</p>}
      {message && <Banner tone={message.tone}>{message.text}</Banner>}
      <ul className="flex flex-col gap-2">{active.map(card)}</ul>

      {removed.length > 0 && (
        <section className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={showRemoved}
            onClick={() => setShowRemoved((v) => !v)}
            className="flex min-h-tap items-center gap-2 text-left text-item font-semibold text-ink-2"
          >
            <Icon name="chevron" className={showRemoved ? 'rotate-90' : ''} />
            {t('phones.removedHeading', { n: removed.length })}
          </button>
          {showRemoved && <ul className="flex flex-col gap-2">{removed.map(card)}</ul>}
        </section>
      )}

      {removing && (
        <ConfirmSheet
          title={t('phones.remove')}
          confirmLabel={t('phones.remove')}
          onConfirm={revoke}
          onClose={() => setRemoving(null)}
        >
          <p className="text-body">{t('phones.confirm', { name: removing.name })}</p>
        </ConfirmSheet>
      )}
    </Screen>
  );
}
