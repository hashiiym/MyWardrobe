'use client';

import React, { useEffect } from 'react';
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
      className="fixed inset-0 z-50 bg-[#050505] text-[#FAFAFA] flex flex-col justify-between overflow-y-auto"
    >
      {/* Subtle architectural backdrop matching reference panel 5 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-25 bg-cover bg-center"
        style={{ backgroundImage: "url('/assets/backgrounds/architecture-hero.svg')" }}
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

      {/* Centered Exact Cutouts (Top physically above Bottom, no generated body/shoes) */}
      <div className="relative z-10 flex-1 w-full max-w-[460px] mx-auto px-6 py-4 flex flex-col items-center justify-center">
        <div className="flex flex-col items-center justify-center w-full">
          <div className="relative z-20 flex items-center justify-center -mb-5 sm:-mb-7">
            <img
              src={top.imageUrl}
              alt={top.name}
              className="h-[210px] sm:h-[250px] w-auto object-contain drop-shadow-[0_18px_28px_rgba(0,0,0,0.65)]"
            />
          </div>
          <div className="relative z-10 flex items-center justify-center">
            <img
              src={bottom.imageUrl}
              alt={bottom.name}
              className="h-[235px] sm:h-[275px] w-auto object-contain drop-shadow-[0_18px_28px_rgba(0,0,0,0.65)]"
            />
          </div>
        </div>

        <p className="mt-5 text-center text-xs text-[#A1A1AA] tracking-wide">
          {top.name} <span className="text-[#52525B] mx-1.5">·</span> {bottom.name}
        </p>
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
