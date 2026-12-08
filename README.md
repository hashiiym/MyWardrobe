# My Wardrobe

**Your clothes. Better combinations. Less thinking.**

My Wardrobe is a local-first, responsive web application and installable PWA for college outfit planning. Digitize the tops and bottoms you already own, browse them independently using two vertically stacked swipe decks, find compatible exact-inventory outfits offline via **Best Combo**, and plan your Monday–Saturday week without dashboards, score rings, or mandatory accounts.

---

## Verified Screenshots

| Mobile Studio (`390px`) | Desktop Studio (`1440px`) | Weekly Plan (`390px`) | Settings (`390px`) |
|---|---|---|---|
| ![Studio Mobile](docs/qa/phase-3/studio-390.png) | ![Studio Desktop](docs/qa/phase-3/studio-1440.png) | ![Weekly Plan](docs/qa/phase-3/plan-390.png) | ![Settings](docs/qa/phase-3/settings-390.png) |

---

## Key Features

- **Independent Vertical Studio Decks (`TOP` above `BOTTOM`):** Touch/pointer drag (`motion/react` spring physics with `touch-action: pan-y`), keyboard `ArrowLeft`/`ArrowRight`, accessible picker modal, and per-deck lock toggles. Zero arrow/chevron clutter.
- **Silent Local Harmony Engine:** Deterministic compatibility scoring across color (circular HSL + neutral handling), fit balance, fabric, pattern, style vibe, and recent wear freshness (`src/lib/harmony/engine.ts`). Works 100% offline against exact local inventory IDs—no scores or AI text exposed in UI.
- **Local-First Garment Capture & Processing:** Rear camera `getUserMedia` capture or file upload (`<= 20 MB`), lazy browser-side `@imgly/background-removal` segmentation, alpha trimming & `<= 800px` PNG encoding, foreground color estimation, and `"Keep Original Photo"` fallback (`src/lib/image/pipeline.ts`).
- **Optional Server-Side Vision Tagging:** Consent-gated `POST /api/scan-garment` using Gemini Flash (`@google/genai`) as primary and Groq vision (`groq-sdk`) as fallback, bounded to 2 MB with strict Zod schema validation. The app works completely in **manual-only mode** with zero API keys.
- **Monday–Saturday Weekly Planner & Wear Logs:** Local calendar week navigation, `Plan Week` respecting locked/worn/past dates, idempotent `Mark Worn` with same-date conflict confirmation and `Undo`, preserving deleted garment snapshots in wear history.
- **Isolated Demo Mode:** Opt-in Demo Mode uses the 9 bundled sample garments in `public/assets/garments/` without touching your personal IndexedDB records.
- **PWA & Full Backups:** Web App Manifest, versioned Service Worker (`public/sw.js`) for offline shell/navigation, and Zod-validated JSON backup export/import including binary garment images.

---

## Tech Stack & Architecture

- **Framework:** Next.js 16.5 (App Router), React 19, TypeScript (`strict: true`), Tailwind CSS v4
- **Animation & Icons:** `motion` (`motion/react`), `lucide-react`
- **Local Persistence:** Dexie (IndexedDB) abstracted behind `src/lib/storage/wardrobeRepo.ts` (no direct Dexie imports in UI components)
- **Validation:** `zod`
- **Background Removal:** `@imgly/background-removal` (lazy-loaded client WASM runtime)
- **Optional Vision:** `@google/genai`, `groq-sdk` (server-only route)
- **Testing:** Vitest (`fake-indexeddb`) + Playwright

### Project Structure

```text
src/
  app/
    api/scan-garment/route.ts    # Optional server-only vision tagging endpoint
    manifest.ts                  # Web App Manifest
    page.tsx                     # Welcome & Setup onboarding
    studio/page.tsx              # Primary vertically stacked Studio
    wardrobe/page.tsx            # Collection grid & search/filter
    wardrobe/add/page.tsx        # Camera/upload -> segmentation -> review/save
    wardrobe/[id]/page.tsx       # Detail, edit & deletion reconciliation
    plan/page.tsx                # Mon–Sat weekly planner
    settings/page.tsx            # Backups, storage, install guidance & Demo toggle
  components/
    brand/                       # Supplied angular M mark & wordmark
    onboarding/                  # Welcome & Setup flow
    planner/                     # Weekly planner & day editor
    providers/                   # WardrobeSessionProvider (IndexedDB + Demo isolation)
    pwa/                         # Production ServiceWorkerRegister + install prompt capture
    scanner/                     # Camera, processing stages, Review form
    settings/                    # Backup/reset/install dialogs
    shell/                       # Responsive mobile bottom nav & desktop top nav
    studio/                      # SwipeDeck, OutfitPreviewDialog, PlanWearSheet
    wardrobe/                    # Wardrobe grid & detail editor
  lib/
    dates.ts                     # Local YYYY-MM-DD & Mon–Sat week helpers
    demo/demoData.ts             # Isolated 9-item sample catalog
    harmony/engine.ts            # Pure compatibility & week planning engine
    image/pipeline.ts            # Validation, WASM segmentation, alpha trim & color extraction
    storage/db.ts                # Dexie v1 schema
    storage/wardrobeRepo.ts      # Transactional CRUD & wear-stat reconciliation
    storage/backup.ts            # Versioned JSON export/import + Zod validation
    vision/                      # Server schema & Gemini/Groq provider adapters
  types/wardrobe.ts              # Core data model & option enums
public/
  assets/                        # Brand marks, backgrounds, demo garments, reference
  sw.js                          # Versioned production service worker
  offline.html                   # Offline fallback page
docs/
  ASSETS.md                      # Preserved asset-pack README
  ASSET_MAP.md                   # Inspected asset paths, sizes, alpha & usage
  qa/                            # Phase 1, 2, 3 Playwright verification screenshots
tests/
  unit/                          # Vitest unit tests (harmony, storage/backup, vision API)
  e2e/                           # Playwright E2E tests (Phase 2 & Phase 3)
```

---

## Getting Started

### Prerequisites
- Node.js `>= 20` (tested on Node `v24.14.0` and npm `11.9.0`)

### Install & Run Locally

```bash
npm install
cp .env.example .env.local   # Optional: only needed if enabling server-side vision tagging
npm run dev
```

Open `http://localhost:3000`.

### Environment Variables (Optional)

My Wardrobe runs **fully in manual-only mode without any API keys or Redis**. To enable optional automatic garment attribute pre-filling (`POST /api/scan-garment`), configure server-only variables in `.env.local` locally or in **Vercel Project Settings → Environment Variables** (never prefix secrets with `NEXT_PUBLIC_`):

```env
# Optional vision providers (verify active model IDs in provider docs before setting)
GEMINI_API_KEY=          # Google AI Studio key; e.g. GEMINI_MODEL=gemini-3.8-flash
GEMINI_MODEL=
GROQ_API_KEY=            # Groq Console key; e.g. GROQ_VISION_MODEL=meta-llama/llama-4-scout-17b-16e-instruct
GROQ_VISION_MODEL=

# Distributed quota & rate limiting (Upstash Redis Free Tier REST API — required in production)
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
VISION_DAILY_MAX_REQUESTS=20
VISION_CLIENT_MAX_PER_HOUR=10
VISION_CLIENT_BURST_MAX=4

# Optional owner-only passcode for personal deployments
VISION_OWNER_TOKEN=
```

#### Configuring Upstash Free Tier + Vercel Production
1. Create a free-tier Redis database in **Upstash Console** (no paid plan or billing required) and copy its **REST URL** and **REST Token**.
2. In **Vercel → Project Settings → Environment Variables**, add `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and optionally `GROQ_API_KEY`, `GROQ_VISION_MODEL`, and `VISION_OWNER_TOKEN` (keep `VISION_DAILY_MAX_REQUESTS=20`).
3. Redeploy so the updated environment variables take effect. If Redis is not configured in production, `POST /api/scan-garment` intentionally **fails closed** (`503 QUOTA_UNAVAILABLE`) while manual garment review/saving works normally.

---

## Privacy, Camera, Offline & Licensing Notes

- **Local-First Storage & Backups:** All personal garments (PNG Blobs), weekly plans, and wear logs live in your browser's IndexedDB. Browser eviction or clearing site data removes local records—use **Settings → Export Wardrobe** periodically to download a full `.json` backup (including embedded garment images), and **Import Backup** to restore safely.
- **External Image Tagging & Temporary Redis Caching:** Automatic attribute tagging (`POST /api/scan-garment`) is strictly opt-in behind explicit user consent. When invoked, a small (`<= 448px`) JPEG preview is sent over HTTPS to Gemini (primary) or Groq (fallback) and is not stored on the app server. Upstash Redis temporarily caches only a salted SHA-256 hash of client IP (for rate limiting), the daily attempt counter, and a 24-hour SHA-256 image-fingerprint → extracted JSON tag cache (`mw:vision:fp:*`) so repeat scans do not burn extra quota. Once a daily quota attempt is reserved, it stays counted even if the client aborts.
- **Camera Permissions & Fallbacks:** Live camera capture (`facingMode: { ideal: 'environment' }`) progressively relaxes resolution/facing constraints for laptop and older mobile webcams, checks nonzero video dimensions before enabling capture, and offers **Retry Camera**, **Use Device Camera** (`capture="environment"`), and **Upload from Gallery**. HTTPS (or `localhost`) is required by browsers for `getUserMedia` and Service Workers.
- **Offline Capabilities:** After visiting the built app online, the versioned Service Worker (`/sw.js?v=<buildId>`) caches the app shell and core routes (`/studio`, `/wardrobe`, `/plan`, `/settings`), falls back safely on unvisited `/wardrobe/[id]` routes, preserves IndexedDB across updates, and lets your wardrobe & Best Combo harmony engine run offline. Browser-side background removal works offline only after its runtime/model weights are cached by the browser; optional vision tagging always requires an active internet connection and never caches `POST /api/scan-garment`.
- **Segmentation Library Licensing:** `@imgly/background-removal` (`v1.7.0`) is licensed under **AGPL-3.0** (`node_modules/@imgly/background-removal/LICENSE.md`). See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for the full dependency license inventory and evaluation of permissive alternatives (including `BiRefNet` size/DIS5K dataset trade-offs, `RMBG-1.4` non-commercial terms, and `MODNet` portrait scope) prior to public/commercial hosting.

---

## Testing & Quality Checks

```bash
npm run typecheck   # TypeScript strict check (tsc --noEmit)
npm run lint        # ESLint Next.js + React Hooks rules
npm test            # Vitest unit tests (harmony engine, Dexie repo/backups, vision API)
npm run build       # Production Next.js build
npm run test:e2e    # Playwright E2E against running production server
```

> **Note:** To run `npm run test:e2e`, start the production build (`npm run start -- -H 127.0.0.1 -p 3099`) or set `QA_BASE_URL` to your running server URL.

---

## Deployment

Deploy as a standard Node.js / Next.js server (do **not** use `output: 'export'`, as `POST /api/scan-garment` requires server execution):

1. Build: `npm run build`
2. Configure optional server environment variables (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_VISION_MODEL`) in your hosting provider's secret store.
3. Serve over **HTTPS** (`npm run start`) so camera capture (`getUserMedia`) and the PWA Service Worker (`/sw.js`) register cleanly.
