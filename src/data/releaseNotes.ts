import { loadJson, saveJson } from '../services/persistence';

const STORAGE_KEY_SEEN_RELEASE = 'pref:seen_release_note_id_v1';

export interface ReleaseNoteHighlight {
  title: string;
  detail: string;
}

export interface ReleaseNoteEntry {
  id: string;
  dateLabel: string;
  bannerHeadline: string;
  title: string;
  highlights: readonly ReleaseNoteHighlight[];
}

/**
 * Opt-in milestone release notes shown once via a dismissible banner on Schedule.
 *
 * Guidelines:
 * - Only prepend a new entry (with a new unique `id`) when shipping notable features
 *   that guides should discover.
 * - For minor bug fixes or internal tweaks, leave this list unchanged so guides are
 *   not interrupted.
 */
export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
    id: '2026-12-30-storelva-roads-taxi-roster',
    dateLabel: '30 Dec 2026',
    bannerHeadline: 'Storelva, Road Accidents, Taxi & Roster upgrades',
    title: "What's New in TO Guides",
    highlights: [
      {
        title: 'Storelva Ski Stadium & Bridge Alerts',
        detail:
          'Ski, Easy & HG Snowshoe, and Cruise Ski trips now use Storelva Ski Stadium (20 min drive, 25 min wrap-up), Kvaløya bridge wind warnings, and the new Storelva (Fv862) Vegvesen corridor.',
      },
      {
        title: 'Road Accident & Delay Alerts',
        detail:
          'New toggle in Settings → Notifications to also get notified about open-road accidents, broken-down vehicles, lane closures, and delays (tagged Open road on alert cards).',
      },
      {
        title: 'Order Taxi Button & Timing Guide',
        detail:
          'Larger Order Taxi button on tour cards with the Tromsø Taxi number, company code, and pickup, return, and cancellation timing info.',
      },
      {
        title: 'Smarter Guest Comment Import & Sizing',
        detail:
          'Keeps the exact Sheet comment order across shared syncs, parses guest phone numbers and height/weight ranges (incl. meters), and flags high weights that may be in lbs (Check kg/lbs?).',
      },
    ],
  },
  {
    id: '2026-12-17-team-rosters-lefse',
    dateLabel: '17 Dec 2026',
    bannerHeadline: 'Shared Rosters, Lefse Allergens & more',
    title: "What's New in TO Guides",
    highlights: [
      {
        title: 'All Company Shared Rosters',
        detail:
          "Switch to All Company in the Roster tab (or tap Open / Edit Shared Roster inside All Trips) to view and edit any guide's roster live — ideal when helping prepare skis and poles.",
      },
      {
        title: 'Lefse Ingredients & Allergens',
        detail:
          "One-tap allergen reference (Gluten, 100% Cow's Milk, Soy) plus the real Lefsekjerringa label photo in Field Guide, Roster, and Lyngen Tour.",
      },
      {
        title: 'Unified Notifications Screen',
        detail:
          'Open Settings → Notifications to toggle Morning Briefing (08:30), Evening Schedule (18:30), Post-Trip Report reminders, and Vegvesen road alerts in one place.',
      },
      {
        title: 'Hurtigruten Boat vs. Shop Counts',
        detail:
          'Afternoon Hurtigruten trips now break down On Board (or Forecast) vs. Shop guests and label which sheet column each comment came from.',
      },
    ],
  },
];

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry | null = RELEASE_NOTES[0] ?? null;

export async function getSeenReleaseNoteId(): Promise<string | null> {
  return loadJson<string>(STORAGE_KEY_SEEN_RELEASE);
}

export async function hasUnreadReleaseNote(): Promise<boolean> {
  if (!LATEST_RELEASE_NOTE) return false;
  const seenId = await getSeenReleaseNoteId();
  return seenId !== LATEST_RELEASE_NOTE.id;
}

export async function markLatestReleaseNoteSeen(): Promise<void> {
  if (!LATEST_RELEASE_NOTE) return;
  await saveJson(STORAGE_KEY_SEEN_RELEASE, LATEST_RELEASE_NOTE.id);
}
