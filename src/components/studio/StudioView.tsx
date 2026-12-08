'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar, Eye, Layers, Plus } from 'lucide-react';
import { AppShell } from '@/components/shell/AppShell';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';
import { SwipeDeck } from '@/components/studio/SwipeDeck';
import { OutfitPreviewDialog } from '@/components/studio/OutfitPreviewDialog';
import { PlanWearSheet } from '@/components/studio/PlanWearSheet';
import { formatLocalDateKey, getTodayWeekdayPill } from '@/lib/dates';

export function StudioView() {
  const {
    hydrated,
    repoReady,
    demoMode,
    enterDemoMode,
    tops,
    bottoms,
    selectedTopId,
    selectedBottomId,
    topLocked,
    bottomLocked,
    setSelectedTopId,
    setSelectedBottomId,
    toggleTopLock,
    toggleBottomLock,
    runBestCombo,
    markDateWorn,
    showStatusBanner,
  } = useWardrobeSession();

  const [previewOpen, setPreviewOpen] = useState(false);
  const [planWearOpen, setPlanWearOpen] = useState(false);

  const weekdayPill = useMemo(() => getTodayWeekdayPill(), []);

  const selectedTop = useMemo(
    () => tops.find((t) => t.id === selectedTopId) ?? tops[0] ?? null,
    [tops, selectedTopId]
  );

  const selectedBottom = useMemo(
    () => bottoms.find((b) => b.id === selectedBottomId) ?? bottoms[0] ?? null,
    [bottoms, selectedBottomId]
  );

  const canPair = Boolean(selectedTop && selectedBottom);
  const bothLocked = topLocked && bottomLocked;

  const handleClosePreview = useCallback(() => setPreviewOpen(false), []);
  const handleClosePlanWear = useCallback(() => setPlanWearOpen(false), []);
  const handleRefreshCombo = useCallback(() => {
    runBestCombo();
  }, [runBestCombo]);
  const handleOpenPlanFromPreview = useCallback(() => {
    setPreviewOpen(false);
    setPlanWearOpen(true);
  }, []);

  return (
    <AppShell maxWidth="studio">
      <div className="flex flex-col gap-3.5">
        {/* Subheader row: STUDIO | MON */}
        <div className="flex items-center justify-between px-0.5">
          <h1 className="font-utility text-[11px] text-[#A1A1AA]">STUDIO</h1>
          <span className="font-utility text-[11px] px-2.5 py-1 rounded-full border border-white/[0.12] bg-white/[0.04] text-[#E7E5E4]">
            {weekdayPill}
          </span>
        </div>

        {/* True Empty-State Helper Banner when real inventory is empty (default non-demo) */}
        {hydrated && repoReady && !demoMode && tops.length === 0 && bottoms.length === 0 && (
          <div className="rounded-[18px] border border-white/[0.1] bg-[#0E0E10] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#A1A1AA]">
              Personal wardrobe is empty. Add your own clothes or explore sample studio items.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={enterDemoMode}
                className="min-h-[36px] px-3 rounded-full border border-white/[0.14] bg-white/[0.05] hover:bg-white/[0.1] text-xs text-[#FAFAFA] transition-colors cursor-pointer"
              >
                Explore Demo
              </button>
              <Link
                href="/wardrobe/add"
                className="min-h-[36px] px-3 rounded-full bg-[#FAFAFA] text-[#050505] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#E7E5E4] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Add Garment
              </Link>
            </div>
          </div>
        )}

        {/* Vertically Stacked Independent Decks — TOP physically above BOTTOM at every breakpoint */}
        <div className="flex flex-col gap-3.5">
          <SwipeDeck
            category="top"
            items={tops}
            selectedId={selectedTop?.id ?? null}
            locked={topLocked}
            onSelect={setSelectedTopId}
            onToggleLock={toggleTopLock}
          />

          <SwipeDeck
            category="bottom"
            items={bottoms}
            selectedId={selectedBottom?.id ?? null}
            locked={bottomLocked}
            onSelect={setSelectedBottomId}
            onToggleLock={toggleBottomLock}
          />
        </div>

        {/* Best Combo White Primary Action (layers icon, NO arrow) */}
        <div className="pt-1 flex flex-col gap-2.5">
          <button
            type="button"
            disabled={!canPair}
            onClick={() => {
              runBestCombo();
            }}
            aria-disabled={!canPair || bothLocked}
            className={`w-full h-13 min-h-[48px] rounded-full font-medium text-[15px] px-6 flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
              bothLocked
                ? 'bg-[#FAFAFA]/75 text-[#050505]'
                : 'bg-[#FAFAFA] text-[#050505] hover:bg-[#E7E5E4] active:scale-[0.99]'
            }`}
          >
            <Layers className="h-[18px] w-[18px]" strokeWidth={1.5} />
            <span>Best Combo</span>
          </button>

          {/* Secondary minimal actions: Preview & Plan / Wear */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={!canPair}
              onClick={() => setPreviewOpen(true)}
              className="min-h-[44px] rounded-full border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.07] disabled:opacity-35 text-xs sm:text-sm text-[#E7E5E4] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Eye className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
              <span>Preview</span>
            </button>

            <button
              type="button"
              disabled={!canPair}
              onClick={() => setPlanWearOpen(true)}
              className="min-h-[44px] rounded-full border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.07] disabled:opacity-35 text-xs sm:text-sm text-[#E7E5E4] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Calendar className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
              <span>Plan / Wear</span>
            </button>
          </div>
        </div>
      </div>

      {/* Editorial Outfit Preview Dialog */}
      {previewOpen && (
        <OutfitPreviewDialog
          open={previewOpen}
          top={selectedTop}
          bottom={selectedBottom}
          onClose={handleClosePreview}
          onRefresh={handleRefreshCombo}
          onOpenPlanWear={handleOpenPlanFromPreview}
          onMarkWorn={() => {
            if (!selectedTop || !selectedBottom) return;
            void markDateWorn({
              dateKey: formatLocalDateKey(new Date()),
              topId: selectedTop.id,
              bottomId: selectedBottom.id,
            })
              .then((res) => {
                if (res.status === 'conflict') {
                  setPreviewOpen(false);
                  setPlanWearOpen(true);
                  return;
                }
                if (res.status === 'already_recorded') {
                  showStatusBanner('Already marked worn today.');
                } else {
                  showStatusBanner(demoMode ? 'Marked worn in Demo session.' : 'Marked worn today.');
                }
                setPreviewOpen(false);
              })
              .catch((err) => {
                showStatusBanner(err instanceof Error ? err.message : 'Unable to mark worn.');
              });
          }}
          canRefresh={canPair && !bothLocked}
        />
      )}

      {/* Plan / Wear Sheet */}
      {planWearOpen && (
        <PlanWearSheet
          open={planWearOpen}
          top={selectedTop}
          bottom={selectedBottom}
          onClose={handleClosePlanWear}
        />
      )}
    </AppShell>
  );
}
