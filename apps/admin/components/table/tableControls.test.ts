// Run with: npx tsx --test apps/admin/components/table/tableControls.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTableControls,
  filterRows,
  nextSort,
  sortRows,
  toDate,
  tokenize,
  type ColumnAccessors,
} from './tableControls';

interface Row {
  id: string;
  name: string | null;
  amountPaise: number | null;
  createdAt: string | null;
}

const rows: Row[] = [
  { id: 'a', name: 'Item 10', amountPaise: 1000, createdAt: '2026-03-01T00:00:00.000Z' },
  { id: 'b', name: 'item 2', amountPaise: 99900, createdAt: null },
  { id: 'c', name: null, amountPaise: 5000, createdAt: '2025-12-31T23:00:00.000Z' },
  { id: 'd', name: 'Zeta', amountPaise: null, createdAt: '2026-01-15T00:00:00.000Z' },
];

const columns: ColumnAccessors<Row> = {
  name: (r) => r.name,
  amount: (r) => r.amountPaise,
  created: (r) => toDate(r.createdAt),
};

const ids = (list: Row[]) => list.map((r) => r.id).join(',');

describe('sortRows', () => {
  it('returns the original order without a sort', () => {
    assert.equal(ids(sortRows(rows, columns, null)), 'a,b,c,d');
  });

  it('sorts numbers numerically, nulls last in both directions', () => {
    assert.equal(ids(sortRows(rows, columns, { key: 'amount', dir: 'asc' })), 'a,c,b,d');
    assert.equal(ids(sortRows(rows, columns, { key: 'amount', dir: 'desc' })), 'b,c,a,d');
  });

  it('sorts strings case-insensitively with numeric collation', () => {
    assert.equal(ids(sortRows(rows, columns, { key: 'name', dir: 'asc' })), 'b,a,d,c');
    assert.equal(ids(sortRows(rows, columns, { key: 'name', dir: 'desc' })), 'd,a,b,c');
  });

  it('sorts dates by time, invalid/missing last', () => {
    assert.equal(ids(sortRows(rows, columns, { key: 'created', dir: 'asc' })), 'c,d,a,b');
    assert.equal(ids(sortRows(rows, columns, { key: 'created', dir: 'desc' })), 'a,d,c,b');
  });

  it('is stable for ties and ignores unknown keys', () => {
    const tied = [{ v: 1, id: 'x' }, { v: 1, id: 'y' }, { v: 0, id: 'z' }];
    const sorted = sortRows(tied, { v: (r) => r.v }, { key: 'v', dir: 'desc' });
    assert.deepEqual(sorted.map((r) => r.id), ['x', 'y', 'z']);
    assert.equal(ids(sortRows(rows, columns, { key: 'missing', dir: 'asc' })), 'a,b,c,d');
  });

  it('does not mutate the input', () => {
    const copy = [...rows];
    sortRows(rows, columns, { key: 'amount', dir: 'desc' });
    assert.deepEqual(rows, copy);
  });
});

describe('filterRows', () => {
  const text = (r: Row) => `${r.id} ${r.name ?? ''} ${r.amountPaise ?? ''}`;

  it('matches everything for a blank query', () => {
    assert.equal(ids(filterRows(rows, '   ', text)), 'a,b,c,d');
  });

  it('is case-insensitive and trims whitespace', () => {
    assert.equal(ids(filterRows(rows, '  ZETA ', text)), 'd');
  });

  it('requires every token, each may match a different column', () => {
    assert.equal(ids(filterRows(rows, 'item 99900', text)), 'b');
    assert.equal(ids(filterRows(rows, 'item zeta', text)), '');
  });

  it('tokenizes on any whitespace', () => {
    assert.deepEqual(tokenize(' Foo\tBAR  baz '), ['foo', 'bar', 'baz']);
  });
});

describe('nextSort', () => {
  it('cycles asc -> desc -> none and restarts on a new column', () => {
    const asc = nextSort(null, 'name');
    assert.deepEqual(asc, { key: 'name', dir: 'asc' });
    const desc = nextSort(asc, 'name');
    assert.deepEqual(desc, { key: 'name', dir: 'desc' });
    assert.equal(nextSort(desc, 'name'), null);
    assert.deepEqual(nextSort(desc, 'amount'), { key: 'amount', dir: 'asc' });
  });
});

describe('applyTableControls', () => {
  it('searches default text built from the column accessors, then sorts', () => {
    const result = applyTableControls(rows, columns, 'item', { key: 'amount', dir: 'desc' });
    assert.equal(ids(result), 'b,a');
  });

  it('default search text includes ISO dates', () => {
    assert.equal(ids(applyTableControls(rows, columns, '2025-12-31', null)), 'c');
  });

  it('uses a custom searchText when given', () => {
    assert.equal(ids(applyTableControls(rows, columns, 'c', null, (r) => r.id)), 'c');
  });
});
