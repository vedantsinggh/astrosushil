"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "../../lib/api-client";
import { useAuth } from "../../lib/auth-context";
import { StatusBadge } from "../../components/StatusBadge";
import {
  paymentAmountLabel,
  paymentCheckMessage,
  paymentSyncConfirmation,
  type PaymentCheckStatus,
} from "../../lib/payment-search";

interface PendingPaymentOrder {
  id: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
  createdAt: string;
}

interface PaymentHealth {
  generatedAt: string;
  worker: { status: string; healthy: boolean; lastSeenAt: string | null };
  webhookInbox: {
    pendingCount: number;
    deadCount: number;
    oldestPendingAt: string | null;
  };
  stalePendingOrderCount: number;
  stalePendingOrders: PendingPaymentOrder[];
  latestDailyReconciliation: {
    status: string;
    businessDate: string;
    mismatchCount: number;
  } | null;
  automaticReconciliationEnabled: boolean;
}

interface PaymentSearchRow {
  id: string;
  orderNumber: string;
  invoiceNumber: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  amount: number;
  currency: string;
  paidAmountMinor: number | null;
  paidCurrency: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  createdAt: string;
  customer: { name: string | null; email: string; mobile: string | null };
  orderTypes: string[];
  automaticReconciliation: {
    attemptCount: number;
    lastCheckedAt: string | null;
    nextCheckAt: string | null;
    complete: boolean;
  };
  paymentAttempts: Array<{
    id: string;
    status: string;
    amountMinor: number;
    currency: string;
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    createdAt: string;
  }>;
  reconciliationHistory: Array<{
    id: string;
    action: string;
    details: string | null;
    createdAt: string;
  }>;
}

interface PaymentSearchResponse {
  items: PaymentSearchRow[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

interface PaymentActionResult {
  status: PaymentCheckStatus | "SYNCED" | "NO_CAPTURED_PAYMENT";
  paymentId?: string;
}

interface PaymentStatusCheckResponse {
  status: PaymentCheckStatus;
  paymentId?: string;
}

const STATUS_OPTIONS = [
  "ALL",
  "PENDING",
  "PAID",
  "FAILED",
  "AUTHORIZED",
  "CAPTURED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
  "CANCELLED",
] as const;

function formatDate(value: string | null): string {
  if (!value) return "Not available";
  return new Date(value).toLocaleString();
}

function syncResultMessage(result: PaymentActionResult): string {
  if (result.status === "SYNCED") {
    return `Captured payment verified and synchronized${result.paymentId ? ` (${result.paymentId})` : ""}.`;
  }
  if (result.status === "NO_CAPTURED_PAYMENT") {
    return "No captured payment was found. The order was not marked paid.";
  }
  return paymentCheckMessage({
    status: result.status as PaymentCheckStatus,
    paymentId: result.paymentId,
  });
}

export default function PaymentHealthPage() {
  const { hasPermission } = useAuth();
  const canReadPayments = hasPermission("payments:read");
  const canVerifyAndSync = hasPermission("payments:verify_sync");
  const [health, setHealth] = useState<PaymentHealth | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [status, setStatus] = useState<(typeof STATUS_OPTIONS)[number]>("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [searchResult, setSearchResult] =
    useState<PaymentSearchResponse | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setHealthError(null);
    try {
      setHealth(await apiFetch<PaymentHealth>("/api/v1/admin/payments/health"));
    } catch (error) {
      setHealthError(
        error instanceof Error
          ? error.message
          : "Could not load payment health.",
      );
    }
  }, []);

  const loadSearch = useCallback(
    async (requestedPage: number) => {
      if (isSearching) return;
      setIsSearching(true);
      setSearchError(null);
      const params = new URLSearchParams({
        query: searchText.trim(),
        status,
        page: String(requestedPage),
        pageSize: "20",
      });
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      try {
        const result = await apiFetch<PaymentSearchResponse>(
          `/api/v1/admin/payments/search?${params}`,
        );
        setSearchResult(result);
        setPage(requestedPage);
      } catch (error) {
        setSearchError(
          error instanceof Error ? error.message : "Could not search payments.",
        );
      } finally {
        setIsSearching(false);
      }
    },
    [from, isSearching, searchText, status, to],
  );

  const clearSearch = () => {
    setSearchText("");
    setStatus("ALL");
    setFrom("");
    setTo("");
    setSearchResult(null);
    setSearchError(null);
    setPage(1);
  };

  useEffect(() => {
    if (canReadPayments) void loadHealth();
  }, [canReadPayments, loadHealth]);

  const checkStatus = async (orderId: string) => {
    setBusyOrderId(orderId);
    setActionMessage(null);
    try {
      const result = await apiFetch<PaymentStatusCheckResponse>(
        `/api/v1/admin/payments/orders/${encodeURIComponent(orderId)}/check-status`,
      );
      setActionMessage(paymentCheckMessage(result));
      await loadSearch(page);
    } catch (error) {
      setActionMessage(
        `Verification failed: ${error instanceof Error ? error.message : "status check failed."}`,
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const verifyAndSync = async (orderId: string, orderNumber: string) => {
    if (!window.confirm(paymentSyncConfirmation(orderNumber))) return;
    setBusyOrderId(orderId);
    setActionMessage(null);
    try {
      const result = await apiFetch<PaymentActionResult>(
        `/api/v1/admin/payments/orders/${encodeURIComponent(orderId)}/verify-sync`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setActionMessage(syncResultMessage(result));
      await Promise.all([loadSearch(page), loadHealth()]);
    } catch (error) {
      setActionMessage(
        `Verification failed: ${error instanceof Error ? error.message : "payment sync failed."}`,
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  if (!canReadPayments) {
    return (
      <main>
        <div className="badge badge-danger">
          You do not have permission to view payment health.
        </div>
      </main>
    );
  }

  return (
    <main>
      <nav
        style={{
          marginBottom: "1rem",
          color: "var(--text-muted)",
          fontSize: "0.85rem",
        }}
      >
        <Link href="/dashboard">Admin</Link> / Payment Health
      </nav>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: "1rem",
          alignItems: "center",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <h1 className="page-title">Payment Health</h1>
          <p className="page-subtitle">
            Webhook delivery, worker status, reconciliation, and payment search.
          </p>
        </div>
        <button className="btn btn-secondary" onClick={() => void loadHealth()}>
          Refresh
        </button>
      </div>

      {healthError && (
        <div className="badge badge-danger" role="alert">
          {healthError}
        </div>
      )}
      {actionMessage && (
        <div className="card" role="status" style={{ marginBottom: "1rem" }}>
          {actionMessage}
        </div>
      )}
      {!health && !healthError && (
        <div className="card">Loading payment health…</div>
      )}

      {health && (
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "1rem",
            marginBottom: "1.5rem",
          }}
        >
          <div className="card">
            <h2>Background worker</h2>
            <StatusBadge
              status={health.worker.healthy ? "HEALTHY" : health.worker.status}
            />
            <p>Last heartbeat: {formatDate(health.worker.lastSeenAt)}</p>
          </div>
          <div className="card">
            <h2>Webhook inbox</h2>
            <p>
              Waiting or retrying:{" "}
              <strong>{health.webhookInbox.pendingCount}</strong>
            </p>
            <p>
              Dead-letter events:{" "}
              <strong>{health.webhookInbox.deadCount}</strong>
            </p>
            <p>
              Oldest pending: {formatDate(health.webhookInbox.oldestPendingAt)}
            </p>
          </div>
          <div className="card">
            <h2>Payment reconciliation</h2>
            <p>
              Automatic checks:{" "}
              <strong>
                {health.automaticReconciliationEnabled ? "Enabled" : "Disabled"}
              </strong>
            </p>
            <p>
              Stale pending orders:{" "}
              <strong>{health.stalePendingOrderCount}</strong>
            </p>
          </div>
          <div className="card">
            <h2>Latest daily summary</h2>
            <StatusBadge
              status={health.latestDailyReconciliation?.status ?? "NOT RUN"}
            />
            <p>
              Business date:{" "}
              {health.latestDailyReconciliation?.businessDate ??
                "Not available"}
            </p>
            <p>
              Mismatches: {health.latestDailyReconciliation?.mismatchCount ?? 0}
            </p>
          </div>
        </section>
      )}

      <section
        className="card"
        aria-labelledby="payment-search-heading"
        style={{ padding: "clamp(1rem, 2.5vw, 1.5rem)" }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "1rem",
            flexWrap: "wrap",
            marginBottom: "1rem",
          }}
        >
          <div>
            <h2 id="payment-search-heading" style={{ marginBottom: "0.3rem" }}>
              Search &amp; Verify Payment
            </h2>
            <p style={{ color: "var(--text-secondary)", margin: 0 }}>
              Search by order, Razorpay reference, invoice, or customer. Search
              results are never synchronized automatically.
            </p>
          </div>
          <span className="badge badge-info">
            Read only until you choose an action
          </span>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void loadSearch(1);
          }}
          style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
            gap: "0.75rem",
            marginBottom: "1.25rem",
            padding: "1rem",
            borderRadius: "var(--radius-md)",
            background: "var(--bg-subtle)",
          }}
        >
          <label style={{ gridColumn: "1 / -1", minWidth: 0 }}>
            Search payments
            <span
              style={{
                position: "relative",
                display: "block",
                marginTop: "0.35rem",
              }}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                style={{
                  position: "absolute",
                  left: "0.75rem",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                }}
              >
                <circle
                  cx="10.8"
                  cy="10.8"
                  r="6.8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <path
                  d="m16 16 4.5 4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <input
                className="input"
                style={{ paddingLeft: "2.5rem", width: "100%" }}
                value={searchText}
                maxLength={100}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Order ID, invoice, Razorpay ID, name, mobile, or email"
                aria-label="Search by order ID, invoice number, Razorpay IDs, customer name, mobile number, or email"
              />
            </span>
          </label>
          <label>
            Status
            <select
              className="input"
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as (typeof STATUS_OPTIONS)[number])
              }
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Created From
            <input
              className="input"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            Created To
            <input
              className="input"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <div
            style={{
              alignSelf: "end",
              display: "flex",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <button
              className="btn btn-primary"
              type="submit"
              disabled={isSearching}
            >
              {isSearching ? "Searching..." : "Search"}
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={clearSearch}
              disabled={isSearching}
            >
              Clear Filters
            </button>
          </div>
        </form>
        {searchError && (
          <p className="badge badge-danger" role="alert">
            {searchError}
          </p>
        )}
        {isSearching && (
          <div
            className="card"
            role="status"
            aria-live="polite"
            style={{ marginBottom: "1rem" }}
          >
            Searching payment records...
          </div>
        )}
        {!searchResult && !isSearching && !searchError && (
          <div
            style={{
              padding: "1.25rem",
              textAlign: "center",
              color: "var(--text-secondary)",
            }}
          >
            Enter a search term or choose filters, then select Search.
          </div>
        )}
        {searchResult && !isSearching && (
          <>
            <div
              style={{
                overflowX: "auto",
                border: "1px solid var(--border-color)",
                borderRadius: "var(--radius-md)",
              }}
            >
              <table className="table" style={{ width: "100%", minWidth: 920 }}>
                <thead>
                  <tr>
                    <th>Order / Customer</th>
                    <th>Type / Amount</th>
                    <th>Status / Razorpay</th>
                    <th>Automatic checks</th>
                    <th>Reconciliation history</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {searchResult.items.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>{order.orderNumber}</strong>
                        <br />
                        <small>Order ID: {order.id}</small>
                        <br />
                        <small>
                          Invoice: {order.invoiceNumber ?? "Not issued"}
                        </small>
                        <br />
                        {order.customer.name ?? "Name unavailable"}
                        <br />
                        <small>
                          {order.customer.email} ·{" "}
                          {order.customer.mobile ?? "No mobile"}
                        </small>
                      </td>
                      <td>
                        {order.orderTypes.join(", ") || "Order"}
                        <br />
                        <strong>
                          {paymentAmountLabel(
                            order.paidAmountMinor ?? order.amount,
                            order.paidCurrency ?? order.currency,
                          )}
                        </strong>
                        <br />
                        Created {formatDate(order.createdAt)}
                      </td>
                      <td>
                        <StatusBadge status={order.paymentStatus} />
                        <br />
                        <small>Order: {order.status}</small>
                        <br />
                        <small>
                          Razorpay order: {order.razorpayOrderId ?? "—"}
                        </small>
                        <br />
                        <small>
                          Razorpay payment: {order.razorpayPaymentId ?? "—"}
                        </small>
                      </td>
                      <td>
                        {order.automaticReconciliation.attemptCount} checks
                        <br />
                        Last:{" "}
                        {formatDate(
                          order.automaticReconciliation.lastCheckedAt,
                        )}
                        <br />
                        Next:{" "}
                        {formatDate(order.automaticReconciliation.nextCheckAt)}
                        <br />
                        {order.automaticReconciliation.complete
                          ? "Complete"
                          : "Open"}
                      </td>
                      <td>
                        {order.reconciliationHistory.length === 0
                          ? "No manual history"
                          : order.reconciliationHistory.map((entry) => (
                              <div key={entry.id}>
                                <small>
                                  {entry.action} · {formatDate(entry.createdAt)}
                                  <br />
                                  {entry.details}
                                </small>
                              </div>
                            ))}
                        {order.paymentAttempts.map((attempt) => (
                          <div key={attempt.id}>
                            <small>
                              Attempt {attempt.status} ·{" "}
                              {attempt.gatewayPaymentId ??
                                attempt.gatewayOrderId ??
                                "—"}
                            </small>
                          </div>
                        ))}
                      </td>
                      <td>
                        <button
                          className="btn btn-secondary"
                          disabled={busyOrderId !== null || isSearching}
                          onClick={() => void checkStatus(order.id)}
                        >
                          Check Payment Status
                        </button>
                        <br />
                        {canVerifyAndSync && (
                          <button
                            className="btn btn-primary"
                            disabled={busyOrderId !== null || isSearching}
                            onClick={() =>
                              void verifyAndSync(order.id, order.orderNumber)
                            }
                          >
                            Verify &amp; Sync Payment
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {searchResult.items.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        style={{ textAlign: "center", padding: "1.5rem" }}
                      >
                        No matching payment orders. Adjust the search or filters
                        and try again.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: "1rem",
              }}
            >
              <span>{searchResult.pagination.total} payment orders</span>
              <div>
                <button
                  className="btn btn-secondary"
                  disabled={page <= 1 || isSearching}
                  onClick={() => void loadSearch(page - 1)}
                >
                  Previous
                </button>{" "}
                <span>
                  Page {page} of{" "}
                  {Math.max(1, searchResult.pagination.totalPages)}
                </span>{" "}
                <button
                  className="btn btn-secondary"
                  disabled={
                    page >= searchResult.pagination.totalPages || isSearching
                  }
                  onClick={() => void loadSearch(page + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {health && (
        <section className="card" style={{ marginTop: "1.5rem" }}>
          <h2>Stale pending orders</h2>
          <p>
            Verify &amp; Sync checks the gateway and synchronizes only an exact
            captured payment. It never creates or captures a payment.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="table" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Amount</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {health.stalePendingOrders.map((order) => (
                  <tr key={order.id}>
                    <td>{order.razorpayOrderId}</td>
                    <td>{paymentAmountLabel(order.amount, order.currency)}</td>
                    <td>{formatDate(order.createdAt)}</td>
                    <td>
                      {canVerifyAndSync ? (
                        <button
                          className="btn btn-secondary"
                          disabled={busyOrderId !== null}
                          onClick={() => void verifyAndSync(order.id, order.id)}
                        >
                          Verify &amp; Sync Payment
                        </button>
                      ) : (
                        "Read only"
                      )}
                    </td>
                  </tr>
                ))}
                {health.stalePendingOrders.length === 0 && (
                  <tr>
                    <td colSpan={4}>No stale pending orders.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>
            Updated {formatDate(health.generatedAt)}
          </p>
        </section>
      )}
    </main>
  );
}
