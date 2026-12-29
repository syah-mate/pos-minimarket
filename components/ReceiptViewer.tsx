'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildReceiptHtml, receiptTitle } from '@/lib/receiptHtml';
import { buildReceiptPdf } from '@/lib/receiptPdf';
import { getTokoInfo, type TokoInfo } from '@/lib/tokoInfo';
import type { ReceiptData } from '@/types/receipt';

interface Props {
  data: ReceiptData | null;
  loading?: boolean;
  error?: string;
  title?: string;
  onClose: () => void;
}

// Modal pratinjau struk 80mm. Cetak memakai HTML di dalam iframe (sama persis
// dengan yang tampil); PDF hanya untuk diunduh.
export default function ReceiptViewer({ data, loading, error, title = 'Struk', onClose }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Header nota dari Master → Toko. undefined = masih dimuat; null = gagal
  // (nota tetap dibuat dengan nilai .env).
  const [toko, setToko] = useState<TokoInfo | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    getTokoInfo().then(t => { if (alive) setToko(t); });
    return () => { alive = false; };
  }, []);

  const receipt = useMemo<ReceiptData | null>(() => {
    if (!data || toko === undefined) return null;
    return toko
      ? { ...data, store: { name: toko.nama, address: toko.alamat, phone: toko.telepon, ...(data.store || {}) } }
      : data;
  }, [data, toko]);

  const html = useMemo(() => (receipt ? buildReceiptHtml(receipt) : ''), [receipt]);

  // Hanya isi iframe (struk) yang dicetak, bukan halaman aplikasi.
  const handlePrint = useCallback(() => {
    iframeRef.current?.contentWindow?.print();
  }, []);

  function handleDownload() {
    if (receipt) buildReceiptPdf(receipt).save(`${receiptTitle(receipt).replace(/[\\/:*?"<>|]/g, '-')}.pdf`);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      // Ctrl+P bawaan akan mencetak halaman aplikasi; arahkan ke struk.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrint();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, handlePrint]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="flex h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg bg-white shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-4 py-2">
          <h3 className="text-base font-semibold text-gray-800">{title}</h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Tutup">✕</button>
        </div>

        <div className="flex-1 bg-gray-100">
          {loading || (data && toko === undefined) ? (
            <p className="py-16 text-center text-sm text-gray-500">Memuat…</p>
          ) : error ? (
            <p className="py-16 text-center text-sm text-red-600">{error}</p>
          ) : html ? (
            <iframe ref={iframeRef} srcDoc={html} title={title} className="h-full w-full border-0" />
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t px-4 py-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-gray-300 px-4 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!html || !!error}
            className="rounded border border-gray-300 px-4 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Unduh PDF
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!html || !!error}
            className="rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Cetak
          </button>
        </div>
      </div>
    </div>
  );
}
