# Security, Privacy, Quota & Dependency Audit — My Wardrobe

**Audit Scope:** Phases 4 & 4B Production Hardening (`src/`, `public/`, `package.json`, `package-lock.json`, `next.config.ts`, Git history)  
**Project Name:** My Wardrobe  
**License Status:** Unchanged (owner approval required before altering repository licensing)

---

## 1. Executive Summary

My Wardrobe keeps all user garments, weekly plans, and wear history locally in IndexedDB with zero mandatory accounts or cloud database. Optional server-side garment attribute tagging (`POST /api/scan-garment`) is protected by atomic Redis Lua (`EVAL`) quota reservation, distributed in-flight deduplication, image-fingerprint reuse, same-origin checks, optional owner passcode auth, upstream cancellation, and fail-closed production enforcement.

---

## 2. Phase 4B Critical Fixes vs Previously Implemented Behavior

### Module 4B.1 — Camera Reliability (`src/components/scanner/AddGarmentView.tsx`)
- **Previously Implemented:** Basic always-mounted `<video>`, `cameraRequestIdRef` stale-stream cleanup, `visibilitychange`/`pagehide` track cleanup.
- **New Phase 4B Fixes:**
  - **Progressive Constraint Fallback:** Attempts `{ facingMode: { ideal }, 1280x1600 }` → `{ facingMode: { ideal }, 1280x720 }` → `{ facingMode }` → `{ video: true }` so laptop webcams and older Android devices do not fail on strict constraints.
  - **Nonzero Dimension & Playback Readiness (`waitForVideoDimensions`):** Waits for `loadedmetadata`/`loadeddata`/`canplay`/`resize` until `videoWidth > 0 && videoHeight > 0` before marking the stream active, eliminating black laptop preview captures.
  - **Distinct Error States & Functional Retry:** Separates `NotAllowedError`, `NotReadableError`, `OverconstrainedError`, and `NotFoundError` with an active **Retry Camera** action.
  - **Dual File Inputs:** Separate native camera fallback input (`accept="image/*" capture="environment"`) alongside independent gallery upload (`accept="image/jpeg,image/png,image/webp,image/*"` with no `capture`).
  - **Duplicate Init Prevention:** Guards concurrent `getUserMedia` calls via `cameraInFlightRef`.
- **Headers Compatibility (`next.config.ts`):** `Content-Security-Policy` (`media-src 'self' blob: mediastream:`, `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`) and `Permissions-Policy: camera=(self), ...` verified compatible with camera preview, WebAssembly, and installed PWA operation.

### Module 4B.2 — Distributed Atomic Quota (`src/lib/vision/quota.ts`, `src/app/api/scan-garment/route.ts`)
- **Previously Implemented (and Corrected):** Phase 4 initially used a `/pipeline` `GET` + `INCR` check (which had a TOCTOU race condition across concurrent serverless instances) and permitted `VISION_ALLOW_IN_MEMORY_QUOTA=true` in production.
- **New Phase 4B Fixes:**
  - **Atomic Redis Lua `EVAL` Scripts:** Replaced `/pipeline` check-then-increment with single-command atomic `EVAL` scripts (`LUA_RESERVE_DAILY` and `LUA_CLIENT_LIMITS`) via Upstash Redis REST POST.
  - **Strict 20/Day Cap Including Fallback:** `reserveGlobalProviderAttempt()` runs atomically before Gemini and again before Groq fallback. Aborted requests are never refunded.
  - **No Production In-Memory Bypass:** When `VERCEL === '1'` or `VERCEL_ENV === 'production'`, `isQuotaEnforcementAvailable()` requires distributed Redis and ignores `VISION_ALLOW_IN_MEMORY_QUOTA`.
  - **Cross-Instance Request Deduplication:** Distributed `SET ... NX EX 20` lock (`mw:vision:lock:<fp>`) paired with 24h fingerprint cache (`mw:vision:fp:<fp>`) and local coalescing prevents duplicate concurrent provider calls across instances.
  - **Auth & Same-Origin:** `VISION_OWNER_TOKEN` checked via `crypto.timingSafeEqual` (server-only); `Sec-Fetch-Site` / `Origin` acts as supplementary cross-site protection, not auth.

---

## 3. Module 4B.3 — Background Removal & Licensing Blocker Analysis

- **Current Package:** `@imgly/background-removal@1.7.0` (`AGPL-3.0`).
- **Nested Vulnerability (`npm audit`):** `2 high` in transitive `node_modules/@imgly/background-removal/node_modules/zod` (`^3.23.8`, `GHSA-mrhx-c7xc-m3w5`). Root `zod` (`4.6.7`) is unaffected; nested `zod@3.x` only validates internal library `ConfigSchema`. `npm audit fix --force` was intentionally **not** run because it downgrades `@imgly/background-removal` to breaking `1.1.5`.
- **Evaluated Open-Source ONNX Alternatives (for replacing AGPL-3.0 with `onnxruntime-web` MIT):**
  1. **`ZhengPeng7/BiRefNet` / `onnx-community/BiRefNet_lite-ONNX` (MIT model card):** `BiRefNet_lite-ONNX` weights are **~224 MB** (full `BiRefNet-ONNX` is 490–973 MB), causing unacceptable mobile download sizes and mobile WASM memory exhaustion; DIS5K-trained variants also carry DIS5K research dataset provenance ambiguity.
  2. **`xuebinqin/DIS` (`IS-Net`) / `U-2-Net` (Apache-2.0 code):** Code is Apache-2.0, while pre-trained weights derive from `DIS5K` / `DUTS-TR` non-commercial research datasets without explicit commercial weight redistribution clearance.
  3. **`briaai/RMBG-1.4`:** Custom `bria-rmbg-1.4` non-commercial license (commercial use requires paid license).
  4. **`MODNet` (Apache-2.0):** Portrait human matting only; unsuitable for isolated flat-lay shirts and trousers.
- **Blocker & Decision:** No lightweight (`< 50 MB`), mobile-safe, unambiguously commercially permissive general/garment segmentation ONNX weight file with verified provenance/checksum is available without either accepting AGPL-3.0 obligations (`@imgly/background-removal`) or obtaining explicit owner approval/commercial licensing. **No dependency swap or license change was performed.**

---

## 4. Module 4B.4 — Production Env & Privacy Notes

- **Verified Model Docs:** Updated `.env.example` and `README.md` with current Gemini API Flash guidance (`gemini-3.8-flash` / `gemini-3.6-flash`), Groq vision docs (`meta-llama/llama-4-scout-17b-16e-instruct`, `console.groq.com/docs/vision`), Upstash Free Tier REST setup, and all quota variables (`VISION_DAILY_MAX_REQUESTS=20`, `VISION_CLIENT_MAX_PER_HOUR=10`, `VISION_CLIENT_BURST_MAX=4`, optional `VISION_OWNER_TOKEN`).
- **Git Secret Scan:** Scanned all commits in Git history (`0` secrets found; `.env` excluded by `.gitignore`).
- **Privacy:** External image tagging sends only a consent-gated `<= 448px` JPEG preview to Gemini/Groq and is not stored on the server. Redis stores only a salted SHA-256 IP hash, daily counter, and 24-hour image-fingerprint → extracted attribute cache (`mw:vision:fp:*`).

---

## 5. Remaining Limitations & Hardware Checklist Status

- **Hardware / Live Provider Boundary:** Headless Chromium Playwright tests used `canvas.captureStream()` and mocked `getUserMedia` errors (`OverconstrainedError`, `NotReadableError`, `NotAllowedError`), blocked `staticimgly.com` CDN for deterministic offline fallback, and mocked Upstash/provider calls in unit tests. **Physical device camera/torch hardware, live ONNX CDN segmentation downloads, live Upstash Redis REST, and live Gemini/Groq API responses are NOT claimed as tested here** and require running the physical-device checklist in `IMPLEMENTATION.md`.


## Phase 4C Security & Runtime Update

- **CSP Weakening — `'unsafe-eval'` Remaining Security Concern (`next.config.ts`):** `script-src` currently allows `'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval' blob:`. This CSP is **NOT fully hardened**: `'unsafe-eval'` was required in addition to `blob:` because `onnxruntime-web` bundled inside `@imgly/background-removal@1.7.0` dynamically imports `blob:` WASM JS glue and invokes `new Function` during session execution in Chromium (`Evaluating a string as JavaScript violates...`). All other directives (`object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `Permissions-Policy`) remain strict.
- **Future Remediation (Remove `'unsafe-eval'`):** Run segmentation inside a dedicated, origin-isolated Web Worker (`worker-src` / sandboxed execution) or migrate to an ONNX Runtime Web / WASM build configured not to use dynamic `new Function` / string evaluation so `'unsafe-eval'` can be removed from the main-document `script-src`.
- **Model Cache Scope & Privacy (`src/lib/image/pipeline.ts`, `public/sw.js`):** `withModelCacheFetch` (`my-wardrobe-models-1.7.0`) caches **only** immutable `GET` requests under `https://staticimgly.com/@imgly/background-removal-data/`. User photographs, canvas blobs, and garment images are **never** written to Cache Storage (or SW caches). `public/sw.js` `activate` preserves `my-wardrobe-models-1.7.0` and deletes only stale `my-wardrobe-*` caches without touching IndexedDB.
- **Verification Scope:** `npm run typecheck`, `npm run lint`, `npm test` (22/22), `npm run build`, `npm run test:e2e` (6/6), and a live Chromium background-removal benchmark against real `staticimgly.com` assets all passed after final edits.

