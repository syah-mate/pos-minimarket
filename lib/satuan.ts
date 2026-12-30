// Satuan bertingkat untuk barang (mis. PCS → PAK isi 10 → DOS isi 40).
//
// Aturan:
//   - satuan pertama = satuan terkecil, isi WAJIB 1 (stok disimpan dalam satuan ini)
//   - satuan lain isi > 1, dihitung dalam satuan terkecil
//   - nama satuan tidak boleh dobel
//
// Field lama `satuanJual` (terkecil), `satuanBeli` (terbesar) dan `isi` (isi
// satuan terbesar) tetap diisi otomatis dari daftar ini, supaya halaman yang
// belum mengenal `satuanList` (return, koreksi stok, laporan) tetap jalan.

export interface SatuanItem {
  satuan: string;
  isi: number;
  /** Harga jual untuk 1 satuan ini. 0 / kosong = lihat hargaJualSatuan(). */
  hargaJualToko?: number;
  hargaJualCabang?: number;
}

/** Field harga per satuan; toko dan cabang berdiri sendiri-sendiri. */
export type FieldHargaSatuan = "hargaJualToko" | "hargaJualCabang";

interface LegacySatuan {
  satuanList?: SatuanItem[] | null;
  satuanJual?: string;
  satuanBeli?: string;
  isi?: number;
}

/** Daftar satuan dari field lama (barang yang belum pernah disimpan ulang). */
function fromLegacy(b: LegacySatuan): SatuanItem[] {
  const kecil = (b.satuanJual || "PCS").trim().toUpperCase();
  const list: SatuanItem[] = [{ satuan: kecil, isi: 1 }];
  const besar = (b.satuanBeli || "").trim().toUpperCase();
  const isi = Number(b.isi) || 1;
  if (besar && besar !== kecil && isi > 1) list.push({ satuan: besar, isi });
  return list;
}

/**
 * Daftar satuan sebuah barang, urut dari terkecil. Selalu berisi minimal satu
 * satuan dengan isi 1. Barang lama tanpa `satuanList` diturunkan dari field lama.
 */
export function getSatuanList(b: LegacySatuan): SatuanItem[] {
  if (b.satuanList && b.satuanList.length > 0) {
    return [...b.satuanList]
      .map((s) => ({
        satuan: String(s.satuan || "").trim().toUpperCase(),
        isi: Number(s.isi) || 1,
        hargaJualToko: Number(s.hargaJualToko) || 0,
        hargaJualCabang: Number(s.hargaJualCabang) || 0,
      }))
      .sort((a, z) => a.isi - z.isi);
  }
  return fromLegacy(b);
}

/**
 * Harga jual 1 satuan `sat`, dari `field` (harga toko atau cabang):
 *   1. harga yang diisi khusus untuk satuan itu;
 *   2. bila kosong: harga satuan terkecil × isi, di mana harga satuan terkecil
 *      = harga khususnya, atau `hargaDefault` (harga jual toko/cabang) bila kosong.
 */
export function hargaJualSatuan(
  b: LegacySatuan, sat: SatuanItem, field: FieldHargaSatuan, hargaDefault: number
): number {
  const list = getSatuanList(b);
  const khusus = list.find((s) => s.satuan === sat.satuan)?.[field];
  if (khusus) return khusus;
  return (list[0][field] || hargaDefault) * sat.isi;
}

/**
 * Validasi daftar satuan dari form. Mengembalikan pesan error (Bahasa
 * Indonesia) atau null bila valid. Urutan input tidak harus urut isi.
 */
export function validateSatuanList(list: SatuanItem[]): string | null {
  if (!Array.isArray(list) || list.length === 0) return "Minimal harus ada 1 satuan.";
  const names = new Set<string>();
  let isiSatu = 0;
  for (const s of list) {
    const nama = String(s.satuan || "").trim().toUpperCase();
    const isi = Number(s.isi);
    if (!nama) return "Nama satuan wajib diisi.";
    if (names.has(nama)) return `Satuan ${nama} dobel.`;
    names.add(nama);
    if (!Number.isFinite(isi) || isi < 1) return `Isi satuan ${nama} minimal 1.`;
    if (isi === 1) isiSatu++;
    for (const h of [s.hargaJualToko, s.hargaJualCabang]) {
      const harga = Number(h ?? 0);
      if (!Number.isFinite(harga) || harga < 0) return `Harga jual satuan ${nama} tidak valid.`;
    }
  }
  if (isiSatu === 0) return "Satuan terkecil harus ber-isi 1.";
  if (isiSatu > 1) return "Hanya satuan terkecil yang boleh ber-isi 1; satuan lain harus lebih dari 1.";
  return null;
}

/** Field lama yang disinkronkan dari daftar satuan (daftar sudah valid). */
export function legacyFromList(list: SatuanItem[]) {
  const sorted = getSatuanList({ satuanList: list });
  const besar = sorted[sorted.length - 1];
  return {
    satuanList: sorted,
    satuanJual: sorted[0].satuan,
    satuanBeli: besar.satuan,
    isi: besar.isi,
  };
}

/**
 * Untuk import Excel (format hanya punya 2 satuan): bangun daftar dari kolom
 * lama, tapi pertahankan satuan tengah yang sudah ada di barang agar import
 * ulang tidak menghapus satuan ke-3 dst. Harga jual per satuan juga dipertahankan
 * selama nama dan isi satuannya tidak berubah.
 */
export function mergeLegacyIntoList(existing: SatuanItem[] | undefined, legacy: LegacySatuan): SatuanItem[] {
  const base = fromLegacy(legacy).map((s) => {
    const lama = getSatuanList({ satuanList: existing }).find((x) => x.satuan === s.satuan && x.isi === s.isi);
    return { ...s, hargaJualToko: lama?.hargaJualToko || 0, hargaJualCabang: lama?.hargaJualCabang || 0 };
  });
  const maxIsi = base[base.length - 1].isi;
  const names = new Set(base.map((s) => s.satuan));
  for (const s of existing || []) {
    const nama = String(s.satuan || "").trim().toUpperCase();
    const isi = Number(s.isi) || 1;
    if (isi > 1 && isi < maxIsi && !names.has(nama)) {
      base.push({
        satuan: nama,
        isi,
        hargaJualToko: Number(s.hargaJualToko) || 0,
        hargaJualCabang: Number(s.hargaJualCabang) || 0,
      });
      names.add(nama);
    }
  }
  return base.sort((a, z) => a.isi - z.isi);
}

/**
 * Dipakai API tambah/edit barang: bila body membawa `satuanList`, validasi lalu
 * isi field lama darinya. Bila hanya membawa field lama, turunkan daftarnya.
 * Body yang tidak menyentuh satuan sama sekali dikembalikan apa adanya.
 */
export function applySatuanToBody<T extends Record<string, unknown>>(
  body: T
): { ok: true; body: T } | { ok: false; error: string } {
  if (Array.isArray(body.satuanList)) {
    const list = body.satuanList as SatuanItem[];
    const error = validateSatuanList(list);
    if (error) return { ok: false, error };
    return { ok: true, body: { ...body, ...legacyFromList(list) } };
  }
  if ("satuanJual" in body || "satuanBeli" in body || "isi" in body) {
    const list = fromLegacy(body as LegacySatuan);
    return { ok: true, body: { ...body, ...legacyFromList(list) } };
  }
  return { ok: true, body };
}

/**
 * Jumlah dalam satuan terkecil untuk mutasi stok: `qty * isi`. Item transaksi
 * lama (sebelum ada field `isi`) dianggap isi 1 — perilakunya sama seperti dulu.
 */
export function stokQty(item: { qty?: number; isi?: number }): number {
  return (Number(item.qty) || 0) * (Number(item.isi) || 1);
}
