# Asset Map — My Wardrobe

All supplied assets live under `public/assets/` and are served by Next.js at `/assets/...` (never `/public/assets/...`).
Every PNG dimension and alpha channel below was inspected directly from the workspace files.

## Reference & Documentation
| Asset path | Format / Dimensions | Purpose & Rules |
|---|---|---|
| `/assets/reference/approved-ui.png` | PNG, 1448 × 1086 (opaque) | Approved visual reference board (`UI_REFERENCE` equivalent). Inspected side-by-side during QA; never used as a live page background or UI screenshot component. |
| `docs/ASSETS.md` | Markdown | Preserved copy of the original asset-pack `README.md`. |

> **Workspace note:** `PRD.md`, `UI_REFERENCE.png`, and `ANTIGRAVITY_MASTER_PROMPT.md` were supplied inline/via `public/assets/reference/approved-ui.png` rather than as separate root files.

## Brand & Metadata Icons
| Asset path | Format / Dimensions / Alpha | Screen / Integration |
|---|---|---|
| `/assets/brand/logo-mark-white.svg` | SVG (viewBox `0 0 120 100`) | Primary angular M mark in dark header, Welcome, Setup, Studio, and Settings. |
| `/assets/brand/logo-mark-white.png` | PNG, 1200 × 1000 (RGBA alpha) | Raster fallback if needed for dark contexts. |
| `/assets/brand/wordmark-white.png` | PNG, 1274 × 212 (RGBA alpha) | Brand wordmark lockup on Welcome/header (`aspect-[1274/212]`, transparent). |
| `/assets/brand/logo-mark-black.svg` / `.png` | SVG / PNG 1200 × 1000 (RGBA alpha) | Reserved for light surfaces only when appropriate. |
| `/assets/brand/wordmark-black.png` | PNG, 1274 × 212 (RGBA alpha) | Reserved for light surfaces only when appropriate. |
| `/assets/brand/app-icon-dark-192.png` | PNG, 192 × 192 | Web App Manifest (`purpose: "any"`). |
| `/assets/brand/app-icon-dark-512.png` | PNG, 512 × 512 | Web App Manifest (`purpose: "any"`). |
| `/assets/brand/app-icon-maskable-512.png` | PNG, 512 × 512 | Web App Manifest (`purpose: "maskable"`). |
| `/assets/brand/apple-touch-icon.png` | PNG, 180 × 180 | `<link rel="apple-touch-icon">` metadata. |
| `/assets/brand/favicon.ico` | ICO, 2298 B | Root favicon metadata. |

## Backgrounds
| Asset path | Format / Dimensions | Screen / Integration |
|---|---|---|
| `/assets/backgrounds/fabric-onboarding-1080x1920.png` | PNG, 1080 × 1920 (opaque) | Welcome monochrome editorial hero fabric photo & Setup lower fabric photography (`object-cover`). |
| `/assets/backgrounds/architecture-hero.svg` | SVG, 1920 × 1080 | Subtle architectural monochrome backdrop on desktop Welcome/Preview stage. |
| `/assets/backgrounds/architecture-hero.png` | PNG, 1920 × 1080 | Raster equivalent of architectural hero. |
| `/assets/backgrounds/fabric-texture-source.png` | PNG, 236 × 249 | Reference source texture (unused directly to avoid clutter). |

## Demo-Only Garment Cutouts (`800 × 800`, RGBA alpha)
> **Strict Isolation Rule:** Used **only** when the user explicitly enters isolated Demo Mode or during visual QA matching. New users always start with an empty real IndexedDB inventory. Source crops are smaller than 800px and centered on 800 × 800 transparent canvases; rendered with `object-contain` and zero opaque rectangles.

| Asset path | Category | Sample Label |
|---|---|---|
| `/assets/garments/blush-oxford.png` | `top` | Blush Pink Oxford (default Studio/Preview top in demo) |
| `/assets/garments/olive-shirt.png` | `top` | Olive Overshirt |
| `/assets/garments/white-shirt.png` | `top` | Crisp White Shirt |
| `/assets/garments/navy-shirt.png` | `top` | Navy Oxford Shirt |
| `/assets/garments/checked-shirt.png` | `top` | Charcoal Checked Shirt |
| `/assets/garments/black-shirt.png` | `top` | Matte Black Shirt |
| `/assets/garments/beige-cargo.png` | `bottom` | Beige Cargo Trousers (default Studio/Preview bottom in demo) |
| `/assets/garments/blue-jeans.png` | `bottom` | Classic Blue Jeans |
| `/assets/garments/charcoal-chinos.png` | `bottom` | Charcoal Chinos |

## Icon References (`public/assets/icons/`)
- Supplied static SVG/PNG icons (`studio`, `wardrobe`, `plan`, `profile`, `camera`, `scan`, `upload`, `add`, `best-combo`, `lock`, `unlock`, `bookmark`, `check`) are preserved as style references; interactive UI controls use crisp 1.5px stroke `lucide-react` icons with `currentColor` for accessibility and theme consistency.
