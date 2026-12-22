import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layers, Search, Video, X } from "lucide-react";
import PageHero from "../../components/HeroPage";
import Pagination from "../../components/Pagination";
import Seo from "../../components/Seo";
import { useWebinarStore } from "../../store/useWebinarStore";
import WebinarCard from "./WebinarCard";

const STATUS_TABS = [
  { key: "", label: "All Webinars" },
  { key: "upcoming", label: "Upcoming" },
  { key: "ongoing", label: "Live Now" },
  { key: "completed", label: "Completed" },
];

function SkeletonCard() {
  return (
    <div className="rounded-2xl border border-black/10 overflow-hidden animate-pulse bg-white">
      <div className="h-44 bg-black/10" />
      <div className="p-4 flex flex-col gap-3">
        <div className="h-4 bg-black/10 rounded-full w-3/4" />
        <div className="h-3 bg-black/10 rounded-full w-full" />
        <div className="h-3 bg-black/10 rounded-full w-1/2" />
      </div>
    </div>
  );
}

export default function WebinarsList() {
  const { webinars, pagination, seriesList, loading, error, fetchPublicWebinars, fetchPublicSeries } =
    useWebinarStore();

  const [status, setStatus] = useState("");
  const [accessType, setAccessType] = useState("");
  const [search, setSearch] = useState("");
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

  const handleStatusChange = (next) => {
    setStatus(next);
    setPage(1);
  };

  return (
    <div className="min-h-screen bg-white">
      <Seo
        title="Live Webinars & Workshops | Astro Sushil"
        description="Join live Vedic astrology and Brihaspati Nandi Nadi webinars with Acharya Sushil."
      />
      <PageHero
        title="Live Webinars & Workshops"
        subtitle="Learn authentic Brihaspati Nandi Nadi & Vedic astrology directly in interactive live sessions."
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
        {/* Webinar Series Strip */}
        {seriesList.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading text-xl font-bold text-gray-900 flex items-center gap-2">
                <Layers size={20} className="text-primary" /> Webinar Series
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {seriesList.map((s) => (
                <Link
                  key={s.id}
                  to={`/webinar-series/${s.slug || s.id}`}
                  className="flex items-center gap-4 p-4 rounded-2xl border border-black/10 bg-amber-50/40 hover:border-primary/50 transition"
                >
                  {s.bannerImageUrl ? (
                    <img src={s.bannerImageUrl} alt={s.title} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <Layers size={24} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="font-heading font-bold text-sm text-gray-900 truncate">{s.title}</h3>
                    <p className="font-body text-xs text-gray-600 line-clamp-2 mt-0.5">{s.description}</p>
                    <span className="inline-block mt-1 text-xs font-semibold text-primary">
                      {s.sessionCount} {s.sessionCount === 1 ? "session" : "sessions"} →
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Filters & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-black/10 pb-4">
          <div className="flex flex-wrap gap-2">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleStatusChange(tab.key)}
                className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  status === tab.key
                    ? "bg-primary text-white shadow-sm"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter by access type"
              value={accessType}
              onChange={(e) => {
                setAccessType(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 rounded-full border border-black/15 text-xs sm:text-sm bg-white text-gray-800"
            >
              <option value="">Free & Paid</option>
              <option value="FREE">Free Only</option>
              <option value="PAID">Paid Only</option>
            </select>

            <div className="relative w-full sm:w-64">
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search webinars…"
                aria-label="Search webinars"
                className="w-full pl-4 pr-9 py-2 rounded-full border border-black/15 text-sm bg-white text-gray-900 focus:outline-none focus:border-primary"
              />
              {search ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500"
                >
                  <X size={15} />
                </button>
              ) : (
                <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
              )}
            </div>
          </div>
        </div>

        {/* Error state */}
        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
            {error}
          </div>
        )}

        {/* Webinar Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        ) : webinars.length === 0 ? (
          <div className="text-center py-16 border border-dashed border-black/15 rounded-2xl">
            <Video size={40} className="mx-auto text-gray-400 mb-3" />
            <h3 className="font-heading text-lg font-semibold text-gray-800">No webinars found</h3>
            <p className="font-body text-sm text-gray-600 mt-1">
              Try adjusting your filters or check back soon for upcoming sessions.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {webinars.map((w) => (
              <WebinarCard key={w.id} webinar={w} />
            ))}
          </div>
        )}

        {pagination?.totalPages > 1 && (
          <Pagination
            currentPage={pagination.page}
            totalPages={pagination.totalPages}
            onPageChange={(nextPage) => setPage(nextPage)}
          />
        )}
      </div>
    </div>
  );
}
