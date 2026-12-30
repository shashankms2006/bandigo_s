export interface SmsSendResult {
  provider: 'fast2sms' | 'console';
  requestId?: string;
}

export interface SmsProvider {
  sendOtp(e164Phone: string, code: string): Promise<SmsSendResult>;
}

/**
 * Development / staging OTP provider that prints the code to the server terminal.
 * Allowed when NODE_ENV !== 'production' or ALLOW_CONSOLE_OTP === 'true'.
 */
export class ConsoleOtpProvider implements SmsProvider {
  async sendOtp(e164Phone: string, code: string): Promise<SmsSendResult> {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.ALLOW_CONSOLE_OTP !== 'true'
    ) {
      throw new Error('Console OTP provider is disabled in production.');
    }

    console.log(`\n[BandiGo OTP] ${e164Phone} -> ${code} (valid 5 min)\n`);
    return { provider: 'console' };
  }
}

/**
 * Fast2SMS bulkV2 provider (https://fast2sms.com).
 * Supports Quick SMS (`route=q`, default), DLT (`route=dlt`), or `route=otp` via env vars.
 */
export class Fast2SmsOtpProvider implements SmsProvider {
  async sendOtp(e164Phone: string, code: string): Promise<SmsSendResult> {
    const apiKey = process.env.FAST2SMS_API_KEY?.trim();
    if (!apiKey) {
      console.error('[Fast2SMS] FAST2SMS_API_KEY is missing.');
      throw new Error('SMS provider is not configured.');
    }

    const tenDigits = e164Phone.replace(/^\+91/, '');
    const route = (process.env.FAST2SMS_ROUTE || 'q').trim().toLowerCase();
    const senderId = process.env.FAST2SMS_SENDER_ID?.trim() || '';
    const templateId = process.env.FAST2SMS_TEMPLATE_ID?.trim() || '';
    const messageTemplate =
      process.env.FAST2SMS_MESSAGE?.trim() ||
      'Your BandiGo login code is {code}. Valid for 5 minutes.';

    const body: Record<string, string> = {
      route,
      numbers: tenDigits,
    };

    if (route === 'dlt') {
      if (!senderId || !templateId) {
        console.error(
          '[Fast2SMS] FAST2SMS_SENDER_ID and FAST2SMS_TEMPLATE_ID are required for DLT route.'
        );
        throw new Error('DLT SMS configuration incomplete.');
      }
      body.sender_id = senderId;
      body.message = templateId;
      body.variables_values = messageTemplate.includes('{code}')
        ? messageTemplate.replaceAll('{code}', code)
        : code;
    } else if (route === 'otp') {
      body.variables_values = code;
    } else {
      // Quick SMS (`route=q`)
      body.message = messageTemplate.replaceAll('{code}', code);
    }

    const response = await fetch('https://fast2sms.com', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });

    const data = (await response.json().catch(() => null)) as {
      return?: boolean;
      request_id?: string;
      status_code?: number;
      message?: string | string[];
    } | null;

    if (!response.ok || !data?.return) {
      const serverDetail = Array.isArray(data?.message)
        ? data.message.join('; ')
        : data?.message || `HTTP ${response.status}`;
      console.error('[Fast2SMS] Send failed:', {
        status: response.status,
        statusCode: data?.status_code,
        detail: serverDetail,
      });
      throw new Error('Fast2SMS delivery failed.');
    }

    return {
      provider: 'fast2sms',
      requestId: data.request_id,
    };
  }
}

export function getSmsProvider(): SmsProvider {
  const configured = (
    process.env.OTP_PROVIDER ||
    (process.env.NODE_ENV === 'production' ? 'fast2sms' : 'console')
  )
    .trim()
    .toLowerCase();

  if (configured === 'console') {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.ALLOW_CONSOLE_OTP !== 'true'
    ) {
      throw new Error(
        'Console OTP provider cannot be used when NODE_ENV=production.'
      );
    }
    return new ConsoleOtpProvider();
  }

  if (configured === 'fast2sms') {
    return new Fast2SmsOtpProvider();
  }

  throw new Error(`Unsupported OTP_PROVIDER: ${configured}`);
}
