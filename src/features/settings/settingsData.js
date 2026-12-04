// Reading and saving the business's settings (FE13 part A; api.md settings.update), offline: the server's
// settings row with this phone's unsent changes laid on top, and the version the server last gave (the
// `baseVersion` an edit starts from). Saving puts one settings.update in the outbox; the screens show it at
// once (they all read the settings with unsent changes on top) and every other phone after its next sync.
import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb } from '../../db/businessDb.js';
import { saveWithOperations } from '../../sync/outbox.js';
import { settingsWithPendingChanges } from '../../sync/records.js';

export function useBusinessSettings(businessId) {
  return useLiveQuery(async () => {
    if (!businessId) return null;
    const db = getBusinessDb(businessId);
    const [row, outbox] = await Promise.all([db.settings.get('business'), db.outbox.orderBy('seq').toArray()]);
    return {
      settings: settingsWithPendingChanges(row, outbox),
      version: row?.version ?? null,
      unsent: outbox.some((op) => op.type === 'settings.update'),
    };
  }, [businessId]);
}

// Saves the owner's changes (only what changed) with the version the phone had. Nothing when nothing changed.
export async function saveSettings(businessId, { baseVersion, changes }) {
  if (Object.keys(changes).length === 0) return;
  await saveWithOperations(getBusinessDb(businessId), [{ type: 'settings.update', payload: { baseVersion, changes } }]);
}
