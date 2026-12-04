// Reading the team and phone lists for the owner's screens (FE4).
//
// Offline first: the lists always show the `membership` and `device` rows the owner's phone already pulled
// (so they open with no internet). When online, the screen also asks the server for the fresh lists
// (GET /api/team, GET /api/devices), which add what the pulled rows don't carry or don't keep fresh
// ("Hasn't signed in yet", emails, last seen). The fresh answers are kept in memory for the screen only,
// never stored: what the phone stores changes only through the pull.

import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getBusinessDb, getMeta } from '../../db/businessDb.js';
import { getDevices, getTeam } from './teamApi.js';

// Loads one fresh list while online; `reload()` asks again (after a change). Returns
// { fresh: array | null, loading, reload }.
function useFresh(businessId, online, load, pick) {
  const [fresh, setFresh] = useState(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!businessId || !online) return;
    setLoading(true);
    const result = await load(businessId);
    setLoading(false);
    if (result.kind === 'ok') setFresh(pick(result.data));
  }, [businessId, online, load, pick]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { fresh, loading, reload };
}

const pickMembers = (data) => data?.members ?? [];
const pickDevices = (data) => data?.devices ?? [];

// The team: pulled membership rows, plus the fresh list when online, and the pulled phones (to count each
// person's phones).
export function useTeam(businessId, online) {
  const pulled = useLiveQuery(async () => (businessId ? getBusinessDb(businessId).memberships.toArray() : []), [businessId]);
  const devices = useLiveQuery(async () => (businessId ? getBusinessDb(businessId).devices.toArray() : []), [businessId]);
  const { fresh, loading, reload } = useFresh(businessId, online, getTeam, pickMembers);
  return { pulled, devices, fresh, loading, reload };
}

// The phones: pulled device rows, names of people (from the team), this phone's own id, plus the fresh list.
export function usePhones(businessId, online) {
  const local = useLiveQuery(async () => {
    if (!businessId) return null;
    const db = getBusinessDb(businessId);
    const [devices, team, members, me] = await Promise.all([db.devices.toArray(), db.teamMembers.toArray(), db.memberships.toArray(), getMeta(db, 'device')]);
    const names = new Map([...members.filter((m) => m.userId).map((m) => [m.userId, m.name]), ...team.map((m) => [m.userId, m.name])]);
    return { devices, names, myDeviceId: me?.deviceId ?? null };
  }, [businessId]);
  const { fresh, loading, reload } = useFresh(businessId, online, getDevices, pickDevices);
  return { local, fresh, loading, reload };
}
