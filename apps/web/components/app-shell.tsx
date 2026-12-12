'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { cn } from './ui/cn';

const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/projects', label: 'Projects' },
  { href: '/settings', label: 'Settings' },
] as const;

/**
 * One top bar, then the work. A side rail would take width from the tables, which are the main thing
 * reviewers read, so navigation sits in a single row and the content uses the full window.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-card">
        <div className="flex h-12 items-center gap-8 px-5 md:px-8">
          <Link href="/" className="text-sm font-semibold tracking-tight">
            ParseFlow
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-1">
            {NAV.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={isActive(href) ? 'page' : undefined}
                className={cn(
                  'rounded-sm px-2.5 py-1.5 text-sm',
                  isActive(href) ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="w-full flex-1 px-5 py-6 md:px-8">{children}</main>
    </div>
  );
}
