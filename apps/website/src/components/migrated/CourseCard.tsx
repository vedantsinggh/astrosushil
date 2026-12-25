'use client';
import { ArrowRight, Clock } from 'lucide-react';
import { useCurrency } from '../../hooks/useCurrency';
export interface CourseCardProps {
  image?: unknown;
  rating?: unknown;
  title?: unknown;
  description?: unknown;
  duration?: unknown;
  originalPrice?: unknown;
  salePrice?: unknown;
  link?: unknown;
  isFree?: unknown;
  slug?: unknown;
  level?: unknown;
  language?: unknown;
  onBook?: () => void;
}
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value || 0));
export default function CourseCard({
  image,
  rating = 5,
  title = 'Course Title',
  description = '',
  duration = '',
  originalPrice = 0,
  salePrice = 0,
  link,
  isFree = false,
}: CourseCardProps): React.JSX.Element {
  const { convert } = useCurrency();
  const open = () => {
    if (text(link)) window.open(text(link), '_blank', 'noopener,noreferrer');
  };
  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl border border-[#F4EEFF33] bg-white shadow-md w-full h-full">
      <div className="relative overflow-hidden aspect-video w-full bg-gray-100">
        {text(image) ? (
          <img src={text(image)} alt={text(title)} className="h-full w-full object-cover" />
        ) : (
          <div className="h-full w-full bg-primary/20 flex items-center justify-center">
            <span className="text-secondary text-sm">No image</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3 p-4 flex-1">
        <div className="flex items-center gap-0.5">
          {Array.from({ length: 5 }).map((_, index) => (
            <span
              key={index}
              className={index < Math.floor(num(rating) || 5) ? 'text-gold' : 'text-gray-300'}
            >
              ★
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={open}
          className="text-left text-primary font-semibold text-base leading-snug line-clamp-2"
        >
          {text(title)}
        </button>
        {text(description) && (
          <p className="text-gray-600 text-sm leading-relaxed line-clamp-3">{text(description)}</p>
        )}
        {num(duration) > 0 && (
          <div className="flex items-center gap-1.5 text-sm text-gray-500">
            <Clock size={16} />
            Duration : {num(duration)} minutes
          </div>
        )}
        <div className="mt-auto flex items-baseline gap-3 pt-1">
          {Boolean(isFree) && num(salePrice) <= 0 ? (
            <span className="text-black font-semibold">Free</span>
          ) : (
            <>
              {num(originalPrice) > 0 && (
                <span className="text-gray-400 text-sm line-through">{convert(num(originalPrice))}</span>
              )}
              {num(salePrice) > 0 && (
                <span className="text-black font-semibold">{convert(num(salePrice))}</span>
              )}
            </>
          )}
        </div>
        <span className="text-black/35 text-[10.5px]">Exclusive of GST</span>
      </div>
      <button
        type="button"
        onClick={open}
        className="group w-1/2 cursor-pointer mt-2 flex items-center justify-between rounded-r-full bg-primary pl-5 pr-2 py-2 text-sm font-semibold text-white"
      >
        <span>Book Now</span>
        <span className="p-2 rounded-full group-hover:bg-gold">
          <ArrowRight size={20} />
        </span>
      </button>
    </div>
  );
}
