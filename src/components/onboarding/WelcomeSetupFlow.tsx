'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Camera, ChevronLeft, ChevronRight, Image as ImageIcon, Layers } from 'lucide-react';
import { BrandMark } from '@/components/brand/BrandMark';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';

export function WelcomeSetupFlow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hydrated, repoReady, onboardingComplete, completeOnboarding, enterDemoMode } =
    useWardrobeSession();
  const [localStep, setLocalStep] = useState<'welcome' | 'setup' | null>(null);

  const forceOnboarding = searchParams.get('onboarding') === '1';
  const paramStep = searchParams.get('step');
  const step: 'welcome' | 'setup' =
    localStep ?? (paramStep === 'setup' ? 'setup' : 'welcome');

  useEffect(() => {
    if (hydrated && repoReady && onboardingComplete && !forceOnboarding) {
      router.replace('/studio');
    }
  }, [forceOnboarding, hydrated, onboardingComplete, repoReady, router]);

  const handleSkipToStudio = () => {
    void completeOnboarding();
    router.push('/studio');
  };

  const handleExploreDemo = () => {
    enterDemoMode();
    router.push('/studio');
  };

  if (hydrated && repoReady && onboardingComplete && !forceOnboarding) {
    return (
      <div className="min-h-dvh bg-[#050505] flex items-center justify-center">
        <BrandMark size="md" showWordmark={false} />
      </div>
    );
  }

  if (step === 'setup') {
    return (
      <div className="min-h-dvh bg-[#050505] text-[#FAFAFA] relative overflow-hidden flex flex-col justify-between">
        {/* Desktop subtle architectural backdrop */}
        <div
          aria-hidden="true"
          className="hidden md:block pointer-events-none fixed inset-0 opacity-25 bg-cover bg-center"
          style={{ backgroundImage: "url('/assets/backgrounds/architecture-hero.svg')" }}
        />

        <div className="relative z-10 w-full max-w-[560px] mx-auto px-5 pt-6 pb-8 flex flex-col flex-1">
          {/* Top Bar */}
          <div className="flex items-center justify-between mb-8">
            <button
              type="button"
              onClick={() => setLocalStep('welcome')}
              className="inline-flex items-center justify-center h-11 w-11 -ml-2 rounded-full text-[#FAFAFA] hover:bg-white/[0.06] transition-colors"
              aria-label="Back to welcome"
            >
              <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={handleSkipToStudio}
              className="min-h-[44px] px-3 text-sm text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              Skip
            </button>
          </div>

          {/* Editorial Headline */}
          <div className="mb-8">
            <h1 className="font-editorial text-[32px] sm:text-[38px] leading-[1.1] font-semibold text-[#FAFAFA]">
              Let&apos;s set up
              <br />
              your wardrobe
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-[#A1A1AA] max-w-[36ch]">
              Add your existing clothes to build your personal outfit studio.
            </p>
          </div>

          {/* Primary Action Cards */}
          <div className="space-y-3.5">
            <Link
              href="/wardrobe/add?mode=camera"
              onClick={() => void completeOnboarding()}
              className="glass-surface-interactive rounded-[18px] px-5 py-4 flex items-center justify-between gap-4 min-h-[76px]"
            >
              <div className="flex items-center gap-4">
                <span className="h-10 w-10 rounded-xl bg-white/[0.05] border border-white/[0.1] flex items-center justify-center shrink-0">
                  <Camera className="h-5 w-5 text-[#FAFAFA]" strokeWidth={1.5} />
                </span>
                <div>
                  <div className="text-[16px] font-medium text-[#FAFAFA]">Scan with Camera</div>
                  <div className="text-xs text-[#A1A1AA] mt-0.5">
                    Capture and digitize your clothes
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
            </Link>

            <Link
              href="/wardrobe/add?mode=upload"
              onClick={() => void completeOnboarding()}
              className="glass-surface-interactive rounded-[18px] px-5 py-4 flex items-center justify-between gap-4 min-h-[76px]"
            >
              <div className="flex items-center gap-4">
                <span className="h-10 w-10 rounded-xl bg-white/[0.05] border border-white/[0.1] flex items-center justify-center shrink-0">
                  <ImageIcon className="h-5 w-5 text-[#FAFAFA]" strokeWidth={1.5} />
                </span>
                <div>
                  <div className="text-[16px] font-medium text-[#FAFAFA]">Upload from Gallery</div>
                  <div className="text-xs text-[#A1A1AA] mt-0.5">
                    Pick photos from your device
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
            </Link>
          </div>

          {/* Isolated Demo Option */}
          <div className="mt-6 pt-5 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleExploreDemo}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[#E7E5E4] transition-colors"
            >
              <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
              Explore Demo Wardrobe
            </button>
            <button
              type="button"
              onClick={handleSkipToStudio}
              className="min-h-[44px] px-2 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              Start with empty wardrobe
            </button>
          </div>
        </div>

        {/* Lower monochrome fabric photography */}
        <div className="relative w-full h-40 sm:h-52 mt-auto pointer-events-none select-none overflow-hidden">
          <img
            src="/assets/backgrounds/fabric-onboarding-1080x1920.png"
            alt=""
            className="w-full h-full object-cover object-bottom opacity-60 grayscale"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-[#050505] via-[#050505]/45 to-transparent"
          />
        </div>
      </div>
    );
  }

  // Welcome Screen (matches reference panel 2 + desktop editorial composition)
  return (
    <div className="min-h-dvh bg-[#050505] text-[#FAFAFA] relative overflow-hidden flex flex-col">
      {/* Background fabric photography & desktop architectural contrast */}
      <div className="absolute inset-0 pointer-events-none select-none">
        <img
          src="/assets/backgrounds/architecture-hero.svg"
          alt=""
          className="hidden md:block absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <img
          src="/assets/backgrounds/fabric-onboarding-1080x1920.png"
          alt="Monochrome tailored shirt fabric detail"
          className="w-full h-full md:w-[55%] md:ml-auto object-cover object-center opacity-85"
        />
        {/* Editorial dark gradient overlays */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#050505] via-[#050505]/55 to-[#050505]/20"
        />
        <div
          aria-hidden="true"
          className="hidden md:block absolute inset-0 bg-gradient-to-r from-[#050505] via-[#050505]/75 to-transparent"
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 flex-1 w-full max-w-[1040px] mx-auto px-6 md:px-10 pb-10 pt-10 flex flex-col justify-end md:justify-center">
        <div className="max-w-[440px]">
          <div className="mb-5">
            <BrandMark size="md" showWordmark lockupStyle="lockup" />
          </div>

          <h1 className="font-editorial text-[34px] sm:text-[42px] md:text-[52px] leading-[1.06] font-semibold text-[#FAFAFA]">
            Outfit planning
            <br />
            for college —
            <br />
            made simple.
          </h1>

          <p className="mt-4 text-sm sm:text-[15px] text-[#A1A1AA] leading-relaxed hidden md:block">
            Digitize your tops and bottoms, mix outfits with independent swipe decks, and plan your
            college week without the noise.
          </p>

          {/* Subtle step dots matching reference */}
          <div className="flex items-center gap-2 mt-6 mb-7" aria-hidden="true">
            <span className="h-1.5 w-1.5 rounded-full bg-[#FAFAFA]" />
            <span className="h-1.5 w-1.5 rounded-full bg-white/30" />
          </div>

          {/* Primary White Pill CTA */}
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setLocalStep('setup')}
              className="w-full h-13 min-h-[48px] rounded-full bg-[#FAFAFA] text-[#050505] font-medium text-[15px] px-6 flex items-center justify-center gap-2 hover:bg-[#E7E5E4] active:scale-[0.99] transition-all cursor-pointer"
            >
              <span>Get Started</span>
            </button>

            <div className="flex items-center justify-between pt-2 text-xs text-[#A1A1AA]">
              <button
                type="button"
                onClick={handleSkipToStudio}
                className="min-h-[44px] px-1 hover:text-[#FAFAFA] transition-colors cursor-pointer"
              >
                Already have a wardrobe? <span className="text-[#FAFAFA]">Skip</span>
              </button>
              <button
                type="button"
                onClick={handleExploreDemo}
                className="min-h-[44px] px-3 rounded-full border border-white/[0.14] bg-[#050505]/60 hover:bg-white/[0.08] text-[#E7E5E4] transition-colors cursor-pointer"
              >
                Explore Demo
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
