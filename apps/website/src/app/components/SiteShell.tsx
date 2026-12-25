'use client';

import type { ReactNode } from 'react';
import AnnouncementBars from './AnnouncementBars';
import SiteNavbar from './SiteNavbar';
import SiteFooter from './SiteFooter';
import WhatsAppButton from './WhatsAppButton';

export default function SiteShell({ children }: { children: ReactNode }) {
  return (
    <>
      <AnnouncementBars />
      <SiteNavbar />
      {children}
      <WhatsAppButton />
      <SiteFooter />
    </>
  );
}
