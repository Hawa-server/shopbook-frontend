// Shows a temporary password ONCE (api.md POST /api/team and reset-password: "shown in this answer only";
// "don't store it on the phone").
//
// Safety rules for it (owner's decision, 17 Nov 2026), checked by teamSafety.test.js:
// - it lives only in this sheet's props, in memory: never in Dexie, localStorage or any saved state;
// - it is plain TEXT, not an input or a password field, so the browser never offers to save it;
// - when the sheet closes, the screen drops it, and it can't be shown again (reset it if lost).
import { useT } from '../../i18n/t.js';
import Sheet from '../../components/Sheet.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

export default function TemporaryPasswordSheet({ name, password, onClose }) {
  const { t } = useT();
  return (
    <Sheet
      open
      title={t('team.tempPassword.title', { name })}
      onClose={onClose}
      footer={
        <Button full onClick={onClose}>
          {t('team.tempPassword.done')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-body">{t('team.tempPassword.give')}</p>
        {/* Large, spaced, easy to read aloud; select-all so it can be copied with one long press. */}
        <p
          translate="no"
          className="select-all rounded-input bg-ground px-4 py-4 text-center font-mono text-money-lg font-bold tracking-[0.12em] tabular"
        >
          {password}
        </p>
        <Banner tone="info">{t('team.tempPassword.once')}</Banner>
        <p className="text-secondary text-muted">{t('team.tempPassword.next')}</p>
      </div>
    </Sheet>
  );
}
