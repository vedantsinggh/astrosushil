import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Calendar, Clock, Layers } from "lucide-react";
import Seo from "../../components/Seo";
import { useAuthStore } from "../../store/useAuthStore";
import { useWebinarStore } from "../../store/useWebinarStore";
import { formatWebinarDateTime, formatWebinarPrice } from "../../utils/webinarCheckout";

export default function WebinarSeriesDetail() {
  const { slugOrId } = useParams();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { fetchSeriesDetail, fetchMyWebinars } = useWebinarStore();

  const [series, setSeries] = useState(null);
  const [accessibleIds, setAccessibleIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!slugOrId) return undefined;
    let active = true;
    Promise.all([
      fetchSeriesDetail(slugOrId),
      isAuthenticated ? fetchMyWebinars({ limit: 100 }) : Promise.resolve(null),
    ])
      .then(([seriesData, myData]) => {
        if (!active) return;
        setSeries(seriesData);
        setError(null);
        if (myData?.items) {
          setAccessibleIds(new Set(myData.items.filter((i) => i.access?.hasAccess).map((i) => i.id)));
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.error?.message || "Webinar series not found");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slugOrId, isAuthenticated, fetchSeriesDetail, fetchMyWebinars]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 animate-pulse space-y-6">
        <div className="h-52 bg-black/10 rounded-2xl" />
        <div className="h-8 bg-black/10 rounded-full w-1/2" />
      </div>
    );
  }

  if (error || !series) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-heading text-2xl font-bold text-gray-900">Series Not Found</h1>
        <p className="font-body text-gray-600">{error || "This webinar series is unavailable."}</p>
        <Link to="/webinars" className="inline-block px-6 py-2.5 rounded-full bg-primary text-white font-semibold text-sm">
          Browse Webinars
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <Seo title={`${series.title} | Astro Sushil Webinar Series`} description={series.description} />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        <div className="text-xs font-body text-gray-500 flex items-center gap-2">
          <Link to="/webinars" className="hover:text-primary">Webinars</Link>
          <span>/</span>
          <span className="text-gray-800">{series.title}</span>
        </div>

        <div className="rounded-2xl border border-black/10 overflow-hidden bg-amber-50/40">
          {series.bannerImageUrl && (
            <img src={series.bannerImageUrl} alt={series.title} className="w-full h-64 object-cover" />
          )}
          <div className="p-6 space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary uppercase">
              <Layers size={14} /> Webinar Series · {series.sessionCount} Sessions
            </div>
            <h1 className="font-heading text-2xl sm:text-3xl font-bold text-gray-900">{series.title}</h1>
            <p className="font-body text-sm text-gray-700 whitespace-pre-line">{series.description}</p>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="font-heading text-xl font-bold text-gray-900">Ordered Sessions</h2>
          {series.sessions?.length === 0 ? (
            <p className="text-sm text-gray-600">No published sessions in this series yet.</p>
          ) : (
            <div className="space-y-3">
              {series.sessions.map((s) => {
                const w = s.webinar;
                const hasAccess = isAuthenticated && (w.accessType === "FREE" || accessibleIds.has(w.id));
                return (
                  <Link
                    key={s.id}
                    to={`/webinars/${w.slug || w.id}`}
                    className="block p-4 rounded-2xl border border-black/10 hover:border-primary/50 bg-white transition"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-bold">
                            Session #{s.sessionOrder}
                          </span>
                          <span className="text-xs font-semibold text-gray-600">{w.lifecycleStatus}</span>
                        </div>
                        <h3 className="font-heading text-base font-bold text-gray-900">{w.title}</h3>
                        <div className="flex flex-wrap gap-3 text-xs text-gray-600 font-body">
                          <span className="flex items-center gap-1">
                            <Calendar size={13} className="text-primary" />
                            {formatWebinarDateTime(w.scheduledStartAt, w.timezone)}
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock size={13} className="text-primary" />
                            {w.durationMinutes} min
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-3 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-800">
                          {formatWebinarPrice(w.pricePaise, w.accessType, w.currency)}
                        </span>
                        {isAuthenticated && (
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-semibold ${
                              hasAccess ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {hasAccess ? "Access Granted" : "Purchase Required"}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
