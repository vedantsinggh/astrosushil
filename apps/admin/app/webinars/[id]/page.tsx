'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiErrorMessage } from '../../../lib/api/uploads';
import {
  AdminWebinarItem,
  cancelWebinar,
  fetchAdminWebinar,
  publishWebinar,
  unpublishWebinar,
} from '../../../lib/api/webinars';
import { Breadcrumbs, Notice, PageHeader, PermissionGate } from '../../../components/catalogue/ui';
import { WebinarForm } from '../../../components/webinars/WebinarForm';

function WebinarDetailView() {
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [webinar, setWebinar] = useState<AdminWebinarItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminWebinar(id);
      setWebinar(data);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load webinar'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleQuickAction = async (action: 'publish' | 'unpublish' | 'cancel') => {
    if (!webinar) return;
    setError(null);
    setMessage(null);
    try {
      if (action === 'publish') await publishWebinar(webinar.id);
      if (action === 'unpublish') await unpublishWebinar(webinar.id);
      if (action === 'cancel') await cancelWebinar(webinar.id);
      setMessage(`Webinar ${action}ed successfully.`);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, `Failed to ${action} webinar`));
    }
  };

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Webinar Management', href: '/webinars' },
          { label: webinar?.title ?? 'Webinar Details' },
        ]}
      />
      <PageHeader
        title={webinar?.title ?? 'Webinar Details'}
        subtitle={webinar ? `Publication: ${webinar.publicationStatus} · Lifecycle: ${webinar.lifecycleStatus}` : undefined}
        actions={
          webinar && (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              {webinar.publicationStatus !== 'PUBLISHED' && webinar.publicationStatus !== 'ARCHIVED' && (
                <button type="button" className="btn btn-primary" onClick={() => handleQuickAction('publish')}>
                  Publish
                </button>
              )}
              {webinar.publicationStatus === 'PUBLISHED' && (
                <button type="button" className="btn btn-secondary" onClick={() => handleQuickAction('unpublish')}>
                  Unpublish
                </button>
              )}
              {(webinar.lifecycleStatus === 'SCHEDULED' || webinar.lifecycleStatus === 'LIVE') && (
                <button type="button" className="btn btn-danger" onClick={() => handleQuickAction('cancel')}>
                  Cancel Webinar
                </button>
              )}
            </div>
          )
        }
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      {loading ? (
        <div className="card">
          <div className="skeleton" style={{ height: '180px' }} />
        </div>
      ) : (
        webinar && <WebinarForm initial={webinar} />
      )}
    </div>
  );
}

export default function WebinarDetailPage() {
  return (
    <PermissionGate permission="webinars:read">
      <WebinarDetailView />
    </PermissionGate>
  );
}
