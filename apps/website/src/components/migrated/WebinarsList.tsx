'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Calendar, Clock, Layers, Search, User, Video, X } from 'lucide-react';
import PageHero from '../HeroPage';
import Pagination from '../Pagination';
import { useWebinarStore } from '../../store/useWebinarStore';
import { formatWebinarDateTime, formatWebinarPrice } from '../../utils/webinarCheckout';
type RecordValue = Record<string, unknown>;
const rec = (value: unknown): RecordValue =>
  value && typeof value === 'object' ? (value as RecordValue) : {};
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value || 0));
const statusBadge: Record<string, { label: string; cls: string }> = {
  LIVE: { label: 'Live Now', cls: 'bg-red-600 text-white' },
  SCHEDULED: { label: 'Upcoming', cls: 'bg-amber-100 text-amber-900' },
  COMPLETED: { label: 'Completed', cls: 'bg-slate-200 text-slate-800' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-rose-100 text-rose-800' },
};
function WebinarCard({ webinar }: { webinar: RecordValue }): React.JSX.Element {
  const badge = statusBadge[str(webinar.lifecycleStatus)] || statusBadge.SCHEDULED;
  const href = `/webinars/${str(webinar.slug) || str(webinar.id)}`;
  return (
    <Link
      href={href}
      className="group flex flex-col rounded-2xl border border-black/10 bg-white overflow-hidden shadow-sm hover:shadow-md"
    >
      <div className="relative h-44 bg-black/5 overflow-hidden">
        {str(webinar.bannerImageUrl) ? (
          <img
            src={str(webinar.bannerImageUrl)}
            alt={str(webinar.title)}
            className="w-full h-full object-cover group-hover:scale-105"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-primary/10 text-primary">
            <Video size={40} />
          </div>
        )}
        <span className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-xs font-semibold ${badge.cls}`}>
          {badge.label}
        </span>
        <span
          className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-xs font-semibold ${webinar.accessType === 'FREE' ? 'bg-emerald-600 text-white' : 'bg-primary text-white'}`}
        >
          {formatWebinarPrice(num(webinar.pricePaise), str(webinar.accessType), str(webinar.currency))}
        </span>
      </div>
      <div className="p-4 flex-1 flex flex-col gap-2.5">
        <h3 className="font-heading text-base font-bold text-gray-900 line-clamp-2">{str(webinar.title)}</h3>
        <p className="font-body text-xs text-gray-600 line-clamp-2">{str(webinar.shortDescription)}</p>
        <div className="mt-auto pt-2 border-t border-black/5 flex flex-col gap-1.5 text-xs text-gray-700">
          <span className="flex items-center gap-1.5">
            <User size={13} className="text-primary" />
            {str(webinar.speakerName)}
          </span>
          <span className="flex items-center gap-1.5">
            <Calendar size={13} className="text-primary" />
            {formatWebinarDateTime(str(webinar.scheduledStartAt), str(webinar.timezone))} (
            {str(webinar.timezone)})
          </span>
          <span className="flex items-center gap-1.5">
            <Clock size={13} className="text-primary" />
            {num(webinar.durationMinutes)} min
          </span>
        </div>
      </div>
    </Link>
  );
}
export default function WebinarsList(): React.JSX.Element {
  const { webinars, pagination, seriesList, loading, error, fetchPublicWebinars, fetchPublicSeries } =
    useWebinarStore();
  const [status, setStatus] = useState('');
  const [accessType, setAccessType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    void fetchPublicSeries({ limit: 12 });
  }, [fetchPublicSeries]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPublicWebinars({
        page,
        limit: 12,
        ...(status ? { status } : {}),
        ...(accessType ? { accessType } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [page, status, accessType, search, fetchPublicWebinars]);
  return (
    <div className="min-h-screen bg-white">
      <PageHero
        title="Live Webinars & Workshops"
        subtitle="Learn authentic Brihaspati Nandi Nadi & Vedic astrology directly in interactive live sessions."
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
        {seriesList.length > 0 && (
          <section>
            <h2 className="font-heading text-xl font-bold text-gray-900 flex items-center gap-2 mb-4">
              <Layers size={20} className="text-primary" /> Webinar Series
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {seriesList.map((raw) => {
                const series = rec(raw);
                const id = str(series.id) || str(series._id);
                return (
                  <Link
                    key={id}
                    href={`/webinar-series/${str(series.slug) || id}/`}
                    className="flex items-center gap-4 p-4 rounded-2xl border bg-amber-50/40"
                  >
                    <div className="w-16 h-16 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      {str(series.bannerImageUrl) ? (
                        <img
                          src={str(series.bannerImageUrl)}
                          alt={str(series.title)}
                          className="w-full h-full rounded-xl object-cover"
                        />
                      ) : (
                        <Layers size={24} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-heading font-bold text-sm truncate">{str(series.title)}</h3>
                      <p className="font-body text-xs text-gray-600 line-clamp-2">
                        {str(series.description)}
                      </p>
                      <span className="text-xs font-semibold text-primary">
                        {num(series.sessionCount)} {num(series.sessionCount) === 1 ? 'session' : 'sessions'} →
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4">
          <div className="flex flex-wrap gap-2">
            {[
              { key: '', label: 'All Webinars' },
              { key: 'upcoming', label: 'Upcoming' },
              { key: 'ongoing', label: 'Live Now' },
              { key: 'completed', label: 'Completed' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatus(tab.key);
                  setPage(1);
                }}
                className={`px-4 py-2 rounded-full text-xs font-semibold ${status === tab.key ? 'bg-primary text-white' : 'bg-gray-100 text-gray-700'}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="flex gap-3">
            <select
              aria-label="Filter by access type"
              value={accessType}
              onChange={(event) => {
                setAccessType(event.target.value);
                setPage(1);
              }}
              className="px-3 py-2 rounded-full border text-xs bg-white"
            >
              <option value="">Free & Paid</option>
              <option value="FREE">Free Only</option>
              <option value="PAID">Paid Only</option>
            </select>
            <div className="relative">
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search webinars…"
                aria-label="Search webinars"
                className="w-64 pl-4 pr-9 py-2 rounded-full border text-sm"
              />
              {search ? (
                <X
                  className="absolute right-3 top-2.5 cursor-pointer"
                  size={15}
                  onClick={() => setSearch('')}
                />
              ) : (
                <Search className="absolute right-3 top-2.5 text-gray-400" size={15} />
              )}
            </div>
          </div>
        </div>
        {error && <div className="p-4 rounded-xl bg-rose-50 text-rose-800 text-sm">{error}</div>}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-64 rounded-2xl bg-black/5 animate-pulse" />
            ))}
          </div>
        ) : webinars.length ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {webinars.map((raw) => {
              const item = rec(raw);
              return <WebinarCard key={str(item.id) || str(item._id)} webinar={item} />;
            })}
          </div>
        ) : (
          <div className="text-center py-16">
            <Video size={40} className="mx-auto text-gray-400 mb-3" />
            <h3 className="font-heading text-lg font-semibold">No webinars found</h3>
          </div>
        )}
        {pagination.totalPages > 1 && (
          <Pagination current={pagination.page} total={pagination.totalPages} onChange={setPage} />
        )}
      </div>
    </div>
  );
}
