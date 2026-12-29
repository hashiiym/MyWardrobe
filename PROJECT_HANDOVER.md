# My Wardrobe — Project Handover & Functional Optimization

## RESUME HERE

- **Last Completed Task:** **Google Workspace Cloud Backend (Sheets + Private Drive) & Smart Bulk Import/Export (ZIP & JSON)** completed and verified (`src/lib/cloud/*`, `src/app/api/auth/google/*`, `src/app/api/cloud/*`, `src/lib/storage/{db,smartImport,wardrobeRepo}.ts`, `IMPORT_FORMAT.md`, `docs/examples/`). Verified across `40/40` unit tests, `17` App Router build routes, and `16/16` Playwright E2E specs.
- **Current Implementation Status:** Core app, camera capture (direct capture scaling), worker-isolated local background removal (`ModelAssetLoader` + terminable `segmentation.worker.ts`), orientation-aware decode & adaptive WebP compression, Dexie `v2` IndexedDB cache, Google Sheets metadata sync + Private Google Drive (`appDataFolder`) binary image storage + AES-256-GCM HttpOnly OAuth PKCE sessions + modular `WardrobeCloudAdapter` (`SupabaseBackendAdapter` migration blueprint), Smart ZIP/JSON bulk import/export (Append & Replace, SHA-256 duplicate detection, auto-thumbnails, skips bg-removal/vision), fluid Studio swipe animations, architectural showroom Outfit Preview, PWA shell, and atomic distributed Redis API quota are all implemented and verified.
- **Remaining Limitations & Concerns:**
  1. **CSP `'unsafe-eval'` Concern (P1):** `next.config.ts` permits `'unsafe-eval'` + `blob:` in `script-src` for `onnxruntime-web` WASM glue inside `@imgly/background-removal@1.7.0`. Future hardening should isolate WASM loading in a separate origin or move to an ONNX runtime free of dynamic JS evaluation (`connect-src` was tightened to `'self' blob: https://staticimgly.com`).
  2. **Background Removal Licensing Blocker (P1):** `@imgly/background-removal@1.7.0` is **AGPL-3.0** and retains nested `zod@^3.23.8` (`GHSA-mrhx-c7xc-m3w5`); no `< 50 MB` commercially permissive garment ONNX weight alternative is approved yet (see Section 8).
  3. **2.5D Showroom vs Full 3D (Architectural Note):** Outfit Preview uses a fast, dependency-free 2.5D architectural mannequin showroom + pixel-aware cutout alignment; true cloth-draped 3D avatar reconstruction remains deferred unless multi-view scans or meshes are added.
  4. **Physical-Device Matrix Pending (P1):** Real physical Android Chrome / Android PWA / iOS Safari hardware testing and live Vision API E2E remain for owner verification.
- **Relevant Source Files:**
  - `src/lib/image/modelLoader.ts`, `src/lib/image/segmentation.worker.ts`, `src/lib/image/pipeline.ts` — versioned validated chunk loader, terminable worker isolation, `isnet_fp16` + `refineAlphaMask()`, orientation-aware resize decode, adaptive WebP/JPEG encoding
  - `src/components/scanner/AddGarmentView.tsx` — direct capture frame downscaling, camera lifecycle, memory cleanup
  - `src/lib/storage/storageAudit.ts`, `src/components/settings/SettingsView.tsx`, `public/sw.js`, `next.config.ts` — oversized-WebP repair, storage breakdown, cache separation, CSP headers
  - `src/components/studio/{OutfitPreviewDialog,SwipeDeck,StudioView}.tsx`, `src/app/globals.css`, `src/components/shell/AppShell.tsx`
- **Next Development Priorities:** Owner review & push latest changes → execute physical-device checklist (`IMPLEMENTATION.md`) on `https://mywardrobeos.vercel.app` → eliminate `'unsafe-eval'` → resolve `@imgly/background-removal` AGPL-3.0 dependency upon owner decision.

---

## 1. Current Project Direction

- **Project:** My Wardrobe (legacy working name `FitCast` retired everywhere)
- **Repository:** `https://github.com/hashiiym/MyWardrobe`
- **Production URL:** `https://mywardrobeos.vercel.app`
- **Design & Scope Directive:** The existing monochrome editorial UI (`#050505` / `#0E0E10`, frosted glass hairlines, vertically stacked independent `TOP` above `BOTTOM` Studio decks with no arrows) is **approved and frozen**. All previously proposed UI polish, glassmorphism redesigns, or onboarding overhauls are **cancelled**. Focus strictly on functionality, reliability, speed, security, and usability without changing the visual design.

---

## 2. Development History & Module Status

| Phase / Module | Status | Notes |
|---|---|---|
| **Phase 1 — UI Foundation & Assets** | `COMPLETED AND VERIFIED` | Next.js App Router, Tailwind v4, self-hosted Geist fonts, supplied brand/garment assets, all routes verified at 320/390/768/1440px in `docs/qa/phase-1/`. |
| **Phase 2 — Core Functionality & Intelligence** | `COMPLETED AND VERIFIED` | Dexie IndexedDB repo, manual upload/edit/delete CRUD, harmony engine (`scorePair`, `findBestCombo`, `generateWeek`), Mon–Sat planner, wear logging & undo. |
| **Phase 3 — PWA & Production Readiness** | `COMPLETED AND VERIFIED` | Web App Manifest, versioned `public/sw.js`, offline shell/navigation, JSON backup export/import, `README.md`. |
| **Phase 4 — Security & Hardening** | `COMPLETED AND VERIFIED` | Security headers, strict backup image signature/dimension/cross-record validation, camera/scanner cancellation guards, chroma-weighted color extraction, `SECURITY_AUDIT.md`. |
| **Phase 4B.1 — Camera Compatibility** | `COMPLETED AND VERIFIED` | Owner confirmed fixed. Progressive constraint fallback, `waitForVideoDimensions`, distinct error states + `Retry Camera`, native `capture="environment"` + independent gallery input. **Preserve as-is.** |
| **Phase 4B.2 — Distributed Quota (Upstash Lua)** | `COMPLETED AND VERIFIED` | Atomic Redis `EVAL` scripts (`LUA_RESERVE_DAILY`, `LUA_CLIENT_LIMITS`), 20/day global cap including fallback, no Vercel in-memory bypass, fingerprint cache + distributed lock. Live Vercel probe returned `502` on dummy 1×1 PNG (confirming Upstash + provider keys active). |
| **Phase 4B.3 — Background Removal Licensing** | `BLOCKED` | `@imgly/background-removal@1.7.0` is AGPL-3.0; evaluated `BiRefNet_lite` (224 MB+, DIS5K ambiguity), `DIS`/`IS-Net` (DIS5K dataset terms), `RMBG-1.4` (non-commercial), `MODNet` (portrait-only). |
| **Phase 4B.4 — Env & Privacy Docs** | `COMPLETED AND VERIFIED` | `.env.example` and `README.md` updated with Upstash Free Tier, Gemini/Groq model guidance, and Redis metadata privacy. |
| **Phase 4C — Background Removal Repair & Speed** | `COMPLETED AND VERIFIED` | Fixed CSP (`blob:` + `'unsafe-eval'`), switched to `isnet_quint8` WASM, added Cache Storage caching (`my-wardrobe-models-1.7.0`, model assets only), session reuse, progress UI, and 90s timeout. Verified in live Chromium (`21.35s` desktop cold, `7.78s` desktop warm, `69.34s` mobile cold, zero console errors). |
| **Phase 4D — Studio Swipe Performance** | `COMPLETED AND VERIFIED` | Removed 120ms pre-selection delay & `isAnimatingRef` drop lock; interruptible outgoing ghost + incoming spring (`420/32/0.78`), stable non-remounting `<img>`, bounded `img.decode()` preloading (`preloadCache.ts`), `React.memo` decks, scoped repo notifications, coalesced settings writes, and revision Object URL caching (`0/5 -> 5/5` rapid swipes, `0` dropped frames, `0` Object URL churn on 60 items). |
| **Phase 4E — Preview & Storage Optimization** | `COMPLETED AND VERIFIED` | Ghost-mannequin 2.5D editorial `OutfitPreviewDialog`; audited ~60 MB storage (primarily `my-wardrobe-models-1.7.0`, zero original photos saved); two-tier transparent WebP (`<=768px` master + `<=300px` `thumbBlob`, ~86–89% byte reduction vs PNG); Settings storage breakdown + safe cache cleanup + `Optimize Wardrobe` migration + actionable `StorageQuotaError`. |
| **Phase 4C.1 — Segmentation Quality Hotfix** | `COMPLETED AND VERIFIED` | Diagnosed `isnet_quint8` low-contrast breakdown (`564–928` speckles); switched default to `isnet_fp16` + lossless PNG preprocessing (`isnet_quint8` on `deviceMemory <= 2` + `Retry Higher Quality`), added `refineAlphaMask()` + `MaskQualityReport` + transparent input bypass; 7-category benchmark achieved `IoU 0.9860–0.9957`, `Dice 0.9930–0.9979`, `0` speckles, `52–90 KB` WebP (`docs/qa/phase-4c1/`). |
| **Showroom Preview & Glassmorphism Upgrade** | `COMPLETED AND VERIFIED` | Upgraded `OutfitPreviewDialog` to monochrome curved-arch showroom + metallic plinth + sculpted neck/boots + pixel-aware cutout layering (`h-dvh`, zero scrollbars); transformed `SwipeDeck`, `StudioView`, and `AppShell` into layered smoked-glass surfaces with specular rim catchlights & studio backlight while keeping `~16.5 ms` 4×-CPU frame pacing and `5/5` rapid swipes. |
| **Physical-Device End-to-End Sign-off** | `IMPLEMENTED BUT UNVERIFIED` | Headless CI passed; real Android Chrome, Android PWA, iOS Safari, and Windows webcam/segmentation benchmarks remain to be verified by/with owner. |

---

## 3. Current Workspace State

- **Git Branch:** `main`
- **Latest Commit:** `b39535b` (`chore: phase 4 and 4b production hardening (quota, camera, pwa, backup)`)
- **Working Tree:** Clean (0 uncommitted changes at handover creation; `PROJECT_HANDOVER.md` is newly added).
- **Important Project Structure:**
  ```text
  src/
    app/
      api/scan-garment/route.ts          # Optional consent-gated vision tagging endpoint
      manifest.ts                        # PWA manifest (/manifest.webmanifest)
      page.tsx                           # Welcome & Setup onboarding (/)
      studio/page.tsx                    # Primary Studio (/studio)
      wardrobe/page.tsx                  # Garment grid (/wardrobe)
      wardrobe/add/page.tsx              # Scanner -> Processing -> Review (/wardrobe/add)
      wardrobe/[id]/page.tsx             # Detail, edit & delete (/wardrobe/[id])
      plan/page.tsx                      # Mon–Sat planner (/plan)
      settings/page.tsx                  # Backups, storage, install, update, Demo toggle
    components/
      brand/BrandMark.tsx                # Angular M SVG & wordmark lockup
      onboarding/WelcomeSetupFlow.tsx
      planner/PlanView.tsx
      providers/WardrobeSessionProvider.tsx  # IndexedDB + Blob objectURL lifecycle + Demo isolation
      pwa/ServiceWorkerRegister.tsx      # Production SW registration + update detection
      scanner/AddGarmentView.tsx         # Camera capture, processing stages, review/save form
      settings/SettingsView.tsx
      shell/AppShell.tsx                 # Mobile 4-tab bar + desktop compact top nav
      studio/{SwipeDeck,StudioView,OutfitPreviewDialog,PlanWearSheet}.tsx
      wardrobe/{WardrobeView,GarmentDetailView}.tsx
    lib/
      dates.ts                           # Local YYYY-MM-DD & Monday week helpers
      demo/demoData.ts                   # Isolated 9-item demo catalog
      harmony/engine.ts                  # Pure local scoring, findBestCombo, generateWeek
      image/pipeline.ts                  # File validation, @imgly/background-removal, trim/800px, color
      storage/{db,wardrobeRepo,backup}.ts
      vision/{schema,providers,quota,diagnostics}.ts
    types/wardrobe.ts
  public/
    assets/{brand,backgrounds,garments,icons,reference}/
    sw.js                                # Versioned service worker
    offline.html
  tests/
    unit/{color-extraction,harmony,storage,vision-api}.test.ts
    e2e/{phase2,phase3,phase4}.spec.ts
  docs/{ASSETS,ASSET_MAP}.md, docs/qa/phase-{1,2,3}/
  SECURITY_AUDIT.md, IMPLEMENTATION.md, README.md
  ```
- **Dependencies & Versions (`package.json`):**
  - Runtime: `next@^16.5.0` (`16.5.0`), `react@^19.3.1`, `react-dom@^19.3.1`, `dexie` (installed in Phase 2), `@imgly/background-removal` (`1.7.0`, peer `onnxruntime-web@1.21.0`), `@google/genai` (`3.7.0`), `groq-sdk` (`1.6.0`), `motion@^15.0.1`, `lucide-react@^1.88.0`, `zod@^4.6.7`, `geist@^1.9.2`.
  - Dev/Test: `typescript@^5.9.3`, `tailwindcss@^4.3.5`, `@tailwindcss/postcss@^4.3.5`, `eslint@^9.39.1`, `eslint-config-next@16.5.0`, `vitest`, `fake-indexeddb`, `@playwright/test@^1.58.2`.
- **Existing Technical Docs:** `README.md`, `IMPLEMENTATION.md`, `SECURITY_AUDIT.md`, `docs/ASSETS.md`, `docs/ASSET_MAP.md`.

---

## 4. Background Removal Implementation (Phase 4C Completed)

### Fixed Production Issue & Root Cause
- **Previous Production Error:**
  `Failed to create session: no available backend found. [wasm] TypeError: Failed to fetch dynamically imported module: blob:... Please check if the publicPath is set correctly.`
- **Root Causes Identified:**
  1. `next.config.ts` `script-src` omitted `blob:` (blocking `onnxruntime-web`'s dynamic `import(blob:...)` of `ort-wasm-simd-threaded.mjs`) and `'unsafe-eval'` (blocking Emscripten/ORT `new Function` execution during inference).
  2. `src/lib/image/pipeline.ts` previously used heavier `isnet_fp16` with `1280px` PNG pre-scaling, no model Cache Storage persistence, no deterministic session reuse, and no bounded segmentation timeout.

### Implemented Changes & Benchmark Results
1. **CSP (`next.config.ts`):** Updated `script-src` to `'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval' blob:` (documented in `SECURITY_AUDIT.md` as a remaining security concern to remediate later via isolated worker or runtime without dynamic evaluation).
2. **Pipeline (`src/lib/image/pipeline.ts`) & Service Worker (`public/sw.js`):**
   - Switched default model to quantized `isnet_quint8` on `cpu` (WASM) with pre-scale capped at `1024px` (`896px` on `deviceMemory <= 2`) and fast intermediate JPEG encoding.
   - Added `withModelCacheFetch` (`my-wardrobe-models-1.7.0`) caching **only** immutable `GET` assets under `https://staticimgly.com/@imgly/background-removal-data/` (never user photographs), preserved across updates in `public/sw.js`.
   - Kept configuration deterministic for `@imgly/background-removal` `InferenceSession` reuse, serialized concurrent scans, added a `90_000` ms cold-download timeout, and surfaced live stages in `AddGarmentView.tsx`.
3. **Verified Live Chromium Benchmark (Real `staticimgly.com` Assets, `next start`):**
   - **Desktop Cold First Scan:** `21,350 ms` → `643×800` `image/png` (`392,194` transparent pixels, `100,964` opaque garment pixels).
   - **Desktop Warm Second Scan (Cache Storage after full reload):** `7,784 ms` (**2.74× faster**) → `653×800` `image/png` (`385,790` transparent pixels, `100,808` opaque garment pixels).
   - **Mobile (`390×844`) Cold First Scan:** `69,339 ms`.
   - **Console / Page Errors:** `0`.

---

## 5. Existing Architecture

```mermaid
flowchart LR
  Cam["Camera / Gallery / Native Capture\n(AddGarmentView.tsx)"] --> Pre["Pre-scale & Normalize\n(pipeline.ts)"]
  Pre --> Seg["Local ONNX/WASM Segmentation\n(@imgly/background-removal)"]
  Seg --> Trim["Alpha Trim, <=800px PNG,\nColor Cluster & 448px JPEG"]
  Trim -->|Explicit User Consent| API["POST /api/scan-garment\n(route.ts)"]
  API --> Redis["Upstash Redis Lua EVAL\n(quota.ts: 20/day + 24h fp cache)"]
  API -->|Primary| Gem["Gemini Flash (@google/genai)"]
  API -->|Fallback| Groq["Groq Vision (groq-sdk)"]
  Trim -->|Explicit Save| DB["Dexie / IndexedDB\n(wardrobeRepo.ts)"]
  DB --> Studio["Studio Vertical Decks + Best Combo\n(SwipeDeck.tsx + harmony/engine.ts)"]
  DB --> Plan["Mon-Sat Weekly Planner & Wear Logs\n(PlanView.tsx)"]
  DB --> Backup["Validated JSON Backup\n(backup.ts)"]
  SW["Versioned Service Worker\n(public/sw.js)"] --> Studio
```

- **Storage Layer:** All IndexedDB CRUD is isolated in `src/lib/storage/wardrobeRepo.ts` (`db.ts` schema v1: `garments`, `weeks`, `wearEvents`, `settings`). `WardrobeSessionProvider.tsx` manages `URL.createObjectURL` / deferred `revokeObjectURL` lifecycles and keeps Demo Mode strictly in session memory.
- **Harmony & Planning:** Pure deterministic TypeScript in `src/lib/harmony/engine.ts` (`scorePair`, `findBestCombo`, `generateWeek`) with circular HSL color harmony, fit/fabric/pattern/vibe weights, freshness penalties, and lock/worn preservation.

---

## 6. Security & API Quota Protection

All Phase 4 & 4B protections are active and **must not be weakened**:
- **Server-Only Credentials:** `GEMINI_API_KEY`, `GROQ_API_KEY`, `UPSTASH_REDIS_REST_TOKEN`, `VISION_OWNER_TOKEN` are strictly server-only (`process.env`, zero `NEXT_PUBLIC_*` exposure).
- **Distributed Atomic Quota (`src/lib/vision/quota.ts`):** Upstash REST `EVAL` Lua scripts (`LUA_RESERVE_DAILY`, `LUA_CLIENT_LIMITS`) enforce a global `20`/day cap (counting Gemini + Groq fallback attempts atomically; aborted attempts never refunded) and per-client burst/hourly limits keyed by salted SHA-256 IP hash.
- **Production Fail-Closed:** When `VERCEL === '1'` or `VERCEL_ENV === 'production'`, missing Redis fails closed (`503 QUOTA_UNAVAILABLE`) and `VISION_ALLOW_IN_MEMORY_QUOTA` is ignored. Manual tagging works regardless.
- **Deduplication & Caching:** Distributed `SET ... NX EX 20` lock + local in-flight coalescing + 24h SHA-256 fingerprint cache (`mw:vision:fp:*`) prevent duplicate provider calls.
- **Origin & Auth:** `Sec-Fetch-Site`/`Origin` guard (`403 FORBIDDEN_ORIGIN`) + optional `crypto.timingSafeEqual` check on `VISION_OWNER_TOKEN` (`401 OWNER_AUTH_REQUIRED`).
- **Cancellation & Diagnostics:** `request.signal` propagates to Gemini `abortSignal` and Groq `signal` (`maxRetries: 0`); `src/lib/vision/diagnostics.ts` logs only sanitized metadata (never images, keys, or raw IPs).
- **Headers & Secrets:** `CSP`, `Permissions-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `HSTS` in `next.config.ts`; Git history (`2` commits prior to `b39535b`) scanned clean (`0` secrets).

---

## 7. Environment Configuration

Use `.env.example` as the template (never expose actual `.env` secret values). All external services run on free tiers:

| Variable | Purpose | Status / Notes |
|---|---|---|
| `GEMINI_API_KEY` | Google AI Studio key (primary tagging) | Configured on Vercel (free tier); optional locally |
| `GEMINI_MODEL` | Active Gemini Flash model ID (e.g. `gemini-3.8-flash` / `gemini-3.6-flash`) | Configured on Vercel |
| `GROQ_API_KEY` | Groq Console key (fallback tagging) | Configured on Vercel (free tier); optional locally |
| `GROQ_VISION_MODEL` | Groq vision model ID (e.g. `meta-llama/llama-4-scout-17b-16e-instruct`) | Configured on Vercel |
| `UPSTASH_REDIS_REST_URL` | Upstash Free Tier REST endpoint | Configured on Vercel (required in prod for `/api/scan-garment`) |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Free Tier REST bearer token | Configured on Vercel |
| `VISION_DAILY_MAX_REQUESTS` | Global daily provider attempt cap | Default `20` |
| `VISION_CLIENT_MAX_PER_HOUR` | Per-client hourly cap | Default `10` |
| `VISION_CLIENT_BURST_MAX` | Per-client 1-minute burst cap | Default `4` |
| `VISION_ALLOW_IN_MEMORY_QUOTA` | Local/single-node dev/test fallback | Ignored on Vercel production (`VERCEL=1`) |
| `VISION_OWNER_TOKEN` | Optional server-side passcode for owner-only tagging | Supported (`x-wardrobe-token` / Bearer) |

---

## 8. Licensing & Dependencies

- **Current Background-Removal Package:** `@imgly/background-removal@1.7.0` (**AGPL-3.0**). Public network hosting triggers AGPL-3.0 source-disclosure obligations unless replaced or licensed commercially.
- **Vulnerability (`npm audit`):** `2 high` in nested `node_modules/@imgly/background-removal/node_modules/zod` (`^3.23.8`, `GHSA-mrhx-c7xc-m3w5`) validating internal `ConfigSchema` only. Root `zod` is `4.6.7` (unaffected). Do **not** run `npm audit fix --force` (downgrades to breaking `1.1.5`).
- **Permissive Alternative Evaluation (Blocker):** Direct `onnxruntime-web` (MIT) was evaluated against candidate weights: `BiRefNet_lite-ONNX` (MIT card, ~224 MB—too heavy for mobile WASM + DIS5K ambiguity), `DIS`/`IS-Net` & `U-2-Net` (Apache-2.0 code, DIS5K/DUTS-TR research dataset terms), `RMBG-1.4` (non-commercial), `MODNet` (portrait-only). **Do not swap weights or change the repo license without owner approval.**

---

## 9. PWA & Data Reliability

- **Manifest & Install:** `src/app/manifest.ts` + `ServiceWorkerRegister.tsx` (`beforeinstallprompt` capture + iOS/Android instructions in `SettingsView.tsx`).
- **Versioning & Updates:** `/sw.js?v=<NEXT_PUBLIC_APP_BUILD_ID>` scopes caches to `my-wardrobe-shell-<v>` and `my-wardrobe-assets-<v>`. `activate` deletes only stale `my-wardrobe-*` caches, never touches foreign caches or IndexedDB (`my-wardrobe-db`). Updates wait cleanly until user triggers `"Update Available — Apply & Reload"` in Settings.
- **Offline:** `/studio`, `/wardrobe`, `/plan`, `/settings`, `/wardrobe/add`, dynamic `/wardrobe/[id]` fallback, harmony engine, and IndexedDB all work offline after initial visit. Never clear IndexedDB during updates or performance fixes.

---

## 10. Existing UI Preservation

The current UI is **approved and frozen**. Preserve:
- Angular M SVG & `My Wardrobe` branding, `#050505`/`#0E0E10` palette, Geist/Geist Mono typography, frosted glass hairlines.
- Welcome/Setup onboarding, vertically stacked independent `TOP` above `BOTTOM` Studio decks (no arrows/chevrons/scores), `Best Combo` white CTA, Outfit Preview, Scanner corner frame, 2/3/4/5-col Wardrobe grid, Mon–Sat Weekly Plan, Settings layout.
- Only minimal functional adjustments (e.g., real progress text, concise error recovery) are allowed.

---

## 11. Testing History (Latest Observed Results)

| Check | Result | Scope / Conditions |
|---|---|---|
| `npm run typecheck` | **PASS** (0 errors) | Real (`tsc --noEmit` after cloud backend & smart import) |
| `npm run lint` | **PASS** (0 errors, 0 warnings) | Real (`eslint .` after cloud backend & smart import) |
| `npm test` (`vitest run`) | **PASS** (8 files, **40/40** tests) | Real (`cloud-backend`, `smart-import`, `model-loader`, `fake-indexeddb`, `refineAlphaMask`, oversized WebP audit, harmony, colors; mocked HTTP fetch/Upstash) |
| `npm run build` | **PASS** (17 App Router routes) | Real (`next build` with Google OAuth, Sheets/Drive cloud routes & `segmentation.worker.ts`) |
| `npm run test:e2e` | **PASS** (**16/16** Playwright tests, `1.3m`) | Real production `next start`: `phase2`, `phase3`, `phase4`, `phase4-bg-storage`, `phase4c1`, `phase4d`, `phase4e`, `phase5-cloud-import` (simulated OAuth/Sheets/Drive across isolated BrowserContexts) |
| **9–12 MB Real-Network Benchmark & Recovery** | **COMPLETED AND VERIFIED** | Real `staticimgly.com` + `9.96–12.18 MB` (`2600×3200`–`2800×3400`): Cold (`38.5s` w/ 2 dropped chunks recovered), Corrupt Cache auto-repair (`12.4s`), Warm (`10.2s`, `0` network), Master `81.6–101.9 KB` WebP (`<=768px`), Thumb `17.7–22.8 KB`, Total IDB `332 KB`; 4× CPU Mobile cancel (`3.8s`) & retry (`25.5s`), `0` console/page errors |
| **Segmentation Quality Benchmark (7 Categories)** | **COMPLETED AND VERIFIED** | Before (`isnet_quint8`+JPEG) vs After (`isnet_fp16`+PNG+`refineAlphaMask`): `white-shirt` `847->1` components (`IoU 0.9860`), `floral-shirt` `IoU 0.9955` (`0.27%` haze), `blue-jeans` `564->1` (`IoU 0.9957`), `beige-cargo` `928->1` (`IoU 0.9883`), `black`/`checked`/`striped` `IoU 0.9919–0.9930`, `~9.0–9.8s` cached, `52–90 KB` WebP |
| **Studio Swipe Benchmark (4× CPU, 390px)** | **COMPLETED AND VERIFIED** | Post-glassmorphism upgrade (`next start`): Demo rapid swipes `5/5` registered (`02/06 -> 01/06`), `16.53 ms` avg frame duration; 60-item IDB rapid swipes `5/5` registered (`01/30 -> 06/30`), `0` Object URL churn, `0` `getAll` reads, `16.48 ms` avg frame duration |
| **Live Camera (Physical Phone)** | **Confirmed by Owner** | Owner confirmed Phase 4B camera fix resolved black preview / Android issues |
| **Live Background Removal (Local Prod)** | **COMPLETED AND VERIFIED** | Phase 4C verified in live Chromium against `next start` + real `staticimgly.com`: Desktop cold `21,350 ms` (`643×800` PNG, `392,194` alpha=0 pixels), Desktop warm Cache Storage `7,784 ms` (**2.74× faster**, `653×800` PNG, `385,790` alpha=0 pixels), Mobile `390×844` cold `69,339 ms`, `0` console/page errors. |
| **Live Vision API & Upstash (Prod)** | **PARTIAL** | Live `POST /api/scan-garment` on Vercel passed origin + Redis quota and returned `502` on dummy 1×1 PNG; full garment photo tagging not yet run live |

---

## 12. Remaining Development Priorities

1. **Physical-device & deployed verification:** Execute the physical-device checklist in `IMPLEMENTATION.md` (Android Chrome, installed Android PWA, iOS Safari, Windows webcam) and end-to-end live Vision tagging on `https://mywardrobeos.vercel.app`.
2. **Eliminate CSP `'unsafe-eval'`:** Run local segmentation inside an isolated worker context or migrate to a compatible ONNX runtime build that does not require `new Function` / unrestricted dynamic JavaScript execution.
3. **Resolve AGPL-3.0 dependency blocker:** Determine with the owner whether to retain AGPL-3.0 compliance or fund/approve an alternative permissive/commercial garment segmentation model.
4. **Preserve approved UI & privacy guarantees:** Keep the existing monochrome UI frozen, camera implementation intact, and ensure Cache Storage (`my-wardrobe-models-1.7.0`) stores only immutable model/WASM assets (never user photographs).

*(All prior UI redesign and Phase 5 proposals are cancelled and removed from the roadmap.)*

---

## 13. Instructions for the Next Development Agent

1. Read this `PROJECT_HANDOVER.md` and `SECURITY_AUDIT.md` before making changes.
2. Do **not** redesign the approved UI or rewrite the working camera capture in `AddGarmentView.tsx`.
3. Preserve distributed Redis quota protections, IndexedDB (`my-wardrobe-db`) persistence, and model-only Cache Storage boundaries (never cache user photographs).
4. Keep all processing local and free unless explicitly authorized by the owner.
