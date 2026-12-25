'use client';

import Script from 'next/script';
import { useCallback, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import type { DataLayer } from '../../utils/analytics';

const GOOGLE_ADS_ID = 'AW-18171128274';
const GOOGLE_TAG_MANAGER_ID = 'GTM-N37WNFG4';
const CLARITY_PROJECT_ID = 'wqfd46aqh6';

const META_PIXEL_IDS = [
  process.env.NEXT_PUBLIC_META_PIXEL_ID_PRIMARY,
  process.env.NEXT_PUBLIC_META_PIXEL_ID_SECONDARY,
].filter((id): id is string => Boolean(id));

type QueuedTracker = ((...args: unknown[]) => void) & {
  loaded?: boolean;
  q?: unknown[][];
  queue?: unknown[][];
  version?: string;
};

declare global {
  interface Window {
    __astroGoogleTrackersLoaded?: boolean;
    __astroGoogleTrackersScheduled?: boolean;
    __astroMetaPixelsInitialized?: boolean;
    dataLayer?: DataLayer;
    fbq?: QueuedTracker;
    _fbq?: Window['fbq'];
    clarity?: QueuedTracker;
    gtag?: (...args: unknown[]) => void;
  }
}

function isTrackingEnabled(): boolean {
  return (
    process.env.NEXT_PUBLIC_ENABLE_TRACKING === 'true' && process.env.NEXT_PUBLIC_APP_ENV === 'production'
  );
}

function appendScript(src: string): void {
  if (document.querySelector(`script[src="${src}"]`)) return;

  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

function loadGoogleTrackers(): void {
  if (window.__astroGoogleTrackersLoaded) return;
  window.__astroGoogleTrackersLoaded = true;

  appendScript(`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`);
  window.dataLayer ??= [];
  window.gtag = (...args: unknown[]) => {
    window.dataLayer?.push(args);
  };
  window.gtag('js', new Date());
  window.gtag('config', GOOGLE_ADS_ID);

  const clarity = ((...args: unknown[]) => {
    clarity.q?.push(args);
  }) as QueuedTracker;
  clarity.q = [];
  window.clarity = clarity;
  appendScript(`https://www.clarity.ms/tag/${CLARITY_PROJECT_ID}`);

  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  appendScript(`https://www.googletagmanager.com/gtm.js?id=${GOOGLE_TAG_MANAGER_ID}`);
}

function trackMetaPageView(lastPage: { current: string | null }): void {
  if (!window.fbq || META_PIXEL_IDS.length === 0) return;

  const pagePath = window.location.pathname;
  if (lastPage.current === pagePath) return;

  lastPage.current = pagePath;
  for (const pixelId of META_PIXEL_IDS) {
    window.fbq('trackSingle', pixelId, 'PageView');
  }
}

function initializeMetaPixels(lastPage: { current: string | null }): void {
  if (window.__astroMetaPixelsInitialized || !window.fbq || META_PIXEL_IDS.length === 0) return;

  window.__astroMetaPixelsInitialized = true;
  for (const pixelId of META_PIXEL_IDS) {
    window.fbq('init', pixelId);
  }
  trackMetaPageView(lastPage);
  for (const pixelId of META_PIXEL_IDS) {
    window.fbq('trackSingle', pixelId, 'ViewContent');
  }
}

function MetaPixelScripts({ onLoad }: { onLoad: () => void }) {
  if (!isTrackingEnabled() || META_PIXEL_IDS.length === 0) return null;

  return (
    <>
      <Script id="astro-meta-pixel-bootstrap" strategy="afterInteractive">
        {`window.fbq=window.fbq||function(){(window.fbq.q=window.fbq.q||[]).push(arguments)};window._fbq=window.fbq;`}
      </Script>
      <Script
        id="astro-meta-pixel-loader"
        src="https://connect.facebook.net/en_US/fbevents.js"
        strategy="afterInteractive"
        onLoad={onLoad}
      />
    </>
  );
}

export default function AnalyticsScripts() {
  const pathname = usePathname();
  const metaInitialized = useRef(false);
  const lastTrackedPage = useRef<string | null>(null);
  const trackingEnabled = isTrackingEnabled();

  const handleMetaScriptLoad = useCallback(() => {
    if (metaInitialized.current) return;

    initializeMetaPixels(lastTrackedPage);
    metaInitialized.current = true;
  }, []);

  useEffect(() => {
    if (!trackingEnabled || window.__astroGoogleTrackersScheduled) return undefined;

    window.__astroGoogleTrackersScheduled = true;
    const delay = window.innerWidth < 1024 ? 10000 : 3000;
    let timeoutId: number | undefined;

    const schedule = () => {
      timeoutId = window.setTimeout(loadGoogleTrackers, delay);
    };

    if (document.readyState === 'complete') {
      schedule();
    } else {
      window.addEventListener('load', schedule, { once: true });
    }

    return () => {
      window.removeEventListener('load', schedule);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [trackingEnabled]);

  useEffect(() => {
    if (!trackingEnabled || !metaInitialized.current || !pathname) return;
    trackMetaPageView(lastTrackedPage);
  }, [pathname, trackingEnabled]);

  return <MetaPixelScripts onLoad={handleMetaScriptLoad} />;
}
