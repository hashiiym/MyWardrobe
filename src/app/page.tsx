import React, { Suspense } from 'react';
import { WelcomeSetupFlow } from '@/components/onboarding/WelcomeSetupFlow';

export default function HomePage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#050505]" />}>
      <WelcomeSetupFlow />
    </Suspense>
  );
}
