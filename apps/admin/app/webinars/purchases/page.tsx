'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage } from '../../../lib/api/uploads';
import { formatPaise } from '../../../lib/api/catalogue';
import {
  AdminWebinarItem,
  AdminWebinarPurchaseItem,
  PaginationMeta,
  fetchAdminWebinars,
  fetchWebinarPurchases,
} from '../../../lib/api/webinars';
import {
  Breadcrumbs,
  EmptyRow,
  Notice,
  PageHeader,
  Pagination,
  PermissionGate,
  SkeletonRows,
  labelStyle,
} from '../../../components/catalogue/ui';

function WebinarPurchasesView() {
  const [items, setItems] = useState<AdminWebinarPurchaseItem[]>([]);
  const [webinars, setWebinars] = useState<AdminWebinarItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 20, total: 0, totalPages: 1 });

  const [webinarFilter, setWebinarFilter] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [entitlementStatus, setEntitlementStatus] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAdminWebinars({ page: 1, limit: 100 })
      .then((res) => setWebinars(res.items))
      .catch(() => {});
  }, []);

  const load = useCallback(
    async (page: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchWebinarPurchases({
          page,
          limit: 20,
          webinarId: webinarFilter,
          paymentStatus,
          entitlementStatus,
          from: fromDate,
          to: toDate,
        });
        setItems(res.items);
        setPagination(res.pagination);
      } catch (err) {
        setError(apiErrorMessage(err, 'Failed to load webinar purchases'));
      } finally {
        setLoading(false);
      }
    },
    [webinarFilter, paymentStatus, entitlementStatus, fromDate, toDate]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Webinar Management', href: '/webinars' }, { label: 'Purchases & Access' }]} />
      <PageHeader
        title="Webinar Purchases & Access"
        subtitle="Inspect verified webinar orders and user entitlement status. Access is granted only via verified payments."
      />

      {error && <Notice kind="error">{error}</Notice>}

      <div className="card" style={{ marginBottom: '1.5rem', padding: '1.25rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <div>
            <label htmlFor="purchase-filter-webinar" style={labelStyle}>Webinar</label>
            <select
              id="purchase-filter-webinar"
              className="input-control"
              value={webinarFilter}
              onChange={(e) => setWebinarFilter(e.target.value)}
            >
              <option value="">All Webinars</option>
              {webinars.map((w) => (
                <option key={w.id} value={w.id}>{w.title}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="purchase-filter-payment" style={labelStyle}>Payment Status</label>
            <select
              id="purchase-filter-payment"
              className="input-control"
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value)}
            >
              <option value="">All Payment Statuses</option>
              <option value="CAPTURED">Captured</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
              <option value="REFUNDED">Refunded</option>
              <option value="PARTIALLY_REFUNDED">Partially Refunded</option>
            </select>
          </div>

          <div>
            <label htmlFor="purchase-filter-entitlement" style={labelStyle}>Entitlement</label>
            <select
              id="purchase-filter-entitlement"
              className="input-control"
              value={entitlementStatus}
              onChange={(e) => setEntitlementStatus(e.target.value)}
            >
              <option value="">All Entitlements</option>
              <option value="ACTIVE">Active</option>
              <option value="REVOKED">Revoked</option>
              <option value="EXPIRED">Expired</option>
            </select>
          </div>

          <div>
            <label htmlFor="purchase-filter-from" style={labelStyle}>From Date</label>
            <input
              id="purchase-filter-from"
              type="date"
              className="input-control"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="purchase-filter-to" style={labelStyle}>To Date</label>
            <input
              id="purchase-filter-to"
              type="date"
              className="input-control"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="table-container">
          <table className="admin-table">
          <thead>
            <tr>
              <th>Webinar</th>
              <th>User</th>
              <th>Payment Reference</th>
              <th>Amount</th>
              <th>Payment Status</th>
              <th>Entitlement</th>
              <th>Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <SkeletonRows columns={7} rows={5} />
            ) : items.length === 0 ? (
              <EmptyRow columns={7}>No webinar purchases found.</EmptyRow>
            ) : (
              items.map((p) => (
                <tr key={p.orderId}>
                  <td style={{ fontWeight: 600 }}>{p.webinarTitle}</td>
                  <td>
                    <div>{p.user.fullName || 'Customer'}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {p.user.email || p.user.phoneNumber || p.user.id}
                    </div>
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>{p.paymentReference}</td>
                  <td>{formatPaise(p.amountPaise)}</td>
                  <td>
                    <span
                      className={`badge ${
                        p.paymentStatus === 'CAPTURED'
                          ? 'badge-success'
                          : p.paymentStatus === 'FAILED' || p.paymentStatus === 'REFUNDED'
                            ? 'badge-danger'
                            : 'badge-warning'
                      }`}
                    >
                      {p.paymentStatus}
                    </span>
                  </td>
                  <td>
                    {p.entitlementStatus ? (
                      <span
                        className={`badge ${
                          p.entitlementStatus === 'ACTIVE' ? 'badge-success' : 'badge-danger'
                        }`}
                      >
                        {p.entitlementStatus}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>None</span>
                    )}
                  </td>
                  <td style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                    {new Date(p.purchasedAt).toLocaleString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          </table>
        </div>
      </div>

      <Pagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        total={pagination.total}
        noun="purchases"
        onPage={(p) => load(p)}
      />
    </div>
  );
}

export default function WebinarPurchasesPage() {
  return (
    <PermissionGate permission="webinars:read">
      <WebinarPurchasesView />
    </PermissionGate>
  );
}
