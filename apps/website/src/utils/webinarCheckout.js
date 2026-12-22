export function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (typeof window !== "undefined" && window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function formatWebinarPrice(pricePaise, accessType, currency = "INR") {
  if (accessType === "FREE" || !pricePaise) return "Free";
  const amount = Math.round(pricePaise / 100);
  if (currency === "INR") {
    return `₹${amount.toLocaleString("en-IN")}`;
  }
  return `${currency} ${amount.toLocaleString("en-US")}`;
}

export function formatWebinarDateTime(isoString, timezone = "Asia/Kolkata") {
  if (!isoString) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(isoString));
  } catch {
    return new Date(isoString).toLocaleString();
  }
}

export function openSafeExternalUrl(url) {
  if (!url || typeof url !== "string") {
    return { ok: false, error: "Meeting link is not available." };
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "Invalid meeting URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Unsupported meeting link protocol." };
  }
  const win = window.open(parsed.toString(), "_blank", "noopener,noreferrer");
  if (!win) {
    return { ok: false, error: "Pop-up blocked. Please allow pop-ups or use the direct link below.", fallbackUrl: parsed.toString() };
  }
  return { ok: true, url: parsed.toString() };
}
