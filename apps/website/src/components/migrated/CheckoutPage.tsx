/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable no-unused-vars */
/* eslint-disable react-hooks/exhaustive-deps */
'use client';
import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { useCurrency } from '../../hooks/useCurrency';
import {
  MapPin,
  Plus,
  X,
  CheckCircle2,
  Loader2,
  ChevronRight,
  ShoppingBag,
  Truck,
  Shield,
  Tag,
  Pencil,
  Home,
  Briefcase,
  AlertCircle,
  ArrowLeft,
  CreditCard,
  Package,
  Banknote,
} from 'lucide-react';
import { useCartStore } from '../../store/useCartStore';
import { usePaymentStore } from '../../store/usePaymentStore';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/useAuthStore';
import { useGuestCartQuote } from '../../hooks/useGuestCartQuote';
import { useGuestCartStore } from '../../store/useGuestCartStore';
import { CHECKOUT_OTP_ENABLED } from '../../config/features';
import GuestCheckoutOtp from '../../components/GuestCheckoutOtp';
import { completeGuestCartTransfer } from '../../utils/guest-cart-transfer';
import { saveGuestAddress } from '../../utils/checkout-api';
import { useSettingStore } from '../../store/usSettingStore';
import { paiseToRupees } from '../../utils/money';
import { AddAddressModal } from '../../components/migrated/AddAddressModal';
import type { CartView } from '../../types/commerce';
import type { CartData } from '../../store/useCartStore';
import type { Address } from '../../store/useAuthStore';

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
};
const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } },
};
const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.94 },
  show: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
  },
};

// â”€â”€ Dynamically build payment methods based on codEnabled flag â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
type PaymentMethod = { id: 'razorpay' | 'cod'; label: string; sub: string; icon: React.ReactNode };
type PaymentMethodId = PaymentMethod['id'];
const getPaymentMethods = (codEnabled: boolean): PaymentMethod[] => [
  {
    id: 'razorpay' as const,
    label: 'Pay Online',
    sub: 'UPI, Card, Net Banking',
    icon: <CreditCard className="w-5 h-5" />,
  },
  ...(codEnabled
    ? [
        {
          id: 'cod' as const,
          label: 'Cash on Delivery',
          sub: 'Pay when delivered',
          icon: <Banknote className="w-5 h-5" />,
        },
      ]
    : []),
];

type AddressView = {
  _id: string;
  fullName?: string;
  phone?: string;
  phoneNumber?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  postalCode?: string;
  type?: string;
  isDefault?: boolean;
  countryCode?: string;
};
const toAddressView = (a: Address): AddressView => ({
  ...a,
  _id: a._id ?? a.id ?? '',
  phone:
    typeof a.phone === 'string' ? a.phone : typeof a.phoneNumber === 'string' ? a.phoneNumber : undefined,
  pincode:
    typeof a.pincode === 'string' ? a.pincode : typeof a.postalCode === 'string' ? a.postalCode : undefined,
  type: typeof a.type === 'string' ? a.type.toLowerCase() : undefined,
});

function AddressCard({
  address,
  selected,
  onSelect,
}: {
  address: AddressView;
  selected: boolean;
  onSelect: () => void;
}): React.JSX.Element {
  return (
    <motion.div
      variants={scaleIn}
      whileTap={{ scale: 0.98 }}
      onClick={onSelect}
      className={`relative cursor-pointer rounded-2xl border-2 p-4 transition-all duration-200 ${
        selected
          ? 'border-primary bg-teal-50/50 shadow-md shadow-secondary'
          : 'border-gray-200 bg-white hover:border-gold hover:shadow-sm'
      }`}
    >
      <div className="absolute top-3 right-3">
        <div
          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
            selected ? 'border-primary' : 'border-gray-300'
          }`}
        >
          {selected && <div className="w-2.5 h-2.5 bg-gold rounded-full" />}
        </div>
      </div>

      {address.isDefault && (
        <span className="absolute top-3 left-1/2 -translate-x-1/2 text-[10px] bg-primary text-white px-2 py-0.5 rounded-full">
          Primary
        </span>
      )}

      <span
        className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full mb-2.5 ${
          selected ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'
        }`}
      >
        {address.type === 'home' ? <Home className="w-3 h-3" /> : <Briefcase className="w-3 h-3" />}
        {address.type || 'Home'}
      </span>

      <p className="font-bold text-primary text-sm">{address.fullName}</p>
      <p className="text-xs text-primary mt-0.5">{address.phone || 'â€”'}</p>
      <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">
        {address.addressLine1}
        {address.addressLine2 ? `, ${address.addressLine2}` : ''}, {address.city}, {address.state} â€“{' '}
        {address.pincode}
      </p>
    </motion.div>
  );
}

function OrderItem({
  item,
}: {
  item: { quantity: number; price?: number | null; thumbnail?: string | null; name?: string | null };
}): React.JSX.Element {
  const { convert } = useCurrency();
  const price = item?.price || 0;
  const qty = item?.quantity || 1;
  const img = item?.thumbnail;
  const name = item?.name || 'Product';

  return (
    <motion.div
      variants={fadeUp}
      className="flex items-center gap-4 py-3.5 border-b border-gray-100 last:border-0"
    >
      <div className="relative shrink-0">
        <div className="w-16 h-16 rounded-xl overflow-hidden bg-linear-to-br from-teal-50 to-amber-50 border border-gray-100">
          {img ? (
            <img src={img} alt={name} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Package className="w-6 h-6 text-gray-300" />
            </div>
          )}
        </div>
        <span className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-primary text-white text-xs font-bold rounded-full flex items-center justify-center">
          {qty}
        </span>
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-900 line-clamp-2">{name}</p>
        <p className="text-xs text-gray-400 mt-0.5">Unit price: {convert(price)}</p>
      </div>

      <p className="text-sm font-bold text-gray-900 shrink-0">{convert(price * qty)}</p>
    </motion.div>
  );
}

// â”€â”€ CouponRow â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function CouponRow({
  onApply,
  onRemove,
  appliedCoupon,
  couponLoading,
  couponError,
}: {
  onApply: (code: string) => void;
  onRemove: () => void;
  appliedCoupon: { code: string; discount?: number } | null;
  couponLoading: boolean;
  couponError: string | null;
}) {
  const [code, setCode] = useState('');

  useEffect(() => {
    if (!appliedCoupon) setCode('');
  }, [appliedCoupon]);

  const handleApply = () => {
    if (!code.trim()) return;
    onApply(code.trim());
  };

  const handleRemove = () => {
    setCode('');
    onRemove();
  };

  const isApplied = !!appliedCoupon;

  return (
    <div className="flex flex-col gap-1.5 mt-3">
      <div className="flex items-center justify-center gap-2">
        <div className="relative flex-1">
          <Tag className="absolute left-3 mt-1.5 top-[45%] -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            value={isApplied ? appliedCoupon.code : code}
            onChange={(e) => {
              if (isApplied) return;
              setCode(e.target.value.toUpperCase());
            }}
            placeholder="Enter coupon code"
            disabled={isApplied || couponLoading}
            className="w-full pl-9 pr-4 h-12 text-sm rounded-xl border border-gray-200 bg-gray-50 text-gray-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary disabled:opacity-70 transition-all font-mono tracking-wider"
          />
        </div>

        {isApplied ? (
          <motion.button
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={handleRemove}
            className="
      h-12 px-4
      rounded-xl
      text-sm font-semibold
      bg-red-50 text-red-500
      hover:bg-red-100
      transition-all duration-300
      flex items-center justify-center gap-1.5
      whitespace-nowrap
    "
          >
            <X className="w-4 h-4" />
            Remove
          </motion.button>
        ) : (
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={handleApply}
            disabled={couponLoading || !code.trim()}
            className="
              h-12 px-5
              rounded-xl
              text-sm font-semibold
              bg-primary text-white
              hover:bg-gold
              disabled:opacity-50
              transition-all duration-300
              min-w-25
              flex items-center justify-center
            "
          >
            {couponLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Apply'}
          </motion.button>
        )}
      </div>

      <AnimatePresence>
        {isApplied && !couponError && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="text-xs text-green-600 font-medium flex items-center gap-1"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Coupon applied! You saved â‚¹
            {appliedCoupon.discount?.toLocaleString()}
          </motion.p>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {couponError && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="text-xs text-red-500 font-medium flex items-center gap-1"
          >
            <AlertCircle className="w-3.5 h-3.5" />
            {couponError}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

// â”€â”€ PaymentMethodSelector â€” now accepts `methods` prop â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function PaymentMethodSelector({
  selected,
  onChange,
  stepNumber,
  methods,
}: {
  selected: PaymentMethodId;
  onChange: (value: PaymentMethodId) => void;
  stepNumber: number;
  methods: PaymentMethod[];
}): React.JSX.Element {
  return (
    <motion.div
      variants={fadeUp}
      className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden"
    >
      <div className="flex items-center gap-2.5 px-6 py-4 border-b border-gray-100">
        <div className="w-7 h-7 bg-primary rounded-full flex items-center justify-center text-white text-xs font-bold">
          {stepNumber}
        </div>
        <h2 className="font-bold text-lg text-gray-900">Payment Method</h2>
      </div>

      <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        {methods.map((method) => {
          const isSelected = selected === method.id;
          return (
            <motion.div
              key={method.id}
              variants={scaleIn}
              whileTap={{ scale: 0.98 }}
              onClick={() => onChange(method.id)}
              className={`relative cursor-pointer rounded-2xl border-2 p-4 transition-all duration-200 ${
                isSelected
                  ? 'border-primary bg-teal-50/50 shadow-md shadow-secondary'
                  : 'border-gray-200 bg-white hover:border-gold hover:shadow-sm'
              }`}
            >
              <div className="absolute top-3 right-3">
                <div
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                    isSelected ? 'border-primary' : 'border-gray-300'
                  }`}
                >
                  {isSelected && <div className="w-2.5 h-2.5 bg-gold rounded-full" />}
                </div>
              </div>

              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center mb-2.5 ${
                  isSelected ? 'bg-primary text-white' : 'bg-gray-100 text-gray-500'
                }`}
              >
                {method.icon}
              </div>

              <p className="font-bold text-sm text-gray-900">{method.label}</p>
              <p className="text-xs text-gray-400 mt-0.5">{method.sub}</p>
            </motion.div>
          );
        })}
      </div>
    </motion.div>
  );
}

type GuestDetails = {
  fullName: string;
  phoneNumber: string;
  email: string;
  name?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  pincode?: string;
  type?: string;
};
type ShippingQuote = { addressId: string; sourceCart: CartView; sourceAddress: AddressView; data: CartData };
export default function CheckoutPage2(): React.JSX.Element {
  const { convert, currency, rates } = useCurrency();
  const [open, setOpen] = useState(false);
  const {
    user,
    isAuthenticated,
    authInitialized,
    addresses: rawAddresses,
    getAddresses,
    addAddress,
  } = useAuthStore();

  const guestMode = CHECKOUT_OTP_ENABLED && authInitialized && !isAuthenticated;

  const guestQuote = useGuestCartQuote(guestMode);
  const guestItems = useGuestCartStore((s) => s.items);
  const pendingTransfer = useGuestCartStore((s) => s.pendingTransfer);
  const [guestDetails, setGuestDetails] = useState<GuestDetails | null>(null);
  const [guestVerifiedUserId, setGuestVerifiedUserId] = useState<string | null>(null);
  const [guestAddressId, setGuestAddressId] = useState<string | null>(null);
  const [guestOtpOpen, setGuestOtpOpen] = useState(false);
  const [guestTransferBusy, setGuestTransferBusy] = useState(false);
  const [guestTransferError, setGuestTransferError] = useState<string | null>(null);
  // The address API returns `id`, `phoneNumber`, `postalCode` and an upper-case `type`.
  const addresses = useMemo(() => (rawAddresses || []).map(toAddressView), [rawAddresses]);

  // â”€â”€ Fetch settings to check codEnabled â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const { settings, fetchSettings } = useSettingStore();
  const paymentSettings =
    settings?.payment && typeof settings.payment === 'object'
      ? (settings.payment as Record<string, unknown>)
      : {};
  const shippingSettings =
    settings?.shipping && typeof settings.shipping === 'object'
      ? (settings.shipping as Record<string, unknown>)
      : {};
  const codEnabled = paymentSettings.codEnabled === true;
  const paymentMethods = getPaymentMethods(codEnabled);
  // Free-delivery threshold from site settings (paise); no text when it is not set.
  const freeShippingThreshold =
    paiseToRupees(
      typeof shippingSettings.freeShippingThresholdPaise === 'number'
        ? shippingSettings.freeShippingThresholdPaise
        : null,
    ) || null;
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  const addressLoading = false;
  const router = useRouter();
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod['id']>('razorpay');

  const {
    cart: accountCart,
    getCartItems,
    getCartTotal,
    applyCoupon,
    removeCoupon,
    appliedCoupon,
    couponLoading,
    couponError,
    fetchShippingQuote,
  } = useCartStore();

  const cart = guestMode ? guestQuote.cart : accountCart;

  const { processPayment, processingPayment } = usePaymentStore();

  const hasPhysicalProduct = (cart?.items || []).some((item) => item?.productType === 'physical');

  useEffect(() => {
    if (!authInitialized) return;

    if (!isAuthenticated) {
      if (CHECKOUT_OTP_ENABLED) {
        fetchSettings();
        return;
      }

      router.push('/dashboard/');
      return;
    }
    getCartItems();
    fetchSettings(); // â† fetch settings on mount
  }, [isAuthenticated, authInitialized]);

  // The cart loads after mount, so addresses are fetched once it turns out to need shipping.
  useEffect(() => {
    if (isAuthenticated && hasPhysicalProduct) getAddresses();
  }, [isAuthenticated, hasPhysicalProduct]);

  // â”€â”€ If COD gets disabled after being selected, reset to razorpay â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    if (!codEnabled && paymentMethod === 'cod') {
      setPaymentMethod('razorpay');
    }
  }, [codEnabled]);
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  useEffect(() => {
    if (hasPhysicalProduct && addresses.length > 0 && !selectedAddressId) {
      const primary = addresses?.find((addr) => addr.isDefault);
      setSelectedAddressId(primary?._id || addresses[0]._id);
    }
  }, [addresses, hasPhysicalProduct]);

  const selectedAddress = (addresses || []).find((a) => a._id === selectedAddressId);

  const [shippingQuote, setShippingQuote] = useState<ShippingQuote | null>(null);

  const quoteReady =
    shippingQuote?.addressId === selectedAddressId &&
    shippingQuote?.sourceCart === cart &&
    shippingQuote?.sourceAddress === selectedAddress &&
    !!shippingQuote?.data;

  useEffect(() => {
    if (!isAuthenticated || !hasPhysicalProduct || !selectedAddress) return;

    const controller = new AbortController();

    const addressId = selectedAddress._id;
    fetchShippingQuote(addressId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setShippingQuote({
            addressId,
            sourceCart: cart ?? { items: [] },
            sourceAddress: selectedAddress,
            data,
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setShippingQuote(null);
          toast.error('Unable to calculate shipping. Please refresh.');
        }
      });

    return () => controller.abort();
  }, [selectedAddressId, cart, hasPhysicalProduct, selectedAddress, isAuthenticated]);

  const subtotal = (quoteReady ? shippingQuote.data.subTotal : (cart?.subTotal ?? getCartTotal())) ?? 0;

  const shipping = (quoteReady ? shippingQuote.data.shipping : (cart?.shipping ?? 0)) ?? 0;

  const tax = (quoteReady ? shippingQuote.data.tax : (cart?.tax ?? 0)) ?? 0;

  const couponDiscount = (quoteReady ? shippingQuote.data.discount : (appliedCoupon?.discount ?? 0)) ?? 0;

  const total =
    (quoteReady
      ? shippingQuote.data.totalAmount
      : (cart?.totalAmount ?? Math.max(0, subtotal + shipping + tax - couponDiscount))) ?? 0;

  const handleVerifiedGuestCart = async (verifiedUserId: string) => {
    const auth = useAuthStore.getState();
    const currentUserId = auth.user?.id || auth.user?._id;
    const expectedUserId = typeof verifiedUserId === 'string' ? verifiedUserId : guestVerifiedUserId;

    if (!auth.isAuthenticated || !currentUserId || (guestDetails && expectedUserId !== currentUserId)) {
      setGuestTransferError('Customer session changed. Please verify again.');
      return;
    }

    setGuestTransferBusy(true);
    setGuestTransferError(null);

    try {
      const result = await completeGuestCartTransfer();

      if (!result.success || result.refreshRequired) {
        throw new Error('Unable to refresh your cart. Please retry.');
      }

      if (guestDetails?.addressLine1) {
        const address = await saveGuestAddress(currentUserId, {
          fullName: guestDetails.fullName,
          phoneNumber: guestDetails.phoneNumber,
          addressLine1: guestDetails.addressLine1,
          addressLine2: guestDetails.addressLine2,
          city: guestDetails.city ?? '',
          state: guestDetails.state ?? '',
          postalCode: guestDetails.postalCode ?? guestDetails.pincode ?? '',
          type: guestDetails.type,
        });

        const refreshed = await getAddresses();

        if (!refreshed?.success) {
          throw new Error('Unable to refresh delivery address. Please retry.');
        }

        const latestAuth = useAuthStore.getState();
        const latestUserId = latestAuth.user?.id || latestAuth.user?._id;

        if (!latestAuth.isAuthenticated || latestUserId !== currentUserId) {
          throw new Error('Customer session changed. Please verify again.');
        }

        setGuestAddressId(String(address.id));
        setSelectedAddressId(String(address.id));
      }

      const refreshedCart = await getCartItems();

      if (!refreshedCart?.success) {
        throw new Error('Unable to refresh cart. Please retry.');
      }
    } catch (err: unknown) {
      setGuestTransferError(err instanceof Error ? err.message : 'Unable to complete cart transfer.');
    } finally {
      setGuestTransferBusy(false);
    }
  };

  const handleGuestDetails = (data: Record<string, unknown>) => {
    if (!guestMode || !guestQuote.ready) return;

    const fullName =
      typeof data.fullName === 'string' ? data.fullName : typeof data.name === 'string' ? data.name : '';
    const phoneNumber =
      typeof data.phoneNumber === 'string'
        ? data.phoneNumber
        : typeof data.phone === 'string'
          ? data.phone
          : '';
    setGuestDetails({
      fullName,
      phoneNumber,
      email: typeof data.email === 'string' ? data.email : '',
      name: fullName,
      phone: phoneNumber,
      addressLine1: typeof data.addressLine1 === 'string' ? data.addressLine1 : undefined,
      addressLine2: typeof data.addressLine2 === 'string' ? data.addressLine2 : undefined,
      city: typeof data.city === 'string' ? data.city : undefined,
      state: typeof data.state === 'string' ? data.state : undefined,
      postalCode: typeof data.postalCode === 'string' ? data.postalCode : undefined,
      pincode: typeof data.pincode === 'string' ? data.pincode : undefined,
      type: typeof data.type === 'string' ? data.type : undefined,
    });

    setOpen(false);
    setGuestOtpOpen(true);
  };

  const handleAddAddress = async (data: Record<string, unknown>) => {
    const field = (key: string): string => (typeof data[key] === 'string' ? (data[key] as string) : '');
    const result = await addAddress({
      fullName: field('name'),
      phoneNumber: field('phone'),
      addressLine1: field('addressLine1'),
      addressLine2: field('addressLine2'),
      city: field('city'),
      state: field('state'),
      postalCode: field('pincode'),
      type: field('type').toLowerCase() || 'home',
      isDefault: false,
    });

    if (result?.success) {
      toast.success('Address added successfully');
      await getAddresses();
      setOpen(false);
    }
  };

  const handleApplyCoupon = async (code: string) => {
    const response = await applyCoupon(code);
    const coupon = response.data;
    const result = {
      success: response.success,
      data: coupon ?? { code, discount: 0 },
      error: response.error,
    };
    if (response.success && coupon) {
      toast.success(`Coupon "${result.data.code}" applied! Saved â‚¹${result.data.discount}`);
    } else {
      toast.error(result?.error || 'Invalid coupon');
    }
  };

  const handleRemoveCoupon = () => {
    removeCoupon();
    toast.success('Coupon removed');
  };

  const handlePlaceOrder = async () => {
    if (!useAuthStore.getState().isAuthenticated) {
      toast.error('Customer verification required');
      return;
    }

    const guestCart = useGuestCartStore.getState();

    if (CHECKOUT_OTP_ENABLED && (guestCart.items.length || guestCart.pendingTransfer)) {
      toast.error('Complete guest cart transfer first');
      return;
    }

    if (hasPhysicalProduct && !quoteReady) {
      toast.error('Please wait for shipping calculation');
      return;
    }
    if (hasPhysicalProduct && !selectedAddress) {
      toast.error('Please select a delivery address');
      return;
    }
    if ((cart?.items || []).length === 0) {
      toast.error('Your cart is empty');
      return;
    }

    try {
      const result = await processPayment({
        paymentMethod,
        addressId: hasPhysicalProduct ? selectedAddressId : null,
        currency,
        currencyRate: rates?.[currency] || 1,
        userDetails: {
          name: user?.fullName || selectedAddress?.fullName || '',
          email: user?.email || '',
          phone: selectedAddress?.phone || user?.phoneNumber || '',
        },
      });

      if (result?.success) {
        removeCoupon();
        router.push('/thank-you/');
      } else if (result?.error && result.error !== 'Payment cancelled by user') {
        toast.error(result.error);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Payment failed';
      if (message !== 'Payment cancelled by user') {
        toast.error(message);
      }
    }
  };

  if (guestTransferBusy) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
        <p>Preparing your verified checkout...</p>
      </div>
    );
  }

  if (
    CHECKOUT_OTP_ENABLED &&
    isAuthenticated &&
    (guestTransferError || guestItems.length > 0 || pendingTransfer)
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-5">
        <p>{guestTransferError || 'Complete your cart transfer to continue.'}</p>
        <button
          type="button"
          onClick={() => void handleVerifiedGuestCart(guestVerifiedUserId ?? '')}
          className="px-5 py-3 bg-primary text-white rounded-xl"
        >
          Continue Checkout
        </button>
      </div>
    );
  }

  if (!authInitialized || (guestMode && guestQuote.loading)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
      </div>
    );
  }

  if (guestMode && guestQuote.error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-5">
        <p className="text-red-600">{guestQuote.error}</p>
        <button onClick={guestQuote.refresh}>Retry</button>
        <button onClick={() => router.push('/cart/')}>Back to Cart</button>
      </div>
    );
  }

  if ((cart?.items || []).length === 0) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="min-h-screen bg-gray-50 flex items-center justify-center p-4"
      >
        <div className="text-center max-w-sm">
          <div className="w-20 h-20 rounded-full bg-teal-50 flex items-center justify-center mx-auto mb-5">
            <ShoppingBag className="w-9 h-9 text-teal-600" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Your cart is empty</h2>
          <p className="text-gray-500 text-sm mb-6">Add some products before proceeding to checkout.</p>
          <motion.button
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => router.push('/products/')}
            className="px-8 py-3 bg-primary text-white rounded-full text-sm font-semibold hover:bg-teal-800 transition-colors"
          >
            Browse Store
          </motion.button>
        </div>
      </motion.div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f7f6]">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6">
          <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-5">
            {guestMode && (
              <AddAddressModal
                inline
                isOpen
                guestMode
                contactOnly={!hasPhysicalProduct}
                onGuestDetails={handleGuestDetails}
                submitDisabled={
                  !guestQuote.ready || cart?.canCheckout === false || guestOtpOpen || guestTransferBusy
                }
                onClose={() => {}}
              />
            )}

            {!guestMode && hasPhysicalProduct && (
              <motion.div
                variants={fadeUp}
                className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden"
              >
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 bg-primary rounded-full flex items-center justify-center text-white text-xs font-bold">
                      1
                    </div>
                    <h2 className="font-bold text-lg text-gray-900">Delivery Address</h2>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.04 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setOpen(true)}
                    className="flex items-center gap-1.5 text-sm font-semibold text-white hover:text-gold bg-primary hover:bg-primary cursor-pointer px-4 py-2 rounded-full transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add New
                  </motion.button>
                </div>

                <div className="p-5">
                  {addressLoading ? (
                    <div className="flex items-center justify-center py-10">
                      <Loader2 className="w-6 h-6 text-teal-600 animate-spin" />
                    </div>
                  ) : addresses.length === 0 ? (
                    <motion.div
                      variants={scaleIn}
                      className="text-center py-10 border-2 border-dashed border-gray-200 rounded-2xl"
                    >
                      <MapPin className="w-9 h-9 text-gray-300 mx-auto mb-3" />
                      <p className="text-gray-600 font-semibold text-sm mb-1">No addresses saved</p>
                      <p className="text-gray-400 text-xs mb-4">Add your delivery address to continue</p>
                      <motion.button
                        whileHover={{ scale: 1.04 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={() => setOpen(true)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary text-white rounded-full text-sm font-semibold hover:bg-gold hover:text-black cursor-pointer transition-colors shadow-md shadow-gold"
                      >
                        <Plus className="w-4 h-4" /> Add Address
                      </motion.button>
                    </motion.div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {addresses.map((addr) => (
                        <AddressCard
                          key={addr._id}
                          address={addr}
                          selected={selectedAddressId === addr._id}
                          onSelect={() => setSelectedAddressId(addr._id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            <motion.div
              variants={fadeUp}
              className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden"
            >
              <div className="flex items-center gap-2.5 px-6 py-4 border-b border-gray-100">
                <div className="w-7 h-7 bg-primary rounded-full flex items-center justify-center text-white text-xs font-bold">
                  {hasPhysicalProduct ? '2' : '1'}
                </div>
                <h2 className="font-bold text-lg text-gray-900">Order Items</h2>
                <span className="ml-auto text-xs text-gray-400 font-medium bg-gray-100 px-2.5 py-1 rounded-full">
                  {cart?.items?.length || 0} {(cart?.items?.length || 0) === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="px-6">
                <motion.div variants={stagger} initial="hidden" animate="show">
                  {(cart?.items || []).map((item, i) => (
                    <OrderItem key={String(item.product ?? i)} item={item} />
                  ))}
                </motion.div>
              </div>
            </motion.div>

            {/* â”€â”€ Payment Method â€” passes dynamic methods list â”€â”€ */}
            <PaymentMethodSelector
              selected={paymentMethod}
              onChange={setPaymentMethod}
              stepNumber={hasPhysicalProduct ? 3 : 2}
              methods={paymentMethods}
            />

            <motion.div
              variants={fadeUp}
              className="bg-linear-to-r from-primary via-primary to-primary/80 rounded-2xl p-5 text-white"
            >
              <div className="flex flex-wrap gap-5">
                {[
                  ...(hasPhysicalProduct && freeShippingThreshold
                    ? [
                        {
                          icon: <Truck className="w-4 h-4" />,
                          label: 'Free delivery',
                          sub: `On orders above ${convert(freeShippingThreshold)}`,
                        },
                      ]
                    : []),
                  {
                    icon: <Shield className="w-4 h-4" />,
                    label: 'Secure payment',
                    sub: '100% safe & encrypted',
                  },
                  {
                    icon: <Package className="w-4 h-4" />,
                    label: 'Instant access',
                    sub: hasPhysicalProduct ? 'Real-time updates' : 'After payment',
                  },
                ].map((f) => (
                  <div key={f.label} className="flex items-center gap-3 flex-1 min-w-35">
                    <div className="w-8 h-8 bg-white/15 rounded-full flex items-center justify-center shrink-0">
                      {f.icon}
                    </div>
                    <div>
                      <p className="text-sm font-semibold">{f.label}</p>
                      <p className="text-xs text-gold">{f.sub}</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>

          {/* â”€â”€ Right Column â€” Summary â”€â”€ */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100">
                <h2 className="font-bold text-lg text-gray-900">Order Summary</h2>
              </div>

              <div className="px-6 py-4 space-y-3">
                {[
                  { label: 'Subtotal', value: convert(subtotal) },
                  ...(hasPhysicalProduct
                    ? [
                        {
                          label:
                            selectedAddress?.countryCode?.toUpperCase() === 'IN'
                              ? 'Shipping (India)'
                              : 'Shipping',
                          value: !selectedAddress
                            ? 'Select delivery address'
                            : quoteReady
                              ? convert(shipping)
                              : 'Calculating...',
                          green: shipping === 0,
                        },
                      ]
                    : []),
                  ...(tax > 0 ? [{ label: 'GST', value: convert(tax) }] : []),
                  ...(couponDiscount > 0
                    ? [
                        {
                          label: `Coupon (${appliedCoupon?.code})`,
                          value: `-${convert(couponDiscount)}`,
                          green: true,
                        },
                      ]
                    : []),
                ].map(({ label, value, green }) => (
                  <div key={label} className="flex justify-between text-sm">
                    <span className="text-gray-500">{label}</span>
                    <span className={`font-semibold ${green ? 'text-green-600' : 'text-gray-900'}`}>
                      {value}
                    </span>
                  </div>
                ))}

                <div className="border-t border-dashed border-gray-200 pt-3 flex justify-between">
                  <span className="font-bold text-lg text-gray-900">Total</span>
                  <span className="text-xl font-bold text-primary">
                    {hasPhysicalProduct && !quoteReady ? 'â€”' : convert(total)}
                  </span>
                </div>
              </div>

              {/* Coupon */}
              <div className="px-6 pb-5">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
                  Have a coupon?
                </p>
                <CouponRow
                  onApply={handleApplyCoupon}
                  onRemove={handleRemoveCoupon}
                  appliedCoupon={appliedCoupon}
                  couponLoading={couponLoading}
                  couponError={couponError}
                />
              </div>
            </div>

            <AnimatePresence>
              {hasPhysicalProduct && selectedAddress && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden"
                >
                  <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
                    <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
                      <MapPin className="w-4 h-4 text-teal-600" /> Delivering to
                    </div>
                    <button
                      onClick={() => setSelectedAddressId(null)}
                      className="text-xs text-teal-700 font-semibold hover:underline"
                    >
                      Change
                    </button>
                  </div>
                  <div className="px-5 py-3.5">
                    <p className="text-sm font-semibold text-gray-800">{selectedAddress.fullName}</p>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                      {selectedAddress.addressLine1}
                      {selectedAddress.addressLine2 ? `, ${selectedAddress.addressLine2}` : ''},{' '}
                      {selectedAddress.city}, {selectedAddress.state} â€“ {selectedAddress.pincode}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">{selectedAddress.phone || 'â€”'}</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Place order */}
            <motion.button
              // whileHover={{
              //   scale:
              //     (!hasPhysicalProduct || selectedAddress) && !processingPayment
              //       ? 1.02
              //       : 1,
              //   boxShadow: "0 12px 32px rgba(15,118,110,0.3)",
              // }}
              whileTap={{ scale: 0.98 }}
              onClick={handlePlaceOrder}
              disabled={
                !isAuthenticated ||
                guestTransferBusy ||
                !!guestTransferError ||
                (CHECKOUT_OTP_ENABLED && (guestItems.length > 0 || !!pendingTransfer)) ||
                processingPayment ||
                (hasPhysicalProduct && !quoteReady) ||
                (hasPhysicalProduct && !selectedAddress) ||
                (cart?.items || []).length === 0
              }
              className="w-full py-4 bg-primary hover:bg-gold text-white font-bold rounded-2xl text-base transition-colors duration-700 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2.5"
            >
              {processingPayment ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {paymentMethod === 'cod' ? 'Placing Orderâ€¦' : 'Processing Paymentâ€¦'}
                </>
              ) : paymentMethod === 'cod' ? (
                <>
                  <Banknote className="w-5 h-5" /> Place Order Â·{' '}
                  {hasPhysicalProduct && !quoteReady ? 'â€”' : convert(total)}
                </>
              ) : (
                <>
                  <CreditCard className="w-5 h-5" />{' '}
                  {hasPhysicalProduct && !quoteReady ? 'Proceed to Payment' : 'Pay ' + convert(total)}
                </>
              )}
            </motion.button>

            {!guestMode && hasPhysicalProduct && !selectedAddress && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-center text-xs text-red-500 font-medium flex items-center justify-center gap-1"
              >
                <AlertCircle className="w-3.5 h-3.5" /> Select a delivery address to continue
              </motion.p>
            )}

            <p className="text-center text-xs text-gray-400 flex items-center justify-center gap-1.5">
              <Shield className="w-3 h-3 text-green-500" />
              {paymentMethod === 'cod'
                ? 'Pay safely on delivery'
                : 'Secured by Razorpay Â· 256-bit encryption'}
            </p>
          </motion.div>
        </div>
      </div>

      <AnimatePresence>
        {!guestMode && hasPhysicalProduct && (
          <AddAddressModal
            guestMode={guestMode}
            contactOnly={guestMode && !hasPhysicalProduct}
            onGuestDetails={handleGuestDetails}
            isOpen={open}
            onClose={() => setOpen(false)}
            onAdd={handleAddAddress}
          />
        )}
      </AnimatePresence>

      {guestOtpOpen && guestDetails && (
        <GuestCheckoutOtp
          fullName={guestDetails.name}
          phoneNumber={guestDetails.phone}
          email={guestDetails.email}
          onCancel={() => setGuestOtpOpen(false)}
          onComplete={(verifiedId) => {
            const auth = useAuthStore.getState();
            const currentId = auth.user?.id ?? auth.user?._id;

            if (!verifiedId || !auth.isAuthenticated || currentId !== verifiedId) {
              throw new Error('Customer session changed.');
            }

            setGuestVerifiedUserId(verifiedId);
            setGuestOtpOpen(false);
            void handleVerifiedGuestCart(verifiedId);
          }}
        />
      )}
    </div>
  );
}
