'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Vuelve a pedir los datos cada tantos segundos mientras la pestaña está a la vista.
export function Actualizar({ segundos }: { segundos: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, segundos * 1000);
    return () => clearInterval(id);
  }, [router, segundos]);
  return null;
}
