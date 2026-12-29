'use client';

import React from 'react';

interface CustomerShellProps {
  children: React.ReactNode;
}

/**
 * Dedicated single-column 390px mobile frame matching the Stitch design,
 * centred on larger screens against a soft background (never two-panel).
 */
export function CustomerShell({ children }: CustomerShellProps) {
  return (
    <div className="min-h-[100dvh] w-full bg-surface-container-low md:bg-warm-hero flex justify-center items-stretch md:items-center md:py-6">
      <main className="w-full md:max-w-[390px] flex-1 md:flex-none md:min-h-[844px] bg-white flex flex-col justify-between relative overflow-y-auto md:rounded-[16px] md:shadow-ambient md:border md:border-outline-variant">
        {children}
      </main>
    </div>
  );
}
