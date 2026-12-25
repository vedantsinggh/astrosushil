import { MapPin, Phone, Video } from 'lucide-react';
export const MODE_ICONS: Record<string, React.JSX.Element> = {
  audio: <Phone size={13} />,
  video: <Video size={13} />,
  in_person: <MapPin size={13} />,
  message: <img src="/logo/whatsapp-logo.webp" alt="" className="h-3.5 w-3.5 object-contain" />,
};
export const MODE_LABELS: Record<string, string> = {
  audio: 'Voice Call',
  video: 'Video Call',
  in_person: 'In-Person',
  message: 'WhatsApp Message',
};
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
export function fmt(value: number | string | null | undefined): string {
  return `₹${Number(value || 0).toLocaleString('en-IN')}`;
}
