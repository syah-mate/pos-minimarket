'use client';

import { useEffect, useState } from 'react';

/**
 * Opsi dropdown kategori barang untuk halaman laporan. Satu request ringan ke
 * /api/barang/kategori (distinct), bukan mengunduh seluruh master barang.
 */
export function useKategoriBarang() {
  const [opsiKategori, setOpsiKategori] = useState<string[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const res = await fetch('/api/barang/kategori');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { data?: string[] };
        if (!batal) setOpsiKategori(json.data ?? []);
      } catch (err: unknown) {
        if (!batal) setError(err instanceof Error ? err.message : 'Gagal memuat kategori');
      } finally {
        if (!batal) setMemuat(false);
      }
    })();
    return () => { batal = true; };
  }, []);

  return { opsiKategori, memuat, error };
}
