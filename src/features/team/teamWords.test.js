// Tests for the Team and Phones rules (FE4): order and status words, which actions each person gets, how
// failures read, and how phones are listed (this phone first; removed ones apart; paused after failed checks).

import { describe, expect, it } from 'vitest';
import { initials, memberActions, memberStatusKey, phoneCounts, phoneState, splitPhones, teamFailure, teamList, toPhone } from './teamWords.js';

const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);

describe('the team list', () => {
  const rows = [
    { id: 'm4', name: 'Esi', role: 'associate', status: 'removed' },
    { id: 'm2', name: 'Kofi', role: 'manager', status: 'active' },
    { id: 'm1', name: 'Ama', role: 'owner', status: 'active' },
    { id: 'm3', name: 'Yaw', role: 'associate', status: 'invited' },
  ];
  it('puts the owner first, then active, invited, declined and removed (from pulled rows when offline)', () => {
    expect(teamList(rows, null).map((m) => m.membershipId)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });
  it('uses the fresh list from the server when there is one', () => {
    const fresh = [{ membershipId: 'm2', name: 'Kofi', role: 'manager', status: 'active', mustChangePassword: true }];
    expect(teamList(rows, fresh)).toEqual([{ membershipId: 'm2', name: 'Kofi', phone: undefined, email: null, role: 'manager', status: 'active', mustChangePassword: true }]);
  });
  it('says each status in words, and nothing extra for the owner or a member who has signed in', () => {
    expect(memberStatusKey({ role: 'owner', status: 'active' })).toBeNull();
    expect(memberStatusKey({ role: 'manager', status: 'active', mustChangePassword: false })).toBeNull();
    expect(memberStatusKey({ role: 'manager', status: 'active', mustChangePassword: true })).toBe('team.status.notSignedIn');
    expect(memberStatusKey({ role: 'associate', status: 'invited' })).toBe('team.status.invited');
    expect(memberStatusKey({ role: 'associate', status: 'declined' })).toBe('team.status.declined');
    expect(memberStatusKey({ role: 'associate', status: 'removed' })).toBe('team.status.removed');
  });
  it('offers nothing for the owner (AC11), and only what api.md allows for the others', () => {
    expect(memberActions({ role: 'owner', status: 'active' })).toEqual([]);
    expect(memberActions({ role: 'manager', status: 'active' })).toEqual(['role', 'reset', 'remove']);
    expect(memberActions({ role: 'associate', status: 'invited' })).toEqual(['role', 'cancel']);
    expect(memberActions({ role: 'associate', status: 'declined' })).toEqual(['sendAgain']);
    expect(memberActions({ role: 'associate', status: 'removed' })).toEqual(['sendAgain']);
  });
});

describe('failures in words', () => {
  it('puts "already in your team" and "email taken" under their fields', () => {
    expect(teamFailure({ kind: 'error', code: 'ALREADY_MEMBER' }, t, ['phone'])).toEqual({ fields: { phone: 'team.error.ALREADY_MEMBER' }, form: null });
    expect(teamFailure({ kind: 'error', code: 'EMAIL_TAKEN' }, t, ['email'])).toEqual({ fields: { email: 'team.error.EMAIL_TAKEN' }, form: null });
  });
  it('explains a reset that is not allowed, and the owner who cannot change', () => {
    expect(teamFailure({ kind: 'error', code: 'RESET_NOT_ALLOWED' }, t).form).toBe('team.error.RESET_NOT_ALLOWED');
    expect(teamFailure({ kind: 'error', code: 'OWNER_CANNOT_CHANGE' }, t).form).toBe('team.error.OWNER_CANNOT_CHANGE');
  });
  it('words field problems for someone else ("their name")', () => {
    expect(teamFailure({ kind: 'error', code: 'VALIDATION_FAILED', fields: { name: 'x' } }, t, ['name'])).toEqual({ fields: { name: 'team.error.name' }, form: null });
  });
});

describe('phones', () => {
  const now = Date.parse('2026-11-18T10:00:00.000Z');
  it('reads both the fresh answer and the pulled rows', () => {
    expect(toPhone({ deviceId: 'd1', deviceCode: 'K7M', name: "Ama's Tecno", person: { name: 'Ama' }, isActive: true })).toMatchObject({ deviceId: 'd1', personName: 'Ama' });
    expect(toPhone({ id: 'd2', deviceCode: 'Z9X', name: 'Laptop', userId: 'u1', isActive: true }, () => 'Kofi')).toMatchObject({ deviceId: 'd2', personName: 'Kofi' });
  });
  it('is paused only while lockedUntil is in the future; removed when not active', () => {
    expect(phoneState({ isActive: true, lockedUntil: '2026-11-18T10:10:00.000Z' }, now)).toBe('paused');
    expect(phoneState({ isActive: true, lockedUntil: '2026-11-18T09:50:00.000Z' }, now)).toBe('active');
    expect(phoneState({ isActive: false }, now)).toBe('removed');
  });
  it('lists this phone first, then by last seen, and removed phones apart', () => {
    const phones = [
      { deviceId: 'a', isActive: true, lastSeenAt: '2026-11-18T09:00:00.000Z' },
      { deviceId: 'mine', isActive: true, lastSeenAt: '2026-11-10T09:00:00.000Z' },
      { deviceId: 'b', isActive: true, lastSeenAt: '2026-11-18T09:30:00.000Z' },
      { deviceId: 'gone', isActive: false, revokedAt: '2026-11-15T09:00:00.000Z' },
    ];
    const { active, removed } = splitPhones(phones, 'mine');
    expect(active.map((p) => p.deviceId)).toEqual(['mine', 'b', 'a']);
    expect(removed.map((p) => p.deviceId)).toEqual(['gone']);
  });
});

describe('avatars and phone counts (design.md §7.5)', () => {
  it('takes the first letters of the first and last names', () => {
    expect(initials('Kofi Boateng')).toBe('KB');
    expect(initials('ama')).toBe('A');
    expect(initials('  Akosua  Serwaa  Mensah ')).toBe('AM');
    expect(initials('')).toBe('?');
  });
  it('counts each member\'s active phones through their userId', () => {
    const memberships = [{ id: 'm1', userId: 'u1' }, { id: 'm2', userId: 'u2' }, { id: 'm3', userId: null }];
    const phones = [{ userId: 'u1', isActive: true }, { userId: 'u1', isActive: true }, { userId: 'u1', isActive: false }, { person: { userId: 'u2' }, isActive: true }];
    const counts = phoneCounts(memberships, phones);
    expect(counts.get('m1')).toBe(2);
    expect(counts.get('m2')).toBe(1);
    expect(counts.has('m3')).toBe(false);
  });
});
