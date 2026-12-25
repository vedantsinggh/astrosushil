'use client';
import { useEffect, useMemo, useState } from 'react';
import { Download, Eye, Package, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import Pagination from '../Pagination';
import { usePaymentStore } from '../../store/usePaymentStore';
import { paiseToRupees } from '../../utils/money';
type Json = Record<string, unknown>;
const rec = (value: unknown): Json => (value && typeof value === 'object' ? (value as Json) : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value || 0));
const date = (value: unknown): string =>
  value
    ? new Date(String(value)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';
interface Order {
  id: string;
  name: string;
  image: string;
  createdAt: unknown;
  deliveryAt: unknown;
  status: string;
  paymentMethod: string;
  total: number;
  paid: boolean;
}
function normalize(raw: Json): Order {
  const items = Array.isArray(raw.items) ? raw.items.map(rec) : [];
  const first = items[0] || {};
  const product = rec(first.product);
  const images = Array.isArray(product.images) ? product.images : [];
  const payment = rec(raw.payment);
  const id = str(raw.id) || str(raw._id);
  return {
    id,
    name: str(first.name || product.name || raw.productName) || 'Order',
    image: str(first.image || product.thumbnail || images[0]),
    createdAt: raw.createdAt,
    deliveryAt: raw.deliveryDate || raw.deliveredAt,
    status: str(raw.orderStatus || payment.status || raw.paymentStatus || 'pending').toLowerCase(),
    paymentMethod: str(payment.method || raw.paymentMethod) || '—',
    total: paiseToRupees(num(raw.totalAmount || raw.amount)) || 0,
    paid: str(payment.status || raw.paymentStatus).toLowerCase() === 'paid',
  };
}
export default function MyOrders(): React.JSX.Element {
  const router = useRouter();
  const { orders, ordersLoading, getOrders, downloadInvoice } = usePaymentStore();
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState<string | null>(null);
  useEffect(() => {
    void getOrders();
  }, [getOrders]);
  const normalized = useMemo(() => orders.map(normalize), [orders]);
  const filtered = normalized.filter((order) => {
    if (tab === 'all') return true;
    const created = new Date(String(order.createdAt));
    const now = new Date();
    return tab === 'today'
      ? created.toDateString() === now.toDateString()
      : tab === 'monthly'
        ? created.getMonth() === now.getMonth() && created.getFullYear() === now.getFullYear()
        : created.getFullYear() === now.getFullYear();
  });
  const shown = filtered.slice((page - 1) * 4, page * 4);
  const download = async (order: Order) => {
    setDownloading(order.id);
    const result = await downloadInvoice(order.id);
    if (!result.success) toast.error(result.error || 'Unable to download invoice');
    setDownloading(null);
  };
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: 'All' },
          { key: 'today', label: 'Today' },
          { key: 'monthly', label: 'Monthly' },
          { key: 'yearly', label: 'Yearly' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              setTab(item.key);
              setPage(1);
            }}
            className={`px-4 py-2 rounded-full text-xs font-semibold ${tab === item.key ? 'bg-primary text-white' : 'bg-white text-primary border'}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {ordersLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-44 rounded-2xl bg-black/5 animate-pulse" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="text-center py-20 text-black/50">No orders found.</div>
      ) : (
        <div className="space-y-4">
          {shown.map((order) => (
            <div
              key={order.id}
              className="bg-white rounded-2xl border shadow-sm overflow-hidden flex flex-col sm:flex-row"
            >
              <div className="sm:w-36 h-44 shrink-0 bg-gray-100">
                {order.image ? (
                  <img src={order.image} alt={order.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Package size={32} className="text-gray-300" />
                  </div>
                )}
              </div>
              <div className="flex flex-col flex-1 p-4 gap-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-heading text-black text-[15px]">{order.name}</h3>
                  <span className="text-xs font-semibold text-primary capitalize">{order.status}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <span>
                    Order
                    <br />
                    <b>#{order.id.slice(-10).toUpperCase()}</b>
                  </span>
                  <span>
                    Date
                    <br />
                    <b>{date(order.createdAt)}</b>
                  </span>
                  <span>
                    Delivery
                    <br />
                    <b>{date(order.deliveryAt)}</b>
                  </span>
                  <span>
                    Payment
                    <br />
                    <b>{order.paymentMethod}</b>
                  </span>
                </div>
                <div className="flex items-center justify-between border-t pt-3">
                  <span className="text-primary font-bold">₹{order.total.toLocaleString('en-IN')}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => router.push(`/dashboard/orders/${order.id}`)}
                      className="px-3 py-2 rounded-xl bg-primary text-white text-xs flex items-center gap-1"
                    >
                      <Eye size={13} />
                      View
                    </button>
                    {order.paid && (
                      <button
                        type="button"
                        disabled={downloading === order.id}
                        onClick={() => void download(order)}
                        className="px-3 py-2 rounded-xl bg-primary text-white text-xs flex items-center gap-1"
                      >
                        {downloading === order.id ? (
                          <RefreshCw size={13} className="animate-spin" />
                        ) : (
                          <Download size={13} />
                        )}
                        Invoice
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {filtered.length > 4 && (
        <Pagination current={page} total={Math.ceil(filtered.length / 4)} onChange={setPage} />
      )}
    </section>
  );
}
