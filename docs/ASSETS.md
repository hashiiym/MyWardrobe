# My Wardrobe — Web Asset Pack

Copy `public/assets/` into your Next.js project's `public/assets/` folder. Use `/assets/...` URLs, not `/public/assets/...`.

- `brand/logo-mark-white.svg`: primary logo, transparent; PNG equivalent 1200 × 1000. Black version for light backgrounds. The mark is a vector recreation of the approved angular M, not the original editable artwork.
- `brand/wordmark-white.png`: transparent horizontal logo lockup, set using Inter.
- `brand/app-icon-dark-192.png`, `app-icon-dark-512.png`, `app-icon-maskable-512.png`: PWA manifest icons. `apple-touch-icon.png` and `favicon.ico` are included.
- `garments/`: nine transparent demo garment PNGs. These are generated sample clothes, not the user's real inventory. Load them only in optional demo mode. The source cutouts are smaller than 800px; the exports are resampled and centered on 800px transparent canvases, not native 800px photos.
- `backgrounds/architecture-hero.svg`: scalable original monochrome decorative background. PNG equivalent 1920 × 1080. `fabric-onboarding-1080x1920.png`: a crop of generated texture artwork, upscaled for mobile; source crop included.
- `icons/`: optional static line icons (white SVG and 256px transparent PNG). Use `lucide-react` for actual interactive controls and CSS/Tailwind for glass surfaces, tabs, buttons and shadows. Never rasterize interactive labels or use swipe arrows.
- `reference/approved-ui.png`: visual design reference, not an application background.

## Garment dimensions

| File | Native crop | Export canvas |
|---|---|---|
| blush-oxford.png | 352 × 358 | 800 × 800 |
| olive-shirt.png | 353 × 356 | 800 × 800 |
| white-shirt.png | 353 × 356 | 800 × 800 |
| navy-shirt.png | 353 × 353 | 800 × 800 |
| checked-shirt.png | 353 × 353 | 800 × 800 |
| black-shirt.png | 357 × 352 | 800 × 800 |
| beige-cargo.png | 271 × 450 | 800 × 800 |
| blue-jeans.png | 271 × 449 | 800 × 800 |
| charcoal-chinos.png | 260 × 449 | 800 × 800 |

## Antigravity instruction

Use these assets as the visual foundation for My Wardrobe. Preserve the angular M logo, monochrome UI, and vertically stacked independent swipe decks. The clothing assets are for opt-in demo mode only. Real user garments must be saved in IndexedDB. Render controls as responsive HTML/CSS and use accessible Lucide icons.
