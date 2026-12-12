import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { AppQueryProvider } from '@/lib/query';
import './globals.css';

export const metadata: Metadata = {
  title: 'ParseFlow | Construction Document Intelligence',
  description: 'Extract, reconcile and review construction project documents.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body>
        <AppQueryProvider>
          <AppShell>{children}</AppShell>
        </AppQueryProvider>
      </body>
    </html>
  );
}
