'use client';

import { useEffect, useRef, useState } from 'react';
import { setTokoInfoCache, type TokoInfo } from '@/lib/tokoInfo';

// Informasi toko yang dipakai sekarang. Tampil di header nota penjualan &
// pembelian (nama, alamat, telepon).

const EMPTY: TokoInfo = { nama: '', alamat: '', telepon: '' };

export default function TokoPage() {
  const [form, setForm] = useState<TokoInfo>(EMPTY);
  const [tersimpan, setTersimpan] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    fetch('/api/toko')
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.message || 'Gagal memuat data toko.');
        setForm({ nama: d.nama ?? '', alamat: d.alamat ?? '', telepon: d.telepon ?? '' });
        setTersimpan(!!d.tersimpan);
      })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  function set<K extends keyof TokoInfo>(field: K, value: TokoInfo[K]) {
    setForm(prev => ({ ...prev, [field]: value }));
    setSuccess('');
  }

  async function handleSave() {
    setError('');
    setSuccess('');
    if (!form.nama.trim()) { setError('Nama toko wajib diisi.'); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/toko', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || 'Gagal menyimpan data toko.');
      const saved: TokoInfo = { nama: d.nama, alamat: d.alamat, telepon: d.telepon };
      setForm(saved);
      setTersimpan(true);
      setTokoInfoCache(saved);
      setSuccess('Informasi toko berhasil disimpan.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const handleSaveRef = useRef(handleSave);
  useEffect(() => { handleSaveRef.current = handleSave; });

  // F8 → Simpan (sama seperti form lain)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'F8') { e.preventDefault(); handleSaveRef.current(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const inp = 'border border-gray-300 rounded px-2 py-1.5 text-sm w-full focus:outline-none focus:ring-1 focus:ring-blue-400 bg-white disabled:bg-gray-100';
  const lbl = 'block text-xs text-gray-600 mb-0.5';

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-2xl mx-auto bg-white rounded shadow border border-gray-300">
        <div className="bg-blue-100 border-b border-blue-300 px-4 py-2 rounded-t">
          <h1 className="font-semibold text-sm text-gray-700">Informasi Toko</h1>
          <p className="text-xs text-gray-500">Ditampilkan di bagian header nota penjualan dan pembelian.</p>
        </div>

        <form onSubmit={e => { e.preventDefault(); handleSave(); }} className="p-4 space-y-3">
          {loading ? (
            <p className="text-sm text-gray-400 py-6 text-center">Memuat...</p>
          ) : (
            <>
              {!tersimpan && (
                <p className="text-xs text-yellow-700 bg-yellow-50 border border-yellow-200 rounded px-2 py-1">
                  Informasi toko belum pernah disimpan. Data di bawah diambil dari pengaturan bawaan (.env).
                </p>
              )}
              <div>
                <label className={lbl}>Nama Toko</label>
                <input className={inp} value={form.nama} onChange={e => set('nama', e.target.value)}
                  required placeholder="Contoh: Toko Sumber Rejeki" disabled={saving} autoFocus />
              </div>
              <div>
                <label className={lbl}>Alamat</label>
                <textarea className={`${inp} resize-none`} rows={3} value={form.alamat}
                  onChange={e => set('alamat', e.target.value)} placeholder="Contoh: Jl. Merdeka No. 10, Bandung"
                  disabled={saving} />
              </div>
              <div>
                <label className={lbl}>Telepon</label>
                <input className={inp} value={form.telepon} onChange={e => set('telepon', e.target.value)}
                  placeholder="Contoh: 0812-3456-7890" disabled={saving} />
              </div>

              {/* Pratinjau header nota */}
              <div>
                <p className={lbl}>Pratinjau header nota</p>
                <div className="border border-dashed border-gray-300 rounded bg-gray-50 px-4 py-3 text-center font-mono text-xs text-gray-800 w-72 mx-auto">
                  <p className="font-bold text-sm">{form.nama || '(nama toko)'}</p>
                  {form.alamat && <p className="whitespace-pre-wrap">{form.alamat}</p>}
                  {form.telepon && <p>{form.telepon}</p>}
                  <p className="text-gray-400">- - - - - - - - - - - - - - - -</p>
                </div>
              </div>

              {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1">⚠ {error}</p>}
              {success && <p className="text-xs text-green-700 bg-green-50 border border-green-200 rounded px-2 py-1">✓ {success}</p>}
            </>
          )}

          <div className="flex justify-end pt-2 border-t border-gray-200">
            <button type="submit" disabled={saving || loading}
              className="bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-xs font-medium px-5 py-2 rounded shadow">
              {saving ? 'Menyimpan...' : 'Simpan [F8]'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
