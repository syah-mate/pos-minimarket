'use client';

import { useEffect } from 'react';

// Semua API membalas 401 kalau sesi habis; tangani di satu tempat, bukan di tiap halaman.
export default function SessionGuard() {
  useEffect(() => {
    const originalFetch = window.fetch;

    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      if (response.status === 401) {
        window.location.href = '/login?expired=1';
      }
      return response;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  return null;
}
