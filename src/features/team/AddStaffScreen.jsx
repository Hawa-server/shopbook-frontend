// More → Team → Add staff (FE4, AC7; owner only; needs internet). Name, phone number, role (manager or sales
// associate) and an optional email. Two possible answers (api.md POST /api/team):
// - a NEW person: a temporary password, shown once in TemporaryPasswordSheet ("Give this to them in
//   person"); they must choose their own password at their first sign-in (AC8);
// - someone who ALREADY has an account: an invitation, with nothing about their account shown.
// The temporary password stays in this screen's memory only: it's never stored, and never put in the
// page address or the browser history (navigation state is saved by the browser).

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useSync } from '../../sync/SyncProvider.jsx';
import { useOnline } from '../../api/online.js';
import { addStaff } from './teamApi.js';
import { teamFailure } from './teamWords.js';
import TemporaryPasswordSheet from './TemporaryPasswordSheet.jsx';
import FormScreen from '../../components/FormScreen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import ChoiceButtons from '../../components/ChoiceButtons.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

const FIELDS = ['name', 'phone', 'role', 'email'];

export default function AddStaffScreen() {
  const { t } = useT();
  const navigate = useNavigate();
  const { openBusiness } = useAuth();
  const { syncNow } = useSync();
  const online = useOnline();
  const [form, setForm] = useState({ name: '', phone: '', role: null, email: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [temporary, setTemporary] = useState(null); // { name, password, emailNote } in memory only
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  // Checks the form on the phone first, then asks the server.
  async function submit() {
    const found = {};
    const name = form.name.trim();
    if (!name || name.length > 60) found.name = t('team.error.name');
    if (!form.phone.trim()) found.phone = t('errors.field.phone');
    if (!form.role) found.role = t('team.error.role');
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setBusy(true);
    const result = await addStaff(openBusiness.id, form);
    setBusy(false);
    if (result.kind !== 'ok') {
      const words = teamFailure(result, t, FIELDS);
      setErrors(words.fields);
      setFormError(words.form);
      return;
    }
    syncNow();
    const { temporaryPassword, emailSent } = result.data;
    if (temporaryPassword) {
      setTemporary({ name, password: temporaryPassword, emailNote: emailSent === false ? t('team.emailNotSent') : null });
    } else {
      navigate('/more/team', { replace: true, state: { done: 'team.done.invited', params: { name } } });
    }
  }

  // Closing the password sheet drops the password and goes back to the team (with only a "done" message).
  function finish() {
    const name = temporary.name;
    setTemporary(null);
    navigate('/more/team', { replace: true, state: { done: 'team.done.added', params: { name } } });
  }

  return (
    <FormScreen
      title={t('team.add')}
      subtitle={openBusiness?.name}
      back
      onSubmit={submit}
      actions={
        <>
          {formError && <Banner tone="danger">{formError}</Banner>}
          {!online && <p className="text-center text-secondary text-muted">{t('team.needsInternet')}</p>}
          <Button type="submit" full disabled={busy || !online}>
            {busy ? t('common.wait') : t('team.add')}
          </Button>
        </>
      }
    >
      <FormSection>
        <Field label={t('team.field.name')} value={form.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} maxLength={60} autoComplete="off" />
        <Field label={t('team.field.phone')} hint={t('team.field.phoneHint')} value={form.phone} onChange={(e) => set({ phone: e.target.value })} error={errors.phone} type="tel" inputMode="tel" autoComplete="off" />
        <ChoiceButtons label={t('team.roleLabel')} options={['manager', 'associate']} value={form.role} onChange={(role) => set({ role })} labelOf={(r) => t(`team.role.${r}`)} error={errors.role} />
        <p className="text-secondary text-muted">{t(form.role === 'manager' ? 'team.roleHint.manager' : 'team.roleHint.associate')}</p>
        <Field label={t('team.field.email')} hint={t('field.optional')} value={form.email} onChange={(e) => set({ email: e.target.value })} error={errors.email} type="email" inputMode="email" autoComplete="off" />
      </FormSection>
      <p className="text-secondary text-muted">{t('team.add.note')}</p>

      {temporary && (
        <>
          <TemporaryPasswordSheet name={temporary.name} password={temporary.password} onClose={finish} />
          {temporary.emailNote && <Banner tone="info">{temporary.emailNote}</Banner>}
        </>
      )}
    </FormScreen>
  );
}
