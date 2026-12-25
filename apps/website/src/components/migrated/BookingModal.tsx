'use client';

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronLeft, ChevronRight, Clock, Loader2, Shield, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { CHECKOUT_OTP_ENABLED } from '../../config/features';
import { useConsultationStore } from '../../store/useConsultationStore';
import { useAuthStore } from '../../store/useAuthStore';
import GuestCheckoutOtp from '../GuestCheckoutOtp';
import { SavedProfilePicker } from './BirthProfiles';
import MiniCalendar from './MiniCalendar';
import { MODE_LABELS } from './ConsultationConstants';
import { useCurrency } from '../../hooks/useCurrency';
import { trackPurchase } from '../../utils/analytics';
import PhoneInput from '../../lib/phoneInput';
import { loadRazorpayScript, type RazorpayOptions } from '../../utils/webinarCheckout';
import type {
  ConsultationBookingForm,
  ConsultationBookingPayload,
  ConsultationConfirmation,
  ConsultationMode,
  ConsultationPlan,
  ConsultationSlot,
} from '../../types/consultation';

const STEPS = ['Date & Slot', 'Your Details', 'Confirm'];
type Errors = Partial<Record<keyof ConsultationBookingForm, string>>;
type FormSetter = Dispatch<SetStateAction<ConsultationBookingForm>>;
type BookingModalProps = {
  consultation: ConsultationPlan;
  onClose: () => void;
  onConfirm: (confirmation: ConsultationConfirmation) => void | Promise<void>;
};

const modeOf = (value: unknown): ConsultationMode | undefined => {
  switch (value) {
    case 'audio':
    case 'video':
    case 'in_person':
    case 'message':
      return value;
    default:
      return undefined;
  }
};
const apiMode = (mode: ConsultationMode): 'AUDIO' | 'VIDEO' | 'IN_PERSON' | 'MESSAGE' =>
  mode === 'audio' ? 'AUDIO' : mode === 'video' ? 'VIDEO' : mode === 'in_person' ? 'IN_PERSON' : 'MESSAGE';
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const dateKey = (date: Date | null): string =>
  date
    ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    : '';
const slotText = (slot: ConsultationSlot | null): string => (slot ? `${slot.startTime}-${slot.endTime}` : '');
const amountOf = (plan: ConsultationPlan): number => {
  const mode = plan.selectedMode;
  const price = mode?.price;
  const base =
    typeof price === 'number'
      ? price
      : (price?.inr ?? (typeof plan.price === 'number' ? plan.price : (plan.price?.inr ?? 0)));
  return mode?.priceWithGst ?? plan.priceWithGst ?? base;
};

function StepBar({ step, labels }: { step: number; labels: string[] }): React.JSX.Element {
  return (
    <div className="flex items-center gap-0 px-5 sm:px-6 py-3 border-b border-black/5 shrink-0">
      {labels.map((label, index) => {
        const num = index + 1;
        const done = step > num;
        const current = step === num;
        return (
          <div key={label} className="flex items-center flex-1 last:flex-none">
            <div className="flex items-center gap-1.5">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${done ? 'bg-green-500 text-white' : current ? 'bg-primary text-white' : 'bg-secondary/40 text-black/30'}`}
              >
                {done ? <Check size={11} /> : num}
              </div>
              <span
                className={`text-[11px] hidden sm:block ${current ? 'text-primary font-semibold' : 'text-black/35'}`}
              >
                {label}
              </span>
            </div>
            {index < labels.length - 1 && (
              <div className={`flex-1 h-px mx-2 ${done ? 'bg-green-300' : 'bg-black/8'}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Step1({
  selectedDate,
  selectedSlot,
  onSlot,
  onDate,
  slots,
  loading,
  message,
  blockedDates,
}: {
  selectedDate: Date | null;
  selectedSlot: ConsultationSlot | null;
  onSlot: (slot: ConsultationSlot) => void;
  onDate: (date: Date) => void;
  slots: ConsultationSlot[];
  loading: boolean;
  message: string;
  blockedDates: string[];
}): React.JSX.Element {
  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="p-5 sm:p-6 space-y-5"
    >
      <div>
        <p className="text-xs font-semibold text-black/40 uppercase tracking-widest mb-3">Select Date</p>
        <MiniCalendar selected={selectedDate} onSelect={onDate} blockedDates={blockedDates} />
      </div>
      {selectedDate && (
        <div>
          <p className="text-xs font-semibold text-black/40 uppercase tracking-widest mb-3">
            Available Slots (IST)
          </p>
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 size={22} className="animate-spin text-primary/40" />
            </div>
          ) : message && slots.length === 0 ? (
            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              <Clock size={14} className="text-amber-500" />
              <p className="text-xs text-amber-700">{message}</p>
            </div>
          ) : slots.length === 0 ? (
            <p className="text-sm text-black/40 text-center py-4">No slots available for this date.</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {slots.map((slot) => (
                <button
                  key={`${slot.startTime}-${slot.endTime}`}
                  type="button"
                  onClick={() => onSlot(slot)}
                  className={`py-2 px-1 rounded-xl text-xs font-semibold border ${selectedSlot?.startTime === slot.startTime ? 'border-gold bg-gold text-white' : 'border-black/10 text-black/60 bg-white'}`}
                >
                  {slot.startTime} <span className="text-[10px]">– {slot.endTime}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}

const fields: Array<{
  key: keyof ConsultationBookingForm;
  label: string;
  type: 'text' | 'tel' | 'email' | 'date' | 'time' | 'textarea';
  placeholder: string;
}> = [
  { key: 'name', label: 'Full Name', type: 'text', placeholder: 'Your full name' },
  { key: 'phone', label: 'Phone Number', type: 'tel', placeholder: 'Mobile number' },
  { key: 'email', label: 'Email Address', type: 'email', placeholder: 'Your email address' },
  { key: 'dob', label: 'Date of Birth', type: 'date', placeholder: '' },
  { key: 'tob', label: 'Time of Birth', type: 'time', placeholder: '' },
  { key: 'pob', label: 'Place of Birth', type: 'text', placeholder: 'City, State, Country' },
  {
    key: 'notes',
    label: 'Your Questions / Notes (optional)',
    type: 'textarea',
    placeholder: 'What would you like to know?',
  },
];

function Step2({
  form,
  setForm,
  errors,
}: {
  form: ConsultationBookingForm;
  setForm: FormSetter;
  errors: Errors;
}): React.JSX.Element {
  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="p-5 sm:p-6 space-y-1"
    >
      <p className="text-xs text-black/40">
        Please fill in your details accurately for the best consultation experience.
      </p>
      <SavedProfilePicker
        label="Use a saved birth profile"
        onPick={(profile) =>
          setForm((previous) => ({
            ...previous,
            name: text(profile.fullName) || text(profile.name) || previous.name,
            dob: text(profile.dob) || text(profile.dateOfBirth) || previous.dob,
            tob: text(profile.timeOfBirth) || previous.tob,
            pob: text(profile.birthPlace) || text(profile.placeName) || previous.pob,
            ...(typeof profile.id === 'string' ? { birthProfileId: profile.id } : {}),
          }))
        }
      />
      {fields.map((field) => (
        <div key={field.key} className="flex flex-col gap-1 mt-1.5">
          <label className="text-[11px] font-semibold text-primary/70 mt-3">{field.label}</label>
          {field.key === 'phone' ? (
            <PhoneInput
              country="in"
              value={form.phone.replace(/^\+/, '')}
              onChange={(value: string) => setForm((previous) => ({ ...previous, phone: `+${value}` }))}
              enableSearch
              containerStyle={{ width: '100%' }}
              inputStyle={{ width: '100%' }}
            />
          ) : field.type === 'textarea' ? (
            <textarea
              rows={2}
              maxLength={1000}
              placeholder={field.placeholder}
              value={form[field.key]}
              onChange={(event) => setForm((previous) => ({ ...previous, [field.key]: event.target.value }))}
              className="w-full px-3 py-2.5 rounded-lg border border-black/12 bg-secondary/10 text-primary text-xs"
            />
          ) : (
            <input
              type={field.type}
              placeholder={field.placeholder}
              value={form[field.key]}
              onChange={(event) => setForm((previous) => ({ ...previous, [field.key]: event.target.value }))}
              className={`w-full px-3 py-2.5 rounded-lg border bg-secondary/10 text-primary text-xs ${errors[field.key] ? 'border-red-300' : 'border-black/12'}`}
            />
          )}
          {errors[field.key] && <p className="text-[10px] text-red-500">{errors[field.key]}</p>}
        </div>
      ))}
    </motion.div>
  );
}

function Step3({
  consultation,
  date,
  slot,
  form,
}: {
  consultation: ConsultationPlan;
  date: Date | null;
  slot: ConsultationSlot | null;
  form: ConsultationBookingForm;
}): React.JSX.Element {
  const { convert } = useCurrency();
  const mode = modeOf(consultation.selectedMode?.mode ?? consultation.mode);
  const amount = amountOf(consultation);
  const rows = [
    { label: 'Consultation', value: consultation.title },
    { label: 'Mode', value: mode ? (MODE_LABELS[mode] ?? mode) : '—' },
    { label: 'Date', value: date?.toLocaleDateString('en-IN') ?? '' },
    { label: 'Slot', value: slot ? slotText(slot) : '' },
    { label: 'Name', value: form.name },
    { label: 'Phone', value: form.phone },
    { label: 'DOB', value: form.dob },
    { label: 'Time of Birth', value: form.tob },
    { label: 'Place of Birth', value: form.pob },
  ].filter((row) => row.value);
  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="p-5 sm:p-6 space-y-4"
    >
      <div className="bg-secondary/20 border border-primary/10 rounded-2xl p-4 space-y-3">
        <p className="text-[10px] font-bold text-primary/50 uppercase tracking-widest">Booking Summary</p>
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-3 text-sm">
            <span className="text-black/40">{row.label}</span>
            <span className="text-primary font-semibold text-right">{row.value}</span>
          </div>
        ))}
        <div className="border-t border-dashed border-primary/15 pt-3 flex justify-between">
          <span className="font-bold text-primary">Total</span>
          <span className="font-bold text-primary text-xl">{amount > 0 ? convert(amount) : '—'}</span>
        </div>
      </div>
      <p className="text-[11px] text-black/45 text-center">
        By confirming, you agree to our Terms & No-Refund Policy.
      </p>
    </motion.div>
  );
}

export default function BookingModal({
  consultation,
  onClose,
  onConfirm,
}: BookingModalProps): React.JSX.Element {
  const { convert, currency, rates } = useCurrency();
  const store = useConsultationStore();
  const user = useAuthStore((state) => state.user);
  const [step, setStep] = useState(1);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<ConsultationSlot | null>(null);
  const [localSlots, setLocalSlots] = useState<ConsultationSlot[]>([]);
  const [slotMessage, setSlotMessage] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [guestOtpOpen, setGuestOtpOpen] = useState(false);
  const [form, setForm] = useState<ConsultationBookingForm>({
    name: '',
    phone: '',
    email: '',
    dob: '',
    tob: '',
    pob: '',
    notes: '',
  });
  const mode = modeOf(consultation.selectedMode?.mode ?? consultation.mode);
  const isMessage = mode === 'message';
  const currentStep = isMessage ? step + 1 : step;
  const amount = amountOf(consultation);
  const userId = user?.id ?? user?._id;
  useEffect(() => {
    if (user)
      setForm((previous) => ({
        ...previous,
        name: previous.name || user.fullName || '',
        phone: previous.phone || user.phoneNumber || '',
        email: previous.email || user.email || '',
      }));
  }, [user]);
  const blockedDates = consultation.unavailableDates ?? [];
  const handleDate = async (date: Date): Promise<void> => {
    setSelectedDate(date);
    setSelectedSlot(null);
    setSlotMessage('');
    setLocalSlots([]);
    const result = await store.getSlots({
      consultationId: consultation._id ?? consultation.id ?? '',
      date: dateKey(date),
    });
    if (result.success && result.data) setLocalSlots(result.data);
    else if (result.message) setSlotMessage(String(result.message));
  };
  const validate = (): boolean => {
    const next: Errors = {};
    if (!form.name.trim()) next.name = 'Name is required';
    if (!/^\+?[1-9]\d{6,14}$/.test(form.phone.trim())) next.phone = 'Enter a valid phone number';
    if (!form.dob) next.dob = 'Date of birth required';
    if (!form.tob) next.tob = 'Time of birth required';
    if (!form.pob.trim()) next.pob = 'Place of birth required';
    setErrors(next);
    return Object.keys(next).length === 0;
  };
  const confirm = async (): Promise<void> => {
    const consultationId = consultation._id ?? consultation.id;
    if (!consultationId || !mode || (!isMessage && (!selectedDate || !selectedSlot))) {
      toast.error('Please select a consultation slot.');
      return;
    }
    const date = selectedDate;
    const slot = selectedSlot;
    if (!isMessage && (!date || !slot)) return;
    const payload: ConsultationBookingPayload = {
      consultationId,
      mode: apiMode(mode),
      ...(isMessage ? {} : { date: dateKey(date), slot: slotText(slot) }),
      currency: currency.toUpperCase(),
      exchangeRate: rates[currency.toUpperCase()] ?? 1,
      ...(userId ? { userId } : {}),
      name: form.name,
      phone: form.phone,
      dob: form.dob,
      tob: form.tob,
      pob: form.pob,
      notes: form.notes,
      ...(form.birthProfileId ? { birthProfileId: form.birthProfileId } : {}),
    };
    if (!useAuthStore.getState().isAuthenticated) {
      if (CHECKOUT_OTP_ENABLED) setGuestOtpOpen(true);
      else toast.error('Please login to book a consultation');
      return;
    }
    const result = await store.createUserBooking(payload);
    const data = result.data;
    const config = data?.razorpayConfig;
    const bookingId = data?.booking?.id ?? data?.booking?._id;
    if (!result.success || !config || !bookingId) {
      if (result.success) toast.error('Payment config error: missing key or orderId from server.');
      return;
    }
    if (!(await loadRazorpayScript()) || !window.Razorpay) {
      toast.error('Failed to load payment gateway. Check your internet connection.');
      return;
    }
    const options: RazorpayOptions = {
      key: config.key,
      amount: config.amount,
      currency: config.currency ?? 'INR',
      name: 'Consultation Booking',
      description: consultation.title,
      order_id: config.orderId,
      prefill: { name: form.name, contact: form.phone, email: user?.email || '' },
      theme: { color: '#6366f1' },
      handler: async (response) => {
        const verified = await store.verifyConsultationPayment({
          bookingId,
          razorpayOrderId: response.razorpay_order_id,
          razorpayPaymentId: response.razorpay_payment_id,
          razorpaySignature: response.razorpay_signature,
        });
        if (verified.success) {
          trackPurchase({
            orderId: bookingId,
            amount: config.amount / 100,
            productId: consultationId,
            productName: consultation.title || 'Consultation Booking',
          });
          await onConfirm({ consultation, date, slot, form, bookingData: verified.data });
        }
      },
      modal: { ondismiss: () => toast('Payment cancelled') },
    };
    const rzp = new window.Razorpay(options);
    rzp.on('payment.failed', (response) => toast.error(response.error?.description ?? 'Please try again.'));
    rzp.open();
  };
  const processing = store.bookingLoading || store.paymentVerificationLoading;
  const next = (): void => {
    if (currentStep === 1 && selectedDate && selectedSlot) setStep(2);
    else if (currentStep === 2 && validate()) setStep((value) => value + 1);
  };
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 60 }}
        className="relative w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl max-h-[95vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-black/8">
          <div>
            <h3 className="font-bold text-primary text-base sm:text-lg">Book Consultation</h3>
            <p className="text-xs text-black/40 mt-0.5">
              {consultation.title} · {mode ? (MODE_LABELS[mode] ?? mode) : ''} ·{' '}
              {amount > 0 ? convert(amount) : '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center"
          >
            <X size={17} />
          </button>
        </div>
        <StepBar step={step} labels={isMessage ? ['Your Details', 'Confirm'] : STEPS} />
        <div className="flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            {currentStep === 1 && (
              <Step1
                selectedDate={selectedDate}
                selectedSlot={selectedSlot}
                onSlot={setSelectedSlot}
                onDate={(date) => void handleDate(date)}
                slots={localSlots}
                loading={store.slotsLoading}
                message={slotMessage}
                blockedDates={blockedDates}
              />
            )}
            {currentStep === 2 && <Step2 form={form} setForm={setForm} errors={errors} />}
            {currentStep === 3 && (
              <Step3 consultation={consultation} date={selectedDate} slot={selectedSlot} form={form} />
            )}
          </AnimatePresence>
        </div>
        <div className="flex gap-3 px-5 sm:px-6 py-4 border-t border-black/8">
          {step > 1 && (
            <button
              type="button"
              onClick={() => setStep((value) => value - 1)}
              disabled={processing}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-sm"
            >
              <ChevronLeft size={15} />
              Back
            </button>
          )}
          {currentStep < 3 ? (
            <button
              type="button"
              onClick={next}
              disabled={currentStep === 1 && (!selectedDate || !selectedSlot)}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-white font-bold text-sm"
            >
              Continue
              <ChevronRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={processing}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-white font-bold text-sm"
            >
              {processing ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Processing…
                </>
              ) : (
                <>
                  <Shield size={14} />
                  Confirm & Pay {amount > 0 ? convert(amount) : ''}
                </>
              )}
            </button>
          )}
        </div>
      </motion.div>
      {guestOtpOpen && (
        <GuestCheckoutOtp
          fullName={form.name}
          phoneNumber={form.phone}
          email={form.email}
          onCancel={() => setGuestOtpOpen(false)}
          onComplete={async (verifiedUserId) => {
            const auth = useAuthStore.getState();
            const currentId = auth.user?.id ?? auth.user?._id;
            if (!verifiedUserId || !auth.isAuthenticated || currentId !== verifiedUserId)
              throw new Error('Customer session changed.');
            setGuestOtpOpen(false);
            await confirm();
          }}
        />
      )}
    </motion.div>
  );
}
