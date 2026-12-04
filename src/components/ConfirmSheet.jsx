// The confirmation for a permanent record (app plan, Accessibility: "Confirmations for anything permanent").
// A bottom sheet that says in words exactly what will be saved, reminds that it can't be changed afterwards,
// and has Cancel and the main button. The main button is disabled while saving, so one tap saves once.
import { useState } from 'react';
import { useT } from '../i18n/t.js';
import Sheet from './Sheet.jsx';
import Button from './Button.jsx';
import Banner from './Banner.jsx';

// `cancelLabel`: the word on the way back (default "Cancel"; the sale's confirmation says "Back").
export default function ConfirmSheet({ title, confirmLabel, cancelLabel, note, warning, onConfirm, onClose, children }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);

  // Runs the save once; the caller closes the sheet (or shows an error) when it's done.
  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      title={title}
      onClose={busy ? () => {} : onClose}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button onClick={confirm} disabled={busy}>
            {busy ? t('common.wait') : confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {warning && <Banner tone="danger">{warning}</Banner>}
        {children}
        {note && <p className="text-secondary text-muted">{note}</p>}
      </div>
    </Sheet>
  );
}
