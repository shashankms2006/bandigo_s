import type { Metadata } from 'next';
import { PolicyPageShell } from '@/components/PolicyPageShell';

export const metadata: Metadata = {
  title: 'Privacy Policy — BandiGo',
  description: 'How BandiGo collects, uses, and protects your personal information.',
};

export default function PrivacyPage() {
  return (
    <PolicyPageShell title="Privacy Policy">
      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">1. Information We Collect</h2>
        <p className="text-secondary">
          BandiGo collects only the information needed to operate food truck ordering and staff
          workflows: your name, +91 mobile number (for OTP verification and order notifications),
          preferred language, and order history.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">2. Payment Data</h2>
        <p className="text-secondary">
          We do not store your UPI PIN, bank account credentials, or card details on BandiGo
          servers. Online UPI payments are processed securely by Cashfree Payments, and we store
          only transaction references (order ID, payment ID, and UTR/bank reference) for
          reconciliation and refunds.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">3. How We Use Information</h2>
        <p className="text-secondary">
          Your information is used strictly to authenticate your account, fulfill your food
          orders, notify you when orders are ready for pickup, process automatic refunds when
          needed, and provide customer support.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">4. Data Security &amp; Retention</h2>
        <p className="text-secondary">
          All database access is restricted to our authenticated server environment using
          encrypted connections and signed session cookies. We never sell your personal data
          to third parties.
        </p>
      </section>
    </PolicyPageShell>
  );
}
