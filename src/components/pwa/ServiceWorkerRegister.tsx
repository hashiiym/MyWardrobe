'use client';

import { useEffect } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    __myWardrobeInstallPrompt?: BeforeInstallPromptEvent | null;
    __myWardrobeWaitingSW?: ServiceWorker | null;
  }
}

export function applyServiceWorkerUpdate(): void {
  if (typeof window === 'undefined') return;
  const waiting = window.__myWardrobeWaitingSW;
  if (!waiting) return;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__myWardrobeInstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new Event('my-wardrobe:install-available'));
    };

    const onAppInstalled = () => {
      window.__myWardrobeInstallPrompt = null;
      window.dispatchEvent(new Event('my-wardrobe:install-available'));
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    let refreshing = false;
    let hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      // Do not reload on initial first-visit SW claim; only reload when upgrading an active SW.
      if (!hadController) {
        hadController = true;
        return;
      }
      if (refreshing) return;
      refreshing = true;
      window.__myWardrobeWaitingSW = null;
      window.dispatchEvent(new Event('my-wardrobe:sw-update-available'));
      window.location.reload();
    };

    if (process.env.NODE_ENV === 'production') {
      const buildId = process.env.NEXT_PUBLIC_APP_BUILD_ID || 'mw-v2';
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      navigator.serviceWorker
        .register(`/sw.js?v=${encodeURIComponent(buildId)}`, { scope: '/' })
        .then((reg) => {
          const notifyWaiting = (worker: ServiceWorker | null) => {
            if (!worker) return;
            window.__myWardrobeWaitingSW = worker;
            window.dispatchEvent(new Event('my-wardrobe:sw-update-available'));
          };

          if (reg.waiting && navigator.serviceWorker.controller) {
            notifyWaiting(reg.waiting);
          }

          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                notifyWaiting(installing);
              }
            });
          });
        })
        .catch(() => {
          // Non-fatal in environments restricting SW registration
        });
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  return null;
}
