export type ConsultationMode = 'audio' | 'video' | 'in_person' | 'message';

export interface ConsultationGst {
  enabled: boolean;
  rateBasisPoints?: number;
  type?: string;
}

export interface ConsultationModeView {
  [key: string]: unknown;
  id?: string;
  _id?: string;
  catalogId?: string;
  mode: ConsultationMode;
  price?: number | { inr?: number };
  priceWithGst?: number;
  pricePaise?: number;
  priceWithGstPaise?: number;
  gst?: ConsultationGst;
}

export interface ConsultationPlan {
  [key: string]: unknown;
  id?: string;
  _id?: string;
  title?: string;
  description?: string | null;
  type?: 'normal' | 'special' | string;
  duration?: number;
  durationMinutes?: number;
  responseDays?: number;
  unavailableDates?: string[];
  mode?: ConsultationMode;
  price?: number | { inr?: number };
  priceWithGst?: number;
  gst?: ConsultationGst;
  selectedMode?: ConsultationModeView;
  modes?: ConsultationModeView[];
  includes?: string[];
  note?: string | null;
  isActive?: boolean;
}

export interface ConsultationSlot {
  startTime: string;
  endTime: string;
  id?: string;
  slotId?: string;
}

export interface ConsultationBookingForm {
  name: string;
  phone: string;
  email: string;
  dob: string;
  tob: string;
  pob: string;
  notes: string;
  birthProfileId?: string;
}

export interface ConsultationBookingPayload {
  consultationId: string;
  mode: Uppercase<ConsultationMode>;
  date?: string;
  slot?: string;
  birthProfileId?: string;
  name: string;
  phone: string;
  dob: string;
  tob: string;
  pob: string;
  notes: string;
  currency: string;
  exchangeRate: number;
  userId?: string;
}

export interface RazorpayConfig {
  key: string;
  orderId: string;
  amount: number;
  currency?: string;
}

export interface ConsultationBookingResult {
  booking?: { id?: string; _id?: string };
  razorpayConfig?: RazorpayConfig;
}

export interface ConsultationPaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface ConsultationConfirmation {
  consultation: ConsultationPlan;
  date: Date | null;
  slot: ConsultationSlot | null;
  form: ConsultationBookingForm;
  bookingData: unknown;
}
