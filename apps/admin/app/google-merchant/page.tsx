'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-context';

type Overview = { enabled: boolean; dryRun: boolean; accountId: string; dataSourceConfigured: boolean; connection: string; paused: boolean; eligible: number; outOfStock: number; jobs: Record<string, number>; products: Array<{ offerId: string; status?: string; issues?: unknown; fetchedAt: string }> };
type Product = { id: string; title: string; slug: string; eligible: boolean; availability: string; job: null | { status: string; attempts: number; lastError?: string; lastSubmittedAt?: string } };

export default function GoogleMerchantPage() {
  const { hasPermission } = useAuth();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const [o, p] = await Promise.all([
        apiFetch<{ data: Overview }>('/api/v1/admin/google-merchant'),
        apiFetch<{ data: Product[] }>('/api/v1/admin/google-merchant/products'),
      ]);
      setOverview(o.data); setProducts(p.data); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load Merchant status'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (action: () => Promise<unknown>) => { setBusy(true); setError(''); try { await action(); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); } finally { setBusy(false); } };
  if (!hasPermission('merchant:read')) return <div className="card"><h1>Google Merchant Center</h1><p>Your role does not have permission to view Merchant synchronization.</p></div>;

  return <div>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'start', flexWrap: 'wrap' }}>
      <div><h1 className="page-title">Google Merchant Center</h1><p className="page-subtitle">India product feed and synchronization controls</p></div>
      <button className="btn btn-secondary" onClick={() => void load()}>Refresh status</button>
    </div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    {overview && <>
      <div className="card" style={{ marginBottom: 18 }}>
        <h2>Connection and safety</h2>
        <p>Account {overview.accountId} · credentials {overview.connection} · data source {overview.dataSourceConfigured ? 'configured' : 'not configured'}</p>
        <p>Merchant writes: <strong>{overview.enabled ? 'enabled' : 'disabled'}</strong> · Mode: <strong>{overview.dryRun ? 'dry run' : 'live submission'}</strong> · Queue: <strong>{overview.paused ? 'paused' : 'running'}</strong></p>
        <p>Eligible physical products: {overview.eligible} · Out of stock: {overview.outOfStock}. Submitted means accepted by the API; Google approval is reported separately when status data is available.</p>
        {hasPermission('merchant:manage') && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={busy} onClick={() => { if (window.confirm(`Queue all eligible physical products (${overview.eligible}) for Merchant sync?`)) void run(() => apiFetch('/api/v1/admin/google-merchant/sync', { method: 'POST', body: JSON.stringify({ confirm: true }) })); }}>Bulk sync…</button>
          <button className="btn btn-secondary" disabled={busy} onClick={() => void run(() => apiFetch('/api/v1/admin/google-merchant/retry-failed', { method: 'POST' }))}>Retry failed</button>
          <button className="btn btn-secondary" disabled={busy || !overview.enabled || overview.dryRun} onClick={() => void run(() => apiFetch('/api/v1/admin/google-merchant/refresh-status', { method: 'POST' }))}>Refresh Google approval status</button>
          <button className="btn btn-secondary" disabled={busy} onClick={() => void run(() => apiFetch('/api/v1/admin/google-merchant/pause', { method: 'PUT', body: JSON.stringify({ paused: !overview.paused }) }))}>{overview.paused ? 'Resume' : 'Pause'} synchronization</button>
        </div>}
      </div>
      <div className="card" style={{ marginBottom: 18 }}><h2>Queue counts</h2><p>Pending: {overview.jobs.pending ?? 0} · Submitted to API: {overview.jobs.submitted ?? 0} · Failed: {overview.jobs.failed ?? 0} · Excluded: {overview.jobs.skipped ?? 0} · Processing: {overview.jobs.processing ?? 0}</p></div>
      <div className="card"><h2>Products</h2><div style={{ overflowX: 'auto' }}><table className="admin-table"><thead><tr><th>Product</th><th>Eligibility</th><th>Stock</th><th>Sync status</th><th>Last error</th><th>Actions</th></tr></thead><tbody>
        {products.map((product) => <tr key={product.id}><td>{product.title}<small style={{ display: 'block' }}>/{product.slug}</small></td><td>{product.eligible ? 'Eligible' : 'Excluded'}</td><td>{product.availability.replace('_', ' ')}</td><td>{product.job?.status ?? 'Not queued'}{product.job?.lastSubmittedAt ? <small style={{ display: 'block' }}>{new Date(product.job.lastSubmittedAt).toLocaleString()}</small> : null}</td><td>{product.job?.lastError ?? '—'}</td><td style={{ whiteSpace: 'nowrap' }}><button className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => { const result = await apiFetch<{ data: { product: unknown; eligible: boolean } }>(`/api/v1/admin/google-merchant/products/${product.id}/dry-run`, { method: 'POST' }); window.alert(JSON.stringify(result.data, null, 2)); })}>Preview</button>{hasPermission('merchant:manage') && <button className="btn btn-primary" disabled={busy} style={{ marginLeft: 6 }} onClick={() => void run(() => apiFetch(`/api/v1/admin/google-merchant/products/${product.id}/sync`, { method: 'POST' }))}>Sync</button>}</td></tr>)}
        {!products.length && <tr><td colSpan={6}>No physical products found.</td></tr>}
      </tbody></table></div></div>
      <div className="card" style={{ marginTop: 18 }}><h2>Google diagnostics</h2>{overview.products.length ? <ul>{overview.products.map((item) => <li key={item.offerId}>{item.offerId}: {item.status ?? 'status unavailable'} {item.issues ? JSON.stringify(item.issues) : ''}</li>)}</ul> : <p>No Google approval status has been imported yet.</p>}</div>
    </>}
  </div>;
}
