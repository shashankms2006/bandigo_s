import type { Metadata } from 'next';
import { PolicyPageShell } from '@/components/PolicyPageShell';

export const metadata: Metadata = {
  title: 'Fulfillment & Pickup Policy — BandiGo',
  description: 'How food truck orders are prepared, notified, and handed over on BandiGo.',
};

export default function FulfillmentPolicyPage() {
  return (
    <PolicyPageShell title="Fulfillment & Pickup Policy">
      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">1. Counter Pickup Only</h2>
        <p className="text-secondary">
          BandiGo supports instant on-site counter pickup from participating food trucks. There
          is no third-party doorstep delivery fee; all items are freshly prepared and handed
          over directly at the truck counter.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">2. Estimated Preparation Time</h2>
        <p className="text-secondary">
          Preparation begins immediately after UPI payment confirmation or walk-up cash
          placement. Most orders are prepared within 5 to 15 minutes depending on live kitchen
          queue volume.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-heading text-body-lg font-bold">3. Ready Notification &amp; Handover</h2>
        <p className="text-secondary">
          When the kitchen marks your order as Ready, an in-app popup notification appears with
          your order number (e.g. BG-108). Please show your order number at the truck counter
          to collect your food and confirm pickup.
        </p>
      </section>
    </PolicyPageShell>
  );
}
