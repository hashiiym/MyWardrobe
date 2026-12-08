'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ChevronLeft, Pencil, Trash2, X } from 'lucide-react';
import { AppShell } from '@/components/shell/AppShell';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';
import { deleteGarment, updateGarment } from '@/lib/storage/wardrobeRepo';
import {
  FABRIC_OPTIONS,
  FIT_OPTIONS,
  PATTERN_OPTIONS,
  UNDERTONE_OPTIONS,
  VIBE_OPTIONS,
  type FabricType,
  type FitType,
  type GarmentCategory,
  type PatternType,
  type StyleVibe,
  type Undertone,
} from '@/types/wardrobe';

export function GarmentDetailView({ id }: { id: string }) {
  const router = useRouter();
  const { garments, showStatusBanner } = useWardrobeSession();
  const garment = garments.find((g) => g.id === id) ?? null;

  const [editing, setEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!confirmDeleteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setConfirmDeleteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, confirmDeleteOpen]);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<GarmentCategory>('top');
  const [colorHex, setColorHex] = useState('#D8B7B4');
  const [colorName, setColorName] = useState('Neutral');
  const [undertone, setUndertone] = useState<Undertone>('unknown');
  const [fabric, setFabric] = useState<FabricType>('unknown');
  const [fit, setFit] = useState<FitType>('unknown');
  const [pattern, setPattern] = useState<PatternType>('unknown');
  const [vibe, setVibe] = useState<StyleVibe>('unknown');
  const [notes, setNotes] = useState('');

  if (!garment) {
    return (
      <AppShell maxWidth="wide">
        <div className="max-w-lg mx-auto py-8 flex flex-col gap-4">
          <Link
            href="/wardrobe"
            className="inline-flex items-center gap-1.5 text-sm text-[#A1A1AA] hover:text-[#FAFAFA] min-h-[44px] w-fit"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            Back to Wardrobe
          </Link>
          <div className="rounded-[22px] border border-white/[0.12] bg-[#0E0E10] p-8 text-center">
            <h1 className="text-lg font-medium text-[#FAFAFA]">Garment not found</h1>
            <p className="mt-1.5 text-sm text-[#A1A1AA]">
              This item is not in your current wardrobe view.
            </p>
          </div>
        </div>
      </AppShell>
    );
  }

  const startEditing = () => {
    setName(garment.name);
    setCategory(garment.category);
    setColorHex(garment.colorHex);
    setColorName(garment.colorName);
    setUndertone(garment.undertone);
    setFabric(garment.fabric);
    setFit(garment.fit);
    setPattern(garment.pattern);
    setVibe(garment.vibe);
    setNotes(garment.notes);
    setEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showStatusBanner('Garment name cannot be empty.');
      return;
    }
    setBusy(true);
    try {
      await updateGarment(garment.id, {
        name: name.trim(),
        category,
        colorHex,
        colorName: colorName.trim() || 'Neutral',
        undertone,
        fabric,
        fit,
        pattern,
        vibe,
        notes,
      });
      setEditing(false);
      showStatusBanner('Garment updated.');
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await deleteGarment(garment.id);
      showStatusBanner('Garment deleted. Affected future plans cleared.');
      router.push('/wardrobe');
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Unable to delete garment.');
      setBusy(false);
    }
  };

  const rows: Array<{ label: string; value: string }> = [
    { label: 'Category', value: garment.category },
    { label: 'Color', value: `${garment.colorName} (${garment.colorHex})` },
    { label: 'Undertone', value: garment.undertone },
    { label: 'Fabric', value: garment.fabric },
    { label: 'Fit', value: garment.fit },
    { label: 'Pattern', value: garment.pattern },
    { label: 'Vibe', value: garment.vibe },
    { label: 'Cutout', value: garment.cutoutStatus === 'transparent' ? 'Transparent PNG' : 'Original photo' },
    { label: 'Wear Count', value: `${garment.wearCount}` },
    {
      label: 'Last Worn',
      value: garment.lastWornAt
        ? new Date(garment.lastWornAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : 'Never',
    },
    ...(garment.notes ? [{ label: 'Notes', value: garment.notes }] : []),
  ];

  return (
    <AppShell maxWidth="wide">
      <div className="max-w-2xl mx-auto flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/wardrobe"
            className="inline-flex items-center gap-1.5 text-sm text-[#A1A1AA] hover:text-[#FAFAFA] min-h-[44px] -ml-1"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            Wardrobe
          </Link>

          <div className="flex items-center gap-2">
            {!garment.isDemo && !editing && (
              <button
                type="button"
                onClick={startEditing}
                className="min-h-[40px] px-3.5 rounded-full border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (garment.isDemo) {
                  showStatusBanner('Demo sample items are read-only.');
                  return;
                }
                setConfirmDeleteOpen(true);
              }}
              className="min-h-[40px] px-3.5 rounded-full border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[#A1A1AA] hover:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              Delete
            </button>
          </div>
        </div>

        {/* Cutout showcase */}
        <div className="rounded-[22px] border border-white/[0.12] bg-[#0E0E10] p-6 flex flex-col items-center justify-center min-h-[260px]">
          <img
            src={garment.imageUrl}
            alt={garment.name}
            className="h-56 sm:h-64 w-auto object-contain"
          />
          <h1 className="mt-4 font-editorial text-2xl font-semibold text-[#FAFAFA]">
            {garment.name}
          </h1>
          {garment.isDemo && (
            <span className="mt-1.5 font-utility text-[10px] px-2.5 py-1 rounded-full border border-white/[0.12] text-[#A1A1AA]">
              Demo Sample
            </span>
          )}
        </div>

        {/* Editable Form or Read-Only Metadata */}
        {editing ? (
          <form onSubmit={handleSaveEdit} className="flex flex-col gap-4">
            <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] divide-y divide-white/[0.1]">
              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  className="flex-1 bg-transparent text-right text-sm text-[#FAFAFA] focus:outline-none"
                />
              </label>

              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Category</span>
                <div className="flex items-center gap-2">
                  {(['top', 'bottom'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`min-h-[34px] px-3.5 rounded-full text-xs capitalize cursor-pointer ${
                        category === cat
                          ? 'bg-[#FAFAFA] text-[#050505] font-medium'
                          : 'border border-white/[0.12] text-[#A1A1AA]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Color</span>
                <div className="flex items-center gap-2.5">
                  <input
                    type="color"
                    value={colorHex}
                    onChange={(e) => setColorHex(e.target.value)}
                    aria-label="Color hex"
                    className="h-6 w-6 rounded-full bg-transparent border border-white/20 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={colorName}
                    onChange={(e) => setColorName(e.target.value)}
                    maxLength={40}
                    aria-label="Color name"
                    className="w-32 bg-transparent text-right text-sm text-[#FAFAFA] focus:outline-none"
                  />
                </div>
              </div>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Undertone</span>
                <select
                  value={undertone}
                  onChange={(e) => setUndertone(e.target.value as Undertone)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none"
                >
                  {UNDERTONE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Fabric</span>
                <select
                  value={fabric}
                  onChange={(e) => setFabric(e.target.value as FabricType)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none"
                >
                  {FABRIC_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Fit</span>
                <select
                  value={fit}
                  onChange={(e) => setFit(e.target.value as FitType)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none"
                >
                  {FIT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Pattern</span>
                <select
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value as PatternType)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none"
                >
                  {PATTERN_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Vibe</span>
                <select
                  value={vibe}
                  onChange={(e) => setVibe(e.target.value as StyleVibe)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none"
                >
                  {VIBE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Notes</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={160}
                  placeholder="Optional"
                  className="flex-1 bg-transparent text-right text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(false)}
                className="flex-1 min-h-[46px] rounded-full border border-white/[0.14] text-sm text-[#E7E5E4] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[46px] rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] text-[#050505] font-medium text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="h-4 w-4" strokeWidth={2} />
                Save Changes
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-[22px] border border-white/[0.12] bg-[#0E0E10] divide-y divide-white/[0.08]">
            {rows.map((row) => (
              <div key={row.label} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA]">{row.label}</span>
                <span className="text-sm text-[#FAFAFA] capitalize flex items-center gap-2 text-right">
                  {row.label === 'Color' && (
                    <span
                      className="h-3 w-3 rounded-full border border-white/25 inline-block shrink-0"
                      style={{ backgroundColor: garment.colorHex }}
                    />
                  )}
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Confirmation Dialog */}
      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delete garment confirmation"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setConfirmDeleteOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-medium text-[#FAFAFA]">Delete {garment.name}?</h2>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              This removes the garment image and clears any future weekly plan slots or Studio
              locks referencing it. Past wear history snapshots are preserved.
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDeleteOpen(false)}
                className="flex-1 min-h-[44px] rounded-full border border-white/[0.14] text-sm text-[#E7E5E4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDelete()}
                className="flex-1 min-h-[44px] rounded-full bg-[#FAFAFA] text-[#050505] text-sm font-medium cursor-pointer"
              >
                Delete Garment
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
