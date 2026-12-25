'use client';
import { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import ReportsCarousel from './ReportsCarousel';
import { useCurrency } from '../../hooks/useCurrency';
import useReportStore from '../../store/useReportStore';
import {
  REPORT_CATALOG_CATEGORIES,
  SHARED_REPORT_ASSETS,
  getReportMeta,
  isReportPurchasable,
} from '../../data/reportCatalogMeta';
type Report = Record<string, unknown>;
type Meta = {
  borderTint: string;
  jewelSurface: string;
  accent: string;
  illustrationUrl: string;
  badgeLabel: string;
  coverImage: string;
  title: string;
  headerSummary: string;
  category: string;
};
const text = (report: Report, key: string): string =>
  typeof report[key] === 'string' ? (report[key] as string) : '';
const number = (report: Report, key: string): number | undefined =>
  typeof report[key] === 'number' ? (report[key] as number) : undefined;
const nested = (report: Report, key: string): Record<string, unknown> =>
  report[key] && typeof report[key] === 'object' ? (report[key] as Record<string, unknown>) : {};
function ReportCard({ report }: { report: Report }): React.JSX.Element {
  const router = useRouter();
  const { convert } = useCurrency();
  const meta = getReportMeta(report) as Meta;
  const purchasable = isReportPurchasable(report);
  const breakdown = nested(report, 'priceBreakdown');
  const price = number(breakdown, 'total') ?? number(report, 'priceWithGst') ?? number(report, 'salePrice');
  const slug = text(report, 'slug');
  return (
    <article
      className="overflow-hidden rounded-2xl bg-white shadow-sm"
      style={{ border: `1px solid ${meta.borderTint}` }}
    >
      <div className="relative overflow-hidden px-5 pb-4 pt-5" style={{ background: meta.jewelSurface }}>
        <img
          src={text(report, 'illustrationUrl') || meta.illustrationUrl}
          alt=""
          className="absolute -bottom-5 -right-5 h-28 w-36 object-contain opacity-25"
        />
        <span
          className="relative z-10 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]"
          style={{ color: meta.accent, backgroundColor: `${meta.accent}22` }}
        >
          {meta.badgeLabel}
        </span>
        <img
          src={text(report, 'coverImage') || meta.coverImage}
          alt={text(report, 'name') || meta.title}
          className="relative z-10 mx-auto mt-4 aspect-[210/297] w-36 rounded-xl object-cover"
        />
      </div>
      <div className="space-y-3 p-5">
        <h3 className="font-heading text-lg font-bold text-primary">{text(report, 'name') || meta.title}</h3>
        <p className="line-clamp-3 text-sm text-gray-600">
          {text(report, 'shortDescription') || meta.headerSummary}
        </p>
        <div className="flex items-center justify-between">
          <span className="font-semibold text-primary">{price ? convert(price) : 'Price on request'}</span>
          {purchasable ? (
            <span className="text-xs text-emerald-700">Available</span>
          ) : (
            <span className="flex items-center gap-1 text-xs text-amber-700">
              <Clock size={13} />
              Coming Soon
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={!purchasable}
          onClick={() => router.push(`/personalized-astrology-reports/${slug}/`)}
          className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-white disabled:opacity-40"
        >
          View Report
        </button>
      </div>
    </article>
  );
}
export default function ReportsList(): React.JSX.Element {
  const { reports, loading, error, getReports } = useReportStore();
  const [active, setActive] = useState('all');
  const [page, setPage] = useState(1);
  useEffect(() => {
    void getReports();
  }, [getReports]);
  const filtered = useMemo(
    () =>
      active === 'all'
        ? reports
        : active === 'available'
          ? reports.filter(isReportPurchasable)
          : reports.filter((report) => (getReportMeta(report) as Meta).category === active),
    [active, reports],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 12));
  const visible = filtered.slice((page - 1) * 12, page * 12);
  return (
    <>
      <ReportsCarousel />
      <section className="mx-auto max-w-7xl px-5 py-14">
        <div className="mb-8 text-center">
          <h2 className="text-3xl text-primary">
            Personalised <span className="text-gold">Reports</span>
          </h2>
          <img src={SHARED_REPORT_ASSETS.sectionDivider} alt="" className="mx-auto my-3 w-72" />
          <p className="mx-auto max-w-3xl text-gray-600">
            Detailed reports computed deterministically from your exact birth details.
          </p>
        </div>
        <div className="mb-8 flex flex-wrap justify-center gap-2">
          {REPORT_CATALOG_CATEGORIES.map((category) => (
            <button
              key={category.key}
              type="button"
              onClick={() => {
                setActive(category.key);
                setPage(1);
              }}
              className={`rounded-xl px-4 py-2 text-sm ${active === category.key ? 'bg-primary text-white' : 'bg-secondary text-primary'}`}
            >
              {category.label}
            </button>
          ))}
        </div>
        {error && !loading ? (
          <p className="py-12 text-center text-red-500">{error}</p>
        ) : loading ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((item) => (
              <div key={item} className="h-96 animate-pulse rounded-2xl bg-black/5" />
            ))}
          </div>
        ) : visible.length ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((report, index) => (
              <ReportCard key={text(report, '_id') || text(report, 'slug') || index} report={report} />
            ))}
          </div>
        ) : (
          <p className="py-12 text-center text-gray-500">No reports found in this category.</p>
        )}
        {pages > 1 ? (
          <div className="mt-8 flex justify-center gap-2">
            {Array.from({ length: pages }, (_, index) => index + 1).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setPage(item)}
                className={`h-8 w-8 rounded-full text-xs ${item === page ? 'bg-primary text-white' : 'border text-primary'}`}
              >
                {item}
              </button>
            ))}
          </div>
        ) : null}
      </section>
    </>
  );
}
