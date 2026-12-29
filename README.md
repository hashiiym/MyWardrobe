<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/assets/brand/logo-mark-white.svg">
    <img src="public/assets/brand/logo-mark-black.svg" alt="My Wardrobe logo" width="76" />
  </picture>
  <h1>My Wardrobe</h1>
  <p><strong>Your clothes. Better combinations. Less thinking.</strong></p>
  <p>A personal outfit studio for the clothes you already own.</p>
  <p>
    <a href="https://mywardrobeos.vercel.app"><strong>Launch app ↗</strong></a>
    &nbsp;·&nbsp; <a href="#getting-started">Run locally</a>
    &nbsp;·&nbsp; <a href="#architecture">Architecture</a>
    &nbsp;·&nbsp; <a href="https://github.com/hashiiym/MyWardrobe/issues">Report an issue</a>
  </p>
  <p>
    <img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-18181B?style=flat-square&logo=typescript&logoColor=white" />
    <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-18181B?style=flat-square&logo=tailwindcss&logoColor=white" />
    <img alt="Local first" src="https://img.shields.io/badge/Local--first-18181B?style=flat-square" />
    <img alt="Installable PWA" src="https://img.shields.io/badge/Installable-PWA-18181B?style=flat-square" />
  </p>
</div>

---

## The idea

Getting dressed for college should not be another decision to make every morning. My Wardrobe turns your existing clothes into a digital collection that you can mix, match and plan in seconds.

Scan a shirt or a pair of trousers, remove its background, save it to your personal wardrobe and swipe through combinations. When you cannot decide, **Best Combo** finds a compatible outfit from the items you actually own.

The philosophy is **silent intelligence**: useful recommendation logic underneath, a distraction-free interface on the surface. No visible compatibility scores, mandatory accounts or unnecessary dashboards.

## A look inside

<div align="center">
  <img src="public/assets/reference/approved-ui.png" alt="Original My Wardrobe design reference showing onboarding, studio, scanner, wardrobe and planner" width="100%" />
  <p><sub>Original product design reference — not a screenshot of the current production build.</sub></p>
</div>

<table>
  <tr>
    <td align="center" width="33%"><strong>Studio</strong></td>
    <td align="center" width="33%"><strong>Wardrobe</strong></td>
    <td align="center" width="33%"><strong>Weekly plan</strong></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/qa/phase-3/studio-390.png" alt="Studio with independent top and bottom garment decks" width="240" /></td>
    <td align="center"><img src="docs/qa/phase-3/wardrobe-390.png" alt="Digital wardrobe grid" width="240" /></td>
    <td align="center"><img src="docs/qa/phase-3/plan-390.png" alt="Monday to Saturday outfit planner" width="240" /></td>
  </tr>
</table>

<sub>Earlier mobile QA captures from the repository. The current Studio and showroom preview have since received visual and performance refinements.</sub>

## Features

| Feature | Experience |
| :--- | :--- |
| **Digital wardrobe** | Capture or upload clothes, remove backgrounds, edit garment attributes and organize tops and bottoms. |
| **Swipe Studio** | Two independent, vertically stacked smoked-glass decks with tactile spring animations, garment locks and an accessible picker. |
| **Best Combo** | Local, deterministic outfit recommendations based on color, fabric, fit, pattern, style and recent wear. |
| **Virtual showroom** | A headless mannequin-inspired 2.5D composition with garment-aware alignment, architectural lighting and a display platform. |
| **Intelligent scanning** | Browser-side segmentation with adaptive model quality, alpha-mask refinement, cached runtime assets and manual recovery options. |
| **Optional vision tagging** | Gemini and Groq can prefill garment attributes after consent. Manual editing works without either provider. |
| **Weekly planner** | Plan Monday–Saturday outfits, lock combinations, mark outfits worn and undo wear events. |
| **Local-first PWA** | Install on supported phones and desktops; browse saved clothes and find combinations offline after setup. |
| **Storage & backups** | Efficient transparent images, storage breakdown, safe cache controls, ZIP & JSON export, and Smart Import ([IMPORT_FORMAT.md](IMPORT_FORMAT.md)). |
| **Cloud sync (optional)** | Sign in with Google to sync wardrobe metadata to Google Sheets and garment images privately in Drive `appDataFolder`, with automatic fresh-browser restore. |
| **Demo mode** | Explore nine bundled sample garments without mixing them with personal wardrobe data. |

## How it works

```mermaid
flowchart TD
    A[Camera or gallery] --> B[Local image processing]
    B --> C[Background removal and mask refinement]
    C --> D[Review garment details]
    D -->|Optional, with consent| E[Next.js vision API]
    E --> F[Redis quota and cache]
    F --> G[Gemini / Groq]
    G --> D
    D --> H[(IndexedDB)]
    H --> I[Swipe Studio]
    H --> J[Local harmony engine]
    J --> I
    I --> K[Showroom preview]
    I --> L[Weekly planner and wear history]
    L --> H
```

### Built to stay lightweight

- **Local intelligence:** outfit matching never needs a vision API call. It runs against real inventory IDs and respects garment locks.
- **Adaptive segmentation:** `isnet_fp16` favors quality on normal devices; `isnet_quint8` is available for fast processing on low-memory devices. Higher-quality retries and mask refinement help recover difficult cutouts.
- **Two-tier images:** master cutouts up to **768px** and optional display thumbnails up to **300px**, using transparent WebP with PNG fallback. Original camera photos are not retained by default.
- **Smooth interaction:** interruptible card motion, predecoded neighboring images, stable object URLs and targeted persistence updates minimize work while swiping.
- **Quota-aware tagging:** server-side Redis reservations count provider attempts, including fallbacks. If production quota enforcement is unavailable, automatic tagging fails closed; manual tagging remains available.

## Architecture

| Layer | Technology |
| :--- | :--- |
| Application | Next.js App Router · React · TypeScript |
| Interface | Tailwind CSS · Geist · Lucide |
| Motion | Motion (`motion/react`) |
| Local persistence | Dexie · IndexedDB |
| Image processing | IMG.LY background removal · ONNX Runtime Web · Canvas |
| Optional vision | Google Gemini · Groq |
| API protection | Upstash Redis · Zod |
| Offline & installation | Web App Manifest · Service Worker · Cache Storage |
| Testing | Vitest · Playwright |
| Deployment | Vercel |

<details>
<summary><strong>Explore the project structure</strong></summary>

```text
MyWardrobe/
├── src/
│   ├── app/                  # App Router pages, manifest and API route
│   ├── components/
│   │   ├── onboarding/       # Welcome and wardrobe setup
│   │   ├── scanner/          # Capture, processing and review
│   │   ├── studio/           # Swipe decks, preview and outfit actions
│   │   ├── wardrobe/         # Collection and garment editor
│   │   ├── planner/          # Weekly planning
│   │   ├── settings/         # Backups, storage and install controls
│   │   ├── providers/        # Local state and image URL lifecycle
│   │   ├── pwa/              # Service worker and app installation
│   │   └── shell/            # Responsive navigation
│   ├── lib/
│   │   ├── cloud/            # Modular Google Sheets, Drive & OAuth adapters
│   │   ├── harmony/          # Local outfit recommendation engine
│   │   ├── image/            # Worker segmentation, loader and compression
│   │   ├── storage/          # IndexedDB v2, backups and smart ZIP/JSON import
│   │   ├── vision/           # Server-only tagging and quota enforcement
│   │   └── demo/             # Isolated sample inventory
│   └── types/                # Domain models
├── public/
│   ├── assets/               # Branding, garments and design references
│   ├── sw.js                 # Versioned service worker
│   └── offline.html
├── tests/                    # Unit and browser tests
├── docs/                     # Assets, examples and QA evidence
├── IMPORT_FORMAT.md          # Smart ZIP/JSON import schema & samples
├── IMPLEMENTATION.md         # Development and verification history
├── SECURITY_AUDIT.md          # Security and dependency review
└── PROJECT_HANDOVER.md       # Continuation context
```

</details>

## Getting started

Use a supported Node.js release (Node.js 24 recommended) and npm. The core application does not require an API key, external database or account.

```bash
git clone https://github.com/hashiiym/MyWardrobe.git
cd MyWardrobe
npm ci
npm run dev
```

Open **http://localhost:3000** and either add your clothes or explore Demo Mode.

<details>
<summary><strong>Optional: configure automatic garment tagging</strong></summary>

Copy `.env.example` to `.env.local` (`cp .env.example .env.local` on macOS/Linux; `Copy-Item .env.example .env.local` in PowerShell).

```dotenv
# Primary vision provider
GEMINI_API_KEY=
GEMINI_MODEL=

# Fallback vision provider
GROQ_API_KEY=
GROQ_VISION_MODEL=

# Distributed quota enforcement (required for production vision tagging)
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# Application quota limits (provider attempts, not successful scans)
VISION_DAILY_MAX_REQUESTS=20
VISION_CLIENT_MAX_PER_HOUR=10
VISION_CLIENT_BURST_MAX=4

# Optional owner-only access protection
VISION_OWNER_TOKEN=

# Optional Google Workspace Cloud Sync (Google Sheets + Drive appDataFolder)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
CLOUD_SESSION_SECRET=
```

1. Obtain credentials from [Google AI Studio](https://aistudio.google.com/apikey) and/or [Groq Console](https://console.groq.com/keys). Select an active image-capable model supported by your account.
2. Create a Redis database in [Upstash](https://console.upstash.com/) and copy its REST URL and read/write token for production quota enforcement.
3. To enable Google Cloud Sync, create a free **OAuth 2.0 Web Client** in Google Cloud Console (enable Google Sheets API & Google Drive API), authorize `/api/auth/google/callback`, and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and a random `CLOUD_SESSION_SECRET`.
4. Restart the development server after setting environment variables. For deployment, set the same values in Vercel's environment settings and redeploy.

Keep keys server-side. Never commit `.env.local`, use `NEXT_PUBLIC_` for secrets, or paste secrets into issues. Free-tier usage is subject to provider limits and account billing configuration.

</details>

### Install on your phone

Open [My Wardrobe](https://mywardrobeos.vercel.app) over HTTPS. In Android Chrome, open the browser menu and choose **Install app** or **Add to Home screen**, where available. On iOS, use Safari's **Share → Add to Home Screen**. Installation support depends on the browser and device.

The app can then launch in a standalone window. Local wardrobe browsing, outfit matching and planning work offline after the app shell has been cached; background removal requires its model and runtime assets to be cached first. External vision tagging requires internet access.

## Performance & storage

The project records real browser benchmarks rather than treating successful builds as performance proof.

| Optimization | Reported result |
| :--- | :--- |
| Transparent WebP master + thumbnail | **86–89% smaller** than the original PNG in three sample-garment comparisons |
| Mask refinement | Removed disconnected background speckles in the documented seven-garment benchmark |
| Studio swipe interaction | All **5/5** rapid swipes registered in the reported demo and 60-item tests |
| Swipe frame pacing | Approximately **16.5 ms** in the documented 4× CPU-throttled browser test |

<sub>Source: <a href="IMPLEMENTATION.md">implementation report</a>. These are sample measurements, not guarantees across devices or photographs.</sub>

Model weights can consume substantially more storage than the wardrobe itself. Storage is browser-managed and varies by available disk space, browser and OS. Use Settings to inspect usage, request persistent storage where supported, manage caches and export backups. Clearing model assets may require another download before the next scan.

## Privacy & security

Personal wardrobe images, outfit plans and wear history are stored in your browser, not a hosted wardrobe database. Background removal runs on-device. Optional automatic tagging sends a small garment preview to the configured vision provider only after consent. Redis holds temporary quota and tagging-cache metadata, not the wardrobe photo collection. Provider data handling is governed by their respective terms.

Local-first does not mean permanent storage: clearing site data, browser eviction or losing a device can remove your wardrobe. Export a JSON backup periodically. See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for current protections and unresolved issues.

## Development & testing

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

For browser tests, install the Playwright browser if needed (`npx playwright install chromium`), start the production build in one terminal, then run tests in another:

```bash
npm run start -- -H 127.0.0.1 -p 3099
# In a separate terminal:
npm run test:e2e
```

The latest implementation report records **40/40 unit tests**, **16/16 Playwright tests**, and successful typecheck, lint and production build. These are reported results; physical-device sign-off, live interactive Google OAuth login and live provider verification remain separate tasks.

Deploy as a regular Next.js application, not a static export. Server-side vision tagging requires a server runtime; camera and PWA features require HTTPS outside localhost.

## Current scope & next steps

My Wardrobe is a working, evolving MVP. The showroom is an approximate 2.5D styling visualization, not a fitted 3D avatar or a measurement-based virtual try-on. Decorative mannequin elements do not represent additional wardrobe inventory.

- [ ] Improve realistic garment proportions and explore optional true virtual try-on.
- [ ] Complete physical Android, iOS and desktop device verification.
- [ ] Further reduce segmentation startup time without compromising quality.
- [ ] Remove the remaining CSP `unsafe-eval` requirement through a compatible isolated runtime.
- [ ] Resolve outstanding dependency licensing and audit findings.

## Project notes & licensing

- [Implementation history and benchmarks](IMPLEMENTATION.md)
- [Smart import format specification](IMPORT_FORMAT.md)
- [Security and dependency audit](SECURITY_AUDIT.md)
- [Project handover](PROJECT_HANDOVER.md)
- [Asset inventory](docs/ASSET_MAP.md)

No root project license is currently declared. Third-party dependencies retain their own licenses. In particular, `@imgly/background-removal` is AGPL-3.0; its licensing obligations, model terms and reported nested dependency vulnerability require review before broader distribution or commercial use. See the security audit for details. This README does not grant an additional license or resolve those obligations.

---

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/assets/brand/logo-mark-white.svg">
    <img src="public/assets/brand/logo-mark-black.svg" alt="My Wardrobe" width="32" />
  </picture>
  <p><strong>Less deciding. More living.</strong></p>
  <p>Designed and developed by <a href="https://github.com/hashiiym">Muhammed Hashim C H</a></p>
  <sub><a href="https://mywardrobeos.vercel.app">My Wardrobe</a> · Built for everyday life.</sub>
</div>
