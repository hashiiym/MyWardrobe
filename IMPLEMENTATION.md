# My Wardrobe — Implementation Checklist

**Status:** Phases 1–4 Complete (Awaiting Owner Review; not deployed/pushed in Phase 4)  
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
- **Live Segmentation Weights & Vision APIs:** E2E tests blocked `staticimgly.com` to test deterministic offline/CDN failure recovery (`"Keep Original Photo"`), and no live provider keys were exercised in CI (missing-key `503 TAGGING_UNAVAILABLE`, fail-closed `503 QUOTA_UNAVAILABLE`, and mocked provider quota tests passed).
- **Segmentation License:** `@imgly/background-removal` v1.7.0 is **AGPL-3.0** (`node_modules/@imgly/background-removal/LICENSE.md`); permissive `onnxruntime-web` (MIT) + `ISNET` (MIT) alternative documented in `SECURITY_AUDIT.md`.

---

## Phase 4 — Production Hardening

| Module | Scope | Impl | Verified | Notes |
|---|---|---|---|---|
| **4.1 API Quota & Security** | Distributed Upstash/KV REST rate limiter (`src/lib/vision/quota.ts`), configurable 20/day global cap + per-client limits, atomic counting including fallback attempts, fail-closed production mode, origin & optional `VISION_OWNER_TOKEN` auth, SHA-256 fingerprint cache + concurrent coalescing, `AbortSignal` cancellation + `maxRetries: 0`, sanitized diagnostics (`src/lib/vision/diagnostics.ts`) | [x] | [x] | Tested via `tests/unit/vision-api.test.ts` (8 tests) & `tests/e2e/phase4.spec.ts`; **live Upstash/Gemini/Groq network calls not run in CI** |
| **4.2 PWA Reliability** | Build-versioned SW cache (`?v=NEXT_PUBLIC_APP_BUILD_ID`), non-intrusive waiting-SW update flow in Settings, prefix-scoped cache cleanup (`my-wardrobe-*`), dynamic `/wardrobe/[id]` offline fallback, IndexedDB preserved across updates | [x] | [x] | Verified in `tests/e2e/phase3.spec.ts` & `tests/e2e/phase4.spec.ts` (foreign cache & IndexedDB preserved) |
| **4.3 Storage & Scanner Reliability** | Strict backup image MIME + magic-byte + binary dimension validation, unique IDs/dates/Monday alignment & cross-record validation before DB write, wear stats recalculated from `wearEvents`, camera `getUserMedia` race-condition & `visibilitychange`/`pagehide` cleanup, chroma-weighted dominant color clustering, visible settings persistence errors, low-memory (`deviceMemory <= 2`) pre-scale & canvas release | [x] | [x] | Verified via `tests/unit/storage.test.ts`, `tests/unit/color-extraction.test.ts`, and `tests/e2e/phase4.spec.ts` |
| **4.4 Licensing & Dependency Security** | `package-lock.json` license inventory, AGPL-3.0 review & MIT `onnxruntime-web` + `ISNET` alternative documented, project license untouched, git history secret scan (`0` findings), `npm audit` reviewed (`@imgly/background-removal` nested `zod@3.x` advisory documented), security headers (`CSP`, `Permissions-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `HSTS`) in `next.config.ts` | [x] | [x] | Documented in `SECURITY_AUDIT.md`; headers verified in `tests/e2e/phase4.spec.ts` |
| **4.5 Regression Testing & Audit Docs** | Added unit & E2E regression suites; ran full `typecheck`, `lint`, `test`, `build`, `test:e2e`; created `SECURITY_AUDIT.md` | [x] | [x] | All Phase 2, 3, and 4 checks pass with exact approved UI preserved |

### Phase 4 Verification Log
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors)
- `npm run lint` (`eslint .`): **PASS** (0 errors, 0 warnings)
- `npm test` (`vitest run`): **PASS** — 4 test files, 21/21 tests passed:
  - `tests/unit/color-extraction.test.ts` (2 tests)
  - `tests/unit/harmony.test.ts` (8 tests)
  - `tests/unit/storage.test.ts` (3 tests — including spoofed PNG rejection, broken cross-record WeekPlan reference rejection, and wear stat recalculation)
  - `tests/unit/vision-api.test.ts` (8 tests — including cross-origin 403, owner token 401/200, fail-closed production 503, atomic 20/day + fallback counting 429, concurrent deduplication & fingerprint cache reuse)
- `npm run build` (`next build`): **PASS** (all 10 App Router routes)
- `npm run test:e2e` (`playwright test` against `next start -H 127.0.0.1 -p 3099`): **PASS** — 5/5 E2E tests passed in 35.7s (`phase2.spec.ts`, `phase3.spec.ts` x2, `phase4.spec.ts` x2)
- `npm audit`: `2 high` in nested `node_modules/@imgly/background-removal/node_modules/zod` (`GHSA-mrhx-c7xc-m3w5`); assessed & documented in `SECURITY_AUDIT.md`.
### Phase 4B — Critical Fixes & Production Verification

| Module | Scope | Impl | Verified | Notes |
|---|---|---|---|---|
| **4B.1 Camera Reliability** | Progressive constraint fallback (`1280x1600` → `1280x720` → `facingMode` → `video:true`), `waitForVideoDimensions` (`videoWidth > 0`), distinct `NotAllowedError` / `NotReadableError` / `OverconstrainedError` / `NotFoundError` recovery + **Retry Camera**, separate native camera input (`capture="environment"`) + independent gallery upload, duplicate-init guard | [x] | [x] | Verified in `tests/e2e/phase4.spec.ts` using canvas `captureStream()` + mocked `OverconstrainedError`/`NotReadableError` + `NotAllowedError` |
| **4B.2 Distributed Atomic Quota** | True atomic Redis Lua `EVAL` (`LUA_RESERVE_DAILY`, `LUA_CLIENT_LIMITS`), strict 20/day cap counting Gemini + Groq fallback, conservative abort accounting (no refunds), distributed `SET NX` in-flight lock + 24h fingerprint cache, no Vercel in-memory bypass | [x] | [x] | Verified in `tests/unit/vision-api.test.ts` (25 concurrent requests against mocked Upstash Lua `EVAL`, fail-closed on `VERCEL=1`, abort non-refund) |
| **4B.3 Segmentation & Licensing** | Audited `@imgly/background-removal` (AGPL-3.0 + nested `zod@3.x` advisory) and evaluated `BiRefNet` (224MB+/DIS5K), `DIS`/`IS-Net` (DIS5K), `RMBG-1.4` (non-commercial), `MODNet` (portrait-only) | [x] | [x] | Documented licensing/size blocker in `SECURITY_AUDIT.md`; no unapproved license or dependency break |
| **4B.4 Production Env & Privacy** | Verified Gemini (`gemini-3.8-flash`/`3.6-flash`) & Groq vision docs, updated `.env.example` & `README.md` with Upstash Free Tier + Vercel setup & Redis metadata privacy | [x] | [x] | No paid services enabled; secrets kept server-only |
| **4B.5 Final Regression & Checklist** | Ran `typecheck`, `lint`, `test` (22/22), `build`, `test:e2e` (6/6); prepared physical-device verification checklist below | [x] | [x] | Ready for owner physical-device test & explicit deploy approval |

### Phase 4B Verification Log
- `npm run typecheck`: **PASS** (0 errors)
- `npm run lint`: **PASS** (0 errors, 0 warnings)
- `npm test` (`vitest run`): **PASS** — 4 files, **22/22 unit tests passed** (`color-extraction.test.ts` 2, `harmony.test.ts` 8, `storage.test.ts` 3, `vision-api.test.ts` 9)
- `npm run build`: **PASS** (all 10 App Router routes)
- `npm run test:e2e` (`playwright test` against `next start -H 127.0.0.1 -p 3099`): **PASS** — **6/6 E2E tests passed** in 26.9s (`phase2.spec.ts` 1, `phase3.spec.ts` 2, `phase4.spec.ts` 3)

### Physical-Device Verification Checklist (Owner Manual Verification Required)
1. **Android Chrome (`https://mywardrobeos.vercel.app`):**
   - [ ] Tap `Wardrobe → + → Photo` and confirm rear camera live preview renders (not black) and captures a garment photo.
   - [ ] Test **Switch camera** between rear and front lenses; test **Use Device Camera** (`capture="environment"`) and **Upload from Gallery** independently.
   - [ ] Verify `@imgly/background-removal` produces transparent PNG cutouts `<= 800px` and falls back to **Keep Original Photo** cleanly if offline on first run.
2. **Android Installed PWA (Add to Home Screen):**
   - [ ] Install via Chrome menu, launch in standalone mode, verify camera `getUserMedia` works inside installed PWA, verify offline reload of `/studio` & `/wardrobe` with saved items intact.
3. **Windows Desktop Browsers (Chrome / Edge / Brave):**
   - [ ] Verify laptop webcam preview renders cleanly without black frames (testing constraint fallback) and track indicator light turns off immediately after capture or navigating away.
   - [ ] Verify Studio vertical `TOP` / `BOTTOM` drag, keyboard `ArrowLeft`/`ArrowRight`, and `Best Combo`.
4. **iOS Safari:**
   - [ ] Verify camera permission prompt, `playsInline` live preview (no fullscreen hijacking), `Use Device Camera` / `Upload from Gallery`, and `Add to Home Screen` standalone launch.
5. **Production Quota & Vision Providers (after setting Upstash + Provider Env Vars on Vercel):**
   - [ ] Confirm `POST /api/scan-garment` returns `503 QUOTA_UNAVAILABLE` before Upstash vars are added, and returns `200` + prefilled fields once Upstash + Gemini/Groq keys are configured.
   - [ ] Confirm `20` daily requests exhaust with `429 QUOTA_EXHAUSTED` and manual editing continues working seamlessly.


## Phase 4C — Background Removal Repair & Performance Optimization

- **Root Cause & CSP Fix (`next.config.ts`):** `@imgly/background-removal@1.7.0` / `onnxruntime-web` dynamically `import()`s a `blob:` ES module (`ort-wasm-simd-threaded.mjs`) and executes Emscripten `new Function` glue during inference. Added `blob:` and `'unsafe-eval'` to `script-src` alongside `'wasm-unsafe-eval'`.
- **Pipeline Optimization & Model Caching (`src/lib/image/pipeline.ts`, `public/sw.js`):**
  - Switched default segmentation model from `isnet_fp16` to quantized `isnet_quint8` (`cpu` WASM backend) with pre-scaling capped at `1024px` (`896px` on low-memory devices) and fast JPEG intermediate encoding.
  - Added Cache Storage caching (`my-wardrobe-models-1.7.0`) for `https://staticimgly.com/@imgly/background-removal-data/1.7.0/` via `withModelCacheFetch` (preserving `my-wardrobe-models-1.7.0` in `public/sw.js` cleanup without touching IndexedDB).
  - Kept config deterministic so `@imgly/background-removal`'s memoized `InferenceSession` is reused across calls while dispatching live progress stages (`Preparing photo...`, `Downloading model (%)`, `Isolating garment...`, `Finalizing cutout...`) in `AddGarmentView.tsx`.
  - Added serialized execution queue and bounded `90_000` ms cold-download timeout with cancellation/fallback recovery.
- **Verified Live Chromium Benchmark (Real Network, `next start`):**
  - Desktop First Scan (cold download + init + segmentation + trim/PNG): `21,350 ms` (`643×800` `image/png`, `392,194` transparent pixels, `100,964` opaque garment pixels).
  - Desktop Second Scan (after full `page.goto`, warm Cache Storage): `7,784 ms` (**2.74× faster**, `653×800` `image/png`, `385,790` transparent pixels, `100,808` opaque garment pixels).
  - Mobile Viewport (`390×844`, fresh isolated context, cold download): `69,339 ms`.
  - Zero console errors and zero page errors across all benchmark runs.


## Phase 4D — Studio Swipe Performance & Animation Optimization

- **Confirmed Causes of Swipe Lag:**
  1. `SwipeDeck.tsx` ran a `120 ms` exit animation before updating selection, held `isAnimatingRef = true` through the full exit + spring settle (silently dropping rapid consecutive swipes), reset `dragX` in `useEffect([selectedId])`, and remounted `<motion.img key={currentItem.id}>` with a `200 ms` fade/scale and frame-by-frame `drop-shadow` compositing.
  2. `wardrobeRepo.ts` emitted untyped notifications causing `WardrobeSessionProvider.tsx` to reload all garments, settings, wear events, and weeks from IndexedDB on every single garment swipe.
  3. `WardrobeSessionProvider.tsx` compared cached Object URLs via `cached.blob === g.imageBlob`, which was `false` for newly deserialized IndexedDB `Blob` objects—destroying and recreating all Object URLs (`60` created / `60` revoked on one swipe in a 60-item wardrobe).
  4. Closed dialogs (`PlanWearSheet` / `OutfitPreviewDialog`) remained mounted and subscribed to session state during ordinary swipes, and adjacent garment images were not pre-decoded via `HTMLImageElement.decode()`.

- **Implemented Optimizations & Files Modified:**
  - [SwipeDeck.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/studio/SwipeDeck.tsx): Wrapped in `React.memo`; removed `isAnimatingRef` gesture lockout and `key={currentItem.id}` image remounting; commits logical selection synchronously on release while coordinating an interruptible dual-layer transition (outgoing ghost glide/fade + incoming GPU-composited spring `stiffness: 420, damping: 32, mass: 0.78`, finger tracking, tilt rotation, fanned back cards, Best Combo directional settle, and reduced-motion support preserved).
  - [preloadCache.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/preloadCache.ts): Bounded (`24`-entry) `HTMLImageElement.decode()` LRU cache preloading all items for Demo Mode (`<= 12`) and a sliding window (`-2..+3`) for large wardrobes.
  - [WardrobeSessionProvider.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/providers/WardrobeSessionProvider.tsx): Content-revision Object URL caching (`createdAt:size:type:dims`), reference-stable `DisplayGarment` objects and `Demo` arrays, targeted store reloads (`RepoChangeScope`), stale async `getSettings()` protection (`localSettingsVersionRef`), and `120 ms` coalesced non-blocking settings writes flushed on `visibilitychange` / `pagehide`.
  - [wardrobeRepo.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/storage/wardrobeRepo.ts): Scoped `subscribeRepoChanges(scopes)` (`garments`, `settings`, `weeks`, `wearEvents`, `all`).
  - [StudioView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/studio/StudioView.tsx): Conditional rendering when `previewOpen`/`planWearOpen` are active and stabilized handlers so inactive dialogs do not subscribe or re-render during swipes.
  - [storage.test.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/unit/storage.test.ts) & [phase4d.spec.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/e2e/phase4d.spec.ts): Unit tests for scoped repo events + E2E tests for rapid consecutive swipes, mid-animation reversals, incomplete drag snap-back, lock/Best Combo sync, zero Object URL churn, offline reload persistence, and zero vision API calls.

- **Measured Before vs After Benchmarks (Headless Chromium, 390×844 Mobile Viewport, 4× CPU Throttling, `next start`):**
  - **Demo Mode (`01–06` tops, 5 rapid consecutive swipes 110ms apart):**
    - Baseline: Single-swipe release latency `231 ms`; Rapid consecutive swipes `02 / 06 -> 02 / 06` (**0/5 registered — all 5 dropped**); `1` dropped frame on single swipe.
    - Optimized: Single-swipe harness latency `155 ms`; Rapid consecutive swipes `02 / 06 -> 01 / 06` (**5/5 registered = 100%**); **`0` dropped frames** across `349` animation frames (`6.93 ms` avg frame duration).
  - **Large Personal Wardrobe (`60` garments seeded in IndexedDB, 1 swipe + 4 consecutive swipes 110ms apart):**
    - Baseline: Single-swipe latency `253 ms`; 5-swipe progression `01 / 30 -> 02 / 30` (4/5 dropped); **`60` `URL.createObjectURL` + `60` `URL.revokeObjectURL` calls** on 1 swipe; `1` dropped frame.
    - Optimized: Single-swipe harness latency `145 ms`; 5-swipe progression `01 / 30 -> 06 / 30` (**5/5 registered = 100%**); **`0` `URL.createObjectURL` + `0` `URL.revokeObjectURL` calls**; **`0` `getAll` reads** (`5` non-blocking settings `put`s); **`0` dropped frames** across `238` animation frames (`7.06 ms` avg frame duration).

- **Phase 4D Regression Check Results:**
  - `npm run typecheck`: **PASS**
  - `npm run lint`: **PASS**
  - `npm test`: **PASS** (4 files, **23/23** unit tests)
  - `npm run build`: **PASS** (10 App Router routes)
  - `npm run test:e2e`: **PASS** (**8/8** Playwright tests in `33.9s`)
  - **Physical-Device Note:** Benchmarks and E2E checks ran on Windows Chromium (`4×` CPU throttle emulated); physical Android/iOS touch latency still requires on-device owner verification.


## Phase 4E — Outfit Preview Enhancement & Storage Optimization

- **Outfit Preview Enhancement ([OutfitPreviewDialog.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/studio/OutfitPreviewDialog.tsx)):**
  - Implemented **Option 1 (Ghost-Mannequin / 2.5D Editorial Composition)** without AI-generated people or heavy WebGL/3D avatar dependencies (full interactive 3D avatar reconstruction deferred as future optional work because 2D cutouts lack body meshes/measurements and WebGL would degrade mobile load speed).
  - Renders a monochrome sculptural SVG dress-form contour, radial studio spotlight halo, natural top-over-waistband overlap, soft studio floor shadow, compact colorway caption, subtle `motion` entrance (`useReducedMotion()` supported), and existing functional actions (`Save to Plan`, `Mark Worn`, `Refresh Best Combo`).

- **Storage Audit Findings (Origin of ~60 MB Usage):**
  - Audited IndexedDB + Cache Storage breakdown in [storageAudit.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/storage/storageAudit.ts):
    1. **Model Cache (`my-wardrobe-models-1.7.0`):** Cached ONNX model + WASM runtime chunks (~50–55 MB) downloaded by `@imgly/background-removal` accounted for the vast majority of `navigator.storage.estimate()` usage.
    2. **App Shell & Asset Caches (`my-wardrobe-shell-*`, `my-wardrobe-assets-*`):** PWA route/static assets (~3–5 MB).
    3. **Original Uploaded Photos:** Confirmed **NOT stored** in IndexedDB (`sourceBlob` stays strictly in React review state during `/wardrobe/add` and is discarded on save/cancel).
    4. **Stored Garment Images:** Previously stored single-tier `<= 800px` lossless PNGs (`~450–570 KB` per transparent garment cutout, larger for opaque fallback photos).

- **Two-Tier WebP Storage Pipeline & Maintenance UX ([pipeline.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/pipeline.ts), [wardrobeRepo.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/storage/wardrobeRepo.ts), [WardrobeSessionProvider.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/providers/WardrobeSessionProvider.tsx), [backup.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/storage/backup.ts), [SettingsView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/settings/SettingsView.tsx)):**
  - Master image downscaled before storage to `<= 768px` (`MAX_OUTPUT_DIMENSION = 768`) encoded as transparent WebP (`quality: 0.86`, PNG fallback if unsupported).
  - Thumbnail (`thumbBlob`, `<= 300px`, transparent WebP `quality: 0.82`) stored optionally alongside master (no destructive IndexedDB schema bump required) and used via `thumbUrl ?? imageUrl` in [SwipeDeck.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/studio/SwipeDeck.tsx), [WardrobeView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/wardrobe/WardrobeView.tsx), and [PlanView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/planner/PlanView.tsx) (`OutfitPreviewDialog` and `GarmentDetailView` still render the crisp `<= 768px` master).
  - `exportBackup()` strips `thumbBlob` cleanly so JSON backups retain master compatibility.
  - Added expandable Settings `Storage Usage` breakdown (`Wardrobe images`, `Model cache`, `App cache`, `Other / local data`, `Total used`) + note on browser/OS quota variance + safe actions (`Clear Model Cache` with confirmation, `Clear App Cache`, non-destructive `Optimize Wardrobe` migration) + actionable `StorageQuotaError` messaging.

- **Measured PNG vs Two-Tier WebP Storage Savings (`next start`, Chromium):**
  - `navy-shirt.png` (`768px` PNG: `563,767` bytes) → Master WebP `49,624` bytes + Thumb WebP `12,122` bytes = **`61,746` bytes (`89.0%` smaller)**
  - `olive-shirt.png` (`768px` PNG: `569,628` bytes) → Master WebP `51,702` bytes + Thumb WebP `12,832` bytes = **`64,534` bytes (`88.7%` smaller)**
  - `beige-cargo.png` (`768px` PNG: `451,860` bytes) → Master WebP `49,372` bytes + Thumb WebP `12,698` bytes = **`62,070` bytes (`86.3%` smaller)**

- **Phase 4E Regression Check Results:**
  - `npm run typecheck`: **PASS**
  - `npm run lint`: **PASS**
  - `npm test`: **PASS** (4 files, **24/24** unit tests)
  - `npm run build`: **PASS** (10 App Router routes)
  - `npm run test:e2e`: **PASS** (**10/10** Playwright tests in `27.0s`, including [phase4e.spec.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/e2e/phase4e.spec.ts))


## Phase 4C.1 — Background Removal Quality Hotfix

- **Confirmed Root Cause of Cutout Quality Degradation:**
  1. Switching to 8-bit quantized `isnet_quint8` in Phase 4C caused severe segmentation failure on low-contrast garments (`white-shirt` on cream `#ebe7e0 -> #d8d2c7`, `beige-cargo` on cream, `blue-jeans` on concrete), leaving `564–928` disconnected background speckle fragments (`11.6%–12.95%` low-alpha noise, `12.8%–16.1%` mid-alpha noise), pockmarked fabric regions, and bloated WebP file sizes (`148–230 KB`).
  2. Lossy JPEG (`0.92`) preprocessing stripped input alpha and added compression ringing around subtle edges; `trimAndNormalizeCutout` used a weak `a <= 14` bounding box and `transparentPixels > 0` check without mask refinement, leaving top/edge haze (`floral-shirt` stretched to `688×768`) and stray background islands intact.

- **Model & Pipeline Improvements ([pipeline.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/pipeline.ts), [AddGarmentView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/scanner/AddGarmentView.tsx)):**
  - **Adaptive Default Strategy:** Defaulted normal devices (`deviceMemory > 2` or unset) to `isnet_fp16` (`high` quality) + lossless `image/png` preprocessing at `<= 1200px`, while keeping `isnet_quint8` (`fast`) for `deviceMemory <= 2` or `?quality=fast`, plus a one-tap **Retry Higher Quality** control on Review when fast mode or a mask warning occurs (avoiding eager dual-model startup downloads).
  - **Alpha Mask Refinement (`refineAlphaMask()`):** Smooth low-alpha background haze suppression (`a <= 18 -> 0`, soft smoothstep `19..34` preserving soft edges), 8-connected component filtering keeping substantial regions and nearby garment details (buttons, cuffs, collars) while removing stray background speckles, conservative 3×3 interior pinhole healing (`>= 7` opaque neighbors), tight crop bounds computed on the refined mask before `<= 768px` master WebP (`0.90`) + `<= 300px` thumbnail encoding, and transparent input preservation (`detectCanvasBorderTransparency`).
  - **Mask Quality Validation:** Replaced `transparentPixels > 0` checks with `MaskQualityReport` (`foregroundCoverage`, `lowAlphaNoiseRatio`, `componentCount`, `smallFragmentCount`, `borderContactRatio`, and actionable `qualityWarning`).

- **7-Garment Benchmark Comparison (`next start`, Real CDN Inference, `docs/qa/phase-4c1/`):**
  - `white-shirt` (low-contrast cream): `847` components (`202 KB`) → **`1` component, `0` speckles, `57.4 KB` WebP (`IoU 0.9860`, `Dice 0.9930`)**, `9.0–37.8s` cold / cached.
  - `black-shirt` (dark slate): `31.6 KB` → **`53.6 KB`, `1` component, `0` speckles (`IoU 0.9919`, `Dice 0.9959`), `9.1s–9.3s` cached**.
  - `floral-shirt` (cluttered room + floral overlay): raw `fp16` `688×768` (`4.97%` haze) → **`601×606` (`0.27%` haze), `1` component, `0` speckles, `69.4 KB` (`IoU 0.9955`, `Dice 0.9977`), `9.8s`**.
  - `checked-shirt` (wood floor): **`1` component, `0` speckles, `90.3 KB` (`IoU 0.9930`, `Dice 0.9965`), `9.3s`**.
  - `striped-shirt` (cluttered room + stripes): **`1` component, `0` speckles, `63.6 KB` (`IoU 0.9928`, `Dice 0.9964`), `9.1s`**.
  - `blue-jeans` (concrete): `564` components (`147.6 KB`) → **`1` component, `0` speckles, `73.2 KB` (`IoU 0.9957`, `Dice 0.9979`), `9.1s–9.3s`**.
  - `beige-cargo` (low-contrast cream): `928` components (`230.5 KB`) → **`1` component, `0` speckles, `52.2 KB` (`IoU 0.9883`, `Dice 0.9941`), `9.0s`**.
  - **Storage Impact:** Removing background noise cut low-contrast output blobs by `64%–77%` (`202–230 KB` → `52–57 KB`) and keeps master WebP files `52–90 KB` cleanly; `isnet_fp16` adds ~`84 MB` once to `my-wardrobe-models-1.7.0` Cache Storage (manageable in Settings -> Clear Model Cache).

- **Phase 4C.1 Regression Results:**
  - `npm run typecheck`: **PASS**
  - `npm run lint`: **PASS**
  - `npm test`: **PASS** (5 files, **26/26** tests including `tests/unit/mask-refinement.test.ts`)
  - `npm run build`: **PASS**
  - `npm run test:e2e`: **PASS** (**12/12** Playwright tests in `26.7s`, including `tests/e2e/phase4c1.spec.ts`)


## Visual Upgrade — Showroom Mannequin Preview & Studio Frosted Glassmorphism

- **1. Architectural Showroom Outfit Preview ([OutfitPreviewDialog.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/studio/OutfitPreviewDialog.tsx)):**
  - Upgraded to closely match the luxury monochrome mannequin showroom reference without introducing heavy 3D WebGL libraries (2.5D sculptural layering preserves fast startup & zero extra runtime weight).
  - Features a full-height curved specular-rimmed architectural arch recess (seamless edge fade on `1440×900` desktop, crisp headroom above collar on `390×844` mobile), a dark brushed metallic circular plinth pedestal, and minimal leather showroom shoes.
  - Dynamically analyzes transparent padding & collar V-dip ratios via `analyzeGarmentImage()` so the sculpted matte-gray neck stub nests inside each garment's collar, top shirt hems overlap trouser waistbands naturally with cast ambient occlusion, and trouser hems tuck cleanly over boots with subtle desktop 2.5D perspective tilt (`motion` springs, disabled under reduced motion) and zero viewport scrollbars (`h-dvh overflow-hidden`).
  - Refined top/bottom floating frosted glass pill actions (`glass-pill` Bookmark / Refresh + matte ivory `Check`).

- **2. Studio Premium Smoked-Glass Materials ([globals.css](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/app/globals.css), [SwipeDeck.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/studio/SwipeDeck.tsx), [StudioView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/studio/StudioView.tsx), [AppShell.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/shell/AppShell.tsx)):**
  - Replaced flat matte card surfaces with layered optical smoked-glass surfaces (`.glass-deck-card`, `.glass-deck-back`, `.glass-pill`, `.glass-nav-bar`): translucent multi-stop dark glass gradients, inner top/edge specular rim catchlights, diagonal surface reflection streak, fanned angled frosted stack cards behind each deck, subtle radial studio backlight spotlighting garments, sculpted `Best Combo` ivory pill, frosted `Preview` / `Plan / Wear` buttons, and frosted bottom mobile / top desktop chrome.
  - **Performance Guardrail Verified Under 4× CPU Throttling:** Profiling caught that placing live `backdrop-filter: blur(...)` on transforming `<motion.div>` card wrappers slowed swipe frames to `17.4–19.8 ms` (`5–6` dropped frames). Keeping `backdrop-filter` on stationary chrome/controls and using non-blurring optical translucent glass gradients + specular catchlights on moving `.glass-deck-card` layers restored smooth `~16.5 ms` frame pacing (`5/5` rapid swipes registered on both Demo and 60-item IDB wardrobes, `0` Object URL churn).

- **Verification Results:**
  - `npm run typecheck`: **PASS**
  - `npm run lint`: **PASS**
  - `npm test`: **PASS** (5 files, **26/26** tests)
  - `npm run build`: **PASS** (10 App Router routes)
  - `npm run test:e2e`: **PASS** (**12/12** Playwright tests in `28.1s`)
  - Visually inspected rendered screenshots (`390×844` mobile & `1440×900` desktop) across `Studio` and `Outfit Preview` (`Blush Pink Oxford`, `Charcoal Checked Shirt`, `Beige Cargo Trousers`).


## Background Removal Reliability & Image Storage Pipeline Hardening

- **Root Causes Diagnosed:**
  1. **Fragile Global `window.fetch` Patch + Overlap Race (`pipeline.ts`):** Previously monkey-patched `window.fetch` globally; when `withTimeout` rejected mid-inference or download, `finally` restored `window.fetch` prematurely and `runSerialized` released while orphaned ONNX/WASM execution and 22 simultaneous CDN fetches were still running.
  2. **Poisoned `@imgly/background-removal` Internal Cache:** `@imgly/background-removal@1.7.0` wraps `initInference` in `lodash.memoize`, permanently caching any rejected Promise on first network/WASM failure so clicking `Retry Removal` kept failing without retrying until page reload.
  3. **Unvalidated Cache Storage & 22-Way Stampede:** Cache writes (`cache.put`) were unawaited and never checked chunk size or SHA-256 against `resources.json`, risking permanent poisoning on partial downloads; `loadAsBlob` also fired up to 22 parallel chunk fetches without retries or backoff.
  4. **CDN & CSP Findings:** Confirmed `@imgly/background-removal-data@1.7.0` resolves with `Access-Control-Allow-Origin: *` only from `https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/` (`isnet_quint8` `44.35 MB`, `isnet_fp16` `88.15 MB`, `ort-wasm-simd-threaded.wasm` `11.82 MB`), whereas `unpkg.com` and `cdn.jsdelivr.net` return `404 Not Found` (`1.4.5` latest on npm). Same-origin weight bundling (~`132.5 MB` combined + DIS5K/AGPL-3.0 redistribution exposure) exceeds sensible git/Vercel static bundle budgets, so dead CDN origins were pruned from `connect-src` in [next.config.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/next.config.ts) while retaining validated `my-wardrobe-models-1.7.0` caching (`Cache Storage`, strictly separate from `my-wardrobe-shell-*` / `my-wardrobe-assets-*` in [public/sw.js](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/public/sw.js)).
  5. **Storage Optimization Gap (`storageAudit.ts`):** `Optimize Wardrobe` previously skipped oversized `image/webp` files (`> 120 KB`), lacked binary signature/dimension validation prior to replacement, and could overwrite records even when total bytes increased.

- **Implemented Improvements:**
  - **[modelLoader.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/modelLoader.ts) (`ModelAssetLoader`):** Manifest schema parsing + SHA-256 & byte-length validation per chunk, automatic eviction + re-fetch of corrupted Cache Storage entries, bounded concurrent downloads (`2` on `deviceMemory <= 2`, `4` normal), up to `3` exponential-backoff retries with per-chunk `25s` timeout + `AbortSignal`, in-flight coalescing, stale `my-wardrobe-models-*` cache pruning, and actionable error messages (`formatBackgroundRemovalError`).
  - **[segmentation.worker.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/segmentation.worker.ts) & [pipeline.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/pipeline.ts):** Runs `@imgly/background-removal` + `ModelAssetLoader` inside an isolated module Web Worker (`window.fetch` never modified on main thread), exchanges zero-copy Transferable `image/x-rgba8` `ArrayBuffer`s (`ONNX` session reused across scans), and calls `worker.terminate()` on abort/timeout/error—guaranteeing immediate cancellation, zero overlapping WASM jobs, and clean clearing of `@imgly`'s internal `memoize` cache on retry. Tightened `refineAlphaMask` satellite fragment distance/alpha checks (`isAdjacentToPrimary` + 2-pass pinhole healing) while keeping `deviceMemory <= 1` for `fast` mode (`isnet_fp16` default for `>= 2 GB` devices).
  - **Capture & Adaptive Compression ([pipeline.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/pipeline.ts), [AddGarmentView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/scanner/AddGarmentView.tsx)):** `handleCaptureFrame()` scales camera frames directly to `<= 1200px` (`1024px` on `<= 2 GB` RAM) before release; gallery photos inspect EXIF orientation (`readJpegExifOrientation`) + binary dims and use `createImageBitmap(..., { resizeWidth, resizeHeight, resizeQuality: 'high', imageOrientation: 'from-image' })`; `encodeScaledCanvasAdaptive` dynamically tunes quality/dimension bounds against Master (`<= 768px`, `~60–120 KB`), Thumb (`<= 300px`, `~8–25 KB`), and Vision JPEG (`<= 448px`, `~20–60 KB`); explicit state + canvas + Object URL cleanup after save/cancel.
  - **[storageAudit.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/storage/storageAudit.ts):** Unified `isGarmentOptimizable()` detects oversized `> 120 KB` WebPs and `> 25 KB` thumbnails, validates candidate replacements via `detectImageSignature()` + `inspectImageDimensions()`, and enforces non-increasing total storage.

- **Measured Production Benchmark (`next start`, Real `staticimgly.com` Inference, `9.1–12.2 MB` Photos):**
  - `Blush Oxford HighRes` (`9.96 MB`, `2600×3200` -> `<= 1200px` pre-scale, Cold Cache with **2 simulated chunk drops recovered via retry**): **`38,544 ms`**, Master WebP `756×768` **`88,758 B` (`86.7 KB`)**, Thumb WebP **`22,782 B` (`22.2 KB`)**.
  - `Checked Shirt Wood` (`12.18 MB`, `2800×3400`, after **deliberate Cache Storage chunk corruption evicted & repaired**): **`12,357 ms`**, Master WebP `768×767` **`101,944 B` (`99.6 KB`)**, Thumb WebP **`17,742 B` (`17.3 KB`)**.
  - `Blue Jeans Concrete` (`10.95 MB`, `2600×3200`, Warm Cache, **0 network calls**): **`10,248 ms`**, Master WebP `482×768` **`81,594 B` (`79.7 KB`)**, Thumb WebP **`19,382 B` (`18.9 KB`)**.
  - **Actual IndexedDB Consumption (All 3 Heavy Items):** **`332,202 B` (`324 KB`)** (`navigator.storage.estimate().usage`: `106.37 MB`, dominated by `27` entries in `my-wardrobe-models-1.7.0`).
  - **Low-Memory Mobile (`390×844`, `deviceMemory: 2`, `4×` CPU Throttle, `9.12 MB` `2400×3000`):** Mid-scan Cancel (`3.8s`) terminated worker cleanly with zero overlap; immediate retry (`?quality=fast`) finished in **`25,474 ms`** with **`0` console/page errors**. Visual inspection confirmed `isnet_fp16` (`high`) produces razor-sharp collar/button/cuff/leg cutouts, whereas `isnet_quint8` (`fast`) on subtle low-contrast gray halos retains `Retry Higher Quality` and is reserved for `deviceMemory <= 1`.

- **Pipeline Hardening Verification Results:**
  - `npm run typecheck`: **PASS**
  - `npm run lint`: **PASS**
  - `npm test`: **PASS** (6 files, **32/32** unit tests including [model-loader.test.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/unit/model-loader.test.ts) and expanded [storage.test.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/unit/storage.test.ts))
  - `npm run build`: **PASS** (10 App Router routes)
  - `npm run test:e2e`: **PASS** (**14/14** Playwright tests in `26.8s`, including [phase4-bg-storage.spec.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/e2e/phase4-bg-storage.spec.ts))


## Phase 5 — Google Workspace Cloud Backend (Sheets + Private Drive) & Smart ZIP/JSON Import

- **Modular Cloud Architecture (`src/lib/cloud/`):**
  - [types.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/cloud/types.ts) defines `WardrobeCloudAdapter` (`getSession`, `signOut`, `pullSnapshot`, `pushSnapshot`, `uploadMedia`, `downloadMedia`, `deleteMedia`) alongside Zod-validated snapshots, allowing future swap to [supabaseStub.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/cloud/supabaseStub.ts) without rewriting IndexedDB or UI components.
  - [db.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/storage/db.ts) bumped cleanly to Dexie `v2` (`imageHash`, `driveFileId`, `thumbDriveFileId`, `syncStatus`, `tombstones`, `syncMeta`).
  - **Google OAuth2 PKCE + Encrypted Cookie Sessions ([cryptoSession.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/cloud/cryptoSession.ts), [googleOAuth.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/cloud/googleOAuth.ts), `src/app/api/auth/google/*`):** Server-side PKCE (`S256`) + CSRF state flow requesting minimal non-sensitive scopes (`openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata`), AES-256-GCM HttpOnly session cookie, automatic refresh-token renewal, and same-origin protection.
  - **Google Sheets + Private Drive Storage ([googleSheets.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/cloud/googleSheets.ts), [googleDrive.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/cloud/googleDrive.ts), `src/app/api/cloud/*`):** Creates/syncs `"My Wardrobe Database"` (`Garments`, `WeeklyPlans`, `WearHistory`, `Preferences`, `Tombstones`) with `valueInputOption: 'RAW'` batch writes and stores binary garment WebP images privately inside Drive `appDataFolder`.
  - **Local-First Auto-Sync & Fresh Browser Restoration ([syncEngine.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/cloud/syncEngine.ts), [WardrobeSessionProvider.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/providers/WardrobeSessionProvider.tsx)):** Retains IndexedDB for offline access & smooth swipes; runs `updatedAt` LWW + deletion tombstone merges on sign-in, reconnect, and local mutations; automatically restores metadata + images on fresh empty browsers; adds explicit confirmation before destructive Cloud Restore / Wardrobe Replace in [SettingsView.tsx](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/components/settings/SettingsView.tsx).

- **Smart Bulk Import / Export & Specification (`fflate`):**
  - [smartImport.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/storage/smartImport.ts) supports ZIP packages (`manifest.json` + images/thumbs), standalone AI/ChatGPT JSON (`data:image/...;base64,...` or `imageBase64`), and full JSON/ZIP backups in both **Append (skip duplicates)** and **Replace entire wardrobe** modes.
  - Validates zip-slip paths, entry limits (`<= 600` entries, `<= 80 MB` uncompressed), binary image signatures & dimensions, computes SHA-256 `imageHash` duplicates, skips `@imgly/background-removal` and `/api/scan-garment` via `prepareImportedGarmentImage()` ([pipeline.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/src/lib/image/pipeline.ts)), and auto-generates missing `<= 300px` WebP thumbnails.
  - Created [IMPORT_FORMAT.md](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/IMPORT_FORMAT.md), [docs/examples/sample-garments.json](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/docs/examples/sample-garments.json), and [docs/examples/sample-wardrobe-import.zip](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/docs/examples/sample-wardrobe-import.zip).

- **Latest Verification Results:**
  - `npm run typecheck`: **PASS** (`0` errors)
  - `npm run lint`: **PASS** (`0` errors, `0` warnings)
  - `npm test` (`vitest run`): **PASS** (8 files, **40/40** unit tests including [cloud-backend.test.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/unit/cloud-backend.test.ts) & [smart-import.test.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/unit/smart-import.test.ts))
  - `npm run build`: **PASS** (17 App Router routes including `/api/auth/google/*` and `/api/cloud/*`)
  - `npm run test:e2e`: **PASS** (**16/16** Playwright specs in `1.3m`, including [phase5-cloud-import.spec.ts](file:///c:/Users/hashi/OneDrive/Documents/mywardrobe/tests/e2e/phase5-cloud-import.spec.ts) verifying ZIP/JSON import, duplicate detection, ZIP round-trip, and Google sync + fresh-browser restoration across isolated contexts with mocked Google API routes; live physical Google OAuth sign-in requires configuring `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` in Google Cloud Console & Vercel).
