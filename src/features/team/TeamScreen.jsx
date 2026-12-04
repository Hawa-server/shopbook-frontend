// More → Team (FE4, Epic 0 AC7–AC11; owner only; design.md §7.5). "Team · 3 people", the owner first, then
// each person with a round avatar of their initials, their phone number, role, how many phones they use, and
// their status in words ("Hasn't signed in yet", "Waiting for them to accept", "Declined", "Removed").
// Tapping a person offers what api.md allows: Change role, Reset password (a new temporary password shown
// once), Remove; Cancel invitation; Send again for someone who declined or was removed. The owner can't be
// changed (AC11). Every change needs the internet: offline, the buttons are greyed out with "Needs
// internet", and the list is the one pulled the last time the phone was online. After a change the phone
// syncs, so the stored list (and, for a removed person, their phone) catches up.

import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useSync } from '../../sync/SyncProvider.jsx';
import { useOnline } from '../../api/online.js';
import { findCountry } from '../../api/reference.js';
import { formatPhoneLocal } from '../../lib/phone.js';
import { useTeam } from './teamData.js';
import { addStaff, changeRole, removeMember, resetStaffPassword } from './teamApi.js';
import { initials, memberActions, memberStatusKey, phoneCounts, teamFailure, teamList } from './teamWords.js';
import TemporaryPasswordSheet from './TemporaryPasswordSheet.jsx';
import Screen from '../../components/Screen.jsx';
import Sheet from '../../components/Sheet.jsx';
import ConfirmSheet from '../../components/ConfirmSheet.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';
import StatusChip from '../../components/StatusChip.jsx';
import Icon from '../../components/Icon.jsx';

const STAFF_ROLES = ['manager', 'associate'];

export default function TeamScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const { openBusiness, reference } = useAuth();
  const { syncNow } = useSync();
  const online = useOnline();
  const businessId = openBusiness?.id;
  const { pulled, devices, fresh, reload } = useTeam(businessId, online);
  const country = findCountry(reference, openBusiness?.country);
  const [chosen, setChosen] = useState(null); // the member whose actions are open
  const [step, setStep] = useState(null); // null | 'role' | 'reset' | 'remove' | 'cancel'
  const [newRole, setNewRole] = useState(null);
  const [message, setMessage] = useState(location.state?.done ? { tone: 'success', text: t(location.state.done, location.state.params ?? {}) } : null);
  // The temporary password: in this screen's memory only, dropped when its sheet closes (never stored).
  const [temporary, setTemporary] = useState(null); // { name, password }

  // Forget the "done" message in the browser history, so coming back later doesn't show it again.
  useEffect(() => {
    if (location.state?.done) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  const members = teamList(pulled, fresh);
  const phones = phoneCounts(pulled, devices);
  const people = members.filter((m) => m.role === 'owner' || m.status === 'active').length;
  const close = () => {
    setChosen(null);
    setStep(null);
  };

  // After any change: show what happened, fetch the fresh list, and sync so the phone's stored list catches up.
  function done(text) {
    close();
    setMessage({ tone: 'success', text });
    reload();
    syncNow();
  }
  function failed(result) {
    close();
    setMessage({ tone: 'danger', text: teamFailure(result, t).form ?? t('errors.unexpected') });
  }

  async function saveRole() {
    const result = await changeRole(businessId, chosen.membershipId, newRole);
    if (result.kind === 'ok') done(t('team.done.role', { name: chosen.name, role: t(`role.${newRole}`) }));
    else failed(result);
  }
  async function reset() {
    const member = chosen;
    const result = await resetStaffPassword(businessId, member.membershipId);
    if (result.kind !== 'ok') return failed(result);
    close();
    reload();
    setTemporary({ name: member.name, password: result.data.temporaryPassword });
  }
  async function remove() {
    const result = await removeMember(businessId, chosen.membershipId);
    if (result.kind === 'ok') done(t(step === 'cancel' ? 'team.done.cancelled' : 'team.done.removed', { name: chosen.name }));
    else failed(result);
  }
  // Someone who declined or was removed is invited again (api.md POST /api/team: same membership, invited).
  async function sendAgain(member) {
    const result = await addStaff(businessId, { name: member.name, phone: member.phone, role: member.role === 'owner' ? 'associate' : member.role });
    if (result.kind !== 'ok') return failed(result);
    if (result.data.temporaryPassword) {
      close();
      reload();
      syncNow();
      setTemporary({ name: member.name, password: result.data.temporaryPassword });
    } else done(t('team.done.invited', { name: member.name }));
  }

  return (
    <Screen
      title={t('team.title')}
      subtitle={openBusiness?.name}
      back
      action={
        <div className="flex flex-col gap-1">
          <Button full onClick={() => navigate('/more/team/add')} disabled={!online}>
            {t('team.add')}
          </Button>
          {!online && <p className="text-center text-secondary text-muted">{t('team.needsInternet')}</p>}
        </div>
      }
    >
      {!online && <Banner tone="info">{t('team.offline')}</Banner>}
      {message && <Banner tone={message.tone}>{message.text}</Banner>}

      <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{t('team.people', { count: people })}</h2>
      <ul className="flex flex-col gap-2">
        {members.map((member) => {
          const status = memberStatusKey(member);
          const actions = memberActions(member);
          const body = (
            <>
              <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-body font-bold text-primary">
                {initials(member.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-item font-semibold">{member.name}</span>
                <span className="block text-secondary text-muted tabular">
                  {formatPhoneLocal(member.phone, country)} · {t(`team.role.${member.role}`)}
                </span>
                {member.status === 'active' && phones.has(member.membershipId) && (
                  <span className="block text-secondary text-muted">{t('team.phoneCount', { count: phones.get(member.membershipId) })}</span>
                )}
                {status && (
                  <span className="mt-1 flex">
                    <StatusChip kind={member.status === 'active' || member.role === 'owner' ? 'pending' : 'low'} label={t(status)} />
                  </span>
                )}
              </span>
              {actions.length > 0 && <Icon name="chevron" />}
            </>
          );
          return (
            <li key={member.membershipId}>
              {actions.length > 0 ? (
                <button type="button" onClick={() => setChosen(member)} className="flex min-h-tap w-full items-center gap-3 rounded-card bg-paper px-4 py-3 text-left active:bg-primary-soft">
                  {body}
                </button>
              ) : (
                <div className="flex min-h-tap items-center gap-3 rounded-card bg-paper px-4 py-3">{body}</div>
              )}
            </li>
          );
        })}
      </ul>

      {/* The person's actions. Greyed out offline: every change needs the server. */}
      {chosen && !step && (
        <Sheet open title={chosen.name} onClose={close}>
          <div className="flex flex-col gap-2">
            {!online && <p className="text-secondary font-semibold text-muted">{t('team.needsInternet')}</p>}
            {memberActions(chosen).map((action) => (
              <Button
                key={action}
                variant={action === 'remove' || action === 'cancel' ? 'danger' : 'secondary'}
                full
                disabled={!online}
                onClick={() => {
                  if (action === 'sendAgain') return sendAgain(chosen);
                  setNewRole(chosen.role === 'manager' ? 'associate' : 'manager');
                  return setStep(action);
                }}
              >
                {t(`team.action.${action}`)}
              </Button>
            ))}
          </div>
        </Sheet>
      )}

      {chosen && step === 'role' && (
        <ConfirmSheet title={t('team.action.role')} confirmLabel={t('common.save')} onConfirm={saveRole} onClose={close}>
          <ChoiceButtons label={t('team.roleLabel')} options={STAFF_ROLES} value={newRole} onChange={setNewRole} labelOf={(r) => t(`team.role.${r}`)} />
          <p className="text-body">{t('team.confirm.role', { name: chosen.name, role: t(`role.${newRole}`) })}</p>
        </ConfirmSheet>
      )}
      {chosen && step === 'reset' && (
        <ConfirmSheet title={t('team.action.reset')} confirmLabel={t('team.action.reset')} onConfirm={reset} onClose={close}>
          <p className="text-body">{t('team.confirm.reset', { name: chosen.name })}</p>
        </ConfirmSheet>
      )}
      {chosen && (step === 'remove' || step === 'cancel') && (
        <ConfirmSheet title={t(`team.action.${step}`)} confirmLabel={t(`team.action.${step}`)} onConfirm={remove} onClose={close}>
          <p className="text-body">{t(step === 'cancel' ? 'team.confirm.cancel' : 'team.confirm.remove', { name: chosen.name })}</p>
        </ConfirmSheet>
      )}

      {temporary && <TemporaryPasswordSheet name={temporary.name} password={temporary.password} onClose={() => setTemporary(null)} />}
    </Screen>
  );
}
