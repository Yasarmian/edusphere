'use client';
import { use } from 'react';
import { ResourcePage } from '@/components/resource-page';

/** Generic CRUD screen for any configured resource, e.g. /manage/website/news */
export default function Manage({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = use(params);
  return <ResourcePage key={path.join('/')} path={path.join('/')} />;
}
