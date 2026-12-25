import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react-native';

import { downloadFullSeasonSchedule } from '../services/googleSheetsService';
import {
  aggregateGuideTripStats,
  buildTripStatsCsv,
  buildTripStatsTsv,
  extractSeasonTours,
  TRIP_TYPE_BY_ID,
  TRIP_TYPE_DEFINITIONS,
  type ExtractedSeasonData,
  type GuideTripDetail,
  type GuideTripStatsRow,
  type TripTypeDefinition,
  type TripTypeId,
} from '../services/tripStatsService';
import { osloDateKey } from '../utils/format';

type SortColumn = 'guide' | 'total' | 'driver' | TripTypeId;
type SortDir = 'asc' | 'desc';
type DatePresetId =
  | 'season_to_date'
  | 'this_month'
  | 'last_month'
  | 'last_30_days'
  | 'last_7_days'
  | 'full_season'
  | 'custom';

interface DrilldownState {
  guideName: string;
  initials: string;
  filterLabel: string;
  trips: GuideTripDetail[];
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map((p) => parseInt(p, 10));
  const y = parts[0] ?? 2026;
  const m = (parts[1] ?? 1) - 1;
  const d = parts[2] ?? 1;
  const dt = new Date(Date.UTC(y, m, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function monthRangeIso(year: number, monthIdx: number): { start: string; end: string } {
  const startDt = new Date(Date.UTC(year, monthIdx, 1));
  const endDt = new Date(Date.UTC(year, monthIdx + 1, 0));
  const fmt = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
  return { start: fmt(startDt), end: fmt(endDt) };
}

function formatMonthLabel(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = parseInt(yStr ?? '2026', 10);
  const m = parseInt(mStr ?? '1', 10) - 1;
  const dt = new Date(Date.UTC(y, m, 1));
  return dt.toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatShortDate(iso: string): string {
  const parts = iso.split('-').map((p) => parseInt(p, 10));
  const dt = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1));
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function clampIso(val: string, minIso: string | null, maxIso: string | null): string {
  let out = val;
  if (minIso && out < minIso) out = minIso;
  if (maxIso && out > maxIso) out = maxIso;
  return out;
}

function computePresetRange(
  preset: Exclude<DatePresetId, 'custom'>,
  seasonData: ExtractedSeasonData,
  todayIso: string
): { start: string; end: string } {
  const minIso = seasonData.minDateIso ?? todayIso;
  const maxIso = seasonData.maxDateIso ?? todayIso;
  const todayYear = parseInt(todayIso.slice(0, 4), 10) || new Date().getFullYear();
  const todayMonthIdx = (parseInt(todayIso.slice(5, 7), 10) || 1) - 1;

  switch (preset) {
    case 'full_season':
      return { start: minIso, end: maxIso };

    case 'season_to_date': {
      if (todayIso < minIso) {
        return { start: minIso, end: maxIso };
      }
      return { start: minIso, end: todayIso > maxIso ? maxIso : todayIso };
    }

    case 'this_month': {
      const { start, end } = monthRangeIso(todayYear, todayMonthIdx);
      return { start, end };
    }

    case 'last_month': {
      const { start, end } = monthRangeIso(todayYear, todayMonthIdx - 1);
      return { start, end };
    }

    case 'last_30_days': {
      const anchor = clampIso(todayIso, minIso, maxIso);
      return { start: addDaysIso(anchor, -29), end: anchor };
    }

    case 'last_7_days': {
      const anchor = clampIso(todayIso, minIso, maxIso);
      return { start: addDaysIso(anchor, -6), end: anchor };
    }
  }
}

function statusBadgeColors(status: string): { bg: string; fg: string; label: string } {
  switch (status) {
    case 'confirmed':
      return { bg: 'rgba(74, 222, 128, 0.14)', fg: '#4ADE80', label: 'Confirmed' };
    case 'pending':
      return { bg: 'rgba(250, 204, 21, 0.14)', fg: '#FACC15', label: 'Pending' };
    default:
      return { bg: 'rgba(148, 163, 184, 0.14)', fg: '#CBD5E1', label: 'Open' };
  }
}

const DESKTOP_CSS = `
.ts-page {
  height: 100vh;
  height: 100dvh;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  background: radial-gradient(1200px 600px at 15% -10%, rgba(249, 115, 22, 0.08), transparent 60%),
              radial-gradient(900px 500px at 90% -15%, rgba(56, 189, 248, 0.07), transparent 55%),
              #0B0D10;
  color: #F8FAFC;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  color-scheme: dark;
  box-sizing: border-box;
}
.ts-page *, .ts-page *::before, .ts-page *::after {
  box-sizing: border-box;
}
.ts-container {
  max-width: 1540px;
  margin: 0 auto;
  padding: 20px 22px 44px;
}
.ts-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}
.ts-title-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ts-title-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.ts-brand-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: #F97316;
  box-shadow: 0 0 12px rgba(249, 115, 22, 0.65);
  flex-shrink: 0;
}
.ts-h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #FFFFFF;
}
.ts-subtitle {
  margin: 0;
  font-size: 13px;
  color: #94A3B8;
}
.ts-tab-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #15181E;
  border: 1px solid #2A2F3A;
  font-size: 12px;
  font-weight: 600;
  color: #CBD5E1;
}
.ts-select {
  background: #15181E;
  color: #F8FAFC;
  border: 1px solid #2A2F3A;
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  outline: none;
}
.ts-select:hover, .ts-select:focus {
  border-color: #F97316;
}
.ts-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ts-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 13px;
  border-radius: 9px;
  border: 1px solid #2A2F3A;
  background: #15181E;
  color: #F8FAFC;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease, transform 80ms ease;
  text-decoration: none;
}
.ts-btn:hover:not(:disabled) {
  background: #1D2128;
  border-color: #3E4656;
}
.ts-btn:active:not(:disabled) {
  transform: translateY(1px);
}
.ts-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.ts-btn-primary {
  background: #F97316;
  border-color: #F97316;
  color: #0B0D10;
  font-weight: 700;
}
.ts-btn-primary:hover:not(:disabled) {
  background: #FB923C;
  border-color: #FB923C;
}
.ts-btn-ghost {
  background: transparent;
  border-color: transparent;
  color: #94A3B8;
}
.ts-btn-ghost:hover:not(:disabled) {
  background: #15181E;
  color: #F8FAFC;
  border-color: #2A2F3A;
}

.ts-panel {
  background: #15181E;
  border: 1px solid #2A2F3A;
  border-radius: 14px;
  padding: 16px 18px;
  margin-bottom: 18px;
}
.ts-controls-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.ts-controls-row + .ts-controls-row {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid #1F242D;
}
.ts-date-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.ts-date-field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: #0F1217;
  border: 1px solid #2A2F3A;
  border-radius: 9px;
  padding: 6px 10px;
}
.ts-date-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #64748B;
}
.ts-date-input {
  background: transparent;
  border: none;
  color: #F8FAFC;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  outline: none;
  cursor: pointer;
}
.ts-presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.ts-pill {
  padding: 6px 11px;
  border-radius: 999px;
  border: 1px solid #2A2F3A;
  background: #0F1217;
  color: #94A3B8;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 120ms ease;
}
.ts-pill:hover {
  color: #FFFFFF;
  border-color: #3E4656;
}
.ts-pill-active {
  background: rgba(249, 115, 22, 0.16);
  border-color: #F97316;
  color: #FB923C;
}
.ts-search-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #0F1217;
  border: 1px solid #2A2F3A;
  border-radius: 9px;
  padding: 7px 11px;
  min-width: 230px;
  flex: 1 1 230px;
  max-width: 320px;
}
.ts-search-wrap:focus-within {
  border-color: #F97316;
}
.ts-search-input {
  background: transparent;
  border: none;
  color: #F8FAFC;
  font-size: 13px;
  width: 100%;
  outline: none;
}
.ts-search-input::placeholder {
  color: #64748B;
}
.ts-toggles {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.ts-toggle-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 9px;
  border: 1px solid #2A2F3A;
  background: #0F1217;
  color: #CBD5E1;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  transition: border-color 120ms ease, background 120ms ease;
}
.ts-toggle-label:hover {
  border-color: #3E4656;
}
.ts-toggle-label.checked {
  border-color: rgba(56, 189, 248, 0.65);
  background: rgba(56, 189, 248, 0.08);
  color: #E0F2FE;
}
.ts-toggle-checkbox {
  accent-color: #38BDF8;
  width: 15px;
  height: 15px;
  cursor: pointer;
  margin: 0;
}
.ts-future-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(250, 204, 21, 0.12);
  border: 1px solid rgba(250, 204, 21, 0.35);
  color: #FACC15;
  font-size: 12px;
  font-weight: 600;
}

.ts-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 12px;
  margin-bottom: 18px;
}
.ts-kpi-card {
  background: #15181E;
  border: 1px solid #2A2F3A;
  border-radius: 13px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ts-kpi-label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: #94A3B8;
}
.ts-kpi-value {
  font-size: 26px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  color: #FFFFFF;
  line-height: 1.15;
}
.ts-kpi-sub {
  font-size: 12px;
  color: #64748B;
}

.ts-table-card {
  background: #15181E;
  border: 1px solid #2A2F3A;
  border-radius: 14px;
  overflow: hidden;
}
.ts-table-scroll {
  width: 100%;
  overflow-x: auto;
  max-height: calc(100vh - 340px);
  min-height: 260px;
  overflow-y: auto;
}
.ts-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-variant-numeric: tabular-nums;
}
.ts-table th {
  position: sticky;
  top: 0;
  z-index: 3;
  background: #1B1F27;
  border-bottom: 1px solid #2A2F3A;
  padding: 10px 8px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #94A3B8;
  text-align: right;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: color 100ms ease, background 100ms ease;
}
.ts-table th:hover {
  color: #FFFFFF;
  background: #232833;
}
.ts-table th.ts-col-guide {
  text-align: left;
  position: sticky;
  left: 0;
  z-index: 4;
  min-width: 172px;
  padding-left: 12px;
  padding-right: 10px;
  border-right: 1px solid #2A2F3A;
}
.ts-table th.ts-col-total {
  color: #FB923C;
  border-left: 1px solid #2A2F3A;
  background: #1F1B18;
}
.ts-table th.ts-col-driver {
  color: #38BDF8;
  border-left: 1px solid #2A2F3A;
  background: #131E26;
}
.ts-th-inner {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  justify-content: flex-end;
}
.ts-col-guide .ts-th-inner {
  justify-content: flex-start;
}
.ts-type-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
}

.ts-table td {
  padding: 9px 8px;
  border-bottom: 1px solid #1F242D;
  font-size: 14px;
  text-align: right;
  white-space: nowrap;
  color: #E2E8F0;
}
.ts-table tbody tr {
  transition: background 90ms ease;
}
.ts-table tbody tr:hover td {
  background: #1C2029;
}
.ts-table tbody td.ts-col-guide {
  text-align: left;
  position: sticky;
  left: 0;
  z-index: 2;
  padding-left: 12px;
  padding-right: 10px;
  background: #15181E;
  border-right: 1px solid #2A2F3A;
}
.ts-table tbody tr:hover td.ts-col-guide {
  background: #1C2029;
}
.ts-guide-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
}
.ts-guide-name-wrap {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.ts-guide-name {
  font-weight: 700;
  color: #FFFFFF;
  font-size: 14px;
}
.ts-guide-meta {
  font-size: 11px;
  color: #64748B;
}
.ts-initials-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 30px;
  padding: 2px 6px;
  border-radius: 6px;
  background: #1D2128;
  border: 1px solid #2A2F3A;
  color: #94A3B8;
  font-size: 11px;
  font-weight: 700;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.ts-num-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 32px;
  padding: 3px 8px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: #F8FAFC;
  font-size: 14px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background 100ms ease, border-color 100ms ease;
}
.ts-num-btn:hover {
  background: rgba(249, 115, 22, 0.16);
  border-color: rgba(249, 115, 22, 0.5);
  color: #FFFFFF;
}
.ts-zero {
  color: #3B4252;
  font-weight: 500;
  user-select: none;
}

.ts-table tbody td.ts-col-total {
  border-left: 1px solid #2A2F3A;
  background: rgba(249, 115, 22, 0.05);
}
.ts-table tbody tr:hover td.ts-col-total {
  background: rgba(249, 115, 22, 0.12);
}
.ts-total-btn {
  color: #FB923C;
  font-weight: 800;
  font-size: 15px;
}
.ts-table tbody td.ts-col-driver {
  border-left: 1px solid #2A2F3A;
  background: rgba(56, 189, 248, 0.04);
}
.ts-table tbody tr:hover td.ts-col-driver {
  background: rgba(56, 189, 248, 0.1);
}
.ts-driver-btn {
  color: #38BDF8;
  font-weight: 800;
}

.ts-table tfoot td {
  position: sticky;
  bottom: 0;
  z-index: 3;
  background: #1B1F27;
  border-top: 2px solid #2A2F3A;
  border-bottom: none;
  padding: 12px;
  font-size: 14px;
  font-weight: 800;
  color: #FFFFFF;
}
.ts-table tfoot td.ts-col-guide {
  text-align: left;
  position: sticky;
  left: 0;
  z-index: 4;
  border-right: 1px solid #2A2F3A;
  color: #94A3B8;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  font-size: 12px;
}
.ts-table tfoot td.ts-col-total {
  border-left: 1px solid #2A2F3A;
  color: #F97316;
  background: #231B15;
  font-size: 15px;
}
.ts-table tfoot td.ts-col-driver {
  border-left: 1px solid #2A2F3A;
  color: #38BDF8;
  background: #13202A;
}

.ts-footnote {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  padding: 11px 16px;
  border-top: 1px solid #1F242D;
  background: #11141A;
  font-size: 12px;
  color: #64748B;
}

.ts-empty, .ts-loading, .ts-error {
  padding: 56px 24px;
  text-align: center;
  color: #94A3B8;
  font-size: 14px;
}
.ts-error {
  color: #FCA5A5;
}
.ts-spinner {
  width: 28px;
  height: 28px;
  border: 3px solid #2A2F3A;
  border-top-color: #F97316;
  border-radius: 999px;
  margin: 0 auto 14px;
  animation: ts-spin 0.8s linear infinite;
}
@keyframes ts-spin {
  to { transform: rotate(360deg); }
}

.ts-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(5, 6, 8, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  justify-content: flex-end;
}
.ts-drawer {
  width: 100%;
  max-width: 640px;
  height: 100%;
  background: #12151B;
  border-left: 1px solid #2A2F3A;
  display: flex;
  flex-direction: column;
  box-shadow: -12px 0 40px rgba(0, 0, 0, 0.55);
}
.ts-drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px;
  border-bottom: 1px solid #2A2F3A;
  background: #15181E;
}
.ts-drawer-title {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  color: #FFFFFF;
}
.ts-drawer-sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: #94A3B8;
}
.ts-drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px 32px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ts-trip-card {
  background: #15181E;
  border: 1px solid #2A2F3A;
  border-radius: 11px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ts-trip-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.ts-trip-date {
  font-size: 13px;
  font-weight: 700;
  color: #FFFFFF;
}
.ts-trip-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.ts-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}
.ts-trip-name {
  font-size: 14px;
  font-weight: 700;
  color: #E2E8F0;
}
.ts-trip-raw {
  font-size: 12px;
  color: #94A3B8;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  background: #0F1217;
  border: 1px solid #1F242D;
  border-radius: 7px;
  padding: 6px 8px;
  word-break: break-word;
}
.ts-trip-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
  color: #94A3B8;
}
`;

export function TripStatsScreen() {
  const [seasonData, setSeasonData] = useState<ExtractedSeasonData | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [startDateIso, setStartDateIso] = useState<string>('');
  const [endDateIso, setEndDateIso] = useState<string>('');
  const [activePreset, setActivePreset] = useState<DatePresetId>('season_to_date');

  const [guideSearch, setGuideSearch] = useState<string>('');
  const [showDriverColumn, setShowDriverColumn] = useState<boolean>(false);
  const [hideEmptyColumns, setHideEmptyColumns] = useState<boolean>(true);
  const [sortCol, setSortCol] = useState<SortColumn>('total');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);
  const [drilldown, setDrilldown] = useState<DrilldownState | null>(null);

  const todayIso = useMemo(() => osloDateKey(new Date()), []);

  // Set page title and noindex meta so /stats remains unlisted
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevTitle = document.title;
    document.title = 'TO Guides — Trip Statistics';
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    let created = false;
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
      created = true;
    }
    const prevContent = robotsMeta.content;
    robotsMeta.content = 'noindex, nofollow';

    return () => {
      document.title = prevTitle;
      if (created && robotsMeta?.parentNode) {
        robotsMeta.parentNode.removeChild(robotsMeta);
      } else if (robotsMeta) {
        robotsMeta.content = prevContent;
      }
    };
  }, []);

  // Close drilldown drawer on Escape
  useEffect(() => {
    if (!drilldown || typeof window === 'undefined') return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setDrilldown(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drilldown]);

  const loadSeason = useCallback(
    async (opts?: { tab?: string; force?: boolean; resetRange?: boolean }) => {
      const isForce = opts?.force === true;
      if (isForce) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const payload = await downloadFullSeasonSchedule({
          tab: opts?.tab,
          force: isForce,
        });
        const extracted = extractSeasonTours(payload);
        setSeasonData(extracted);
        setSelectedTab(extracted.tabUsed);

        if (opts?.resetRange !== false) {
          const initial = computePresetRange('season_to_date', extracted, todayIso);
          setStartDateIso(initial.start);
          setEndDateIso(initial.end);
          setActivePreset('season_to_date');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load schedule from Google Sheets.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [todayIso]
  );

  useEffect(() => {
    void loadSeason({ resetRange: true });
  }, [loadSeason]);

  const applyPreset = useCallback(
    (preset: Exclude<DatePresetId, 'custom'>) => {
      if (!seasonData) return;
      const range = computePresetRange(preset, seasonData, todayIso);
      setStartDateIso(range.start);
      setEndDateIso(range.end);
      setActivePreset(preset);
    },
    [seasonData, todayIso]
  );

  const handleJumpMonth = useCallback((ym: string) => {
    if (!ym) return;
    const [yStr, mStr] = ym.split('-');
    const y = parseInt(yStr ?? '', 10);
    const m = parseInt(mStr ?? '', 10) - 1;
    if (!Number.isFinite(y) || !Number.isFinite(m)) return;
    const range = monthRangeIso(y, m);
    setStartDateIso(range.start);
    setEndDateIso(range.end);
    setActivePreset('custom');
  }, []);

  const aggregated = useMemo(() => {
    if (!seasonData) return null;
    return aggregateGuideTripStats(seasonData, {
      startDateIso,
      endDateIso,
      includeDriverOnlyGuides: showDriverColumn,
    });
  }, [seasonData, startDateIso, endDateIso, showDriverColumn]);

  const visibleTypes: readonly TripTypeDefinition[] = useMemo(() => {
    if (!aggregated) return TRIP_TYPE_DEFINITIONS;
    if (!hideEmptyColumns) {
      // Always hide "other" unless it actually has trips
      return TRIP_TYPE_DEFINITIONS.filter(
        (d) => d.id !== 'other' || aggregated.totalsByType.other > 0
      );
    }
    const nonEmpty = TRIP_TYPE_DEFINITIONS.filter((d) => aggregated.totalsByType[d.id] > 0);
    return nonEmpty.length > 0
      ? nonEmpty
      : TRIP_TYPE_DEFINITIONS.filter((d) => d.id !== 'other' && d.id !== 'ski_extra');
  }, [aggregated, hideEmptyColumns]);

  const filteredAndSortedRows: GuideTripStatsRow[] = useMemo(() => {
    if (!aggregated) return [];
    const q = guideSearch.trim().toLowerCase();
    const filtered = q
      ? aggregated.rows.filter(
          (r) =>
            r.displayName.toLowerCase().includes(q) ||
            r.initials.toLowerCase().includes(q)
        )
      : aggregated.rows;

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortCol === 'guide') {
        cmp = a.displayName.localeCompare(b.displayName);
      } else if (sortCol === 'total') {
        cmp = a.totalGuided - b.totalGuided;
      } else if (sortCol === 'driver') {
        cmp = a.driverCount - b.driverCount;
      } else {
        cmp = (a.countsByType[sortCol] ?? 0) - (b.countsByType[sortCol] ?? 0);
      }
      if (cmp === 0) {
        cmp = b.totalGuided - a.totalGuided || a.displayName.localeCompare(b.displayName);
        return cmp;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [aggregated, guideSearch, sortCol, sortDir]);

  const filteredTotals = useMemo(() => {
    const byType = {} as Record<TripTypeId, number>;
    for (const def of TRIP_TYPE_DEFINITIONS) {
      byType[def.id] = 0;
    }
    let guided = 0;
    let driver = 0;
    for (const row of filteredAndSortedRows) {
      guided += row.totalGuided;
      driver += row.driverCount;
      for (const def of TRIP_TYPE_DEFINITIONS) {
        byType[def.id] += row.countsByType[def.id] ?? 0;
      }
    }
    return { byType, guided, driver };
  }, [filteredAndSortedRows]);

  const maxCellCount = useMemo(() => {
    let maxVal = 1;
    for (const row of filteredAndSortedRows) {
      for (const def of visibleTypes) {
        const c = row.countsByType[def.id] ?? 0;
        if (c > maxVal) maxVal = c;
      }
    }
    return maxVal;
  }, [filteredAndSortedRows, visibleTypes]);

  const topTripType = useMemo(() => {
    if (!aggregated) return null;
    let bestDef: TripTypeDefinition | null = null;
    let bestCount = 0;
    for (const def of TRIP_TYPE_DEFINITIONS) {
      const c = aggregated.totalsByType[def.id] ?? 0;
      if (c > bestCount) {
        bestCount = c;
        bestDef = def;
      }
    }
    return bestDef ? { def: bestDef, count: bestCount } : null;
  }, [aggregated]);

  const selectedMonthValue = useMemo(() => {
    if (!startDateIso || !endDateIso) return '';
    const ym = startDateIso.slice(0, 7);
    if (endDateIso.slice(0, 7) !== ym) return '';
    const [yStr, mStr] = ym.split('-');
    const full = monthRangeIso(parseInt(yStr ?? '0', 10), parseInt(mStr ?? '1', 10) - 1);
    return startDateIso === full.start && endDateIso === full.end ? ym : '';
  }, [startDateIso, endDateIso]);

  const handleSort = useCallback(
    (col: SortColumn) => {
      if (sortCol === col) {
        setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      } else {
        setSortCol(col);
        setSortDir(col === 'guide' ? 'asc' : 'desc');
      }
    },
    [sortCol]
  );

  const handleExportCsv = useCallback(() => {
    if (!aggregated) return;
    const csv = buildTripStatsCsv(filteredAndSortedRows, visibleTypes, {
      showDriverColumn,
      totalsByType: aggregated.totalsByType,
      grandTotalGuided: aggregated.grandTotalGuided,
      grandTotalDriver: aggregated.grandTotalDriver,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeStart = startDateIso || 'all';
    const safeEnd = endDateIso || 'all';
    a.download = `to-guides-trips_${safeStart}_to_${safeEnd}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [aggregated, filteredAndSortedRows, visibleTypes, showDriverColumn, startDateIso, endDateIso]);

  const handleCopyTsv = useCallback(async () => {
    if (!aggregated || typeof navigator === 'undefined' || !navigator.clipboard) return;
    const tsv = buildTripStatsTsv(filteredAndSortedRows, visibleTypes, {
      showDriverColumn,
      totalsByType: aggregated.totalsByType,
      grandTotalGuided: aggregated.grandTotalGuided,
      grandTotalDriver: aggregated.grandTotalDriver,
    });
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    } catch {}
  }, [aggregated, filteredAndSortedRows, visibleTypes, showDriverColumn]);

  const openGuideDrilldown = useCallback(
    (row: GuideTripStatsRow, mode: 'all_guided' | 'driver' | TripTypeId) => {
      if (mode === 'driver') {
        setDrilldown({
          guideName: row.displayName,
          initials: row.initials,
          filterLabel: `Driver shifts (${row.driverCount})`,
          trips: row.driverTrips,
        });
        return;
      }
      if (mode === 'all_guided') {
        setDrilldown({
          guideName: row.displayName,
          initials: row.initials,
          filterLabel: `All guided trips (${row.totalGuided})`,
          trips: row.guidedTrips,
        });
        return;
      }
      const def = TRIP_TYPE_BY_ID[mode];
      const matching = row.guidedTrips.filter((t) => t.tripType === mode);
      setDrilldown({
        guideName: row.displayName,
        initials: row.initials,
        filterLabel: `${def.label} (${matching.length})`,
        trips: matching,
      });
    },
    []
  );

  const renderSortIcon = (col: SortColumn) => {
    if (sortCol !== col) {
      return <ArrowUpDown size={12} color="#475569" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp size={12} color="#F97316" />
    ) : (
      <ArrowDown size={12} color="#F97316" />
    );
  };

  const includesFutureDates = Boolean(endDateIso && endDateIso > todayIso);

  return (
    <div className="ts-page">
      <style>{DESKTOP_CSS}</style>

      <div className="ts-container">
        {/* Header Bar */}
        <header className="ts-topbar">
          <div className="ts-title-group">
            <div className="ts-title-row">
              <span className="ts-brand-dot" />
              <h1 className="ts-h1">Guide Trip Statistics</h1>
              {seasonData && seasonData.availableTabs.length > 1 ? (
                <select
                  aria-label="Schedule sheet tab"
                  className="ts-select"
                  value={selectedTab}
                  onChange={(e) => {
                    const nextTab = e.target.value;
                    setSelectedTab(nextTab);
                    void loadSeason({ tab: nextTab, resetRange: true });
                  }}
                >
                  {seasonData.availableTabs.map((tab) => (
                    <option key={tab} value={tab}>
                      {tab}
                    </option>
                  ))}
                </select>
              ) : seasonData ? (
                <span className="ts-tab-badge">{seasonData.tabUsed}</span>
              ) : null}
            </div>
            <p className="ts-subtitle">
              Tromsø Outdoor schedule breakdown by guide and trip type
              {seasonData?.syncedAt
                ? ` · Synced ${new Date(seasonData.syncedAt).toLocaleTimeString('en-GB', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : ''}
            </p>
          </div>

          <div className="ts-actions">
            <a href="/" className="ts-btn ts-btn-ghost" title="Back to TO Guides app">
              <ExternalLink size={14} color="#94A3B8" />
              Guide App
            </a>
            <button
              type="button"
              className="ts-btn"
              disabled={loading || refreshing}
              onClick={() => void loadSeason({ tab: selectedTab || undefined, force: true, resetRange: false })}
            >
              <RefreshCw size={14} color="#CBD5E1" />
              {refreshing ? 'Refreshing…' : 'Refresh Live'}
            </button>
            <button
              type="button"
              className="ts-btn"
              disabled={!aggregated || filteredAndSortedRows.length === 0}
              onClick={() => void handleCopyTsv()}
              title="Copy tab-separated table to paste directly into Excel or Google Sheets"
            >
              {copiedNotice ? (
                <>
                  <Check size={14} color="#4ADE80" />
                  Copied
                </>
              ) : (
                <>
                  <Copy size={14} color="#CBD5E1" />
                  Copy Table
                </>
              )}
            </button>
            <button
              type="button"
              className="ts-btn ts-btn-primary"
              disabled={!aggregated || filteredAndSortedRows.length === 0}
              onClick={handleExportCsv}
            >
              <Download size={14} color="#0B0D10" />
              Export CSV
            </button>
          </div>
        </header>

        {/* Controls Panel */}
        <section className="ts-panel">
          <div className="ts-controls-row">
            <div className="ts-date-group">
              <Calendar size={16} color="#F97316" />
              <label className="ts-date-field">
                <span className="ts-date-label">From</span>
                <input
                  type="date"
                  className="ts-date-input"
                  value={startDateIso}
                  min={seasonData?.minDateIso ?? undefined}
                  max={endDateIso || seasonData?.maxDateIso || undefined}
                  onChange={(e) => {
                    setStartDateIso(e.target.value);
                    setActivePreset('custom');
                  }}
                />
              </label>
              <label className="ts-date-field">
                <span className="ts-date-label">To</span>
                <input
                  type="date"
                  className="ts-date-input"
                  value={endDateIso}
                  min={startDateIso || seasonData?.minDateIso || undefined}
                  max={seasonData?.maxDateIso ?? undefined}
                  onChange={(e) => {
                    setEndDateIso(e.target.value);
                    setActivePreset('custom');
                  }}
                />
              </label>

              {seasonData && seasonData.availableMonths.length > 0 && (
                <select
                  aria-label="Jump to month"
                  className="ts-select"
                  value={selectedMonthValue}
                  onChange={(e) => handleJumpMonth(e.target.value)}
                >
                  <option value="">Jump to month…</option>
                  {seasonData.availableMonths.map((ym) => (
                    <option key={ym} value={ym}>
                      {formatMonthLabel(ym)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="ts-presets">
              {(
                [
                  ['season_to_date', 'Season to Date'],
                  ['this_month', 'This Month'],
                  ['last_month', 'Last Month'],
                  ['last_30_days', 'Last 30d'],
                  ['last_7_days', 'Last 7d'],
                  ['full_season', 'Full Season'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`ts-pill ${activePreset === id ? 'ts-pill-active' : ''}`}
                  disabled={!seasonData}
                  onClick={() => applyPreset(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="ts-controls-row">
            <div className="ts-search-wrap">
              <Search size={14} color="#64748B" />
              <input
                type="text"
                className="ts-search-input"
                placeholder="Filter by guide name or initials…"
                value={guideSearch}
                onChange={(e) => setGuideSearch(e.target.value)}
              />
              {guideSearch && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setGuideSearch('')}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                  }}
                >
                  <X size={14} color="#94A3B8" />
                </button>
              )}
            </div>

            <div className="ts-toggles">
              <label className={`ts-toggle-label ${showDriverColumn ? 'checked' : ''}`}>
                <input
                  type="checkbox"
                  className="ts-toggle-checkbox"
                  checked={showDriverColumn}
                  onChange={(e) => setShowDriverColumn(e.target.checked)}
                />
                Include Driver column
              </label>

              <label className="ts-toggle-label">
                <input
                  type="checkbox"
                  className="ts-toggle-checkbox"
                  checked={hideEmptyColumns}
                  onChange={(e) => setHideEmptyColumns(e.target.checked)}
                />
                <SlidersHorizontal size={13} color="#94A3B8" />
                Hide empty trip types
              </label>

              {includesFutureDates && (
                <span className="ts-future-chip">Includes scheduled future dates</span>
              )}
            </div>
          </div>
        </section>

        {/* Summary KPI Strip */}
        {aggregated && !loading && !error && (
          <section className="ts-kpi-grid">
            <div className="ts-kpi-card">
              <span className="ts-kpi-label">Total Guide-Trips</span>
              <span className="ts-kpi-value" style={{ color: '#FB923C' }}>
                {aggregated.grandTotalGuided}
              </span>
              <span className="ts-kpi-sub">
                Across {aggregated.uniqueGuidedTours} unique scheduled tours
              </span>
            </div>

            <div className="ts-kpi-card">
              <span className="ts-kpi-label">Active Guides</span>
              <span className="ts-kpi-value">{aggregated.rows.length}</span>
              <span className="ts-kpi-sub">
                {aggregated.rows.length > 0
                  ? `Avg ${(aggregated.grandTotalGuided / aggregated.rows.length).toFixed(
                      1
                    )} guided trips per guide`
                  : 'No guides assigned in range'}
              </span>
            </div>

            <div className="ts-kpi-card">
              <span className="ts-kpi-label">Most Frequent Trip</span>
              <span className="ts-kpi-value" style={{ fontSize: 20, marginTop: 4 }}>
                {topTripType ? topTripType.def.label : '—'}
              </span>
              <span className="ts-kpi-sub">
                {topTripType && aggregated.grandTotalGuided > 0
                  ? `${topTripType.count} guide-trips (${Math.round(
                      (topTripType.count / aggregated.grandTotalGuided) * 100
                    )}%)`
                  : 'No trips in selected period'}
              </span>
            </div>

            <div className="ts-kpi-card">
              <span className="ts-kpi-label">Driver Shifts</span>
              <span className="ts-kpi-value" style={{ color: '#38BDF8' }}>
                {aggregated.grandTotalDriver}
              </span>
              <span className="ts-kpi-sub">
                {aggregated.uniqueDriverTours} tours with separate driver
                {!showDriverColumn && aggregated.grandTotalDriver > 0 ? ' (toggle to show col)' : ''}
              </span>
            </div>
          </section>
        )}

        {/* Main Table */}
        <section className="ts-table-card">
          {loading ? (
            <div className="ts-loading">
              <div className="ts-spinner" />
              Loading full season from Google Sheets…
            </div>
          ) : error ? (
            <div className="ts-error">
              <p style={{ margin: '0 0 12px', fontWeight: 700 }}>Could not load schedule data</p>
              <p style={{ margin: '0 0 16px', color: '#94A3B8' }}>{error}</p>
              <button
                type="button"
                className="ts-btn ts-btn-primary"
                onClick={() => void loadSeason({ tab: selectedTab || undefined, force: true })}
              >
                Retry
              </button>
            </div>
          ) : filteredAndSortedRows.length === 0 ? (
            <div className="ts-empty">
              <Users size={28} color="#475569" />
              <p style={{ margin: '10px 0 4px', fontWeight: 700, color: '#CBD5E1' }}>
                No guided trips found for this period
              </p>
              <p style={{ margin: 0 }}>
                Try widening the date range or clicking <strong>Full Season</strong>.
              </p>
            </div>
          ) : (
            <>
              <div className="ts-table-scroll">
                <table className="ts-table">
                  <thead>
                    <tr>
                      <th className="ts-col-guide" onClick={() => handleSort('guide')}>
                        <span className="ts-th-inner">
                          Guide {renderSortIcon('guide')}
                        </span>
                      </th>

                      {visibleTypes.map((def) => (
                        <th
                          key={def.id}
                          title={`Sort by ${def.label}`}
                          onClick={() => handleSort(def.id)}
                        >
                          <span className="ts-th-inner">
                            <span
                              className="ts-type-dot"
                              style={{ backgroundColor: def.accentHex }}
                            />
                            {def.shortLabel}
                            {renderSortIcon(def.id)}
                          </span>
                        </th>
                      ))}

                      <th
                        className="ts-col-total"
                        title="Total guided trips (excludes driver-only shifts)"
                        onClick={() => handleSort('total')}
                      >
                        <span className="ts-th-inner">
                          Total {renderSortIcon('total')}
                        </span>
                      </th>

                      {showDriverColumn && (
                        <th
                          className="ts-col-driver"
                          title="Separate driver-only assignments"
                          onClick={() => handleSort('driver')}
                        >
                          <span className="ts-th-inner">
                            Driver {renderSortIcon('driver')}
                          </span>
                        </th>
                      )}
                    </tr>
                  </thead>

                  <tbody>
                    {filteredAndSortedRows.map((row) => (
                      <tr key={row.guideId}>
                        <td className="ts-col-guide">
                          <div
                            className="ts-guide-cell"
                            role="button"
                            tabIndex={0}
                            title="Click to inspect every trip for this guide"
                            onClick={() =>
                              openGuideDrilldown(
                                row,
                                row.totalGuided > 0 ? 'all_guided' : 'driver'
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openGuideDrilldown(
                                  row,
                                  row.totalGuided > 0 ? 'all_guided' : 'driver'
                                );
                              }
                            }}
                          >
                            <div className="ts-guide-name-wrap">
                              <span className="ts-guide-name">{row.displayName}</span>
                              <span className="ts-guide-meta">
                                {row.guidedDays} active {row.guidedDays === 1 ? 'day' : 'days'}
                                {row.totalPaxGuided > 0 ? ` · ${row.totalPaxGuided} pax` : ''}
                              </span>
                            </div>
                            {row.initials ? (
                              <span className="ts-initials-badge">{row.initials}</span>
                            ) : null}
                          </div>
                        </td>

                        {visibleTypes.map((def) => {
                          const count = row.countsByType[def.id] ?? 0;
                          const intensity = count > 0 ? Math.min(0.24, 0.05 + (count / maxCellCount) * 0.19) : 0;
                          return (
                            <td
                              key={def.id}
                              style={
                                count > 0
                                  ? { backgroundColor: `rgba(249, 115, 22, ${intensity.toFixed(3)})` }
                                  : undefined
                              }
                            >
                              {count > 0 ? (
                                <button
                                  type="button"
                                  className="ts-num-btn"
                                  title={`View ${count} ${def.label} trip${count === 1 ? '' : 's'} for ${row.displayName}`}
                                  onClick={() => openGuideDrilldown(row, def.id)}
                                >
                                  {count}
                                </button>
                              ) : (
                                <span className="ts-zero">·</span>
                              )}
                            </td>
                          );
                        })}

                        <td className="ts-col-total">
                          {row.totalGuided > 0 ? (
                            <button
                              type="button"
                              className="ts-num-btn ts-total-btn"
                              title={`View all ${row.totalGuided} guided trips for ${row.displayName}`}
                              onClick={() => openGuideDrilldown(row, 'all_guided')}
                            >
                              {row.totalGuided}
                            </button>
                          ) : (
                            <span className="ts-zero">0</span>
                          )}
                        </td>

                        {showDriverColumn && (
                          <td className="ts-col-driver">
                            {row.driverCount > 0 ? (
                              <button
                                type="button"
                                className="ts-num-btn ts-driver-btn"
                                title={`View ${row.driverCount} driver shifts for ${row.displayName}`}
                                onClick={() => openGuideDrilldown(row, 'driver')}
                              >
                                {row.driverCount}
                              </button>
                            ) : (
                              <span className="ts-zero">·</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>

                  <tfoot>
                    <tr>
                      <td className="ts-col-guide">
                        Total ({filteredAndSortedRows.length}{' '}
                        {filteredAndSortedRows.length === 1 ? 'guide' : 'guides'})
                      </td>
                      {visibleTypes.map((def) => (
                        <td key={def.id}>
                          {filteredTotals.byType[def.id] > 0 ? (
                            filteredTotals.byType[def.id]
                          ) : (
                            <span className="ts-zero">0</span>
                          )}
                        </td>
                      ))}
                      <td className="ts-col-total">{filteredTotals.guided}</td>
                      {showDriverColumn && (
                        <td className="ts-col-driver">{filteredTotals.driver}</td>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="ts-footnote">
                <span>
                  Click any guide or number to inspect the exact sheet rows behind it. Co-guided
                  tours count 1 trip per assigned guide; cancelled, red-closed, and strikethrough
                  cells are excluded.
                </span>
                <span>
                  Range: {startDateIso || '—'} → {endDateIso || '—'}
                </span>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Drill-down Drawer */}
      {drilldown && (
        <div
          className="ts-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setDrilldown(null)}
        >
          <div className="ts-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="ts-drawer-head">
              <div>
                <h2 className="ts-drawer-title">
                  {drilldown.guideName}
                  {drilldown.initials ? ` (${drilldown.initials})` : ''}
                </h2>
                <p className="ts-drawer-sub">
                  {drilldown.filterLabel} · {startDateIso} → {endDateIso}
                </p>
              </div>
              <button
                type="button"
                className="ts-btn"
                aria-label="Close trip list"
                onClick={() => setDrilldown(null)}
              >
                <X size={16} color="#CBD5E1" />
                Close
              </button>
            </div>

            <div className="ts-drawer-body">
              {drilldown.trips.length === 0 ? (
                <div className="ts-empty">No matching trips.</div>
              ) : (
                drilldown.trips.map((trip) => {
                  const typeDef = TRIP_TYPE_BY_ID[trip.tripType];
                  const statusBadge = statusBadgeColors(trip.statusColor);
                  return (
                    <div key={`${trip.tourId}-${trip.role}`} className="ts-trip-card">
                      <div className="ts-trip-top">
                        <span className="ts-trip-date">
                          {formatShortDate(trip.dateIso)}
                          {trip.startTimeLabel ? ` · ${trip.startTimeLabel}` : ''}
                        </span>
                        <div className="ts-trip-badges">
                          <span
                            className="ts-badge"
                            style={{
                              backgroundColor: `${typeDef.accentHex}22`,
                              color: typeDef.accentHex,
                            }}
                          >
                            {typeDef.label}
                          </span>
                          <span
                            className="ts-badge"
                            style={{
                              backgroundColor:
                                trip.role === 'driver'
                                  ? 'rgba(56, 189, 248, 0.16)'
                                  : statusBadge.bg,
                              color: trip.role === 'driver' ? '#38BDF8' : statusBadge.fg,
                            }}
                          >
                            {trip.role === 'driver' ? 'Driver' : statusBadge.label}
                          </span>
                        </div>
                      </div>

                      <div className="ts-trip-name">
                        {trip.tourName}
                        <span style={{ color: '#64748B', fontWeight: 500, fontSize: 12 }}>
                          {' '}
                          · {trip.sheetColumnHeader}
                        </span>
                      </div>

                      <div className="ts-trip-meta">
                        {trip.guestCount > 0 && <span>Guests: {trip.guestCount} pax</span>}
                        {trip.coGuides.length > 0 && (
                          <span>
                            {trip.role === 'driver' ? 'Guides' : 'Co-guides'}:{' '}
                            {trip.coGuides.join(', ')}
                          </span>
                        )}
                        {trip.role === 'guide' && trip.drivers.length > 0 && (
                          <span>Driver: {trip.drivers.join(', ')}</span>
                        )}
                      </div>

                      {trip.rawText ? (
                        <div className="ts-trip-raw">Sheet cell: {trip.rawText}</div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
