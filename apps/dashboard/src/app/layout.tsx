import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = { title: { default: 'EduSphere', template: '%s · EduSphere' }, description: 'School & college management', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#0b2545', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" />
      </head>
      <body className="min-h-screen antialiased"><Providers>{children}</Providers></body>
    </html>
  );
}
