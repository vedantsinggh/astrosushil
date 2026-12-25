import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import { Calendar, Clock, ExternalLink, Film, Layers, Lock, PlayCircle, User, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import Seo from '../../components/Seo';
import { useAuthStore } from '../../store/useAuthStore';
import { useWebinarStore } from '../../store/useWebinarStore';
import {
  formatWebinarDateTime,
  formatWebinarPrice,
  loadRazorpayScript,
  openSafeExternalUrl,
} from '../../utils/webinarCheckout';

type WebinarSeriesItem = { id: string; slug?: string; title: string; sessionOrder?: number };
type WebinarRecording = {
  id: string;
  title: string;
  recordingType: string;
  recordingUrl?: string;
};
type WebinarRecord = {
  id: string;
  title: string;
  shortDescription?: string;
  detailedDescription?: string;
  bannerImageUrl?: string;
  lifecycleStatus: string;
  accessType?: string;
  pricePaise?: number;
  currency?: string;
  speakerName?: string;
  speakerDescription?: string;
  scheduledStartAt?: string;
  timezone?: string;
  durationMinutes?: number;
  series: WebinarSeriesItem[];
  recordings: WebinarRecording[];
  access?: { hasAccess?: boolean };
  joinAvailability?: { canJoin?: boolean; message?: string };
};

type PurchaseData = {
  order: { id: string };
  razorpayConfig?: { key?: string; orderId?: string; amount?: number; currency?: string };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object';

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const number = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const normalizeWebinar = (value: unknown): WebinarRecord | null => {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string') {
    return null;
  }

  const series = Array.isArray(value.series)
    ? value.series.flatMap((item): WebinarSeriesItem[] => {
        if (!isRecord(item) || typeof item.id !== 'string' || typeof item.title !== 'string') return [];
        return [
          { id: item.id, slug: text(item.slug), title: item.title, sessionOrder: number(item.sessionOrder) },
        ];
      })
    : [];
  const recordings = Array.isArray(value.recordings)
    ? value.recordings.flatMap((item): WebinarRecording[] => {
        if (!isRecord(item) || typeof item.id !== 'string' || typeof item.title !== 'string') return [];
        return [
          {
            id: item.id,
            title: item.title,
            recordingType: text(item.recordingType) || 'VIDEO',
            recordingUrl: text(item.recordingUrl),
          },
        ];
      })
    : [];

  return {
    id: value.id,
    title: value.title,
    shortDescription: text(value.shortDescription),
    detailedDescription: text(value.detailedDescription),
    bannerImageUrl: text(value.bannerImageUrl),
    lifecycleStatus: text(value.lifecycleStatus) || 'SCHEDULED',
    accessType: text(value.accessType),
    pricePaise: number(value.pricePaise),
    currency: text(value.currency),
    speakerName: text(value.speakerName),
    speakerDescription: text(value.speakerDescription),
    scheduledStartAt: text(value.scheduledStartAt),
    timezone: text(value.timezone),
    durationMinutes: number(value.durationMinutes),
    series,
    recordings,
    access: isRecord(value.access) ? { hasAccess: value.access.hasAccess === true } : undefined,
    joinAvailability: isRecord(value.joinAvailability)
      ? { canJoin: value.joinAvailability.canJoin === true, message: text(value.joinAvailability.message) }
      : undefined,
  };
};

const errorMessage = (value: unknown, fallback: string): string => {
  if (isRecord(value) && isRecord(value.response) && isRecord(value.response.data)) {
    const error = value.response.data.error;
    if (isRecord(error) && typeof error.message === 'string') return error.message;
  }
  return value instanceof Error && value.message ? value.message : fallback;
};

export default function WebinarDetail() {
  const params = useParams();
  const slugValue = params?.slugOrId;
  const slugOrId = typeof slugValue === 'string' ? slugValue : undefined;
  const router = useRouter();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const authInitialized = useAuthStore((s) => s.authInitialized);
  const user = useAuthStore((s) => s.user);

  const {
    fetchWebinarDetail,
    requestJoinLink,
    requestRecordingAccess,
    initiateWebinarPurchase,
    verifyWebinarPayment,
  } = useWebinarStore();

  const [webinar, setWebinar] = useState<WebinarRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [joinFallbackUrl, setJoinFallbackUrl] = useState<string | null>(null);
  const [playbackUrls, setPlaybackUrls] = useState<Record<string, string>>({});

  const refreshDetail = useCallback(async () => {
    if (!slugOrId || !authInitialized) return;
    try {
      const data = await fetchWebinarDetail(slugOrId, isAuthenticated);
      setWebinar(normalizeWebinar(data));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Webinar not found'));
    } finally {
      setLoading(false);
    }
  }, [slugOrId, authInitialized, isAuthenticated, fetchWebinarDetail]);

  useEffect(() => {
    let active = true;
    if (!slugOrId || !authInitialized) return undefined;
    fetchWebinarDetail(slugOrId, isAuthenticated)
      .then((data) => {
        if (!active) return;
        setWebinar(normalizeWebinar(data));
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(errorMessage(err, 'Webinar not found'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slugOrId, authInitialized, isAuthenticated, fetchWebinarDetail]);

  const handleJoin = async () => {
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    setJoining(true);
    setJoinFallbackUrl(null);
    try {
      if (!webinar) return;
      const joinData = await requestJoinLink(webinar.id);
      const navResult = openSafeExternalUrl(joinData?.zoomMeetingUrl);
      if (!navResult.ok) {
        toast.error(navResult.error);
        if (navResult.fallbackUrl) setJoinFallbackUrl(navResult.fallbackUrl);
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Unable to join webinar right now.'));
    } finally {
      setJoining(false);
    }
  };

  const handlePurchase = async () => {
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    setPurchasing(true);
    try {
      if (!webinar) return;
      const rawData = await initiateWebinarPurchase(webinar.id);
      const data: PurchaseData | null =
        isRecord(rawData) && isRecord(rawData.order) && typeof rawData.order.id === 'string'
          ? {
              order: { id: rawData.order.id },
              razorpayConfig: isRecord(rawData.razorpayConfig)
                ? {
                    key: text(rawData.razorpayConfig.key),
                    orderId: text(rawData.razorpayConfig.orderId),
                    amount: number(rawData.razorpayConfig.amount),
                    currency: text(rawData.razorpayConfig.currency),
                  }
                : undefined,
            }
          : null;
      if (!data) throw new Error('Invalid purchase response');
      const { key, orderId: rzpOrderId, amount, currency } = data.razorpayConfig || {};
      if (!key || !rzpOrderId || amount === undefined) {
        throw new Error('Payment configuration is unavailable');
      }
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        toast.error('Failed to load payment gateway. Please check your connection.');
        return;
      }

      const rzp = new window.Razorpay({
        key,
        amount,
        currency: currency || 'INR',
        name: 'Astro Sushil',
        description: webinar.title,
        order_id: rzpOrderId,
        prefill: {
          name: user?.fullName || '',
          email: user?.email || '',
          contact: user?.phoneNumber || '',
        },
        handler: async (response) => {
          try {
            await verifyWebinarPayment({
              orderId: data.order.id,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            toast.success('Payment verified! Access unlocked.');
            await refreshDetail();
          } catch (verifyErr) {
            toast.error(
              errorMessage(verifyErr, 'Payment verification failed. Contact support if amount was debited.'),
            );
          }
        },
        modal: {
          ondismiss: () => toast('Payment cancelled.'),
        },
      });
      rzp.on('payment.failed', (resp) => {
        toast.error(resp?.error?.description || 'Payment failed. Please try again.');
      });
      rzp.open();
    } catch (err) {
      toast.error(errorMessage(err, 'Unable to initiate purchase.'));
    } finally {
      setPurchasing(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 animate-pulse space-y-6">
        <div className="h-64 bg-black/10 rounded-2xl" />
        <div className="h-8 bg-black/10 rounded-full w-2/3" />
        <div className="h-24 bg-black/10 rounded-xl" />
      </div>
    );
  }

  if (error || !webinar) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-heading text-2xl font-bold text-gray-900">Webinar Not Found</h1>
        <p className="font-body text-gray-600">
          {error || 'This webinar may have been unpublished or removed.'}
        </p>
        <Link
          href="/webinars"
          className="inline-block px-6 py-2.5 rounded-full bg-primary text-white font-semibold text-sm"
        >
          Browse Webinars
        </Link>
      </div>
    );
  }

  const hasAccess = Boolean(webinar.access?.hasAccess);
  const canJoin =
    hasAccess && (webinar.lifecycleStatus === 'SCHEDULED' || webinar.lifecycleStatus === 'LIVE');
  const isCancelled = webinar.lifecycleStatus === 'CANCELLED';
  const isCompleted = webinar.lifecycleStatus === 'COMPLETED';
  const priceLabel = formatWebinarPrice(webinar.pricePaise, webinar.accessType, webinar.currency);

  return (
    <div className="min-h-screen bg-white">
      <Seo title={`${webinar.title} | Astro Sushil Webinars`} description={webinar.shortDescription} />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        <div className="text-xs font-body text-gray-500 flex items-center gap-2">
          <Link href="/webinars" className="hover:text-primary">
            Webinars
          </Link>
          <span>/</span>
          <span className="text-gray-800 truncate">{webinar.title}</span>
        </div>

        {/* Banner */}
        <div className="rounded-2xl overflow-hidden border border-black/10 bg-black/5 max-h-96">
          {webinar.bannerImageUrl ? (
            <img
              src={webinar.bannerImageUrl}
              alt={webinar.title}
              className="w-full h-72 sm:h-96 object-cover"
            />
          ) : (
            <div className="w-full h-64 flex items-center justify-center bg-gradient-to-br from-primary/15 to-primary/5 text-primary">
              <Video size={56} />
            </div>
          )}
        </div>

        {/* Main grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <div>
              <div className="flex flex-wrap gap-2 mb-3">
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-900">
                  {webinar.lifecycleStatus}
                </span>
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-900">
                  {priceLabel}
                </span>
              </div>
              <h1 className="font-heading text-2xl sm:text-3xl font-bold text-gray-900">{webinar.title}</h1>
              <p className="font-body text-gray-700 mt-3 text-base">{webinar.shortDescription}</p>
            </div>

            <div className="p-5 rounded-2xl bg-amber-50/40 border border-black/10 space-y-2">
              <h2 className="font-heading text-lg font-bold text-gray-900">About This Webinar</h2>
              <p className="font-body text-sm text-gray-700 whitespace-pre-line leading-relaxed">
                {webinar.detailedDescription}
              </p>
            </div>

            {/* Speaker */}
            <div className="p-5 rounded-2xl border border-black/10 flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <User size={22} />
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-primary">Speaker</div>
                <h3 className="font-heading text-base font-bold text-gray-900">{webinar.speakerName}</h3>
                {webinar.speakerDescription && (
                  <p className="font-body text-sm text-gray-600 mt-1">{webinar.speakerDescription}</p>
                )}
              </div>
            </div>

            {/* Series info */}
            {webinar.series?.length > 0 && (
              <div className="p-5 rounded-2xl border border-black/10 space-y-2">
                <h3 className="font-heading text-base font-bold text-gray-900 flex items-center gap-2">
                  <Layers size={18} className="text-primary" /> Part of Webinar Series
                </h3>
                <div className="flex flex-wrap gap-2">
                  {webinar.series.map((s) => (
                    <Link
                      key={s.id}
                      href={`/webinar-series/${s.slug || s.id}`}
                      className="px-3 py-1.5 rounded-full bg-gray-100 hover:bg-primary/10 text-xs font-semibold text-gray-800"
                    >
                      {s.title} (Session #{s.sessionOrder})
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Recordings */}
            {webinar.recordings?.length > 0 && (
              <div className="p-5 rounded-2xl border border-black/10 space-y-4">
                <h3 className="font-heading text-lg font-bold text-gray-900 flex items-center gap-2">
                  <Film size={18} className="text-primary" /> Available Recordings
                </h3>
                <div className="space-y-4">
                  {webinar.recordings.map((rec) => {
                    const resolvedUrl = playbackUrls[rec.id] || rec.recordingUrl;
                    return (
                      <div key={rec.id} className="p-4 rounded-xl bg-gray-50 border border-black/5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-gray-900">{rec.title}</span>
                          <span className="text-xs px-2 py-0.5 rounded bg-gray-200 text-gray-700">
                            {rec.recordingType}
                          </span>
                        </div>
                        {resolvedUrl &&
                        (rec.recordingType === 'MP4' || rec.recordingType === 'STORAGE_FILE') ? (
                          <video controls className="w-full rounded-lg max-h-72 bg-black" src={resolvedUrl} />
                        ) : resolvedUrl ? (
                          <a
                            href={resolvedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                          >
                            <PlayCircle size={16} /> Watch Recording <ExternalLink size={14} />
                          </a>
                        ) : isAuthenticated && hasAccess ? (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const recData = await requestRecordingAccess(webinar.id, rec.id);
                                const recording =
                                  isRecord(recData) && isRecord(recData.recording)
                                    ? recData.recording
                                    : undefined;
                                const url = recording ? text(recording.playbackUrl) : undefined;
                                if (url) setPlaybackUrls((prev) => ({ ...prev, [rec.id]: url }));
                              } catch (recErr) {
                                toast.error(errorMessage(recErr, 'Unable to load recording.'));
                              }
                            }}
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline cursor-pointer"
                          >
                            <PlayCircle size={16} /> Load Recording
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Action Card */}
          <div className="lg:col-span-1">
            <div className="sticky top-24 p-6 rounded-2xl border border-black/10 shadow-sm bg-white space-y-4">
              <div className="text-2xl font-heading font-bold text-gray-900">{priceLabel}</div>

              <div className="space-y-2 text-sm font-body text-gray-700">
                <div className="flex items-center gap-2">
                  <Calendar size={16} className="text-primary shrink-0" />
                  <span>{formatWebinarDateTime(webinar.scheduledStartAt, webinar.timezone)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-primary shrink-0" />
                  <span>
                    {webinar.durationMinutes} minutes · {webinar.timezone}
                  </span>
                </div>
              </div>

              {isCancelled ? (
                <div className="p-3 rounded-xl bg-rose-50 text-rose-800 text-xs font-semibold">
                  This webinar has been cancelled.
                </div>
              ) : !isAuthenticated ? (
                <Link
                  href="/login"
                  className="w-full block text-center py-3 px-4 rounded-full bg-primary text-white font-semibold text-sm hover:opacity-95 transition"
                >
                  {webinar.accessType === 'FREE' ? 'Login to Join Free' : 'Login to Purchase'}
                </Link>
              ) : canJoin ? (
                <div className="space-y-2">
                  {webinar.joinAvailability && !webinar.joinAvailability.canJoin ? (
                    <div className="p-3 rounded-xl bg-amber-50 text-amber-900 text-xs font-semibold">
                      {webinar.joinAvailability.message}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={joining}
                      onClick={handleJoin}
                      className="w-full py-3 px-4 rounded-full bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 transition cursor-pointer disabled:opacity-60"
                    >
                      {joining ? 'Preparing Zoom Link…' : 'Join Webinar'}
                    </button>
                  )}
                  {joinFallbackUrl && (
                    <a
                      href={joinFallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-center text-xs text-primary font-semibold underline"
                    >
                      Open Zoom Meeting Directly
                    </a>
                  )}
                </div>
              ) : isCompleted && hasAccess ? (
                <div className="p-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">
                  This live session has ended. Check recordings below if available.
                </div>
              ) : webinar.accessType === 'PAID' && !hasAccess ? (
                <button
                  type="button"
                  disabled={purchasing}
                  onClick={handlePurchase}
                  className="w-full py-3 px-4 rounded-full bg-primary text-white font-semibold text-sm hover:opacity-95 transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  <Lock size={15} />
                  {purchasing ? 'Starting Checkout…' : `Purchase Access (${priceLabel})`}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
