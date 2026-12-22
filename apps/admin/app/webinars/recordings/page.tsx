'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { apiErrorMessage } from '../../../lib/api/uploads';
import {
  AdminWebinarItem,
  AdminWebinarRecordingItem,
  PaginationMeta,
  WebinarRecordingType,
  WebinarRecordingVisibility,
  createWebinarRecording,
  deleteWebinarRecording,
  fetchAdminWebinars,
  fetchWebinarRecordings,
  updateWebinarRecording,
} from '../../../lib/api/webinars';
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
} from '../../../components/catalogue/ui';
import { UploadField, UploadedFileRef } from '../../../components/uploads/UploadField';

function RecordingsManagementView() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('webinars:create');
  const canUpdate = hasPermission('webinars:update');
  const canDelete = hasPermission('webinars:delete');

  const [items, setItems] = useState<AdminWebinarRecordingItem[]>([]);
  const [webinars, setWebinars] = useState<AdminWebinarItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 20, total: 0, totalPages: 1 });

  const [filterWebinar, setFilterWebinar] = useState('');
  const [filterVisibility, setFilterVisibility] = useState('');

  // Form state
  const [editing, setEditing] = useState<AdminWebinarRecordingItem | null>(null);
  const [webinarId, setWebinarId] = useState('');
  const [title, setTitle] = useState('');
  const [recordingUrl, setRecordingUrl] = useState('');
  const [uploadedVideo, setUploadedVideo] = useState<UploadedFileRef | null>(null);
  const [recordingType, setRecordingType] = useState<WebinarRecordingType>('MP4');
  const [visibility, setVisibility] = useState<WebinarRecordingVisibility>('ENTITLED_ONLY');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AdminWebinarRecordingItem | null>(null);
  const [busy, setBusy] = useState(false);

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
        const res = await fetchWebinarRecordings({
          page,
          limit: 20,
          webinarId: filterWebinar,
          visibility: filterVisibility,
        });
        setItems(res.items);
        setPagination(res.pagination);
      } catch (err) {
        setError(apiErrorMessage(err, 'Failed to load recordings'));
      } finally {
        setLoading(false);
      }
    },
    [filterWebinar, filterVisibility]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  const resetForm = () => {
    setEditing(null);
    setWebinarId('');
    setTitle('');
    setRecordingUrl('');
    setUploadedVideo(null);
    setRecordingType('MP4');
    setVisibility('ENTITLED_ONLY');
  };

  const startEdit = (r: AdminWebinarRecordingItem) => {
    setEditing(r);
    setWebinarId(r.webinarId);
    setTitle(r.title);
    setRecordingUrl(r.recordingUrl ?? '');
    setUploadedVideo(r.storageKey ? { url: r.recordingUrl, key: r.storageKey } : null);
    setRecordingType(r.recordingType);
    setVisibility(r.visibility);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (!editing && !webinarId) {
      setError('Please select a webinar.');
      return;
    }
    const finalUrl = (uploadedVideo?.url || recordingUrl.trim()) || null;
    const finalKey = uploadedVideo?.key || null;
    if (!finalUrl && !finalKey) {
      setError('Provide a recording URL or upload an MP4 video.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        recordingUrl: finalUrl,
        storageKey: finalKey,
        recordingType,
        visibility,
      };
      if (editing) {
        await updateWebinarRecording(editing.id, payload);
        setMessage('Recording updated.');
      } else {
        await createWebinarRecording(webinarId, payload);
        setMessage('Recording added.');
      }
      resetForm();
      await load(pagination.page);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to save recording'));
    } finally {
      setSaving(false);
    }
  };

  const handleVisibilityChange = async (r: AdminWebinarRecordingItem, nextVis: WebinarRecordingVisibility) => {
    setError(null);
    try {
      await updateWebinarRecording(r.id, { visibility: nextVis });
      setMessage(`Visibility updated to ${nextVis}.`);
      await load(pagination.page);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to update visibility'));
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteWebinarRecording(deleting.id);
      setMessage('Recording removed.');
      setDeleting(null);
      await load(pagination.page);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to delete recording'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Webinar Management', href: '/webinars' }, { label: 'Recordings' }]} />
      <PageHeader
        title="Webinar Recordings"
        subtitle="Attach recording URLs or uploaded MP4 files and control who can view them."
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      {(canCreate || (canUpdate && editing)) && (
        <form onSubmit={handleSave} className="card" style={{ marginBottom: '1.25rem', display: 'grid', gap: '0.85rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 600 }}>
            {editing ? `Edit Recording: ${editing.title}` : 'Add Recording'}
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>
            {!editing && (
              <div>
                <label htmlFor="rec-webinar" style={labelStyle}>Webinar *</label>
                <select
                  id="rec-webinar"
                  className="input-control"
                  value={webinarId}
                  onChange={(e) => setWebinarId(e.target.value)}
                  required
                >
                  <option value="">Select webinar…</option>
                  {webinars.map((w) => (
                    <option key={w.id} value={w.id}>{w.title}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="rec-title" style={labelStyle}>Recording Title *</label>
              <input
                id="rec-title"
                className="input-control"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="rec-type" style={labelStyle}>Recording Type</label>
              <select
                id="rec-type"
                className="input-control"
                value={recordingType}
                onChange={(e) => setRecordingType(e.target.value as WebinarRecordingType)}
              >
                <option value="MP4">MP4</option>
                <option value="HLS">HLS</option>
                <option value="YOUTUBE">YouTube</option>
                <option value="ZOOM_CLOUD">Zoom Cloud</option>
                <option value="STORAGE_FILE">Storage File</option>
              </select>
            </div>
            <div>
              <label htmlFor="rec-vis" style={labelStyle}>Visibility</label>
              <select
                id="rec-vis"
                className="input-control"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as WebinarRecordingVisibility)}
              >
                <option value="ENTITLED_ONLY">Entitled Users Only</option>
                <option value="PUBLIC">Public</option>
                <option value="PRIVATE">Private (Hidden)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="rec-url" style={labelStyle}>Recording URL (or upload MP4 below)</label>
            <input
              id="rec-url"
              type="url"
              className="input-control"
              value={recordingUrl}
              onChange={(e) => setRecordingUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <UploadField
            purpose="media-video"
            label="Upload Recording Video (optional MP4 up to 50 MB)"
            value={uploadedVideo}
            onChange={setUploadedVideo}
          />

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Recording' : 'Add Recording'}
            </button>
            {editing && (
              <button type="button" className="btn btn-secondary" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      )}

      <div className="card" style={{ marginBottom: '1.5rem', padding: '1.25rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <div>
            <label htmlFor="rec-filter-webinar" style={labelStyle}>Webinar</label>
            <select
              id="rec-filter-webinar"
              className="input-control"
              value={filterWebinar}
              onChange={(e) => setFilterWebinar(e.target.value)}
            >
              <option value="">All Webinars</option>
              {webinars.map((w) => (
                <option key={w.id} value={w.id}>{w.title}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rec-filter-vis" style={labelStyle}>Visibility</label>
            <select
              id="rec-filter-vis"
              className="input-control"
              value={filterVisibility}
              onChange={(e) => setFilterVisibility(e.target.value)}
            >
              <option value="">All Visibilities</option>
              <option value="ENTITLED_ONLY">Entitled Only</option>
              <option value="PUBLIC">Public</option>
              <option value="PRIVATE">Private</option>
            </select>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="table-container">
          <table className="admin-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Webinar</th>
              <th>Type</th>
              <th>Visibility</th>
              <th>Source</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <SkeletonRows columns={6} rows={4} />
            ) : items.length === 0 ? (
              <EmptyRow columns={6}>No recordings found.</EmptyRow>
            ) : (
              items.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{r.title}</td>
                  <td>{r.webinarTitle}</td>
                  <td>{r.recordingType}</td>
                  <td>
                    {canUpdate ? (
                      <select
                        className="input-control"
                        style={{ width: 'auto', padding: '0.25rem 1.75rem 0.25rem 0.5rem', fontSize: '0.8rem' }}
                        value={r.visibility}
                        onChange={(e) => handleVisibilityChange(r, e.target.value as WebinarRecordingVisibility)}
                      >
                        <option value="ENTITLED_ONLY">ENTITLED_ONLY</option>
                        <option value="PUBLIC">PUBLIC</option>
                        <option value="PRIVATE">PRIVATE</option>
                      </select>
                    ) : (
                      r.visibility
                    )}
                  </td>
                  <td style={{ maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
                    {r.recordingUrl || r.storageKey || '—'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                      {canUpdate && (
                        <button type="button" className="btn btn-secondary" style={smallButton} onClick={() => startEdit(r)}>
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button type="button" className="btn btn-danger" style={smallButton} onClick={() => setDeleting(r)}>
                          Remove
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
        noun="recordings"
        onPage={(p) => load(p)}
      />

      {deleting && (
        <ConfirmDialog
          title="Remove Recording?"
          confirmLabel="Remove"
          danger
          busy={busy}
          onConfirm={handleDelete}
          onCancel={() => setDeleting(null)}
        >
          {`Remove recording "${deleting.title}"?`}
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function WebinarRecordingsPage() {
  return (
    <PermissionGate permission="webinars:read">
      <RecordingsManagementView />
    </PermissionGate>
  );
}
