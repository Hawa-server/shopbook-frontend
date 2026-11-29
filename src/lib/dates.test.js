// Tests for showing times and days in the business's time zone.
import { describe, expect, it } from 'vitest';
import { businessDay, daysSince, formatDay, formatTime, shiftDay } from './dates.js';

describe('dates', () => {
  it('shows the time in the business time zone, as "2:15 pm"', () => {
    expect(formatTime('2026-11-03T14:15:00.000Z', 'Africa/Accra')).toBe('2:15 pm');
    expect(formatTime('2026-11-03T09:05:00.000Z', 'Africa/Accra')).toBe('9:05 am');
    expect(formatTime('2026-11-03T14:15:00.000Z', 'Africa/Nairobi')).toBe('5:15 pm');
  });
  it('shows the day as "Tue 3 Nov"', () => {
    expect(formatDay('2026-11-03T14:15:00.000Z', 'Africa/Accra')).toBe('Tue 3 Nov');
  });
  it('copes with nothing or nonsense', () => {
    expect(formatTime(null, 'Africa/Accra')).toBe('');
    expect(formatTime('not a date', 'Africa/Accra')).toBe('');
  });
  it('counts whole days', () => {
    expect(daysSince('2026-11-01T00:00:00Z', Date.parse('2026-11-03T12:00:00Z'))).toBe(2);
  });
});

describe('formatDay in another language', () => {
  it('uses the given day and month names, for the shop\'s day', () => {
    const tw = { days: ['Kwasiada', 'Dwoada', 'Benada', 'Wukuada', 'Yawoada', 'Fiada', 'Memeneda'], months: ['Ɔpɛpɔn', 'Ɔgyefoɔ', 'Ɔbɛnem', 'Oforisuo', 'Kotonimma', 'Ayɛwohomumu', 'Kutawonsa', 'Ɔsanaa', 'Ɛbɔ', 'Ahinime', 'Obubuo', 'Ɔpɛnimma'] };
    expect(formatDay('2026-11-03T14:15:00.000Z', 'Africa/Accra', tw)).toBe('Benada 3 Obubuo');
    // 23:30 in Accra on the 2nd is already the 3rd in Lagos (UTC+1): the shop's time zone decides the day.
    expect(formatDay('2026-11-02T23:30:00.000Z', 'Africa/Lagos', tw)).toBe('Benada 3 Obubuo');
  });
});

describe('business days', () => {
  it('gives the shop\'s day in its own time zone', () => {
    expect(businessDay('2026-11-02T23:30:00.000Z', 'Africa/Accra')).toBe('2026-11-02');
    expect(businessDay('2026-11-02T23:30:00.000Z', 'Africa/Lagos')).toBe('2026-11-03');
  });
  it('moves a day back or forward, across months', () => {
    expect(shiftDay('2026-11-01', -1)).toBe('2026-10-31');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
  });
});
