import crypto from 'node:crypto';
import type { PaymentProviderKind, RefundState } from './types';

export interface InitiateUpiParams {
  merchantOrderId: string;
  amountPaise: number;
  expiresAtIso: string;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  returnUrl: string;
  notifyUrl: string;
}

export interface InitiateUpiResult {
  provider: Exclude<PaymentProviderKind, 'counter_cash'>;
  gatewayOrderId: string;
  paymentSessionId: string | null;
  redirectUrl?: string | null;
}

export interface PaymentStatusResult {
  state: 'PENDING' | 'COMPLETED' | 'FAILED';
  gatewayPaymentId: string | null;
  utr: string | null;
}

export interface RefundPaymentParams {
  merchantOrderId: string;
  merchantRefundId: string;
  amountPaise: number;
}

export interface RefundPaymentResult {
  refundId: string;
  status: string;
  state: RefundState;
}

export interface PaymentProvider {
  readonly kind: Exclude<PaymentProviderKind, 'counter_cash'>;
  initiateUpiPayment(params: InitiateUpiParams): Promise<InitiateUpiResult>;
  checkPaymentStatus(merchantOrderId: string): Promise<PaymentStatusResult>;
  refundPayment(params: RefundPaymentParams): Promise<RefundPaymentResult>;
}

export function getPaymentTimeoutSeconds(): number {
  const parsed = Number.parseInt(process.env.PAYMENT_TIMEOUT_SECONDS || '300', 10);
  if (!Number.isFinite(parsed) || parsed < 15) return 300;
  return Math.min(3600, parsed);
}

/**
 * Constant-time string comparison to prevent timing attacks.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim(), 'utf8');
  const bufB = Buffer.from(b.trim(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Cashfree PG v2023-08-01 webhook signature:
 * base64(HMAC-SHA256(timestamp + rawBody, CASHFREE_SECRET_KEY))
 */
export function verifyCashfreeWebhookSignature(params: {
  rawBody: string;
  timestamp: string | null;
  signature: string | null;
}): boolean {
  const secret = process.env.CASHFREE_SECRET_KEY?.trim();
  if (!secret || !params.timestamp || !params.signature || !params.rawBody) {
    return false;
  }
  const expectedBase64 = crypto
    .createHmac('sha256', secret)
    .update(params.timestamp + params.rawBody, 'utf8')
    .digest('base64');
  return timingSafeEqualStr(expectedBase64, params.signature);
}

function toTenDigitIndianPhone(raw: string | null | undefined): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return '9999999999';
}

function isValidEmail(raw: string | null | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null;
}

/**
 * Local development mock provider.
 * Strictly blocked when NODE_ENV === 'production'.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly kind = 'mock' as const;

  async initiateUpiPayment(params: InitiateUpiParams): Promise<InitiateUpiResult> {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Mock payment provider is disabled in production.');
    }
    return {
      provider: 'mock',
      gatewayOrderId: `MOCK_CF_${params.merchantOrderId}`,
      paymentSessionId: `mock_session_${params.merchantOrderId}`,
      redirectUrl: `/pay/mock/${encodeURIComponent(params.merchantOrderId)}`,
    };
  }

  async checkPaymentStatus(_merchantOrderId: string): Promise<PaymentStatusResult> {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Mock payment provider is disabled in production.');
    }
    return {
      state: 'PENDING',
      gatewayPaymentId: null,
      utr: null,
    };
  }

  async refundPayment(params: RefundPaymentParams): Promise<RefundPaymentResult> {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Mock payment provider is disabled in production.');
    }
    return {
      refundId: `MOCK_REF_${params.merchantRefundId}_${crypto.randomInt(1000, 9999)}`,
      status: 'SUCCESS',
      state: 'COMPLETED',
    };
  }
}

/**
 * Cashfree Payment Gateway (PG v2023-08-01, UPI-Only Mode).
 * - PROD:    https://api.cashfree.com/pg
 * - SANDBOX: https://sandbox.cashfree.com/pg
 */
export class CashfreePaymentProvider implements PaymentProvider {
  readonly kind = 'cashfree' as const;

  private getBaseUrl(): string {
    const env = (process.env.CASHFREE_ENV || 'SANDBOX').trim().toUpperCase();
    return env === 'PROD' || env === 'PRODUCTION'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';
  }

  private getHeaders(): Record<string, string> {
    const appId = process.env.CASHFREE_APP_ID?.trim();
    const secretKey = process.env.CASHFREE_SECRET_KEY?.trim();
    if (!appId || !secretKey) {
      throw new Error('CASHFREE_APP_ID and CASHFREE_SECRET_KEY are required.');
    }
    return {
      'x-client-id': appId,
      'x-client-secret': secretKey,
      'x-api-version': '2023-08-01',
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  async initiateUpiPayment(params: InitiateUpiParams): Promise<InitiateUpiResult> {
    const validEmail = isValidEmail(params.customerEmail);
    const timeoutSeconds = getPaymentTimeoutSeconds();
    // Cashfree requires order_expiry_time > 15 minutes from now; keep BandiGo's internal expiresAt at PAYMENT_TIMEOUT_SECONDS
    const cashfreeExpiryIso = new Date(
      Date.now() + Math.max(timeoutSeconds, 960) * 1000
    ).toISOString();
    const body = {
      order_id: params.merchantOrderId,
      order_amount: Number((params.amountPaise / 100).toFixed(2)),
      order_currency: 'INR',
      order_expiry_time: cashfreeExpiryIso,
      customer_details: {
        customer_id: (params.customerId || 'walkin').slice(0, 50),
        customer_name: (params.customerName || 'Customer').slice(0, 100),
        customer_phone: toTenDigitIndianPhone(params.customerPhone),
        ...(validEmail ? { customer_email: validEmail } : {}),
      },
      order_meta: {
        return_url: params.returnUrl,
        notify_url: params.notifyUrl,
        payment_methods: 'upi', // Strictly locks checkout to UPI only
      },
    };

    const res = await fetch(`${this.getBaseUrl()}/orders`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(body),
    });

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const cfOrderId = data?.cf_order_id ? String(data.cf_order_id) : '';
    const paymentSessionId =
      typeof data?.payment_session_id === 'string' ? data.payment_session_id : '';

    if (!res.ok || !paymentSessionId) {
      console.error('[Cashfree] Create order failed:', res.status, data?.message);
      throw new Error('Cashfree order creation failed.');
    }

    return {
      provider: 'cashfree',
      gatewayOrderId: cfOrderId || params.merchantOrderId,
      paymentSessionId,
      redirectUrl: null,
    };
  }

  async checkPaymentStatus(merchantOrderId: string): Promise<PaymentStatusResult> {
    const res = await fetch(
      `${this.getBaseUrl()}/orders/${encodeURIComponent(merchantOrderId)}/payments`,
      {
        method: 'GET',
        headers: this.getHeaders(),
        cache: 'no-store',
      }
    );

    const data = (await res.json().catch(() => null)) as unknown;
    if (!res.ok || !Array.isArray(data)) {
      return { state: 'PENDING', gatewayPaymentId: null, utr: null };
    }

    const payments = data as Array<Record<string, unknown>>;
    const success = payments.find(
      (p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS'
    );
    if (success) {
      return {
        state: 'COMPLETED',
        gatewayPaymentId: success.cf_payment_id ? String(success.cf_payment_id) : null,
        utr:
          typeof success.bank_reference === 'string' && success.bank_reference.trim()
            ? success.bank_reference.trim()
            : null,
      };
    }

    const allFailed =
      payments.length > 0 &&
      payments.every((p) => {
        const st = String(p.payment_status || '').toUpperCase();
        return st === 'FAILED' || st === 'CANCELLED' || st === 'USER_DROPPED';
      });

    if (allFailed) {
      const first = payments[0];
      return {
        state: 'FAILED',
        gatewayPaymentId: first?.cf_payment_id ? String(first.cf_payment_id) : null,
        utr: null,
      };
    }

    return { state: 'PENDING', gatewayPaymentId: null, utr: null };
  }

  async refundPayment(params: RefundPaymentParams): Promise<RefundPaymentResult> {
    const res = await fetch(
      `${this.getBaseUrl()}/orders/${encodeURIComponent(params.merchantOrderId)}/refunds`,
      {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          refund_amount: Number((params.amountPaise / 100).toFixed(2)),
          refund_id: params.merchantRefundId,
          refund_note: 'BandiGo UPI timeout automatic refund',
        }),
      }
    );

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      console.error('[Cashfree] Refund failed:', res.status, data?.message);
      throw new Error('Cashfree refund request failed.');
    }

    const refundStatus = String(data?.refund_status || 'PENDING').toUpperCase();
    const state: RefundState =
      refundStatus === 'SUCCESS'
        ? 'COMPLETED'
        : refundStatus === 'CANCELLED' || refundStatus === 'FAILED'
        ? 'FAILED'
        : 'PENDING';

    return {
      refundId: data?.cf_refund_id ? String(data.cf_refund_id) : params.merchantRefundId,
      status: refundStatus,
      state,
    };
  }
}

export function getPaymentProvider(): PaymentProvider {
  const configured = (
    process.env.PAYMENT_PROVIDER ||
    (process.env.NODE_ENV === 'production' ? 'cashfree' : 'mock')
  )
    .trim()
    .toLowerCase();

  if (configured === 'mock') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Mock payment provider cannot be used when NODE_ENV=production.');
    }
    return new MockPaymentProvider();
  }

  if (configured === 'cashfree') {
    return new CashfreePaymentProvider();
  }

  throw new Error(`Unsupported PAYMENT_PROVIDER: ${configured}`);
}
