import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { loadJson, saveJson } from '../services/persistence';
import { syncSharedRosterWithServer } from '../services/sharedRosterService';
import {
  mergeSharedGuests,
  type GuestMember,
  type SyncableGuest,
} from '../utils/rosterMerge';

export type { GuestMember };

export interface Guest extends SyncableGuest {
  id: string;
  name: string;
  partySize: number;
  bootSize: string;
  height: string;
  weight: string;
  members?: GuestMember[];
  medicalNotes: string;
  phone: string;
  bookingRef: string;
  checkedIn: boolean;
  assignedGuide?: string;
  updatedAt?: number;
  deleted?: boolean;
}

export type NewGuestInput = Omit<
  Guest,
  | 'id'
  | 'partySize'
  | 'phone'
  | 'bookingRef'
  | 'checkedIn'
  | 'assignedGuide'
  | 'updatedAt'
  | 'deleted'
  | 'members'
> & {
  partySize?: number;
  phone?: string;
  bookingRef?: string;
  checkedIn?: boolean;
  assignedGuide?: string;
  members?: GuestMember[];
};

export interface SharedRosterOptions {
  sharedKey?: string | null;
  sharedEnabled?: boolean;
  guideInitials?: string;
}

export type SharedSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'unsupported';

// Shared in-memory cache & pub/sub keyed strictly by storageKey (`roster:v5:${tourKey}`).
// Ensures multiple mounted screens (e.g. TourOverviewScreen + RosterScreen) stay in sync
// and prevents stale state from one tourKey ever bleeding into another tourKey.
const memoryCache = new Map<string, Guest[]>();
const keySubscribers = new Map<string, Set<(guests: Guest[]) => void>>();

function publishKeyUpdate(storageKey: string, nextGuests: Guest[]): void {
  memoryCache.set(storageKey, nextGuests);
  const subs = keySubscribers.get(storageKey);
  if (subs) {
    for (const listener of subs) {
      listener(nextGuests);
    }
  }
}

function subscribeToKey(
  storageKey: string,
  listener: (guests: Guest[]) => void
): () => void {
  let set = keySubscribers.get(storageKey);
  if (!set) {
    set = new Set();
    keySubscribers.set(storageKey, set);
  }
  set.add(listener);
  return () => {
    const cur = keySubscribers.get(storageKey);
    if (!cur) return;
    cur.delete(listener);
    if (cur.size === 0) {
      keySubscribers.delete(storageKey);
    }
  };
}

function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isGuest(value: unknown): value is Partial<Guest> & { id: string; name: string } {
  if (!value || typeof value !== 'object') return false;
  const guest = value as Partial<Guest>;
  return typeof guest.id === 'string' && typeof guest.name === 'string';
}

function normalizePartySize(size: number | undefined): number {
  if (typeof size !== 'number' || !Number.isFinite(size)) return 1;
  return Math.max(1, Math.round(size));
}

function normalizeMember(raw: unknown): GuestMember {
  const m = raw && typeof raw === 'object' ? (raw as Partial<GuestMember>) : {};
  return {
    ...(typeof m.label === 'string' && m.label ? { label: m.label } : {}),
    bootSize: typeof m.bootSize === 'string' ? m.bootSize : '',
    height: typeof m.height === 'string' ? m.height : '',
    weight: typeof m.weight === 'string' ? m.weight : '',
    ...(typeof m.skiLength === 'string' && m.skiLength ? { skiLength: m.skiLength } : {}),
    ...(typeof m.poleLength === 'string' && m.poleLength ? { poleLength: m.poleLength } : {}),
  };
}

/**
 * Returns an array of length `partySize` representing each person's size slot
 * inside a booking, seeding Person 1 from top-level bootSize/height/weight
 * when older bookings don't yet have a `members` array.
 */
export function getGuestMembers(
  guest: Pick<
    Guest,
    'partySize' | 'bootSize' | 'height' | 'weight' | 'skiLength' | 'poleLength' | 'members'
  >
): GuestMember[] {
  const count = normalizePartySize(guest.partySize);
  const existing = Array.isArray(guest.members) ? guest.members : [];
  const out: GuestMember[] = [];
  for (let i = 0; i < count; i++) {
    const raw = existing[i];
    if (raw) {
      out.push(normalizeMember(raw));
    } else if (i === 0) {
      out.push({
        bootSize: guest.bootSize || '',
        height: guest.height || '',
        weight: guest.weight || '',
        ...(guest.skiLength ? { skiLength: guest.skiLength } : {}),
        ...(guest.poleLength ? { poleLength: guest.poleLength } : {}),
      });
    } else {
      out.push({ bootSize: '', height: '', weight: '' });
    }
  }
  return out;
}

function normalizeStoredGuest(g: Partial<Guest> & { id: string; name: string }): Guest {
  const partySize = normalizePartySize(g.partySize);
  const members =
    Array.isArray(g.members) && g.members.length > 0
      ? g.members.slice(0, partySize).map(normalizeMember)
      : undefined;
  return {
    id: g.id,
    name: g.name,
    partySize,
    bootSize: g.bootSize || '',
    height: g.height || '',
    weight: g.weight || '',
    ...(g.skiLength ? { skiLength: g.skiLength } : {}),
    ...(g.poleLength ? { poleLength: g.poleLength } : {}),
    ...(members ? { members } : {}),
    medicalNotes: g.medicalNotes || '',
    phone: g.phone || '',
    bookingRef: g.bookingRef || '',
    checkedIn: Boolean(g.checkedIn),
    assignedGuide: g.assignedGuide || '',
    updatedAt: typeof g.updatedAt === 'number' && Number.isFinite(g.updatedAt) ? g.updatedAt : 0,
    deleted: Boolean(g.deleted),
  };
}

export function useRoster(
  tourKey: string = 'default',
  sharedOptions?: SharedRosterOptions
): {
  guests: Guest[];
  totalGuestsCount: number;
  checkedInCount: number;
  ready: boolean;
  syncStatus: SharedSyncStatus;
  lastSyncedAt: Date | null;
  lastSyncedBy: string | null;
  syncNow: () => Promise<void>;
  addGuest: (guest: NewGuestInput) => void;
  importGuests: (newGuests: NewGuestInput[], options?: { removeIds?: string[] }) => number;
  updateGuest: (id: string, patch: Partial<Omit<Guest, 'id'>>) => void;
  updateGuestMember: (id: string, memberIdx: number, patch: Partial<GuestMember>) => void;
  toggleCheckedIn: (id: string) => void;
  removeGuest: (id: string) => void;
  clearRoster: () => void;
} {
  const storageKey = `roster:v5:${tourKey}`;

  const [loadedState, setLoadedState] = useState<{ key: string; guests: Guest[] }>(() => {
    const cached = memoryCache.get(storageKey);
    return cached ? { key: storageKey, guests: cached } : { key: '', guests: [] };
  });
  const [syncStatus, setSyncStatus] = useState<SharedSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [lastSyncedBy, setLastSyncedBy] = useState<string | null>(null);

  const sharedKey = sharedOptions?.sharedKey ?? null;
  const sharedEnabled = Boolean(sharedOptions?.sharedEnabled && sharedKey);
  const guideInitials = (sharedOptions?.guideInitials || '').trim().toUpperCase();

  // Derive readiness and guests synchronously for the CURRENT storageKey so stale
  // guests from a previous date/tour can NEVER render or save into a new tourKey.
  const ready = loadedState.key === storageKey;
  const rawGuests = useMemo(
    () => (ready ? loadedState.guests : memoryCache.get(storageKey) ?? []),
    [ready, loadedState.guests, storageKey]
  );

  const activeStorageKeyRef = useRef<string>(storageKey);
  activeStorageKeyRef.current = storageKey;
  const activeSharedKeyRef = useRef<string | null>(sharedKey);
  activeSharedKeyRef.current = sharedKey;

  const localMutationSeqRef = useRef(0);
  const syncInFlightByKeyRef = useRef<Set<string>>(new Set());
  const pendingResyncByKeyRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    setSyncStatus('idle');
    setLastSyncedAt(null);
    setLastSyncedBy(null);

    const unsubscribe = subscribeToKey(storageKey, (nextGuests) => {
      if (active) {
        setLoadedState({ key: storageKey, guests: nextGuests });
      }
    });

    const cached = memoryCache.get(storageKey);
    if (cached !== undefined) {
      setLoadedState({ key: storageKey, guests: cached });
    } else {
      void loadJson<unknown>(storageKey).then((stored) => {
        // If a local mutation already populated memoryCache while loadJson was in flight, keep it
        const existingInMem = memoryCache.get(storageKey);
        const resolved =
          existingInMem !== undefined
            ? existingInMem
            : Array.isArray(stored)
              ? stored.filter(isGuest).map(normalizeStoredGuest)
              : [];
        memoryCache.set(storageKey, resolved);
        if (active) {
          setLoadedState({ key: storageKey, guests: resolved });
        }
      });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [storageKey]);

  const runSharedSync = useCallback(
    async (targetStorageKey: string, targetSharedKey: string) => {
      if (!memoryCache.has(targetStorageKey)) return;
      if (syncInFlightByKeyRef.current.has(targetStorageKey)) {
        pendingResyncByKeyRef.current.add(targetStorageKey);
        return;
      }

      syncInFlightByKeyRef.current.add(targetStorageKey);
      const snapshot = memoryCache.get(targetStorageKey) ?? [];
      if (activeStorageKeyRef.current === targetStorageKey) {
        setSyncStatus('syncing');
      }

      try {
        const result = await syncSharedRosterWithServer({
          sharedKey: targetSharedKey,
          guests: snapshot,
          guideInitials,
        });

        if (!result.supported) {
          if (activeStorageKeyRef.current === targetStorageKey) {
            setSyncStatus('unsupported');
          }
          return;
        }

        const normalizedRemote = result.guests.filter(isGuest).map(normalizeStoredGuest);
        const latestLocal = memoryCache.get(targetStorageKey) ?? snapshot;
        const merged = mergeSharedGuests(latestLocal, normalizedRemote).map(normalizeStoredGuest);

        publishKeyUpdate(targetStorageKey, merged);
        void saveJson(targetStorageKey, merged);

        if (
          activeStorageKeyRef.current === targetStorageKey &&
          activeSharedKeyRef.current === targetSharedKey
        ) {
          setSyncStatus('synced');
          setLastSyncedAt(result.updatedAt ? new Date(result.updatedAt) : new Date());
          setLastSyncedBy(result.updatedBy || null);
        }
      } catch {
        if (activeStorageKeyRef.current === targetStorageKey) {
          setSyncStatus('offline');
        }
      } finally {
        syncInFlightByKeyRef.current.delete(targetStorageKey);
        if (pendingResyncByKeyRef.current.has(targetStorageKey)) {
          pendingResyncByKeyRef.current.delete(targetStorageKey);
          if (
            activeStorageKeyRef.current === targetStorageKey &&
            activeSharedKeyRef.current === targetSharedKey
          ) {
            void runSharedSync(targetStorageKey, targetSharedKey);
          }
        }
      }
    },
    [guideInitials]
  );

  const syncNow = useCallback(async () => {
    if (!sharedEnabled || !sharedKey || !ready) return;
    await runSharedSync(storageKey, sharedKey);
  }, [sharedEnabled, sharedKey, ready, storageKey, runSharedSync]);

  // Initial sync + 20s background refresh while screen is open and shared mode is active
  useEffect(() => {
    if (!sharedEnabled || !sharedKey || !ready) return;
    const targetStorageKey = storageKey;
    const targetSharedKey = sharedKey;
    void runSharedSync(targetStorageKey, targetSharedKey);
    const timer = setInterval(() => {
      void runSharedSync(targetStorageKey, targetSharedKey);
    }, 20000);
    return () => clearInterval(timer);
  }, [sharedEnabled, sharedKey, ready, storageKey, runSharedSync]);

  // Debounced sync pinned to the exact (storageKey, sharedKey) that was mutated
  const schedulePushForKey = useCallback(
    (targetStorageKey: string, targetSharedKey: string | null, isShared: boolean) => {
      if (!isShared || !targetSharedKey) return;
      const seq = ++localMutationSeqRef.current;
      setTimeout(() => {
        if (localMutationSeqRef.current === seq) {
          void runSharedSync(targetStorageKey, targetSharedKey);
        }
      }, 1100);
    },
    [runSharedSync]
  );

  const commitForCurrentKey = useCallback(
    (updater: (current: Guest[]) => Guest[]) => {
      const targetKey = storageKey;
      const current = memoryCache.get(targetKey) ?? [];
      const next = updater(current);
      publishKeyUpdate(targetKey, next);
      setLoadedState({ key: targetKey, guests: next });
      void saveJson(targetKey, next);
      schedulePushForKey(targetKey, sharedKey, sharedEnabled);
    },
    [storageKey, sharedKey, sharedEnabled, schedulePushForKey]
  );

  const guests = useMemo(
    () => rawGuests.filter((g) => !g.deleted),
    [rawGuests]
  );

  const totalGuestsCount = useMemo(
    () => guests.reduce((sum, g) => sum + normalizePartySize(g.partySize), 0),
    [guests]
  );

  const checkedInCount = useMemo(
    () =>
      guests.reduce(
        (sum, g) => sum + (g.checkedIn ? normalizePartySize(g.partySize) : 0),
        0
      ),
    [guests]
  );

  const addGuest = useCallback(
    (guest: NewGuestInput) => {
      const name = guest.name.trim();
      if (!name) return;
      const now = Date.now();
      commitForCurrentKey((current) => [
        {
          id: createId(),
          name,
          partySize: normalizePartySize(guest.partySize),
          bootSize: guest.bootSize.trim(),
          height: guest.height.trim(),
          weight: guest.weight.trim(),
          medicalNotes: guest.medicalNotes.trim(),
          phone: (guest.phone || '').trim(),
          bookingRef: (guest.bookingRef || '').trim(),
          checkedIn: Boolean(guest.checkedIn),
          assignedGuide: (guest.assignedGuide || '').trim(),
          updatedAt: now,
          deleted: false,
        },
        ...current,
      ]);
    },
    [commitForCurrentKey]
  );

  const importGuests = useCallback(
    (incoming: NewGuestInput[], options?: { removeIds?: string[] }): number => {
      const targetKey = storageKey;
      const now = Date.now();
      const removeSet = new Set(options?.removeIds ?? []);
      const base = memoryCache.get(targetKey) ?? [];
      const current =
        removeSet.size === 0
          ? base
          : sharedEnabled
            ? base.map((g) =>
                removeSet.has(g.id) ? { ...g, deleted: true, updatedAt: now } : g
              )
            : base.filter((g) => !removeSet.has(g.id));
      let addedCount = 0;

      const existingByName = new Map(
        current
          .filter((g) => !g.deleted)
          .map((g) => [g.name.toLowerCase().trim(), current.indexOf(g)])
      );
      const next = [...current];
      const toAdd: Guest[] = [];

      for (const item of incoming) {
        const cleanName = item.name.trim();
        if (!cleanName) continue;
        const key = cleanName.toLowerCase();
        const existingIdx = existingByName.get(key);

        if (existingIdx !== undefined && existingIdx >= 0) {
          const prev = next[existingIdx]!;
          next[existingIdx] = {
            ...prev,
            phone: prev.phone || (item.phone || '').trim(),
            bookingRef: prev.bookingRef || (item.bookingRef || '').trim(),
            medicalNotes: prev.medicalNotes || (item.medicalNotes || '').trim(),
            updatedAt: now,
            deleted: false,
          };
          continue;
        }

        existingByName.set(key, -1);
        toAdd.push({
          id: createId(),
          name: cleanName,
          partySize: normalizePartySize(item.partySize),
          bootSize: item.bootSize.trim(),
          height: item.height.trim(),
          weight: item.weight.trim(),
          medicalNotes: item.medicalNotes.trim(),
          phone: (item.phone || '').trim(),
          bookingRef: (item.bookingRef || '').trim(),
          checkedIn: Boolean(item.checkedIn),
          assignedGuide: (item.assignedGuide || '').trim(),
          updatedAt: now,
          deleted: false,
        });
        addedCount++;
      }

      const updatedList = [...next, ...toAdd];
      publishKeyUpdate(targetKey, updatedList);
      setLoadedState({ key: targetKey, guests: updatedList });
      void saveJson(targetKey, updatedList);
      schedulePushForKey(targetKey, sharedKey, sharedEnabled);
      return addedCount;
    },
    [storageKey, sharedKey, sharedEnabled, schedulePushForKey]
  );

  const updateGuest = useCallback(
    (id: string, patch: Partial<Omit<Guest, 'id'>>) => {
      const now = Date.now();
      commitForCurrentKey((current) =>
        current.map((guest) => {
          if (guest.id !== id) return guest;
          const nextPartySize =
            patch.partySize !== undefined
              ? normalizePartySize(patch.partySize)
              : guest.partySize;

          let nextMembers = patch.members !== undefined ? patch.members : guest.members;
          if (Array.isArray(nextMembers)) {
            nextMembers = nextMembers.slice(0, nextPartySize);
          }

          const nextBoot = patch.bootSize !== undefined ? patch.bootSize : guest.bootSize;
          const nextHeight = patch.height !== undefined ? patch.height : guest.height;
          const nextWeight = patch.weight !== undefined ? patch.weight : guest.weight;
          const nextSki = patch.skiLength !== undefined ? patch.skiLength : guest.skiLength;
          const nextPole = patch.poleLength !== undefined ? patch.poleLength : guest.poleLength;

          if (
            Array.isArray(nextMembers) &&
            nextMembers.length > 0 &&
            (patch.bootSize !== undefined ||
              patch.height !== undefined ||
              patch.weight !== undefined ||
              patch.skiLength !== undefined ||
              patch.poleLength !== undefined)
          ) {
            nextMembers = nextMembers.map((m, idx) =>
              idx === 0
                ? {
                    ...m,
                    bootSize: nextBoot,
                    height: nextHeight,
                    weight: nextWeight,
                    skiLength: nextSki,
                    poleLength: nextPole,
                  }
                : m
            );
          }

          return {
            ...guest,
            ...patch,
            partySize: nextPartySize,
            bootSize: nextBoot,
            height: nextHeight,
            weight: nextWeight,
            skiLength: nextSki,
            poleLength: nextPole,
            ...(nextMembers && nextMembers.length > 0 ? { members: nextMembers } : {}),
            updatedAt: now,
          };
        })
      );
    },
    [commitForCurrentKey]
  );

  const updateGuestMember = useCallback(
    (id: string, memberIdx: number, patch: Partial<GuestMember>) => {
      const now = Date.now();
      commitForCurrentKey((current) =>
        current.map((guest) => {
          if (guest.id !== id) return guest;
          const members = getGuestMembers(guest);
          if (memberIdx < 0 || memberIdx >= members.length) return guest;

          const updatedMember: GuestMember = {
            ...members[memberIdx]!,
            ...patch,
          };
          const nextMembers = members.map((m, idx) =>
            idx === memberIdx ? updatedMember : m
          );

          return {
            ...guest,
            members: nextMembers,
            ...(memberIdx === 0
              ? {
                  bootSize: updatedMember.bootSize,
                  height: updatedMember.height,
                  weight: updatedMember.weight,
                  skiLength: updatedMember.skiLength,
                  poleLength: updatedMember.poleLength,
                }
              : {}),
            updatedAt: now,
          };
        })
      );
    },
    [commitForCurrentKey]
  );

  const toggleCheckedIn = useCallback(
    (id: string) => {
      const now = Date.now();
      commitForCurrentKey((current) =>
        current.map((guest) =>
          guest.id === id
            ? { ...guest, checkedIn: !guest.checkedIn, updatedAt: now }
            : guest
        )
      );
    },
    [commitForCurrentKey]
  );

  const removeGuest = useCallback(
    (id: string) => {
      const now = Date.now();
      commitForCurrentKey((current) =>
        sharedEnabled
          ? current.map((guest) =>
              guest.id === id ? { ...guest, deleted: true, updatedAt: now } : guest
            )
          : current.filter((guest) => guest.id !== id)
      );
    },
    [sharedEnabled, commitForCurrentKey]
  );

  const clearRoster = useCallback(() => {
    const now = Date.now();
    commitForCurrentKey((current) =>
      sharedEnabled
        ? current.map((guest) => ({ ...guest, deleted: true, updatedAt: now }))
        : []
    );
  }, [sharedEnabled, commitForCurrentKey]);

  return {
    guests,
    totalGuestsCount,
    checkedInCount,
    ready,
    syncStatus,
    lastSyncedAt,
    lastSyncedBy,
    syncNow,
    addGuest,
    importGuests,
    updateGuest,
    updateGuestMember,
    toggleCheckedIn,
    removeGuest,
    clearRoster,
  };
}
