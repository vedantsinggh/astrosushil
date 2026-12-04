'use client';

import React, { useEffect, useState } from 'react';
import { apiErrorMessage } from '../../../lib/api/uploads';
import { formatPaise } from '../../../lib/api/catalogue';
import { WebinarAnalyticsData, fetchWebinarAnalytics } from '../../../lib/api/webinars';
import { Breadcrumbs, Notice, PageHeader, PermissionGate } from '../../../components/catalogue/ui';

function WebinarAnalyticsView() {
  const [data, setData] = useState<WebinarAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchWebinarAnalytics()
      .then(setData)
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load webinar analytics')))
      .finally(() => setLoading(false));
  }, []);

  const maxRevenue = data?.revenueByWebinar.reduce((m, w) => Math.max(m, w.revenuePaise), 1) ?? 1;

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Webinar Management', href: '/webinars' }, { label: 'Analytics' }]} />
      <PageHeader
        title="Webinar Analytics"
        subtitle="Revenue and purchase metrics computed strictly from verified, captured payments."
      />

      {error && <Notice kind="error">{error}</Notice>}

      {loading ? (
        <div className="card">
          <div className="skeleton" style={{ height: '180px' }} />
        </div>
      ) : data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Summary cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem' }}>
            <div className="card">
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Verified Purchases</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{data.summary.totalPurchases}</div>
            </div>
            <div className="card">
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Verified Revenue</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{formatPaise(data.summary.totalRevenuePaise)}</div>
            </div>
            <div className="card">
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Free vs Paid Webinars</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>
                {data.summary.freeCount} Free / {data.summary.paidCount} Paid
              </div>
            </div>
            <div className="card">
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Completed With Recordings</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>
                {data.summary.completedWithRecordings} / {data.summary.completedTotal}
              </div>
            </div>
          </div>

          {/* Revenue by Webinar */}
          <div className="card">
            <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '0.85rem' }}>
              Most Purchased & Revenue by Webinar
            </h2>
            {data.revenueByWebinar.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>No verified paid webinar purchases yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {data.revenueByWebinar.map((row) => (
                  <div key={row.webinarId}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '0.2rem' }}>
                      <span style={{ fontWeight: 600 }}>{row.title}</span>
                      <span>{row.purchases} purchases · {formatPaise(row.revenuePaise)}</span>
                    </div>
                    <div style={{ height: 8, background: 'var(--bg-main)', borderRadius: 4, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.max(4, Math.round((row.revenuePaise / maxRevenue) * 100))}%`,
                          height: '100%',
                          background: 'var(--accent-primary, #6366f1)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Revenue Over Time */}
          <div className="card">
            <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '0.85rem' }}>Revenue Over Time</h2>
            {data.revenueOverTime.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>No daily revenue data yet.</p>
            ) : (
              <div className="table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Verified Purchases</th>
                      <th>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.revenueOverTime.map((d) => (
                      <tr key={d.date}>
                        <td>{d.date}</td>
                        <td>{d.purchases}</td>
                        <td>{formatPaise(d.revenuePaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function WebinarAnalyticsPage() {
  return (
    <PermissionGate permission="webinars:read">
      <WebinarAnalyticsView />
    </PermissionGate>
  );
}
