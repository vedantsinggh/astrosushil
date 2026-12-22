'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth-context';
import { ApiError, errorMessage } from '../../lib/api/sales';
import { copyText, isWaiting, MANUAL_PAYMENT_METHODS, ManualPaymentMethod, PAYMENT_METHOD_LABELS, PAYMENT_OPTION_LABELS } from '../../lib/api/report-orders';
import { cancelStaffProductOrder, getStaffProductOrder, markStaffProductOrderPaid, resendStaffProductLink, StaffProductOrder } from '../../lib/api/product-orders';
import { formatDateTime, formatPaise } from './format';
import { ConfirmDialog, ErrorBanner, Field, KeyValue, SectionTitle, smallButton, SuccessBanner } from './ui';

/**
 * "Placed by staff" panel on the product order page (admin "Order product for customer").
 * Renders nothing for an order the customer placed. Waiting orders can be marked paid, cancelled
 * or have their payment link sent again (permission `orders:create`).
 */
export function StaffProductOrderPanel({ orderId, onChanged }: { orderId: string; onChanged: () => void }) {
  const { hasPermission } = useAuth();
  const canAct = hasPermission('orders:create');
  const [order, setOrder] = useState<StaffProductOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'paid' | 'cancel' | null>(null);
  const [method, setMethod] = useState<ManualPaymentMethod>('CASH');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOrder(await getStaffProductOrder(orderId));
      setError(null);
    } catch (err) {
      // 404: the customer placed this order; there is nothing to show.
      if (err instanceof ApiError && err.status === 404) setOrder(null);
      else setError(errorMessage(err));
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!order) return error ? <ErrorBanner message={error} /> : null;

  const run = async (action: () => Promise<StaffProductOrder>, message: string) => {
    setBusy(true);
    setActionError(null);
    try {
      setOrder(await action());
      setDialog(null);
      setNotice(message);
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const waiting = isWaiting(order);
  return (
    <div className="card">
      <SectionTitle>Placed by staff</SectionTitle>
      <SuccessBanner message={notice} onClose={() => setNotice(null)} />
      {actionError && !dialog && <ErrorBanner message={actionError} />}
      <KeyValue label="Placed by">{order.createdByName || '—'}</KeyValue>
      <KeyValue label="Payment">{order.paymentOption ? PAYMENT_OPTION_LABELS[order.paymentOption] : '—'}</KeyValue>
      {order.handedOver && <KeyValue label="Delivery">Handed over in person</KeyValue>}
      {order.listTotalPaise !== null && <KeyValue label="Value given free">{formatPaise(order.listTotalPaise)}</KeyValue>}
      {order.received && (
        <KeyValue label="Received">
          {PAYMENT_METHOD_LABELS[order.received.method]}
          {order.received.reference ? ` · ${order.received.reference}` : ''} · {formatDateTime(order.received.recordedAt)}
        </KeyValue>
      )}
      {order.note && <KeyValue label="Note">{order.note}</KeyValue>}
      {order.paymentLink && (
        <KeyValue label="Payment link">
          <a href={order.paymentLink.shortUrl} target="_blank" rel="noreferrer">
            {order.paymentLink.shortUrl}
          </a>
          {' · '}
          <button type="button" className="btn btn-secondary" style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem' }} onClick={async () => setNotice((await copyText(order.paymentLink?.shortUrl ?? '')) ? 'Link copied' : 'Copy failed')}>
            Copy
          </button>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Valid until {formatDateTime(order.paymentLink.expiresAt)}</div>
        </KeyValue>
      )}

      {canAct && waiting && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
          <button type="button" className="btn btn-primary" style={smallButton} onClick={() => setDialog('paid')}>
            Mark paid
          </button>
          {order.paymentLink && (
            <>
              <button type="button" className="btn btn-secondary" style={smallButton} disabled={busy} onClick={() => run(() => resendStaffProductLink(order.id, 'sms'), 'Link sent again by SMS')}>
                Resend link by SMS
              </button>
              <button type="button" className="btn btn-secondary" style={smallButton} disabled={busy} onClick={() => run(() => resendStaffProductLink(order.id, 'email'), 'Link sent again by e-mail')}>
                Resend link by e-mail
              </button>
            </>
          )}
          <button type="button" className="btn btn-secondary" style={smallButton} onClick={() => setDialog('cancel')}>
            Cancel order
          </button>
        </div>
      )}

      {dialog === 'paid' && (
        <ConfirmDialog
          title="Mark this order paid?"
          confirmLabel="Mark paid"
          busy={busy}
          error={actionError}
          onConfirm={() => run(() => markStaffProductOrderPaid(order.id, { received: { method, ...(reference.trim() ? { reference: reference.trim() } : {}) } }), 'Order marked paid')}
          onCancel={() => setDialog(null)}
        >
          <p>Record that the customer paid {formatPaise(order.amountPaise)} to staff. Stock is taken and an invoice number is issued.</p>
          <Field label="Paid by *">
            <select className="input-control" value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
              {MANUAL_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reference (optional)">
            <input className="input-control" maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        </ConfirmDialog>
      )}
      {dialog === 'cancel' && (
        <ConfirmDialog
          title="Cancel this order?"
          confirmLabel="Cancel order"
          danger
          busy={busy}
          error={actionError}
          onConfirm={() => run(() => cancelStaffProductOrder(order.id), 'Order cancelled')}
          onCancel={() => setDialog(null)}
        >
          <p>The unpaid order is cancelled{order.paymentLink ? ' and its payment link stops working' : ''}.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
