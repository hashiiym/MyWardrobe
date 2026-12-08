'use client';

import React, { useEffect } from 'react';
import { motion, useReducedMotion } from 'motion/react';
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

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !top || !bottom) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Outfit Preview"
      className="fixed inset-0 z-50 bg-[#050505] text-[#FAFAFA] flex flex-col justify-between overflow-y-auto overflow-x-hidden"
    >
      {/* Subtle architectural backdrop + radial studio spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-20 bg-cover bg-center"
        style={{ backgroundImage: "url('/assets/backgrounds/architecture-hero.svg')" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(255,255,255,0.085),rgba(14,14,16,0.35)_45%,transparent_72%)]"
      />

      {/* Top Bar */}
      <div className="relative z-10 w-full max-w-[600px] mx-auto px-5 pt-5 pb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-2 -ml-2 rounded-full text-[#FAFAFA] hover:bg-white/[0.06] transition-colors cursor-pointer"
          aria-label="Return to Studio"
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
          <span className="text-sm text-[#A1A1AA]">Studio</span>
        </button>

        <span className="font-utility text-[11px] text-[#A1A1AA]">Outfit Preview</span>
        <div className="w-16" aria-hidden="true" />
      </div>

      {/* Ghost-Mannequin Editorial Stage (Top & Bottom layered naturally over sculptural form) */}
      <div className="relative z-10 flex-1 w-full max-w-[460px] mx-auto px-6 py-2 flex flex-col items-center justify-center overflow-x-hidden">
        <motion.div
          key={`${top.id}:${bottom.id}`}
          initial={prefersReducedMotion ? { opacity: 0.9 } : { opacity: 0.65, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.05 : 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="relative flex flex-col items-center justify-center w-full py-2"
        >
          {/* Minimalist monochrome ghost mannequin silhouette (abstract dress-form contour, zero AI body/face) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 260 440"
            className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 h-[400px] sm:h-[465px] w-auto text-white/[0.10]"
            fill="none"
          >
            <defs>
              <linearGradient id="mannequinFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(255,255,255,0.06)" />
                <stop offset="55%" stopColor="rgba(255,255,255,0.035)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0.01)" />
              </linearGradient>
            </defs>
            {/* Sculptural collar + shoulders + torso + hip form */}
            <path
              d="M110 24 C118 32, 142 32, 150 24 L154 42 C178 48, 206 58, 214 78 C219 90, 210 132, 200 176 L186 178 C184 202, 186 228, 192 254 C196 286, 188 345, 182 406 L146 406 L136 276 C133 270, 127 270, 124 276 L114 406 L78 406 C72 345, 64 286, 68 254 C74 228, 76 202, 74 178 L60 176 C50 132, 41 90, 46 78 C54 58, 82 48, 106 42 Z"
              fill="url(#mannequinFill)"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            {/* Tailoring center seam & waistline reference line */}
            <line x1="130" y1="36" x2="130" y2="262" stroke="currentColor" strokeDasharray="3 5" strokeWidth="0.9" />
            <line x1="82" y1="212" x2="178" y2="212" stroke="currentColor" strokeOpacity="0.6" strokeWidth="0.8" />
          </svg>

          {/* Upper Garment (draped over shoulder anchor, overlapping waistband) */}
          <div className="relative z-20 flex items-center justify-center -mb-7 sm:-mb-9">
            <img
              src={top.imageUrl}
              alt={top.name}
              decoding="async"
              className="h-[205px] sm:h-[248px] w-auto max-w-[270px] object-contain drop-shadow-[0_20px_28px_rgba(0,0,0,0.72)]"
            />
          </div>

          {/* Lower Garment (anchored along waist/hip line under hem) */}
          <div className="relative z-10 flex items-center justify-center">
            <img
              src={bottom.imageUrl}
              alt={bottom.name}
              decoding="async"
              className="h-[235px] sm:h-[280px] w-auto max-w-[260px] object-contain drop-shadow-[0_22px_30px_rgba(0,0,0,0.75)]"
            />
          </div>

          {/* Subtle studio floor contact shadow */}
          <div
            aria-hidden="true"
            className="pointer-events-none mt-1 h-4 w-44 rounded-full bg-black/75 blur-md"
          />
        </motion.div>

        <div className="mt-3 text-center space-y-1">
          <p className="text-xs text-[#FAFAFA] tracking-wide">
            {top.name} <span className="text-[#52525B] mx-1.5">·</span> {bottom.name}
          </p>
          <p className="font-utility text-[10px] text-[#A1A1AA]">
            {top.colorName} + {bottom.colorName}
          </p>
        </div>
      </div>

      {/* Bottom Action Bar matching reference panel 5 */}
      <div className="relative z-10 w-full max-w-[420px] mx-auto px-6 pb-8 pt-2 pb-safe flex items-center justify-center gap-5">
        <button
          type="button"
          onClick={onOpenPlanWear}
          className="h-12 w-12 min-h-[44px] min-w-[44px] rounded-full border border-white/[0.14] bg-white/[0.05] hover:bg-white/[0.1] flex items-center justify-center text-[#FAFAFA] transition-colors cursor-pointer"
          aria-label="Save to Weekly Plan"
          title="Save to Plan"
        >
          <Bookmark className="h-5 w-5" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onMarkWorn}
          className="h-14 w-14 min-h-[48px] min-w-[48px] rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] text-[#050505] flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          aria-label="Mark Outfit Worn Today"
          title="Mark Worn"
        >
          <Check className="h-6 w-6" strokeWidth={2} />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={!canRefresh}
          className="h-12 w-12 min-h-[44px] min-w-[44px] rounded-full border border-white/[0.14] bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 flex items-center justify-center text-[#FAFAFA] transition-colors cursor-pointer disabled:cursor-not-allowed"
          aria-label="Try another Best Combo"
          title="Refresh Best Combo"
        >
          <RefreshCw className="h-5 w-5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
