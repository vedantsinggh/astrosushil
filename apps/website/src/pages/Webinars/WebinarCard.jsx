import { Link } from "react-router-dom";
import { Calendar, Clock, User, Video } from "lucide-react";
import { formatWebinarDateTime, formatWebinarPrice } from "../../utils/webinarCheckout";

const STATUS_BADGE = {
  LIVE: { label: "Live Now", cls: "bg-red-600 text-white" },
  SCHEDULED: { label: "Upcoming", cls: "bg-amber-100 text-amber-900" },
  COMPLETED: { label: "Completed", cls: "bg-slate-200 text-slate-800" },
  CANCELLED: { label: "Cancelled", cls: "bg-rose-100 text-rose-800" },
};

export default function WebinarCard({ webinar }) {
  const badge = STATUS_BADGE[webinar.lifecycleStatus] || STATUS_BADGE.SCHEDULED;
  const priceLabel = formatWebinarPrice(webinar.pricePaise, webinar.accessType, webinar.currency);
  const href = `/webinars/${webinar.slug || webinar.id}`;

  return (
    <Link
      to={href}
      className="group flex flex-col rounded-2xl border border-black/10 bg-white overflow-hidden shadow-sm hover:shadow-md transition-all duration-200"
    >
      <div className="relative h-44 bg-black/5 overflow-hidden">
        {webinar.bannerImageUrl ? (
          <img
            src={webinar.bannerImageUrl}
            alt={webinar.title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/15 to-primary/5 text-primary">
            <Video size={40} />
          </div>
        )}
        <span className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-xs font-semibold ${badge.cls}`}>
          {badge.label}
        </span>
        <span
          className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-xs font-semibold ${
            webinar.accessType === "FREE" ? "bg-emerald-600 text-white" : "bg-primary text-white"
          }`}
        >
          {priceLabel}
        </span>
      </div>

      <div className="p-4 flex-1 flex flex-col gap-2.5">
        <h3 className="font-heading text-base font-bold text-gray-900 line-clamp-2 group-hover:text-primary transition-colors">
          {webinar.title}
        </h3>
        <p className="font-body text-xs text-gray-600 line-clamp-2">{webinar.shortDescription}</p>

        <div className="mt-auto pt-2 border-t border-black/5 flex flex-col gap-1.5 text-xs text-gray-700 font-body">
          <div className="flex items-center gap-1.5">
            <User size={13} className="text-primary shrink-0" />
            <span className="truncate">{webinar.speakerName}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Calendar size={13} className="text-primary shrink-0" />
            <span className="truncate">
              {formatWebinarDateTime(webinar.scheduledStartAt, webinar.timezone)} ({webinar.timezone})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Clock size={13} className="text-primary shrink-0" />
            <span>{webinar.durationMinutes} min</span>
          </div>
        </div>
      </div>
    </Link>
  );
}
