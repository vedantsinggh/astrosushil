'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Calendar, Clock, ExternalLink, Film, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import PageHero from '../HeroPage';
import { useWebinarStore } from '../../store/useWebinarStore';
import { formatWebinarDateTime, formatWebinarPrice, openSafeExternalUrl } from '../../utils/webinarCheckout';
type Webinar = Record<string, unknown>;
const FILTERS = [
  { key: '', label: 'All' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'ongoing', label: 'Live Now' },
  { key: 'completed', label: 'Completed' },
];
const stringValue = (value: unknown): string => (typeof value === 'string' ? value : '');
const numberValue = (value: unknown): number => (typeof value === 'number' ? value : 0);
const recordValue = (value: unknown): Webinar =>
  value && typeof value === 'object' ? (value as Webinar) : {};
export default function MyWebinars(): React.JSX.Element {
  const { myWebinars, loading, error, fetchMyWebinars, requestJoinLink } = useWebinarStore();
  const [status, setStatus] = useState('');
  const [joiningId, setJoiningId] = useState<string | null>(null);
  useEffect(() => {
    void fetchMyWebinars(status ? { status, limit: 50 } : { limit: 50 });
  }, [status, fetchMyWebinars]);
  const handleJoin = async (webinarId: string) => {
    setJoiningId(webinarId);
    try {
      const data = await requestJoinLink(webinarId);
      const nav = openSafeExternalUrl(data?.zoomMeetingUrl);
      if (!nav.ok) toast.error(nav.error);
    } catch {
      toast.error('Unable to join webinar.');
    } finally {
      setJoiningId(null);
    }
  };
  return (
    <div className="min-h-screen bg-white">
      <PageHero
        title="My Webinars"
        subtitle="Access your purchased webinars, free live sessions, and recordings."
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              onClick={() => setStatus(filter.key)}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold cursor-pointer ${status === filter.key ? 'bg-primary text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
            >
              {filter.label}
            </button>
          ))}
        </div>
        {error && <div className="p-4 rounded-xl bg-rose-50 text-rose-800 text-sm">{error}</div>}
        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="h-32 rounded-2xl bg-black/10 animate-pulse" />
            ))}
          </div>
        ) : myWebinars.length === 0 ? (
          <div className="text-center py-16 border border-dashed border-black/15 rounded-2xl space-y-3">
            <Video size={40} className="mx-auto text-gray-400" />
            <h3 className="font-heading text-lg font-bold text-gray-900">No webinars available here yet</h3>
            <p className="font-body text-sm text-gray-600">Explore our upcoming free and paid webinars.</p>
            <Link
              href="/webinars"
              className="inline-block px-5 py-2.5 rounded-full bg-primary text-white text-sm font-semibold"
            >
              Browse Webinars
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {myWebinars.map((raw) => {
              const webinar = recordValue(raw);
              const id = stringValue(webinar.id || webinar._id);
              const slug = stringValue(webinar.slug) || id;
              const access = recordValue(webinar.access);
              const recordings = Array.isArray(webinar.recordings) ? webinar.recordings : [];
              const canJoin =
                access.hasAccess === true &&
                (webinar.lifecycleStatus === 'SCHEDULED' || webinar.lifecycleStatus === 'LIVE');
              return (
                <div
                  key={id}
                  className="p-5 rounded-2xl border border-black/10 bg-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-900">
                        {stringValue(webinar.lifecycleStatus)}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-900">
                        {webinar.accessType === 'FREE'
                          ? 'Free Access'
                          : `Purchased (${formatWebinarPrice(numberValue(webinar.pricePaise), stringValue(webinar.accessType), stringValue(webinar.currency))})`}
                      </span>
                    </div>
                    <Link
                      href={`/webinars/${slug}`}
                      className="font-heading text-lg font-bold text-gray-900 hover:text-primary"
                    >
                      {stringValue(webinar.title)}
                    </Link>
                    <div className="flex flex-wrap gap-4 text-xs text-gray-600 font-body">
                      <span className="flex items-center gap-1">
                        <Calendar size={13} className="text-primary" />
                        {formatWebinarDateTime(
                          stringValue(webinar.scheduledStartAt),
                          stringValue(webinar.timezone) || undefined,
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock size={13} className="text-primary" />
                        {numberValue(webinar.durationMinutes)} min
                      </span>
                      {recordings.length > 0 && (
                        <span className="flex items-center gap-1 text-primary font-semibold">
                          <Film size={13} />
                          {recordings.length} {recordings.length === 1 ? 'recording' : 'recordings'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <Link
                      href={`/webinars/${slug}`}
                      className="px-4 py-2 rounded-full border border-black/15 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                    >
                      Details
                    </Link>
                    {canJoin && (
                      <button
                        type="button"
                        disabled={joiningId === id}
                        onClick={() => void handleJoin(id)}
                        className="px-4 py-2 rounded-full bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {joiningId === id ? 'Opening…' : 'Join Webinar'} <ExternalLink size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
