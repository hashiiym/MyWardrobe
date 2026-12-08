'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Unlock,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/shell/AppShell';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';
import {
  addDaysToDateKey,
  formatLocalDateKey,
  formatShortDateLabel,
  formatWeekRangeLabel,
  getMondayOfWeek,
} from '@/lib/dates';
import type { DayOutfit, WearEvent } from '@/types/wardrobe';

export function PlanView() {
  const {
    demoMode,
    enterDemoMode,
    garments,
    tops,
    bottoms,
    getWeekPlanForStart,
    ensureWeekLoaded,
    toggleDayLock,
    assignDayOutfit,
    planWeek,
    markDateWorn,
    undoWearForDate,
    showStatusBanner,
  } = useWardrobeSession();

  const [weekStart, setWeekStart] = useState<string>(() => getMondayOfWeek(new Date()));
  const [editingDay, setEditingDay] = useState<DayOutfit | null>(null);
  const [draftTopId, setDraftTopId] = useState<string | null>(null);
  const [draftBottomId, setDraftBottomId] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<{
    day: DayOutfit;
    existing: WearEvent;
  } | null>(null);

  useEffect(() => {
    void ensureWeekLoaded(weekStart);
  }, [ensureWeekLoaded, weekStart]);

  useEffect(() => {
    if (!editingDay && !conflictPrompt) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingDay(null);
        setConflictPrompt(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [conflictPrompt, editingDay]);

  const weekPlan = useMemo(() => getWeekPlanForStart(weekStart), [getWeekPlanForStart, weekStart]);
  const weekRangeLabel = useMemo(() => formatWeekRangeLabel(weekStart), [weekStart]);
  const todayKey = formatLocalDateKey(new Date());

  const garmentMap = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);

  const openEditor = (day: DayOutfit) => {
    if (garments.length === 0) {
      showStatusBanner('Add at least one top and one bottom to assign outfits.');
      return;
    }
    if (tops.length === 0 || bottoms.length === 0) {
      showStatusBanner('Both a top and a bottom are needed for a complete outfit.');
      return;
    }
    setEditingDay(day);
    setDraftTopId(day.topId ?? tops[0]?.id ?? null);
    setDraftBottomId(day.bottomId ?? bottoms[0]?.id ?? null);
  };

  const handleSaveEditor = async () => {
    if (!editingDay) return;
    try {
      await assignDayOutfit(weekStart, editingDay.dateKey, draftTopId, draftBottomId);
      setEditingDay(null);
      showStatusBanner(`Saved outfit for ${editingDay.day}.`);
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Unable to save day outfit.');
    }
  };

  const handleWornToggle = async (day: DayOutfit, replace = false) => {
    if (day.dateKey > todayKey && !demoMode) {
      showStatusBanner('Future dates cannot be marked worn yet.');
      return;
    }
    if (!day.topId || !day.bottomId) return;

    if (day.worn) {
      await undoWearForDate(day.dateKey);
      showStatusBanner(`Wear event undone for ${day.day}.`);
      return;
    }

    try {
      const res = await markDateWorn({
        dateKey: day.dateKey,
        topId: day.topId,
        bottomId: day.bottomId,
        weekStart,
        replace,
      });

      if (res.status === 'conflict') {
        setConflictPrompt({ day, existing: res.existing });
        return;
      }
      setConflictPrompt(null);
      showStatusBanner(
        res.status === 'already_recorded'
          ? `${day.day} already recorded.`
          : `Marked ${day.day} worn.`
      );
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Could not update wear status.');
    }
  };

  return (
    <AppShell maxWidth="wide">
      <div className="max-w-2xl mx-auto flex flex-col gap-5">
        {/* Header matching reference panel 10 */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-editorial text-[26px] sm:text-[30px] font-semibold text-[#FAFAFA]">
              Weekly Plan
            </h1>
            <p className="text-sm text-[#A1A1AA] mt-0.5">
              Plan your college outfits for the week.
            </p>
          </div>

          <button
            type="button"
            disabled={tops.length === 0 || bottoms.length === 0}
            onClick={() => void planWeek(weekStart)}
            className="min-h-[42px] px-4 rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] disabled:opacity-35 text-[#050505] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed self-start sm:self-auto"
          >
            <Layers className="h-4 w-4" strokeWidth={1.5} />
            Plan Week
          </button>
        </div>

        {/* Week Navigation Bar */}
        <div className="flex items-center justify-between rounded-full border border-white/[0.12] bg-[#0E0E10] px-2 py-1.5">
          <button
            type="button"
            onClick={() => setWeekStart((prev) => addDaysToDateKey(prev, -7))}
            className="h-9 w-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
            aria-label="Previous week"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
          </button>

          <span className="font-utility text-[11px] text-[#E7E5E4]">{weekRangeLabel}</span>

          <button
            type="button"
            onClick={() => setWeekStart((prev) => addDaysToDateKey(prev, 7))}
            className="h-9 w-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
            aria-label="Next week"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* True empty-inventory notice */}
        {!demoMode && garments.length === 0 && (
          <div className="rounded-[18px] border border-white/[0.1] bg-[#0E0E10] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#A1A1AA]">
              No garments saved yet. Add items or explore Demo Mode to preview filled rows.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={enterDemoMode}
                className="min-h-[36px] px-3 rounded-full border border-white/[0.14] bg-white/[0.05] text-xs text-[#FAFAFA] cursor-pointer"
              >
                Explore Demo
              </button>
              <Link
                href="/wardrobe/add"
                className="min-h-[36px] px-3 rounded-full bg-[#FAFAFA] text-[#050505] text-xs font-medium inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Add
              </Link>
            </div>
          </div>
        )}

        {/* Monday – Saturday Rows */}
        <div className="flex flex-col gap-2.5">
          {weekPlan.days.map((day) => {
            const top = day.topId ? garmentMap.get(day.topId) ?? null : null;
            const bottom = day.bottomId ? garmentMap.get(day.bottomId) ?? null : null;
            const hasPair = Boolean(top && bottom);
            const isFuture = day.dateKey > todayKey && !demoMode;

            return (
              <div
                key={day.dateKey}
                className="rounded-[20px] border border-white/[0.11] bg-[#0E0E10] px-4 py-3 flex items-center justify-between gap-3 min-h-[76px]"
              >
                <button
                  type="button"
                  onClick={() => openEditor(day)}
                  className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer group"
                >
                  <div className="w-14 shrink-0 flex flex-col items-start">
                    <span className="font-utility text-[11px] px-2.5 py-1 rounded-full border border-white/[0.12] bg-white/[0.04] text-[#FAFAFA]">
                      {day.day}
                    </span>
                    <span className="text-[10px] text-[#A1A1AA] mt-1 pl-1">
                      {formatShortDateLabel(day.dateKey)}
                    </span>
                  </div>

                  {hasPair && top && bottom ? (
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                      <img
                        src={top.thumbUrl ?? top.imageUrl}
                        alt={top.name}
                        className="h-12 w-12 object-contain shrink-0"
                      />
                      <Plus className="h-3 w-3 text-[#52525B] shrink-0" strokeWidth={1.5} />
                      <img
                        src={bottom.thumbUrl ?? bottom.imageUrl}
                        alt={bottom.name}
                        className="h-12 w-12 object-contain shrink-0"
                      />
                      <span className="hidden sm:inline text-xs text-[#A1A1AA] truncate ml-1 group-hover:text-[#FAFAFA] transition-colors">
                        {top.name} + {bottom.name}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-[#A1A1AA] group-hover:text-[#FAFAFA] transition-colors">
                      Add outfit
                    </span>
                  )}
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleDayLock(weekStart, day.dateKey)}
                    aria-pressed={day.locked}
                    aria-label={day.locked ? `Unlock ${day.day}` : `Lock ${day.day}`}
                    className={`h-9 w-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                      day.locked
                        ? 'border-[#E7E5E4]/45 bg-white/[0.1] text-[#FAFAFA]'
                        : 'border-transparent text-[#52525B] hover:text-[#A1A1AA]'
                    }`}
                  >
                    {day.locked ? (
                      <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" strokeWidth={1.5} />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!hasPair || isFuture}
                    onClick={() => void handleWornToggle(day, false)}
                    aria-pressed={day.worn}
                    aria-label={
                      day.worn
                        ? `Undo worn for ${day.day}`
                        : isFuture
                          ? `${day.day} is in the future`
                          : `Mark ${day.day} worn`
                    }
                    title={
                      day.worn
                        ? 'Tap to undo wear'
                        : isFuture
                          ? 'Future dates cannot be marked worn'
                          : 'Mark worn'
                    }
                    className={`h-8 w-8 rounded-full flex items-center justify-center border transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                      day.worn
                        ? 'sage-confirm'
                        : 'border-white/[0.2] bg-transparent hover:border-white/40 text-transparent'
                    }`}
                  >
                    <Check className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Day Outfit Assignment Dialog */}
      {editingDay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Edit ${editingDay.day} outfit`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingDay(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 pb-safe space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.1]">
              <div>
                <h2 className="text-base font-medium text-[#FAFAFA]">
                  {editingDay.day} · {formatShortDateLabel(editingDay.dateKey)}
                </h2>
                <p className="text-xs text-[#A1A1AA]">
                  {editingDay.worn
                    ? 'Marked worn — undo wear before changing'
                    : 'Select exact top and bottom'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDay(null)}
                className="h-10 w-10 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#A1A1AA]"
                aria-label="Close"
              >
                <X className="h-5 w-5" strokeWidth={1.5} />
              </button>
            </div>

            {editingDay.worn ? (
              <button
                type="button"
                onClick={() => {
                  void undoWearForDate(editingDay.dateKey);
                  setEditingDay(null);
                }}
                className="w-full min-h-[46px] rounded-full border border-white/[0.16] text-sm text-[#FAFAFA] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={1.5} />
                Undo Worn Event
              </button>
            ) : (
              <>
                <div className="space-y-3">
                  <label className="block">
                    <span className="font-utility text-[11px] text-[#A1A1AA] block mb-1.5">
                      Top
                    </span>
                    <select
                      value={draftTopId ?? ''}
                      onChange={(e) => setDraftTopId(e.target.value || null)}
                      className="w-full h-11 px-3 rounded-xl border border-white/[0.12] bg-[#050505] text-sm text-[#FAFAFA]"
                    >
                      {tops.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="font-utility text-[11px] text-[#A1A1AA] block mb-1.5">
                      Bottom
                    </span>
                    <select
                      value={draftBottomId ?? ''}
                      onChange={(e) => setDraftBottomId(e.target.value || null)}
                      className="w-full h-11 px-3 rounded-xl border border-white/[0.12] bg-[#050505] text-sm text-[#FAFAFA]"
                    >
                      {bottoms.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSaveEditor()}
                  className="w-full min-h-[46px] rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] text-[#050505] font-medium text-sm cursor-pointer"
                >
                  Save Day Outfit
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Wear Conflict Replacement Confirmation */}
      {conflictPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Replace wear record"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setConflictPrompt(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-medium text-[#FAFAFA]">
              Replace {conflictPrompt.day.day} wear log?
            </h2>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              {formatShortDateLabel(conflictPrompt.day.dateKey)} already logged{' '}
              <strong className="text-[#FAFAFA]">
                {conflictPrompt.existing.topName} + {conflictPrompt.existing.bottomName}
              </strong>
              . Replace it with this outfit?
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                className="flex-1 min-h-[44px] rounded-full border border-white/[0.14] text-sm text-[#E7E5E4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleWornToggle(conflictPrompt.day, true)}
                className="flex-1 min-h-[44px] rounded-full bg-[#FAFAFA] text-[#050505] text-sm font-medium cursor-pointer"
              >
                Replace
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
