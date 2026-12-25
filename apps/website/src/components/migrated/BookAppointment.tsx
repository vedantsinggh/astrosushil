import { CHECKOUT_OTP_ENABLED } from '../../config/features';
/* eslint-disable no-unused-vars */
/* eslint-disable react-hooks/exhaustive-deps */
import { useState, useEffect, useRef, type ChangeEvent, type Dispatch, type SetStateAction } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Phone,
  Video,
  MapPin,
  MessageCircle,
  Clock,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Check,
  Shield,
  Loader2,
  CalendarDays,
  ChevronDown,
  User,
  Star,
} from 'lucide-react';
import PageHero from '../../components/HeroPage';
import { useConsultationStore } from '../../store/useConsultationStore';
import { useAuthStore } from '../../store/useAuthStore';
import GuestCheckoutOtp from '../../components/GuestCheckoutOtp';
import { SavedProfilePicker } from '../../components/migrated/BirthProfiles';
import { useRouter } from 'next/navigation';
import MiniCalendar from '../../components/migrated/MiniCalendar';
import { MODE_LABELS, fmt } from '../../components/migrated/ConsultationConstants';
import toast from 'react-hot-toast';
import { trackPurchase } from '../../utils/analytics';
import PhoneInput from '../../lib/phoneInput';
import type {
  ConsultationBookingForm,
  ConsultationMode,
  ConsultationModeView,
  ConsultationPlan,
  ConsultationSlot,
} from '../../types/consultation';
import type { RazorpayOptions, RazorpayResponse } from '../../utils/webinarCheckout';

type FormState = ConsultationBookingForm;
type Option = { value: string; label: string; subtitle?: string };
type FieldErrors = Partial<Record<keyof FormState, string>>;
type SavedDate = Date | null;
type SavedProfile = {
  id: string;
  fullName?: string;
  dob?: string;
  timeOfBirth?: string;
  birthPlace?: string;
};

const MODE_ICONS = {
  audio: <Phone size={13} />,
  video: <Video size={13} />,
  in_person: <MapPin size={13} />,
  message: <img src="/logo/whatsapp-logo.webp" alt="" className="w-3.5 h-3.5 object-contain" />,
};

const STEPS = ['Choose Service', 'Pick Date & Slot', 'Your Details', 'Confirm'];

const FIELDS: Array<{
  key: keyof FormState;
  label: string;
  type: string;
  placeholder: string;
}> = [
  {
    key: 'name',
    label: 'Full Name',
    type: 'text',
    placeholder: 'Your full name',
  },
  {
    key: 'phone',
    label: 'Phone Number',
    type: 'tel',
    placeholder: 'Mobile number',
  },
  {
    key: 'email',
    label: 'Email Address',
    type: 'email',
    placeholder: 'Your email address',
  },
  { key: 'dob', label: 'Date of Birth', type: 'date', placeholder: '' },
  { key: 'tob', label: 'Time of Birth', type: 'time', placeholder: '' },
  {
    key: 'pob',
    label: 'Place of Birth',
    type: 'text',
    placeholder: 'City, State, Country',
  },
  {
    key: 'notes',
    label: 'Questions / Notes (optional)',
    type: 'textarea',
    placeholder: 'What would you like to know?',
  },
];

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const toBackendDate = (date: Date): string => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};
const toBackendSlot = (slot: ConsultationSlot): string => `${slot.startTime}-${slot.endTime}`;

/** What the customer pays for a mode, in rupees: the price with GST (normalised by the store). */
const modePrice = (mode: ConsultationModeView | undefined): number => {
  if (!mode) return 0;
  if (typeof mode.priceWithGst === 'number') return mode.priceWithGst;
  return typeof mode.price === 'number' ? mode.price : mode.price?.inr || 0;
};

const toBookingMode = (mode: ConsultationMode): Uppercase<ConsultationMode> => {
  if (mode === 'audio') return 'AUDIO';
  if (mode === 'video') return 'VIDEO';
  if (mode === 'in_person') return 'IN_PERSON';
  return 'MESSAGE';
};

function StepIndicator({
  step,
  steps = STEPS,
}: {
  step: number;
  steps?: readonly string[];
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-center gap-0 mb-10">
      {steps.map((label, i) => {
        const num = i + 1;
        const done = step > num;
        const current = step === num;
        return (
          <div key={label} className="flex items-center">
            <div className="flex flex-col items-center gap-1.5">
              <motion.div
                animate={{
                  scale: current ? 1.15 : 1,
                  backgroundColor: done ? '#100D42' : current ? 'var(--color-primary, #100D42)' : '#e5e7eb',
                }}
                transition={{ duration: 0.3 }}
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shadow-sm"
                style={{ color: done || current ? '#fff' : '#9ca3af' }}
              >
                {done ? <Check size={13} /> : num}
              </motion.div>
              <span
                className={`text-[10px] font-semibold hidden sm:block whitespace-nowrap transition-colors ${current ? 'text-primary' : done ? 'text-primary' : 'text-black/30'}`}
              >
                {label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className={`w-12 sm:w-20 h-0.5 mx-1 -mt-3.5 transition-colors duration-500 ${done ? 'bg-primary' : 'bg-gray-200'}`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function CustomDropdown({
  label,
  icon,
  value,
  placeholder,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  icon: React.ReactNode;
  value: string;
  placeholder: string;
  options: Option[];
  onChange: (value: string) => void;
  disabled?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={ref} className="relative">
      <p className="text-xs font-semibold text-primary/60 mb-1.5 uppercase tracking-widest">{label}</p>
      <button
        type="button"
        onClick={() => !disabled && setOpen((p) => !p)}
        disabled={disabled}
        className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium transition-all duration-200
          ${disabled ? 'bg-gray-50 border-gray-100 text-black/30 cursor-not-allowed' : 'bg-white border-black/10 hover:border-primary/40 text-primary cursor-pointer shadow-sm hover:shadow-md'}
          ${open ? 'border-primary/50 ring-2 ring-primary/10' : ''}`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className={`shrink-0 ${selected ? 'text-primary' : 'text-black/25'}`}>{icon}</span>
          <span className={`truncate ${selected ? 'text-primary font-semibold' : 'text-black/35'}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          size={15}
          className={`shrink-0 text-black/30 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute z-50 top-full mt-1.5 w-full bg-white border border-black/8 rounded-xl shadow-xl overflow-hidden"
          >
            {options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 text-sm text-left hover:bg-primary/5 transition-colors
                  ${opt.value === value ? 'bg-primary/8 text-primary font-semibold' : 'text-black/70'}`}
              >
                {opt.value === value && <Check size={13} className="text-primary shrink-0" />}
                <span className={opt.value === value ? '' : 'pl-5.25'}>{opt.label}</span>
                {opt.subtitle && <span className="ml-auto text-xs text-black/30">{opt.subtitle}</span>}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ModePill({
  modeObj,
  selected,
  onClick,
}: {
  modeObj: ConsultationModeView;
  selected: boolean;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-semibold transition-all duration-200 cursor-pointer
        ${
          selected
            ? 'bg-primary text-white border-primary shadow-sm shadow-primary/25'
            : 'bg-white text-primary border-primary/25 hover:bg-primary/8 hover:border-primary/40'
        }`}
    >
      {MODE_ICONS[modeObj.mode]}
      {MODE_LABELS[modeObj.mode] || modeObj.mode}
      {selected && <span className="ml-1 font-bold">· {fmt(modePrice(modeObj))}</span>}
    </button>
  );
}

function Step1({
  consultations,
  selectedCategory,
  setSelectedCategory,
  selectedPlanId,
  setSelectedPlanId,
  selectedModeIdx,
  setSelectedModeIdx,
}: {
  consultations: ConsultationPlan[];
  selectedCategory: string;
  setSelectedCategory: Dispatch<SetStateAction<string>>;
  selectedPlanId: string;
  setSelectedPlanId: Dispatch<SetStateAction<string>>;
  selectedModeIdx: number;
  setSelectedModeIdx: Dispatch<SetStateAction<number>>;
}): React.JSX.Element {
  // Derive unique categories (use "type" as category: normal / special)
  const categories = [
    { value: 'normal', label: 'Normal Consultation' },
    { value: 'special', label: 'Special Consultation' },
  ];

  const filteredPlans = consultations.filter((c) => c.type === selectedCategory && c.isActive);

  const planOptions = filteredPlans.map((p) => ({
    value: p._id || '',
    label: p.title || 'Consultation',
    subtitle: (p.duration ?? 0) > 0 ? `${p.duration} min` : '',
  }));

  const selectedPlan = filteredPlans.find((p) => p._id === selectedPlanId);
  const modes = selectedPlan?.modes || [];

  // Changing the category or the service resets what depends on it. Done in the handlers, not in
  // effects: an effect would also run when this step remounts (Back from step 2) and clear the
  // customer's choice.
  const changeCategory = (value: string): void => {
    if (value === selectedCategory) return;
    setSelectedCategory(value);
    setSelectedPlanId('');
    setSelectedModeIdx(0);
  };
  const changePlan = (value: string): void => {
    if (value === selectedPlanId) return;
    setSelectedPlanId(value);
    setSelectedModeIdx(0);
  };

  return (
    <motion.div
      key="step1"
      initial={{ opacity: 0, x: 30 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <CustomDropdown
        label="Category"
        icon={<Star size={15} />}
        value={selectedCategory}
        placeholder="Select category"
        options={categories}
        onChange={changeCategory}
      />

      <CustomDropdown
        label="Service"
        icon={<Sparkles size={15} />}
        value={selectedPlanId}
        placeholder="Select service"
        options={planOptions}
        onChange={changePlan}
        disabled={!selectedCategory}
      />

      {/* Plan detail card */}
      <AnimatePresence mode="wait">
        {selectedPlan && (
          <motion.div
            key={selectedPlan._id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3 }}
            className="bg-[#F9F7FF] border border-primary/10 rounded-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-4 border-b border-primary/8">
              <h3 className="font-bold text-primary text-base">{selectedPlan.title}</h3>
              {(selectedPlan.responseDays ?? 0) > 0 && (
                <p className="text-xs text-black/40 mt-0.5 flex items-center gap-1">
                  <Clock size={11} /> Appointment within {selectedPlan.responseDays} days
                </p>
              )}
              {selectedPlan.description && (
                <p className="text-xs text-black/50 mt-2 leading-relaxed">{selectedPlan.description}</p>
              )}
            </div>

            {/* Includes */}
            {(selectedPlan.includes ?? []).length > 0 && (
              <div className="px-5 py-4 border-b border-primary/8">
                <p className="text-[10px] font-bold text-primary/50 uppercase tracking-widest mb-3">
                  Includes
                </p>
                <div className="space-y-2">
                  {(selectedPlan.includes ?? []).map((item, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <Sparkles size={12} className="shrink-0 text-primary mt-0.5" />
                      <p className="text-xs text-black/60 leading-relaxed">{item}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Mode selection */}
            <div className="px-5 py-4">
              <p className="text-[10px] font-bold text-primary/50 uppercase tracking-widest mb-3">
                Select Mode
              </p>
              <div className="flex flex-wrap gap-2">
                {modes.map((m, i) => (
                  <ModePill
                    key={m._id}
                    modeObj={m}
                    selected={selectedModeIdx === i}
                    onClick={() => setSelectedModeIdx(i)}
                  />
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs text-black/40">
                  {modes[selectedModeIdx]?.mode === 'message' ? (
                    <>
                      <Clock size={11} /> Response within {selectedPlan.responseDays || 0} days
                    </>
                  ) : (selectedPlan.duration ?? 0) > 0 ? (
                    <>
                      <Clock size={11} /> {selectedPlan.duration} min session
                    </>
                  ) : null}
                </span>
                <span className="font-bold text-primary text-xl">
                  {modes[selectedModeIdx] ? fmt(modePrice(modes[selectedModeIdx])) : '—'}
                </span>
              </div>
            </div>

            {selectedPlan.note && (
              <div className="px-5 pb-4">
                <p className="text-[11px] text-black/40 leading-relaxed">
                  <span className="font-semibold text-black/55">Note: </span>
                  {selectedPlan.note}
                </p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function Step2({
  consultation,
  selectedDate,
  setSelectedDate,
  selectedSlot,
  setSelectedSlot,
  displaySlots,
  slotsLoading,
  slotMessage,
  onDateSelect,
}: {
  consultation: ConsultationPlan | undefined;
  selectedDate: SavedDate;
  setSelectedDate: Dispatch<SetStateAction<SavedDate>>;
  selectedSlot: ConsultationSlot | null;
  setSelectedSlot: Dispatch<SetStateAction<ConsultationSlot | null>>;
  displaySlots: ConsultationSlot[];
  slotsLoading: boolean;
  slotMessage: string;
  onDateSelect: (date: Date) => Promise<void>;
}): React.JSX.Element {
  return (
    <motion.div
      key="step2"
      initial={{ opacity: 0, x: 30 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <div>
        <p className="text-xs font-semibold text-primary/60 uppercase tracking-widest mb-3">Select Date</p>
        <MiniCalendar
          selected={selectedDate}
          onSelect={onDateSelect}
          blockedDates={consultation?.unavailableDates || []}
        />
      </div>

      <AnimatePresence>
        {selectedDate && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <p className="text-xs font-semibold text-primary/60 uppercase tracking-widest mb-3">
              Available Slots (IST) —{' '}
              {selectedDate.toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
              })}
            </p>

            {slotsLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 size={24} className="animate-spin text-primary/40" />
              </div>
            ) : slotMessage && displaySlots.length === 0 ? (
              <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                <Clock size={14} className="text-amber-500 shrink-0" />
                <p className="text-xs text-amber-700">{slotMessage}</p>
              </div>
            ) : displaySlots.length === 0 ? (
              <p className="text-sm text-black/40 text-center py-6">No slots available for this date.</p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {displaySlots.map((slot, i) => {
                  const isSelected = selectedSlot?.startTime === slot.startTime;
                  return (
                    <motion.button
                      key={i}
                      type="button"
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => setSelectedSlot(slot)}
                      className={`py-2.5 px-1 rounded-xl text-xs font-semibold border transition-all duration-150 text-center cursor-pointer
                        ${
                          isSelected
                            ? 'border-primary bg-primary text-white shadow-md shadow-primary/25'
                            : 'border-black/10 text-black/60 bg-white hover:border-primary/40 hover:text-primary'
                        }`}
                    >
                      {slot.startTime}
                      <span className="block text-[10px] opacity-70">{slot.endTime}</span>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function Step3({
  form,
  setForm,
  errors,
}: {
  form: FormState;
  setForm: Dispatch<SetStateAction<FormState>>;
  errors: FieldErrors;
}): React.JSX.Element {
  return (
    <motion.div
      key="step3"
      initial={{ opacity: 0, x: 30 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4"
    >
      <p className="text-xs text-black/40 leading-relaxed">
        Please fill in your details accurately for the best consultation experience.
      </p>
      <SavedProfilePicker
        label="Use a saved birth profile"
        onPick={(p: Record<string, unknown>) =>
          setForm((prev) => ({
            ...prev,
            name: typeof p.fullName === 'string' ? p.fullName : '',
            dob: typeof p.dob === 'string' ? p.dob : '',
            tob: typeof p.timeOfBirth === 'string' ? p.timeOfBirth : '',
            pob: typeof p.birthPlace === 'string' ? p.birthPlace : '',
            birthProfileId: typeof p.id === 'string' ? p.id : undefined,
          }))
        }
      />
      {FIELDS.map(({ key, label, type, placeholder }) => (
        <div key={key}>
          <label className="block text-xs font-semibold text-primary/70 mb-1">{label}</label>
          {type === 'textarea' ? (
            <textarea
              rows={3}
              maxLength={1000}
              placeholder={placeholder}
              value={form[key]}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl border border-black/12 bg-white text-primary text-sm placeholder-black/25 focus:outline-none focus:border-primary/40 focus:ring-1 focus:ring-primary/20 transition-all resize-none"
            />
          ) : key === 'phone' ? (
            <PhoneInput
              country="in"
              value={form.phone.startsWith('+') ? form.phone.slice(1) : form.phone}
              onChange={(value) => setForm((f) => ({ ...f, phone: '+' + value }))}
              enableSearch
              containerStyle={{ width: '100%' }}
              inputStyle={{
                width: '100%',
                background: 'white',
                border: errors.phone ? '1px solid #fca5a5' : '1px solid rgba(0,0,0,0.12)',
                borderRadius: '0.75rem',
                color: '#100D42',
                fontSize: '0.875rem',
                height: '42px',
                paddingLeft: '50px',
                fontFamily: 'inherit',
              }}
              buttonStyle={{
                background: 'white',
                border: 'none',
                borderRight: errors.phone ? '1px solid #fca5a5' : '1px solid rgba(0,0,0,0.12)',
                borderRadius: '0.75rem 0 0 0.75rem',
              }}
              dropdownStyle={{
                background: 'white',
                color: '#100D42',
                border: '1px solid rgba(0,0,0,0.12)',
                borderRadius: '0.5rem',
                zIndex: 50,
              }}
              inputProps={{ autoComplete: 'tel', 'aria-label': 'Phone number' }}
            />
          ) : (
            <input
              type={type}
              placeholder={placeholder}
              value={form[key]}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              className={`w-full px-3.5 py-2.5 rounded-xl border bg-white text-primary text-sm placeholder-black/25 focus:outline-none focus:ring-1 transition-all
                ${errors[key] ? 'border-red-300 focus:border-red-400 focus:ring-red-100' : 'border-black/12 focus:border-primary/40 focus:ring-primary/20'}`}
            />
          )}
          {errors[key] && <p className="text-[11px] text-red-500 mt-0.5">{errors[key]}</p>}
        </div>
      ))}
    </motion.div>
  );
}

function Step4({
  plan,
  activeMode,
  selectedDate,
  selectedSlot,
  form,
}: {
  plan: ConsultationPlan | undefined;
  activeMode: ConsultationModeView | undefined;
  selectedDate: SavedDate;
  selectedSlot: ConsultationSlot | null;
  form: FormState;
}): React.JSX.Element {
  const price = modePrice(activeMode);
  // The total is the price with GST (the API's priceWithGst), whatever the GST type.
  const gstEnabled = activeMode?.gst?.enabled !== false;
  const rows = [
    { label: 'Service', value: plan?.title },
    { label: 'Mode', value: activeMode ? (MODE_LABELS[activeMode.mode] ?? activeMode.mode) : '' },
    activeMode?.mode !== 'in_person' &&
      activeMode?.mode !== 'message' && { label: 'Duration', value: `${plan?.duration} Min` },
    activeMode?.mode === 'message' && {
      label: 'Response time',
      value: `Within ${plan?.responseDays || 0} days`,
    },
    {
      label: 'Date',
      value: selectedDate?.toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    },
    activeMode?.mode === 'in_person'
      ? { label: 'Time', value: selectedSlot ? selectedSlot.startTime : '' }
      : {
          label: 'Slot',
          value: selectedSlot ? `${selectedSlot.startTime} – ${selectedSlot.endTime}` : '',
        },
    { label: 'Name', value: form.name },
    { label: 'Phone', value: form.phone },
    { label: 'DOB', value: form.dob },
    { label: 'Time of Birth', value: form.tob },
    { label: 'Place of Birth', value: form.pob },
    form.notes && { label: 'Notes', value: form.notes },
  ].filter(
    (row): row is { label: string; value: string } =>
      Boolean(row) &&
      typeof row === 'object' &&
      'value' in row &&
      typeof row.value === 'string' &&
      row.value !== '',
  );

  return (
    <motion.div
      key="step4"
      initial={{ opacity: 0, x: 30 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4"
    >
      <div className="bg-[#F9F7FF] border border-primary/10 rounded-2xl p-5 space-y-3">
        <p className="text-[10px] font-bold text-primary/50 uppercase tracking-widest">Booking Summary</p>
        {rows.map(({ label, value }) => (
          <div key={label} className="flex justify-between gap-3 text-sm">
            <span className="text-black/40 shrink-0">{label}</span>
            <span className="text-primary font-semibold text-right">{value}</span>
          </div>
        ))}
        <div className="border-t border-dashed border-primary/15 pt-3 flex justify-between items-baseline">
          <span className="font-bold text-primary">Total</span>
          <span className="font-bold text-primary text-2xl">{fmt(price)}</span>
        </div>
        {gstEnabled && <p className="text-[10px] text-black/35 text-right -mt-2">Inclusive of GST</p>}
      </div>

      <div className="flex items-start gap-2.5 bg-primary/10 border border-primary/20 rounded-xl px-4 py-3">
        <Shield size={14} className="text-primary shrink-0 mt-0.5" />
      </div>
    </motion.div>
  );
}

export default function Bookappointment() {
  const [step, setStep] = useState(1);

  const [selectedCategory, setSelectedCategory] = useState('normal');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [selectedModeIdx, setSelectedModeIdx] = useState(0);

  const [selectedDate, setSelectedDate] = useState<SavedDate>(null);
  const [selectedSlot, setSelectedSlot] = useState<ConsultationSlot | null>(null);
  const [localSlots, setLocalSlots] = useState<ConsultationSlot[]>([]);
  const [slotMessage, setSlotMessage] = useState('');

  const [form, setForm] = useState<FormState>({
    name: '',
    phone: '',
    email: '',
    dob: '',
    tob: '',
    pob: '',
    notes: '',
    birthProfileId: undefined,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [guestOtpOpen, setGuestOtpOpen] = useState(false);

  const {
    consultations,
    consultationsLoading,
    getConsultations,
    getSlots,
    slots,
    slotsLoading,
    createUserBooking,
    verifyConsultationPayment,
    bookingLoading,
    paymentVerificationLoading,
  } = useConsultationStore();
  const { isAuthenticated } = useAuthStore();
  const user = useAuthStore((s) => s.user);

  // The account's own name and phone, unless the customer has typed something already.
  useEffect(() => {
    if (!user) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time prefill from the account
    setForm((prev) => ({
      ...prev,
      name: prev.name || user.fullName || '',
      phone: prev.phone || user.phoneNumber || '',
      email: prev.email || user.email || '',
    }));
  }, [user]);
  const router = useRouter();

  useEffect(() => {
    getConsultations();
  }, []);

  const activePlans = consultations.filter((c) => c.type === selectedCategory && c.isActive);
  const selectedPlan = activePlans.find((p) => p._id === selectedPlanId);
  const activeMode = selectedPlan?.modes?.[selectedModeIdx];
  const isMessageConsultation = activeMode?.mode === 'message';
  const stepLabels = isMessageConsultation ? ['Choose Service', 'Your Details', 'Confirm'] : STEPS;
  const displayStep = isMessageConsultation && step > 1 ? step - 1 : step;
  const resolvedPrice = modePrice(activeMode);

  // Only the slots of the date selected now (the store keeps the previous date's on an error).
  const displaySlots = localSlots;

  // Another service or mode: its slots differ (length, availability), so pick the date again.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset dependent selection
    setSelectedDate(null);
    setSelectedSlot(null);
    setLocalSlots([]);
    setSlotMessage('');
  }, [selectedPlanId, selectedModeIdx]);

  const handleDateSelect = async (date: Date): Promise<void> => {
    if (!selectedPlan?._id) {
      return;
    }
    setSelectedDate(date);
    setSelectedSlot(null);
    setSlotMessage('');
    setLocalSlots([]);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const res = await getSlots({
      consultationId: selectedPlan._id,
      date: `${year}-${month}-${day}`,
    });
    if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
      setLocalSlots(res.data);
    } else if (res?.message) {
      setSlotMessage(typeof res.message === 'string' ? res.message : 'No slots available.');
    }
  };

  const validateStep3 = (): boolean => {
    const e: FieldErrors = {};
    if (!form.name.trim()) e.name = 'Name is required';
    if (!form.phone.trim() || !/^\+?[1-9]\d{6,14}$/.test(form.phone.trim()))
      e.phone = 'Enter a valid phone number';
    if (!form.dob) e.dob = 'Date of birth required';
    if (!form.tob) e.tob = 'Time of birth required';
    if (!form.pob.trim()) e.pob = 'Place of birth required';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && selectedPlan && activeMode) {
      setStep(isMessageConsultation ? 3 : 2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (step === 2 && selectedDate && selectedSlot) {
      setStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (step === 3 && validateStep3()) {
      setStep(4);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    setStep((s) => (isMessageConsultation && s === 3 ? 1 : Math.max(1, s - 1)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleConfirmAndPay = async () => {
    if (!selectedPlan || !activeMode || (!isMessageConsultation && (!selectedDate || !selectedSlot))) {
      return;
    }
    const bookingDate = selectedDate;
    const bookingSlot = selectedSlot;
    const payableDate = bookingDate || new Date(0);
    const payableSlot = bookingSlot || { startTime: '', endTime: '' };
    if (!useAuthStore.getState().isAuthenticated) {
      if (CHECKOUT_OTP_ENABLED) {
        setGuestOtpOpen(true);
      } else {
        toast.error('Please login to book a consultation');
        router.push('/register/');
      }
      return;
    }

    const bookingPayload = {
      consultationId: selectedPlan._id || '',
      mode: toBookingMode(activeMode.mode),
      ...(isMessageConsultation
        ? {}
        : { date: toBackendDate(payableDate), slot: toBackendSlot(payableSlot) }),
      userId: useAuthStore.getState().user?.id ?? useAuthStore.getState().user?._id,
      name: form.name,
      phone: form.phone,
      dob: form.dob,
      tob: form.tob,
      pob: form.pob,
      notes: form.notes,
      currency: 'INR',
      exchangeRate: 1,
      ...(form.birthProfileId ? { birthProfileId: form.birthProfileId } : {}),
    };

    const bookingRes = await createUserBooking(bookingPayload);
    if (!bookingRes?.success) return;

    const data = bookingRes.data || {};
    const bookingId = data.booking?.id ?? data.booking?._id;
    const { key, orderId, amount, currency } = data.razorpayConfig || {};

    if (typeof bookingId !== 'string' || !key || !orderId) {
      toast.error('Payment config error: missing key or orderId from server.');
      return;
    }

    const razorpayLoaded = await loadRazorpay();
    if (!razorpayLoaded) {
      toast.error('Failed to load payment gateway.');
      return;
    }

    if (amount === undefined || typeof amount !== 'number') {
      toast.error('Payment config error: missing amount from server.');
      return;
    }

    const options: RazorpayOptions = {
      key,
      amount,
      currency: typeof currency === 'string' ? currency : 'INR',
      name: 'Consultation Booking',
      description: selectedPlan?.title,
      order_id: orderId,
      prefill: {
        name: form.name,
        contact: form.phone,
        email: user?.email || '',
      },
      theme: { color: '#100D42' },
      handler: async (response: RazorpayResponse) => {
        const verifyRes = await verifyConsultationPayment({
          bookingId,
          razorpayOrderId: response.razorpay_order_id,
          razorpayPaymentId: response.razorpay_payment_id,
          razorpaySignature: response.razorpay_signature,
        });
        if (verifyRes?.success) {
          trackPurchase({
            orderId: bookingId,
            amount: amount / 100,
            productName: selectedPlan?.title || 'Consultation Booking',
          });
          toast.success('Booking confirmed! 🎉');
          router.push('/dashboard/');
        }
      },
      modal: { ondismiss: () => console.warn('Razorpay closed by user.') },
    };

    if (!window.Razorpay) {
      toast.error('Failed to load payment gateway.');
      return;
    }

    const rzp = new window.Razorpay(options);
    rzp.on('payment.failed', (r) =>
      toast.error(`Payment failed: ${r.error?.description || 'Please try again.'}`),
    );
    rzp.open();
  };

  const isProcessing = bookingLoading || paymentVerificationLoading;

  const canNext =
    (step === 1 && selectedPlan && activeMode) || (step === 2 && selectedDate && selectedSlot) || step === 3;

  return (
    <>
      <PageHero
        title="Book Your Appointment"
        breadcrumbs={[
          { label: 'Home', href: '/' },
          { label: 'Consultation', href: '/online-consultations/' },
        ]}
      />

      <section className="w-full bg-[#f5f7f6] py-12 sm:py-16 lg:py-20 min-h-screen">
        <div className="max-w-2xl mx-auto px-4 sm:px-6">
          {/* Step indicator */}
          <StepIndicator step={displayStep} steps={stepLabels} />

          {/* Card */}
          <div className="bg-white rounded-3xl border border-black/6 shadow-sm overflow-hidden">
            {/* Card header */}
            <div className="px-6 sm:px-8 py-5 border-b border-black/5 bg-linear-to-r from-primary/3 to-transparent">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
                  <CalendarDays size={17} className="text-primary" />
                </div>
                <div>
                  <h2 className="font-bold text-primary text-base">{stepLabels[displayStep - 1]}</h2>
                  <p className="text-xs text-black/35">
                    Step {displayStep} of {stepLabels.length}
                  </p>
                </div>
              </div>
            </div>

            {/* Card body */}
            <div className="px-6 sm:px-8 py-6">
              {consultationsLoading ? (
                <div className="flex justify-center py-16">
                  <Loader2 size={28} className="animate-spin text-primary/40" />
                </div>
              ) : (
                <AnimatePresence mode="wait">
                  {step === 1 && (
                    <Step1
                      key="s1"
                      consultations={consultations}
                      selectedCategory={selectedCategory}
                      setSelectedCategory={setSelectedCategory}
                      selectedPlanId={selectedPlanId}
                      setSelectedPlanId={setSelectedPlanId}
                      selectedModeIdx={selectedModeIdx}
                      setSelectedModeIdx={setSelectedModeIdx}
                    />
                  )}
                  {step === 2 && !isMessageConsultation && (
                    <Step2
                      key="s2"
                      consultation={selectedPlan}
                      selectedDate={selectedDate}
                      setSelectedDate={setSelectedDate}
                      selectedSlot={selectedSlot}
                      setSelectedSlot={setSelectedSlot}
                      displaySlots={displaySlots}
                      slotsLoading={slotsLoading}
                      slotMessage={slotMessage}
                      onDateSelect={handleDateSelect}
                    />
                  )}
                  {step === 3 && <Step3 key="s3" form={form} setForm={setForm} errors={errors} />}
                  {step === 4 && (
                    <Step4
                      key="s4"
                      plan={selectedPlan}
                      activeMode={activeMode}
                      selectedDate={selectedDate}
                      selectedSlot={selectedSlot}
                      form={form}
                    />
                  )}
                </AnimatePresence>
              )}
            </div>

            {/* Card footer – navigation */}
            <div className="px-6 sm:px-8 py-5 border-t border-black/5 bg-gray-50/50 flex gap-3">
              {step > 1 && (
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={isProcessing}
                  className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl border border-black/12 text-black/50 text-sm font-semibold hover:border-primary/30 hover:text-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft size={15} /> Back
                </button>
              )}

              {step < 4 ? (
                <motion.button
                  type="button"
                  onClick={handleNext}
                  disabled={!canNext}
                  whileHover={canNext ? { scale: 1.02 } : {}}
                  whileTap={canNext ? { scale: 0.97 } : {}}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-white font-bold text-sm hover:bg-primary/85 disabled:opacity-35 disabled:cursor-not-allowed transition-all shadow-md shadow-primary/20"
                >
                  Continue <ChevronRight size={15} />
                </motion.button>
              ) : (
                <motion.button
                  type="button"
                  onClick={() => handleConfirmAndPay()}
                  disabled={isProcessing}
                  whileHover={!isProcessing ? { scale: 1.02 } : {}}
                  whileTap={!isProcessing ? { scale: 0.97 } : {}}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-white font-bold text-sm hover:bg-primary/85 disabled:opacity-60 disabled:cursor-not-allowed transition-all shadow-md shadow-primary/20"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />{' '}
                      {bookingLoading ? 'Creating booking…' : 'Verifying payment…'}
                    </>
                  ) : (
                    <>
                      <Shield size={14} /> Confirm & Pay {fmt(resolvedPrice)}
                    </>
                  )}
                </motion.button>
              )}
            </div>
          </div>
        </div>
      </section>

      {guestOtpOpen && (
        <GuestCheckoutOtp
          fullName={form.name}
          phoneNumber={form.phone}
          email={form.email}
          onCancel={() => setGuestOtpOpen(false)}
          onComplete={async (verifiedUserId) => {
            const auth = useAuthStore.getState();
            const currentId = auth.user?.id ?? auth.user?._id;

            if (!verifiedUserId || !auth.isAuthenticated || currentId !== verifiedUserId) {
              throw new Error('Customer session changed.');
            }

            setGuestOtpOpen(false);
            await handleConfirmAndPay();
          }}
        />
      )}
    </>
  );
}
