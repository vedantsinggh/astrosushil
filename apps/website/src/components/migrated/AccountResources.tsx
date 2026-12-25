'use client';
import { useEffect, useState } from 'react';
import { Download, FileText, Image as ImageIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import Pagination from '../Pagination';
import useReportStore from '../../store/useReportStore';
import { useDownloadStore } from '../../store/useDownloadStore';
type Json = Record<string, unknown>;
const rec = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const Pager = ({ page, total, setPage }: { page: number; total: number; setPage: (p: number) => void }) => (
  <Pagination
    current={page}
    total={total}
    onChange={(p) => {
      setPage(p);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }}
  />
);
export function MyReportsSection(): React.JSX.Element {
  const [orders, setOrders] = useState<Json[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState<string | null>(null);
  const { getReportOrders, downloadReportInvoice } = useReportStore();
  useEffect(() => {
    void (async () => {
      try {
        const result = await getReportOrders();
        if (result?.success && Array.isArray(result.data)) setOrders(result.data as Json[]);
        else setError(result?.error || null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load reports');
      } finally {
        setLoading(false);
      }
    })();
  }, [getReportOrders]);
  const shown = orders.slice((page - 1) * 8, page * 8);
  const download = async (id: string) => {
    setDownloading(id);
    await downloadReportInvoice(id);
    setDownloading(null);
  };
  if (loading) return <div className="py-20 text-center text-sm text-black/40">Loading reports...</div>;
  if (error) return <div className="py-20 text-center text-sm text-red-500">{error}</div>;
  return (
    <section className="min-h-screen p-6">
      {shown.length === 0 ? (
        <div className="flex flex-col items-center py-20 text-center">
          <FileText className="w-7 h-7 text-primary/40 mb-4" />
          <p className="font-heading font-bold text-primary text-lg">No reports yet</p>
          <p className="text-sm text-black/40">Your purchased reports will appear here.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-8">
            {shown.map((report, index) => {
              const id = str(report._id) || str(report.id);
              const reportId = rec(report.reportId);
              return (
                <div
                  key={id || index}
                  className="bg-white rounded-2xl border-2 border-dashed p-5 flex flex-col items-center text-center border-primary/30"
                >
                  <div className="w-16 h-20 mb-4 bg-white border-2 border-secondary rounded-md flex items-center justify-center">
                    <span className="text-red-500 font-bold text-xs">PDF</span>
                  </div>
                  <p className="font-heading font-bold text-primary text-sm mb-4">
                    {str(reportId.name) || 'Astrology Report'}
                  </p>
                  <div className="grid gap-2 w-full">
                    <a
                      href={str(report.reportUrl)}
                      download
                      className="py-2 bg-primary text-white text-xs rounded-lg"
                    >
                      Download PDF
                    </a>
                    <a
                      href={str(report.reportUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2 bg-primary text-white text-xs rounded-lg"
                    >
                      View PDF
                    </a>
                    <button
                      type="button"
                      onClick={() => void download(id)}
                      disabled={downloading === id}
                      className="py-2 bg-primary text-white text-xs rounded-lg disabled:opacity-60"
                    >
                      {downloading === id ? 'Downloading...' : 'Download Invoice'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {orders.length > 8 && <Pager page={page} total={Math.ceil(orders.length / 8)} setPage={setPage} />}
        </>
      )}
    </section>
  );
}
export function DownloadsSection(): React.JSX.Element {
  const [page, setPage] = useState(1);
  const { downloads, loading, error, getDownloads, getSignedDownloadUrl } = useDownloadStore();
  useEffect(() => {
    void getDownloads();
  }, [getDownloads]);
  if (loading) return <div className="min-h-screen py-20 text-center">Loading...</div>;
  const shown = downloads.slice((page - 1) * 8, page * 8);
  return (
    <section className="min-h-screen">
      {error ? (
        <div className="flex flex-col items-center py-20 gap-3 text-red-500">
          {error}
          <button type="button" onClick={() => void getDownloads()} className="text-primary underline">
            Retry
          </button>
        </div>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center py-20 text-center">
          <Download className="w-7 h-7 text-primary/40 mb-4" />
          <p className="font-heading font-bold text-primary text-lg">No downloads yet</p>
          <p className="text-sm text-black/40">Your purchased digital products will appear here.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-8">
            {shown.map((raw, index) => {
              const item = rec(raw);
              const id = str(item.id) || str(item._id);
              const active = !item.status || item.status === 'ACTIVE';
              const assets =
                item.hasBundleAssets && Array.isArray(item.bundleAssets) ? item.bundleAssets : [];
              return (
                <motion.div
                  key={id || index}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white rounded-2xl border shadow-sm overflow-hidden flex flex-col"
                >
                  <div className="h-50 bg-secondary/10 flex items-center justify-center">
                    {str(item.thumbnail) ? (
                      <img
                        src={str(item.thumbnail)}
                        alt={str(item.productName)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-10 h-10 text-primary/20" />
                    )}
                  </div>
                  <div className="p-4 flex flex-col gap-3">
                    <p className="font-heading font-bold text-primary text-sm">{str(item.productName)}</p>
                    <p className="text-xs text-black/40">
                      {str(item.variantName)
                        ? `Digital Product · ${str(item.variantName)}`
                        : 'Digital Product'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void getSignedDownloadUrl(id)}
                      disabled={!active}
                      className="flex items-center justify-center gap-2 py-2.5 bg-primary text-white text-sm rounded-xl disabled:opacity-60"
                    >
                      <Download className="w-4 h-4" />
                      Download
                    </button>
                    {active &&
                      assets.map((asset, assetIndex) => (
                        <button
                          key={assetIndex}
                          type="button"
                          onClick={() => void getSignedDownloadUrl(id, assetIndex)}
                          className="py-2 border border-primary/30 text-primary text-xs rounded-xl"
                        >
                          {str(rec(asset).name) || `File ${assetIndex + 1}`}
                        </button>
                      ))}
                  </div>
                </motion.div>
              );
            })}
          </div>
          {downloads.length > 8 && (
            <Pager page={page} total={Math.ceil(downloads.length / 8)} setPage={setPage} />
          )}
        </>
      )}
    </section>
  );
}
