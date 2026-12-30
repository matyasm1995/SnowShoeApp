# TO Guides (SnowShoeApp)

Cross-platform **Android (Expo SDK 52) + Web/iOS PWA** guiding app for Tromsø Outdoor.
- Live Web PWA: `https://to-guides.pages.dev` (Cloudflare Pages + Functions in `functions/api/`)
- Backend: Google Apps Script (`Code.gs`) + Firebase Web Push (`public/sw.js`)

## Platform & UI Rules
- Keep changes compatible with both Android and Web/iOS PWA; use `Platform.OS` or `*.web.ts`/`*.web.tsx` overrides when platform-specific.
- Theme (`src/theme.ts`): dark slate `#0B0D10` background, `#15181E` cards, `#F97316` accent, `#38BDF8` ice blue.
- Glove-friendly touch targets: `>= 52×52` dp (use `touchTarget` from `src/theme.ts`).
- Prefer strict, production-ready TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`). No TODO placeholders.

## Repo Map
- `App.tsx`: Root bottom tabs (`Schedule`, `Weather`, `Roster`, `FieldGuide`, `Settings`), `EmergencyHelp` modal, and web URL linking.
- `src/screens/`: App screens (large files — read line ranges only).
- `src/services/`: API, sheet sync, weather, road status, morning briefing, push notifications, AsyncStorage (`persistence.ts`).
- `src/context/`: `ActiveTourContext.tsx`, `TrackingContext.tsx`.
- `src/utils/`: Pure TS parsers, pacing math, ski sizing, GPS filtering, roster merge. Unit tests live in `src/utils/__tests__/`.
- `src/data/`: Static routes, weather spots, checklists, release notes, bundled guide manual.
- `functions/api/`: Cloudflare Pages ESM endpoints (`forecast.js`, `avalanche.js`, `metalerts.js`, `roads.js`, `calendar.ics.js`, `activity.gpx.js`, `route.gpx.js`).
- `public/sw.js` & `scripts/patch-web-pwa.js`: PWA service worker (offline shell + FCM push) and post-export patcher (`_headers`, `_redirects`, meta tags).
- `Code.gs`: Google Apps Script backend (~5,676 lines), deployed manually via `.github/workflows/deploy-gas.yml`.

## Branches & CI/CD
- Develop on `v2.0`. Never merge to `main` directly unless explicitly asked.
- `.github/workflows/ci.yml`: Runs `pnpm check` and `pnpm build:web` on pushes/PRs to `v2.0` and `main`.
- `.github/workflows/eas-ota.yml`: Manual release workflow merging `v2.0` → `main` (Cloudflare Pages deploy) and publishing Android EAS OTA updates.
- `.github/workflows/deploy-gas.yml`: Manual Google Apps Script deploy via `clasp`.
- CI workflows pin `pnpm@9`; when changing dependencies (`package.json` / `pnpm-lock.yaml`), run `npx -y pnpm@9` to keep `pnpm-lock.yaml` compatible with `--frozen-lockfile`.

## Token-Saving & Editing Rules
- **Large files (>500 lines)**: `Code.gs`, `googleSheetsService.ts`, `ScheduleScreen.tsx`, `RosterScreen.tsx`, `TripStatsScreen.web.tsx`, `TourOverviewScreen.tsx`, `WeatherScreen.tsx`, `TrackingContext.tsx`. Search with `rg` first and read narrow line ranges (`StartLine`/`EndLine`) instead of loading whole files.
- **Verification**: Do NOT run checks after every individual file edit. Run `pnpm check` **once** after finishing a logical task (runs `tsc --noEmit`, JS/GS syntax checks, and `vitest run --reporter=dot`).
- **Web builds**: Do NOT run `pnpm build:web` for routine edits; only run it when touching web bundling/PWA files (`app.config.js`, `scripts/patch-web-pwa.js`, `public/sw.js`, web entry/linking). CI validates `pnpm build:web` on push.
- **Unit tests**: When fixing bugs or modifying pure logic in `src/utils/`, add or update a fast Vitest test in `src/utils/__tests__/`. Keep unit tests Node-only (do not import `react-native`).

## Git & Push Rules (Remote Antigravity)
- After completing and verifying a task (`pnpm check` passing), commit and push to the current branch (`v2.0`) **once** unless asked not to push.
- Do NOT make separate tool turns for `git status`, `git diff`, `git add`, `git commit`, and `git push`. Chain once with explicit paths:
  `git add <files> && git commit -m "<concise message>" && git push`
- Avoid dumping large `git diff` outputs into conversation context.
