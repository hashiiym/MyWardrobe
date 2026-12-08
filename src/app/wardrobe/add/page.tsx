import React, { Suspense } from 'react';
import { AddGarmentView } from '@/components/scanner/AddGarmentView';

export default function AddGarmentPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#050505]" />}>
      <AddGarmentView />
    </Suspense>
  );
}
