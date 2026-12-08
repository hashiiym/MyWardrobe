'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type PanInfo,
} from 'motion/react';
import { Check, ChevronDown, Lock, Plus, Unlock, X } from 'lucide-react';
import type { DisplayGarment, GarmentCategory } from '@/types/wardrobe';

interface SwipeDeckProps {
  category: GarmentCategory;
  items: DisplayGarment[];
  selectedId: string | null;
  locked: boolean;
  onSelect: (id: string) => void;
  onToggleLock: () => void;
}

const SPRING_CONFIG = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 30,
  mass: 0.9,
};

export function SwipeDeck({
  category,
  items,
  selectedId,
  locked,
  onSelect,
  onToggleLock,
}: SwipeDeckProps) {
  const prefersReducedMotion = useReducedMotion();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const dragX = useMotionValue(0);
  const dragRotate = useTransform(dragX, [-180, 0, 180], [-4.5, 0, 4.5]);
  const isAnimatingRef = useRef(false);

  const label = category === 'top' ? 'TOP' : 'BOTTOM';
  const categoryTitle = category === 'top' ? 'Tops' : 'Bottoms';

  const currentIndex = Math.max(
    0,
    items.findIndex((item) => item.id === selectedId)
  );
  const currentItem = items[currentIndex] ?? null;

  useEffect(() => {
    dragX.set(0);
  }, [selectedId, dragX]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickerOpen]);

  const stepItem = useCallback(
    (delta: number) => {
      if (locked || items.length < 2) return;
      const nextIndex = (currentIndex + delta + items.length) % items.length;
      const nextItem = items[nextIndex];
      if (!nextItem) return;
      onSelect(nextItem.id);
      setAnnouncement(
        `${category === 'top' ? 'Top' : 'Bottom'}: ${nextItem.name}, ${nextIndex + 1} of ${items.length}`
      );
    },
    [category, currentIndex, items, locked, onSelect]
  );

  const handleDragEnd = useCallback(
    (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (locked || items.length < 2 || isAnimatingRef.current) {
        animate(dragX, 0, SPRING_CONFIG);
        return;
      }

      const offsetX = info.offset.x;
      const offsetY = info.offset.y;
      const velocityX = info.velocity.x;
      const absX = Math.abs(offsetX);
      const absY = Math.abs(offsetY);

      const horizontalIntent = absX > absY * 1.1;
      const deliberateDistance = absX >= 60;
      const deliberateVelocity = Math.abs(velocityX) >= 450 && absX >= 24;

      if (horizontalIntent && (deliberateDistance || deliberateVelocity)) {
        const direction = offsetX < 0 ? 1 : -1;
        isAnimatingRef.current = true;

        if (prefersReducedMotion) {
          dragX.set(0);
          stepItem(direction);
          isAnimatingRef.current = false;
          return;
        }

        const exitTarget = direction > 0 ? -90 : 90;
        animate(dragX, exitTarget, {
          duration: 0.12,
          ease: 'easeOut',
          onComplete: () => {
            stepItem(direction);
            dragX.set(direction > 0 ? 70 : -70);
            animate(dragX, 0, {
              ...SPRING_CONFIG,
              onComplete: () => {
                isAnimatingRef.current = false;
              },
            });
          },
        });
      } else {
        animate(dragX, 0, SPRING_CONFIG);
      }
    },
    [dragX, items.length, locked, prefersReducedMotion, stepItem]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepItem(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepItem(-1);
    }
  };

  const prevItem =
    items.length > 1 ? items[(currentIndex - 1 + items.length) % items.length] ?? null : null;
  const nextItem = items.length > 1 ? items[(currentIndex + 1) % items.length] ?? null : null;

  const counterText =
    items.length > 0
      ? `${String(currentIndex + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`
      : '00 / 00';

  if (items.length === 0) {
    return (
      <section
        aria-label={`${categoryTitle} deck (empty)`}
        className="relative w-full rounded-[22px] border border-white/[0.12] bg-[#0E0E10]/90 px-5 py-6 flex flex-col items-center justify-center min-h-[205px] sm:min-h-[225px]"
      >
        <div className="w-full flex items-center justify-between mb-auto">
          <span className="font-utility text-[#A1A1AA]">{label}</span>
          <span className="font-utility text-[#52525B]">00 / 00</span>
        </div>

        <div className="my-auto flex flex-col items-center text-center gap-3 py-3">
          <p className="text-sm text-[#A1A1AA]">
            No {category === 'top' ? 'tops' : 'bottoms'} in your wardrobe yet.
          </p>
          <Link
            href={`/wardrobe/add?category=${category}`}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-white/[0.16] bg-white/[0.06] hover:bg-white/[0.11] text-sm text-[#FAFAFA] transition-colors"
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Add {category === 'top' ? 'Top' : 'Bottom'}
          </Link>
        </div>
      </section>
    );
  }

  const canDrag = !locked && items.length > 1;

  return (
    <>
      <section
        role="region"
        aria-roledescription="garment deck"
        aria-label={`${categoryTitle} deck. ${currentItem?.name ?? ''}. Use left and right arrow keys to switch.`}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        className="relative w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-[22px]"
      >
        {/* Polite screen-reader live region */}
        <span className="sr-only" aria-live="polite">
          {announcement}
        </span>

        {/* Fanned offset back cards (decorative, non-interactive, only shown when >1 item exists) */}
        {items.length > 1 && (
          <div aria-hidden="true" className="pointer-events-none select-none">
            <div className="absolute inset-x-0 top-3 bottom-3 rounded-[20px] border border-white/[0.08] bg-white/[0.025] -translate-x-1.5" />
            {items.length > 2 && (
              <div className="absolute inset-x-0 top-3 bottom-3 rounded-[20px] border border-white/[0.08] bg-white/[0.025] translate-x-1.5" />
            )}
          </div>
        )}

        {/* Active interactive card */}
        <motion.div
          style={{
            x: dragX,
            rotate: prefersReducedMotion ? 0 : dragRotate,
            touchAction: 'pan-y',
          }}
          drag={canDrag ? 'x' : false}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.42}
          dragMomentum={false}
          onDragEnd={handleDragEnd}
          className={`relative z-10 mx-2.5 rounded-[22px] border transition-colors select-none overflow-hidden px-4 sm:px-5 pt-3.5 pb-3.5 flex flex-col justify-between min-h-[212px] sm:min-h-[236px] ${
            locked
              ? 'border-[#E7E5E4]/45 bg-[#0E0E10]/95'
              : 'border-white/[0.12] bg-[#0E0E10]/95 hover:border-white/[0.18]'
          } ${canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}`}
        >
          {/* Top header row inside deck */}
          <div className="flex items-center justify-between gap-2 relative z-20">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 -ml-1 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[#E7E5E4] transition-colors cursor-pointer"
              aria-label={`Choose ${category} from list`}
              title={`Choose ${category}`}
            >
              <span className="font-utility text-[11px]">{label}</span>
              <ChevronDown className="h-3 w-3 text-[#A1A1AA]" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onToggleLock}
              aria-pressed={locked}
              aria-label={locked ? `Unlock ${category}` : `Lock ${category}`}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-full border transition-colors cursor-pointer ${
                locked
                  ? 'border-[#E7E5E4]/45 bg-white/[0.1] text-[#FAFAFA]'
                  : 'border-white/[0.08] bg-white/[0.03] text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.08]'
              }`}
            >
              {locked ? (
                <>
                  <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span className="font-utility text-[10px]">Locked</span>
                </>
              ) : (
                <Unlock className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
            </button>
          </div>

          {/* Center Garment Cutout */}
          <div className="relative flex-1 flex items-center justify-center py-2">
            {/* Subtle neighboring silhouettes peeking behind on wide cards */}
            {prevItem && (
              <img
                src={prevItem.imageUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="hidden sm:block pointer-events-none absolute left-4 h-28 w-28 object-contain opacity-[0.14] scale-90 -translate-x-4"
              />
            )}
            {nextItem && (
              <img
                src={nextItem.imageUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="hidden sm:block pointer-events-none absolute right-4 h-28 w-28 object-contain opacity-[0.14] scale-90 translate-x-4"
              />
            )}

            {currentItem && (
              <motion.img
                key={currentItem.id}
                src={currentItem.imageUrl}
                alt={currentItem.name}
                draggable={false}
                initial={prefersReducedMotion ? { opacity: 0.9 } : { opacity: 0.65, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: prefersReducedMotion ? 0.05 : 0.2 }}
                className="relative z-10 h-[138px] sm:h-[158px] w-auto max-w-[230px] object-contain pointer-events-none drop-shadow-[0_12px_20px_rgba(0,0,0,0.55)]"
              />
            )}
          </div>

          {/* Bottom metadata row inside deck */}
          <div className="flex items-center justify-between gap-2 relative z-20">
            <span className="text-xs text-[#A1A1AA] truncate max-w-[65%]">
              {currentItem?.name ?? ''}
            </span>
            <span className="font-utility text-[11px] text-[#A1A1AA] shrink-0">{counterText}</span>
          </div>
        </motion.div>
      </section>

      {/* Accessible Non-Swipe Alternate Garment Picker Dialog */}
      {pickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Select ${category}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 max-h-[80dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.1]">
              <div>
                <h2 className="text-base font-medium text-[#FAFAFA]">Choose {categoryTitle}</h2>
                <p className="text-xs text-[#A1A1AA] mt-0.5">
                  {locked
                    ? 'Unlock this deck first to switch items.'
                    : `${items.length} available in ${categoryTitle.toLowerCase()}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="h-10 w-10 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#A1A1AA] hover:text-[#FAFAFA]"
                aria-label="Close picker"
              >
                <X className="h-5 w-5" strokeWidth={1.5} />
              </button>
            </div>

            <div className="mt-3 overflow-y-auto grid grid-cols-2 gap-2.5 pr-1">
              {items.map((item) => {
                const isSelected = item.id === currentItem?.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={locked && !isSelected}
                    onClick={() => {
                      if (!locked) {
                        onSelect(item.id);
                      }
                      setPickerOpen(false);
                    }}
                    className={`rounded-2xl border p-3 text-left transition-colors flex flex-col gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'border-[#E7E5E4]/60 bg-white/[0.08]'
                        : 'border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="h-24 w-full flex items-center justify-center">
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="h-full w-auto object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs text-[#FAFAFA] truncate">{item.name}</span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-[#ECFDF5] shrink-0" strokeWidth={1.5} />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
