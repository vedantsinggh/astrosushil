import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { Calendar, Clock, Video } from "lucide-react";
import { API_BASE_URL as BASE_URL } from "../../config/api";
import { formatWebinarDateTime, formatWebinarPrice } from "../../utils/webinarCheckout";

/**
 * Home page banner pointing visitors to the webinars page. It shows the webinar that is live now,
 * or else the next upcoming one; with neither, it shows a general invitation to browse webinars.
 * It fetches on its own so it does not change the webinar list held in useWebinarStore.
 */
async function fetchFirst(status) {
  const res = await axios.get(`${BASE_URL}/webinars`, {
    params: { status, limit: 1, sortBy: "scheduledStartAt", sortOrder: "asc" },
  });
  return res.data?.data?.items?.[0] ?? null;
}

export default function WebinarBanner() {
  const [webinar, setWebinar] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = (await fetchFirst("ongoing")) ?? (await fetchFirst("upcoming"));
        if (!cancelled) setWebinar(next);
      } catch {
        // The banner still links to the webinars page without a featured webinar.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const isLive = webinar?.lifecycleStatus === "LIVE";
  const href = webinar ? `/webinars/${webinar.slug || webinar.id}` : "/webinars";

  return (
    <section className="py-10 px-4">
      <div className="max-w-7xl mx-auto px-5">
        <div className="relative overflow-hidden rounded-3xl bg-primary text-white shadow-lg">
          <div className="absolute -top-16 -right-16 w-64 h-64 rounded-full bg-gold/20 blur-2xl pointer-events-none" />
          <div className="relative grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 items-center p-6 sm:p-10">
            <div className="flex flex-col gap-3">
              <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-body font-semibold uppercase tracking-wide text-gold">
                {isLive ? (
                  <>
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 animate-ping" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
                    </span>
                    Live now
                  </>
                ) : (
                  <>
                    <Video size={16} />
                    {webinar ? "Upcoming live webinar" : "Live webinars"}
                  </>
                )}
              </span>

              <h2 className="font-heading text-2xl sm:text-3xl md:text-4xl leading-tight">
                {webinar ? webinar.title : (
                  <>
                    Learn astrology <span className="text-gold">live</span> with Astro Sushil
                  </>
                )}
              </h2>

              {webinar ? (
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-body text-white/85">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar size={15} className="text-gold" />
                    {formatWebinarDateTime(webinar.scheduledStartAt, webinar.timezone)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={15} className="text-gold" />
                    {webinar.durationMinutes} min
                  </span>
                  <span className="inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">
                    {formatWebinarPrice(webinar.pricePaise, webinar.accessType, webinar.currency)}
                  </span>
                </div>
              ) : (
                <p className="font-body text-sm sm:text-base text-white/85 max-w-2xl">
                  Join live sessions, ask your questions, and watch recordings of past webinars.
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row md:flex-col gap-3">
              <Link
                to={href}
                className="text-center bg-gold hover:bg-white hover:text-primary transition-colors duration-300 text-white rounded-full px-6 py-2.5 text-sm font-body font-semibold"
              >
                {isLive ? "Join now" : webinar ? "Reserve your seat" : "Explore webinars"}
              </Link>
              {webinar && (
                <Link
                  to="/webinars"
                  className="text-center border border-white/40 hover:border-white transition-colors duration-300 rounded-full px-6 py-2.5 text-sm font-body font-medium"
                >
                  View all webinars
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
