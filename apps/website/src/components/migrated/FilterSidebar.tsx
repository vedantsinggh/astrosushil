'use client';
interface Facets {
  price?: { min?: number; max?: number };
  weight?: { min?: number; max?: number };
  weightUnit?: string;
}
interface Filters {
  minPrice?: number;
  maxPrice?: number;
  minWeight?: number;
  maxWeight?: number;
}
interface Props {
  facets?: Facets;
  filters: Filters;
  onFilterChange: (value: Partial<Filters>) => void;
  onClearAll: () => void;
}
const formatValue = (value: number, unit?: string): string =>
  unit === '₹' ? `₹${Number(value).toLocaleString('en-IN')}` : unit ? `${value} ${unit}` : String(value);
function RangeFilter({
  title,
  unit,
  min,
  max,
  minValue,
  maxValue,
  onChange,
}: {
  title: string;
  unit?: string;
  min?: number;
  max?: number;
  minValue?: number;
  maxValue?: number;
  onChange: (min: number, max: number) => void;
}): React.JSX.Element | null {
  if (min == null || max == null || min === max) return null;
  const low = minValue ?? min;
  const high = maxValue ?? max;
  const span = max - min || 1;
  return (
    <div className="py-5 border-b border-black/8 flex flex-col gap-3">
      <span className="font-heading text-black text-sm">{title}</span>
      <div className="relative h-4 flex items-center">
        <div className="absolute left-0 right-0 h-1 rounded-full bg-black/10" />
        <div
          className="absolute h-1 rounded-full bg-primary"
          style={{ left: `${((low - min) / span) * 100}%`, right: `${100 - ((high - min) / span) * 100}%` }}
        />
        <input
          type="range"
          min={min}
          max={max}
          value={low}
          onChange={(event) => onChange(Math.min(Number(event.target.value), high - 1), high)}
          className="range-thumb absolute top-3 w-full appearance-none bg-transparent pointer-events-none"
        />
        <input
          type="range"
          min={min}
          max={max}
          value={high}
          onChange={(event) => onChange(low, Math.max(Number(event.target.value), low + 1))}
          className="range-thumb absolute top-3 w-full appearance-none bg-transparent pointer-events-none"
        />
      </div>
      <span className="text-black/50 text-xs">
        {formatValue(low, unit)} – {formatValue(high, unit)}
      </span>
    </div>
  );
}
export default function FilterSidebar({
  facets,
  filters,
  onFilterChange,
  onClearAll,
}: Props): React.JSX.Element {
  const active =
    filters.minPrice != null ||
    filters.maxPrice != null ||
    filters.minWeight != null ||
    filters.maxWeight != null;
  return (
    <aside className="w-full lg:w-64 shrink-0 lg:sticky lg:top-24 lg:self-start">
      <h3 className="font-heading text-primary text-lg mb-1">Filters</h3>
      <RangeFilter
        title="Price Range"
        unit="₹"
        min={facets?.price?.min}
        max={facets?.price?.max}
        minValue={filters.minPrice}
        maxValue={filters.maxPrice}
        onChange={(min, max) =>
          onFilterChange({
            minPrice: min === facets?.price?.min ? undefined : min,
            maxPrice: max === facets?.price?.max ? undefined : max,
          })
        }
      />
      <RangeFilter
        title={`Weight Range${facets?.weightUnit ? ` (in ${facets.weightUnit})` : ''}`}
        unit={facets?.weightUnit}
        min={facets?.weight?.min}
        max={facets?.weight?.max}
        minValue={filters.minWeight}
        maxValue={filters.maxWeight}
        onChange={(min, max) =>
          onFilterChange({
            minWeight: min === facets?.weight?.min ? undefined : min,
            maxWeight: max === facets?.weight?.max ? undefined : max,
          })
        }
      />
      {active && (
        <button
          type="button"
          onClick={onClearAll}
          className="mt-5 w-full px-4 py-2.5 rounded-xl border border-black/15 text-sm"
        >
          Clear All Filters
        </button>
      )}
    </aside>
  );
}
