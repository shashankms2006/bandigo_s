'use client';

import React from 'react';
import Link from 'next/link';

export function PolicyFooter({ className = '' }: { className?: string }) {
  return (
    <footer
      aria-label="Legal and policy links"
      className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 font-caption text-[11px] text-secondary ${className}`}
    >
      <Link href="/terms" className="hover:text-primary hover:underline">
        Terms
      </Link>
      <span aria-hidden="true">·</span>
      <Link href="/privacy" className="hover:text-primary hover:underline">
        Privacy
      </Link>
      <span aria-hidden="true">·</span>
      <Link href="/refund-policy" className="hover:text-primary hover:underline">
        Refund Policy
      </Link>
      <span aria-hidden="true">·</span>
      <Link href="/fulfillment-policy" className="hover:text-primary hover:underline">
        Fulfillment Policy
      </Link>
      <span aria-hidden="true">·</span>
      <Link href="/contact" className="hover:text-primary hover:underline">
        Contact Us
      </Link>
    </footer>
  );
}
