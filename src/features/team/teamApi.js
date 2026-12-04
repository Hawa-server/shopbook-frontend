// The owner's team and phone requests (api.md "Team" and "Phones (devices)"). These are server endpoints,
// not sync operations, so they need the internet; each is signed with this phone's key through the shared
// helper (api/business.js). Nothing here writes to the phone's database: the stored team and phone lists
// change only through the normal pull, which the screens start after every change.
//
// A temporary password in an answer is handed straight back to the screen and NEVER stored anywhere
// (api.md: "don't store it on the phone"); see TemporaryPasswordSheet.jsx.

import { businessRequest } from '../../api/business.js';

// `request` is the signed business request (a fake in tests). Each returns the helper's result object.
export const getTeam = (businessId, request = businessRequest) => request(businessId, '/api/team');

// Adds a staff member (or invites someone who already has an account; also "Send again" for a person who
// declined or was removed). `staff`: { name, phone, role, email }. An empty email is left out.
export function addStaff(businessId, { name, phone, role, email }, request = businessRequest) {
  const body = { name: name.trim(), phone: phone.trim(), role };
  if (email && email.trim()) body.email = email.trim();
  return request(businessId, '/api/team', { method: 'POST', body });
}

export const changeRole = (businessId, membershipId, role, request = businessRequest) =>
  request(businessId, `/api/team/${encodeURIComponent(membershipId)}`, { method: 'PATCH', body: { role } });

export const resetStaffPassword = (businessId, membershipId, request = businessRequest) =>
  request(businessId, `/api/team/${encodeURIComponent(membershipId)}/reset-password`, { method: 'POST' });

// Removes a member (or cancels a pending invitation).
export const removeMember = (businessId, membershipId, request = businessRequest) =>
  request(businessId, `/api/team/${encodeURIComponent(membershipId)}`, { method: 'DELETE' });

export const getDevices = (businessId, request = businessRequest) => request(businessId, '/api/devices');

// Removes (revokes) a phone: its next request is refused and it clears this business's records.
export const revokeDevice = (businessId, deviceId, request = businessRequest) =>
  request(businessId, `/api/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
