// Info toko untuk header nota, diambil dari /api/toko dan di-cache di sisi
// klien supaya membuka nota tidak selalu menunggu request.

export interface TokoInfo {
  nama: string;
  alamat: string;
  telepon: string;
}

let cache: Promise<TokoInfo | null> | null = null;

export function getTokoInfo(): Promise<TokoInfo | null> {
  if (!cache) {
    cache = fetch('/api/toko')
      .then(r => (r.ok ? r.json() : null))
      .then(d => (d ? { nama: d.nama ?? '', alamat: d.alamat ?? '', telepon: d.telepon ?? '' } : null))
      .catch(() => null);
    // Jangan simpan kegagalan; coba lagi di nota berikutnya.
    cache.then(v => { if (!v) cache = null; });
  }
  return cache;
}

/** Panggil setelah info toko diubah agar nota berikutnya memakai data baru. */
export function setTokoInfoCache(info: TokoInfo) {
  cache = Promise.resolve(info);
}
