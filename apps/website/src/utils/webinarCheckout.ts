export type SafeExternalUrlResult =
  { ok: true; url: string } | { ok: false; error: string; fallbackUrl?: string };

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

export interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}
export interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description?: string;
  order_id: string;
  handler: (response: RazorpayResponse) => void | Promise<void>;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color: string };
  modal?: { ondismiss: () => void };
}
export interface RazorpayInstance {
  open: () => void;
  on: (event: 'payment.failed', handler: (response: { error?: { description?: string } }) => void) => void;
}

export function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function formatWebinarPrice(
  pricePaise: number | null | undefined,
  accessType: string | undefined,
  currency = 'INR',
): string {
  if (accessType === 'FREE' || !pricePaise) return 'Free';
  const amount = Math.round(pricePaise / 100);
  return currency === 'INR'
    ? `₹${amount.toLocaleString('en-IN')}`
    : `${currency} ${amount.toLocaleString('en-US')}`;
}

export function formatWebinarDateTime(
  isoString: string | null | undefined,
  timezone = 'Asia/Kolkata',
): string {
  if (!isoString) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(new Date(isoString));
  } catch {
    return new Date(isoString).toLocaleString();
  }
}

export function openSafeExternalUrl(url: unknown): SafeExternalUrlResult {
  if (typeof url !== 'string' || !url) return { ok: false, error: 'Meeting link is not available.' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: 'Invalid meeting URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    return { ok: false, error: 'Unsupported meeting link protocol.' };
  const win = window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
  if (!win)
    return {
      ok: false,
      error: 'Pop-up blocked. Please allow pop-ups or use the direct link below.',
      fallbackUrl: parsed.toString(),
    };
  return { ok: true, url: parsed.toString() };
}
