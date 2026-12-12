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

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-52 shrink-0 flex-col border-r border-border bg-card md:flex">
        <div className="px-5 pb-6 pt-6">
          <p className="text-base font-semibold tracking-tight">ParseFlow</p>
          <p className="text-sm text-muted-foreground">Project documents</p>
        </div>
        <nav aria-label="Primary" className="flex flex-col">
          {NAV.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? 'page' : undefined}
              className={cn(
                'border-l-2 px-5 py-2 text-sm text-muted-foreground hover:text-foreground',
                isActive(href) ? 'border-primary font-medium text-foreground' : 'border-transparent',
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-border bg-card px-5 py-3 md:hidden">
          <span className="text-base font-semibold">ParseFlow</span>
          <nav aria-label="Primary mobile" className="flex gap-4 text-sm">
            {NAV.map(({ href, label }) => (
              <Link key={href} href={href} className={cn(isActive(href) ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                {label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="w-full max-w-6xl flex-1 px-5 py-8 md:px-10">{children}</main>
      </div>
    </div>
  );
}
