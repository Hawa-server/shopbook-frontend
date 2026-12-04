// The wordmark (docs/design.md §1): the app's name in lowercase with a gold full stop, "tabova."
// The name still comes only from t('app.name'). The lowercase is done by CSS, so screen readers
// read the name as written ("Tabova"); the full stop is decoration (part of the logo) and hidden from them.

import { useT } from '../i18n/t.js';

// Renders the wordmark as an <h1> on Welcome, or as a <p> elsewhere (the splash), at the large money size.
export default function Wordmark({ as: Tag = 'p' }) {
  const { t } = useT();
  return (
    <Tag className="m-0 text-money-lg font-extrabold">
      <span className="lowercase">{t('app.name')}</span>
      <span aria-hidden="true" className="text-gold">
        .
      </span>
    </Tag>
  );
}
