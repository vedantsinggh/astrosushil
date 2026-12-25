'use client';

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Hash,
  Package,
  Phone,
  Timer,
  Video,
  XCircle,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useConsultationStore } from '../../store/useConsultationStore';

type Booking = Record<string, unknown> & {
  id?: string;
  _id?: string;
  consultationId?: Record<string, unknown>;
  consultationResponse?: Record<string, unknown>;
};
type Status = 'completed' | 'upcoming' | 'cancelled' | 'pending';
type NormalizedBooking = {
  id: string;
  orderId?: string;
  bookingId: string;
  name: string;
  mode: string;
  callType: string;
  bookedOn?: string;
  scheduledDate?: string;
  scheduledTime: string;
  duration: string;
  status: Status;
  amount: number;
  response?: string;
};
const FILTERS = ['All', 'Upcoming', 'Completed', 'Cancelled'] as const;
const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const fmtDate = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';

function normalize(booking: Booking): NormalizedBooking {
  const mode = text(booking.mode).toLowerCase();
  const date = text(booking.date);
  const scheduledDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date
    : /^\d{2}-\d{2}-\d{4}$/.test(date)
      ? date.split('-').reverse().join('-')
      : undefined;
  const statusText = text(booking.status).toLowerCase();
  const status: Status = ['booked', 'confirmed', 'rescheduled'].includes(statusText)
    ? 'upcoming'
    : statusText === 'pending_payment'
      ? 'pending'
      : statusText === 'cancelled'
        ? 'cancelled'
        : 'completed';
  const id = text(booking.id || booking._id);
  const consultation = booking.consultationId || {};
  const response = booking.consultationResponse || {};
  const amount =
    typeof booking.amount === 'number'
      ? booking.amount
      : typeof booking.amountPaise === 'number'
        ? booking.amountPaise / 100
        : 0;
  return {
    id,
    orderId: text(booking.orderId) || undefined,
    bookingId: `#${id.slice(-8).toUpperCase()}`,
    name: text(consultation.title || booking.title, 'Consultation'),
    mode,
    callType:
      (
        {
          audio: 'Voice Call',
          video: 'Video Call',
          in_person: 'In Person',
          message: 'WhatsApp Message',
        } as Record<string, string>
      )[mode] || text(booking.mode, 'Consultation'),
    bookedOn: text(booking.createdAt) || undefined,
    scheduledDate,
    scheduledTime:
      text(booking.startTime) || (typeof booking.slot === 'string' ? booking.slot.split('-')[0] : '—'),
    duration: String(booking.duration ?? booking.durationMinutes ?? '—'),
    status,
    amount,
    response: text(response.text) || undefined,
  };
}

const StatusBadge = ({ status }: { status: Status }) => {
  const config: Record<Status, { label: string; className: string; icon: React.JSX.Element }> = {
    completed: {
      label: 'Completed',
      className: 'bg-green-100 text-green-700',
      icon: <CheckCircle2 size={11} />,
    },
    upcoming: { label: 'Upcoming', className: 'bg-blue-50 text-blue-600', icon: <Timer size={11} /> },
    cancelled: { label: 'Cancelled', className: 'bg-red-50 text-red-500', icon: <XCircle size={11} /> },
    pending: { label: 'Pending', className: 'bg-amber-50 text-amber-600', icon: <AlertCircle size={11} /> },
  };
  const item = config[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${item.className}`}
    >
      {item.icon}
      {item.label}
    </span>
  );
};

function ConsultationCard({ item, index }: { item: NormalizedBooking; index: number }) {
  const router = useRouter();
  const { downloadBookingInvoice, cancelBooking } = useConsultationStore();
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const invoice = async () => {
    setInvoiceLoading(true);
    await downloadBookingInvoice(item.id, item.orderId);
    setInvoiceLoading(false);
  };
  const cancel = async () => {
    setCancelLoading(true);
    await cancelBooking(item.id);
    setCancelLoading(false);
    setConfirmCancel(false);
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      className="overflow-hidden rounded-2xl border border-black/8 bg-white shadow-sm"
    >
      <div className="flex flex-col sm:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:flex-row sm:p-5">
          <div className="sm:min-w-50">
            <p className="font-heading text-sm font-bold text-primary">{item.name}</p>
            <p className="mt-0.5 text-[11px] text-black/40">Astro Sushil</p>
            <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] text-white">
              {item.callType === 'Video Call' ? <Video size={10} /> : <Phone size={10} />}
              {item.callType}
            </span>
          </div>
          <div className="flex flex-1 flex-wrap gap-x-6 gap-y-3">
            <div>
              <p className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-black/30">
                <Hash size={9} /> Booking ID
              </p>
              <p className="text-xs font-medium text-primary">{item.bookingId}</p>
            </div>
            <div>
              <p className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-black/30">
                <Calendar size={9} /> Booked On
              </p>
              <p className="text-xs font-medium text-primary">{fmtDate(item.bookedOn)}</p>
            </div>
            <div>
              <p className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-black/30">
                <Clock size={9} /> Scheduled
              </p>
              <p className="text-xs font-medium text-primary">{fmtDate(item.scheduledDate)}</p>
              <p className="text-[10px] text-black/40">
                {item.scheduledTime} ({item.duration} mins)
              </p>
            </div>
            {item.response ? (
              <div className="basis-full rounded-xl bg-primary/5 px-3 py-2 text-xs text-primary">
                {item.response}
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-row items-center justify-between gap-3 bg-primary px-5 py-4 sm:min-w-40 sm:flex-col sm:justify-start">
          <StatusBadge status={item.status} />
          <p className="font-heading text-xl font-bold text-white">₹{item.amount.toLocaleString('en-IN')}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={invoice}
              disabled={invoiceLoading}
              className="rounded-xl border border-gold px-3 py-1.5 text-[11px] text-white disabled:opacity-60"
            >
              {invoiceLoading ? 'Loading…' : 'Invoice'}
            </button>
            <button
              type="button"
              onClick={() => router.push('/online-consultations/')}
              className="rounded-xl border border-gold px-3 py-1.5 text-[11px] text-white"
            >
              Book Again
            </button>
            {item.status === 'upcoming' || item.status === 'pending' ? (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="rounded-xl border border-red-400/70 px-3 py-1.5 text-[11px] text-red-200"
              >
                Cancel
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {confirmCancel ? (
        <div className="border-t bg-white p-4 text-right">
          <p className="mb-3 text-sm text-black/60">Cancel this consultation?</p>
          <button
            type="button"
            onClick={() => setConfirmCancel(false)}
            className="mr-2 rounded-xl border px-4 py-2 text-xs"
          >
            Keep Booking
          </button>
          <button
            type="button"
            onClick={cancel}
            disabled={cancelLoading}
            className="rounded-xl bg-red-600 px-4 py-2 text-xs text-white"
          >
            {cancelLoading ? 'Cancelling…' : 'Yes, Cancel'}
          </button>
        </div>
      ) : null}
    </motion.div>
  );
}

export default function MyConsultationsPage(): React.JSX.Element {
  const { myBookings, myBookingsLoading, getMyBookings } = useConsultationStore();
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<(typeof FILTERS)[number]>('All');
  useEffect(() => {
    void getMyBookings();
  }, [getMyBookings]);
  const consultations = useMemo(
    () => myBookings.map((booking) => normalize(booking as Booking)),
    [myBookings],
  );
  const filtered = useMemo(
    () =>
      consultations.filter(
        (item) =>
          (activeTab === 'All' || item.status === activeTab.toLowerCase()) &&
          (!search.trim() ||
            `${item.name} ${item.bookingId}`.toLowerCase().includes(search.trim().toLowerCase())),
      ),
    [activeTab, consultations, search],
  );
  return (
    <main className="min-h-screen">
      <div className="flex flex-wrap gap-2 pb-6">
        {FILTERS.map((tab) => (
          <button
            type="button"
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`rounded-full border px-4 py-1.5 text-xs ${activeTab === tab ? 'border-gold bg-gold text-white' : 'border-primary bg-primary text-white'}`}
          >
            {tab} (
            {tab === 'All'
              ? consultations.length
              : consultations.filter((item) => item.status === tab.toLowerCase()).length}
            )
          </button>
        ))}
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search consultations"
          className="ml-auto rounded-full border border-black/15 px-4 py-1.5 text-xs outline-none"
        />
      </div>
      {myBookingsLoading ? (
        <div className="flex items-center justify-center py-24">
          <Timer className="animate-pulse text-primary/40" />
        </div>
      ) : filtered.length ? (
        <div className="space-y-3">
          {filtered.map((item, index) => (
            <ConsultationCard key={item.id || index} item={item} index={index} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
          <Package size={40} className="text-primary/30" />
          <p className="font-heading text-lg text-primary/50">No consultations found</p>
          {search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="rounded-xl bg-primary px-5 py-2 text-sm text-white"
            >
              Clear search
            </button>
          ) : null}
        </div>
      )}
    </main>
  );
}
