'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-context';
import { StatusBadge } from '../../components/StatusBadge';

interface PendingPaymentOrder {
  id: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
  createdAt: string;
}

interface PaymentHealth {
  generatedAt: string;
  worker: {
    status: string;
    healthy: boolean;
    lastSeenAt: string | null;
  };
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

interface VerifySyncResult {
  status: string;
  paymentId?: string;
}

function formatDate(value: string | null): string {
  if (!value) return 'Not available';
  return new Date(value).toLocaleString();
}

export default function PaymentHealthPage() {
  const { hasPermission } = useAuth();
  const canVerifyAndSync = hasPermission('payments:verify_sync');
  const [health, setHealth] = useState<PaymentHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setError(null);
    try {
      const result = await apiFetch<PaymentHealth>('/api/v1/admin/payments/health');
      setHealth(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load payment health.');
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const verifyAndSync = async (orderId: string) => {
    setBusyOrderId(orderId);
    setActionMessage(null);
    try {
      const result = await apiFetch<VerifySyncResult>(`/api/v1/admin/payments/orders/${orderId}/verify-sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setActionMessage(`Verification result: ${result.status}${result.paymentId ? ` (${result.paymentId})` : ''}`);
      await loadHealth();
    } catch (actionError) {
      setActionMessage(actionError instanceof Error ? actionError.message : 'Verification failed.');
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <main>
      <nav style={{ marginBottom: '1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
        <Link href="/dashboard">Admin</Link> / Payment Health
      </nav>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h1 className="page-title">Payment Health</h1>
          <p className="page-subtitle">Webhook delivery, worker status, stale orders, and daily reconciliation.</p>
        </div>
        <button className="btn btn-secondary" onClick={() => void loadHealth()}>Refresh</button>
      </div>

      {error && <div className="badge badge-danger" style={{ display: 'block', padding: '1rem', marginBottom: '1rem' }}>{error}</div>}
      {actionMessage && <div className="card" role="status" style={{ marginBottom: '1rem' }}>{actionMessage}</div>}
      {!health && !error && <div className="card">Loading payment health…</div>}

      {health && (
        <>
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
            <div className="card">
              <h2>Background worker</h2>
              <StatusBadge status={health.worker.healthy ? 'HEALTHY' : health.worker.status} />
              <p>Last heartbeat: {formatDate(health.worker.lastSeenAt)}</p>
            </div>
            <div className="card">
              <h2>Webhook inbox</h2>
              <p>Waiting or retrying: <strong>{health.webhookInbox.pendingCount}</strong></p>
              <p>Dead-letter events: <strong>{health.webhookInbox.deadCount}</strong></p>
              <p>Oldest pending: {formatDate(health.webhookInbox.oldestPendingAt)}</p>
            </div>
            <div className="card">
              <h2>Payment reconciliation</h2>
              <p>Automatic checks: <strong>{health.automaticReconciliationEnabled ? 'Enabled' : 'Disabled'}</strong></p>
              <p>Stale pending orders: <strong>{health.stalePendingOrderCount}</strong></p>
            </div>
            <div className="card">
              <h2>Latest daily summary</h2>
              <StatusBadge status={health.latestDailyReconciliation?.status ?? 'NOT RUN'} />
              <p>Business date: {health.latestDailyReconciliation?.businessDate ?? 'Not available'}</p>
              <p>Mismatches: {health.latestDailyReconciliation?.mismatchCount ?? 0}</p>
            </div>
          </section>

          <section className="card">
            <h2>Stale pending orders</h2>
            <p>Verification reads Razorpay state and only queues an exact captured payment. It never creates or captures a payment.</p>
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%' }}>
                <thead><tr><th>Order</th><th>Amount</th><th>Created</th><th>Action</th></tr></thead>
                <tbody>
                  {health.stalePendingOrders.map((order) => (
                    <tr key={order.id}>
                      <td>{order.razorpayOrderId}</td>
                      <td>{(order.amount / 100).toFixed(2)} {order.currency}</td>
                      <td>{formatDate(order.createdAt)}</td>
                      <td>
                        {canVerifyAndSync ? (
                          <button className="btn btn-secondary" disabled={busyOrderId === order.id} onClick={() => void verifyAndSync(order.id)}>
                            {busyOrderId === order.id ? 'Checking…' : 'Verify & Sync Payment'}
                          </button>
                        ) : 'Read only'}
                      </td>
                    </tr>
                  ))}
                  {health.stalePendingOrders.length === 0 && <tr><td colSpan={4}>No stale pending orders.</td></tr>}
                </tbody>
              </table>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Updated {formatDate(health.generatedAt)}</p>
          </section>
        </>
      )}
    </main>
  );
}
