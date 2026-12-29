'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  DEMO_BOTTOMS,
  DEMO_GARMENTS,
  DEMO_TOPS,
  createDemoWeekPlan,
} from '@/lib/demo/demoData';
import { formatLocalDateKey, getCollegeWeekDates, getMondayOfWeek } from '@/lib/dates';
import { findBestCombo, generateWeek } from '@/lib/harmony/engine';
import {
  buildEmptyWeekPlan,
  clearWearHistory as repoClearWearHistory,
  DEFAULT_SETTINGS,
  getAllGarments,
  getSettings,
  getSyncMeta,
  getWearEvents,
  getWeekPlan,
  markWorn as repoMarkWorn,
  resetAll as repoResetAll,
  saveSettings as repoSaveSettings,
  saveWeekPlan as repoSaveWeekPlan,
  subscribeRepoChanges,
  undoWear as repoUndoWear,
  type MarkWornResult,
  type RepoChangeScope,
} from '@/lib/storage/wardrobeRepo';
import { defaultCloudAdapter } from '@/lib/cloud/googleClientAdapter';
import { forceRestoreFromCloud, syncWithCloud } from '@/lib/cloud/syncEngine';
import type { CloudSessionState } from '@/lib/cloud/types';
import type {
  AppSettings,
  DisplayGarment,
  Garment,
  WearEvent,
  WeekPlan,
} from '@/types/wardrobe';

const STORAGE_KEY_DEMO = 'my-wardrobe:demo-mode';
const STORE_EVENT = 'my-wardrobe:session-store-change';

function subscribeClientStore(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(STORE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(STORE_EVENT, callback);
  };
}

function readSessionFlag(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

function emitStoreChange() {
  window.dispatchEvent(new Event(STORE_EVENT));
}

interface DemoStudioState {
  selectedTopId: string | null;
  selectedBottomId: string | null;
  topLocked: boolean;
  bottomLocked: boolean;
}

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

interface WardrobeSessionContextValue {
  hydrated: boolean;
  repoReady: boolean;
  storageError: string | null;
  cloudSession: CloudSessionState;
  cloudSyncStatus: CloudSyncState;
  lastSyncedAt: number | null;
  cloudSyncError: string | null;
  triggerCloudSync: () => Promise<void>;
  restoreFromCloudWithConfirm: () => Promise<void>;
  signOutCloud: () => Promise<void>;
  refreshCloudSession: () => Promise<void>;
  onboardingComplete: boolean;
  allowVisionTagging: boolean;
  setAllowVisionTagging: (allow: boolean) => Promise<void>;
  completeOnboarding: () => Promise<void>;
  resetOnboardingView: () => Promise<void>;
  demoMode: boolean;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
  garments: DisplayGarment[];
  tops: DisplayGarment[];
  bottoms: DisplayGarment[];
  wearEvents: WearEvent[];
  selectedTopId: string | null;
  selectedBottomId: string | null;
  topLocked: boolean;
  bottomLocked: boolean;
  setSelectedTopId: (id: string | null) => void;
  setSelectedBottomId: (id: string | null) => void;
  toggleTopLock: () => void;
  toggleBottomLock: () => void;
  runBestCombo: () => { changed: boolean; reason?: 'both_locked' | 'empty' | 'no_alternative' };
  getWeekPlanForStart: (weekStart: string) => WeekPlan;
  ensureWeekLoaded: (weekStart: string) => Promise<void>;
  toggleDayLock: (weekStart: string, dateKey: string) => Promise<void>;
  assignDayOutfit: (
    weekStart: string,
    dateKey: string,
    topId: string | null,
    bottomId: string | null
  ) => Promise<void>;
  planWeek: (weekStart: string) => Promise<{ partial: boolean; reason?: string }>;
  markDateWorn: (params: {
    dateKey: string;
    topId: string;
    bottomId: string;
    weekStart?: string;
    replace?: boolean;
  }) => Promise<MarkWornResult>;
  undoWearForDate: (dateKeyOrEventId: string) => Promise<boolean>;
  clearWearHistory: () => Promise<void>;
  resetAllLocalData: () => Promise<void>;
  statusBanner: string | null;
  showStatusBanner: (msg: string) => void;
}

const WardrobeSessionContext = createContext<WardrobeSessionContextValue | null>(null);

const INITIAL_DEMO_STUDIO: DemoStudioState = {
  selectedTopId: DEMO_TOPS[0]?.id ?? null,
  selectedBottomId: DEMO_BOTTOMS[0]?.id ?? null,
  topLocked: false,
  bottomLocked: false,
};

export function WardrobeSessionProvider({ children }: { children: React.ReactNode }) {
  const hydrated = useSyncExternalStore(
    subscribeClientStore,
    () => true,
    () => false
  );
  const demoMode = useSyncExternalStore(
    subscribeClientStore,
    () => readSessionFlag(STORAGE_KEY_DEMO),
    () => false
  );

  // Real IndexedDB-backed state (strictly separate from Demo state)
  const [repoReady, setRepoReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [realGarments, setRealGarments] = useState<DisplayGarment[]>([]);
  const [realSettings, setRealSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [realWearEvents, setRealWearEvents] = useState<WearEvent[]>([]);
  const [realWeeks, setRealWeeks] = useState<Record<string, WeekPlan>>({});

  // Object URL lifecycle cache: garmentId -> { revision, blob, url, thumbBlob, thumbUrl }
  const objectUrlCacheRef = useRef<
    Map<
      string,
      {
        revision: string;
        blob: Blob;
        url: string;
        thumbRevision?: string;
        thumbBlob?: Blob;
        thumbUrl?: string;
      }
    >
  >(new Map());
  const displayGarmentCacheRef = useRef<Map<string, DisplayGarment>>(new Map());
  const realSettingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const localSettingsVersionRef = useRef(0);
  const pendingSettingsPatchRef = useRef<Partial<Omit<AppSettings, 'id'>>>({});
  const settingsFlushTimerRef = useRef<number | null>(null);
  const suppressNextSettingsReloadRef = useRef(0);

  // Cloud session & automatic sync state (Google Sheets + Private Drive)
  const [cloudSession, setCloudSession] = useState<CloudSessionState>({
    configured: false,
    authenticated: false,
    provider: 'google-workspace',
  });
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncState>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const cloudSyncDebounceRef = useRef<number | null>(null);
  const cloudApplyingLocalRef = useRef(false);
  const cloudAuthenticatedRef = useRef(false);

  // Isolated Demo state (never persisted into IndexedDB)
  const [demoStudio, setDemoStudio] = useState<DemoStudioState>(INITIAL_DEMO_STUDIO);
  const [demoWeeks, setDemoWeeks] = useState<Record<string, WeekPlan>>(() => {
    const initial = createDemoWeekPlan();
    return { [initial.weekStart]: initial };
  });
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const showStatusBanner = useCallback((msg: string) => {
    setStatusBanner(msg);
  }, []);

  useEffect(() => {
    if (!statusBanner) return;
    const id = window.setTimeout(() => setStatusBanner(null), 3400);
    return () => window.clearTimeout(id);
  }, [statusBanner]);

  const toDisplayGarments = useCallback((raw: Garment[]): DisplayGarment[] => {
    const cache = objectUrlCacheRef.current;
    const prevDisplay = displayGarmentCacheRef.current;
    const nextIds = new Set(raw.map((g) => g.id));

    // Revoke URLs for removed garments after a brief tick so active route transitions finish cleanly
    for (const [id, entry] of cache.entries()) {
      if (!nextIds.has(id)) {
        const staleUrl = entry.url;
        const staleThumbUrl = entry.thumbUrl;
        cache.delete(id);
        prevDisplay.delete(id);
        window.setTimeout(() => {
          URL.revokeObjectURL(staleUrl);
          if (staleThumbUrl) URL.revokeObjectURL(staleThumbUrl);
        }, 1000);
      }
    }

    return raw.map((g) => {
      const revision = `${g.createdAt}:${g.imageBlob.size}:${g.imageBlob.type}:${g.width}x${g.height}`;
      const thumbRevision = g.thumbBlob
        ? `${g.createdAt}:${g.thumbBlob.size}:${g.thumbBlob.type}`
        : undefined;
      const cached = cache.get(g.id);
      let url: string;
      let thumbUrl: string | undefined;

      if (cached && (cached.blob === g.imageBlob || cached.revision === revision)) {
        url = cached.url;
        cached.blob = g.imageBlob;
      } else {
        if (cached) {
          const oldUrl = cached.url;
          window.setTimeout(() => URL.revokeObjectURL(oldUrl), 1000);
        }
        url = URL.createObjectURL(g.imageBlob);
      }

      if (g.thumbBlob) {
        if (
          cached?.thumbUrl &&
          (cached.thumbBlob === g.thumbBlob || cached.thumbRevision === thumbRevision)
        ) {
          thumbUrl = cached.thumbUrl;
          cached.thumbBlob = g.thumbBlob;
        } else {
          if (cached?.thumbUrl) {
            const oldThumb = cached.thumbUrl;
            window.setTimeout(() => URL.revokeObjectURL(oldThumb), 1000);
          }
          thumbUrl = URL.createObjectURL(g.thumbBlob);
        }
      } else if (cached?.thumbUrl) {
        const oldThumb = cached.thumbUrl;
        window.setTimeout(() => URL.revokeObjectURL(oldThumb), 1000);
      }

      cache.set(g.id, {
        revision,
        blob: g.imageBlob,
        url,
        thumbRevision,
        thumbBlob: g.thumbBlob,
        thumbUrl,
      });

      const prev = prevDisplay.get(g.id);
      if (
        prev &&
        prev.imageUrl === url &&
        prev.thumbUrl === thumbUrl &&
        prev.updatedAt === g.updatedAt &&
        prev.wearCount === g.wearCount &&
        prev.lastWornAt === g.lastWornAt &&
        prev.category === g.category &&
        prev.name === g.name
      ) {
        return prev;
      }
      const { imageBlob: _omit, thumbBlob: _omitThumb, ...rest } = g;
      void _omit;
      void _omitThumb;
      const next: DisplayGarment = {
        ...rest,
        imageUrl: url,
        ...(thumbUrl ? { thumbUrl } : {}),
        isDemo: false,
      };
      prevDisplay.set(g.id, next);
      return next;
    });
  }, []);

  const loadFromRepo = useCallback(
    async (scopes?: ReadonlySet<RepoChangeScope>) => {
      if (typeof window === 'undefined') return;
      const loadAll = !scopes || scopes.has('all');
      const loadGarments = loadAll || scopes.has('garments');
      const loadSettings = loadAll || scopes.has('settings');
      const loadEvents = loadAll || scopes.has('wearEvents');
      const loadWeek = loadAll || scopes.has('weeks');

      // Ignore self-triggered settings echo from coalesced background persistence
      if (!loadAll && loadSettings && scopes.size === 1 && suppressNextSettingsReloadRef.current > 0) {
        suppressNextSettingsReloadRef.current -= 1;
        return;
      }

      const settingsVersionAtStart = localSettingsVersionRef.current;

      try {
        const currentMonday = getMondayOfWeek(new Date());
        const [rawGarments, settings, events, currentWeek] = await Promise.all([
          loadGarments ? getAllGarments() : Promise.resolve(null),
          loadSettings ? getSettings() : Promise.resolve(null),
          loadEvents ? getWearEvents() : Promise.resolve(null),
          loadWeek ? getWeekPlan(currentMonday) : Promise.resolve(null),
        ]);

        if (rawGarments) {
          setRealGarments(toDisplayGarments(rawGarments));
        }
        if (settings && localSettingsVersionRef.current === settingsVersionAtStart) {
          const merged = { ...settings, ...pendingSettingsPatchRef.current };
          realSettingsRef.current = merged;
          setRealSettings(merged);
        }
        if (events) {
          setRealWearEvents(events);
        }
        if (currentWeek) {
          setRealWeeks((prev) => ({ ...prev, [currentMonday]: currentWeek }));
        }
        setStorageError(null);
      } catch (err) {
        setStorageError(err instanceof Error ? err.message : 'Unable to access local storage.');
      } finally {
        setRepoReady(true);
      }
    },
    [toDisplayGarments]
  );

  const flushPendingSettings = useCallback(async () => {
    if (settingsFlushTimerRef.current !== null) {
      window.clearTimeout(settingsFlushTimerRef.current);
      settingsFlushTimerRef.current = null;
    }
    const patch = pendingSettingsPatchRef.current;
    const keys = Object.keys(patch);
    if (keys.length === 0) return;

    pendingSettingsPatchRef.current = {};
    suppressNextSettingsReloadRef.current += 1;
    try {
      await repoSaveSettings(patch);
    } catch {
      suppressNextSettingsReloadRef.current = Math.max(
        0,
        suppressNextSettingsReloadRef.current - 1
      );
      showStatusBanner('Could not persist selection locally.');
    }
  }, [showStatusBanner]);

  const enqueueSettingsPatch = useCallback(
    (patch: Partial<Omit<AppSettings, 'id'>>) => {
      localSettingsVersionRef.current += 1;
      pendingSettingsPatchRef.current = {
        ...pendingSettingsPatchRef.current,
        ...patch,
      };
      setRealSettings((prev) => {
        const next = { ...prev, ...patch };
        realSettingsRef.current = next;
        return next;
      });
      if (settingsFlushTimerRef.current !== null) {
        window.clearTimeout(settingsFlushTimerRef.current);
      }
      settingsFlushTimerRef.current = window.setTimeout(() => {
        void flushPendingSettings();
      }, 120);
    },
    [flushPendingSettings]
  );

  const triggerCloudSync = useCallback(async () => {
    if (!cloudAuthenticatedRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setCloudSyncStatus('offline');
      return;
    }

    setCloudSyncStatus('syncing');
    setCloudSyncError(null);
    cloudApplyingLocalRef.current = true;
    try {
      const res = await syncWithCloud(defaultCloudAdapter);
      if (res.status === 'restored') {
        setCloudSyncStatus('synced');
        if (res.syncedAt) setLastSyncedAt(res.syncedAt);
        showStatusBanner(
          `Restored ${res.restoredCount ?? 0} garment${res.restoredCount === 1 ? '' : 's'} from Google Cloud.`
        );
      } else if (res.status === 'synced') {
        setCloudSyncStatus('synced');
        if (res.syncedAt) setLastSyncedAt(res.syncedAt);
      } else if (res.status === 'offline') {
        setCloudSyncStatus('offline');
      } else if (res.status === 'unauthenticated') {
        cloudAuthenticatedRef.current = false;
        setCloudSession((prev) => ({ ...prev, authenticated: false, user: undefined }));
        setCloudSyncStatus('idle');
      } else {
        setCloudSyncStatus('error');
        setCloudSyncError(res.message ?? 'Cloud sync failed.');
      }
    } catch (err) {
      setCloudSyncStatus('error');
      setCloudSyncError(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      window.setTimeout(() => {
        cloudApplyingLocalRef.current = false;
      }, 100);
    }
  }, [showStatusBanner]);

  const scheduleAutoCloudSync = useCallback(() => {
    if (!cloudAuthenticatedRef.current || cloudApplyingLocalRef.current) return;
    if (cloudSyncDebounceRef.current !== null) {
      window.clearTimeout(cloudSyncDebounceRef.current);
    }
    cloudSyncDebounceRef.current = window.setTimeout(() => {
      cloudSyncDebounceRef.current = null;
      void triggerCloudSync();
    }, 1500);
  }, [triggerCloudSync]);

  const refreshCloudSession = useCallback(async () => {
    try {
      const [session, meta] = await Promise.all([
        defaultCloudAdapter.getSession(),
        getSyncMeta().catch(() => null),
      ]);
      cloudAuthenticatedRef.current = Boolean(session.configured && session.authenticated);
      setCloudSession(session);
      if (meta?.lastSyncedAt) setLastSyncedAt(meta.lastSyncedAt);
      if (meta?.lastError) setCloudSyncError(meta.lastError);
      if (cloudAuthenticatedRef.current) {
        void triggerCloudSync();
      }
    } catch {
      // Offline or session endpoint unreachable; local-first IDB continues cleanly
    }
  }, [triggerCloudSync]);

  const restoreFromCloudWithConfirm = useCallback(async () => {
    if (!cloudAuthenticatedRef.current) return;
    setCloudSyncStatus('syncing');
    setCloudSyncError(null);
    cloudApplyingLocalRef.current = true;
    try {
      const res = await forceRestoreFromCloud(defaultCloudAdapter);
      if (res.status === 'restored' || res.status === 'synced') {
        setCloudSyncStatus('synced');
        if (res.syncedAt) setLastSyncedAt(res.syncedAt);
        showStatusBanner(
          `Restored ${res.restoredCount ?? 0} garment${res.restoredCount === 1 ? '' : 's'} from Google Cloud.`
        );
      } else {
        setCloudSyncStatus('error');
        setCloudSyncError(res.message ?? 'Cloud restore failed.');
        showStatusBanner(res.message ?? 'Cloud restore failed.');
      }
    } finally {
      window.setTimeout(() => {
        cloudApplyingLocalRef.current = false;
      }, 100);
    }
  }, [showStatusBanner]);

  const signOutCloud = useCallback(async () => {
    await defaultCloudAdapter.signOut();
    cloudAuthenticatedRef.current = false;
    setCloudSession((prev) => ({ ...prev, authenticated: false, user: undefined }));
    setCloudSyncStatus('idle');
    setCloudSyncError(null);
    showStatusBanner('Signed out of Google Cloud Sync. Local wardrobe preserved.');
  }, [showStatusBanner]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadFromRepo();
      void refreshCloudSession();
    }, 0);
    const unsub = subscribeRepoChanges((scopes) => {
      void loadFromRepo(scopes);
      if (!cloudApplyingLocalRef.current) {
        scheduleAutoCloudSync();
      }
    });
    const onHiddenFlush = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSettings();
      }
    };
    const onPageHideFlush = () => {
      void flushPendingSettings();
    };
    const onOnlineSync = () => {
      if (cloudAuthenticatedRef.current) {
        void triggerCloudSync();
      }
    };
    document.addEventListener('visibilitychange', onHiddenFlush);
    window.addEventListener('pagehide', onPageHideFlush);
    window.addEventListener('online', onOnlineSync);

    const cache = objectUrlCacheRef.current;
    const displayCache = displayGarmentCacheRef.current;
    return () => {
      window.clearTimeout(timer);
      if (settingsFlushTimerRef.current !== null) {
        window.clearTimeout(settingsFlushTimerRef.current);
      }
      if (cloudSyncDebounceRef.current !== null) {
        window.clearTimeout(cloudSyncDebounceRef.current);
      }
      document.removeEventListener('visibilitychange', onHiddenFlush);
      window.removeEventListener('pagehide', onPageHideFlush);
      window.removeEventListener('online', onOnlineSync);
      unsub();
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
        if (entry.thumbUrl) URL.revokeObjectURL(entry.thumbUrl);
      }
      cache.clear();
      displayCache.clear();
    };
  }, [
    flushPendingSettings,
    loadFromRepo,
    refreshCloudSession,
    scheduleAutoCloudSync,
    triggerCloudSync,
  ]);

  const completeOnboarding = useCallback(async () => {
    try {
      await repoSaveSettings({ onboardingComplete: true });
    } catch (err) {
      setRealSettings((prev) => ({ ...prev, onboardingComplete: true }));
      showStatusBanner(
        err instanceof Error ? err.message : 'Could not persist onboarding setting locally.'
      );
    }
  }, [showStatusBanner]);

  const resetOnboardingView = useCallback(async () => {
    try {
      await repoSaveSettings({ onboardingComplete: false });
    } catch (err) {
      setRealSettings((prev) => ({ ...prev, onboardingComplete: false }));
      showStatusBanner(
        err instanceof Error ? err.message : 'Could not update onboarding setting locally.'
      );
    }
  }, [showStatusBanner]);

  const setAllowVisionTagging = useCallback(
    async (allow: boolean) => {
      try {
        await repoSaveSettings({ allowVisionTagging: allow });
      } catch (err) {
        showStatusBanner(
          err instanceof Error ? err.message : 'Could not save preference locally.'
        );
      }
    },
    [showStatusBanner]
  );

  const enterDemoMode = useCallback(() => {
    setDemoStudio(INITIAL_DEMO_STUDIO);
    try {
      window.sessionStorage.setItem(STORAGE_KEY_DEMO, 'true');
      emitStoreChange();
    } catch {
      showStatusBanner('Demo session flag could not be stored.');
    }
    void repoSaveSettings({ onboardingComplete: true }).catch(() => {
      // Non-fatal while entering Demo Mode
    });
  }, [showStatusBanner]);

  const exitDemoMode = useCallback(() => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY_DEMO);
      emitStoreChange();
    } catch {
      // Ignore
    }
  }, []);

  const garments = useMemo<DisplayGarment[]>(
    () => (demoMode ? (DEMO_GARMENTS as DisplayGarment[]) : realGarments),
    [demoMode, realGarments]
  );
  const tops = useMemo<DisplayGarment[]>(
    () => (demoMode ? (DEMO_TOPS as DisplayGarment[]) : realGarments.filter((g) => g.category === 'top')),
    [demoMode, realGarments]
  );
  const bottoms = useMemo<DisplayGarment[]>(
    () =>
      demoMode ? (DEMO_BOTTOMS as DisplayGarment[]) : realGarments.filter((g) => g.category === 'bottom'),
    [demoMode, realGarments]
  );

  // Reconcile selected IDs & locks automatically if inventory changed
  const selectedTopId = useMemo(() => {
    if (demoMode) return demoStudio.selectedTopId;
    if (tops.length === 0) return null;
    if (realSettings.selectedTopId && tops.some((t) => t.id === realSettings.selectedTopId)) {
      return realSettings.selectedTopId;
    }
    return tops[0]?.id ?? null;
  }, [demoMode, demoStudio.selectedTopId, realSettings.selectedTopId, tops]);

  const selectedBottomId = useMemo(() => {
    if (demoMode) return demoStudio.selectedBottomId;
    if (bottoms.length === 0) return null;
    if (
      realSettings.selectedBottomId &&
      bottoms.some((b) => b.id === realSettings.selectedBottomId)
    ) {
      return realSettings.selectedBottomId;
    }
    return bottoms[0]?.id ?? null;
  }, [bottoms, demoMode, demoStudio.selectedBottomId, realSettings.selectedBottomId]);

  const topLocked = demoMode
    ? demoStudio.topLocked
    : Boolean(realSettings.topLocked && selectedTopId);
  const bottomLocked = demoMode
    ? demoStudio.bottomLocked
    : Boolean(realSettings.bottomLocked && selectedBottomId);

  const setSelectedTopId = useCallback(
    (id: string | null) => {
      if (demoMode) {
        setDemoStudio((prev) => ({ ...prev, selectedTopId: id }));
        return;
      }
      enqueueSettingsPatch({ selectedTopId: id });
    },
    [demoMode, enqueueSettingsPatch]
  );

  const setSelectedBottomId = useCallback(
    (id: string | null) => {
      if (demoMode) {
        setDemoStudio((prev) => ({ ...prev, selectedBottomId: id }));
        return;
      }
      enqueueSettingsPatch({ selectedBottomId: id });
    },
    [demoMode, enqueueSettingsPatch]
  );

  const toggleTopLock = useCallback(() => {
    if (demoMode) {
      setDemoStudio((prev) => ({ ...prev, topLocked: !prev.topLocked }));
      return;
    }
    const nextLocked = !realSettingsRef.current.topLocked;
    enqueueSettingsPatch({ topLocked: nextLocked });
  }, [demoMode, enqueueSettingsPatch]);

  const toggleBottomLock = useCallback(() => {
    if (demoMode) {
      setDemoStudio((prev) => ({ ...prev, bottomLocked: !prev.bottomLocked }));
      return;
    }
    const nextLocked = !realSettingsRef.current.bottomLocked;
    enqueueSettingsPatch({ bottomLocked: nextLocked });
  }, [demoMode, enqueueSettingsPatch]);

  const runBestCombo = useCallback((): {
    changed: boolean;
    reason?: 'both_locked' | 'empty' | 'no_alternative';
  } => {
    if (tops.length === 0 || bottoms.length === 0) {
      return { changed: false, reason: 'empty' };
    }
    if (topLocked && bottomLocked) {
      showStatusBanner('Both decks are locked — unlock one to switch.');
      return { changed: false, reason: 'both_locked' };
    }

    const activeHistory = demoMode ? [] : realWearEvents;
    const next = findBestCombo(
      tops,
      bottoms,
      { topLocked, bottomLocked },
      activeHistory,
      { topId: selectedTopId, bottomId: selectedBottomId }
    );

    if (!next) {
      showStatusBanner('No eligible outfit combination available.');
      return { changed: false, reason: 'no_alternative' };
    }

    const changed = next.topId !== selectedTopId || next.bottomId !== selectedBottomId;
    if (!changed) {
      showStatusBanner('Only one valid combination matches current selection.');
      return { changed: false, reason: 'no_alternative' };
    }

    if (demoMode) {
      setDemoStudio((prev) => ({
        ...prev,
        selectedTopId: prev.topLocked ? prev.selectedTopId : next.topId,
        selectedBottomId: prev.bottomLocked ? prev.selectedBottomId : next.bottomId,
      }));
    } else {
      const patch = {
        selectedTopId: topLocked ? selectedTopId : next.topId,
        selectedBottomId: bottomLocked ? selectedBottomId : next.bottomId,
      };
      enqueueSettingsPatch(patch);
    }

    return { changed: true };
  }, [
    bottomLocked,
    bottoms,
    demoMode,
    enqueueSettingsPatch,
    realWearEvents,
    selectedBottomId,
    selectedTopId,
    showStatusBanner,
    topLocked,
    tops,
  ]);

  const ensureWeekLoaded = useCallback(
    async (weekStart: string) => {
      if (demoMode) return;
      const plan = await getWeekPlan(weekStart);
      setRealWeeks((prev) => ({ ...prev, [weekStart]: plan }));
    },
    [demoMode]
  );

  const getWeekPlanForStart = useCallback(
    (weekStart: string): WeekPlan => {
      if (demoMode) {
        const existing = demoWeeks[weekStart];
        if (existing) return existing;
        const dates = getCollegeWeekDates(weekStart);
        return {
          weekStart,
          days: dates.map((d) => ({
            dateKey: d.dateKey,
            day: d.day,
            topId: null,
            bottomId: null,
            locked: false,
            worn: false,
          })),
          updatedAt: 0,
        };
      }
      return realWeeks[weekStart] ?? buildEmptyWeekPlan(weekStart);
    },
    [demoMode, demoWeeks, realWeeks]
  );

  const toggleDayLock = useCallback(
    async (weekStart: string, dateKey: string) => {
      const base = getWeekPlanForStart(weekStart);
      const nextPlan: WeekPlan = {
        ...base,
        updatedAt: Date.now(),
        days: base.days.map((day) =>
          day.dateKey === dateKey ? { ...day, locked: !day.locked } : day
        ),
      };

      if (demoMode) {
        setDemoWeeks((prev) => ({ ...prev, [weekStart]: nextPlan }));
        return;
      }

      const saved = await repoSaveWeekPlan(nextPlan);
      setRealWeeks((prev) => ({ ...prev, [weekStart]: saved }));
    },
    [demoMode, getWeekPlanForStart]
  );

  const assignDayOutfit = useCallback(
    async (
      weekStart: string,
      dateKey: string,
      topId: string | null,
      bottomId: string | null
    ) => {
      const base = getWeekPlanForStart(weekStart);
      const nextPlan: WeekPlan = {
        ...base,
        updatedAt: Date.now(),
        days: base.days.map((day) =>
          day.dateKey === dateKey ? { ...day, topId, bottomId } : day
        ),
      };

      if (demoMode) {
        setDemoWeeks((prev) => ({ ...prev, [weekStart]: nextPlan }));
        return;
      }

      const saved = await repoSaveWeekPlan(nextPlan);
      setRealWeeks((prev) => ({ ...prev, [weekStart]: saved }));
    },
    [demoMode, getWeekPlanForStart]
  );

  const planWeek = useCallback(
    async (weekStart: string): Promise<{ partial: boolean; reason?: string }> => {
      if (tops.length === 0 || bottoms.length === 0) {
        return { partial: true, reason: 'Add at least one top and one bottom first.' };
      }

      const base = demoMode ? getWeekPlanForStart(weekStart) : await getWeekPlan(weekStart);
      const planned = generateWeek(
        base,
        garments,
        demoMode ? [] : realWearEvents,
        new Date()
      );

      if (demoMode) {
        setDemoWeeks((prev) => ({ ...prev, [weekStart]: planned }));
        showStatusBanner('Demo week updated (unlocked future days only).');
        return { partial: tops.length * bottoms.length < 3 };
      }

      const saved = await repoSaveWeekPlan(planned);
      setRealWeeks((prev) => ({ ...prev, [weekStart]: saved }));

      const todayKey = formatLocalDateKey(new Date());
      const hasEligibleDays = saved.days.some(
        (d) => !d.locked && !d.worn && d.dateKey >= todayKey
      );
      if (!hasEligibleDays) {
        showStatusBanner('No unlocked upcoming days to update in this week.');
      } else if (tops.length * bottoms.length < 3) {
        showStatusBanner('Week planned with repeats due to compact wardrobe.');
      } else {
        showStatusBanner('Weekly outfits planned.');
      }

      return { partial: tops.length * bottoms.length < 3 };
    },
    [bottoms.length, demoMode, garments, getWeekPlanForStart, realWearEvents, showStatusBanner, tops.length]
  );

  const markDateWorn = useCallback(
    async (params: {
      dateKey: string;
      topId: string;
      bottomId: string;
      weekStart?: string;
      replace?: boolean;
    }): Promise<MarkWornResult> => {
      if (demoMode) {
        const weekStart = params.weekStart ?? getMondayOfWeek(new Date());
        const base = getWeekPlanForStart(weekStart);
        const nextPlan: WeekPlan = {
          ...base,
          updatedAt: Date.now(),
          days: base.days.map((d) =>
            d.dateKey === params.dateKey
              ? { ...d, topId: params.topId, bottomId: params.bottomId, worn: true }
              : d
          ),
        };
        setDemoWeeks((prev) => ({ ...prev, [weekStart]: nextPlan }));
        return {
          status: 'recorded',
          event: {
            id: `demo-wear-${params.dateKey}`,
            dateKey: params.dateKey,
            wornAt: Date.now(),
            topId: params.topId,
            bottomId: params.bottomId,
            topName: tops.find((t) => t.id === params.topId)?.name ?? 'Demo Top',
            bottomName: bottoms.find((b) => b.id === params.bottomId)?.name ?? 'Demo Bottom',
            weekStart,
          },
        };
      }

      const res = await repoMarkWorn(params);
      if (params.weekStart) {
        await ensureWeekLoaded(params.weekStart);
      }
      return res;
    },
    [bottoms, demoMode, ensureWeekLoaded, getWeekPlanForStart, tops]
  );

  const undoWearForDate = useCallback(
    async (dateKeyOrEventId: string): Promise<boolean> => {
      if (demoMode) {
        setDemoWeeks((prev) => {
          const next = { ...prev };
          for (const [k, week] of Object.entries(next)) {
            next[k] = {
              ...week,
              days: week.days.map((d) =>
                d.dateKey === dateKeyOrEventId ? { ...d, worn: false } : d
              ),
            };
          }
          return next;
        });
        return true;
      }
      return await repoUndoWear(dateKeyOrEventId);
    },
    [demoMode]
  );

  const clearWearHistory = useCallback(async () => {
    await repoClearWearHistory();
    setRealWeeks({});
  }, []);

  const resetAllLocalData = useCallback(async () => {
    await repoResetAll();
    setRealWeeks({});
  }, []);

  const value = useMemo<WardrobeSessionContextValue>(
    () => ({
      hydrated,
      repoReady,
      storageError,
      cloudSession,
      cloudSyncStatus,
      lastSyncedAt,
      cloudSyncError,
      triggerCloudSync,
      restoreFromCloudWithConfirm,
      signOutCloud,
      refreshCloudSession,
      onboardingComplete: realSettings.onboardingComplete,
      allowVisionTagging: realSettings.allowVisionTagging,
      setAllowVisionTagging,
      completeOnboarding,
      resetOnboardingView,
      demoMode,
      enterDemoMode,
      exitDemoMode,
      garments,
      tops,
      bottoms,
      wearEvents: demoMode ? [] : realWearEvents,
      selectedTopId,
      selectedBottomId,
      topLocked,
      bottomLocked,
      setSelectedTopId,
      setSelectedBottomId,
      toggleTopLock,
      toggleBottomLock,
      runBestCombo,
      getWeekPlanForStart,
      ensureWeekLoaded,
      toggleDayLock,
      assignDayOutfit,
      planWeek,
      markDateWorn,
      undoWearForDate,
      clearWearHistory,
      resetAllLocalData,
      statusBanner,
      showStatusBanner,
    }),
    [
      hydrated,
      repoReady,
      storageError,
      cloudSession,
      cloudSyncStatus,
      lastSyncedAt,
      cloudSyncError,
      triggerCloudSync,
      restoreFromCloudWithConfirm,
      signOutCloud,
      refreshCloudSession,
      realSettings.onboardingComplete,
      realSettings.allowVisionTagging,
      setAllowVisionTagging,
      completeOnboarding,
      resetOnboardingView,
      demoMode,
      enterDemoMode,
      exitDemoMode,
      garments,
      tops,
      bottoms,
      realWearEvents,
      selectedTopId,
      selectedBottomId,
      topLocked,
      bottomLocked,
      setSelectedTopId,
      setSelectedBottomId,
      toggleTopLock,
      toggleBottomLock,
      runBestCombo,
      getWeekPlanForStart,
      ensureWeekLoaded,
      toggleDayLock,
      assignDayOutfit,
      planWeek,
      markDateWorn,
      undoWearForDate,
      clearWearHistory,
      resetAllLocalData,
      statusBanner,
      showStatusBanner,
    ]
  );

  return (
    <WardrobeSessionContext.Provider value={value}>{children}</WardrobeSessionContext.Provider>
  );
}

export function useWardrobeSession(): WardrobeSessionContextValue {
  const ctx = useContext(WardrobeSessionContext);
  if (!ctx) {
    throw new Error('useWardrobeSession must be used inside WardrobeSessionProvider');
  }
  return ctx;
}
