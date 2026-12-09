'use client';

import React, { useEffect, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { Bookmark, Check, ChevronLeft, RefreshCw } from 'lucide-react';
import type { DisplayGarment } from '@/types/wardrobe';

interface OutfitPreviewDialogProps {
  open: boolean;
  top: DisplayGarment | null;
  bottom: DisplayGarment | null;
  onClose: () => void;
  onRefresh: () => void;
  onOpenPlanWear: () => void;
  onMarkWorn: () => void;
  canRefresh: boolean;
}

interface GarmentMetrics {
  /** Normalized offset (0..1) from top edge to neckline/shoulder top */
  topInsetRatio: number;
  /** Normalized inset (0..1) from bottom edge up to garment hem */
  bottomInsetRatio: number;
  /** Normalized collar opening dip below top edge (0..1) */
  collarDipRatio: number;
}

const garmentMetricCache = new Map<string, GarmentMetrics>();

function analyzeGarmentImage(url: string): Promise<GarmentMetrics> {
  const cached = garmentMetricCache.get(url);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const fallback: GarmentMetrics = { topInsetRatio: 0.04, bottomInsetRatio: 0.04, collarDipRatio: 0.1 };
    if (typeof window === 'undefined') {
      resolve(fallback);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = 80;
        const h = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * w));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        let minY = h;
        let maxY = -1;
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            if ((data[(y * w + x) * 4 + 3] ?? 0) > 28) {
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        // Probe center stripe (x = 45%..55%) near top for collar V-dip
        let centerTopY = minY;
        const cx0 = Math.floor(w * 0.45);
        const cx1 = Math.ceil(w * 0.55);
        for (let y = minY; y < Math.min(h, minY + Math.round(h * 0.35)); y += 1) {
          let rowSolid = false;
          for (let x = cx0; x <= cx1; x += 1) {
            if ((data[(y * w + x) * 4 + 3] ?? 0) > 36) {
              rowSolid = true;
              break;
            }
          }
          if (rowSolid) {
            centerTopY = y;
            break;
          }
        }
        canvas.width = 0;
        canvas.height = 0;
        const metrics: GarmentMetrics =
          maxY >= minY
            ? {
                topInsetRatio: minY / h,
                bottomInsetRatio: (h - 1 - maxY) / h,
                collarDipRatio: centerTopY / h,
              }
            : fallback;
        garmentMetricCache.set(url, metrics);
        resolve(metrics);
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = url;
  });
}

export function OutfitPreviewDialog({
  open,
  top,
  bottom,
  onClose,
  onRefresh,
  onOpenPlanWear,
  onMarkWorn,
  canRefresh,
}: OutfitPreviewDialogProps) {
  const prefersReducedMotion = useReducedMotion();
  const [topMetrics, setTopMetrics] = useState<GarmentMetrics>({
    topInsetRatio: 0.04,
    bottomInsetRatio: 0.04,
    collarDipRatio: 0.1,
  });
  const [bottomMetrics, setBottomMetrics] = useState<GarmentMetrics>({
    topInsetRatio: 0.04,
    bottomInsetRatio: 0.04,
    collarDipRatio: 0.04,
  });

  const tiltRawX = useMotionValue(0);
  const tiltRawY = useMotionValue(0);
  const rotateY = useSpring(tiltRawX, { stiffness: 180, damping: 24 });
  const rotateX = useSpring(tiltRawY, { stiffness: 180, damping: 24 });

  useEffect(() => {
    if (!open || !top || !bottom) return;
    let active = true;
    void Promise.all([
      analyzeGarmentImage(top.imageUrl),
      analyzeGarmentImage(bottom.imageUrl),
    ]).then(([tm, bm]) => {
      if (!active) return;
      setTopMetrics(tm);
      setBottomMetrics(bm);
    });
    return () => {
      active = false;
    };
  }, [open, top, bottom]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !top || !bottom) return null;

  // Dynamic collar, waist-overlap, and shoe grounding offsets from measured cutout pixel bounds
  const neckTopPx = Math.max(4, Math.min(28, Math.round(topMetrics.collarDipRatio * 195) - 10));
  const waistOverlapPx = Math.max(
    46,
    Math.min(86, Math.round(38 + (topMetrics.bottomInsetRatio + bottomMetrics.topInsetRatio) * 215))
  );
  const shoeOverlapPx = Math.max(
    34,
    Math.min(64, Math.round(30 + bottomMetrics.bottomInsetRatio * 245))
  );

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    tiltRawX.set(nx * 5);
    tiltRawY.set(-ny * 3.5);
  };

  const handlePointerLeave = () => {
    tiltRawX.set(0);
    tiltRawY.set(0);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Outfit Preview"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="fixed inset-0 z-50 h-dvh w-full overflow-hidden bg-[#040405] text-[#FAFAFA] flex flex-col justify-between select-none"
    >
      {/* Showroom Ambient Room Depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_38%,rgba(255,255,255,0.065),rgba(12,12,15,0.55)_52%,rgba(3,3,4,0.98)_100%)]"
      />

      {/* Curved Architectural Showroom Arch Bay (closely matched to reference, zero box seam) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-10 bottom-6 flex items-center justify-center"
      >
        <svg
          viewBox="0 0 440 760"
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full max-w-[540px]"
          fill="none"
        >
          <defs>
            <linearGradient id="archRimGrad" x1="42" y1="88" x2="395" y2="540" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="rgba(255,255,255,0.52)" />
              <stop offset="22%" stopColor="rgba(255,255,255,0.3)" />
              <stop offset="52%" stopColor="rgba(255,255,255,0.06)" />
              <stop offset="82%" stopColor="rgba(255,255,255,0.14)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.34)" />
            </linearGradient>
            <radialGradient id="archAlcoveBg" cx="50%" cy="38%" r="54%">
              <stop offset="0%" stopColor="#1b1b20" stopOpacity="0.95" />
              <stop offset="60%" stopColor="#0d0d10" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#040405" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="leftColumnEdge" x1="0" y1="180" x2="0" y2="620" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="rgba(255,255,255,0.04)" />
              <stop offset="48%" stopColor="rgba(255,255,255,0.22)" />
              <stop offset="84%" stopColor="rgba(255,255,255,0.46)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
          </defs>

          {/* Soft architectural arch recess blended seamlessly into page ground */}
          <path
            d="M 38 640 L 38 258 C 38 108, 126 18, 220 18 C 314 18, 402 108, 402 258 L 402 640 Z"
            fill="url(#archAlcoveBg)"
          />

          {/* Crisp specular arch catchlight */}
          <path
            d="M 38 632 L 38 258 C 38 108, 126 18, 220 18 C 314 18, 402 108, 402 258 L 402 632"
            stroke="url(#archRimGrad)"
            strokeWidth="1.4"
          />
          <line
            x1="38"
            y1="245"
            x2="38"
            y2="632"
            stroke="url(#leftColumnEdge)"
            strokeWidth="1.8"
          />
        </svg>
      </div>

      {/* Top Minimal Showroom Header */}
      <div className="relative z-20 w-full max-w-[600px] mx-auto px-5 pt-4 pt-safe flex items-center justify-between">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-3 -ml-2 rounded-full glass-pill text-[#FAFAFA] hover:border-white/[0.24] transition-colors cursor-pointer"
          aria-label="Return to Studio"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
          <span className="text-xs text-[#E7E5E4]">Studio</span>
        </button>

        <span className="font-utility text-[10px] text-[#A1A1AA] tracking-[0.16em]">
          Outfit Preview
        </span>
        <div className="w-16" aria-hidden="true" />
      </div>

      {/* Headless Sculpted Mannequin Stage (Zero scrollbar, fits cleanly in viewport) */}
      <div className="relative z-10 flex-1 min-h-0 w-full max-w-[460px] mx-auto px-4 flex flex-col items-center justify-center">
        <motion.div
          key={`${top.id}:${bottom.id}`}
          initial={prefersReducedMotion ? { opacity: 0.92 } : { opacity: 0.65, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.05 : 0.28, ease: [0.22, 1, 0.36, 1] }}
          style={
            prefersReducedMotion
              ? undefined
              : {
                  rotateX,
                  rotateY,
                  transformPerspective: 1000,
                  willChange: 'transform, opacity',
                }
          }
          className="relative flex flex-col items-center justify-center w-full"
        >
          {/* Headless Mannequin Outfit Composite */}
          <div className="relative flex flex-col items-center">
            {/* Realistic Sculpted Matte-Gray Neck Stub tucked deep inside collar */}
            <svg
              aria-hidden="true"
              viewBox="0 0 120 78"
              style={{ top: `${neckTopPx}px` }}
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 z-10 w-[62px] sm:w-[70px] h-auto"
              fill="none"
            >
              <defs>
                <linearGradient id="neckCyl" x1="22" y1="0" x2="98" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#2c2c30" />
                  <stop offset="28%" stopColor="#6c6c72" />
                  <stop offset="56%" stopColor="#94949b" />
                  <stop offset="84%" stopColor="#525258" />
                  <stop offset="100%" stopColor="#212125" />
                </linearGradient>
                <linearGradient id="neckCap" x1="25" y1="4" x2="95" y2="20" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#525258" />
                  <stop offset="55%" stopColor="#85858c" />
                  <stop offset="100%" stopColor="#35353a" />
                </linearGradient>
              </defs>
              {/* Shoulder bridge behind upper collar */}
              <path
                d="M10 74 C22 54, 34 48, 36 36 L84 36 C86 48, 98 54, 110 74 Z"
                fill="#16161a"
                opacity="0.95"
              />
              {/* Cylindrical neck column */}
              <path
                d="M36 14 C36 32, 35 48, 32 62 C46 68, 74 68, 88 62 C85 48, 84 32, 84 14 Z"
                fill="url(#neckCyl)"
              />
              {/* Headless top cut cap */}
              <ellipse cx="60" cy="14" rx="24" ry="7" fill="url(#neckCap)" stroke="rgba(255,255,255,0.28)" strokeWidth="0.9" />
            </svg>

            {/* Subtle internal anatomical torso core behind waist junction */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-[18%] left-1/2 -translate-x-1/2 z-[5] w-[112px] sm:w-[128px] h-[52%] rounded-[44%] bg-gradient-to-b from-[#17171b]/80 via-[#121215]/70 to-transparent blur-[1px]"
            />

            {/* Top Garment — worn layer draped naturally OVER bottom waistband */}
            <div
              style={{ marginBottom: `-${waistOverlapPx}px` }}
              className="relative z-20 flex items-center justify-center"
            >
              <img
                src={top.imageUrl}
                alt={top.name}
                decoding="async"
                className="h-[clamp(165px,30dvh,252px)] w-auto max-w-[270px] object-contain drop-shadow-[0_18px_26px_rgba(0,0,0,0.8)]"
              />
              {/* Ambient occlusion cast below shirt hem onto trousers */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-2 inset-x-12 h-6 bg-gradient-to-b from-black/65 to-transparent blur-sm"
              />
            </div>

            {/* Bottom Garment — anchored naturally under shirt hem down onto boots/plinth */}
            <div className="relative z-15 flex items-center justify-center">
              <img
                src={bottom.imageUrl}
                alt={bottom.name}
                decoding="async"
                className="h-[clamp(192px,35dvh,290px)] w-auto max-w-[260px] object-contain drop-shadow-[0_20px_28px_rgba(0,0,0,0.82)]"
              />
            </div>

            {/* Minimalist Showroom Boots tucked cleanly inside cuffs + Brushed Metallic Pedestal Plinth */}
            <svg
              aria-hidden="true"
              viewBox="0 0 320 80"
              style={{ marginTop: `-${shoeOverlapPx}px` }}
              className="pointer-events-none relative z-10 w-[250px] sm:w-[288px] h-auto"
              fill="none"
            >
              <defs>
                <radialGradient id="plinthSurface" cx="48%" cy="38%" r="58%">
                  <stop offset="0%" stopColor="#2e2e34" />
                  <stop offset="52%" stopColor="#17171b" />
                  <stop offset="100%" stopColor="#09090b" />
                </radialGradient>
                <linearGradient id="plinthRim" x1="18" y1="36" x2="302" y2="54" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.12)" />
                  <stop offset="35%" stopColor="rgba(255,255,255,0.38)" />
                  <stop offset="68%" stopColor="rgba(255,255,255,0.56)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0.14)" />
                </linearGradient>
                <linearGradient id="plinthFront" x1="0" y1="44" x2="0" y2="68" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#26262b" />
                  <stop offset="55%" stopColor="#121215" />
                  <stop offset="100%" stopColor="#050506" />
                </linearGradient>
                <linearGradient id="shoeGloss" x1="0" y1="4" x2="0" y2="40" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#202025" />
                  <stop offset="55%" stopColor="#131316" />
                  <stop offset="100%" stopColor="#060608" />
                </linearGradient>
              </defs>

              {/* Soft ambient drop shadow beneath pedestal */}
              <ellipse cx="160" cy="66" rx="148" ry="12" fill="rgba(0,0,0,0.88)" />

              {/* Cylindrical metallic showroom pedestal */}
              <path
                d="M16 45 L16 58 C16 68, 80 75, 160 75 C240 75, 304 68, 304 58 L304 45 Z"
                fill="url(#plinthFront)"
              />
              <ellipse
                cx="160"
                cy="45"
                rx="144"
                ry="16"
                fill="url(#plinthSurface)"
                stroke="url(#plinthRim)"
                strokeWidth="1.35"
              />

              {/* Subtle shoe grounding shadows on pedestal */}
              <ellipse cx="128" cy="42" rx="24" ry="5.5" fill="rgba(0,0,0,0.78)" />
              <ellipse cx="188" cy="41" rx="24" ry="5.5" fill="rgba(0,0,0,0.78)" />

              {/* Tall matte-black ankle shafts anchored inside left & right trouser cuffs */}
              <path
                d="M119 4 L145 4 L147 34 C147 39, 134 42, 114 42 C105 42, 102 39, 104 34 C107 28, 116 20, 119 4 Z"
                fill="url(#shoeGloss)"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="0.7"
              />
              <path
                d="M174 3 L200 3 C203 19, 211 27, 214 33 C216 38, 213 41, 204 41 C184 41, 173 38, 173 33 Z"
                fill="url(#shoeGloss)"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="0.7"
              />
            </svg>
          </div>
        </motion.div>

        {/* Quiet Editorial Caption */}
        <div className="mt-1.5 text-center space-y-0.5">
          <p className="text-xs text-[#FAFAFA] tracking-wide">
            {top.name} <span className="text-[#52525B] mx-1.5">·</span> {bottom.name}
          </p>
          <p className="font-utility text-[10px] text-[#A1A1AA]">
            {top.colorName} + {bottom.colorName}
          </p>
        </div>
      </div>

      {/* Bottom Floating Showroom Action Bar (closely matched to reference) */}
      <div className="relative z-20 w-full max-w-[420px] mx-auto px-6 pb-5 pt-1 pb-safe flex items-center justify-center gap-6">
        <button
          type="button"
          onClick={onOpenPlanWear}
          className="h-12 w-12 min-h-[44px] min-w-[44px] rounded-full glass-pill text-[#FAFAFA] hover:border-white/[0.26] flex items-center justify-center transition-all active:scale-95 cursor-pointer"
          aria-label="Save to Weekly Plan"
          title="Save to Plan"
        >
          <Bookmark className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </button>

        <button
          type="button"
          onClick={onMarkWorn}
          className="h-14 w-14 min-h-[48px] min-w-[48px] rounded-full bg-gradient-to-b from-[#FFFFFF] to-[#E4E4E7] hover:to-[#D4D4D8] text-[#050505] shadow-[0_12px_28px_-6px_rgba(255,255,255,0.28),inset_0_1px_0_rgba(255,255,255,1)] flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          aria-label="Mark Outfit Worn Today"
          title="Mark Worn"
        >
          <Check className="h-6 w-6" strokeWidth={2} />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={!canRefresh}
          className="h-12 w-12 min-h-[44px] min-w-[44px] rounded-full glass-pill text-[#FAFAFA] hover:border-white/[0.26] disabled:opacity-35 flex items-center justify-center transition-all active:scale-95 cursor-pointer disabled:cursor-not-allowed"
          aria-label="Try another Best Combo"
          title="Refresh Best Combo"
        >
          <RefreshCw className="h-[18px] w-[18px]" strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
}
