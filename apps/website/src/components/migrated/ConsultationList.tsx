'use client';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, Clock, Loader2, MapPin, Phone, Sparkles, Video } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import PageHero from '../HeroPage';
import BookingModal from './BookingModal';
import { useConsultationStore } from '../../store/useConsultationStore';
import { useAuthStore } from '../../store/useAuthStore';
import { CHECKOUT_OTP_ENABLED } from '../../config/features';
import { useCurrency } from '../../hooks/useCurrency';
type RecordValue = Record<string, unknown>;
const rec = (value: unknown): RecordValue =>
  value && typeof value === 'object' ? (value as RecordValue) : {};
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value || 0));
const icons: Record<string, React.ReactNode> = {
  audio: <Phone size={13} />,
  video: <Video size={13} />,
  in_person: <MapPin size={13} />,
  message: <img src="/logo/whatsapp-logo.webp" alt="" className="w-3.5 h-3.5" />,
};
function ConsultationCard({
  plan,
  onBook,
}: {
  plan: RecordValue;
  onBook: (plan: RecordValue) => void;
}): React.JSX.Element {
  const { convert } = useCurrency();
  const modes = Array.isArray(plan.modes) ? plan.modes.map(rec) : [];
  const [index, setIndex] = useState(0);
  const mode = modes[index] || modes[0] || {};
  const price = num(mode.priceWithGst ?? rec(mode.price).inr ?? mode.price);
  const title = str(plan.title);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white rounded-2xl border border-black/8 shadow-sm overflow-hidden"
    >
      <div className="px-5 pt-5 pb-4 border-b flex flex-wrap gap-2">
        {modes.map((item, itemIndex) => {
          const value = str(item.mode).toLowerCase();
          return (
            <button
              key={str(item._id) || value}
              type="button"
              onClick={() => setIndex(itemIndex)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium ${index === itemIndex ? 'bg-gold text-white' : 'bg-primary text-white'}`}
            >
              {icons[value]}
              {value === 'audio'
                ? 'Voice Call'
                : value === 'video'
                  ? 'Video Call'
                  : value === 'in_person'
                    ? 'In-Person'
                    : 'WhatsApp Message'}
            </button>
          );
        })}
        {!['in_person', 'message'].includes(str(mode.mode)) && (
          <span className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-semibold bg-secondary/60 text-primary">
            <Clock size={11} />
            Time Limit – {num(plan.duration)} Min.
          </span>
        )}
      </div>
      <div className="px-5 py-4 flex flex-col sm:flex-row gap-4">
        <div className="flex-1 space-y-2">
          <h3 className="font-heading font-bold text-primary text-base sm:text-2xl">{title}</h3>
          {str(plan.description)
            .split('.')
            .filter(Boolean)
            .map((part, partIndex) => (
              <p key={partIndex} className="text-sm text-black/70 leading-relaxed">
                {part}.
              </p>
            ))}
          {Array.isArray(plan.includes) && plan.includes.length > 0 && (
            <div className="bg-secondary border-l-4 border-l-primary rounded-xl px-4 py-3 space-y-1">
              <p className="text-sm font-bold text-primary uppercase tracking-widest mb-2">
                Includes Section
              </p>
              {plan.includes.map((item, itemIndex) => (
                <div key={itemIndex} className="flex items-center gap-2">
                  <Sparkles size={14} className="text-primary" />
                  {str(item)}
                </div>
              ))}
            </div>
          )}
          {str(plan.note) && (
            <p className="text-sm">
              <b>Note: </b>
              {str(plan.note)}
            </p>
          )}
        </div>
        <div className="flex md:flex-col items-center sm:items-end justify-between gap-3 sm:min-w-44">
          <div className="text-right">
            <motion.p key={price} className="font-bold text-primary text-2xl">
              {price > 0 ? convert(price) : '—'}
            </motion.p>
            {price > 0 && <p className="text-black/35 text-[11px]">Inclusive of all taxes</p>}
          </div>
          {modes.some((item) => str(item.mode) === 'in_person') ? (
            <Link
              href="/contact-us/"
              className="flex items-center gap-2 px-5 py-2.5 rounded-md bg-primary text-white text-sm"
            >
              Contact Now <ChevronRight size={15} />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => onBook({ ...plan, selectedMode: mode })}
              className="flex items-center gap-2 px-5 py-2.5 rounded-md bg-primary text-white text-sm"
            >
              Book Now <ChevronRight size={15} />
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
export default function ConsultationList(): React.JSX.Element {
  const params = useSearchParams();
  const router = useRouter();
  const type = params?.get('type') === 'special' ? 'special' : 'normal';
  const [selected, setSelected] = useState<RecordValue | null>(null);
  const { consultations, consultationsLoading, getConsultations } = useConsultationStore();
  const { isAuthenticated, authInitialized } = useAuthStore();
  useEffect(() => {
    void getConsultations();
  }, [getConsultations]);
  const plans = consultations.filter((item) => item.type === type && item.isActive) as RecordValue[];
  const book = (plan: RecordValue) => {
    if (CHECKOUT_OTP_ENABLED && !authInitialized) return;
    if (!isAuthenticated && !CHECKOUT_OTP_ENABLED) {
      toast.error('Please login to book a consultation');
      router.push('/dashboard/');
      return;
    }
    setSelected(plan);
  };
  return (
    <>
      <PageHero
        title="Book an Astrology Consultation"
        highlight="Consultation"
        subtitle="Choose the consultation that suits your needs. Receive personal guidance through detailed Kundli analysis."
        breadcrumbs={[
          { label: 'Home', href: '/' },
          { label: 'Consultation', href: '/online-consultations/' },
        ]}
      />
      <section className="w-full bg-white py-12 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => router.replace('/online-consultations/?type=normal')}
              className={`px-8 py-2.5 rounded-xl font-semibold ${type === 'normal' ? 'bg-gold text-white' : 'bg-primary text-white'}`}
            >
              Normal
            </button>
            <button
              type="button"
              onClick={() => router.replace('/online-consultations/?type=special')}
              className={`px-8 py-2.5 rounded-xl font-semibold ${type === 'special' ? 'bg-gold text-white' : 'bg-primary text-white'}`}
            >
              Special
            </button>
          </div>
          {consultationsLoading ? (
            <div className="flex justify-center py-16">
              <Loader2 size={28} className="animate-spin text-primary/50" />
            </div>
          ) : plans.length === 0 ? (
            <p className="text-center text-sm text-black/40 py-16">No consultations available.</p>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div key={type} className="space-y-4">
                {plans.map((plan) => (
                  <ConsultationCard key={str(plan._id) || str(plan.id)} plan={plan} onBook={book} />
                ))}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </section>
      <AnimatePresence>
        {selected && (
          <BookingModal
            consultation={selected}
            onClose={() => setSelected(null)}
            onConfirm={() => {
              setSelected(null);
              toast.success('Booking confirmed!');
              router.push('/online-consultations/booking-successful/');
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}
