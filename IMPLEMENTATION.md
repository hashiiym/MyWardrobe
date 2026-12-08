# My Wardrobe — Implementation Checklist

**Status:** Phase 1, Phase 2, and Phase 3 Complete  
**Visual Reference:** `public/assets/reference/approved-ui.png`  
**Brand Name:** My Wardrobe (legacy FitCast name retired everywhere)

---

## Phase 1 — UI Foundation, Assets & Reference-Accurate Website

| Module | Scope | Visual Impl | Functional / QA Verification | Notes |
|---|---|---|---|---|
| **1.1 Workspace & inputs** | Inspect repo & reference, preserve `docs/ASSETS.md`, scaffold Next.js App Router + TS strict + Tailwind v4, create `docs/ASSET_MAP.md` | [x] | [x] | Next 16.5, React 19.3.1, Tailwind v4, Motion 15, Lucide, Zod, Geist |
| **1.2 Design system** | CSS custom tokens (`#050505`, `#0E0E10`, glass hairlines), self-hosted Geist & Geist Mono fonts, angular M & wordmark lockup, glass cards, pill buttons, focus/reduced-motion | [x] | [x] | Self-hosted `geist` package avoids Google Fonts network dependency |
| **1.3 Responsive shell** | Routes (`/`, `/studio`, `/wardrobe`, `/wardrobe/add`, `/wardrobe/[id]`, `/plan`, `/settings`), mobile 4-tab bottom bar + safe area, desktop compact top nav, Welcome & Setup onboarding + isolated Demo Mode | [x] | [x] | Verified at `320px`, `390px`, `768px`, `1440px` with zero horizontal overflow |
| **1.4 Studio & Preview UI** | Vertically stacked independent TOP & BOTTOM decks (`motion/react` spring 340/30, horizontal drag tilt, snap-back, wraparound, `touch-action: pan-y`), lock toggles, mono counters, white Best Combo CTA, keyboard & accessible picker, no arrows/chevrons, vertical Outfit Preview dialog | [x] | [x] | Independent TOP swipe verified; TOP lock honored by Best Combo; TOP above BOTTOM on `390px` and `1440px` |
| **1.5 Remaining screens** | Scanner shell (no fake capture), Processing stages UI, Review form UI, Wardrobe grid & `[id]` detail, Weekly Plan (MON–SAT), Settings (no fake offline toggle), true empty states & Phase 1 honest boundaries | [x] | [x] | Empty real inventory by default; demo mode isolated |
| **1.6 Visual QA** | `lint`, `typecheck`, `build`, Playwright Chromium screenshots at `390px`, `320px`, `768px`, `1440px` (demo filled + real empty) in `docs/qa/phase-1/`, side-by-side comparison vs `approved-ui.png`, fix deviations | [x] | [x] | Fixed duplicate M in `BrandMark`, improved stacked deck edge visibility, layered desktop Welcome hero |

---

## Phase 2 — Core Functionality, Garment Pipeline & Outfit Intelligence

| Module | Scope | Impl | Verified | Notes |
|---|---|---|---|---|
| **2.1 Data layer** | Dexie v1 schema (`src/lib/storage/db.ts`), repository adapter (`src/lib/storage/wardrobeRepo.ts`), backup module (`src/lib/storage/backup.ts`), `WardrobeSessionProvider` object URL lifecycle & isolated Demo Mode | [x] | [x] | All CRUD isolated behind `wardrobeRepo.ts`; unit tested via `fake-indexeddb` + browser reload |
| **2.2 Manual wardrobe flow** | File validation (20 MB cap, MIME/decode), editable Review form, explicit Save to Wardrobe, Wardrobe search/filter/sort, `/wardrobe/[id]` edit & delete reconciliation | [x] | [x] | Uploaded fixture images survive reload; deletion clears future plan slots & locks while preserving wear snapshots |
| **2.3 Camera & segmentation** | Permission-aware rear `getUserMedia` (`environment`), multi-camera switch, capability-checked torch, track cleanup, lazy `@imgly/background-removal`, alpha trim + 800px max PNG + foreground hex extraction + `"Keep Original Photo"` fallback | [x] | [x] | Permission denial & CDN-blocked fallback verified in Chromium E2E; hardware camera & live CDN WASM weight download not exercised in headless CI |
| **2.4 Optional vision tagging** | Explicit consent dialog (`allowVisionTagging`), `POST /api/scan-garment` (magic-byte check, 2 MB cap, rate limiter, `@google/genai` primary / `groq-sdk` fallback, Zod output validation, manual-only fallback) | [x] | [x] | Missing-key (`503 TAGGING_UNAVAILABLE`), invalid-image (`400 INVALID_IMAGE`), and schema tests pass; live Gemini/Groq calls not executed (no keys configured) |
| **2.5 Studio integration** | Real IndexedDB decks, persisted selections & locks, pure local harmony engine (`src/lib/harmony/engine.ts`), exact-inventory `findBestCombo`, Outfit Preview | [x] | [x] | Unit tested (8 tests) + verified in Playwright E2E with real uploaded items |
| **2.6 Weekly planning & wear** | Date-keyed Mon–Sat planner (`src/lib/dates.ts`), `generateWeek`, idempotent `markWorn`, conflict replace confirmation, `undoWear` recomputing wear stats | [x] | [x] | Unit tested (`storage.test.ts`, `harmony.test.ts`) + Playwright E2E verified |
| **2.7 Regression QA** | End-to-end upload → review → save → reload → swipe → lock → Best Combo → preview → mark worn → plan week → delete reconciliation; visual check against Phase 1/reference | [x] | [x] | Screenshots saved in `docs/qa/phase-2/` |

---

## Phase 3 — PWA, Data Safety, Optimization & Production Readiness

| Module | Scope | Impl | Verified | Notes |
|---|---|---|---|---|
| **3.1 Settings & data safety** | Versioned JSON backup export/import UI, invalid import rejection, storage usage estimate, persistent storage request (`navigator.storage.persist`), clear wear history & full reset confirmations, capability-aware install modal | [x] | [x] | Export → invalid import guard → full reset → valid import restoration verified in `tests/e2e/phase3.spec.ts` |
| **3.2 PWA** | Web App Manifest (`src/app/manifest.ts`) with supplied icons (`192`, `512`, `maskable`, `apple-touch-icon`, `favicon`), production-only `ServiceWorkerRegister`, `public/sw.js` + `public/offline.html` | [x] | [x] | Verified `/studio` reload & core route navigation offline with real IndexedDB content; `blob:` and `/api/` excluded from SW interception |
| **3.3 Performance & accessibility** | Deferred `URL.revokeObjectURL` cleanup on route transitions, `loading="lazy"` + `decoding="async"` grid thumbnails, lazy dynamic `@imgly/background-removal` import, Escape-to-close on all dialogs, keyboard `ArrowLeft`/`ArrowRight` on focused Studio deck | [x] | [x] | Keyboard selection verified in `phase3.spec.ts`; zero legacy `FitCast` strings in `src/` or `public/` |
| **3.4 Final visual regression** | Multi-viewport checks (`320px`, `390px`, `768px`, `1440px`) confirming zero horizontal overflow, zero broken images, vertical TOP-above-BOTTOM decks, and screenshots in `docs/qa/phase-3/` | [x] | [x] | Side-by-side verified against Phase 1 and `approved-ui.png` |
| **3.5 Production QA & handoff** | Full `typecheck`, `lint`, `test`, `build`, `playwright test`, updated `README.md` & `IMPLEMENTATION.md` | [x] | [x] | All checks passing after final code edit |

### Phase 3 Verification Log
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors)
- `npm run lint` (`eslint .`): **PASS** (0 errors, 0 warnings)
- `npm test` (`vitest run`): **PASS** — 3 test files, 15/15 tests passed (`harmony.test.ts`, `storage.test.ts`, `vision-api.test.ts`)
- `npm run build` (`next build`): **PASS** (all 10 App Router routes including `/manifest.webmanifest` and dynamic `/api/scan-garment`)
- `npx playwright test` (against `next start -H 127.0.0.1 -p 3099`): **PASS** — 3/3 E2E specs passed in 44.9s:
  - `tests/e2e/phase2.spec.ts`: Full local-first upload → reload → swipe → lock → Best Combo → Preview → Mark Worn → Plan Week → Delete reconciliation (0 console errors)
  - `tests/e2e/phase3.spec.ts` (Test 1): Manifest check, backup export, invalid import safety, full reset, backup restore after reload, SW registration, offline Studio reload & `/wardrobe`/`/plan`/`/settings` navigation with IndexedDB retained, and uncached `POST /api/scan-garment` offline check
  - `tests/e2e/phase3.spec.ts` (Test 2): Keyboard `ArrowLeft`/`ArrowRight` on focused deck, zero horizontal overflow & zero broken images across `320`, `390`, `768`, `1440`px, `TOP` above `BOTTOM` at all viewports, and 0 console errors.
- **Screenshots Captured (`docs/qa/phase-3/`):** `studio-390.png`, `wardrobe-390.png`, `plan-390.png`, `settings-390.png`, `studio-1440.png`, `wardrobe-1440.png`, `plan-1440.png`, `settings-1440.png`.

### Known Hardware, Provider & Licensing Boundaries
- **Physical Camera / Torch Hardware:** Headless Chromium verified `NotAllowedError` permission denial and file-upload fallback; live rear camera hardware and torch constraints were not run on a physical mobile device.
- **Live Segmentation Weights & Vision APIs:** E2E tests blocked `staticimgly.com` to test deterministic offline/CDN failure recovery (`"Keep Original Photo"`), and no `GEMINI_API_KEY` / `GROQ_API_KEY` was supplied to test live provider calls (missing-key `503 TAGGING_UNAVAILABLE` and schema validation passed).
- **Segmentation License:** `@imgly/background-removal` v1.7.0 is **AGPL-3.0** (`node_modules/@imgly/background-removal/LICENSE.md`); review source-disclosure requirements before public network hosting.
