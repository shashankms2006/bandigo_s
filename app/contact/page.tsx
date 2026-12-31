import type { Metadata } from 'next';
import { PolicyPageShell } from '@/components/PolicyPageShell';

export const metadata: Metadata = {
  title: 'Contact Us — BandiGo',
  description: 'Customer support and merchant contact information for BandiGo.',
};

export default function ContactPage() {
  return (
    <PolicyPageShell title="Contact Us">
      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">Customer &amp; Merchant Support</h2>
        <p className="text-secondary">
          For order inquiries, UPI refund assistance, or onboarding a food truck on BandiGo,
          please reach out to our support team with your Order ID or registered +91 mobile number.
        </p>
      </section>

      <section className="rounded-[12px] bg-surface-container-low border border-outline-variant p-4 space-y-2">
        <div>
          <p className="font-caption text-[11px] uppercase text-secondary font-semibold">
            Email Support
          </p>
          <p className="font-label-lg text-label text-on-surface">
            support@bandigo.in
          </p>
        </div>
        <div>
          <p className="font-caption text-[11px] uppercase text-secondary font-semibold">
            Support Hours
          </p>
          <p className="font-label text-label text-on-surface">
            Monday – Sunday, 9:00 AM – 10:00 PM IST
          </p>
        </div>
        <div>
          <p className="font-caption text-[11px] uppercase text-secondary font-semibold">
            Platform Name
          </p>
          <p className="font-label text-label text-on-surface">
            BandiGo Food Truck Platform, India
          </p>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">Refund Escalations</h2>
        <p className="text-secondary">
          Automatic late-payment refunds are processed immediately by our system. If a refund
          does not reflect in your bank statement within 5 business days, email us with your
          merchant order ID, payment ID, and UTR/bank reference number.
        </p>
      </section>
    </PolicyPageShell>
  );
}
