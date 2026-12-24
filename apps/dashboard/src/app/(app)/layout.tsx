'use client';
import { Loader2 } from 'lucide-react';
import { AppShell } from '@/components/shell';
import { SessionProvider } from '@/lib/session';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider fallback={<div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
