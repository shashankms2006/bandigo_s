import type { Metadata } from 'next';
import { PolicyPageShell } from '@/components/PolicyPageShell';

export const metadata: Metadata = {
  title: 'Terms & Conditions — BandiGo',
  description: 'Terms and conditions for using BandiGo food truck ordering and management platform.',
};

export default function TermsPage() {
  return (
    <PolicyPageShell title="Terms & Conditions">
      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">1. Acceptance of Terms</h2>
        <p className="text-secondary">
          By accessing or using BandiGo to browse food truck menus, place orders, or manage
          truck operations, you agree to be bound by these Terms &amp; Conditions.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">2. Ordering &amp; Payments</h2>
        <p className="text-secondary">
          Customer QR orders require verified UPI pre-payment via our payment partner
          (Cashfree Payments) before the order is confirmed and sent to the truck kitchen.
          Walk-up counter orders placed by authorized truck staff may be settled via Cash or UPI.
          All prices are listed in Indian Rupees (INR) and are set directly by the respective food truck.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">3. Payment Timeout</h2>
        <p className="text-secondary">
          Each initiated UPI order carries a 5-minute confirmation window. Orders not confirmed
          within this window expire automatically and are not sent to the kitchen. Late payments
          captured after expiry are automatically refunded in full.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">4. Account Security</h2>
        <p className="text-secondary">
          You are responsible for safeguarding your mobile OTP, password, and device PIN.
          Unauthorized access or misuse of the platform may result in account suspension.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">5. Governing Law</h2>
        <p className="text-secondary">
          These terms are governed by the laws of India. Any disputes shall be subject to the
          exclusive jurisdiction of the competent courts in India.
        </p>
      </section>
    </PolicyPageShell>
  );
}
