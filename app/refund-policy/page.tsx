import type { Metadata } from 'next';
import { PolicyPageShell } from '@/components/PolicyPageShell';

export const metadata: Metadata = {
  title: 'Refund & Cancellation Policy — BandiGo',
  description: 'Refund and cancellation terms for UPI and counter orders placed on BandiGo.',
};

export default function RefundPolicyPage() {
  return (
    <PolicyPageShell title="Refund & Cancellation Policy">
      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">1. Automatic Late-Payment Refunds</h2>
        <p className="text-secondary">
          If a customer&apos;s UPI payment is completed after the 5-minute order expiry window,
          the order is not sent to the kitchen and BandiGo automatically initiates a 100% refund
          to the original payment source through Cashfree Payments.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">2. Refund Timeline</h2>
        <p className="text-secondary">
          Once initiated, UPI refunds are typically credited back to the customer&apos;s bank
          account within 3 to 5 business days, depending on the issuing bank and UPI network.
          Customers can track their refund ID directly inside Order History.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">3. Order Cancellations</h2>
        <p className="text-secondary">
          Fresh street food orders are prepared immediately after payment confirmation. Once an
          order enters kitchen preparation, it cannot be cancelled online. If an item becomes
          unavailable after payment, the truck owner will assist with a full refund or
          replacement at the counter.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">4. Failed Debits</h2>
        <p className="text-secondary">
          If your bank account was debited for a failed or expired payment and no order number
          was issued, the amount is auto-reversed by Cashfree / your bank. For any delay beyond
          5 business days, please reach out via our Contact Us page with your transaction reference.
        </p>
      </section>
    </PolicyPageShell>
  );
}
