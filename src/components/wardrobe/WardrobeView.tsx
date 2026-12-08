'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpDown, Plus, Search, Shirt } from 'lucide-react';
import { AppShell } from '@/components/shell/AppShell';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';
import type { GarmentCategory } from '@/types/wardrobe';

type FilterTab = 'all' | GarmentCategory;
type SortOption = 'recent' | 'least_worn' | 'name';

export function WardrobeView() {
  const { hydrated, repoReady, demoMode, enterDemoMode, garments, tops, bottoms } =
    useWardrobeSession();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('recent');

  const visibleGarments = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = garments.filter((item) => {
      if (filter !== 'all' && item.category !== filter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.colorName.toLowerCase().includes(q) ||
        item.fabric.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'least_worn') return a.wearCount - b.wearCount || a.createdAt - b.createdAt;
      return b.createdAt - a.createdAt;
    });
  }, [filter, garments, search, sortBy]);

  const filterPills: Array<{ key: FilterTab; label: string; count: number }> = [
    { key: 'all', label: 'All', count: garments.length },
    { key: 'top', label: 'Tops', count: tops.length },
    { key: 'bottom', label: 'Bottoms', count: bottoms.length },
  ];

  return (
    <AppShell maxWidth="wide">
      <div className="flex flex-col gap-5">
        {/* Header matching reference panel 9 */}
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-editorial text-[26px] sm:text-[30px] font-semibold text-[#FAFAFA]">
            My Wardrobe
          </h1>
          <Link
            href="/wardrobe/add"
            className="h-11 w-11 min-h-[44px] min-w-[44px] rounded-full border border-white/[0.14] bg-white/[0.05] hover:bg-white/[0.1] flex items-center justify-center text-[#FAFAFA] transition-colors"
            aria-label="Add garment"
            title="Add garment"
          >
            <Plus className="h-5 w-5" strokeWidth={1.5} />
          </Link>
        </div>

        {/* Category filter pills + search/sort */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5" role="tablist" aria-label="Category filter">
            {filterPills.map((pill) => {
              const active = filter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(pill.key)}
                  className={`min-h-[38px] px-4 rounded-full text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#FAFAFA] text-[#050505]'
                      : 'border border-white/[0.12] bg-white/[0.04] text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.08]'
                  }`}
                >
                  {pill.label} <span className="ml-1 opacity-75 font-mono text-[11px]">{pill.count}</span>
                </button>
              );
            })}
          </div>

          {garments.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-52">
                <Search
                  className="h-4 w-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search color, fabric..."
                  aria-label="Search wardrobe"
                  className="w-full h-10 pl-9 pr-3 rounded-full border border-white/[0.12] bg-[#0E0E10] text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-white/30 focus:outline-none"
                />
              </div>

              <label className="relative inline-flex items-center">
                <span className="sr-only">Sort garments</span>
                <ArrowUpDown
                  className="h-3.5 w-3.5 text-[#A1A1AA] absolute left-3 pointer-events-none"
                  strokeWidth={1.5}
                />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  aria-label="Sort garments"
                  className="h-10 pl-8 pr-3 rounded-full border border-white/[0.12] bg-[#0E0E10] text-xs text-[#E7E5E4] focus:outline-none cursor-pointer"
                >
                  <option value="recent">Recent</option>
                  <option value="least_worn">Least worn</option>
                  <option value="name">Name</option>
                </select>
              </label>
            </div>
          )}
        </div>

        {/* True Empty State (Default non-demo) */}
        {hydrated && (demoMode || repoReady) && garments.length === 0 && (
          <div className="rounded-[22px] border border-white/[0.12] bg-[#0E0E10] px-6 py-12 flex flex-col items-center text-center">
            <span className="h-12 w-12 rounded-2xl border border-white/[0.12] bg-white/[0.04] flex items-center justify-center mb-4">
              <Shirt className="h-5 w-5 text-[#A1A1AA]" strokeWidth={1.5} />
            </span>
            <h2 className="text-lg font-medium text-[#FAFAFA]">Your wardrobe is empty</h2>
            <p className="mt-1.5 text-sm text-[#A1A1AA] max-w-[36ch]">
              Add at least one top and one bottom to start mixing outfits in Studio.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/wardrobe/add"
                className="min-h-[44px] px-5 rounded-full bg-[#FAFAFA] text-[#050505] text-sm font-medium inline-flex items-center gap-2 hover:bg-[#E7E5E4] transition-colors"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                Add Your First Garment
              </Link>
              {!demoMode && (
                <button
                  type="button"
                  onClick={enterDemoMode}
                  className="min-h-[44px] px-5 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.08] text-sm text-[#E7E5E4] transition-colors cursor-pointer"
                >
                  Explore Demo
                </button>
              )}
            </div>
          </div>
        )}

        {/* Search no-match state */}
        {garments.length > 0 && visibleGarments.length === 0 && (
          <div className="rounded-[22px] border border-white/[0.1] bg-[#0E0E10] p-8 text-center">
            <p className="text-sm text-[#A1A1AA]">No garments match &ldquo;{search}&rdquo;.</p>
          </div>
        )}

        {/* Garment Grid (2 cols on 320px narrow mobile, 3 cols on 390px normal mobile, 4-5 cols tablet/desktop) */}
        {visibleGarments.length > 0 && (
          <div className="grid grid-cols-2 min-[370px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
            {visibleGarments.map((item) => (
              <Link
                key={item.id}
                href={`/wardrobe/${item.id}`}
                className="group rounded-[18px] border border-white/[0.1] bg-[#0E0E10] hover:bg-white/[0.06] hover:border-white/[0.2] transition-colors p-3 flex flex-col justify-between aspect-[4/5]"
              >
                <div className="flex-1 flex items-center justify-center min-h-0">
                  <img
                    src={item.thumbUrl ?? item.imageUrl}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="pt-2 flex items-center justify-between gap-1.5">
                  <span className="text-[11px] sm:text-xs text-[#E7E5E4] truncate">
                    {item.name}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full border border-white/20 shrink-0"
                    style={{ backgroundColor: item.colorHex }}
                  />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
