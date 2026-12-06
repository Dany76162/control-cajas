'use client';

import { useEffect, useState } from 'react';

// Botón "Instalar": aparece solo cuando el navegador permite instalar el sistema como app y todavía no está instalado.
export function BotonInstalar() {
  const [evento, setEvento] = useState<any>(null);
  useEffect(() => {
    const alOfrecer = (e: Event) => { e.preventDefault(); setEvento(e); };
    const alInstalar = () => setEvento(null);
    window.addEventListener('beforeinstallprompt', alOfrecer);
    window.addEventListener('appinstalled', alInstalar);
    return () => { window.removeEventListener('beforeinstallprompt', alOfrecer); window.removeEventListener('appinstalled', alInstalar); };
  }, []);
  if (!evento) return null;
  return <button type="button" className="btn sec chico" onClick={async () => { evento.prompt(); await evento.userChoice; setEvento(null); }}>Instalar app</button>;
}
