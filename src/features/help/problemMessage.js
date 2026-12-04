// The message "Report a problem" opens in WhatsApp (FE13 part A, Epic 0 AC41), as a plain function, tested in
// problemMessage.test.js. It's built ONLY from the fields named here: the app's and server's versions, this
// phone's code, how many records are waiting, the last error's code and reference, and the Android and Chrome
// versions. Never a person's or customer's name, an amount, a phone number or a password.

export function problemMessage(t, { appVersion, serverVersion, deviceCode, unsent, error, system }) {
  return [
    t('help.message.start', { app: t('app.name') }),
    '',
    t('help.message.app', { version: appVersion }),
    t('help.message.server', { version: serverVersion ?? '—' }),
    t('help.message.phone', { code: deviceCode ?? '—' }),
    t('help.message.unsent', { n: unsent }),
    t('help.message.error', { error: error ? [error.code, error.requestId].filter(Boolean).join(' · ') : '—' }),
    t('help.message.system', { system }),
  ].join('\n');
}

// "Android 14, Chrome 143". Chrome hides the real Android version in its usual text (it always says Android
// 10), so the real one is asked for first; other browsers fall back to that text.
export async function systemVersions(nav = navigator) {
  const ua = nav.userAgent ?? '';
  let android = /Android ([\d.]+)/.exec(ua)?.[1] ?? null;
  const chrome = /Chrome\/(\d+)/.exec(ua)?.[1] ?? null;
  try {
    const data = nav.userAgentData;
    if (data?.platform === 'Android') android = (await data.getHighEntropyValues(['platformVersion'])).platformVersion || android;
  } catch {
    // keep what the usual text says
  }
  return [android && `Android ${android}`, chrome && `Chrome ${chrome}`].filter(Boolean).join(', ') || '—';
}
