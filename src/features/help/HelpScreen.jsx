// More → Help (FE13 part A, Epic 0 AC41; everyone, works offline except the WhatsApp message itself).
// "Report a problem" opens WhatsApp to the support number (VITE_SUPPORT_WHATSAPP, set when the app is built) with
// a message ready: technical details only (problemMessage.js). Below it, short answers that open with a tap.
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { getLastFailure } from '../../api/client.js';
import { useHealth } from '../../api/health.js';
import { getBusinessDb, getMeta } from '../../db/businessDb.js';
import { openSupportMessage } from '../../lib/sendMessage.js';
import { problemMessage, systemVersions } from './problemMessage.js';
import Screen from '../../components/Screen.jsx';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';

const SUPPORT_NUMBER = (import.meta.env.VITE_SUPPORT_WHATSAPP ?? '').replace(/\D/g, '');
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
const ANSWERS = ['notSending', 'password', 'pin', 'notAccepted', 'someoneLeft', 'lostPhone'];

export default function HelpScreen() {
  const { t } = useT();
  const { openBusiness } = useAuth();
  const { version } = useHealth();
  const [open, setOpen] = useState(null);
  const phone = useLiveQuery(async () => {
    if (!openBusiness?.id) return null;
    const db = getBusinessDb(openBusiness.id);
    return { code: (await getMeta(db, 'device'))?.deviceCode ?? null, unsent: await db.outbox.count() };
  }, [openBusiness?.id]);

  // Opens WhatsApp with the message ready; the person reads it and taps Send themselves.
  async function report() {
    const text = problemMessage(t, {
      appVersion: APP_VERSION, serverVersion: version, deviceCode: phone?.code, unsent: phone?.unsent ?? 0, error: getLastFailure(), system: await systemVersions(),
    });
    openSupportMessage(SUPPORT_NUMBER, text);
  }

  return (
    <Screen title={t('help.title')} back>
      {SUPPORT_NUMBER && (
        <section className="flex flex-col gap-2 rounded-card bg-paper px-4 py-3">
          <p className="text-body">{t('help.reportLead')}</p>
          <Button full onClick={report}>{t('help.report')}</Button>
        </section>
      )}
      <ul className="flex flex-col gap-2">
        {ANSWERS.map((key) => (
          <li key={key} className="rounded-card bg-paper">
            <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)} className="flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left">
              <span className="min-w-0 flex-1 text-item font-semibold">{t(`help.${key}.question`)}</span>
              <Icon name="chevron" className={open === key ? 'rotate-90' : ''} />
            </button>
            {open === key && <p className="px-4 pb-4 text-body">{t(`help.${key}.answer`)}</p>}
          </li>
        ))}
      </ul>
    </Screen>
  );
}
