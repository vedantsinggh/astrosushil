'use client';

import React from 'react';
import { Breadcrumbs, PageHeader, PermissionGate } from '../../../components/catalogue/ui';
import { WebinarForm } from '../../../components/webinars/WebinarForm';

export default function NewWebinarPage() {
  return (
    <PermissionGate permission="webinars:create">
      <Breadcrumbs
        items={[
          { label: 'Webinar Management', href: '/webinars' },
          { label: 'Create Webinar' },
        ]}
      />
      <PageHeader title="Create Webinar" subtitle="Schedule a new free or paid live webinar." />
      <WebinarForm />
    </PermissionGate>
  );
}
