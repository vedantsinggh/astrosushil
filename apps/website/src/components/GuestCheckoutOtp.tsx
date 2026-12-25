'use client';
import { useEffect, useRef, useState } from 'react';
import { startCheckout, sendAutomaticCheckoutOtp, verifyAutomaticCheckoutOtp } from '../utils/checkout-api';
import { useAuthStore } from '../store/useAuthStore';
type Json = Record<string, unknown>;
const rec = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const msg = (e: unknown, fallback: string): string => {
  const data = rec((e as { response?: { data?: unknown } })?.response?.data);
  const nested = rec(data.error);
  return typeof nested.message === 'string'
    ? nested.message
    : typeof data.message === 'string'
      ? data.message
      : e instanceof Error
        ? e.message
        : fallback;
};
interface Props {
  fullName?: string;
  phoneNumber?: string;
  email?: string;
  onComplete?: (userId: string) => void | Promise<void>;
  onCancel: () => void;
}
interface Pending {
  contactKey: string;
  checkoutId: string;
  expiresAt: number;
  resendUntil: number;
  verified: boolean;
}
let pendingCheckout: Pending | null = null;
export default function GuestCheckoutOtp({
  fullName,
  phoneNumber,
  email,
  onComplete,
  onCancel,
}: Props): React.JSX.Element {
  const contactKey = JSON.stringify([
    fullName?.trim() || '',
    phoneNumber?.trim() || '',
    email?.trim().toLowerCase() || '',
  ]);
  const [checkoutId, setCheckoutId] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [resendUntil, setResendUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [verified, setVerified] = useState(false);
  const autoStarted = useRef(false);
  const startInFlight = useRef(false);
  useEffect(() => {
    const timer = setInterval(
      () => setRemaining(Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [resendUntil]);
  const start = async () => {
    if (startInFlight.current) return;
    if (!fullName?.trim() || (!phoneNumber?.trim() && !email?.trim())) {
      setError('Please provide valid contact details.');
      return;
    }
    startInFlight.current = true;
    setBusy(true);
    setError('');
    try {
      if (pendingCheckout?.contactKey === contactKey && pendingCheckout.expiresAt > Date.now()) {
        setCheckoutId(pendingCheckout.checkoutId);
        setResendUntil(pendingCheckout.resendUntil);
        setVerified(pendingCheckout.verified);
        setMessage(
          pendingCheckout.verified
            ? 'OTP verified. Continue to complete your session.'
            : 'Enter the OTP already received, or use Resend OTP.',
        );
        return;
      }
      const result = rec(
        await startCheckout({
          fullName: fullName.trim(),
          channel: 'AUTO',
          ...(phoneNumber?.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
          ...(email?.trim() ? { email: email.trim() } : {}),
        }),
      );
      const id = typeof result.checkoutId === 'string' ? result.checkoutId : '';
      if (!id) throw new Error('Unable to start checkout verification.');
      pendingCheckout = {
        contactKey,
        checkoutId: id,
        expiresAt: Date.now() + (typeof result.expiresIn === 'number' ? result.expiresIn : 1800) * 1000,
        resendUntil: Date.now() + 60000,
        verified: false,
      };
      setCheckoutId(id);
      const delivery = rec(await sendAutomaticCheckoutOtp(id));
      const wait = typeof delivery.resendAfter === 'number' ? delivery.resendAfter : 60;
      pendingCheckout.resendUntil = Date.now() + wait * 1000;
      setResendUntil(pendingCheckout.resendUntil);
      setMessage('Verification code sent. Please check your available email, SMS or WhatsApp.');
    } catch (e) {
      setError(msg(e, 'Unable to send verification code.'));
    } finally {
      startInFlight.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!autoStarted.current) {
      autoStarted.current = true;
      void start();
    }
  }, []);
  const resend = async () => {
    if (
      busy ||
      verified ||
      Date.now() < resendUntil ||
      !pendingCheckout ||
      pendingCheckout.checkoutId !== checkoutId ||
      pendingCheckout.expiresAt <= Date.now()
    )
      return;
    setBusy(true);
    setError('');
    try {
      const delivery = rec(await sendAutomaticCheckoutOtp(checkoutId));
      const wait = typeof delivery.resendAfter === 'number' ? delivery.resendAfter : 60;
      pendingCheckout.resendUntil = Date.now() + wait * 1000;
      setOtp('');
      setResendUntil(pendingCheckout.resendUntil);
      setMessage('A new verification code has been sent.');
    } catch (e) {
      setError(msg(e, 'Unable to resend OTP. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    if (busy || (!verified && !/^\d{6}$/.test(otp))) {
      if (!verified) setError('Enter the six-digit OTP.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (!verified) {
        await verifyAutomaticCheckoutOtp(checkoutId, otp);
        setVerified(true);
        if (pendingCheckout?.checkoutId === checkoutId) pendingCheckout.verified = true;
        setOtp('');
      }
      const session = await useAuthStore.getState().completeCheckoutSession(checkoutId);
      const id = session.data?.id || session.data?._id;
      if (
        !session.success ||
        !id ||
        !useAuthStore.getState().isAuthenticated ||
        useAuthStore.getState().user?.id !== id
      )
        throw new Error(session.error || 'Customer session changed. Please verify again.');
      pendingCheckout = null;
      await onComplete?.(id);
    } catch (e) {
      setError(msg(e, 'Verification failed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h2 className="text-xl font-bold text-gray-900">Verify your details</h2>
        <p className="mt-2 text-sm text-gray-500">
          Verify your contact details to securely continue with payment.
        </p>
        {message && <p className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">{message}</p>}
        {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}
        {!checkoutId ? (
          <>
            <div className="mt-5 space-y-2 rounded-xl border p-4 text-sm">
              {phoneNumber?.trim() && <p>Mobile: {phoneNumber}</p>}
              {email?.trim() && <p className="break-all">Email: {email}</p>}
            </div>
            <button
              type="button"
              disabled={busy || !fullName?.trim() || (!phoneNumber?.trim() && !email?.trim())}
              onClick={() => void start()}
              className="mt-6 w-full rounded-xl bg-[#100D42] py-3 font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Sending OTP...' : 'Send / Retry OTP'}
            </button>
          </>
        ) : (
          <>
            <p className="mt-5 text-sm font-medium text-gray-700">
              Enter the verification code you received.
            </p>
            <input
              className="w-full mt-3 rounded-xl border border-gray-200 px-4 py-3 text-center tracking-[0.4em]"
              disabled={busy || verified}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <button
              type="button"
              disabled={busy || (!verified && otp.length !== 6)}
              onClick={() => void verify()}
              className="mt-4 w-full rounded-xl bg-[#100D42] py-3 font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Processing...' : verified ? 'Retry and continue' : 'Verify and continue'}
            </button>
            {!verified && (
              <button
                type="button"
                disabled={busy || remaining > 0}
                onClick={() => void resend()}
                className="mt-3 w-full py-2 text-sm text-indigo-700 disabled:opacity-50"
              >
                {remaining > 0 ? `Resend OTP in ${remaining}s` : 'Resend OTP'}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                pendingCheckout = null;
                setCheckoutId('');
                setVerified(false);
                setOtp('');
                setResendUntil(0);
              }}
              className="mt-2 w-full py-2 text-sm text-gray-500"
            >
              Restart verification
            </button>
          </>
        )}
        {
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="mt-4 w-full py-2 text-sm text-gray-500"
          >
            Cancel
          </button>
        }
      </div>
    </div>
  );
}
