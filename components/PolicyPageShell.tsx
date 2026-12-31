import React from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import { PolicyFooter } from './PolicyFooter';

interface PolicyPageShellProps {
  title: string;
  updatedAt?: string;
  children: React.ReactNode;
}

export function PolicyPageShell({
  title,
  updatedAt = 'January 1, 2027',
  children,
}: PolicyPageShellProps) {
  return (
    <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero flex flex-col">
      <header className="w-full bg-white border-b border-outline-variant px-5 py-3.5">
        <div className="max-w-[760px] mx-auto flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <img
              src="/images/logo.png"
              alt="BandiGo Logo"
              className="w-9 h-9 rounded-[10px] object-cover shrink-0"
            />
            <span className="font-heading text-heading font-bold text-primary">
              BandiGo
            </span>
          </Link>
          <Link
            href="/login"
            className="min-h-[40px] px-4 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label text-label font-semibold flex items-center gap-1.5 transition"
          >
            <Icon name="arrow_back" className="text-[16px]" />
            <span>Back to App</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-[760px] w-full mx-auto px-5 py-8">
        <article className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 md:p-8 space-y-5">
          <div className="border-b border-outline-variant pb-4 space-y-1">
            <h1 className="font-display-sm text-display-sm text-on-surface">{title}</h1>
            <p className="font-caption text-caption text-secondary">
              Last updated: {updatedAt}
            </p>
          </div>
          <div className="space-y-4 font-body text-label text-on-surface leading-relaxed">
            {children}
          </div>
        </article>
      </main>

      <div className="px-5 py-6">
        <PolicyFooter />
      </div>
    </div>
  );
}
