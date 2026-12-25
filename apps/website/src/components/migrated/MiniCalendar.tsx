'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DAYS, MONTHS } from './ConsultationConstants';
import { toLocalDateKey } from '../../utils/date';
type Props = { selected?: Date | null; onSelect: (date: Date) => void; blockedDates?: string[] };
export default function MiniCalendar({ selected, onSelect, blockedDates = [] }: Props): React.JSX.Element {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [viewDate, setViewDate] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + 60);
  const cells: Array<number | null> = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const canPrev = new Date(year, month - 1, 1) >= new Date(today.getFullYear(), today.getMonth(), 1);
  const canNext = new Date(year, month + 1, 1) <= new Date(today.getFullYear(), today.getMonth() + 3, 1);
  return (
    <div className="w-full select-none">
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setViewDate(new Date(year, month - 1, 1))}
          disabled={!canPrev}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-primary disabled:opacity-30"
        >
          <ChevronLeft size={16} />
        </button>
        <p className="font-heading text-sm font-bold text-primary">
          {MONTHS[month]} {year}
        </p>
        <button
          type="button"
          onClick={() => setViewDate(new Date(year, month + 1, 1))}
          disabled={!canNext}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-primary disabled:opacity-30"
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="mb-1 grid grid-cols-7">
        {DAYS.map((day) => (
          <div key={day} className="py-1 text-center text-[10px] font-semibold text-black/30">
            {day}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((day, index) => {
          if (!day) return <div key={`empty-${index}`} />;
          const date = new Date(year, month, day);
          const key = toLocalDateKey(date);
          const disabled =
            date < today || date > maxDate || date.getDay() === 0 || blockedDates.includes(key);
          const isSelected = Boolean(selected && selected.toDateString() === date.toDateString());
          const isToday = date.getTime() === today.getTime();
          return (
            <button
              type="button"
              key={day}
              disabled={disabled}
              onClick={() => onSelect(date)}
              className={`relative mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs ${disabled ? 'text-black/20' : 'text-black/70'} ${isSelected ? 'bg-primary font-bold text-white' : ''} ${isToday && !isSelected ? 'ring-1 ring-primary/50 font-bold text-primary' : ''}`}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
