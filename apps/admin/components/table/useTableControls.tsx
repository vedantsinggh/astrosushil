'use client';

import { useState, type CSSProperties, type ReactNode, type ThHTMLAttributes } from 'react';
import {
  applyTableControls,
  nextSort,
  type ColumnAccessors,
  type SortState,
} from './tableControls';

export { toDate } from './tableControls';
export type { ColumnAccessors, SortState, SortValue } from './tableControls';

export interface TableControlsOptions<T> {
  /** Sort accessors keyed by column id. Return raw values (paise numbers, Dates), not display strings. */
  columns: ColumnAccessors<T>;
  /** Text the search box matches against. Defaults to all column accessor values joined. */
  searchText?: (row: T) => string;
  initialSort?: SortState;
}

export interface TableControls<T> {
  rows: T[];
  query: string;
  setQuery: (query: string) => void;
  sort: SortState | null;
  toggleSort: (key: string) => void;
}

/**
 * Client-side sorting and searching over the rows already loaded in the page.
 * For server-paginated lists this only covers the current page.
 */
export function useTableControls<T>(rows: readonly T[] | null | undefined, options: TableControlsOptions<T>): TableControls<T> {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState | null>(options.initialSort ?? null);
  const visible = applyTableControls(rows ?? [], options.columns, query, sort, options.searchText);
  return {
    rows: visible,
    query,
    setQuery,
    sort,
    toggleSort: (key: string) => setSort((current) => nextSort(current, key)),
  };
}

function SortArrow({ dir }: { dir: 'asc' | 'desc' | null }) {
  return (
    <svg
      aria-hidden="true"
      width="8"
      height="12"
      viewBox="0 0 8 12"
      style={{ flexShrink: 0, opacity: dir ? 1 : 0.35 }}
    >
      <path d="M4 0 L8 5 H0 Z" fill="currentColor" opacity={dir === 'desc' ? 0.25 : 1} />
      <path d="M4 12 L0 7 H8 Z" fill="currentColor" opacity={dir === 'asc' ? 0.25 : 1} />
    </svg>
  );
}

export interface SortableThProps extends Omit<ThHTMLAttributes<HTMLTableCellElement>, 'onClick'> {
  sortKey: string;
  sort: SortState | null;
  onSort: (key: string) => void;
  children: ReactNode;
}

/** Table header cell with a keyboard-accessible sort button. */
export function SortableTh({ sortKey, sort, onSort, children, ...thProps }: SortableThProps) {
  const dir = sort && sort.key === sortKey ? sort.dir : null;
  const ariaSort = dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none';
  const nextLabel = dir === 'asc' ? 'sort descending' : dir === 'desc' ? 'clear sort' : 'sort ascending';
  return (
    <th aria-sort={ariaSort} {...thProps}>
      <button type="button" className="th-sort-btn" onClick={() => onSort(sortKey)} title={nextLabel}>
        <span>{children}</span>
        <SortArrow dir={dir} />
      </button>
    </th>
  );
}

export interface TableSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Rows shown after filtering; with totalCount, shows "x of y" while a query is active. */
  resultCount?: number;
  totalCount?: number;
  style?: CSSProperties;
}

/** Search box that filters the rows loaded in the table. */
export function TableSearch({ value, onChange, placeholder = 'Search this table...', resultCount, totalCount, style }: TableSearchProps) {
  const showCount = value.trim() !== '' && resultCount !== undefined && totalCount !== undefined;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem', ...style }}>
      <input
        type="search"
        className="input-control"
        style={{ maxWidth: '340px' }}
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {showCount && (
        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          {resultCount} of {totalCount}
        </span>
      )}
    </div>
  );
}
