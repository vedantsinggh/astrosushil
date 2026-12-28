"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api-client";
import { useAuth } from "../../lib/auth-context";

type Overview = {
  enabled: boolean;
  dryRun: boolean;
  accountId: string;
  dataSourceConfigured: boolean;
  connection: string;
  paused: boolean;
  eligible: number;
  outOfStock: number;
  jobs: Record<string, number>;
  products: Array<{
    offerId: string;
    status?: string;
    issues?: unknown;
    fetchedAt: string;
  }>;
};
type Product = {
  id: string;
  title: string;
  slug: string;
  eligible: boolean;
  availability: string;
  job: null | {
    status: string;
    attempts: number;
    lastError?: string;
    lastSubmittedAt?: string;
  };
  google?: {
    countryStatuses?: Array<{
      countryCode: string;
      reportingContext: string;
      status: string;
    }>;
    issues?: GoogleIssue[] | null;
  };
};
type GoogleIssue = {
  code?: string;
  severity?: string;
  resolution?: string;
  attribute?: string;
  reportingContext?: string;
  description?: string;
  detail?: string;
  documentation?: string;
  applicableCountries?: string[];
};
type ShippingPreview = {
  countryCode: string;
  checkoutPriceInr: string;
  configuredPriceInr: string | null;
  matchesCheckout: boolean;
  syncable: boolean;
  message: string | null;
};
type ProductPreview = {
  eligible: boolean;
  product: unknown | null;
  shippingPreview: ShippingPreview[];
  syncBlockedReason: string | null;
};
type Destination = {
  countryCode: string;
  shippingService: string | null;
  shippingPriceInr: string | null;
  enabled: boolean;
  verifiedAt: string | null;
  verifiedByAdminId: string | null;
  verificationNote: string | null;
  verified: boolean;
  reconciliationRequestedAt: string | null;
  lastReconciledAt: string | null;
  reconciliationError: string | null;
  removalRequestedAt: string | null;
  removalCompletedAt: string | null;
};

export default function GoogleMerchantPage() {
  const { hasPermission } = useAuth();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [productPreviews, setProductPreviews] = useState<
    Record<string, ProductPreview>
  >({});
  const [newCountryCode, setNewCountryCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const [o, p, d] = await Promise.all([
        apiFetch<{ data: Overview }>("/api/v1/admin/google-merchant"),
        apiFetch<{ data: Product[] }>("/api/v1/admin/google-merchant/products"),
        apiFetch<{
          data: Array<Omit<Destination, "verified">>;
        }>("/api/v1/admin/google-merchant/shipping-destinations"),
      ]);
      setOverview(o.data);
      setProducts(p.data);
      setDestinations(
        d.data.map((destination) => ({
          ...destination,
          verified: Boolean(destination.verifiedAt),
        })),
      );
      setError("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to load Merchant status",
      );
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };
  if (!hasPermission("merchant:read"))
    return (
      <div className="card">
        <h1>Google Merchant Center</h1>
        <p>
          Your role does not have permission to view Merchant synchronization.
        </p>
      </div>
    );

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 16,
          alignItems: "start",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h1 className="page-title">Google Merchant Center</h1>
          <p className="page-subtitle">
            India product feed and synchronization controls
          </p>
        </div>
        <button className="btn btn-secondary" onClick={() => void load()}>
          Refresh status
        </button>
      </div>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {overview && (
        <>
          <div className="card" style={{ marginBottom: 18 }}>
            <h2>Connection and safety</h2>
            <p>
              Account {overview.accountId} · credentials {overview.connection} ·
              data source{" "}
              {overview.dataSourceConfigured ? "configured" : "not configured"}
            </p>
            <p>
              Merchant writes:{" "}
              <strong>{overview.enabled ? "enabled" : "disabled"}</strong> ·
              Mode:{" "}
              <strong>{overview.dryRun ? "dry run" : "live submission"}</strong>{" "}
              · Queue: <strong>{overview.paused ? "paused" : "running"}</strong>
            </p>
            <p>
              Eligible physical products: {overview.eligible} · Out of stock:{" "}
              {overview.outOfStock}. Submitted means accepted by the API; Google
              approval is reported separately when status data is available.
            </p>
            {hasPermission("merchant:manage") && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Queue all eligible physical products (${overview.eligible}) for Merchant sync?`,
                      )
                    )
                      void run(() =>
                        apiFetch("/api/v1/admin/google-merchant/sync", {
                          method: "POST",
                          body: JSON.stringify({ confirm: true }),
                        }),
                      );
                  }}
                >
                  Bulk sync…
                </button>
                <button
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      apiFetch("/api/v1/admin/google-merchant/retry-failed", {
                        method: "POST",
                      }),
                    )
                  }
                >
                  Retry failed
                </button>
                <button
                  className="btn btn-secondary"
                  disabled={busy || !overview.enabled || overview.dryRun}
                  onClick={() =>
                    void run(() =>
                      apiFetch("/api/v1/admin/google-merchant/refresh-status", {
                        method: "POST",
                      }),
                    )
                  }
                >
                  Refresh Google approval status
                </button>
                <button
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      apiFetch("/api/v1/admin/google-merchant/pause", {
                        method: "PUT",
                        body: JSON.stringify({ paused: !overview.paused }),
                      }),
                    )
                  }
                >
                  {overview.paused ? "Resume" : "Pause"} synchronization
                </button>
              </div>
            )}
            <section
              style={{
                marginTop: 20,
                borderTop: "1px solid var(--border-color, #ddd)",
                paddingTop: 16,
              }}
            >
              <h2>Merchant shipping destinations</h2>
              <p>
                India continues to use the current product shipping setting. Add
                destinations by entering a two-letter ISO country code; there is
                no preset international country list. This changes Merchant
                product data only and does not change checkout or customer
                shipping behavior.
              </p>
              <p>
                New destinations start unverified and disabled. Verify the
                destination only after confirming a real supported country,
                Google market eligibility, shipping coverage, and currency
                conversion requirements. Product level shipping entries control
                each product&apos;s destinations; the Merchant data source is
                checked for ownership and feed label but is never changed here.
              </p>
              <p>
                Checkout shipping is authoritative. An enabled destination rate
                must match the checkout engine. If a free shipping threshold
                depends on the complete cart, product shipping cannot represent
                it, so synchronization is blocked with a preview explanation.
                The queue stays paused until an Admin explicitly resumes it.
              </p>
              {hasPermission("merchant:manage") && (
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "end",
                    flexWrap: "wrap",
                    marginBottom: 16,
                  }}
                >
                  <label>
                    Destination country code
                    <input
                      aria-label="New destination country code"
                      value={newCountryCode}
                      maxLength={2}
                      onChange={(event) =>
                        setNewCountryCode(event.target.value.toUpperCase())
                      }
                      placeholder="Two-letter code"
                    />
                  </label>
                  <button
                    className="btn btn-secondary"
                    disabled={busy || !/^[A-Z]{2}$/.test(newCountryCode)}
                    onClick={() =>
                      void run(async () => {
                        await apiFetch(
                          "/api/v1/admin/google-merchant/shipping-destinations",
                          {
                            method: "POST",
                            body: JSON.stringify({
                              countryCode: newCountryCode,
                            }),
                          },
                        );
                        setNewCountryCode("");
                      })
                    }
                  >
                    Add destination
                  </button>
                </div>
              )}
              <div style={{ overflowX: "auto" }}>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Country code</th>
                      <th>Shipping service</th>
                      <th>Shipping rate (INR)</th>
                      <th>Verification evidence</th>
                      <th>Verification</th>
                      <th>Enabled for Merchant</th>
                      <th>Reconciliation</th>
                      {hasPermission("merchant:manage") && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {destinations.map((destination) => (
                      <tr key={destination.countryCode}>
                        <td>{destination.countryCode}</td>
                        <td>
                          {hasPermission("merchant:manage") ? (
                            <input
                              aria-label={`${destination.countryCode} shipping service`}
                              value={destination.shippingService ?? ""}
                              maxLength={100}
                              onChange={(event) =>
                                setDestinations((current) =>
                                  current.map((item) =>
                                    item.countryCode === destination.countryCode
                                      ? {
                                          ...item,
                                          shippingService: event.target.value,
                                          verified: false,
                                          enabled: false,
                                        }
                                      : item,
                                  ),
                                )
                              }
                            />
                          ) : (
                            (destination.shippingService ?? "—")
                          )}
                        </td>
                        <td>
                          {hasPermission("merchant:manage") ? (
                            <input
                              aria-label={`${destination.countryCode} INR shipping rate`}
                              inputMode="decimal"
                              value={destination.shippingPriceInr ?? ""}
                              onChange={(event) =>
                                setDestinations((current) =>
                                  current.map((item) =>
                                    item.countryCode === destination.countryCode
                                      ? {
                                          ...item,
                                          shippingPriceInr: event.target.value,
                                          verified: false,
                                          enabled: false,
                                        }
                                      : item,
                                  ),
                                )
                              }
                            />
                          ) : (
                            (destination.shippingPriceInr ?? "—")
                          )}
                        </td>
                        <td>
                          {hasPermission("merchant:manage") ? (
                            <textarea
                              aria-label={`${destination.countryCode} verification evidence`}
                              maxLength={500}
                              value={destination.verificationNote ?? ""}
                              onChange={(event) =>
                                setDestinations((current) =>
                                  current.map((item) =>
                                    item.countryCode === destination.countryCode
                                      ? {
                                          ...item,
                                          verificationNote: event.target.value,
                                          verified: false,
                                          enabled: false,
                                        }
                                      : item,
                                  ),
                                )
                              }
                            />
                          ) : (
                            destination.verificationNote || "Not recorded"
                          )}
                        </td>
                        <td>
                          {hasPermission("merchant:manage") ? (
                            <label>
                              <input
                                type="checkbox"
                                checked={destination.verified}
                                onChange={(event) => {
                                  if (
                                    event.target.checked &&
                                    !window.confirm(
                                      `Confirm that ${destination.countryCode} is an ISO country supported by Merchant Center, the business ships there, the currency rules are satisfied, and the checkout rate is accurate?`,
                                    )
                                  )
                                    return;
                                  setDestinations((current) =>
                                    current.map((item) =>
                                      item.countryCode ===
                                      destination.countryCode
                                        ? {
                                            ...item,
                                            verified: event.target.checked,
                                            enabled:
                                              event.target.checked &&
                                              item.enabled,
                                          }
                                        : item,
                                    ),
                                  );
                                }}
                              />{" "}
                              Verified
                            </label>
                          ) : destination.verified ? (
                            "Verified"
                          ) : (
                            "Unverified"
                          )}
                        </td>
                        <td>
                          {hasPermission("merchant:manage") ? (
                            <label>
                              <input
                                type="checkbox"
                                checked={destination.enabled}
                                disabled={!destination.verified}
                                onChange={(event) =>
                                  setDestinations((current) =>
                                    current.map((item) =>
                                      item.countryCode ===
                                      destination.countryCode
                                        ? {
                                            ...item,
                                            enabled: event.target.checked,
                                          }
                                        : item,
                                    ),
                                  )
                                }
                              />{" "}
                              {destination.enabled ? "Enabled" : "Disabled"}
                            </label>
                          ) : destination.enabled ? (
                            "Enabled"
                          ) : (
                            "Disabled"
                          )}
                        </td>
                        <td>
                          {destination.reconciliationError
                            ? `Reconciliation error: ${destination.reconciliationError}`
                            : destination.removalRequestedAt &&
                                !destination.removalCompletedAt
                              ? "Removal pending"
                              : destination.removalCompletedAt
                                ? `Removed ${new Date(destination.removalCompletedAt).toLocaleString()}`
                                : destination.reconciliationRequestedAt
                                  ? "Reconciliation pending"
                                  : destination.lastReconciledAt
                                    ? `Reconciled ${new Date(destination.lastReconciledAt).toLocaleString()}`
                                    : "Not reconciled"}
                        </td>
                        {hasPermission("merchant:manage") && (
                          <td style={{ whiteSpace: "nowrap" }}>
                            <button
                              className="btn btn-primary"
                              disabled={
                                busy ||
                                Boolean(
                                  destination.removalRequestedAt &&
                                  !destination.removalCompletedAt,
                                )
                              }
                              onClick={() =>
                                void run(() =>
                                  apiFetch(
                                    `/api/v1/admin/google-merchant/shipping-destinations/${destination.countryCode}`,
                                    {
                                      method: "PUT",
                                      body: JSON.stringify({
                                        shippingService:
                                          destination.shippingService?.trim() ||
                                          null,
                                        shippingPriceInr:
                                          destination.shippingPriceInr?.trim() ||
                                          null,
                                        verified: destination.verified,
                                        verificationNote:
                                          destination.verificationNote?.trim() ||
                                          null,
                                        enabled: destination.enabled,
                                      }),
                                    },
                                  ),
                                )
                              }
                            >
                              Save
                            </button>
                            <button
                              className="btn btn-secondary"
                              style={{ marginLeft: 6 }}
                              disabled={busy}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Request removal of ${destination.countryCode}? The destination stays recorded until every previously submitted product has been reconciled successfully.`,
                                  )
                                )
                                  void run(() =>
                                    apiFetch(
                                      `/api/v1/admin/google-merchant/shipping-destinations/${destination.countryCode}`,
                                      { method: "DELETE" },
                                    ),
                                  );
                              }}
                            >
                              Remove
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                    {!destinations.length && (
                      <tr>
                        <td colSpan={hasPermission("merchant:manage") ? 8 : 7}>
                          No international Merchant shipping destinations are
                          configured.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <div className="card" style={{ marginBottom: 18 }}>
            <h2>Queue counts</h2>
            <p>
              Pending: {overview.jobs.pending ?? 0} · Submitted to API:{" "}
              {overview.jobs.submitted ?? 0} · Failed:{" "}
              {overview.jobs.failed ?? 0} · Excluded:{" "}
              {overview.jobs.skipped ?? 0} · Processing:{" "}
              {overview.jobs.processing ?? 0}
            </p>
          </div>
          <div className="card">
            <h2>Products</h2>
            <div style={{ overflowX: "auto" }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Eligibility</th>
                    <th>Stock</th>
                    <th>Sync status</th>
                    <th>Last error</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((product) => (
                    <tr key={product.id}>
                      <td>
                        {product.title}
                        <small style={{ display: "block" }}>
                          /{product.slug}
                        </small>
                      </td>
                      <td>{product.eligible ? "Eligible" : "Excluded"}</td>
                      <td>{product.availability.replace("_", " ")}</td>
                      <td>
                        {product.job?.status ?? "Not queued"}
                        {product.job?.lastSubmittedAt ? (
                          <small style={{ display: "block" }}>
                            {new Date(
                              product.job.lastSubmittedAt,
                            ).toLocaleString()}
                          </small>
                        ) : null}
                      </td>
                      <td>{product.job?.lastError ?? "—"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button
                          className="btn btn-secondary"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const result = await apiFetch<{
                                data: ProductPreview;
                              }>(
                                `/api/v1/admin/google-merchant/products/${product.id}/dry-run`,
                                { method: "POST" },
                              );
                              setProductPreviews((current) => ({
                                ...current,
                                [product.id]: result.data,
                              }));
                            })
                          }
                        >
                          Preview
                        </button>
                        {hasPermission("merchant:manage") && (
                          <button
                            className="btn btn-primary"
                            disabled={busy}
                            style={{ marginLeft: 6 }}
                            onClick={() =>
                              void run(() =>
                                apiFetch(
                                  `/api/v1/admin/google-merchant/products/${product.id}/sync`,
                                  { method: "POST" },
                                ),
                              )
                            }
                          >
                            Sync
                          </button>
                        )}
                        {productPreviews[product.id] && (
                          <div style={{ marginTop: 8, minWidth: 240 }}>
                            <strong>Checkout shipping preview</strong>
                            {productPreviews[product.id].shippingPreview.map(
                              (shipping) => (
                                <small
                                  key={shipping.countryCode}
                                  style={{ display: "block" }}
                                >
                                  {shipping.countryCode}:{" "}
                                  {shipping.checkoutPriceInr} INR
                                  {shipping.countryCode !== "IN"
                                    ? ` (configured ${shipping.configuredPriceInr ?? "unset"} INR)`
                                    : ""}
                                  {shipping.message
                                    ? ` — ${shipping.message}`
                                    : ""}
                                </small>
                              ),
                            )}
                            {productPreviews[product.id].syncBlockedReason && (
                              <small
                                role="alert"
                                style={{ display: "block", color: "#9b1c1c" }}
                              >
                                Blocked:{" "}
                                {productPreviews[product.id].syncBlockedReason}
                              </small>
                            )}
                          </div>
                        )}
                        {product.google?.countryStatuses?.map((diagnostic) => (
                          <small
                            key={`${diagnostic.countryCode}-${diagnostic.reportingContext}`}
                            style={{ display: "block" }}
                          >
                            {diagnostic.countryCode} /{" "}
                            {diagnostic.reportingContext}: {diagnostic.status}
                          </small>
                        ))}
                        {product.google?.issues?.length ? (
                          <div style={{ marginTop: 8 }}>
                            {product.google.issues.map((issue, index) => (
                              <small
                                key={`${issue.code ?? "issue"}-${index}`}
                                style={{ display: "block" }}
                              >
                                Google {issue.severity ?? "issue"}
                                {issue.code ? ` (${issue.code})` : ""}
                                {issue.reportingContext
                                  ? ` / ${issue.reportingContext}`
                                  : ""}
                                {issue.attribute ? ` / ${issue.attribute}` : ""}
                                {`: ${issue.description ?? issue.detail ?? "Details unavailable"}`}
                                {` Affected countries: ${issue.applicableCountries?.join(", ") ?? "not specified"}.`}
                                {issue.documentation ? (
                                  <>
                                    {" "}
                                    <a
                                      href={issue.documentation}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      Resolution guide
                                    </a>
                                  </>
                                ) : null}
                              </small>
                            ))}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                  {!products.length && (
                    <tr>
                      <td colSpan={6}>No physical products found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card" style={{ marginTop: 18 }}>
            <h2>Google diagnostics</h2>
            {overview.products.length ? (
              <ul>
                {overview.products.map((item) => (
                  <li key={item.offerId}>
                    {item.offerId}: {item.status ?? "status unavailable"}{" "}
                    {item.issues ? JSON.stringify(item.issues) : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No Google approval status has been imported yet.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
