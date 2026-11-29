import { CONFIG } from '../config';
import type { SyncableGuest } from '../utils/rosterMerge';

export interface SharedRosterSyncResponse {
  supported: boolean;
  guests: SyncableGuest[];
  updatedAt: string | null;
  updatedBy: string | null;
}

export async function syncSharedRosterWithServer(params: {
  sharedKey: string;
  guests: SyncableGuest[];
  guideInitials: string;
}): Promise<SharedRosterSyncResponse> {
  const res = await fetch(CONFIG.sheet.scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'sync_shared_roster',
      sharedKey: params.sharedKey,
      guideInitials: params.guideInitials,
      guests: params.guests,
    }),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    status?: string;
    format?: string;
    guests?: SyncableGuest[];
    updatedAt?: string;
    updatedBy?: string;
  };

  if (data.status === 'success' && data.format === 'shared_roster' && Array.isArray(data.guests)) {
    return {
      supported: true,
      guests: data.guests,
      updatedAt: data.updatedAt ?? null,
      updatedBy: data.updatedBy ?? null,
    };
  }

  return {
    supported: false,
    guests: params.guests,
    updatedAt: null,
    updatedBy: null,
  };
}
