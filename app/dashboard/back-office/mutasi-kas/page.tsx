'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { pickList } from '@/lib/apiList';
import { useDebouncedCallback } from '@/app/hooks/useDebouncedCallback';

// ─── Types ────────────────────────────────────────────────────────────────────

interface KasOption {
  _id: string;
  kode: string;
  nama: string;
  saldo: number;
}

interface MutasiDoc {
  _id: string;
  refNo: string;
  tanggal: string;
  kasDariId: string;
  kasDariNama: string;
  kasKeId: string;
  kasKeNama: string;
  keterangan: string;
  jumlah: number;
  operator: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fmt = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n || 0);

function todayStr() {
  const d = new Date();
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function toDateInput(d: string) {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return todayStr();
  const p = (v: number) => String(v).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

function fmtDate(d: string) {
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

const LIST_COLS = ['TANGGAL', 'KODE', 'DEBET', 'KREDIT', 'KETERANGAN', 'JUMLAH', 'OPERATOR'];

// ─── Modal input ──────────────────────────────────────────────────────────────

interface FormState {
  refNo: string;
  tanggal: string;
  kasDariId: string;
  kasKeId: string;
  keterangan: string;
  jumlah: number;
}

function MutasiModal({ editId, initial, kasList, onSaved, onClose }: {
  editId: string | null;
  initial: FormState;
  kasList: KasOption[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<FormState>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => { firstRef.current?.focus(); }, []);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  // Saldo yang ditampilkan saat edit sudah termasuk efek mutasi ini; tambahkan
  // kembali supaya angka "tersedia" sesuai yang akan dicek server.
  const kasDari = kasList.find((k) => k._id === form.kasDariId);
  const saldoTersedia = kasDari
    ? kasDari.saldo + (editId && initial.kasDariId === kasDari._id ? initial.jumlah : 0)
      - (editId && initial.kasKeId === kasDari._id ? initial.jumlah : 0)
    : 0;

  async function simpan() {
    setError('');
    if (!form.kasDariId) return setError('Pilih kas asal (Kredit).');
    if (!form.kasKeId) return setError('Pilih kas tujuan (Debet).');
    if (form.kasDariId === form.kasKeId) return setError('Kas asal dan kas tujuan tidak boleh sama.');
    if (!(form.jumlah > 0)) return setError('Jumlah harus lebih dari 0.');

    setSaving(true);
    try {
      const res = await fetch(editId ? `/api/mutasi-kas/${editId}` : '/api/mutasi-kas', {
        method: editId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tanggal: form.tanggal,
          kasDariId: form.kasDariId,
          kasKeId: form.kasKeId,
          keterangan: form.keterangan,
          jumlah: form.jumlah,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || 'Gagal menyimpan.');
      onSaved();
    } catch (e) {
      setError((e as Error).message || 'Gagal menyimpan.');
    } finally {
      setSaving(false);
    }
  }

  const inputCls = 'border border-gray-400 rounded-sm px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400';
  const labelCls = 'text-sm text-gray-700 w-32 shrink-0';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onKeyDown={(e) => { if (e.key === 'Escape' && !saving) onClose(); }}
    >
      <div className="bg-gray-100 rounded-lg shadow-2xl w-full max-w-2xl border border-gray-300">
        <div className="flex justify-between items-center px-3 py-2 bg-white rounded-t-lg border-b">
          <span className="text-sm text-gray-800">Input Data Mutasi Kas</span>
          <button onClick={onClose} disabled={saving} aria-label="Tutup" className="text-gray-600 hover:text-black disabled:opacity-50">✕</button>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); simpan(); }}
          className="p-3"
        >
          <fieldset className="border border-gray-400 rounded-sm px-4 pb-4 pt-1">
            <legend className="text-sm font-bold px-1">Identitas Mutasi Kas</legend>
            <div className="space-y-2.5 mt-1">
              <div className="flex items-center gap-3">
                <span className={labelCls}>Kode</span>
                <input value={form.refNo} readOnly className={`${inputCls} w-44 bg-gray-50`} title="Dibuat otomatis saat disimpan" />
              </div>
              <div className="flex items-center gap-3">
                <span className={labelCls}>Tanggal</span>
                <input ref={firstRef} type="date" value={form.tanggal} onChange={(e) => set('tanggal', e.target.value)} className={`${inputCls} w-44`} required />
              </div>
              <div className="flex items-center gap-3">
                <span className={labelCls}>Kredit (Dari ...)</span>
                <select value={form.kasDariId} onChange={(e) => set('kasDariId', e.target.value)} className={`${inputCls} w-64`}>
                  <option value="">-- Pilih kas asal --</option>
                  {kasList.map((k) => (
                    <option key={k._id} value={k._id}>{k.kode} — {k.nama}</option>
                  ))}
                </select>
                {kasDari && (
                  <span className={`text-xs ${saldoTersedia < form.jumlah ? 'text-red-600 font-semibold' : 'text-gray-500'}`}>
                    Saldo: {fmt(saldoTersedia)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className={labelCls}>Debet (Ke ...)</span>
                <select value={form.kasKeId} onChange={(e) => set('kasKeId', e.target.value)} className={`${inputCls} w-64`}>
                  <option value="">-- Pilih kas tujuan --</option>
                  {kasList.filter((k) => k._id !== form.kasDariId).map((k) => (
                    <option key={k._id} value={k._id}>{k.kode} — {k.nama}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-3">
                <span className={labelCls}>Keterangan</span>
                <input value={form.keterangan} onChange={(e) => set('keterangan', e.target.value)} className={`${inputCls} flex-1`} maxLength={200} />
              </div>
              <div className="flex items-center gap-3">
                <span className={labelCls}>Jumlah</span>
                <input
                  inputMode="numeric"
                  value={form.jumlah ? fmt(form.jumlah) : ''}
                  placeholder="0"
                  onChange={(e) => {
                    const digit = e.target.value.replace(/\D/g, '').slice(0, 13);
                    set('jumlah', digit ? Number(digit) : 0);
                  }}
                  className={`${inputCls} w-44 text-right`}
                />
              </div>
            </div>
          </fieldset>

          {error && (
            <p className="mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">{error}</p>
          )}

          <div className="mt-3 border border-gray-300 rounded-sm bg-gray-50 px-4 py-2 flex justify-between">
            <button type="submit" disabled={saving}
              className="ml-36 px-6 py-1 text-sm border border-gray-500 bg-white hover:bg-gray-100 rounded-sm disabled:opacity-50">
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
            <button type="button" onClick={onClose} disabled={saving}
              className="px-6 py-1 text-sm border border-gray-500 bg-white hover:bg-gray-100 rounded-sm disabled:opacity-50">
              Keluar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function MutasiKasPage() {
  const [list, setList] = useState<MutasiDoc[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [kasList, setKasList] = useState<KasOption[]>([]);
  const [modal, setModal] = useState<{ editId: string | null; initial: FormState } | null>(null);
  const [error, setError] = useState('');

  // State hanya diubah setelah await, jadi aman dipanggil dari effect.
  const loadList = useCallback(async (q = '') => {
    try {
      const res = await fetch(`/api/mutasi-kas?q=${encodeURIComponent(q)}&limit=100`);
      setList(pickList<MutasiDoc>(await res.json()));
    } finally {
      setLoadingList(false);
    }
  }, []);
  const fetchList = useCallback((q = '') => {
    setLoadingList(true);
    return loadList(q);
  }, [loadList]);
  const debouncedFetchList = useDebouncedCallback(fetchList);

  const fetchKas = useCallback(async () => {
    const res = await fetch('/api/kas');
    const data = pickList<KasOption>(await res.json());
    setKasList(data);
  }, []);

  useEffect(() => {
    loadList();
    fetch('/api/kas')
      .then((r) => r.json())
      .then((j) => setKasList(pickList<KasOption>(j)));
  }, [loadList]);

  async function openNew() {
    setError('');
    await fetchKas(); // saldo terbaru untuk info di form
    const today = todayStr();
    const res = await fetch(`/api/mutasi-kas?action=next-ref&date=${today}`);
    const { refNo } = await res.json();
    setModal({
      editId: null,
      initial: { refNo, tanggal: today, kasDariId: '', kasKeId: '', keterangan: '', jumlah: 0 },
    });
  }

  async function openEdit(id: string) {
    setError('');
    await fetchKas();
    const res = await fetch(`/api/mutasi-kas/${id}`);
    const doc = await res.json();
    if (!res.ok) { setError(doc.error || 'Gagal memuat data.'); return; }
    setModal({
      editId: id,
      initial: {
        refNo: doc.refNo,
        tanggal: toDateInput(doc.tanggal),
        kasDariId: doc.kasDariId,
        kasKeId: doc.kasKeId,
        keterangan: doc.keterangan || '',
        jumlah: doc.jumlah || 0,
      },
    });
  }

  async function handleHapus() {
    if (!selectedId) return;
    const doc = list.find((d) => d._id === selectedId);
    if (!confirm(`Hapus mutasi kas ${doc?.refNo ?? ''}? Saldo kas akan dikembalikan.`)) return;
    setError('');
    const res = await fetch(`/api/mutasi-kas/${selectedId}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Gagal menghapus.');
      return;
    }
    setSelectedId(null);
    fetchList(searchQ);
  }

  return (
    <>
      <div className="flex flex-col" style={{ height: 'calc(100vh - 185px)' }}>
        {/* Search */}
        <div className="bg-blue-50 border border-blue-200 px-3 py-1.5 flex items-center gap-2 shrink-0">
          <span className="text-xs text-gray-600">Cari:</span>
          <input value={searchQ}
            onChange={(e) => { setSearchQ(e.target.value); debouncedFetchList(e.target.value); }}
            placeholder="Kode / kas / keterangan / operator..."
            className="border rounded px-2 py-0.5 text-xs flex-1 max-w-xs" />
          {error && <span className="text-xs text-red-600 ml-2">{error}</span>}
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto border border-gray-300 bg-white">
          <table className="w-full border-collapse text-xs min-w-max">
            <thead className="sticky top-0">
              <tr className="bg-blue-400 text-white">
                {LIST_COLS.map((c) => (
                  <th key={c} className={`px-2 py-1.5 border border-blue-300 whitespace-nowrap font-semibold ${c === 'JUMLAH' ? 'text-right' : 'text-left'}`}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loadingList && <tr><td colSpan={LIST_COLS.length} className="text-center py-10 text-gray-400">Memuat...</td></tr>}
              {!loadingList && list.map((t, i) => (
                <tr key={t._id}
                  onClick={() => setSelectedId(t._id === selectedId ? null : t._id)}
                  onDoubleClick={() => openEdit(t._id)}
                  className={`cursor-pointer border-b border-gray-100 hover:bg-blue-50 ${selectedId === t._id ? 'bg-blue-200' : i % 2 === 0 ? 'bg-white' : 'bg-blue-50/40'}`}>
                  <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap">{fmtDate(t.tanggal)}</td>
                  <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap font-semibold">{t.refNo}</td>
                  <td className="px-2 py-1 border-r border-gray-200">{t.kasKeNama}</td>
                  <td className="px-2 py-1 border-r border-gray-200">{t.kasDariNama}</td>
                  <td className="px-2 py-1 border-r border-gray-200">{t.keterangan}</td>
                  <td className="px-2 py-1 border-r border-gray-200 text-right">{fmt(t.jumlah)}</td>
                  <td className="px-2 py-1 border-r border-gray-200">{t.operator}</td>
                </tr>
              ))}
              {!loadingList && list.length === 0 && (
                <tr><td colSpan={LIST_COLS.length} className="text-center py-16 text-gray-400 italic">&lt;Belum ada mutasi kas&gt;</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom buttons */}
        <div className="bg-blue-100 border-t-2 border-red-500 px-3 py-1.5 flex items-center shrink-0">
          <div className="flex gap-1">
            <button onClick={openNew}
              className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400">
              Tambah
            </button>
            <button onClick={() => selectedId && openEdit(selectedId)} disabled={!selectedId}
              className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40">
              Edit
            </button>
            <button onClick={handleHapus} disabled={!selectedId}
              className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40">
              Hapus
            </button>
          </div>
        </div>
      </div>

      {modal && (
        <MutasiModal
          key={modal.editId ?? 'baru'}
          editId={modal.editId}
          initial={modal.initial}
          kasList={kasList}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            setSelectedId(null);
            fetchList(searchQ);
            fetchKas();
          }}
        />
      )}
    </>
  );
}
