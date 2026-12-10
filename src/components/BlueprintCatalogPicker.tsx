import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Layers, Search, Sparkles, X } from 'lucide-react';
import { getOrderedBlueprintCategories, search1000Blueprints } from '../../shared/botCatalog1000';
import { apiRequest } from '../api';

export interface CatalogBlueprintCategory {
  id: string;
  title: string;
  badge: string;
  icon: string;
  count: number;
}

export interface CatalogBlueprintItem {
  id: string;
  index: number;
  categoryId: string;
  categoryTitle: string;
  title: string;
  niche: string;
  desc: string;
  badge: string;
  engineKind: string;
}

interface BlueprintsApiResponse {
  total_catalog: number;
  total_matched: number;
  offset: number;
  limit: number;
  categories: CatalogBlueprintCategory[];
  items: CatalogBlueprintItem[];
}

const CATALOG_CARD_COLORS = [
  'pomp-glass-card-purple',
  'pomp-glass-card-emerald',
  'pomp-glass-card-cyan',
  'pomp-glass-card-gold',
  'pomp-glass-card-orange',
  'pomp-glass-card-violet',
] as const;

export function BlueprintCatalogPicker({
  selectedBlueprintId,
  selectedBlueprintTitle,
  onSelectBlueprint,
  onClearBlueprint,
  compact = false,
  defaultExpandedAll = false,
}: {
  selectedBlueprintId?: string;
  selectedBlueprintTitle?: string;
  onSelectBlueprint: (item: CatalogBlueprintItem) => void;
  onClearBlueprint?: () => void;
  compact?: boolean;
  defaultExpandedAll?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [page, setPage] = useState(0);
  const [showAllStacked, setShowAllStacked] = useState(defaultExpandedAll);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<BlueprintsApiResponse | null>(null);

  const pageSize = showAllStacked ? 1000 : compact ? 16 : 24;

  const fetchCatalog = useCallback(
    async (qText: string, catId: string, pageIndex: number, limitSize: number) => {
      setLoading(true);
      const effectiveCat = catId === '__all_expanded__' ? 'all' : catId;
      const offsetVal = limitSize === 1000 ? 0 : pageIndex * limitSize;
      try {
        const params = new URLSearchParams({
          q: qText.trim(),
          category: effectiveCat,
          limit: String(limitSize),
          offset: String(offsetVal),
        });
        const res = await apiRequest<BlueprintsApiResponse>(`/api/blueprints?${params.toString()}`);
        setData(res);
      } catch {
        const { total, items } = search1000Blueprints(qText.trim(), effectiveCat, limitSize, offsetVal);
        const categories = getOrderedBlueprintCategories().map((c) => ({
          id: c.id,
          title: c.title,
          badge: c.badge,
          icon: c.icon,
          count: c.niches.length,
        }));
        setData({
          total_catalog: 1000,
          total_matched: total,
          offset: offsetVal,
          limit: limitSize,
          categories,
          items,
        });
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchCatalog(query, category, page, pageSize);
    }, 160);
    return () => clearTimeout(timer);
  }, [query, category, page, pageSize, fetchCatalog]);

  const totalMatched = data?.total_matched ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));

  return (
    <div className="pomp-glass-card rounded-2xl p-4 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
          <div>
            <div className="text-xs font-bold text-white">
              کاتالوگ ۱,۰۰۰ ربات تخصصی آماده (هر ربات با موتور و هوش اختصاصی)
            </div>
            <div className="text-[11px] text-slate-400">
              {data ? (
                <span className="tabular-nums">
                  {data.total_catalog.toLocaleString('fa-IR')} ربات در {data.categories.length.toLocaleString('fa-IR')} حوزه تخصصی · نمایش فعلی:{' '}
                  {data.items.length.toLocaleString('fa-IR')} از {totalMatched.toLocaleString('fa-IR')}
                </span>
              ) : (
                'در حال بارگذاری کاتالوگ ۱,۰۰۰ ربات...'
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAllStacked((prev) => !prev);
              setPage(0);
              if (category === '__all_expanded__') setCategory('all');
            }}
            className={`pomp-glass-btn ${
              showAllStacked ? 'pomp-glass-btn-success' : 'pomp-glass-btn-purple'
            } px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>
              {showAllStacked
                ? 'بستن نمای یکجای ۱,۰۰۰ ربات'
                : 'باز کردن کاتالوگ کامل (نمایش همه ۱,۰۰۰ ربات زیر هم)'}
            </span>
          </button>
          {selectedBlueprintId && onClearBlueprint && (
            <button
              type="button"
              onClick={onClearBlueprint}
              className="pomp-glass-btn pomp-glass-btn-danger px-2.5 py-1.5 rounded-xl text-[11px] font-medium whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>لغو انتخاب ({selectedBlueprintTitle || selectedBlueprintId})</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-cyan-300 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="جستجو در ۱,۰۰۰ ربات (مثلاً کلودفلر، آموزش، ارز، سئو، پایتون...)"
            className="w-full pr-9 pl-3 py-2 rounded-xl bg-black/55 border border-violet-500/25 text-xs text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>
        <select
          value={showAllStacked && category === 'all' ? '__all_expanded__' : category}
          onChange={(e) => {
            const val = e.target.value;
            if (val === '__all_expanded__') {
              setCategory('all');
              setShowAllStacked(true);
            } else {
              setCategory(val);
            }
            setPage(0);
          }}
          className="w-full px-3 py-2 rounded-xl bg-black/55 border border-violet-500/25 text-xs text-white focus:border-cyan-400 focus:outline-none"
        >
          <option value="all">همه دسته‌بندی‌ها ({data?.total_catalog || 1000} ربات)</option>
          <option value="__all_expanded__">📚 باز کردن کاتالوگ (نمایش یکجا همه ۱,۰۰۰ ربات زیر هم)</option>
          {(data?.categories || []).map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.icon} {cat.title} ({cat.count})
            </option>
          ))}
        </select>
      </div>

      <div
        className={`grid ${
          showAllStacked
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 max-h-[560px]'
            : `grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'} max-h-[340px]`
        } gap-2.5 overflow-y-auto pr-1`}
      >
        {loading && !data ? (
          <div className="col-span-full py-8 text-center text-xs text-slate-300">
            در حال بارگذاری و جستجو در ۱,۰۰۰ ربات...
          </div>
        ) : data && data.items.length === 0 ? (
          <div className="col-span-full py-8 text-center text-xs text-slate-400">
            رباتی با این عبارت یافت نشد؛ عبارت دیگری امتحان کنید.
          </div>
        ) : (
          (data?.items || []).map((item, idx) => {
            const active = selectedBlueprintId === item.id;
            const colorClass = CATALOG_CARD_COLORS[idx % CATALOG_CARD_COLORS.length];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectBlueprint(item)}
                className={`pomp-glass-card ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/20 ring-1 ring-emerald-400/50 text-white'
                    : `${colorClass} text-slate-100 hover:-translate-y-0.5`
                } text-right p-3 rounded-xl cursor-pointer transition-all`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-bold leading-snug">
                    <span className="text-[10px] font-mono text-white/60 ml-1.5">#{item.index}</span>
                    {item.title}
                  </div>
                  {active && <Check className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />}
                </div>
                <div className="text-[11px] text-cyan-200/90 mt-1">{item.categoryTitle}</div>
                <div className="text-[11px] text-slate-300/85 mt-1 line-clamp-2 leading-snug">{item.desc}</div>
              </button>
            );
          })
        )}
      </div>

      {!showAllStacked && totalMatched > pageSize && (
        <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-slate-300">
          <span className="tabular-nums">
            صفحه {(page + 1).toLocaleString('fa-IR')} از {totalPages.toLocaleString('fa-IR')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="pomp-glass-btn pomp-glass-btn-orange px-3 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap"
            >
              <ChevronRight className="w-3.5 h-3.5" />
              <span>قبلی</span>
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="pomp-glass-btn pomp-glass-btn-cyan px-3 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap"
            >
              <span>بعدی</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
