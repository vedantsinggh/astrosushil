import type { Metadata } from 'next';
import './globals.css';
import AnalyticsScripts from './components/AnalyticsScripts';
import SiteShell from './components/SiteShell';

export const metadata: Metadata = {
  metadataBase: new URL('https://astrosushil.com'),
};

const trackingEnabled =
  process.env.NEXT_PUBLIC_ENABLE_TRACKING === 'true' && process.env.NEXT_PUBLIC_APP_ENV === 'production';

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AnalyticsScripts />
        {trackingEnabled ? (
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: 'none' }}
              src="https://www.facebook.com/tr?id=667113622493855&ev=PageView&noscript=1"
              alt=""
            />
            <img
              height="1"
              width="1"
              style={{ display: 'none' }}
              src="https://www.facebook.com/tr?id=4593714924182384&ev=PageView&noscript=1"
              alt=""
            />
          </noscript>
        ) : null}
        <SiteShell>{children}</SiteShell>
      </body>
    </html>
  );
}
