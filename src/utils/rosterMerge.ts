export interface GuestMember {
  label?: string;
  bootSize: string;
  height: string;
  weight: string;
  skiLength?: string;
  poleLength?: string;
}

export interface SyncableGuest {
  id: string;
  name: string;
  partySize: number;
  bootSize: string;
  height: string;
  weight: string;
  skiLength?: string;
  poleLength?: string;
  members?: GuestMember[];
  medicalNotes: string;
  phone: string;
  bookingRef: string;
  checkedIn: boolean;
  assignedGuide?: string;
  updatedAt?: number;
  deleted?: boolean;
}

function slugPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/å/g, 'a')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

/**
 * Deterministic key shared identically across all guides assigned to the same
 * departure date, tour, and start time.
 */
export function buildSharedRosterKey(
  dayKey: string,
  assignment: {
    tourName: string;
    startTimeLabel: string | null;
    sheetColumnHeader: string;
  }
): string {
  const tourSlug = slugPart(assignment.tourName || assignment.sheetColumnHeader || 'tour');
  const timeSlug = slugPart(assignment.startTimeLabel || assignment.sheetColumnHeader || 'main');
  return `${dayKey}__${tourSlug}__${timeSlug}`;
}

function normalizeGuestNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function hasAnyMemberData(members?: GuestMember[]): boolean {
  if (!Array.isArray(members) || members.length === 0) return false;
  return members.some((m) =>
    Boolean(
      (m.label || '').trim() ||
        (m.bootSize || '').trim() ||
        (m.height || '').trim() ||
        (m.weight || '').trim() ||
        (m.skiLength || '').trim() ||
        (m.poleLength || '').trim()
    )
  );
}

function pickNewerGuest(a: SyncableGuest, b: SyncableGuest): SyncableGuest {
  const aTs = typeof a.updatedAt === 'number' && Number.isFinite(a.updatedAt) ? a.updatedAt : 0;
  const bTs = typeof b.updatedAt === 'number' && Number.isFinite(b.updatedAt) ? b.updatedAt : 0;

  const winner = bTs > aTs ? b : a;
  const loser = bTs > aTs ? a : b;

  // If winner is explicitly deleted and newer, honor deletion tombstone
  if (winner.deleted && bTs !== aTs) {
    return { ...winner, updatedAt: Math.max(aTs, bTs) };
  }

  const mergedMembers = hasAnyMemberData(winner.members)
    ? winner.members
    : hasAnyMemberData(loser.members)
      ? loser.members
      : undefined;

  const skiLength = winner.skiLength !== undefined ? winner.skiLength : loser.skiLength || '';
  const poleLength = winner.poleLength !== undefined ? winner.poleLength : loser.poleLength || '';

  return {
    id: winner.id,
    name: winner.name || loser.name,
    partySize: winner.partySize || loser.partySize || 1,
    bootSize: winner.bootSize || loser.bootSize || '',
    height: winner.height || loser.height || '',
    weight: winner.weight || loser.weight || '',
    ...(skiLength ? { skiLength } : {}),
    ...(poleLength ? { poleLength } : {}),
    ...(mergedMembers ? { members: mergedMembers } : {}),
    medicalNotes: winner.medicalNotes || loser.medicalNotes || '',
    phone: winner.phone || loser.phone || '',
    bookingRef: winner.bookingRef || loser.bookingRef || '',
    checkedIn: winner.checkedIn,
    assignedGuide: winner.assignedGuide !== undefined ? winner.assignedGuide : loser.assignedGuide || '',
    updatedAt: Math.max(aTs, bTs),
    deleted: Boolean(winner.deleted),
  };
}

/**
 * Conflict-safe CRDT-style per-guest merge between local and remote rosters.
 * Matches by ID first, then deduplicates by normalized guest name in case
 * two guides imported the same iTicket manifest independently.
 */
export function mergeSharedGuests(
  local: SyncableGuest[],
  remote: SyncableGuest[]
): SyncableGuest[] {
  const byId = new Map<string, SyncableGuest>();
  const idByName = new Map<string, string>();

  const upsert = (guest: SyncableGuest) => {
    const cleanName = normalizeGuestNameKey(guest.name || '');
    if (!cleanName) return;

    const existingById = byId.get(guest.id);
    if (existingById) {
      const merged = pickNewerGuest(existingById, guest);
      byId.set(merged.id, merged);
      idByName.set(cleanName, merged.id);
      return;
    }

    const matchedId = idByName.get(cleanName);
    if (matchedId && byId.has(matchedId)) {
      const existing = byId.get(matchedId)!;
      // Preserve canonical existing ID so both phones converge on the same ID
      const merged = pickNewerGuest(existing, { ...guest, id: existing.id });
      byId.set(existing.id, merged);
      return;
    }

    byId.set(guest.id, {
      ...guest,
      assignedGuide: guest.assignedGuide || '',
      updatedAt: guest.updatedAt ?? 0,
      deleted: Boolean(guest.deleted),
    });
    idByName.set(cleanName, guest.id);
  };

  // Remote first so server IDs act as canonical tie-breakers when names collide
  for (const g of remote) upsert(g);
  for (const g of local) upsert(g);

  return Array.from(byId.values());
}

/**
 * Keeps guests matching a Sheet comment list in the exact order they appear in
 * the comment, placing any extra/manual guests afterward in their existing order.
 * Returns the original array unchanged when no guest matches.
 */
export function sortGuestsByCommentOrder<T extends { name: string }>(
  guests: readonly T[],
  orderedNames: readonly string[]
): T[] {
  if (guests.length <= 1 || orderedNames.length === 0) {
    return guests as T[];
  }

  const orderByName = new Map<string, number>();
  for (const rawName of orderedNames) {
    const key = normalizeGuestNameKey(rawName);
    if (key && !orderByName.has(key)) {
      orderByName.set(key, orderByName.size);
    }
  }
  if (orderByName.size === 0) {
    return guests as T[];
  }

  let hasMatch = false;
  const decorated = guests.map((guest, originalIdx) => {
    const commentIdx = orderByName.get(normalizeGuestNameKey(guest.name));
    if (commentIdx !== undefined) {
      hasMatch = true;
    }
    return { guest, originalIdx, commentIdx };
  });

  if (!hasMatch) {
    return guests as T[];
  }

  decorated.sort((a, b) => {
    if (a.commentIdx !== undefined && b.commentIdx !== undefined) {
      return a.commentIdx - b.commentIdx || a.originalIdx - b.originalIdx;
    }
    if (a.commentIdx !== undefined) return -1;
    if (b.commentIdx !== undefined) return 1;
    return a.originalIdx - b.originalIdx;
  });

  return decorated.map((item) => item.guest);
}

