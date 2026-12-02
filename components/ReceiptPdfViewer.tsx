'use client';

import { useEffect, useMemo, useRef } from 'react';
import { buildReceiptPdf } from '@/lib/receiptPdf';
import type { ReceiptData } from '@/types/receipt';

interface Props {
  data: ReceiptData | null;
  loading?: boolean;
  error?: string;
  title?: string;
  onClose: () => void;
}

// Modal berisi PDF viewer bawaan browser/Electron untuk struk 80mm.
// Cetak, unduh, dan zoom memakai toolbar PDF viewer.
export default function ReceiptPdfViewer({ data, loading, error, title = 'Struk', onClose }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const pdf = useMemo(() => {
    if (!data) return null;
    try {
      return { blob: buildReceiptPdf(data).output('blob') as Blob, error: '' };
    } catch (e) {
      return { blob: null, error: (e as Error).message || 'Gagal membuat PDF struk.' };
    }
  }, [data]);

  // Blob URL dibuat & dicabut berpasangan di effect yang sama, lalu dipasang
  // langsung ke iframe (aman untuk mount ganda di StrictMode).
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || !pdf?.blob) return;
    const objectUrl = URL.createObjectURL(pdf.blob);
    iframe.src = objectUrl;
    return () => URL.revokeObjectURL(objectUrl);
  }, [pdf]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const message = error || pdf?.error;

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
          {loading ? (
            <p className="py-16 text-center text-sm text-gray-500">Memuat…</p>
          ) : message ? (
            <p className="py-16 text-center text-sm text-red-600">{message}</p>
          ) : pdf?.blob ? (
            <iframe ref={iframeRef} title={title} className="h-full w-full border-0" />
          ) : null}
        </div>

        <div className="flex justify-end border-t px-4 py-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-gray-300 px-4 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
