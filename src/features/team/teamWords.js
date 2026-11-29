// The rules behind the Team and Phones screens (FE4), as plain functions: what each person's status says,
// which actions they get, how a failed request reads, and how phones are listed. No React, no Dexie, so
// they're easy to test.

import { describeFailure } from '../../auth/formErrors.js';

const ORDER = { owner: 0, active: 1, invited: 2, declined: 3, removed: 4 };

// One member in the shape the screens use, from either the fresh `GET /api/team` answer (`member` objects)
// or the pulled `membership` rows kept on the phone (which have `id`, and no email or mustChangePassword).
export function toMember(row) {
  return {
    membershipId: row.membershipId ?? row.id,
    name: row.name,
    phone: row.phone,
    email: row.email ?? null,
    role: row.role,
    status: row.status,
    mustChangePassword: row.mustChangePassword ?? null,
  };
}

// The team to show: the fresh list when we have it, otherwise the pulled one; the owner first, then active
// members, invitations, declined and removed (api.md GET /api/team order), by name within each group.
export function teamList(pulledRows, fresh) {
  const rows = (fresh ?? pulledRows ?? []).map(toMember);
  const group = (m) => (m.role === 'owner' ? ORDER.owner : ORDER[m.status] ?? 9);
  return rows.sort((a, b) => group(a) - group(b) || a.name.localeCompare(b.name));
}

// The words under a person's name (a dictionary key, or null for an active member who has signed in).
export function memberStatusKey(member) {
  if (member.role === 'owner') return null; // the role line already says "Owner"
  if (member.status === 'invited') return 'team.status.invited';
  if (member.status === 'declined') return 'team.status.declined';
  if (member.status === 'removed') return 'team.status.removed';
  if (member.mustChangePassword === true) return 'team.status.notSignedIn';
  return null;
}

// What the owner can do for each person (AC7–AC11): nothing for the owner (one owner, never changed);
// change role, reset password or remove for an active member; change role or cancel for an invitation;
// send again for someone who declined or was removed (api.md: they're invited again).
export function memberActions(member) {
  if (member.role === 'owner') return [];
  if (member.status === 'active') return ['role', 'reset', 'remove'];
  if (member.status === 'invited') return ['role', 'cancel'];
  return ['sendAgain'];
}

// Codes that belong under one field of the Add staff form.
const FIELD_CODES = { ALREADY_MEMBER: 'phone', ALREADY_INVITED: 'phone', EMAIL_TAKEN: 'email' };
// Field messages worded for someone else (the shared ones say "your").
const STAFF_FIELD_KEYS = { name: 'team.error.name', phone: 'errors.field.phone', email: 'errors.field.email', role: 'team.error.role' };

// A failed team or phone request in words: { fields: { name|phone|email|role: text }, form: text|null }.
export function teamFailure(result, t, formFields = []) {
  const field = FIELD_CODES[result.code];
  if (field && formFields.includes(field)) return { fields: { [field]: t(`team.error.${result.code}`) }, form: null };
  if (field) return { fields: {}, form: t(`team.error.${result.code}`) };
  if (['RESET_NOT_ALLOWED', 'OWNER_CANNOT_CHANGE', 'MEMBER_REMOVED', 'DEVICE_ALREADY_REVOKED'].includes(result.code)) {
    return { fields: {}, form: t(`team.error.${result.code}`) };
  }
  if (result.code === 'VALIDATION_FAILED' && result.fields) {
    const fields = {};
    let form = null;
    for (const name of Object.keys(result.fields)) {
      if (formFields.includes(name) && STAFF_FIELD_KEYS[name]) fields[name] = t(STAFF_FIELD_KEYS[name]);
      else form = t('errors.field.generic');
    }
    return { fields, form };
  }
  return describeFailure(result, t, formFields);
}

// The initials shown in a person's round avatar (design.md §7.5): the first letters of the first and last
// words of their name, upper case ("Kofi Boateng" → "KB", "Ama" → "A").
export function initials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
}

// How many ACTIVE phones each member has (design.md §7.5 "phone count"), by membershipId. Phones belong to a
// person (userId); members are matched to their userId through the pulled membership rows (the fresh team
// answer has no userId). `phones`: pulled device rows or the fresh GET /api/devices answer.
export function phoneCounts(membershipRows, phones) {
  const perUser = new Map();
  for (const p of phones ?? []) {
    const userId = p.userId ?? p.person?.userId;
    if (userId && p.isActive !== false) perUser.set(userId, (perUser.get(userId) ?? 0) + 1);
  }
  const counts = new Map();
  for (const m of membershipRows ?? []) if (m.userId) counts.set(m.id, perUser.get(m.userId) ?? 0);
  return counts;
}

// One phone in the shape the screens use, from the fresh `GET /api/devices` answer (deviceId, person) or a
// pulled `device` row (id, userId; the person's name from the team).
export function toPhone(row, nameOf = () => null) {
  return {
    deviceId: row.deviceId ?? row.id,
    deviceCode: row.deviceCode,
    name: row.name,
    personName: row.person?.name ?? nameOf(row.userId),
    isActive: row.isActive !== false,
    lastSeenAt: row.lastSeenAt ?? null,
    lockedUntil: row.lockedUntil ?? null,
    revokedAt: row.revokedAt ?? null,
  };
}

// 'active', 'paused' (locked for 15 minutes after failed signature checks) or 'removed'.
export function phoneState(phone, now = Date.now()) {
  if (!phone.isActive) return 'removed';
  if (phone.lockedUntil && Date.parse(phone.lockedUntil) > now) return 'paused';
  return 'active';
}

// The phones list: active ones (this phone first, then by last seen) and, separately, removed ones.
export function splitPhones(phones, myDeviceId) {
  const seen = (p) => (p.lastSeenAt ? Date.parse(p.lastSeenAt) : 0);
  const active = phones.filter((p) => p.isActive).sort((a, b) => (b.deviceId === myDeviceId) - (a.deviceId === myDeviceId) || seen(b) - seen(a));
  const removed = phones.filter((p) => !p.isActive).sort((a, b) => Date.parse(b.revokedAt ?? 0) - Date.parse(a.revokedAt ?? 0));
  return { active, removed };
}
