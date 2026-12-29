'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ChevronRight,
  Cloud,
  Download,
  FileArchive,
  HardDrive,
  Info,
  Layers,
  LogOut,
  RefreshCw,
  RotateCcw,
  Shield,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { AppShell } from '@/components/shell/AppShell';
import { BrandMark } from '@/components/brand/BrandMark';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';
import { applyServiceWorkerUpdate } from '@/components/pwa/ServiceWorkerRegister';
import { exportBackup } from '@/lib/storage/backup';
import {
  commitSmartImport,
  exportWardrobeZipBlob,
  inspectSmartImportFile,
  type SmartImportMode,
  type SmartImportPreview,
} from '@/lib/storage/smartImport';
import {
  clearModelCache,
  clearTemporaryAppCache,
  formatBytesCompact,
  getStorageBreakdown,
  optimizeWardrobeStorage,
  type StorageBreakdown,
} from '@/lib/storage/storageAudit';
import { formatLocalDateKey } from '@/lib/dates';

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function subscribeInstallState(callback: () => void) {
  window.addEventListener('my-wardrobe:install-available', callback);
  return () => {
    window.removeEventListener('my-wardrobe:install-available', callback);
  };
}

function subscribeUpdateState(callback: () => void) {
  window.addEventListener('my-wardrobe:sw-update-available', callback);
  return () => {
    window.removeEventListener('my-wardrobe:sw-update-available', callback);
  };
}

type ConfirmAction =
  | null
  | 'clear_wear'
  | 'reset_all'
  | 'clear_model_cache'
  | 'restore_cloud'
  | { type: 'import_ready'; fileName: string; preview: SmartImportPreview }
  | { type: 'import_invalid'; message: string };

export function SettingsView() {
  const {
    demoMode,
    enterDemoMode,
    exitDemoMode,
    clearWearHistory,
    resetAllLocalData,
    cloudSession,
    cloudSyncStatus,
    lastSyncedAt,
    cloudSyncError,
    triggerCloudSync,
    restoreFromCloudWithConfirm,
    signOutCloud,
    refreshCloudSession,
    showStatusBanner,
  } = useWardrobeSession();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<SmartImportMode>('append');
  const [storageEstimate, setStorageEstimate] = useState<string>('Checking...');
  const [storageBreakdown, setStorageBreakdown] = useState<StorageBreakdown | null>(null);
  const [storageDetailsOpen, setStorageDetailsOpen] = useState(false);
  const [persistedStorage, setPersistedStorage] = useState<'granted' | 'default' | 'unsupported'>(
    'default'
  );
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [busy, setBusy] = useState(false);

  const isOnline = useSyncExternalStore(
    subscribeOnline,
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
    () => true
  );

  const hasInstallPrompt = useSyncExternalStore(
    subscribeInstallState,
    () => Boolean(typeof window !== 'undefined' && window.__myWardrobeInstallPrompt),
    () => false
  );

  const isStandalone = useSyncExternalStore(
    subscribeInstallState,
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true),
    () => false
  );

  const updateAvailable = useSyncExternalStore(
    subscribeUpdateState,
    () => Boolean(typeof window !== 'undefined' && window.__myWardrobeWaitingSW),
    () => false
  );

  const refreshStorageEstimate = () => {
    void getStorageBreakdown()
      .then((breakdown) => {
        setStorageBreakdown(breakdown);
        setStorageEstimate(`${formatBytesCompact(breakdown.totalUsedBytes)} used`);
      })
      .catch(() => setStorageEstimate('Unavailable'));
  };

  useEffect(() => {
    let active = true;
    void getStorageBreakdown()
      .then((breakdown) => {
        if (!active) return;
        setStorageBreakdown(breakdown);
        setStorageEstimate(`${formatBytesCompact(breakdown.totalUsedBytes)} used`);
      })
      .catch(() => {
        if (active) setStorageEstimate('Unavailable');
      });
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      navigator.storage
        .persisted()
        .then((granted) => {
          if (active) setPersistedStorage(granted ? 'granted' : 'default');
        })
        .catch(() => {
          if (active) setPersistedStorage('unsupported');
        });
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!installModalOpen && !confirmAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setInstallModalOpen(false);
        setConfirmAction(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, confirmAction, installModalOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const cloudFlag = params.get('cloud');
    const cloudErr = params.get('cloudError');
    if (cloudFlag === 'connected') {
      void refreshCloudSession();
      showStatusBanner('Connected Google Sheets & Drive sync.');
      window.history.replaceState({}, '', '/settings');
    } else if (cloudErr) {
      showStatusBanner(`Google Sign-in unsuccessful (${cloudErr.replace(/_/g, ' ')}).`);
      window.history.replaceState({}, '', '/settings');
    }
  }, [refreshCloudSession, showStatusBanner]);

  const handleRequestPersistence = async () => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      showStatusBanner('Persistent storage request is not supported in this browser.');
      return;
    }
    const granted = await navigator.storage.persist().catch(() => false);
    setPersistedStorage(granted ? 'granted' : 'default');
    showStatusBanner(
      granted
        ? 'Persistent local storage enabled.'
        : 'Browser kept standard storage mode. Export backups periodically.'
    );
  };

  const handleNativeInstall = async () => {
    const promptEvt = typeof window !== 'undefined' ? window.__myWardrobeInstallPrompt : null;
    if (!promptEvt) return;
    await promptEvt.prompt();
    const choice = await promptEvt.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
    window.__myWardrobeInstallPrompt = null;
    window.dispatchEvent(new Event('my-wardrobe:install-available'));
    setInstallModalOpen(false);
    if (choice.outcome === 'accepted') {
      showStatusBanner('My Wardrobe installed.');
    }
  };

  const handleExport = async () => {
    setBusy(true);
    try {
      const payload = await exportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `my-wardrobe-backup-${formatLocalDateKey(new Date())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showStatusBanner(`Exported ${payload.garments.length} garments.`);
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportZip = async () => {
    setBusy(true);
    try {
      const { blob, garmentsCount } = await exportWardrobeZipBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `my-wardrobe-package-${formatLocalDateKey(new Date())}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showStatusBanner(`Exported ZIP package (${garmentsCount} garments).`);
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'ZIP export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const preview = await inspectSmartImportFile(file);
      setImportMode(preview.format === 'backup-json' ? 'replace' : 'append');
      setConfirmAction({ type: 'import_ready', fileName: file.name, preview });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Invalid or unsupported import file.';
      const normalizedMsg = rawMsg.toLowerCase().includes('invalid')
        ? rawMsg
        : `Import file is invalid or unsupported: ${rawMsg}`;
      setConfirmAction({ type: 'import_invalid', message: normalizedMsg });
    } finally {
      setBusy(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      if (confirmAction === 'clear_wear') {
        await clearWearHistory();
        showStatusBanner('Wear history cleared.');
      } else if (confirmAction === 'reset_all') {
        await resetAllLocalData();
        showStatusBanner('All local data reset.');
      } else if (confirmAction === 'clear_model_cache') {
        await clearModelCache();
        showStatusBanner('Background-removal model cache cleared.');
      } else if (confirmAction === 'restore_cloud') {
        await restoreFromCloudWithConfirm();
      } else if (confirmAction.type === 'import_invalid') {
        showStatusBanner(confirmAction.message);
      } else if (confirmAction.type === 'import_ready') {
        const res = await commitSmartImport(confirmAction.preview, importMode);
        if (res.mode === 'replace') {
          showStatusBanner(
            `Restored ${res.addedCount} garments and ${res.wearEventsCount} wear logs.`
          );
        } else {
          const extras: string[] = [];
          if (res.skippedDuplicates > 0) extras.push(`${res.skippedDuplicates} duplicates skipped`);
          if (res.thumbnailsGenerated > 0) extras.push(`${res.thumbnailsGenerated} thumbs generated`);
          showStatusBanner(
            `Imported ${res.addedCount} garment${res.addedCount === 1 ? '' : 's'}${extras.length ? ` (${extras.join(', ')})` : ''}.`
          );
        }
      }
      refreshStorageEstimate();
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  const handleClearAppCache = async () => {
    setBusy(true);
    try {
      await clearTemporaryAppCache();
      refreshStorageEstimate();
      showStatusBanner('Temporary app cache cleared.');
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Unable to clear app cache.');
    } finally {
      setBusy(false);
    }
  };

  const handleOptimizeWardrobe = async () => {
    setBusy(true);
    try {
      const res = await optimizeWardrobeStorage();
      refreshStorageEstimate();
      if (res.optimizedCount === 0) {
        showStatusBanner('Wardrobe images are already optimized.');
      } else {
        showStatusBanner(
          `Optimized ${res.optimizedCount} garment${res.optimizedCount === 1 ? '' : 's'} (saved ${formatBytesCompact(res.savedBytes)}).`
        );
      }
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell maxWidth="wide">
      <div className="max-w-xl mx-auto flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <h1 className="font-editorial text-[26px] sm:text-[30px] font-semibold text-[#FAFAFA]">
            Settings
          </h1>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/[0.12] bg-[#0E0E10] text-[11px] text-[#A1A1AA]">
            {isOnline ? (
              <>
                <Wifi className="h-3 w-3 text-[#ECFDF5]" strokeWidth={1.5} />
                Online
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3 text-[#A1A1AA]" strokeWidth={1.5} />
                Offline
              </>
            )}
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,application/zip,.json,.zip"
          onChange={(e) => void handleImportFile(e)}
          className="hidden"
          aria-label="Select backup or smart import file"
        />

        {/* Cloud Sync (Google Sheets + Private Drive) */}
        <section aria-labelledby="settings-cloud-heading" className="space-y-2">
          <h2 id="settings-cloud-heading" className="text-xs font-medium text-[#A1A1AA] px-1">
            Cloud Sync (Google Sheets &amp; Drive)
          </h2>
          <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Cloud className="h-5 w-5 text-[#A1A1AA] shrink-0 mt-0.5" strokeWidth={1.5} />
                <div className="min-w-0">
                  <div className="text-sm text-[#FAFAFA]">
                    {cloudSession.authenticated && cloudSession.user
                      ? cloudSession.user.email
                      : cloudSession.configured
                        ? 'Google Cloud Backup & Sync'
                        : 'Google Cloud Sync Not Configured'}
                  </div>
                  <div className="text-xs text-[#A1A1AA] mt-0.5 leading-relaxed">
                    {cloudSession.authenticated
                      ? cloudSyncStatus === 'syncing'
                        ? 'Syncing metadata to Google Sheets and garment images to private Drive...'
                        : cloudSyncStatus === 'offline'
                          ? 'Offline — changes saved locally and will sync automatically when online.'
                          : cloudSyncError
                            ? cloudSyncError
                            : lastSyncedAt
                              ? `Synced at ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
                              : 'Connected — metadata in Google Sheets, private images in Drive.'
                      : cloudSession.configured
                        ? 'Store metadata in Google Sheets and private garment images in Drive app storage across devices.'
                        : 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server to enable Google sync.'}
                  </div>
                </div>
              </div>

              {cloudSession.configured && !cloudSession.authenticated && (
                <a
                  href="/api/auth/google/login?returnTo=/settings"
                  className="min-h-[38px] px-4 rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] text-xs font-medium text-[#050505] inline-flex items-center shrink-0 transition-colors"
                >
                  Sign in with Google
                </a>
              )}
            </div>

            {cloudSession.authenticated && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/[0.06]">
                <button
                  type="button"
                  disabled={busy || cloudSyncStatus === 'syncing'}
                  onClick={() => void triggerCloudSync()}
                  className="min-h-[34px] px-3 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-45 text-[11px] text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`}
                    strokeWidth={1.5}
                  />
                  Sync Now
                </button>
                <button
                  type="button"
                  disabled={busy || cloudSyncStatus === 'syncing'}
                  onClick={() => setConfirmAction('restore_cloud')}
                  className="min-h-[34px] px-3 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-45 text-[11px] text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Restore from Cloud
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void signOutCloud()}
                  className="min-h-[34px] px-3 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-45 text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Studio Mode */}
        <section aria-labelledby="settings-mode-heading" className="space-y-2">
          <h2 id="settings-mode-heading" className="text-xs font-medium text-[#A1A1AA] px-1">
            Studio Mode
          </h2>
          <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Layers className="h-5 w-5 text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
              <div className="min-w-0">
                <div className="text-sm text-[#FAFAFA]">
                  {demoMode ? 'Demo Wardrobe Active' : 'Personal Wardrobe'}
                </div>
                <div className="text-xs text-[#A1A1AA] mt-0.5">
                  {demoMode
                    ? 'Using 9 isolated sample garments. Real IndexedDB stays untouched.'
                    : 'Local-first workspace stored privately in your browser.'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (demoMode) {
                  exitDemoMode();
                  showStatusBanner('Exited Demo Mode.');
                } else {
                  enterDemoMode();
                  showStatusBanner('Demo Mode enabled (isolated sample assets).');
                }
              }}
              className="min-h-[38px] px-4 rounded-full border border-white/[0.16] bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#FAFAFA] shrink-0 cursor-pointer"
            >
              {demoMode ? 'Exit Demo' : 'Explore Demo'}
            </button>
          </div>
        </section>

        {/* App & Data */}
        <section aria-labelledby="settings-data-heading" className="space-y-2">
          <h2 id="settings-data-heading" className="text-xs font-medium text-[#A1A1AA] px-1">
            App &amp; Data
          </h2>
          <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] divide-y divide-white/[0.08]">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExport()}
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                <Download className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                Export Wardrobe
              </span>
              <ChevronRight className="h-4 w-4 text-[#52525B]" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportZip()}
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                <FileArchive className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                Export ZIP Package
              </span>
              <ChevronRight className="h-4 w-4 text-[#52525B]" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                <Upload className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                Smart Import (ZIP / JSON)
              </span>
              <ChevronRight className="h-4 w-4 text-[#52525B]" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmAction('clear_wear')}
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                <RotateCcw className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                Clear Wear History
              </span>
              <ChevronRight className="h-4 w-4 text-[#52525B]" strokeWidth={1.5} />
            </button>

            <div>
              <button
                type="button"
                onClick={() => {
                  setStorageDetailsOpen((v) => !v);
                  refreshStorageEstimate();
                }}
                aria-expanded={storageDetailsOpen}
                className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
              >
                <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                  <HardDrive className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                  Storage Usage
                </span>
                <span className="text-xs text-[#A1A1AA] font-mono">{storageEstimate}</span>
              </button>

              {storageDetailsOpen && (
                <div className="px-4 pb-4 pt-1 space-y-3 border-t border-white/[0.06] bg-white/[0.015]">
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-[#A1A1AA]">
                      <dt>
                        Wardrobe images ({storageBreakdown?.garmentCount ?? 0} item
                        {storageBreakdown?.garmentCount === 1 ? '' : 's'})
                      </dt>
                      <dd className="font-mono text-[#E7E5E4]">
                        {formatBytesCompact(storageBreakdown?.wardrobeImagesBytes ?? 0)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between text-[#A1A1AA]">
                      <dt>Model cache</dt>
                      <dd className="font-mono text-[#E7E5E4]">
                        {formatBytesCompact(storageBreakdown?.modelCacheBytes ?? 0)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between text-[#A1A1AA]">
                      <dt>App cache</dt>
                      <dd className="font-mono text-[#E7E5E4]">
                        {formatBytesCompact(storageBreakdown?.appCacheBytes ?? 0)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between text-[#A1A1AA]">
                      <dt>Other / local data</dt>
                      <dd className="font-mono text-[#E7E5E4]">
                        {formatBytesCompact(storageBreakdown?.otherLocalDataBytes ?? 0)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06] text-[#FAFAFA] font-medium">
                      <dt>Total used</dt>
                      <dd className="font-mono">
                        {formatBytesCompact(storageBreakdown?.totalUsedBytes ?? 0)}
                      </dd>
                    </div>
                  </dl>

                  <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
                    Cached background-removal AI model &amp; WASM assets (~50 MB) often account for
                    most storage usage. Browser storage limits vary by browser, OS, and available
                    device space.
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || (storageBreakdown?.modelCacheBytes ?? 0) === 0}
                      onClick={() => setConfirmAction('clear_model_cache')}
                      className="min-h-[34px] px-3 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-40 text-[11px] text-[#FAFAFA] cursor-pointer disabled:cursor-not-allowed"
                    >
                      Clear Model Cache
                    </button>
                    <button
                      type="button"
                      disabled={busy || (storageBreakdown?.appCacheBytes ?? 0) === 0}
                      onClick={() => void handleClearAppCache()}
                      className="min-h-[34px] px-3 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-40 text-[11px] text-[#FAFAFA] cursor-pointer disabled:cursor-not-allowed"
                    >
                      Clear App Cache
                    </button>
                    <button
                      type="button"
                      disabled={busy || (storageBreakdown?.garmentCount ?? 0) === 0}
                      onClick={() => void handleOptimizeWardrobe()}
                      className="min-h-[34px] px-3 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-40 text-[11px] text-[#FAFAFA] cursor-pointer disabled:cursor-not-allowed"
                    >
                      {(storageBreakdown?.optimizableCount ?? 0) > 0
                        ? `Optimize Wardrobe (${storageBreakdown?.optimizableCount})`
                        : 'Optimize Wardrobe'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleRequestPersistence()}
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                <Shield className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                Persistent Storage
              </span>
              <span className="text-xs text-[#A1A1AA] font-mono capitalize">
                {persistedStorage}
              </span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmAction('reset_all')}
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm text-[#A1A1AA]">
                <Trash2 className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                Reset All Local Data
              </span>
              <ChevronRight className="h-4 w-4 text-[#52525B]" strokeWidth={1.5} />
            </button>
          </div>
        </section>

        {/* PWA */}
        <section aria-labelledby="settings-pwa-heading" className="space-y-2">
          <h2 id="settings-pwa-heading" className="text-xs font-medium text-[#A1A1AA] px-1">
            PWA
          </h2>
          <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] divide-y divide-white/[0.08]">
            <button
              type="button"
              onClick={() => setInstallModalOpen(true)}
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                <Smartphone className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                Install My Wardrobe
              </span>
              <ChevronRight className="h-4 w-4 text-[#52525B]" strokeWidth={1.5} />
            </button>

            {updateAvailable && (
              <button
                type="button"
                onClick={applyServiceWorkerUpdate}
                className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
              >
                <span className="flex items-center gap-3 text-sm text-[#ECFDF5]">
                  <RotateCcw className="h-4 w-4 text-[#ECFDF5]" strokeWidth={1.5} />
                  Update Available — Apply &amp; Reload
                </span>
                <ChevronRight className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </section>

        {/* About */}
        <section aria-labelledby="settings-about-heading" className="space-y-2">
          <h2 id="settings-about-heading" className="text-xs font-medium text-[#A1A1AA] px-1">
            About
          </h2>
          <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] divide-y divide-white/[0.08]">
            <Link
              href="/?onboarding=1&step=welcome"
              className="w-full px-4 py-3.5 min-h-[52px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
            >
              <span className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                <Info className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                View Welcome &amp; Setup
              </span>
              <ChevronRight className="h-4 w-4 text-[#52525B]" strokeWidth={1.5} />
            </Link>

            <div className="px-4 py-4 space-y-2">
              <div className="flex items-center gap-2 text-sm text-[#FAFAFA]">
                <Shield className="h-4 w-4 text-[#A1A1AA]" strokeWidth={1.5} />
                <span>Local-First Privacy</span>
              </div>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                My Wardrobe stores your clothes and outfit plans directly in your browser. Optional
                garment tagging only sends a small photo when you explicitly confirm. Export backups
                periodically, as browser storage can be cleared by the OS.
              </p>
              <div className="pt-2 flex items-center justify-between">
                <BrandMark size="sm" showWordmark />
                <span className="font-utility text-[10px] text-[#52525B]">v1.0.0</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Confirmation Dialog for Destructive / Backup Replace Actions */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm action"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !busy && setConfirmAction(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-medium text-[#FAFAFA]">
              {confirmAction === 'clear_wear'
                ? 'Clear wear history?'
                : confirmAction === 'reset_all'
                  ? 'Reset all local data?'
                  : confirmAction === 'clear_model_cache'
                    ? 'Clear AI model cache?'
                    : confirmAction === 'restore_cloud'
                      ? 'Restore wardrobe from Google Cloud?'
                      : confirmAction.type === 'import_invalid'
                        ? 'Invalid import file'
                        : 'Import garments or backup'}
            </h2>
            {confirmAction === 'clear_wear' ||
            confirmAction === 'reset_all' ||
            confirmAction === 'clear_model_cache' ||
            confirmAction === 'restore_cloud' ? (
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                {confirmAction === 'clear_wear'
                  ? 'This resets garment wear counts and removes all logged wear dates while keeping your clothes.'
                  : confirmAction === 'reset_all'
                    ? 'This permanently deletes all saved garments, weekly plans, wear history, and settings from this browser.'
                    : confirmAction === 'clear_model_cache'
                      ? 'This frees ~50 MB of cached background-removal model files. Your clothes stay untouched, and the model re-downloads automatically if needed.'
                      : 'This replaces your current local garments, plans, and wear logs with the snapshot stored in your Google Sheets & Drive account.'}
              </p>
            ) : confirmAction.type === 'import_invalid' ? (
              <p className="text-xs text-[#A1A1AA] leading-relaxed">{confirmAction.message}</p>
            ) : (
              <div className="space-y-3 text-xs text-[#A1A1AA] leading-relaxed">
                <p>
                  <strong className="text-[#FAFAFA]">{confirmAction.fileName}</strong>:{' '}
                  {confirmAction.preview.candidates.length} garment
                  {confirmAction.preview.candidates.length === 1 ? '' : 's'} ready
                  {confirmAction.preview.duplicateCount > 0
                    ? ` (${confirmAction.preview.duplicateCount} duplicate detected)`
                    : ''}
                  {confirmAction.preview.wearEvents.length > 0
                    ? `, ${confirmAction.preview.wearEvents.length} wear log(s)`
                    : ''}
                  .
                </p>
                {confirmAction.preview.skippedErrors.length > 0 && (
                  <p className="text-[#E7E5E4]">
                    Skipped {confirmAction.preview.skippedErrors.length} invalid entry(ies):{' '}
                    {confirmAction.preview.skippedErrors[0]}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setImportMode('append')}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs text-left cursor-pointer ${
                      importMode === 'append'
                        ? 'border-[#FAFAFA] bg-white/[0.08] text-[#FAFAFA] font-medium'
                        : 'border-white/[0.12] text-[#A1A1AA]'
                    }`}
                  >
                    Append (skip duplicates)
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs text-left cursor-pointer ${
                      importMode === 'replace'
                        ? 'border-[#FAFAFA] bg-white/[0.08] text-[#FAFAFA] font-medium'
                        : 'border-white/[0.12] text-[#A1A1AA]'
                    }`}
                  >
                    Replace entire wardrobe
                  </button>
                </div>
                {importMode === 'replace' && (
                  <p className="text-[11px] text-[#E7E5E4] border border-white/[0.12] rounded-xl p-2.5 bg-white/[0.03]">
                    Warning: Replacing permanently deletes your current local wardrobe before importing.
                  </p>
                )}
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmAction(null)}
                className="flex-1 min-h-[44px] rounded-full border border-white/[0.14] text-sm text-[#E7E5E4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void executeConfirmedAction()}
                className="flex-1 min-h-[44px] rounded-full bg-[#FAFAFA] text-[#050505] text-sm font-medium cursor-pointer"
              >
                {busy ? 'Working...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Install Guidance Sheet */}
      {installModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install My Wardrobe"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setInstallModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-medium text-[#FAFAFA]">Install My Wardrobe</h2>
            {isStandalone ? (
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                My Wardrobe is already running in standalone app mode on this device.
              </p>
            ) : (
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                On iOS Safari, tap <strong className="text-[#FAFAFA]">Share</strong> then{' '}
                <strong className="text-[#FAFAFA]">Add to Home Screen</strong>. On Android Chrome or
                desktop Chromium, use <strong className="text-[#FAFAFA]">Install App</strong> from
                the browser bar or button below. Core navigation and your saved wardrobe work
                offline after initial setup; online vision tagging requires a connection.
              </p>
            )}
            <div className="flex items-center gap-2.5 pt-1">
              {hasInstallPrompt && !isStandalone && (
                <button
                  type="button"
                  onClick={() => void handleNativeInstall()}
                  className="flex-1 min-h-[44px] rounded-full bg-[#FAFAFA] text-[#050505] text-sm font-medium cursor-pointer"
                >
                  Install Now
                </button>
              )}
              <button
                type="button"
                onClick={() => setInstallModalOpen(false)}
                className={`min-h-[44px] rounded-full text-sm font-medium cursor-pointer ${
                  hasInstallPrompt && !isStandalone
                    ? 'flex-1 border border-white/[0.14] text-[#E7E5E4]'
                    : 'w-full bg-[#FAFAFA] text-[#050505]'
                }`}
              >
                {hasInstallPrompt && !isStandalone ? 'Close' : 'Got it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
