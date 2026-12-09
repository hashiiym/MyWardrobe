'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
  type PanInfo,
} from 'motion/react';
import { Check, ChevronDown, Lock, Plus, Unlock, X } from 'lucide-react';
import { preloadDeckWindow } from '@/lib/image/preloadCache';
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
  stiffness: 420,
  damping: 32,
  mass: 0.78,
};

function SwipeDeckInner({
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
  const [outgoingItem, setOutgoingItem] = useState<DisplayGarment | null>(null);

  const dragX = useMotionValue(0);
  const dragRotate = useTransform(dragX, [-180, 0, 180], [-4.5, 0, 4.5]);
  const exitX = useMotionValue(0);
  const exitOpacity = useMotionValue(0);
  const exitRotate = useTransform(exitX, [-180, 0, 180], [-4.5, 0, 4.5]);

  const dragAnimRef = useRef<AnimationPlaybackControls | null>(null);
  const exitAnimRef = useRef<AnimationPlaybackControls | null>(null);
  const exitFadeRef = useRef<AnimationPlaybackControls | null>(null);
  const transitionTokenRef = useRef(0);
  const internalHandledIdRef = useRef<string | null>(null);
  const prevCommittedItemRef = useRef<DisplayGarment | null>(null);
  const prevCommittedIndexRef = useRef<number>(0);

  const label = category === 'top' ? 'TOP' : 'BOTTOM';
  const categoryTitle = category === 'top' ? 'Tops' : 'Bottoms';

  const currentIndex = Math.max(
    0,
    items.findIndex((item) => item.id === selectedId)
  );
  const currentItem = items[currentIndex] ?? null;

  const itemUrls = useMemo(() => items.map((item) => item.thumbUrl ?? item.imageUrl), [items]);

  // Pre-decode current + adjacent garments (or full Demo set <= 12) before user swipes
  useEffect(() => {
    preloadDeckWindow(itemUrls, currentIndex);
  }, [itemUrls, currentIndex]);

  const stopAnimations = useCallback(() => {
    dragAnimRef.current?.stop();
    dragAnimRef.current = null;
    exitAnimRef.current?.stop();
    exitAnimRef.current = null;
    exitFadeRef.current?.stop();
    exitFadeRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopAnimations();
    };
  }, [stopAnimations]);

  const triggerCardTransition = useCallback(
    (
      fromItem: DisplayGarment | null,
      direction: 1 | -1,
      fromOffsetX: number,
      velocityX: number
    ) => {
      const token = ++transitionTokenRef.current;
      stopAnimations();

      if (prefersReducedMotion) {
        dragX.set(0);
        exitOpacity.set(0);
        setOutgoingItem(null);
        return;
      }

      if (fromItem) {
        setOutgoingItem(fromItem);
        exitX.set(fromOffsetX);
        exitOpacity.set(0.95);
        const exitTarget = direction > 0 ? -115 : 115;
        exitAnimRef.current = animate(exitX, exitTarget, {
          duration: 0.13,
          ease: 'easeOut',
        });
        exitFadeRef.current = animate(exitOpacity, 0, {
          duration: 0.13,
          ease: 'easeOut',
          onComplete: () => {
            if (transitionTokenRef.current === token) {
              setOutgoingItem(null);
            }
          },
        });
      } else {
        setOutgoingItem(null);
      }

      const entryOffset = direction > 0 ? 54 : -54;
      dragX.set(entryOffset);
      dragAnimRef.current = animate(dragX, 0, {
        ...SPRING_CONFIG,
        velocity: Math.max(-900, Math.min(900, velocityX * 0.25)),
      });
    },
    [dragX, exitOpacity, exitX, prefersReducedMotion, stopAnimations]
  );

  // Coordinate external selection changes (Best Combo / Garment Picker) without blocking active swipes
  useEffect(() => {
    const prevItem = prevCommittedItemRef.current;
    const prevIdx = prevCommittedIndexRef.current;
    prevCommittedItemRef.current = currentItem;
    prevCommittedIndexRef.current = currentIndex;

    if (!currentItem || !prevItem || prevItem.id === currentItem.id) {
      return;
    }

    if (internalHandledIdRef.current === currentItem.id) {
      internalHandledIdRef.current = null;
      return;
    }

    const direction: 1 | -1 = currentIndex >= prevIdx ? 1 : -1;
    const rafId = window.requestAnimationFrame(() => {
      triggerCardTransition(prevItem, direction, 0, 0);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [currentIndex, currentItem, triggerCardTransition]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickerOpen]);

  const commitStep = useCallback(
    (delta: 1 | -1, startOffsetX: number, velocityX: number) => {
      if (locked || items.length < 2) return;
      const nextIndex = (currentIndex + delta + items.length) % items.length;
      const nextItem = items[nextIndex];
      if (!nextItem) return;

      internalHandledIdRef.current = nextItem.id;
      triggerCardTransition(currentItem, delta, startOffsetX, velocityX);
      onSelect(nextItem.id);
      setAnnouncement(
        `${category === 'top' ? 'Top' : 'Bottom'}: ${nextItem.name}, ${nextIndex + 1} of ${items.length}`
      );
    },
    [category, currentIndex, currentItem, items, locked, onSelect, triggerCardTransition]
  );

  const handleDragStart = useCallback(() => {
    // Make in-flight transitions interruptible if user grabs card mid-spring
    dragAnimRef.current?.stop();
    dragAnimRef.current = null;
  }, []);

  const handleDragEnd = useCallback(
    (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (locked || items.length < 2) {
        dragAnimRef.current?.stop();
        dragAnimRef.current = animate(dragX, 0, SPRING_CONFIG);
        return;
      }

      const offsetX = info.offset.x;
      const offsetY = info.offset.y;
      const velocityX = info.velocity.x;
      const absX = Math.abs(offsetX);
      const absY = Math.abs(offsetY);

      const horizontalIntent = absX > absY * 1.1;
      const deliberateDistance = absX >= 56;
      const deliberateVelocity = Math.abs(velocityX) >= 420 && absX >= 22;

      if (horizontalIntent && (deliberateDistance || deliberateVelocity)) {
        const direction: 1 | -1 = offsetX < 0 ? 1 : -1;
        commitStep(direction, dragX.get(), velocityX);
      } else {
        dragAnimRef.current?.stop();
        dragAnimRef.current = animate(dragX, 0, SPRING_CONFIG);
      }
    },
    [commitStep, dragX, items.length, locked]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      commitStep(1, 0, 0);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      commitStep(-1, 0, 0);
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
        className="relative w-full rounded-[22px] border border-white/[0.14] glass-deck-card px-5 py-6 flex flex-col items-center justify-center min-h-[205px] sm:min-h-[225px]"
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
        className="relative w-full overflow-x-clip focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-[22px]"
      >
        {/* Polite screen-reader live region */}
        <span className="sr-only" aria-live="polite">
          {announcement}
        </span>

        {/* Fanned offset smoked-glass stack cards (decorative, non-interactive) */}
        {items.length > 1 && (
          <div aria-hidden="true" className="pointer-events-none select-none">
            <div className="absolute inset-x-1 top-2.5 bottom-2.5 rounded-[21px] border border-white/[0.14] glass-deck-back -translate-x-1.5 -rotate-[1.5deg] scale-[0.97] opacity-85" />
            {items.length > 2 && (
              <div className="absolute inset-x-1 top-2.5 bottom-2.5 rounded-[21px] border border-white/[0.14] glass-deck-back translate-x-1.5 rotate-[1.5deg] scale-[0.97] opacity-85" />
            )}
          </div>
        )}

        {/* Active interactive smoked-glass card */}
        <motion.div
          style={{
            x: dragX,
            rotate: prefersReducedMotion ? 0 : dragRotate,
            touchAction: 'pan-y',
            willChange: 'transform',
          }}
          drag={canDrag ? 'x' : false}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.42}
          dragMomentum={false}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          className={`relative z-10 mx-2.5 rounded-[22px] border glass-deck-card transition-colors select-none overflow-hidden px-4 sm:px-5 pt-3.5 pb-3.5 flex flex-col justify-between min-h-[214px] sm:min-h-[238px] ${
            locked
              ? 'border-[#E7E5E4]/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_0_0_1px_rgba(231,229,228,0.16),0_20px_42px_-18px_rgba(0,0,0,0.92)]'
              : 'border-white/[0.15] hover:border-white/[0.24]'
          } ${canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}`}
        >
          {/* Subtle diagonal glass surface sheen + studio backlight behind garment */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(128deg,rgba(255,255,255,0.11)_0%,transparent_28%,transparent_76%,rgba(255,255,255,0.04)_100%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_52%,rgba(255,255,255,0.095),transparent_64%)]"
          />

          {/* Top header row inside deck */}
          <div className="flex items-center justify-between gap-2 relative z-20">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 -ml-1 rounded-full glass-pill text-[#E7E5E4] hover:border-white/[0.24] transition-colors cursor-pointer"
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
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-full border backdrop-blur-md transition-all cursor-pointer ${
                locked
                  ? 'border-[#E7E5E4]/55 bg-white/[0.14] text-[#FAFAFA] shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]'
                  : 'glass-pill text-[#A1A1AA] hover:text-[#FAFAFA] hover:border-white/[0.24]'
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
          <div className="relative flex-1 flex items-center justify-center py-1.5">
            {/* Subtle neighboring silhouettes peeking behind on wide cards */}
            {prevItem && (
              <img
                src={prevItem.thumbUrl ?? prevItem.imageUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                decoding="async"
                className="hidden sm:block pointer-events-none absolute left-4 h-28 w-28 object-contain opacity-[0.16] scale-90 -translate-x-4"
              />
            )}
            {nextItem && (
              <img
                src={nextItem.thumbUrl ?? nextItem.imageUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                decoding="async"
                className="hidden sm:block pointer-events-none absolute right-4 h-28 w-28 object-contain opacity-[0.16] scale-90 translate-x-4"
              />
            )}

            {/* Outgoing garment ghost layer during coordinated exit */}
            {outgoingItem && !prefersReducedMotion && (
              <motion.img
                src={outgoingItem.thumbUrl ?? outgoingItem.imageUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                decoding="async"
                style={{
                  x: exitX,
                  rotate: exitRotate,
                  opacity: exitOpacity,
                  willChange: 'transform, opacity',
                }}
                className="pointer-events-none absolute z-10 h-[144px] sm:h-[164px] w-auto max-w-[235px] object-contain"
              />
            )}

            {/* Stable non-remounting active garment image (pre-decoded via preloadDeckWindow) */}
            {currentItem && (
              <img
                src={currentItem.thumbUrl ?? currentItem.imageUrl}
                alt={currentItem.name}
                draggable={false}
                decoding="async"
                style={{ transform: 'translateZ(0)' }}
                className="relative z-10 h-[144px] sm:h-[164px] w-auto max-w-[235px] object-contain pointer-events-none drop-shadow-[0_14px_22px_rgba(0,0,0,0.68)]"
              />
            )}
          </div>

          {/* Bottom metadata row inside deck */}
          <div className="flex items-center justify-between gap-2 relative z-20">
            <span className="text-xs text-[#E7E5E4]/85 truncate max-w-[65%]">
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
                        src={item.thumbUrl ?? item.imageUrl}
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

export const SwipeDeck = React.memo(SwipeDeckInner);
