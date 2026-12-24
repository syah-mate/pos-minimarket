'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { useInfiniteSearch } from '@/app/hooks/useInfiniteSearch';

interface InfiniteScrollProps {
  /** Hasil `useInfiniteSearch()`, diteruskan utuh. */
  source: Pick<
    ReturnType<typeof useInfiniteSearch>,
    'loadMore' | 'hasMore' | 'loading' | 'loadingMore' | 'generation' | 'scrollTopRef'
  >;
  /** Jarak dari dasar daftar saat halaman berikutnya mulai dimuat. */
  preloadMargin?: string;
  /** Tinggi container harus terbatas, mis. `flex-1` di dalam flex column. */
  className?: string;
  children: ReactNode;
}

/**
 * Container scroll yang memuat halaman berikutnya sebelum user sampai di dasar.
 *
 *   // Di luar komponen, atau pakai useCallback kalau bergantung pada props.
 *   const buildSupplierUrl = (query: string, page: number) =>
 *     `/api/supplier?q=${encodeURIComponent(query)}&page=${page}&limit=100`;
 *
 *   const suppliers = useInfiniteSearch<Supplier>(buildSupplierUrl);
 *
 *   <input onChange={(e) => suppliers.search(e.target.value)} />
 *   <InfiniteScroll source={suppliers} className="flex-1">
 *     <table className="w-full table-fixed">
 *       ...{suppliers.list.map((supplier) => <tr key={supplier._id}>...</tr>)}
 *     </table>
 *   </InfiniteScroll>
 *
 * - Setelah tambah data panggil `searchNow('')`, setelah edit/hapus `refresh()`.
 * - Endpoint mengembalikan `{ data, hasMore }` (pakai `pagedJson`), dan setiap
 *   baris punya `_id`.
 * - `table-fixed` + lebar kolom mencegah kolom bergeser saat baris baru masuk.
 */
export default function InfiniteScroll({
  source,
  preloadMargin = '1500px',
  className = '',
  children,
}: InfiniteScrollProps) {
  const { loadMore, hasMore, loading, loadingMore, generation, scrollTopRef } = source;
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const canLoadMore = hasMore && !loading && !loadingMore;

  // Observer dipasang ulang setiap selesai memuat, supaya halaman berikutnya
  // tetap dimuat kalau dasar daftar masih dekat.
  useEffect(() => {
    if (!canLoadMore || !bottomRef.current) return;

    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) loadMore(); },
      { root: containerRef.current, rootMargin: preloadMargin }
    );
    observer.observe(bottomRef.current);
    return () => observer.disconnect();
  }, [canLoadMore, loadMore, preloadMargin]);

  // Saat tampil lagi: kembali ke posisi terakhir. Saat pencarian baru: ke atas,
  // karena hook sudah mereset scrollTopRef ke 0.
  useLayoutEffect(() => {
    if (containerRef.current) containerRef.current.scrollTop = scrollTopRef.current;
  }, [scrollTopRef, generation]);

  return (
    <div
      ref={containerRef}
      onScroll={(e) => { scrollTopRef.current = e.currentTarget.scrollTop; }}
      className={`overflow-auto ${className}`}
    >
      {children}
      {hasMore && <div ref={bottomRef} aria-hidden className="h-px" />}
    </div>
  );
}
