// Saving a day close (FE11 part B; api.md dayClose.create). Owner and manager. Works offline.
//
// A close is a PERMANENT record: there's no function anywhere to change or delete one. A wrong close is fixed
// by closing the same day AGAIN: the new close names the one in effect that this phone shows
// (`replacesDayCloseId`) and why. The server numbers the closes of a day (1, 2, 3…) and keeps them all; if
// two phones close the same day offline, both are kept and the later one is flagged "closedTwice".
// The close and its outbox operation are saved in ONE Dexie transaction.

import { getBusinessDb, getMeta } from '../../db/businessDb.js';
import { saveWithOperations } from '../../sync/outbox.js';
import { SYNC_STATE } from '../../sync/records.js';

// `lines`: from closeRules.payloadLines; `replaces`: the close in effect when closing again (or null).
// Returns the new close's id.
export async function saveDayClose(businessId, { businessDate, startingCashMinor, lines, notes, replaces = null, replaceReason = null, locationId, userId }) {
  const db = getBusinessDb(businessId);
  const dayCloseId = crypto.randomUUID();
  const recordedAt = new Date().toISOString();
  const payload = {
    dayCloseId, locationId, businessDate, startingCashMinor: startingCashMinor ?? null, lines,
    notes: notes?.trim() || null, replacesDayCloseId: replaces?.id ?? null, replaceReason: replaces ? replaceReason.trim() : null, recordedAt,
  };
  const device = await getMeta(db, 'device');
  await saveWithOperations(db, [{ type: 'dayClose.create', payload, ref: { table: 'dayCloses', id: dayCloseId } }], {
    tables: ['dayCloses'],
    write: () => db.dayCloses.add({
      id: dayCloseId, locationId, deviceId: device?.deviceId ?? null, businessDate, closeNumber: null,
      replacesDayCloseId: payload.replacesDayCloseId, replaceReason: payload.replaceReason, startingCashMinor: payload.startingCashMinor,
      notes: payload.notes, flags: null, closedBy: userId, recordedAt, receivedAt: null, syncState: SYNC_STATE.PENDING,
      lines: lines.map((l) => ({ ...l, differenceMinor: l.countedMinor - l.expectedMinor, differenceReason: l.differenceReason ?? null, differenceNote: l.differenceNote ?? null })),
    }),
  });
  return dayCloseId;
}
