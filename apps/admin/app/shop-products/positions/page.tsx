'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CategoryTreeNode,
  ProductPosition,
  fetchCategoryTree,
  flattenCategoryTree,
  fetchProductPositions,
  saveProductPositions,
} from '../../../lib/api/catalogue';
import { apiErrorMessage } from '../../../lib/api/uploads';
import { PermissionGate } from '../../../components/catalogue/ui';

function PositionManager() {
  const [categories, setCategories] = useState<CategoryTreeNode[]>([]);
  const [category, setCategory] = useState('');
  const [items, setItems] = useState<ProductPosition[]>([]);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    fetchCategoryTree()
      .then(setCategories)
      .catch(e => setError(apiErrorMessage(e, 'Category loading failed')));
  }, []);

  async function load(id: string) {
    setCategory(id);
    setItems([]);
    setDirty(false);
    setError('');
    setMessage('');
    setDragIndex(null);
    if (!id) return;

    setBusy(true);
    try {
      setItems(await fetchProductPositions(id));
    } catch (e) {
      setError(apiErrorMessage(e, 'Product loading failed'));
    } finally {
      setBusy(false);
    }
  }

  function move(from: number, to: number) {
    if (busy || from === to || to < 0 || to >= items.length) return;
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setItems(next);
    setDirty(true);
    setMessage('');
  }

  async function save() {
    if (!category || !items.length || !dirty || busy) return;
    setBusy(true);
    setError('');
    setMessage('');

    try {
      await saveProductPositions(category, items.map(p => p.id));
      setDirty(false);
      setMessage('Product positions saved successfully.');
    } catch (e) {
      setError(apiErrorMessage(e, 'Unable to save positions'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Link href="/shop-products">Back to Shop Products</Link>
      <h1 style={{ margin: '1rem 0' }}>Manage Product Positions</h1>

      <div className="card" style={{ padding: '1rem' }}>
        <label>Select Category</label>
        <select
          className="input-control"
          value={category}
          disabled={busy}
          onChange={e => {
            if (dirty && !window.confirm('Discard unsaved positions?')) return;
            void load(e.target.value);
          }}
        >
          <option value="">Select category</option>
          {flattenCategoryTree(categories).map(({ node, depth }) => (
            <option key={node.id} value={node.id}>
              {'- '.repeat(depth)}{node.name} ({node.productType})
            </option>
          ))}
        </select>

        <p style={{ margin: '1rem 0' }}>
          Drag products or enter a position number.
          Position 1 appears first on the website.
        </p>

        {error && <p role="alert" style={{ color: '#dc2626' }}>{error}</p>}
        {message && <p role="status" style={{ color: '#16a34a' }}>{message}</p>}
        {busy && <p>Processing...</p>}
        {!busy && category && !items.length && <p>No products found.</p>}

        <div className="table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Position</th>
                <th>Product</th>
                <th>Status</th>
                <th>Move</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p, i) => (
                <tr
                  key={p.id}
                  draggable={!busy}
                  onDragStart={e => {
                    setDragIndex(i);
                    e.dataTransfer.setData('text/plain', String(i));
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => {
                    e.preventDefault();
                    if (dragIndex !== null) move(dragIndex, i);
                    setDragIndex(null);
                  }}
                >
                  <td>
                    <input
                      key={`${p.id}-${i}`}
                      aria-label={`Position of ${p.title}`}
                      type="number"
                      min={1}
                      max={items.length}
                      defaultValue={i + 1}
                      disabled={busy}
                      style={{ width: 75 }}
                      className="input-control"
                      onBlur={e => {
                        const n = Number(e.target.value);
                        if (Number.isInteger(n) && n >= 1 && n <= items.length) {
                          move(i, n - 1);
                        }
                        e.target.value = String(i + 1);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                    />
                  </td>
                  <td style={{ cursor: 'grab' }}>{p.title}</td>
                  <td>{p.isPublished && p.isAvailable ? 'Visible' : 'Hidden'}</td>
                  <td>
                    <button className="btn btn-secondary"
                      disabled={busy || i === 0}
                      onClick={() => move(i, i - 1)}>Up</button>
                    {' '}
                    <button className="btn btn-secondary"
                      disabled={busy || i === items.length - 1}
                      onClick={() => move(i, i + 1)}>Down</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button
          className="btn btn-primary"
          style={{ marginTop: '1rem' }}
          disabled={busy || !dirty || !items.length}
          onClick={save}
        >
          Save Positions
        </button>
      </div>
    </div>
  );
}

export default function ProductPositionsPage() {
  return (
    <PermissionGate permission="products:update">
      <PositionManager />
    </PermissionGate>
  );
}
