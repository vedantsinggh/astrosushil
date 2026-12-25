'use client';

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { motion } from 'framer-motion';
import { Camera, ChevronDown, Save, User } from 'lucide-react';
import PhoneInput from '../../lib/phoneInput';
import { BirthProfilesSection } from './BirthProfiles';
import { useAuthStore } from '../../store/useAuthStore';

type FormState = {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  gender: string;
  dob: string;
  birthPlace: string;
  birthTime: string;
};

type InputProps = {
  label: string;
  id: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  type?: string;
  readOnly?: boolean;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
};

const emptyForm: FormState = {
  firstName: '',
  lastName: '',
  email: '',
  phoneNumber: '',
  gender: 'male',
  dob: '',
  birthPlace: '',
  birthTime: '',
};

const stringField = (value: unknown): string => (typeof value === 'string' ? value : '');

function FloatInput({
  label,
  id,
  value,
  onChange,
  type = 'text',
  readOnly,
  icon: Icon,
}: InputProps): ReactNode {
  return (
    <div className="relative">
      <label
        htmlFor={id}
        className="absolute -top-2.5 left-3 z-10 bg-secondary px-1 text-[11px] font-body tracking-wider text-black/45"
      >
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        className={`w-full rounded-xl border border-black/15 px-4 py-3.5 text-sm font-body text-black outline-none transition-all focus:border-primary/60 focus:ring-2 focus:ring-primary/15 ${readOnly ? 'cursor-default opacity-60' : ''} ${Icon ? 'pr-10' : ''}`}
      />
      {Icon ? (
        <Icon
          size={16}
          className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-black/30"
        />
      ) : null}
    </div>
  );
}

export default function MyProfile(): ReactNode {
  const { user, updateProfile, updateProfilePhoto, loading, getProfile } = useAuthStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const parts = (user.fullName || '').trim().split(/\s+/).filter(Boolean);
    setForm({
      firstName: stringField(user.firstName) || parts[0] || '',
      lastName: stringField(user.lastName) || parts.slice(1).join(' ') || '',
      email: stringField(user.email),
      phoneNumber: stringField(user.phoneNumber),
      gender: stringField(user.gender) || 'male',
      dob: stringField(user.dob),
      birthPlace: stringField(user.birthPlace),
      birthTime: stringField(user.birthTime),
    });
    setPreview(stringField(user.profilePhoto) || null);
  }, [user]);

  useEffect(() => {
    if (!user) void getProfile();
  }, [getProfile, user]);

  const setField = (field: keyof FormState) => (event: ChangeEvent<HTMLInputElement>) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };

  const handlePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPreview(URL.createObjectURL(file));
    const result = await updateProfilePhoto();
    if (result.success) await getProfile();
    else {
      toast.error(result.error || 'Upload failed');
      setPreview(stringField(user?.profilePhoto) || null);
    }
  };

  const handleSubmit = async () => {
    const result = await updateProfile({ fullName: `${form.firstName} ${form.lastName}`.trim() });
    if (result.success) toast.success('Profile updated!');
    else toast.error(result.error || 'Failed to update');
  };

  if (!user && loading) {
    return (
      <div className="flex animate-pulse flex-col gap-6">
        <div className="h-28 w-28 rounded-2xl bg-black/8" />
        <div className="grid grid-cols-2 gap-5">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="h-12 rounded-xl bg-black/8" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col gap-8"
    >
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-end">
        <div className="relative shrink-0">
          <div className="h-28 w-28 overflow-hidden rounded-2xl border-2 border-dashed border-primary/30 bg-secondary/20 sm:h-32 sm:w-32">
            {preview ? (
              <img src={preview} alt="Profile" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <User size={40} className="text-primary/25" />
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Change photo"
            className="absolute -bottom-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white shadow-md"
          >
            <Camera size={14} />
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
        </div>
        <div className="text-center sm:text-left">
          <p className="font-heading text-xl text-black">
            {`${form.firstName} ${form.lastName}`.trim() || '—'}
          </p>
          <p className="mt-0.5 text-sm text-black/45">{form.email || '—'}</p>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="mt-3 rounded-xl bg-primary px-5 py-2 text-xs font-medium text-white"
          >
            Update Profile
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2">
        <FloatInput
          label="First Name"
          id="firstName"
          value={form.firstName}
          onChange={setField('firstName')}
        />
        <FloatInput label="Last Name" id="lastName" value={form.lastName} onChange={setField('lastName')} />
        <FloatInput
          label="Email"
          id="email"
          type="email"
          value={form.email}
          onChange={setField('email')}
          readOnly
        />
        <div className="relative">
          <label
            htmlFor="phoneNumber"
            className="absolute -top-2.5 left-3 z-10 bg-secondary px-1 text-[11px] font-body tracking-wider text-black/45"
          >
            Phone
          </label>
          <PhoneInput
            country="in"
            value={form.phoneNumber.startsWith('+') ? form.phoneNumber.slice(1) : form.phoneNumber}
            onChange={(value: string) => setForm((current) => ({ ...current, phoneNumber: `+${value}` }))}
            enableSearch
            disabled
            containerStyle={{ width: '100%', opacity: 0.6 }}
            inputStyle={{
              width: '100%',
              background: 'transparent',
              border: '1px solid rgba(0,0,0,0.15)',
              borderRadius: '0.75rem',
              color: 'black',
              fontSize: '0.875rem',
              height: '52px',
              paddingLeft: '50px',
              fontFamily: 'inherit',
            }}
            inputProps={{ id: 'phoneNumber', autoComplete: 'tel', 'aria-label': 'Phone number' }}
          />
        </div>
      </div>
      <div className="flex justify-end pt-2">
        <motion.button
          whileTap={{ scale: 0.97 }}
          type="button"
          onClick={handleSubmit}
          disabled={loading}
          className="flex items-center gap-2 rounded-xl bg-primary px-8 py-3 text-sm uppercase tracking-widest text-white shadow-lg disabled:opacity-60"
        >
          <Save size={15} />
          {loading ? 'Saving…' : 'Update'}
        </motion.button>
      </div>
      <BirthProfilesSection
        savedBirthDetails={
          typeof user?.savedBirthDetails === 'object' && user.savedBirthDetails !== null
            ? Object.fromEntries(Object.entries(user.savedBirthDetails))
            : undefined
        }
        accountName={user?.fullName}
      />
    </motion.div>
  );
}
