'use client';
import { motion } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';
type Booking = { date?: Date | string; slot?: { startTime?: string } };
export default function SuccessModal({
  booking,
  onClose,
}: {
  booking?: Booking | null;
  onClose: () => void;
}): React.JSX.Element {
  const date = booking?.date
    ? new Date(booking.date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })
    : '';
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
    >
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 22 }}
        className="w-full max-w-sm rounded-3xl bg-white p-8 text-center shadow-2xl"
      >
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
          <CheckCircle2 size={32} className="text-green-500" />
        </div>
        <h3 className="mb-2 font-heading text-xl font-bold text-primary">Booking Confirmed!</h3>
        <p className="mb-1 text-sm text-black/50">
          {date}
          {date ? ' at ' : ''}
          {booking?.slot?.startTime}
        </p>
        <p className="mb-6 text-xs text-black/35">A confirmation has been sent to your phone.</p>
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-2xl bg-primary py-3 text-sm font-bold text-white"
        >
          Done
        </button>
      </motion.div>
    </motion.div>
  );
}
