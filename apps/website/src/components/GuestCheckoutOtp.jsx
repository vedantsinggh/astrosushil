import React, { useEffect, useRef, useState } from "react";
import {
  startCheckout,
  sendAutomaticCheckoutOtp,
  verifyAutomaticCheckoutOtp,
} from "../utils/checkout-api";
import { useAuthStore } from "../store/useAuthStore";

let pendingCheckout = null;

export default function GuestCheckoutOtp({
  fullName,
  phoneNumber,
  email,
  onComplete,
  onCancel,
}) {
  const contactKey = JSON.stringify([
    fullName?.trim() || "",
    phoneNumber?.trim() || "",
    email?.trim().toLowerCase() || "",
  ]);

  const [checkoutId, setCheckoutId] = useState("");
  const autoStarted = useRef(false);
  const startInFlight = useRef(false);
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [resendUntil, setResendUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    const update = () => {
      setRemaining(
        Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000))
      );
    };

    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [resendUntil]);

  const start = async () => {
    if (startInFlight.current) return;

    if (
      !fullName?.trim() ||
      (!phoneNumber?.trim() && !email?.trim())
    ) {
      setError("Please provide valid contact details.");
      return;
    }

    startInFlight.current = true;
    setBusy(true);
    setError("");

    try {
      if (
        pendingCheckout?.contactKey === contactKey &&
        pendingCheckout.expiresAt > Date.now()
      ) {
        setCheckoutId(pendingCheckout.checkoutId);
        setResendUntil(pendingCheckout.resendUntil);
        setVerified(pendingCheckout.verified === true);
        setMessage(
          pendingCheckout.verified
            ? "OTP verified. Continue to complete your session."
            : "Enter the OTP already received, or use Resend OTP."
        );
        return;
      }

      pendingCheckout = null;

      const result = await startCheckout({
        fullName: fullName.trim(),
        channel: "AUTO",
        ...(phoneNumber?.trim()
          ? { phoneNumber: phoneNumber.trim() }
          : {}),
        ...(email?.trim()
          ? { email: email.trim() }
          : {}),
      });

      pendingCheckout = {
        contactKey,
        checkoutId: result.checkoutId,
        expiresAt: Date.now() + (result.expiresIn || 1800) * 1000,
        resendUntil: Date.now() + 60000,
        verified: false,
      };

      setCheckoutId(result.checkoutId);
      setResendUntil(pendingCheckout.resendUntil);

      const delivery = await sendAutomaticCheckoutOtp(
        result.checkoutId
      );

      pendingCheckout.resendUntil =
        Date.now() + (delivery.resendAfter || 60) * 1000;
      setResendUntil(
        Date.now() + (delivery.resendAfter || 60) * 1000
      );

      setMessage(
        "Verification code sent. Please check your available email, SMS or WhatsApp."
      );
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        "Unable to send verification code."
      );
    } finally {
      startInFlight.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    if (autoStarted.current) return;

    autoStarted.current = true;
    void start();
  }, []);

  const resend = async () => {
    if (busy || verified || Date.now() < resendUntil) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {
      if (
        pendingCheckout?.checkoutId !== checkoutId ||
        pendingCheckout.expiresAt <= Date.now()
      ) {
        throw new Error(
          "Checkout session expired. Restart verification."
        );
      }

      pendingCheckout.resendUntil = Date.now() + 60000;
      setResendUntil(pendingCheckout.resendUntil);

      const delivery = await sendAutomaticCheckoutOtp(checkoutId);

      pendingCheckout.resendUntil =
        Date.now() + (delivery.resendAfter || 60) * 1000;

      setOtp("");
      setResendUntil(
        Date.now() + (delivery.resendAfter || 60) * 1000
      );
      setMessage("A new verification code has been sent.");
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        err.message || "Unable to resend OTP. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (busy) return;
    if (!verified && !/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit OTP.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      if (!verified) {
        await verifyAutomaticCheckoutOtp(checkoutId, otp);
        setVerified(true);

        if (pendingCheckout?.checkoutId === checkoutId) {
          pendingCheckout.verified = true;
        }

        setOtp("");
        setMessage("OTP verified. Completing your session.");
      }

      const session = await useAuthStore
        .getState()
        .completeCheckoutSession(checkoutId);

      if (!session.success) throw new Error(session.error);

      const verifiedUserId =
        session.data?.id ?? session.data?._id;

      const currentAuth = useAuthStore.getState();
      const currentUserId =
        currentAuth.user?.id ?? currentAuth.user?._id;

      if (
        !verifiedUserId ||
        !currentAuth.isAuthenticated ||
        currentUserId !== verifiedUserId
      ) {
        throw new Error(
          "Customer session changed. Please verify again."
        );
      }

      pendingCheckout = null;
      await onComplete?.(verifiedUserId);
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        err.message ||
        "Verification failed."
      );
    } finally {
      setBusy(false);
    }
  };

  const input =
    "w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-indigo-600";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h2 className="text-xl font-bold text-gray-900">
          Verify your details
        </h2>

        <p className="mt-2 text-sm text-gray-500">
          Verify your contact details to securely continue with payment.
        </p>

        {message && (
          <p className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">
            {message}
          </p>
        )}

        {error && (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">
            {error}
          </p>
        )}

        {!checkoutId ? (
          <>
            <div className="mt-5 space-y-2 rounded-xl border p-4 text-sm">
              {phoneNumber?.trim() && (
                <p>Mobile: {phoneNumber}</p>
              )}
              {email?.trim() && (
                <p className="break-all">Email: {email}</p>
              )}
            </div>

          <button
            type="button"
            disabled={
              busy ||
              !fullName?.trim() ||
              (!phoneNumber?.trim() && !email?.trim())
            }
            onClick={start}
            className="mt-6 w-full rounded-xl bg-[#100D42] py-3 font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Sending OTP..." : "Send / Retry OTP"}
          </button>
          </>
        ) : (
          <>
            <p className="mt-5 text-sm font-medium text-gray-700">
              Enter the verification code you received.
            </p>

            <input
              className={`${input} mt-3 text-center tracking-[0.4em]`}
              disabled={busy || verified}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={otp}
              onChange={(e) =>
                setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
            />

            <button
              type="button"
              disabled={busy || (!verified && otp.length !== 6)}
              onClick={verify}
              className="mt-4 w-full rounded-xl bg-[#100D42] py-3 font-semibold text-white disabled:opacity-50"
            >
              {busy
                ? "Processing..."
                : verified
                  ? "Retry and continue"
                  : "Verify and continue"}
            </button>

            {!verified && (
              <button
                type="button"
                disabled={busy || remaining > 0}
                onClick={resend}
                className="mt-3 w-full py-2 text-sm font-medium text-indigo-700 disabled:opacity-50"
              >
                {remaining > 0
                  ? `Resend OTP in ${remaining}s`
                  : "Resend OTP"}
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (pendingCheckout?.checkoutId === checkoutId) {
                  pendingCheckout = null;
                }

                setCheckoutId("");
                setVerified(false);
                setOtp("");
                setResendUntil(0);
                setError("");
                setMessage("");
              }}
              className="mt-2 w-full py-2 text-sm text-gray-500"
            >
              Restart verification
            </button>
          </>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="mt-4 w-full py-2 text-sm text-gray-500"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
