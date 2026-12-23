/**
 * Helper untuk endpoint list yang sudah dipaginasi.
 *
 * Endpoint list mengembalikan `{ data, total, page, totalPages }`. Sebagian besar
 * pemanggil cukup memakai halaman pertama, tapi ada pemanggil yang butuh data
 * lengkap supaya benar (mis. daftar piutang jatuh tempo milik satu pelanggan —
 * memotongnya di 50 baris akan menyembunyikan hutang yang belum lunas).
 */

export interface PagedResponse<T> {
  data: T[];
  total: number;
  page: number;
  totalPages: number;
}

/** Ambil halaman pertama saja. Aman untuk response lama yang masih berupa array. */
export function pickList<T>(json: unknown): T[] {
  if (Array.isArray(json)) return json as T[];
  const data = (json as PagedResponse<T> | null)?.data;
  return Array.isArray(data) ? data : [];
}

/**
 * Ambil seluruh halaman dari endpoint yang dipaginasi.
 * `url` boleh sudah mengandung query string; `page`/`limit` ditambahkan di sini.
 *
 * Halaman 1 menentukan `totalPages`; halaman sisanya diambil paralel sebanyak
 * `concurrency` request sekaligus (dulu satu per satu — untuk laporan sebulan
 * itu berarti puluhan round trip berurutan). Urutan hasil tetap urutan halaman.
 *
 * Data yang tidak lengkap lebih berbahaya daripada error: kalau jumlah halaman
 * melebihi `maxPages` atau salah satu halaman gagal, fungsi ini melempar error
 * alih-alih mengembalikan sebagian data (total laporan/piutang jadi salah).
 */
export async function fetchAllPages<T>(
  url: string,
  init?: RequestInit,
  limit = 100,
  maxPages = 50,
  concurrency = 4
): Promise<T[]> {
  const sep = url.includes('?') ? '&' : '?';
  const pageUrl = (p: number) => `${url}${sep}page=${p}&limit=${limit}`;

  const first = await fetch(pageUrl(1), init);
  if (!first.ok) throw new Error(`HTTP ${first.status}`);
  const json = (await first.json()) as PagedResponse<T> | T[];

  if (Array.isArray(json)) return json;

  const firstData = json.data ?? [];
  const totalPages = json.totalPages ?? 1;
  if (totalPages <= 1) return [...firstData];
  if (totalPages > maxPages) {
    throw new Error(
      `Data terlalu banyak (${json.total} baris, ${totalPages} halaman). Persempit rentang tanggal.`
    );
  }

  const pages: T[][] = new Array(totalPages);
  pages[0] = firstData;
  let nextPage = 2;

  const worker = async () => {
    while (nextPage <= totalPages) {
      const p = nextPage++;
      const res = await fetch(pageUrl(p), init);
      if (!res.ok) throw new Error(`HTTP ${res.status} (halaman ${p})`);
      const body = (await res.json()) as PagedResponse<T>;
      pages[p - 1] = body.data ?? [];
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, concurrency), totalPages - 1) }, worker)
  );

  return pages.flat();
}
