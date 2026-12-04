// More → Download my records (FE13 part A, Epic 0 AC38; owner, online): one button per CSV file. Products and
// customers come whole; sales, repayments and expenses for the chosen dates (the 1st of this month to today at
// first, at most 366 days). The server makes the file (it has every record; the phone never builds one).
import { useState } from 'react';
import { useT } from '../../i18n/t.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { businessRequest } from '../../api/business.js';
import { serverNow } from '../../api/clock.js';
import { useOnline } from '../../api/online.js';
import { businessDay } from '../../lib/dates.js';
import { teamFailure } from '../team/teamWords.js';
import { DATED_FILES, WHOLE_FILES, datesProblem, exportPath, firstDates } from './exportRules.js';
import Screen from '../../components/Screen.jsx';
import FormSection from '../../components/FormSection.jsx';
import Field from '../../components/Field.jsx';
import Button from '../../components/Button.jsx';
import Banner from '../../components/Banner.jsx';

// Hands a finished file to the browser to save, with the server's name for it.
function saveFile(file, name) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // long enough for the browser to have read it
}

export default function DownloadRecordsScreen() {
  const { t } = useT();
  const { openBusiness } = useAuth();
  const online = useOnline();
  const today = businessDay(new Date(serverNow()), openBusiness.timezone);
  const [dates, setDates] = useState(() => firstDates(today));
  const [busy, setBusy] = useState(null); // the file being fetched
  const [message, setMessage] = useState(null);
  const [dateError, setDateError] = useState(null);

  // Fetches one file and saves it on the phone.
  async function download(kind) {
    setMessage(null);
    const problem = DATED_FILES.includes(kind) ? datesProblem(dates, today) : null;
    setDateError(problem && t(problem));
    if (problem) return;
    setBusy(kind);
    const result = await businessRequest(openBusiness.id, exportPath(kind, dates), { asFile: true });
    setBusy(null);
    if (result.kind !== 'ok') {
      const text = result.code === 'NO_DEVICE' ? t('register.banner') : teamFailure(result, t).form ?? t('errors.unexpected');
      return setMessage({ tone: 'danger', text });
    }
    saveFile(result.file, result.fileName ?? `${kind}.csv`);
    setMessage({ tone: 'success', text: t('records.done', { file: result.fileName ?? `${kind}.csv` }) });
  }

  const button = (kind) => (
    <Button key={kind} variant="secondary" full onClick={() => download(kind)} disabled={!online || busy !== null}>
      {busy === kind ? t('common.wait') : t(`records.${kind}`)}
    </Button>
  );
  const setDate = (name) => (e) => { setDates({ ...dates, [name]: e.target.value }); setDateError(null); };

  return (
    <Screen title={t('records.title')} back>
      <p className="text-body">{t('records.lead')}</p>
      {!online && <Banner tone="info">{t('errors.offline')}</Banner>}
      {message && <Banner tone={message.tone}>{message.text}</Banner>}
      <FormSection title={t('records.everything')}>{WHOLE_FILES.map(button)}</FormSection>
      <FormSection title={t('records.forDates')}>
        <Field label={t('records.from')} type="date" max={today} value={dates.from} onChange={setDate('from')} />
        <Field label={t('records.to')} type="date" max={today} value={dates.to} onChange={setDate('to')} error={dateError} />
        {DATED_FILES.map(button)}
      </FormSection>
    </Screen>
  );
}
