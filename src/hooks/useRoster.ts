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
  };
}

/**
 * Returns an array of length `partySize` representing each person's size slot
 * inside a booking, seeding Person 1 from top-level bootSize/height/weight
 * when older bookings don't yet have a `members` array.
 */
export function getGuestMembers(guest: Pick<Guest, 'partySize' | 'bootSize' | 'height' | 'weight' | 'members'>): GuestMember[] {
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
  importGuests: (newGuests: NewGuestInput[]) => number;
  updateGuest: (id: string, patch: Partial<Omit<Guest, 'id'>>) => void;
  updateGuestMember: (id: string, memberIdx: number, patch: Partial<GuestMember>) => void;
  toggleCheckedIn: (id: string) => void;
  removeGuest: (id: string) => void;
  clearRoster: () => void;
} {
  const [rawGuests, setRawGuests] = useState<Guest[]>([]);
  const [ready, setReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SharedSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [lastSyncedBy, setLastSyncedBy] = useState<string | null>(null);

  const sharedKey = sharedOptions?.sharedKey ?? null;
  const sharedEnabled = Boolean(sharedOptions?.sharedEnabled && sharedKey);
  const guideInitials = (sharedOptions?.guideInitials || '').trim().toUpperCase();

  const storageKey = `roster:v4:${tourKey}`;
  const rawGuestsRef = useRef<Guest[]>(rawGuests);
  rawGuestsRef.current = rawGuests;
  const localMutationSeqRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const pendingResyncRef = useRef(false);
  const activeKeyRef = useRef<string | null>(sharedKey);
  activeKeyRef.current = sharedKey;

  useEffect(() => {
    let active = true;
    setReady(false);
    setSyncStatus('idle');
    setLastSyncedAt(null);
    setLastSyncedBy(null);
    void loadJson<unknown>(storageKey).then((stored) => {
      if (!active) return;
      if (Array.isArray(stored)) {
        setRawGuests(stored.filter(isGuest).map(normalizeStoredGuest));
      } else {
        setRawGuests([]);
      }
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    void saveJson(storageKey, rawGuests);
  }, [rawGuests, ready, storageKey]);

  const syncNow = useCallback(async () => {
    if (!sharedEnabled || !sharedKey || !ready) return;
    if (syncInFlightRef.current) {
      pendingResyncRef.current = true;
      return;
    }

    syncInFlightRef.current = true;
    const targetKey = sharedKey;
    const snapshot = rawGuestsRef.current;
    setSyncStatus('syncing');

    try {
      const result = await syncSharedRosterWithServer({
        sharedKey: targetKey,
        guests: snapshot,
        guideInitials,
      });

      if (activeKeyRef.current !== targetKey) return;

      if (!result.supported) {
        setSyncStatus('unsupported');
        return;
      }

      const normalizedRemote = result.guests.filter(isGuest).map(normalizeStoredGuest);
      setRawGuests((latestLocal) =>
        mergeSharedGuests(latestLocal, normalizedRemote).map(normalizeStoredGuest)
      );
      setSyncStatus('synced');
      setLastSyncedAt(result.updatedAt ? new Date(result.updatedAt) : new Date());
      setLastSyncedBy(result.updatedBy || null);
    } catch {
      if (activeKeyRef.current === targetKey) {
        setSyncStatus('offline');
      }
    } finally {
      syncInFlightRef.current = false;
      if (pendingResyncRef.current && activeKeyRef.current === targetKey) {
        pendingResyncRef.current = false;
        void syncNow();
      }
    }
  }, [sharedEnabled, sharedKey, ready, guideInitials]);

  // Initial sync + 20s background refresh while screen is open and shared mode is active
  useEffect(() => {
    if (!sharedEnabled || !sharedKey || !ready) return;
    void syncNow();
    const timer = setInterval(() => {
      void syncNow();
    }, 20000);
    return () => clearInterval(timer);
  }, [sharedEnabled, sharedKey, ready, syncNow]);

  // Debounced sync after local mutations
  const schedulePush = useCallback(() => {
    if (!sharedEnabled || !sharedKey) return;
    const seq = ++localMutationSeqRef.current;
    setTimeout(() => {
      if (localMutationSeqRef.current === seq) {
        void syncNow();
      }
    }, 1100);
  }, [sharedEnabled, sharedKey, syncNow]);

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
      setRawGuests((current) => [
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
      schedulePush();
    },
    [schedulePush]
  );

  const importGuests = useCallback(
    (incoming: NewGuestInput[]): number => {
      let addedCount = 0;
      const now = Date.now();
      setRawGuests((current) => {
        const existingByName = new Map(
          current
            .filter((g) => !g.deleted)
            .map((g, idx) => [g.name.toLowerCase().trim(), current.indexOf(g)])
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
        return [...toAdd, ...next];
      });
      schedulePush();
      return addedCount;
    },
    [schedulePush]
  );

  const updateGuest = useCallback(
    (id: string, patch: Partial<Omit<Guest, 'id'>>) => {
      const now = Date.now();
      setRawGuests((current) =>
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

          if (
            Array.isArray(nextMembers) &&
            nextMembers.length > 0 &&
            (patch.bootSize !== undefined ||
              patch.height !== undefined ||
              patch.weight !== undefined)
          ) {
            nextMembers = nextMembers.map((m, idx) =>
              idx === 0
                ? {
                    ...m,
                    bootSize: nextBoot,
                    height: nextHeight,
                    weight: nextWeight,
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
            ...(nextMembers && nextMembers.length > 0 ? { members: nextMembers } : {}),
            updatedAt: now,
          };
        })
      );
      schedulePush();
    },
    [schedulePush]
  );

  const updateGuestMember = useCallback(
    (id: string, memberIdx: number, patch: Partial<GuestMember>) => {
      const now = Date.now();
      setRawGuests((current) =>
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
                }
              : {}),
            updatedAt: now,
          };
        })
      );
      schedulePush();
    },
    [schedulePush]
  );

  const toggleCheckedIn = useCallback(
    (id: string) => {
      const now = Date.now();
      setRawGuests((current) =>
        current.map((guest) =>
          guest.id === id
            ? { ...guest, checkedIn: !guest.checkedIn, updatedAt: now }
            : guest
        )
      );
      schedulePush();
    },
    [schedulePush]
  );

  const removeGuest = useCallback(
    (id: string) => {
      const now = Date.now();
      setRawGuests((current) =>
        sharedEnabled
          ? current.map((guest) =>
              guest.id === id ? { ...guest, deleted: true, updatedAt: now } : guest
            )
          : current.filter((guest) => guest.id !== id)
      );
      schedulePush();
    },
    [sharedEnabled, schedulePush]
  );

  const clearRoster = useCallback(() => {
    const now = Date.now();
    setRawGuests((current) =>
      sharedEnabled
        ? current.map((guest) => ({ ...guest, deleted: true, updatedAt: now }))
        : []
    );
    schedulePush();
  }, [sharedEnabled, schedulePush]);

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
