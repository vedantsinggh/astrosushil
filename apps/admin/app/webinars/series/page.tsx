'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { apiErrorMessage } from '../../../lib/api/uploads';
import {
  AdminWebinarItem,
  AdminWebinarSeriesItem,
  addSeriesSession,
  createSeries,
  deleteSeries,
  fetchAdminSeries,
  fetchAdminWebinars,
  publishSeries,
  removeSeriesSession,
  reorderSeriesSessions,
  unpublishSeries,
  updateSeries,
} from '../../../lib/api/webinars';
import {
  Breadcrumbs,
  ConfirmDialog,
  Notice,
  PageHeader,
  PermissionGate,
  labelStyle,
  smallButton,
} from '../../../components/catalogue/ui';
import { UploadField, UploadedFileRef } from '../../../components/uploads/UploadField';

function SeriesManagementView() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('webinars:create');
  const canUpdate = hasPermission('webinars:update');
  const canDelete = hasPermission('webinars:delete');

  const [seriesList, setSeriesList] = useState<AdminWebinarSeriesItem[]>([]);
  const [webinars, setWebinars] = useState<AdminWebinarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Create / Edit series form state
  const [editing, setEditing] = useState<AdminWebinarSeriesItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [banner, setBanner] = useState<UploadedFileRef | null>(null);
  const [saving, setSaving] = useState(false);

  // Add session state per series
  const [selectedWebinarBySeries, setSelectedWebinarBySeries] = useState<Record<string, string>>({});
  const [deletingSeries, setDeletingSeries] = useState<AdminWebinarSeriesItem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, wRes] = await Promise.all([
        fetchAdminSeries({ page: 1, limit: 50 }),
        fetchAdminWebinars({ page: 1, limit: 100 }),
      ]);
      setSeriesList(sRes.items);
      setWebinars(wRes.items);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load webinar series'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setBanner(null);
  };

  const startEdit = (s: AdminWebinarSeriesItem) => {
    setEditing(s);
    setTitle(s.title);
    setDescription(s.description);
    setBanner(s.bannerImageUrl || s.bannerImageKey ? { url: s.bannerImageUrl, key: s.bannerImageKey } : null);
  };

  const handleSaveSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        bannerImageUrl: banner?.url ?? null,
        bannerImageKey: banner?.key ?? null,
      };
      if (editing) {
        await updateSeries(editing.id, payload);
        setMessage(`Updated series "${title.trim()}".`);
      } else {
        await createSeries(payload);
        setMessage(`Created series "${title.trim()}".`);
      }
      resetForm();
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to save series'));
    } finally {
      setSaving(false);
    }
  };

  const handleAddSession = async (s: AdminWebinarSeriesItem) => {
    const webinarId = selectedWebinarBySeries[s.id];
    if (!webinarId) return;
    setError(null);
    setMessage(null);
    try {
      const nextOrder = (s.sessions[s.sessions.length - 1]?.sessionOrder ?? 0) + 1;
      await addSeriesSession(s.id, webinarId, nextOrder);
      setMessage('Webinar added to series.');
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to add webinar to series'));
    }
  };

  const handleMoveSession = async (s: AdminWebinarSeriesItem, index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= s.sessions.length) return;
    const ids = s.sessions.map((sess) => sess.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    setError(null);
    try {
      await reorderSeriesSessions(s.id, ids);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to reorder sessions'));
    }
  };

  const handleRemoveSession = async (seriesId: string, sessionId: string) => {
    setError(null);
    try {
      await removeSeriesSession(seriesId, sessionId);
      setMessage('Removed session from series.');
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to remove session'));
    }
  };

  const handleTogglePublish = async (s: AdminWebinarSeriesItem) => {
    setError(null);
    try {
      if (s.publicationStatus === 'PUBLISHED') {
        await unpublishSeries(s.id);
        setMessage(`Unpublished "${s.title}".`);
      } else {
        await publishSeries(s.id);
        setMessage(`Published "${s.title}".`);
      }
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to update series publication status'));
    }
  };

  const handleDeleteSeries = async () => {
    if (!deletingSeries) return;
    setBusy(true);
    try {
      await deleteSeries(deletingSeries.id);
      setMessage(`Deleted "${deletingSeries.title}".`);
      setDeletingSeries(null);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to delete series'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Webinar Management', href: '/webinars' }, { label: 'Webinar Series' }]} />
      <PageHeader
        title="Webinar Series"
        subtitle="Group webinars into ordered multi-session series. Access remains per-webinar."
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      {(canCreate || (canUpdate && editing)) && (
        <form onSubmit={handleSaveSeries} className="card" style={{ marginBottom: '1.25rem', display: 'grid', gap: '0.85rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 600 }}>
            {editing ? `Edit Series: ${editing.title}` : 'Create New Series'}
          </h2>
          <div>
            <label htmlFor="series-title" style={labelStyle}>Series Title *</label>
            <input
              id="series-title"
              className="input-control"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="series-desc" style={labelStyle}>Description *</label>
            <textarea
              id="series-desc"
              className="input-control"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </div>
          <UploadField purpose="webinar" label="Series Banner Image" value={banner} onChange={setBanner} />
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Series' : 'Create Series'}
            </button>
            {editing && (
              <button type="button" className="btn btn-secondary" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      )}

      {loading ? (
        <div className="card">
          <div className="skeleton" style={{ height: '140px' }} />
        </div>
      ) : seriesList.length === 0 ? (
        <div className="card" style={{ color: 'var(--text-secondary)' }}>
          No webinar series created yet.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {seriesList.map((s) => (
            <div key={s.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{s.title}</h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.25rem' }}>{s.description}</p>
                  <div style={{ marginTop: '0.4rem' }}>
                    <span className={`badge ${s.publicationStatus === 'PUBLISHED' ? 'badge-success' : 'badge-warning'}`}>
                      {s.publicationStatus}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  {canUpdate && (
                    <>
                      <button type="button" className="btn btn-secondary" style={smallButton} onClick={() => startEdit(s)}>
                        Edit
                      </button>
                      <button type="button" className="btn btn-secondary" style={smallButton} onClick={() => handleTogglePublish(s)}>
                        {s.publicationStatus === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button type="button" className="btn btn-danger" style={smallButton} onClick={() => setDeletingSeries(s)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {/* Sessions list */}
              <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.85rem' }}>
                <div style={{ fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.5rem' }}>
                  Sessions ({s.sessions.length})
                </div>
                {s.sessions.length === 0 ? (
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>No sessions assigned yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {s.sessions.map((sess, idx) => (
                      <div
                        key={sess.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '0.45rem 0.65rem',
                          background: 'var(--bg-main)',
                          borderRadius: 6,
                        }}
                      >
                        <div style={{ fontSize: '0.85rem' }}>
                          <strong>#{sess.sessionOrder}</strong> — {sess.webinar.title}{' '}
                          <span style={{ color: 'var(--text-secondary)' }}>({sess.webinar.lifecycleStatus})</span>
                        </div>
                        {canUpdate && (
                          <div style={{ display: 'flex', gap: '0.3rem' }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={smallButton}
                              disabled={idx === 0}
                              onClick={() => handleMoveSession(s, idx, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={smallButton}
                              disabled={idx === s.sessions.length - 1}
                              onClick={() => handleMoveSession(s, idx, 1)}
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger"
                              style={smallButton}
                              onClick={() => handleRemoveSession(s.id, sess.id)}
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canUpdate && (
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', alignItems: 'center' }}>
                    <select
                      className="input-control"
                      style={{ maxWidth: '340px' }}
                      value={selectedWebinarBySeries[s.id] ?? ''}
                      onChange={(e) =>
                        setSelectedWebinarBySeries((prev) => ({ ...prev, [s.id]: e.target.value }))
                      }
                    >
                      <option value="">Select webinar to add…</option>
                      {webinars
                        .filter((w) => !s.sessions.some((sess) => sess.webinarId === w.id))
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.title}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!selectedWebinarBySeries[s.id]}
                      onClick={() => handleAddSession(s)}
                    >
                      + Add Session
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {deletingSeries && (
        <ConfirmDialog
          title="Delete Series?"
          confirmLabel="Delete Series"
          danger
          busy={busy}
          onConfirm={handleDeleteSeries}
          onCancel={() => setDeletingSeries(null)}
        >
          {`Delete "${deletingSeries.title}"? Individual webinars will not be deleted.`}
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function WebinarSeriesPage() {
  return (
    <PermissionGate permission="webinars:read">
      <SeriesManagementView />
    </PermissionGate>
  );
}
