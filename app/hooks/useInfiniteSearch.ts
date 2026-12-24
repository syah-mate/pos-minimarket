'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Data untuk daftar panjang yang dicari di server dan dimuat per halaman.
 * Pasangkan dengan `<InfiniteScroll>`; contoh lengkap ada di komponen itu.
 *
 * Halaman pertama dimuat otomatis dengan `initialQuery`, dan dimuat ulang kalau
 * `buildUrl` berubah. Karena itu `buildUrl` harus stabil: definisikan di luar
 * komponen, atau bungkus dengan `useCallback`.
 */

const SEARCH_DELAY_MS = 250;
const RETRY_DELAY_MS = 2000;

interface PageResponse<T> {
  data: T[];
  hasMore: boolean;
  /** Khusus /api/barang: halaman berikutnya harus memakai pencarian menyeluruh. */
  deep?: boolean;
}

// Data baru dari user lain menggeser isi halaman, sehingga baris yang sudah
// tampil bisa terkirim lagi di halaman berikutnya.
function appendUnique<T extends { _id: string }>(list: T[], rows: T[]): T[] {
  const existingIds = new Set(list.map((row) => row._id));
  return [...list, ...rows.filter((row) => !existingIds.has(row._id))];
}

export function useInfiniteSearch<T extends { _id: string }>(
  buildUrl: (query: string, page: number, deep: boolean) => string,
  initialQuery = ''
) {
  const [list, setList] = useState<T[]>([]);
  // Mulai dari true supaya pesan "tidak ada data" tidak berkedip sebelum load awal.
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [generation, setGeneration] = useState(0);

  const queryRef = useRef('');
  const pageRef = useRef(1);
  const deepRef = useRef(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Request yang sedang berjalan; null berarti tidak ada.
  const activeRequestRef = useRef<AbortController | null>(null);
  // Disimpan di sini supaya tidak hilang saat <InfiniteScroll> di-unmount.
  const scrollTopRef = useRef(0);

  /** Batalkan request sebelumnya, supaya respons lama tidak menimpa yang baru. */
  const startRequest = useCallback(() => {
    activeRequestRef.current?.abort();
    const request = new AbortController();
    activeRequestRef.current = request;
    return request;
  }, []);

  const finishRequest = useCallback((request: AbortController) => {
    // Status loading sekarang milik request penggantinya.
    if (activeRequestRef.current !== request) return;

    activeRequestRef.current = null;
    setLoading(false);
    setLoadingMore(false);
  }, []);

  const fetchPage = useCallback(
    async (page: number, signal: AbortSignal) => {
      const res = await fetch(buildUrl(queryRef.current, page, deepRef.current), { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const response: PageResponse<T> = await res.json();
      if (response.deep) deepRef.current = true;
      return response;
    },
    [buildUrl]
  );

  const cancelScheduledSearch = useCallback(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = null;
  }, []);

  /** Cari sekarang juga: scan barcode, atau kembali ke awal setelah tambah data. */
  const searchNow = useCallback(
    async (query: string) => {
      cancelScheduledSearch();
      const request = startRequest();
      queryRef.current = query;
      pageRef.current = 1;
      deepRef.current = false;
      setLoading(true);

      let firstPage: PageResponse<T> = { data: [], hasMore: false };
      try {
        firstPage = await fetchPage(1, request.signal);
      } catch (error) {
        if (request.signal.aborted) return;
        console.error(error);
      }

      scrollTopRef.current = 0;
      setList(firstPage.data);
      setHasMore(firstPage.hasMore);
      setGeneration((current) => current + 1);
      finishRequest(request);
    },
    [cancelScheduledSearch, startRequest, fetchPage, finishRequest]
  );

  /** Cari setelah user berhenti mengetik. Untuk `onChange` input. */
  const search = useCallback(
    (query: string) => {
      cancelScheduledSearch();
      searchTimerRef.current = setTimeout(() => searchNow(query), SEARCH_DELAY_MS);
    },
    [cancelScheduledSearch, searchNow]
  );

  /**
   * Jalankan pencarian yang masih menunggu user berhenti mengetik. Mengembalikan
   * `true` kalau ada, supaya Enter tidak memilih baris dari hasil yang sudah basi.
   */
  const flushPending = useCallback(
    (query: string) => {
      if (!searchTimerRef.current) return false;
      searchNow(query);
      return true;
    },
    [searchNow]
  );

  /** Muat halaman berikutnya. Dipanggil otomatis oleh `<InfiniteScroll>`. */
  const loadMore = useCallback(async () => {
    const isBusy = activeRequestRef.current !== null || searchTimerRef.current !== null;
    if (!hasMore || isBusy) return;

    const request = startRequest();
    const nextPage = pageRef.current + 1;
    setLoadingMore(true);

    try {
      const { data, hasMore: hasNextPage } = await fetchPage(nextPage, request.signal);
      pageRef.current = nextPage;
      setList((current) => appendUnique(current, data));
      setHasMore(hasNextPage);
    } catch (error) {
      if (request.signal.aborted) return;
      console.error(error);
      // <InfiniteScroll> langsung mencoba lagi begitu request selesai. Beri jeda
      // supaya server tidak dibanjiri request saat koneksi putus.
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
    finishRequest(request);
  }, [hasMore, startRequest, fetchPage, finishRequest]);

  /**
   * Muat ulang semua halaman yang sudah tampil tanpa memindahkan posisi scroll.
   * Untuk setelah edit/hapus.
   */
  const refresh = useCallback(async () => {
    const request = startRequest();
    setLoading(true);

    try {
      const pageNumbers = Array.from({ length: pageRef.current }, (_, index) => index + 1);
      const pages = await Promise.all(pageNumbers.map((page) => fetchPage(page, request.signal)));

      let refreshedList: T[] = [];
      for (const page of pages) {
        refreshedList = appendUnique(refreshedList, page.data);
      }
      setList(refreshedList);
      setHasMore(pages[pages.length - 1].hasMore);
    } catch (error) {
      if (request.signal.aborted) return;
      console.error(error);
    }
    finishRequest(request);
  }, [startRequest, fetchPage, finishRequest]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load awal memang mengaktifkan status loading
    searchNow(initialQuery);
  }, [searchNow, initialQuery]);

  useEffect(
    () => () => {
      cancelScheduledSearch();
      activeRequestRef.current?.abort();
    },
    [cancelScheduledSearch]
  );

  return {
    list,
    /** Pencarian baru atau refresh sedang berjalan. */
    loading,
    /** Halaman berikutnya sedang dimuat. */
    loadingMore,
    hasMore,
    /** Naik setiap pencarian baru, tidak saat halaman ditambahkan. Untuk mereset baris terpilih. */
    generation,
    search,
    searchNow,
    flushPending,
    loadMore,
    refresh,
    scrollTopRef,
  };
}
