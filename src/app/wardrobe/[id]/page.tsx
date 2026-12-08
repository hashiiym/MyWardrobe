import React from 'react';
import { GarmentDetailView } from '@/components/wardrobe/GarmentDetailView';

export default async function GarmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <GarmentDetailView id={id} />;
}
