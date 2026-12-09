'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Calendar, Home, LayoutGrid, User, X } from 'lucide-react';
import { BrandMark } from '@/components/brand/BrandMark';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';

interface AppShellProps {
  children: React.ReactNode;
  maxWidth?: 'studio' | 'wide';
  hideChrome?: boolean;
}

const NAV_ITEMS = [
  { href: '/studio', label: 'Studio', icon: Home },
  { href: '/wardrobe', label: 'Wardrobe', icon: LayoutGrid },
  { href: '/plan', label: 'Plan', icon: Calendar },
  { href: '/settings', label: 'Settings', icon: User },
] as const;

function isRouteActive(pathname: string, href: string): boolean {
  if (href === '/studio') return pathname === '/studio';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children, maxWidth = 'wide', hideChrome = false }: AppShellProps) {
  const pathname = usePathname();
  const { demoMode, exitDemoMode, statusBanner } = useWardrobeSession();

  const stageWidthClass = maxWidth === 'studio' ? 'max-w-[580px]' : 'max-w-[1040px]';

  if (hideChrome) {
    return (
      <div className="min-h-dvh bg-[#050505] text-[#FAFAFA] relative">
        {children}
        {statusBanner && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full glass-surface text-xs text-[#FAFAFA] shadow-none whitespace-nowrap"
          >
            {statusBanner}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#050505] text-[#FAFAFA] flex flex-col">
      {/* Top Header: unified mobile brand bar + compact desktop navigation */}
      <header className="sticky top-0 z-30 pt-safe bg-[#09090B]/75 backdrop-blur-xl border-b border-white/[0.1] shadow-[inset_0_-1px_0_rgba(255,255,255,0.04)]">
        <div
          className={`mx-auto w-full ${
            maxWidth === 'studio' ? 'max-w-[1040px]' : 'max-w-[1040px]'
          } px-5 md:px-8 h-14 flex items-center justify-between gap-3`}
        >
          <Link
            href="/studio"
            className="inline-flex items-center min-h-[44px] rounded-lg focus-visible:outline-none"
            aria-label="My Wardrobe home"
          >
            <BrandMark size="sm" showWordmark />
          </Link>

          {/* Desktop/Tablet compact top navigation (hidden on mobile; no duplicate tabs) */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map(({ href, label }) => {
              const active = isRouteActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`px-3.5 py-2 rounded-full text-sm transition-all min-h-[40px] inline-flex items-center ${
                    active
                      ? 'bg-white/[0.11] text-[#FAFAFA] border border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                      : 'text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>

          {/* Right side: Demo mode indicator if active */}
          <div className="flex items-center gap-2">
            {demoMode && (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.05] pl-2.5 pr-1.5 py-1">
                <span className="font-utility text-[10px] text-[#E7E5E4]">Demo</span>
                <button
                  type="button"
                  onClick={exitDemoMode}
                  className="inline-flex items-center justify-center h-6 w-6 rounded-full hover:bg-white/[0.1] text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
                  aria-label="Exit Demo Mode"
                  title="Exit Demo Mode"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Stage */}
      <main
        className={`flex-1 w-full mx-auto ${stageWidthClass} px-5 md:px-8 pt-4 pb-24 md:pb-10`}
      >
        {children}
      </main>

      {/* Mobile Bottom Navigation (4 tabs only, hidden at md+ where top nav takes over) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 glass-nav-bar border-t border-white/[0.12] pb-safe"
      >
        <div className="grid grid-cols-4 h-16 max-w-md mx-auto px-2">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isRouteActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] rounded-xl transition-colors ${
                  active ? 'text-[#FAFAFA]' : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center px-3.5 py-1 rounded-full border transition-all ${
                    active
                      ? 'bg-white/[0.11] border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                      : 'bg-transparent border-transparent'
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.5} />
                </span>
                <span className="text-[11px] leading-none tracking-tight">{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Polite status toast */}
      {statusBanner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full glass-surface text-xs text-[#FAFAFA] whitespace-nowrap"
        >
          {statusBanner}
        </div>
      )}
    </div>
  );
}
