import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Calendar, Clock, ExternalLink, Film, Video } from "lucide-react";
import toast from "react-hot-toast";
import PageHero from "../../components/HeroPage";
import Seo from "../../components/Seo";
import { useWebinarStore } from "../../store/useWebinarStore";
import { formatWebinarDateTime, formatWebinarPrice, openSafeExternalUrl } from "../../utils/webinarCheckout";

const FILTERS = [
  { key: "", label: "All" },
  { key: "upcoming", label: "Upcoming" },
  { key: "ongoing", label: "Live Now" },
  { key: "completed", label: "Completed" },
];

export default function MyWebinars() {
  const { myWebinars, loading, error, fetchMyWebinars, requestJoinLink } = useWebinarStore();
  const [status, setStatus] = useState("");
  const [joiningId, setJoiningId] = useState(null);

  useEffect(() => {
    void fetchMyWebinars(status ? { status, limit: 50 } : { limit: 50 });
  }, [status, fetchMyWebinars]);

  const handleJoin = async (webinarId) => {
    setJoiningId(webinarId);
    try {
      const data = await requestJoinLink(webinarId);
      const nav = openSafeExternalUrl(data?.zoomMeetingUrl);
      if (!nav.ok) toast.error(nav.error);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || "Unable to join webinar.");
    } finally {
      setJoiningId(null);
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <Seo title="My Webinars | Astro Sushil" description="Your purchased and accessible live webinars and recordings." />
      <PageHero title="My Webinars" subtitle="Access your purchased webinars, free live sessions, and recordings." />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatus(f.key)}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold cursor-pointer ${
                status === f.key ? "bg-primary text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {error && <div className="p-4 rounded-xl bg-rose-50 text-rose-800 text-sm">{error}</div>}

        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-32 rounded-2xl bg-black/10 animate-pulse" />
            ))}
          </div>
        ) : myWebinars.length === 0 ? (
          <div className="text-center py-16 border border-dashed border-black/15 rounded-2xl space-y-3">
            <Video size={40} className="mx-auto text-gray-400" />
            <h3 className="font-heading text-lg font-bold text-gray-900">No webinars available here yet</h3>
            <p className="font-body text-sm text-gray-600">Explore our upcoming free and paid webinars.</p>
            <Link to="/webinars" className="inline-block px-5 py-2.5 rounded-full bg-primary text-white text-sm font-semibold">
              Browse Webinars
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {myWebinars.map((w) => {
              const canJoin =
                w.access?.hasAccess && (w.lifecycleStatus === "SCHEDULED" || w.lifecycleStatus === "LIVE");
              return (
                <div
                  key={w.id}
                  className="p-5 rounded-2xl border border-black/10 bg-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-900">
                        {w.lifecycleStatus}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-900">
                        {w.accessType === "FREE" ? "Free Access" : `Purchased (${formatWebinarPrice(w.pricePaise, w.accessType, w.currency)})`}
                      </span>
                    </div>
                    <Link to={`/webinars/${w.slug || w.id}`} className="font-heading text-lg font-bold text-gray-900 hover:text-primary">
                      {w.title}
                    </Link>
                    <div className="flex flex-wrap gap-4 text-xs text-gray-600 font-body">
                      <span className="flex items-center gap-1">
                        <Calendar size={13} className="text-primary" />
                        {formatWebinarDateTime(w.scheduledStartAt, w.timezone)}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock size={13} className="text-primary" />
                        {w.durationMinutes} min
                      </span>
                      {w.recordings?.length > 0 && (
                        <span className="flex items-center gap-1 text-primary font-semibold">
                          <Film size={13} />
                          {w.recordings.length} {w.recordings.length === 1 ? "recording" : "recordings"}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <Link
                      to={`/webinars/${w.slug || w.id}`}
                      className="px-4 py-2 rounded-full border border-black/15 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                    >
                      Details
                    </Link>
                    {canJoin && (
                      <button
                        type="button"
                        disabled={joiningId === w.id}
                        onClick={() => handleJoin(w.id)}
                        className="px-4 py-2 rounded-full bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {joiningId === w.id ? "Opening…" : "Join Webinar"} <ExternalLink size={13} />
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
