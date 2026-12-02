/**
 * Pure sort / filter helpers for admin data tables.
 *
 * Kept free of React so the logic can be unit tested on its own
 * (see tableControls.test.ts). The React hook and header/search components
 * live in useTableControls.tsx.
 */

export type SortValue = string | number | boolean | Date | null | undefined;

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  key: string;
  dir: SortDirection;
}

export type ColumnAccessors<T> = Record<string, (row: T) => SortValue>;

function isEmpty(value: SortValue): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (typeof value === 'number') return Number.isNaN(value);
  if (value instanceof Date) return Number.isNaN(value.getTime());
  return false;
}

function toComparable(value: Exclude<SortValue, null | undefined>): number | string {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

/**
 * Compares two cell values in ascending order. Empty values (null, undefined,
 * blank strings, NaN, invalid dates) are NOT handled here; callers keep them last.
 */
export function compareValues(a: Exclude<SortValue, null | undefined>, b: Exclude<SortValue, null | undefined>): number {
  const ca = toComparable(a);
  const cb = toComparable(b);
  if (typeof ca === 'number' && typeof cb === 'number') return ca - cb;
  return String(ca).localeCompare(String(cb), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Returns a new array sorted by the given column. Empty values always sort last,
 * whatever the direction. Ties keep their original order (stable sort).
 */
export function sortRows<T>(rows: readonly T[], accessors: ColumnAccessors<T>, sort: SortState | null): T[] {
  if (!sort) return [...rows];
  const accessor = accessors[sort.key];
  if (!accessor) return [...rows];
  const factor = sort.dir === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: accessor(row) }))
    .sort((x, y) => {
      const xEmpty = isEmpty(x.value);
      const yEmpty = isEmpty(y.value);
      if (xEmpty && yEmpty) return x.index - y.index;
      if (xEmpty) return 1;
      if (yEmpty) return -1;
      const result = compareValues(
        x.value as Exclude<SortValue, null | undefined>,
        y.value as Exclude<SortValue, null | undefined>,
      );
      return result !== 0 ? result * factor : x.index - y.index;
    })
    .map((entry) => entry.row);
}

/** Text used for searching when no explicit searchText is given. */
export function valueToSearchText(value: SortValue): string {
  if (isEmpty(value)) return '';
  if (value instanceof Date) return `${value.toISOString().slice(0, 10)} ${value.toLocaleDateString()}`;
  return String(value);
}

export function defaultSearchText<T>(row: T, accessors: ColumnAccessors<T>): string {
  return Object.values(accessors)
    .map((accessor) => valueToSearchText(accessor(row)))
    .join(' ');
}

/** Splits a query into lower-case, whitespace-separated tokens. */
export function tokenize(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Case-insensitive search. A row matches when every token of the query occurs
 * somewhere in its search text (tokens may match different columns).
 * An empty query matches every row.
 */
export function filterRows<T>(rows: readonly T[], query: string, getText: (row: T) => string): T[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [...rows];
  return rows.filter((row) => {
    const text = getText(row).toLowerCase();
    return tokens.every((token) => text.includes(token));
  });
}

/** Header click cycle: none -> asc -> desc -> none (a different column starts at asc). */
export function nextSort(current: SortState | null, key: string): SortState | null {
  if (!current || current.key !== key) return { key, dir: 'asc' };
  if (current.dir === 'asc') return { key, dir: 'desc' };
  return null;
}

/** Filters, then sorts. */
export function applyTableControls<T>(
  rows: readonly T[],
  accessors: ColumnAccessors<T>,
  query: string,
  sort: SortState | null,
  searchText?: (row: T) => string,
): T[] {
  const getText = searchText ?? ((row: T) => defaultSearchText(row, accessors));
  return sortRows(filterRows(rows, query, getText), accessors, sort);
}

/** Parses an ISO / date string into a Date for sorting; empty input gives null. */
export function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
