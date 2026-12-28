/**
 * ID unik per form baru, dikirim saat simpan supaya percobaan ulang (klik ganda,
 * koneksi putus) tidak membuat transaksi kedua.
 * Tidak memakai crypto.randomUUID karena hanya tersedia di HTTPS/localhost.
 */
export function buatIdemKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
