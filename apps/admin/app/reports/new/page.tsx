'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../lib/auth-context';
import { CustomerOption, errorMessage } from '../../../lib/api/sales';
import {
  BirthDetailsInput,
  copyText,
  createStaffReportOrder,
  CreateStaffReportOrderInput,
  LANGUAGE_NAMES,
  listCustomerBirthProfiles,
  listReportProducts,
  MANUAL_PAYMENT_METHODS,
  ManualPaymentMethod,
  PAYMENT_METHOD_LABELS,
  PAYMENT_OPTION_LABELS,
  PaymentOption,
  PlaceResult,
  ReportLanguage,
  ReportPersonInput,
  ReportProduct,
  SavedBirthProfile,
  searchPlaces,
  StaffPaymentInput,
  StaffReportOrder,
  staffOrderState,
} from '../../../lib/api/report-orders';
import { formatDateTime, formatDay, formatPaise, rupeeInputToPaise } from '../../../components/sales/format';
import { CustomerSearch } from '../../../components/sales/CustomerSearch';
import { Badge, ConfirmDialog, ErrorBanner, Field, InfoBox, KeyValue, PageHeader, RequirePermission, SectionTitle, smallButton, tinyButton, useDebounced } from '../../../components/sales/ui';

type Gender = BirthDetailsInput['gender'];
type DiscountKind = 'NONE' | 'COUPON' | 'STAFF';

interface PersonState {
  kind: 'saved' | 'new';
  profileId: string;
  fullName: string;
  dateOfBirth: string;
  timeOfBirth: string;
  gender: Gender | '';
  place: PlaceResult | null;
}

const emptyPerson = (kind: PersonState['kind']): PersonState => ({ kind, profileId: '', fullName: '', dateOfBirth: '', timeOfBirth: '', gender: '', place: null });

const PAYMENT_CHOICES: Array<{ option: PaymentOption; label: string; hint: string }> = [
  { option: 'PAYMENT_LINK', label: 'Send Razorpay payment link', hint: 'The customer pays online through the link; the report starts once the payment arrives.' },
  { option: 'MANUAL', label: 'Payment already received', hint: 'You collected the money (cash, UPI, bank transfer, ...). The order is paid at once and gets an invoice number.' },
  { option: 'PAY_LATER', label: 'Customer will pay later (mark paid later)', hint: 'The order waits unpaid. Mark it paid from the staff report orders list when the customer pays.' },
  { option: 'COMPLIMENTARY', label: 'Complimentary (free)', hint: 'No charge and no invoice number. No coupon or discount applies.' },
];

/** Normalises the time input (HH:mm or HH:mm:ss) to HH:mm:ss. */
function timeWithSeconds(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

function PlaceSearch({ value, onChange }: { value: PlaceResult | null; onChange: (place: PlaceResult | null) => void }) {
  const [term, setTerm] = useState('');
  const debounced = useDebounced(term, 350);
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (value || debounced.trim().length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    searchPlaces(debounced)
      .then((rows) => {
        if (!cancelled) setResults(rows);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, value]);

  if (value) {
    return (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', background: 'var(--bg-subtle)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)' }}>
        <div style={{ fontSize: '0.82rem' }}>
          <strong>{value.displayName}</strong>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
            {value.latitude.toFixed(4)}, {value.longitude.toFixed(4)} · {value.timezone}
          </div>
        </div>
        <button type="button" className="btn btn-secondary" style={tinyButton} onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );
  }

  return (
    <div>
      <input type="text" className="input-control" placeholder="Type a city or town (at least 2 letters)" maxLength={100} value={term} onChange={(e) => setTerm(e.target.value)} />
      {term.trim().length >= 2 && (
        <div style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', marginTop: '0.4rem', maxHeight: '200px', overflowY: 'auto' }}>
          {error ? (
            <div style={{ padding: '0.6rem', fontSize: '0.8rem', color: 'var(--badge-danger-text)' }}>{error}</div>
          ) : isLoading ? (
            <div style={{ padding: '0.6rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>Searching…</div>
          ) : results.length === 0 ? (
            <div style={{ padding: '0.6rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>No places found.</div>
          ) : (
            results.map((place) => (
              <div key={place.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.82rem', minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{place.displayName}</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{place.timezone}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={tinyButton}
                  onClick={() => {
                    onChange(place);
                    setTerm('');
                  }}
                >
                  Select
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function PersonPicker({
  title,
  value,
  onChange,
  profiles,
  canUseSaved,
  savedNote,
}: {
  title: string;
  value: PersonState;
  onChange: (next: PersonState) => void;
  profiles: SavedBirthProfile[];
  canUseSaved: boolean;
  savedNote: string | null;
}) {
  const set = (patch: Partial<PersonState>) => onChange({ ...value, ...patch });
  return (
    <div style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '1rem', marginBottom: '1rem' }}>
      <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '0.75rem' }}>{title}</div>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
        <button type="button" className={`btn ${value.kind === 'saved' ? 'btn-primary' : 'btn-secondary'}`} style={smallButton} disabled={!canUseSaved} onClick={() => set({ kind: 'saved' })}>
          Saved birth profile
        </button>
        <button type="button" className={`btn ${value.kind === 'new' ? 'btn-primary' : 'btn-secondary'}`} style={smallButton} onClick={() => set({ kind: 'new' })}>
          Enter birth details
        </button>
      </div>
      {savedNote && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>{savedNote}</div>}
      {value.kind === 'saved' && canUseSaved ? (
        <Field label="Birth profile *">
          <select className="input-control" value={value.profileId} onChange={(e) => set({ profileId: e.target.value })}>
            <option value="">Choose…</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {formatDay(p.dateOfBirth)} {p.timeOfBirth}
                {p.placeName ? ` · ${p.placeName}` : ''}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          <Field label="Full name *">
            <input className="input-control" maxLength={100} value={value.fullName} onChange={(e) => set({ fullName: e.target.value })} />
          </Field>
          <Field label="Gender *">
            <select className="input-control" value={value.gender} onChange={(e) => set({ gender: e.target.value as Gender | '' })}>
              <option value="">Choose…</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Date of birth *">
            <input type="date" className="input-control" value={value.dateOfBirth} onChange={(e) => set({ dateOfBirth: e.target.value })} />
          </Field>
          <Field label="Time of birth * (local time at the birth place)">
            <input type="time" step={1} className="input-control" value={value.timeOfBirth} onChange={(e) => set({ timeOfBirth: e.target.value })} />
          </Field>
          <Field label="Birth place *" span={2}>
            <PlaceSearch value={value.place} onChange={(place) => set({ place })} />
          </Field>
        </div>
      )}
    </div>
  );
}

function personProblems(person: PersonState, label: string): string[] {
  if (person.kind === 'saved') return person.profileId ? [] : [`Choose a saved birth profile for ${label}`];
  const problems: string[] = [];
  if (!person.fullName.trim()) problems.push(`Enter the full name of ${label}`);
  if (!person.gender) problems.push(`Choose the gender of ${label}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(person.dateOfBirth)) problems.push(`Enter the date of birth of ${label}`);
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(person.timeOfBirth)) problems.push(`Enter the time of birth of ${label}`);
  if (!person.place) problems.push(`Search and select the birth place of ${label}`);
  return problems;
}

function personInput(person: PersonState): ReportPersonInput {
  if (person.kind === 'saved') return { birthProfileId: person.profileId };
  const place = person.place as PlaceResult;
  return {
    details: {
      fullName: person.fullName.trim(),
      dateOfBirth: person.dateOfBirth,
      timeOfBirth: timeWithSeconds(person.timeOfBirth),
      birthPlace: place.displayName,
      gender: person.gender as Gender,
      latitude: place.latitude,
      longitude: place.longitude,
      timezone: place.timezone,
    },
  };
}

function personSummary(person: PersonState, profiles: SavedBirthProfile[]): string {
  if (person.kind === 'saved') {
    const p = profiles.find((x) => x.id === person.profileId);
    return p ? `${p.name} (saved profile)` : 'Saved profile';
  }
  return `${person.fullName.trim()}, ${formatDay(person.dateOfBirth)} ${timeWithSeconds(person.timeOfBirth)}, ${person.place?.displayName ?? ''}`;
}

function OrderResult({ order, onAnother }: { order: StaffReportOrder; onAnother: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const state = staffOrderState(order);
  return (
    <div>
      <PageHeader crumbs={[{ label: 'Report Orders', href: '/reports' }, { label: 'Order report for customer' }]} title="Report order created" />
      <div className="card" style={{ maxWidth: 620 }}>
        <SectionTitle>{order.report ? `${order.report.title} (${LANGUAGE_NAMES[order.report.language] ?? order.report.language})` : 'Report'}</SectionTitle>
        <KeyValue label="Customer">{order.customer.fullName || order.customer.phoneNumber || order.customer.email}</KeyValue>
        <KeyValue label="Status">
          <Badge tone={state.tone}>{state.label}</Badge>
        </KeyValue>
        <KeyValue label="Payment">{order.paymentOption ? PAYMENT_OPTION_LABELS[order.paymentOption] : '—'}</KeyValue>
        {order.discountPaise > 0 && <KeyValue label="Discount">− {formatPaise(order.discountPaise)}</KeyValue>}
        <KeyValue label="GST">{formatPaise(order.taxPaise)}</KeyValue>
        <KeyValue label="Total amount">{formatPaise(order.amountPaise)}</KeyValue>
        <KeyValue label="Invoice number">{order.invoiceNumber || (order.paidAt && order.amountPaise > 0 ? 'Invoice being prepared' : 'Issued when paid')}</KeyValue>
        {order.paymentLink && (
          <div style={{ marginTop: '1rem' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Payment link</div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input className="input-control" readOnly value={order.paymentLink.shortUrl} onFocus={(e) => e.target.select()} />
              <button
                type="button"
                className="btn btn-secondary"
                style={smallButton}
                onClick={async () => setCopied((await copyText(order.paymentLink?.shortUrl ?? '')) ? 'Copied' : 'Copy failed: select the link and copy it')}
              >
                Copy
              </button>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
              Valid until {formatDateTime(order.paymentLink.expiresAt)}
              {order.paymentLink.isTestMode ? ' · Razorpay test mode: no real money is collected' : ''}
              {copied ? ` · ${copied}` : ''}
            </div>
          </div>
        )}
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.75rem' }}>
          {order.paidAt
            ? 'The report is being prepared and is delivered to the customer with the normal 24-hour delay.'
            : 'The report starts once the order is paid, and is then delivered with the normal 24-hour delay.'}
        </p>
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', flexWrap: 'wrap' }}>
          <Link href="/reports/orders" className="btn btn-primary">
            Staff report orders
          </Link>
          <button type="button" className="btn btn-secondary" onClick={onAnother}>
            Order another report
          </button>
        </div>
      </div>
    </div>
  );
}

function OrderReportScreen({ onAnother }: { onAnother: () => void }) {
  const { hasPermission } = useAuth();
  const canReadProfiles = hasPermission('users:read');

  const [products, setProducts] = useState<ReportProduct[]>([]);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);

  const [customerKind, setCustomerKind] = useState<'existing' | 'new'>('existing');
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const [profiles, setProfiles] = useState<SavedBirthProfile[]>([]);
  const [profilesError, setProfilesError] = useState<string | null>(null);

  const [reportId, setReportId] = useState('');
  const [language, setLanguage] = useState<ReportLanguage | ''>('');
  const [person, setPerson] = useState<PersonState>(emptyPerson('new'));
  const [partner, setPartner] = useState<PersonState>(emptyPerson('new'));

  const [paymentOption, setPaymentOption] = useState<PaymentOption>('PAYMENT_LINK');
  const [notifySms, setNotifySms] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [expiresText, setExpiresText] = useState('7');
  const [method, setMethod] = useState<ManualPaymentMethod>('UPI');
  const [reference, setReference] = useState('');

  const [discountKind, setDiscountKind] = useState<DiscountKind>('NONE');
  const [couponCode, setCouponCode] = useState('');
  const [discountText, setDiscountText] = useState('');
  const [note, setNote] = useState('');

  const [errors, setErrors] = useState<string[]>([]);
  const [pendingBody, setPendingBody] = useState<CreateStaffReportOrderInput | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [created, setCreated] = useState<StaffReportOrder | null>(null);

  useEffect(() => {
    listReportProducts()
      .then(setProducts)
      .catch((err) => setProductsError(errorMessage(err)))
      .finally(() => setIsLoadingProducts(false));
  }, []);

  const customerId = customerKind === 'existing' ? customer?.id ?? null : null;
  useEffect(() => {
    setProfiles([]);
    setProfilesError(null);
    setPerson((p) => ({ ...p, kind: 'new', profileId: '' }));
    setPartner((p) => ({ ...p, kind: 'new', profileId: '' }));
    if (!customerId || !canReadProfiles) return;
    let cancelled = false;
    listCustomerBirthProfiles(customerId)
      .then((rows) => {
        if (cancelled) return;
        setProfiles(rows);
        if (rows.length > 0) {
          setPerson((p) => ({ ...p, kind: 'saved' }));
          setPartner((p) => ({ ...p, kind: 'saved' }));
        }
      })
      .catch((err) => {
        if (!cancelled) setProfilesError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [customerId, canReadProfiles]);

  const sellable = useMemo(() => products.filter((p) => p.availableForPurchase && p.isActive && p.priceWithGstPaise > 0), [products]);
  const report = sellable.find((p) => p._id === reportId) ?? null;
  const isCouple = report?.requires === 'matchMakingDetails';
  const isFree = paymentOption === 'COMPLIMENTARY';

  const canUseSaved = Boolean(customerId) && canReadProfiles && profiles.length > 0;
  const savedNote = !customerId
    ? 'Saved birth profiles are offered once an existing customer is chosen.'
    : !canReadProfiles
      ? 'Saved birth profiles need the users:read permission; enter the birth details instead.'
      : profilesError
        ? `Saved birth profiles could not be loaded: ${profilesError}`
        : profiles.length === 0
          ? 'This customer has no saved birth profiles yet.'
          : null;

  const build = (): { errors: string[]; body: CreateStaffReportOrderInput | null } => {
    const problems: string[] = [];
    if (customerKind === 'existing') {
      if (!customer) problems.push('Choose an existing customer, or switch to “New customer”');
    } else {
      if (!name.trim()) problems.push('Full name is required for a new customer');
      if (phone.trim().length < 6 || phone.trim().length > 20) problems.push('Phone is required for a new customer (6 to 20 characters, with country code)');
      if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) problems.push('The e-mail address is not valid');
    }
    if (!report) problems.push('Choose a report');
    if (report && (!language || !report.languages.includes(language))) problems.push('Choose a language the report is available in');
    problems.push(...personProblems(person, isCouple ? 'the groom' : 'the person'));
    if (isCouple) {
      problems.push(...personProblems(partner, 'the bride'));
      if (person.kind === 'saved' && partner.kind === 'saved' && person.profileId && person.profileId === partner.profileId) {
        problems.push('The groom and the bride must be two different profiles');
      }
    }

    let payment: StaffPaymentInput | null = null;
    if (paymentOption === 'PAYMENT_LINK') {
      const days = Number(expiresText);
      if (!Number.isInteger(days) || days < 1 || days > 30) problems.push('The link validity must be 1 to 30 days');
      else payment = { option: 'PAYMENT_LINK', notifySms, notifyEmail, expiresInDays: days };
    } else if (paymentOption === 'MANUAL') {
      if (reference.length > 200) problems.push('The payment reference can be at most 200 characters');
      else payment = { option: 'MANUAL', received: { method, ...(reference.trim() ? { reference: reference.trim() } : {}) } };
    } else {
      payment = { option: paymentOption };
    }

    let discountPaise: number | undefined;
    let coupon: string | undefined;
    if (!isFree && discountKind === 'COUPON') {
      const code = couponCode.trim();
      if (code.length < 3 || code.length > 20) problems.push('The coupon code must be 3 to 20 characters');
      else coupon = code;
    } else if (!isFree && discountKind === 'STAFF') {
      const paise = rupeeInputToPaise(discountText);
      if (paise === null || paise <= 0) problems.push('Enter the staff discount in rupees');
      else if (report && paise > report.pricePaise) problems.push('The discount cannot be more than the report price');
      else discountPaise = paise;
    }
    if (note.length > 1000) problems.push('The note can be at most 1000 characters');

    if (problems.length > 0 || !report || !payment || !language) return { errors: problems, body: null };
    return {
      errors: problems,
      body: {
        ...(customerKind === 'existing' && customer ? { userId: customer.id } : { name: name.trim(), phone: phone.trim(), ...(email.trim() ? { email: email.trim() } : {}) }),
        item: {
          reportId: report._id,
          language,
          person: personInput(person),
          ...(isCouple ? { partner: personInput(partner) } : {}),
        },
        payment,
        ...(coupon ? { couponCode: coupon } : {}),
        ...(discountPaise !== undefined ? { discountPaise } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
    };
  };

  const review = (event: React.FormEvent) => {
    event.preventDefault();
    const result = build();
    setErrors(result.errors);
    setSaveError(null);
    if (result.body) setPendingBody(result.body);
  };

  const confirm = async () => {
    if (!pendingBody) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      setCreated(await createStaffReportOrder(pendingBody));
      setPendingBody(null);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  if (created) return <OrderResult order={created} onAnother={onAnother} />;

  const radioRow: React.CSSProperties = { display: 'flex', gap: '0.6rem', alignItems: 'flex-start', padding: '0.6rem 0.75rem', borderRadius: 'var(--radius-sm)', cursor: 'pointer' };

  return (
    <form onSubmit={review}>
      <PageHeader
        crumbs={[{ label: 'Report Orders', href: '/reports' }, { label: 'Order report for customer' }]}
        title="Order report for customer"
        subtitle="Order a PDF report on behalf of a customer and choose how it is paid"
        actions={
          <>
            <Link href="/reports/orders" className="btn btn-secondary" style={smallButton}>
              Staff report orders
            </Link>
            <Link href="/reports" className="btn btn-secondary" style={smallButton}>
              Cancel
            </Link>
          </>
        }
      />

      {errors.length > 0 && (
        <div role="alert" className="badge badge-danger" style={{ display: 'block', padding: '0.85rem 1rem', borderRadius: 'var(--radius-md)', marginBottom: '1rem', whiteSpace: 'normal', textTransform: 'none' }}>
          <div style={{ fontWeight: 700 }}>Please fix the following:</div>
          <ul style={{ margin: '0.25rem 0 0 1.25rem' }}>
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <SectionTitle>1. Customer</SectionTitle>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <button type="button" className={`btn ${customerKind === 'existing' ? 'btn-primary' : 'btn-secondary'}`} style={smallButton} onClick={() => setCustomerKind('existing')}>
            Existing customer
          </button>
          <button type="button" className={`btn ${customerKind === 'new' ? 'btn-primary' : 'btn-secondary'}`} style={smallButton} onClick={() => setCustomerKind('new')}>
            New customer
          </button>
        </div>
        {customerKind === 'existing' ? (
          customer ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', background: 'var(--bg-subtle)', padding: '0.75rem', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontSize: '0.9rem' }}>
                <strong>{customer.fullName || 'No name'}</strong>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{[customer.phoneNumber, customer.email].filter(Boolean).join(' · ') || '—'}</div>
              </div>
              <button type="button" className="btn btn-secondary" style={smallButton} onClick={() => setCustomer(null)}>
                Change
              </button>
            </div>
          ) : (
            <CustomerSearch onPick={setCustomer} />
          )
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
              <Field label="Full name *">
                <input className="input-control" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Phone * (with country code)">
                <input className="input-control" maxLength={20} placeholder="+919876543210" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </Field>
              <Field label="E-mail" hint="Needed for the report e-mail and for sending the payment link by e-mail">
                <input type="email" className="input-control" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginTop: '0.5rem' }}>
              A customer account is created without a password; the customer signs in with a one-time code. If the phone or e-mail already belongs to an account the
              order is refused: choose that customer under “Existing customer” instead.
            </p>
          </>
        )}
      </div>

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <SectionTitle>2. Report</SectionTitle>
        <ErrorBanner message={productsError ? `Reports could not be loaded: ${productsError}` : null} />
        {isLoadingProducts ? (
          <div className="skeleton" style={{ height: '60px', width: '100%' }} />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
            <Field label="Report *" hint={sellable.length === 0 ? 'No report is on sale at the moment.' : 'Only reports on sale with a price are listed. Prices include GST.'} span={2}>
              <select
                className="input-control"
                value={reportId}
                onChange={(e) => {
                  const next = sellable.find((p) => p._id === e.target.value) ?? null;
                  setReportId(e.target.value);
                  setLanguage(next && next.languages.length > 0 ? (next.languages[0] as ReportLanguage) : '');
                }}
              >
                <option value="">Choose…</option>
                {sellable.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} · {formatPaise(p.priceWithGstPaise)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Language *">
              <select className="input-control" value={language} disabled={!report} onChange={(e) => setLanguage(e.target.value as ReportLanguage | '')}>
                <option value="">Choose…</option>
                {(report?.languages ?? []).map((code) => (
                  <option key={code} value={code}>
                    {LANGUAGE_NAMES[code] ?? code}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <SectionTitle>3. Birth details</SectionTitle>
        {isCouple && <InfoBox>This is a match making report: enter the groom and the bride.</InfoBox>}
        <PersonPicker title={isCouple ? 'Groom' : 'Person'} value={person} onChange={setPerson} profiles={profiles} canUseSaved={canUseSaved} savedNote={savedNote} />
        {isCouple && <PersonPicker title="Bride" value={partner} onChange={setPartner} profiles={profiles} canUseSaved={canUseSaved} savedNote={savedNote} />}
        <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>New birth details are saved as a birth profile of the customer.</p>
      </div>

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <SectionTitle>4. Payment</SectionTitle>
        <div role="radiogroup" aria-label="Payment" style={{ display: 'grid', gap: '0.25rem', marginBottom: '1rem' }}>
          {PAYMENT_CHOICES.map((choice) => (
            <label key={choice.option} style={{ ...radioRow, background: paymentOption === choice.option ? 'var(--bg-subtle)' : undefined }}>
              <input type="radio" name="payment-option" checked={paymentOption === choice.option} onChange={() => setPaymentOption(choice.option)} style={{ marginTop: '0.2rem' }} />
              <span>
                <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{choice.label}</span>
                <span style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.78rem' }}>{choice.hint}</span>
              </span>
            </label>
          ))}
        </div>

        {paymentOption === 'PAYMENT_LINK' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
            <Field label="Razorpay sends the link by">
              <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={notifySms} onChange={(e) => setNotifySms(e.target.checked)} /> SMS
              </label>
              <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={notifyEmail} onChange={(e) => setNotifyEmail(e.target.checked)} /> E-mail
              </label>
            </Field>
            <Field label="Link valid for (days) *" hint="1 to 30 days">
              <input type="number" min={1} max={30} className="input-control" value={expiresText} onChange={(e) => setExpiresText(e.target.value)} />
            </Field>
          </div>
        )}
        {paymentOption === 'MANUAL' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
            <Field label="Paid by *">
              <select className="input-control" value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
                {MANUAL_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reference (optional)" hint="UPI / bank reference, cheque number, ...">
              <input className="input-control" maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
          <Field label="Discount (optional)" hint={isFree ? 'A complimentary report has no coupon or discount' : undefined}>
            <select
              className="input-control"
              value={isFree ? 'NONE' : discountKind}
              disabled={isFree}
              onChange={(e) => {
                setDiscountKind(e.target.value as DiscountKind);
                setCouponCode('');
                setDiscountText('');
              }}
            >
              <option value="NONE">No discount</option>
              <option value="COUPON">Coupon code</option>
              <option value="STAFF">Staff discount (₹)</option>
            </select>
          </Field>
          {!isFree && discountKind === 'COUPON' && (
            <Field label="Coupon code">
              <input className="input-control" maxLength={20} value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} />
            </Field>
          )}
          {!isFree && discountKind === 'STAFF' && (
            <Field label="Discount amount (₹)" hint="Taken off the price before GST">
              <input className="input-control" inputMode="decimal" value={discountText} onChange={(e) => setDiscountText(e.target.value)} />
            </Field>
          )}
          <Field label="Note (optional)" hint="Kept with the order for staff" span={2}>
            <textarea className="input-control" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        {report && (
          <div style={{ maxWidth: 420, marginTop: '1rem' }}>
            <KeyValue label="Report price with GST, before any discount">{formatPaise(report.priceWithGstPaise)}</KeyValue>
          </div>
        )}
        <InfoBox>
          The final amount (price, less any coupon or discount, with GST) is calculated by the server when the order is saved, and shown to you straight after. The
          report is delivered with the normal 24-hour delay after it is paid and prepared.
        </InfoBox>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <Link href="/reports" className="btn btn-secondary">
          Cancel
        </Link>
        <button type="submit" className="btn btn-primary">
          Review order
        </button>
      </div>

      {pendingBody && report && (
        <ConfirmDialog title="Place this report order?" confirmLabel="Place order" busy={isSaving} error={saveError} onConfirm={confirm} onCancel={() => setPendingBody(null)}>
          <KeyValue label="Customer">{customerKind === 'existing' ? customer?.fullName || customer?.phoneNumber || customer?.email : `${name.trim()} (new, ${phone.trim()})`}</KeyValue>
          <KeyValue label="Report">
            {report.name} ({LANGUAGE_NAMES[pendingBody.item.language] ?? pendingBody.item.language})
          </KeyValue>
          <KeyValue label={isCouple ? 'Groom' : 'Person'}>{personSummary(person, profiles)}</KeyValue>
          {isCouple && <KeyValue label="Bride">{personSummary(partner, profiles)}</KeyValue>}
          <KeyValue label="Payment">{PAYMENT_CHOICES.find((c) => c.option === pendingBody.payment.option)?.label}</KeyValue>
          <KeyValue label="Discount">
            {pendingBody.couponCode ? `Coupon ${pendingBody.couponCode}` : pendingBody.discountPaise ? formatPaise(pendingBody.discountPaise) : 'None'}
          </KeyValue>
          <p style={{ marginTop: '0.75rem' }}>
            {pendingBody.payment.option === 'PAYMENT_LINK'
              ? 'A Razorpay payment link is created for the customer. The report starts when the customer pays.'
              : pendingBody.payment.option === 'MANUAL'
                ? 'The order is recorded as paid at once: it enters the transactions ledger and gets an invoice number.'
                : pendingBody.payment.option === 'PAY_LATER'
                  ? 'The order waits unpaid until you mark it paid.'
                  : 'The report is given free of charge.'}
          </p>
        </ConfirmDialog>
      )}
    </form>
  );
}

export default function OrderReportPage() {
  const [formKey, setFormKey] = useState(0);
  return (
    <RequirePermission permission="reports:create">
      <OrderReportScreen key={formKey} onAnother={() => setFormKey((k) => k + 1)} />
    </RequirePermission>
  );
}
