'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../lib/auth-context';
import { errorMessage } from '../../../lib/api/sales';
import {
  cancelStaffReportOrder,
  copyText,
  isWaiting,
  LANGUAGE_NAMES,
  listStaffReportOrders,
  MANUAL_PAYMENT_METHODS,
  ManualPaymentMethod,
  markStaffReportOrderPaid,
  PAYMENT_METHOD_LABELS,
  PAYMENT_OPTION_LABELS,
  resendStaffReportLink,
  StaffOrderStatusFilter,
  StaffReportOrder,
  staffOrderState,
} from '../../../lib/api/report-orders';
import { formatDateTime, formatPaise } from '../../../components/sales/format';
import { Badge, ConfirmDialog, EmptyRow, ErrorBanner, Field, PageHeader, Pagination, RequirePermission, SkeletonRows, smallButton, SuccessBanner, tinyButton } from '../../../components/sales/ui';
import { SortableTh, TableSearch, toDate, useTableControls } from '../../../components/table/useTableControls';

const PAGE_SIZE = 25;
const COLUMNS = 8;

const FILTERS: Array<{ value: StaffOrderStatusFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'WAITING', label: 'Waiting for payment' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

function StaffReportOrdersScreen() {
  const { hasPermission } = useAuth();
  const canAct = hasPermission('reports:create');

  const [status, setStatus] = useState<StaffOrderStatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<StaffReportOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [payTarget, setPayTarget] = useState<StaffReportOrder | null>(null);
  const [method, setMethod] = useState<ManualPaymentMethod>('UPI');
  const [reference, setReference] = useState('');
  const [payNote, setPayNote] = useState('');
  const [cancelTarget, setCancelTarget] = useState<StaffReportOrder | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await listStaffReportOrders({ status, page, pageSize: PAGE_SIZE });
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const table = useTableControls(items, {
    columns: {
      created: (o) => toDate(o.createdAt),
      customer: (o) => o.customer.fullName || o.customer.phoneNumber || o.customer.email,
      report: (o) => o.report?.title,
      payment: (o) => (o.paymentOption ? PAYMENT_OPTION_LABELS[o.paymentOption] : ''),
      amount: (o) => o.amountPaise,
      status: (o) => staffOrderState(o).label,
      invoice: (o) => o.invoiceNumber,
    },
    searchText: (o) =>
      [o.customer.fullName, o.customer.phoneNumber, o.customer.email, o.report?.title, o.invoiceNumber, o.createdByName, o.note, o.id].filter(Boolean).join(' '),
  });

  const replace = (updated: StaffReportOrder) => setItems((current) => current.map((o) => (o.id === updated.id ? updated : o)));

  const copyLink = async (order: StaffReportOrder) => {
    if (!order.paymentLink) return;
    setError(null);
    if (await copyText(order.paymentLink.shortUrl)) setNotice('Payment link copied.');
    else setError(`Copy failed. The link is ${order.paymentLink.shortUrl}`);
  };

  const resend = async (order: StaffReportOrder, medium: 'sms' | 'email') => {
    setBusyId(order.id);
    setError(null);
    setNotice(null);
    try {
      replace(await resendStaffReportLink(order.id, medium));
      setNotice(`Razorpay was asked to send the payment link again by ${medium === 'sms' ? 'SMS' : 'e-mail'}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const openMarkPaid = (order: StaffReportOrder) => {
    setPayTarget(order);
    setMethod('UPI');
    setReference('');
    setPayNote('');
    setDialogError(null);
  };

  const confirmMarkPaid = async () => {
    if (!payTarget) return;
    setDialogBusy(true);
    setDialogError(null);
    try {
      const updated = await markStaffReportOrderPaid(payTarget.id, {
        received: { method, ...(reference.trim() ? { reference: reference.trim() } : {}) },
        ...(payNote.trim() ? { note: payNote.trim() } : {}),
      });
      replace(updated);
      setPayTarget(null);
      setNotice(`Order marked paid${updated.invoiceNumber ? `, invoice ${updated.invoiceNumber}` : ''}. The report is being prepared.`);
    } catch (err) {
      setDialogError(errorMessage(err));
    } finally {
      setDialogBusy(false);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setDialogBusy(true);
    setDialogError(null);
    try {
      replace(await cancelStaffReportOrder(cancelTarget.id));
      setCancelTarget(null);
      setNotice('Order cancelled.');
    } catch (err) {
      setDialogError(errorMessage(err));
    } finally {
      setDialogBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Report Orders', href: '/reports' }, { label: 'Staff report orders' }]}
        title="Staff report orders"
        subtitle="Report orders staff placed for customers, and their payment"
        actions={
          <>
            {canAct && (
              <Link href="/reports/new" className="btn btn-primary" style={smallButton}>
                Order report for customer
              </Link>
            )}
            <button type="button" className="btn btn-secondary" style={smallButton} onClick={load} disabled={isLoading}>
              Refresh
            </button>
          </>
        }
      />

      <ErrorBanner message={error} />
      <SuccessBanner message={notice} onClose={() => setNotice(null)} />

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                className={`btn ${status === f.value ? 'btn-primary' : 'btn-secondary'}`}
                style={smallButton}
                onClick={() => {
                  setStatus(f.value);
                  setPage(1);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <TableSearch value={table.query} onChange={table.setQuery} placeholder="Search this page by customer, report, invoice..." resultCount={table.rows.length} totalCount={items.length} />
        </div>
        <div className="table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <SortableTh sortKey="created" sort={table.sort} onSort={table.toggleSort}>Ordered</SortableTh>
                <SortableTh sortKey="customer" sort={table.sort} onSort={table.toggleSort}>Customer</SortableTh>
                <SortableTh sortKey="report" sort={table.sort} onSort={table.toggleSort}>Report</SortableTh>
                <SortableTh sortKey="payment" sort={table.sort} onSort={table.toggleSort}>Payment</SortableTh>
                <SortableTh sortKey="amount" sort={table.sort} onSort={table.toggleSort}>Amount</SortableTh>
                <SortableTh sortKey="status" sort={table.sort} onSort={table.toggleSort}>Status</SortableTh>
                <SortableTh sortKey="invoice" sort={table.sort} onSort={table.toggleSort}>Invoice</SortableTh>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <SkeletonRows columns={COLUMNS} />
              ) : table.rows.length > 0 ? (
                table.rows.map((o) => {
                  const state = staffOrderState(o);
                  const waiting = isWaiting(o);
                  const busy = busyId === o.id;
                  const generated = o.reports[0];
                  return (
                    <tr key={o.id}>
                      <td style={{ fontSize: '0.8rem' }}>
                        {formatDateTime(o.createdAt)}
                        {o.createdByName && <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>by {o.createdByName}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{o.customer.fullName || 'No name'}</div>
                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{[o.customer.phoneNumber, o.customer.email].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td style={{ fontSize: '0.85rem' }}>
                        {o.report?.title ?? '—'}
                        {o.report && <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{LANGUAGE_NAMES[o.report.language] ?? o.report.language}</div>}
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>
                        {o.paymentOption ? PAYMENT_OPTION_LABELS[o.paymentOption] : '—'}
                        {o.received && (
                          <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>
                            {PAYMENT_METHOD_LABELS[o.received.method] ?? o.received.method}
                            {o.received.reference ? ` · ${o.received.reference}` : ''}
                          </div>
                        )}
                        {o.paymentLink && waiting && (
                          <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>Link valid until {formatDateTime(o.paymentLink.expiresAt)}</div>
                        )}
                      </td>
                      <td style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                        {formatPaise(o.amountPaise)}
                        {o.discountPaise > 0 && <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 400 }}>discount {formatPaise(o.discountPaise)}</div>}
                      </td>
                      <td>
                        <Badge tone={state.tone}>{state.label}</Badge>
                        {generated && (
                          <div style={{ fontSize: '0.72rem', marginTop: '0.2rem' }}>
                            <Link href={`/reports/${generated.id}`} style={{ color: 'var(--text-secondary)' }}>
                              Report: {generated.status.toLowerCase()}
                            </Link>
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>{o.invoiceNumber || '—'}</td>
                      <td>
                        {canAct && waiting ? (
                          <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', maxWidth: 240 }}>
                            <button type="button" className="btn btn-primary" style={tinyButton} disabled={busy} onClick={() => openMarkPaid(o)}>
                              Mark paid
                            </button>
                            {o.paymentLink && (
                              <>
                                <button type="button" className="btn btn-secondary" style={tinyButton} disabled={busy} onClick={() => copyLink(o)}>
                                  Copy link
                                </button>
                                <button type="button" className="btn btn-secondary" style={tinyButton} disabled={busy} onClick={() => resend(o, 'sms')}>
                                  Resend SMS
                                </button>
                                <button type="button" className="btn btn-secondary" style={tinyButton} disabled={busy} onClick={() => resend(o, 'email')}>
                                  Resend e-mail
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={tinyButton}
                              disabled={busy}
                              onClick={() => {
                                setCancelTarget(o);
                                setDialogError(null);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <EmptyRow columns={COLUMNS}>{items.length > 0 ? 'No orders on this page match the search.' : 'No staff report orders match this filter.'}</EmptyRow>
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} totalPages={Math.ceil(total / PAGE_SIZE)} total={total} noun="orders" disabled={isLoading} onChange={setPage} />
        <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginTop: '0.75rem' }}>
          Sorting and the search box cover the orders on this page. A paid order&rsquo;s report is delivered with the normal 24-hour delay.
        </p>
      </div>

      {payTarget && (
        <ConfirmDialog title="Mark this order paid?" confirmLabel="Mark paid" busy={dialogBusy} error={dialogError} onConfirm={confirmMarkPaid} onCancel={() => setPayTarget(null)}>
          <p style={{ marginBottom: '0.75rem' }}>
            {payTarget.report?.title ?? 'Report'} for {payTarget.customer.fullName || payTarget.customer.phoneNumber || 'the customer'}, {formatPaise(payTarget.amountPaise)}. The order is
            recorded as paid, enters the transactions ledger and gets an invoice number.
            {payTarget.paymentLink ? ' Its payment link is closed.' : ''}
          </p>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <Field label="Paid by *">
              <select className="input-control" value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
                {MANUAL_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reference (optional)" hint="UPI / bank reference, cheque number, ...">
              <input className="input-control" maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
            <Field label="Note (optional)">
              <textarea className="input-control" rows={2} maxLength={1000} value={payNote} onChange={(e) => setPayNote(e.target.value)} />
            </Field>
          </div>
        </ConfirmDialog>
      )}

      {cancelTarget && (
        <ConfirmDialog title="Cancel this order?" confirmLabel="Cancel order" danger busy={dialogBusy} error={dialogError} onConfirm={confirmCancel} onCancel={() => setCancelTarget(null)}>
          {cancelTarget.report?.title ?? 'Report'} for {cancelTarget.customer.fullName || cancelTarget.customer.phoneNumber || 'the customer'}. The order is cancelled
          {cancelTarget.paymentLink ? ' and its payment link stops working' : ''}. This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function StaffReportOrdersPage() {
  return (
    <RequirePermission permission="reports:read">
      <StaffReportOrdersScreen />
    </RequirePermission>
  );
}
