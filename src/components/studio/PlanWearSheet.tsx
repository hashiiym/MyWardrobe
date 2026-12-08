'use client';

import React, { useEffect, useState } from 'react';
import { Calendar, Check, RotateCcw, X } from 'lucide-react';
import { formatLocalDateKey, formatShortDateLabel, getMondayOfWeek } from '@/lib/dates';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';
import type { DisplayGarment, WearEvent } from '@/types/wardrobe';

interface PlanWearSheetProps {
  open: boolean;
  top: DisplayGarment | null;
  bottom: DisplayGarment | null;
  onClose: () => void;
}

export function PlanWearSheet({ open, top, bottom, onClose }: PlanWearSheetProps) {
  const {
    demoMode,
    getWeekPlanForStart,
    ensureWeekLoaded,
    assignDayOutfit,
    markDateWorn,
    undoWearForDate,
    showStatusBanner,
  } = useWardrobeSession();

  const [conflictEvent, setConflictEvent] = useState<WearEvent | null>(null);
  const [busy, setBusy] = useState(false);

  const weekStart = getMondayOfWeek(new Date());
  const todayKey = formatLocalDateKey(new Date());

  const handleClose = () => {
    setConflictEvent(null);
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    void ensureWeekLoaded(weekStart);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConflictEvent(null);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ensureWeekLoaded, onClose, open, weekStart]);

  if (!open || !top || !bottom) return null;

  const weekPlan = getWeekPlanForStart(weekStart);

  const handleAssignDay = async (dateKey: string, dayLabel: string) => {
    setBusy(true);
    try {
      await assignDayOutfit(weekStart, dateKey, top.id, bottom.id);
      showStatusBanner(
        demoMode ? `Assigned to ${dayLabel} in Demo.` : `Saved to ${dayLabel}.`
      );
      onClose();
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Could not assign outfit.');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkTodayWorn = async (replace = false) => {
    setBusy(true);
    try {
      const res = await markDateWorn({
        dateKey: todayKey,
        topId: top.id,
        bottomId: bottom.id,
        weekStart,
        replace,
      });

      if (res.status === 'conflict') {
        setConflictEvent(res.existing);
        return;
      }

      if (res.status === 'already_recorded') {
        showStatusBanner('Already marked worn today.');
        onClose();
        return;
      }

      showStatusBanner(demoMode ? 'Marked worn in Demo session.' : 'Marked worn today.');
      onClose();
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Unable to mark worn.');
    } finally {
      setBusy(false);
    }
  };

  const handleUndoToday = async () => {
    setBusy(true);
    try {
      await undoWearForDate(todayKey);
      setConflictEvent(null);
      showStatusBanner('Wear record undone.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Plan or Mark Worn"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={handleClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.1]">
          <div>
            <h2 className="text-base font-medium text-[#FAFAFA]">Plan / Wear</h2>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              {top.name} + {bottom.name}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="h-10 w-10 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#A1A1AA] hover:text-[#FAFAFA]"
            aria-label="Close"
          >
            <X className="h-5 w-5" strokeWidth={1.5} />
          </button>
        </div>

        {conflictEvent ? (
          <div className="mt-4 rounded-2xl border border-white/[0.14] bg-white/[0.04] p-4 space-y-3">
            <p className="text-xs text-[#FAFAFA] leading-relaxed">
              Today already has a recorded outfit ({conflictEvent.topName} +{' '}
              {conflictEvent.bottomName}). Replace it with this outfit?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMarkTodayWorn(true)}
                className="flex-1 min-h-[42px] rounded-full bg-[#FAFAFA] text-[#050505] text-xs font-medium cursor-pointer"
              >
                Replace Today
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUndoToday()}
                className="min-h-[42px] px-3.5 rounded-full border border-white/[0.14] text-xs text-[#E7E5E4] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                Undo
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleMarkTodayWorn(false)}
              className="w-full min-h-[48px] rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] disabled:opacity-50 text-[#050505] font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Check className="h-4 w-4" strokeWidth={2} />
              Mark Worn Today
            </button>
          </div>
        )}

        <div className="mt-5">
          <div className="flex items-center gap-2 mb-2.5 text-xs text-[#A1A1AA]">
            <Calendar className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Assign to this week (Mon–Sat)</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {weekPlan.days.map((day) => (
              <button
                key={day.dateKey}
                type="button"
                disabled={busy || day.worn}
                onClick={() => void handleAssignDay(day.dateKey, day.day)}
                className="min-h-[48px] rounded-xl border border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.08] disabled:opacity-40 px-3 py-2 flex flex-col items-start justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <span className="font-utility text-[11px] text-[#FAFAFA]">{day.day}</span>
                <span className="text-[11px] text-[#A1A1AA] mt-1">
                  {day.worn ? 'Worn' : formatShortDateLabel(day.dateKey)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
