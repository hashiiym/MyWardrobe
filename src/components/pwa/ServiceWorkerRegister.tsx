'use client';

import { useEffect } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    __myWardrobeInstallPrompt?: BeforeInstallPromptEvent | null;
  }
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

    if (process.env.NODE_ENV === 'production') {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => {
          // Non-fatal in environments restricting SW registration
        });
    } else {
      // Avoid stale production service workers interfering with dev HMR
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  return null;
}
