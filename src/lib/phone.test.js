// Tests for showing E.164 phone numbers in local form, with Ghana's facts from api.md.
import { describe, expect, it } from 'vitest';
import { formatPhoneLocal, typedToE164, whatsAppNumber } from './phone.js';

const GH = { code: 'GH', dialCode: '233', trunkPrefix: '0', nationalNumberLengths: [9] };

describe('formatPhoneLocal', () => {
  it('shows a Ghana number as 024 123 4567', () => {
    expect(formatPhoneLocal('+233241234567', GH)).toBe('024 123 4567');
  });
  it('shows a number from another country exactly as received', () => {
    expect(formatPhoneLocal('+447700900123', GH)).toBe('+447700900123');
  });
  it('shows a number of an unexpected length exactly as received', () => {
    expect(formatPhoneLocal('+23324123456', GH)).toBe('+23324123456');
  });
  it('copes with a missing number or country', () => {
    expect(formatPhoneLocal(null, GH)).toBe('');
    expect(formatPhoneLocal('+233241234567', undefined)).toBe('+233241234567');
  });
});

describe('whatsAppNumber', () => {
  it('drops the plus sign', () => expect(whatsAppNumber('+233241234567')).toBe('233241234567'));
});

describe('typedToE164 (a number typed to send a receipt to)', () => {
  const ghana = { dialCode: '233', trunkPrefix: '0', nationalNumberLengths: [9] };
  it('reads local and international forms', () => {
    expect(typedToE164('024 555 1234', ghana)).toBe('+233245551234');
    expect(typedToE164('+233 24 555 1234', ghana)).toBe('+233245551234');
    expect(typedToE164('233245551234', ghana)).toBe('+233245551234');
  });
  it('refuses numbers of the wrong length, another country, or nothing', () => {
    expect(typedToE164('024 555 123', ghana)).toBeNull();
    expect(typedToE164('+44 7700 900123', ghana)).toBeNull();
    expect(typedToE164('', ghana)).toBeNull();
  });
});
