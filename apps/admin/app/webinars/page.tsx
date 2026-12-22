'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../lib/auth-context';
import { apiErrorMessage } from '../../lib/api/uploads';
import { formatPaise } from '../../lib/api/catalogue';
import {
  AdminWebinarItem,
  PaginationMeta,
  WebinarDashboardStats,
  cancelWebinar,
  deleteWebinar,
  fetchAdminWebinars,
  fetchWebinarStats,
  publishWebinar,
  unpublishWebinar,
} from '../../lib/api/webinars';
import {
  Breadcrumbs,
  ConfirmDialog,
  EmptyRow,
  Notice,
  PageHeader,
  Pagination,
  PermissionGate,
  SkeletonRows,
  labelStyle,
  smallButton,
} from '../../components/catalogue/ui';

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card" style={{ padding: '1rem' }}>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>{label}</div>
      <div style={{ fontSize: '1.45rem', fontWeight: 700 }}>{value}</div>
    </div>
  );
}

function WebinarsDashboardAndList() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('webinars:create');
  const canUpdate = hasPermission('webinars:update');
  const canDelete = hasPermission('webinars:delete');

  const [stats, setStats] = useState<WebinarDashboardStats | null>(null);
  const [items, setItems] = useState<AdminWebinarItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 20, total: 0, totalPages: 1 });

  const [search, setSearch] = useState('');
  const [pubFilter, setPubFilter] = useState('');
  const [lifecycleFilter, setLifecycleFilter] = useState('');
  const [accessFilter, setAccessFilter] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [confirmAction, setConfirmAction] = useState<{
    kind: 'delete' | 'cancel';
    webinar: AdminWebinarItem;
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    const saved = new URLSearchParams(window.location.search).get('saved');
    if (saved === 'created') setMessage('Webinar created successfully.');
    if (saved === 'updated') setMessage('Webinar updated successfully.');
  }, []);

  const loadAll = useCallback(
    async (page: number) => {
      setIsLoading(true);
      setError(null);
      try {
        const [statsRes, listRes] = await Promise.all([
          fetchWebinarStats(),
          fetchAdminWebinars({
            page,
            limit: 20,
            search: search.trim(),
            publicationStatus: pubFilter,
            lifecycleStatus: lifecycleFilter,
            accessType: accessFilter,
          }),
        ]);
        setStats(statsRes);
        setItems(listRes.items);
        setPagination(listRes.pagination);
      } catch (err) {
        setError(apiErrorMessage(err, 'Failed to load webinars'));
      } finally {
        setIsLoading(false);
      }
    },
    [search, pubFilter, lifecycleFilter, accessFilter]
  );

  useEffect(() => {
    const t = setTimeout(() => loadAll(1), 250);
    return () => clearTimeout(t);
  }, [loadAll]);

  const handleTogglePublish = async (w: AdminWebinarItem) => {
    setError(null);
    setMessage(null);
    try {
      if (w.publicationStatus === 'PUBLISHED') {
        await unpublishWebinar(w.id);
        setMessage(`Unpublished "${w.title}".`);
      } else {
        await publishWebinar(w.id);
        setMessage(`Published "${w.title}".`);
      }
      await loadAll(pagination.page);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to update publication status'));
    }
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setActionBusy(true);
    setError(null);
    try {
      if (confirmAction.kind === 'cancel') {
        await cancelWebinar(confirmAction.webinar.id);
        setMessage(`Cancelled "${confirmAction.webinar.title}".`);
      } else {
        const res = await deleteWebinar(confirmAction.webinar.id);
        setMessage(
          res.archived
            ? `Archived "${confirmAction.webinar.title}" (has existing entitlements).`
            : `Deleted "${confirmAction.webinar.title}".`
        );
      }
      setConfirmAction(null);
      await loadAll(pagination.page);
    } catch (err) {
      setError(apiErrorMessage(err, 'Action failed'));
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Webinar Management' }, { label: 'All Webinars' }]} />
      <PageHeader
        title="Webinar Management"
        subtitle="Overview dashboard and searchable webinar catalogue."
        actions={
          canCreate && (
            <Link href="/webinars/new" className="btn btn-primary">
              + Create Webinar
            </Link>
          )
        }
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      {/* Dashboard Overview Stats */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
          gap: '0.85rem',
          marginBottom: '1.25rem',
        }}
      >
        <StatCard label="Total Webinars" value={stats?.totalWebinars ?? '—'} />
        <StatCard label="Published" value={stats?.publishedWebinars ?? '—'} />
        <StatCard label="Upcoming" value={stats?.upcomingWebinars ?? '—'} />
        <StatCard label="Live" value={stats?.liveWebinars ?? '—'} />
        <StatCard label="Completed" value={stats?.completedWebinars ?? '—'} />
        <StatCard label="Cancelled" value={stats?.cancelledWebinars ?? '—'} />
        <StatCard label="Paid Purchases" value={stats?.totalPaidPurchases ?? '—'} />
        <StatCard label="Webinar Revenue" value={stats ? formatPaise(stats.totalRevenuePaise) : '—'} />
        <StatCard label="Recordings" value={stats?.availableRecordings ?? '—'} />
      </div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: '1.5rem', padding: '1.25rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <div style={{ gridColumn: 'span 2' }}>
            <label htmlFor="webinar-filter-search" style={labelStyle}>Search</label>
            <input
              id="webinar-filter-search"
              type="text"
              className="input-control"
              placeholder="Search title, description, or speaker…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="webinar-filter-pub" style={labelStyle}>Publication</label>
            <select
              id="webinar-filter-pub"
              className="input-control"
              value={pubFilter}
              onChange={(e) => setPubFilter(e.target.value)}
            >
              <option value="">All Publication</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
          <div>
            <label htmlFor="webinar-filter-lifecycle" style={labelStyle}>Lifecycle</label>
            <select
              id="webinar-filter-lifecycle"
              className="input-control"
              value={lifecycleFilter}
              onChange={(e) => setLifecycleFilter(e.target.value)}
            >
              <option value="">All Lifecycle</option>
              <option value="SCHEDULED">Scheduled</option>
              <option value="LIVE">Live</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <div>
            <label htmlFor="webinar-filter-access" style={labelStyle}>Access Type</label>
            <select
              id="webinar-filter-access"
              className="input-control"
              value={accessFilter}
              onChange={(e) => setAccessFilter(e.target.value)}
            >
              <option value="">Free & Paid</option>
              <option value="FREE">Free</option>
              <option value="PAID">Paid</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card">
        <div className="table-container">
          <table className="admin-table">
          <thead>
            <tr>
              <th>Thumbnail</th>
              <th>Title</th>
              <th>Speaker</th>
              <th>Scheduled</th>
              <th>Duration</th>
              <th>Type</th>
              <th>Price</th>
              <th>Publication</th>
              <th>Lifecycle</th>
              <th>Purchases</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <SkeletonRows columns={11} rows={5} />
            ) : items.length === 0 ? (
              <EmptyRow columns={11}>No webinars found matching your filters.</EmptyRow>
            ) : (
              items.map((w) => (
                <tr key={w.id}>
                  <td>
                    {w.bannerImageUrl ? (
                      <img
                        src={w.bannerImageUrl}
                        alt={w.title}
                        style={{ width: 56, height: 34, objectFit: 'cover', borderRadius: 4 }}
                      />
                    ) : (
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>—</span>
                    )}
                  </td>
                  <td>
                    <Link href={`/webinars/${w.id}`} style={{ fontWeight: 600 }}>
                      {w.title}
                    </Link>
                  </td>
                  <td>{w.speakerName}</td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '0.82rem' }}>
                    {new Date(w.scheduledStartAt).toLocaleString()}
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{w.timezone}</div>
                  </td>
                  <td>{w.durationMinutes} min</td>
                  <td>
                    <span className={`badge ${w.accessType === 'FREE' ? 'badge-success' : 'badge-info'}`}>
                      {w.accessType}
                    </span>
                  </td>
                  <td>{w.accessType === 'FREE' ? 'Free' : formatPaise(w.pricePaise)}</td>
                  <td>
                    <span className={`badge ${w.publicationStatus === 'PUBLISHED' ? 'badge-success' : 'badge-warning'}`}>
                      {w.publicationStatus}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        w.lifecycleStatus === 'CANCELLED'
                          ? 'badge-danger'
                          : w.lifecycleStatus === 'LIVE'
                            ? 'badge-success'
                            : 'badge-info'
                      }`}
                    >
                      {w.lifecycleStatus}
                    </span>
                  </td>
                  <td>{w.entitlementCount}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <Link href={`/webinars/${w.id}`} className="btn btn-secondary" style={smallButton}>
                        View / Edit
                      </Link>
                      {canUpdate && w.publicationStatus !== 'ARCHIVED' && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={smallButton}
                          onClick={() => handleTogglePublish(w)}
                        >
                          {w.publicationStatus === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                        </button>
                      )}
                      {canUpdate && (w.lifecycleStatus === 'SCHEDULED' || w.lifecycleStatus === 'LIVE') && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={smallButton}
                          onClick={() => setConfirmAction({ kind: 'cancel', webinar: w })}
                        >
                          Cancel
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="btn btn-danger"
                          style={smallButton}
                          onClick={() => setConfirmAction({ kind: 'delete', webinar: w })}
                        >
                          Delete
                        </button>
                      )}
                    </div>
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
        noun="webinars"
        onPage={(p) => loadAll(p)}
      />

      {confirmAction && (
        <ConfirmDialog
          title={confirmAction.kind === 'cancel' ? 'Cancel Webinar?' : 'Delete Webinar?'}
          confirmLabel={confirmAction.kind === 'cancel' ? 'Cancel Webinar' : 'Delete'}
          danger
          busy={actionBusy}
          onConfirm={handleConfirm}
          onCancel={() => setConfirmAction(null)}
        >
          {confirmAction.kind === 'cancel'
            ? `Are you sure you want to cancel "${confirmAction.webinar.title}"? Cancelled webinars cannot be published or purchased.`
            : `Are you sure you want to delete "${confirmAction.webinar.title}"? If it has existing entitlements, it will be archived instead.`}
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function WebinarsPage() {
  return (
    <PermissionGate permission="webinars:read">
      <WebinarsDashboardAndList />
    </PermissionGate>
  );
}
