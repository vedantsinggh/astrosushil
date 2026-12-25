'use client';
import { useState } from 'react';
import { Briefcase, Home, MapPin, X } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
type Form = {
  name: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  type: string;
};
interface Props {
  isOpen?: boolean;
  onClose: () => void;
  onAdd?: (value: Record<string, unknown>) => void;
  guestMode?: boolean;
  contactOnly?: boolean;
  onGuestDetails?: (value: Record<string, unknown>) => void;
  inline?: boolean;
  submitDisabled?: boolean;
}
const initial: Form = {
  name: '',
  email: '',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
  type: 'Home',
};
export function AddAddressModal({
  isOpen = true,
  onClose,
  onAdd,
  guestMode = false,
  contactOnly = false,
  onGuestDetails,
  inline = false,
  submitDisabled = false,
}: Props): React.JSX.Element | null {
  const { addAddress, loading } = useAuthStore();
  const [form, setForm] = useState<Form>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!isOpen) return null;
  const set = (key: keyof Form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: '' }));
  };
  const submit = async () => {
    const next: Record<string, string> = {};
    if (form.name.trim().length < 2) next.name = 'Name is required';
    if ((!guestMode || !contactOnly || form.phone.trim()) && !/^\+?[1-9]\d{6,14}$/.test(form.phone))
      next.phone = 'Enter a valid phone number';
    if (!guestMode || !contactOnly) {
      if (form.addressLine1.trim().length < 5) next.addressLine1 = 'Address is required';
      if (form.city.trim().length < 2) next.city = 'City is required';
      if (form.state.trim().length < 2) next.state = 'State is required';
      if (!/^\d{6}$/.test(form.pincode)) next.pincode = 'Enter valid 6-digit pincode';
    }
    if (guestMode && contactOnly && !form.phone.trim() && !form.email.trim())
      next.email = 'Enter your email or mobile number';
    if (Object.keys(next).length) {
      setErrors(next);
      return;
    }
    const payload = {
      fullName: form.name.trim(),
      phoneNumber: form.phone,
      addressLine1: form.addressLine1.trim(),
      addressLine2: form.addressLine2.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      postalCode: form.pincode,
      type: form.type.toLowerCase(),
      isDefault: false,
    };
    if (guestMode) {
      onGuestDetails?.({ ...payload, email: form.email.trim() });
      return;
    }
    const result = await addAddress(payload);
    if (result.success) {
      onAdd?.(result.data as Record<string, unknown>);
      onClose();
      setForm(initial);
    }
  };
  const field = (key: keyof Form, label: string, type = 'text', wide = false) => (
    <div className={wide ? 'col-span-2' : 'col-span-1'}>
      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
        {label}
      </label>
      <input
        type={type}
        value={form[key]}
        onChange={(event) => set(key, event.target.value)}
        className={`w-full px-4 py-2.5 rounded-xl border text-sm outline-none ${errors[key] ? 'border-red-400 bg-red-50' : 'border-gray-200 bg-gray-50'}`}
      />
      {errors[key] && <p className="text-xs text-red-500 mt-1">{errors[key]}</p>}
    </div>
  );
  return (
    <div
      className={
        inline
          ? 'bg-white rounded-2xl'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4'
      }
    >
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl">
        <div className="flex items-center justify-between px-6 py-5 border-b">
          <div>
            <h2 className="text-lg font-bold">
              {guestMode
                ? contactOnly
                  ? 'Contact Details'
                  : 'Customer Details & Delivery Address'
                : 'Add New Address'}
            </h2>
            <p className="text-xs text-gray-500">Fill in your details</p>
          </div>
          {!inline && (
            <button type="button" onClick={onClose}>
              <X size={18} />
            </button>
          )}
        </div>
        <div className="px-6 py-5 space-y-5">
          <div hidden={guestMode && contactOnly} className="flex gap-2">
            {['Home', 'Work', 'Other'].map((type) => (
              <button
                type="button"
                key={type}
                onClick={() => set('type', type)}
                className={`px-4 py-2 rounded-full text-xs border ${form.type === type ? 'bg-primary text-white' : 'border-gray-200'}`}
              >
                {type === 'Home' ? (
                  <Home className="inline w-3 h-3" />
                ) : type === 'Work' ? (
                  <Briefcase className="inline w-3 h-3" />
                ) : (
                  <MapPin className="inline w-3 h-3" />
                )}{' '}
                {type}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {field('name', 'Full Name', 'text', true)}
            {guestMode && field('email', 'Email Address', 'email', true)}
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                Phone Number
              </label>
              <input
                value={form.phone}
                onChange={(event) => set('phone', event.target.value)}
                className={`w-full px-4 py-2.5 rounded-xl border text-sm ${errors.phone ? 'border-red-400' : 'border-gray-200'}`}
              />
              {errors.phone && <p className="text-xs text-red-500">{errors.phone}</p>}
            </div>
            {!contactOnly && (
              <>
                {field('addressLine1', 'Address Line 1', 'text', true)}
                {field('addressLine2', 'Address Line 2', 'text', true)}
                {field('city', 'City')}
                {field('state', 'State')}
                {field('pincode', 'Pincode')}
              </>
            )}
          </div>
          <button
            type="button"
            disabled={loading || submitDisabled}
            onClick={() => void submit()}
            className="w-full py-3 rounded-xl bg-primary text-white font-semibold disabled:opacity-60"
          >
            {loading ? 'Saving...' : guestMode ? 'Continue' : 'Save Address'}
          </button>
        </div>
      </div>
    </div>
  );
}
