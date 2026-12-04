// The temporary-password rule (owner's decision, 17 Nov 2026; api.md "don't store it on the phone"):
// 1. adding staff or resetting a password writes NOTHING to the phone's databases (so the password can't be
//    in Dexie, the outbox or the shared app database);
// 2. the screens show it as plain text, never in an input or a password field (so the browser can't offer
//    to save it), and never put it in saved places (localStorage, sessionStorage, the app database, or the
//    browser history's navigation state).

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getBusinessDb } from '../../db/businessDb.js';
import { appDb } from '../../db/appDb.js';
import { addStaff, resetStaffPassword } from './teamApi.js';

const PASSWORD = 'k7m4p-q2xnr';

// Every value stored in a Dexie database, as one string, to search for the password.
async function everything(db) {
  await db.open();
  const all = await Promise.all(db.tables.map((table) => table.toArray()));
  return JSON.stringify(all);
}

describe('a temporary password is never stored', () => {
  it('adding staff and resetting a password write nothing to the phone', async () => {
    const businessId = crypto.randomUUID();
    const db = getBusinessDb(businessId);
    const fake = async (id, path, options) => ({
      kind: 'ok',
      status: options?.method === 'POST' ? 201 : 200,
      data: { member: { membershipId: 'm1', name: 'Kofi', status: 'active' }, temporaryPassword: PASSWORD, emailSent: null },
    });
    const added = await addStaff(businessId, { name: ' Kofi ', phone: '024 111 2233', role: 'manager', email: '' }, fake);
    const reset = await resetStaffPassword(businessId, 'm1', fake);
    expect(added.data.temporaryPassword).toBe(PASSWORD); // handed to the screen only
    expect(reset.data.temporaryPassword).toBe(PASSWORD);
    expect(await everything(db)).not.toContain(PASSWORD);
    expect(await everything(appDb)).not.toContain(PASSWORD);
    expect(await db.outbox.count()).toBe(0);
  });

  it('the screens show it as text only and never save it anywhere', () => {
    // The code without its comments (comments explain these very rules, so they name the forbidden places).
    const code = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '');
    const files = ['TemporaryPasswordSheet.jsx', 'AddStaffScreen.jsx', 'TeamScreen.jsx'].map(code);
    const [sheet, add, team] = files;
    expect(sheet).not.toMatch(/<input|<textarea|type="password"|contentEditable/);
    expect(sheet).toMatch(/\{password\}/); // shown as text
    for (const code of files) {
      expect(code).not.toMatch(/localStorage|sessionStorage|setAppValue|setMeta|\.put\(|\.add\(/);
    }
    // Navigation state is saved by the browser: only a "done" message key and the name ever go there.
    for (const code of [add, team]) {
      for (const match of code.matchAll(/state:\s*\{([^}]*)\}/g)) expect(match[1]).not.toMatch(/password|temporary/i);
    }
  });
});
