type PaginationProps = { current: number; total: number; onChange: (page: number) => void };

export default function Pagination({ current, total, onChange }: PaginationProps) {
  if (total <= 1) return null;
  const pages = Array.from({ length: total }, (_, index) => index + 1);
  return (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-2 flex-wrap">
      <button
        type="button"
        onClick={() => onChange(current - 1)}
        disabled={current === 1}
        className="px-3 py-1.5 rounded-full cursor-pointer text-sm font-body text-black/60 border border-black/12 bg-white hover:bg-black/5 disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        aria-label="Previous page"
      >
        Prev
      </button>
      {pages.map((page) => (
        <button
          key={page}
          type="button"
          onClick={() => onChange(page)}
          aria-label={`Page ${page}`}
          aria-current={page === current ? 'page' : undefined}
          className={`w-9 h-9 rounded-full cursor-pointer text-sm font-body font-medium border transition-all duration-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${page === current ? 'bg-primary text-white border-primary shadow-sm' : 'bg-white text-black border-black/12 hover:bg-black/5'}`}
        >
          {page}
        </button>
      ))}
      <button
        type="button"
        onClick={() => onChange(current + 1)}
        disabled={current === total}
        className="px-3 py-1.5 rounded-full cursor-pointer text-sm font-body text-black border border-black/12 bg-white hover:bg-black/5 disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        aria-label="Next page"
      >
        Next
      </button>
    </nav>
  );
}
