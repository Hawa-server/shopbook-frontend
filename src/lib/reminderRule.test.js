// Tests the app's reminder rule against the SHARED fixtures in docs/api.md (the same cases the server tests),
// read from the file itself, with the reminders in the given order and reversed (the order must not matter).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { daysBetween, remindToday, reminderStatus } from './reminderRule.js';

const apiMd = readFileSync(new URL('../../docs/api.md', import.meta.url), 'utf8');
const block = apiMd.split('<!-- reminder-rule-fixtures:start -->')[1]?.split('<!-- reminder-rule-fixtures:end -->')[0] ?? '';
const fixtures = JSON.parse(block.replace(/^[\s\S]*?```json/, '').replace(/```[\s\S]*$/, ''));

describe('reminder rule: api.md shared fixtures', () => {
  it('finds the fixtures in api.md', () => expect(fixtures.cases.length).toBeGreaterThanOrEqual(14));
  for (const c of fixtures.cases) {
    for (const [order, flip] of [['as given', (x) => x], ['reversed', (x) => [...x].reverse()]]) {
      it(`${c.name} (${order})`, () => expect(reminderStatus(c.customer, flip(c.reminders), c.now, c.timeZone)).toEqual(c.expect));
    }
  }
});

describe('the Remind today list', () => {
  it('counts midnights between business dates', () => {
    expect(daysBetween('2026-11-11', '2026-11-18')).toBe(7);
    expect(daysBetween('2026-10-31', '2026-11-01')).toBe(1);
  });
  it('lists only due customers, oldest debt first, then by name, and never hidden ones', () => {
    const now = '2026-11-18T10:00:00.000Z';
    const owes = (name, since, extra = {}) => ({ id: name, name, balanceMinor: 1000, oldestUnpaidAt: since, remindersPausedUntil: null, ...extra });
    const list = remindToday(
      [owes('Yaw', '2026-11-04T09:00:00.000Z'), owes('Esi', '2026-10-09T00:00:00.000Z'), owes('Ama', '2026-11-04T09:00:00.000Z'), owes('Kofi', '2026-11-15T09:00:00.000Z'), owes('Hidden', '2026-10-01T09:00:00.000Z', { isHidden: true }), owes('Akos', '2026-10-01T09:00:00.000Z')],
      (id) => (id === 'Akos' ? ['2026-11-17T09:00:00.000Z'] : []),
      now, 'Africa/Accra',
    );
    expect(list.map((r) => r.customer.name)).toEqual(['Esi', 'Ama', 'Yaw']);
  });
});
