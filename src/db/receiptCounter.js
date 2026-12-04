// This phone's receipt numbers for one business (api.md: `<deviceCode>-<counter>`, e.g. K7M-0042), shared by
// sales, corrections and repayments: one counter per business on this phone, only ever going up, never
// reused (even if the record is later refused).
//
// MUST be called INSIDE the same Dexie transaction that saves the record (with the `meta` table in it), so
// two records saved at the same moment can never get the same number, and a record that fails to save
// doesn't use one up.
import { getMeta, setMeta } from './businessDb.js';

// The phone has no code for this business yet (not registered), so it can't make receipt numbers.
export class NotRegisteredError extends Error {}

// A receipt number: the phone's code and the counter, at least 4 digits (K7M-0001, K7M-0002…).
export const formatReceiptNumber = (deviceCode, counter) => `${deviceCode}-${String(counter).padStart(4, '0')}`;

// Takes the next receipt number (inside a transaction). Returns { receiptNumber, deviceId }.
export async function takeReceiptNumber(db) {
  const device = await getMeta(db, 'device');
  if (!device?.deviceCode) throw new NotRegisteredError('This phone has no code for this business yet');
  const counter = ((await getMeta(db, 'receiptCounter')) ?? 0) + 1;
  await setMeta(db, 'receiptCounter', counter);
  return { receiptNumber: formatReceiptNumber(device.deviceCode, counter), deviceId: device.deviceId };
}
