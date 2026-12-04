// Whether the phone has a network right now (the browser's own signal), for screens whose actions need the
// server (team and phones): their buttons are greyed out with "Needs internet" while offline. It can't
// promise the server answers; a failed request still shows its own message.
import { useEffect, useState } from 'react';

export function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}
