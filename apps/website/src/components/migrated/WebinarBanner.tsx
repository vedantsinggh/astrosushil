'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';
import { Calendar, Clock, Video } from 'lucide-react';
import { API_BASE_URL } from '../../config/api';
import { formatWebinarDateTime, formatWebinarPrice } from '../../utils/webinarCheckout';
type Webinar = {
  lifecycleStatus?: string;
  slug?: string;
  id?: string;
  title?: string;
  scheduledStartAt?: string;
  timezone?: string;
  durationMinutes?: number;
  pricePaise?: number;
  accessType?: string;
  currency?: string;
};
async function first(status: string): Promise<Webinar | null> {
  const response = await axios.get(`${API_BASE_URL}/webinars`, {
    params: { status, limit: 1, sortBy: 'scheduledStartAt', sortOrder: 'asc' },
  });
  const data = response.data as { data?: { items?: unknown[] } };
  const item = data.data?.items?.[0];
  return item && typeof item === 'object' ? (item as Webinar) : null;
}
export default function WebinarBanner(): React.JSX.Element {
  const [webinar, setWebinar] = useState<Webinar | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const item = (await first('ongoing')) || (await first('upcoming'));
        if (!cancelled) setWebinar(item);
      } catch {
        if (!cancelled) setWebinar(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const live = webinar?.lifecycleStatus === 'LIVE';
  const href = webinar ? `/webinars/${webinar.slug || webinar.id}` : '/webinars';
  return (
    <section className="px-4 py-10">
      <div className="mx-auto max-w-7xl px-5">
        <div className="relative overflow-hidden rounded-3xl bg-primary text-white shadow-lg">
          <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-gold/20 blur-2xl" />
          <div className="relative grid grid-cols-1 items-center gap-6 p-6 md:grid-cols-[1fr_auto] sm:p-10">
            <div className="flex flex-col gap-3">
              <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gold sm:text-sm">
                {live ? (
                  '● Live now'
                ) : (
                  <>
                    <Video size={16} />
                    {webinar ? 'Upcoming live webinar' : 'Live webinars'}
                  </>
                )}
              </span>
              <h2 className="font-heading text-2xl leading-tight sm:text-3xl md:text-4xl">
                {webinar?.title || (
                  <>
                    Learn astrology <span className="text-gold">live</span> with Astro Sushil
                  </>
                )}
              </h2>
              {webinar ? (
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/85">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar size={15} className="text-gold" />
                    {formatWebinarDateTime(webinar.scheduledStartAt, webinar.timezone)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={15} className="text-gold" />
                    {webinar.durationMinutes} min
                  </span>
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">
                    {formatWebinarPrice(webinar.pricePaise, webinar.accessType, webinar.currency)}
                  </span>
                </div>
              ) : (
                <p className="max-w-2xl text-sm text-white/85 sm:text-base">
                  Join live sessions, ask your questions, and watch recordings of past webinars.
                </p>
              )}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
              <Link
                href={href}
                className="rounded-full bg-gold px-6 py-2.5 text-center text-sm font-semibold text-white"
              >
                {live ? 'Join now' : webinar ? 'Reserve your seat' : 'Explore webinars'}
              </Link>
              {webinar ? (
                <Link
                  href="/webinars/"
                  className="rounded-full border border-white/40 px-6 py-2.5 text-center text-sm"
                >
                  View all webinars
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
