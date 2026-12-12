'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BotonInstalar } from './BotonInstalar';

const ICONOS: Record<string, string> = {
  panel: 'M3 3h8v8H3zM13 3h8v5h-8zM13 11h8v10h-8zM3 14h8v7H3z',
  presentismo: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a7 7 0 0 1 11-5.7M15 18l2.5 2.5L22 15',
  boletas: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4',
  licencias: 'M4 5h16v16H4zM4 10h16M8 2v5M16 2v5',
  transferencias: 'M3 7h17M16 3l4 4-4 4M21 17H4M8 13l-4 4 4 4',
  contador: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  admin: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4',
};
const ENLACES = [
  ['/central', 'Panel', 'panel'], ['/central/presentismo', 'Presentismo', 'presentismo'], ['/central/boletas', 'Boletas', 'boletas'],
  ['/central/transferencias', 'Transferencias', 'transferencias'],
  ['/central/licencias', 'Licencias y feriados', 'licencias'], ['/central/informe', 'Contador', 'contador'], ['/central/admin', 'Administración', 'admin'],
] as const;

// Menú de la central: barra lateral fija en pantallas grandes; en el celular se abre con el botón de las tres rayas.
export function Menu({ marca, logo, nombre, salir }: { marca: string; logo: string | null; nombre: string; salir: () => Promise<void> }) {
  const ruta = usePathname();
  const [abierto, setAbierto] = useState(false);
  useEffect(() => { setAbierto(false); }, [ruta]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const activo = (h: string) => (h === '/central' ? ruta === '/central' || ruta.startsWith('/central/turno') : ruta.startsWith(h));
  // eslint-disable-next-line @next/next/no-img-element
  const sello = <>{logo && <img src={logo} alt="" width={32} height={32} className="logo" />}<span>{marca}</span></>;
  return (
    <>
      <header className="barra">
        <button type="button" className="hamb" aria-label="Abrir el menú" aria-expanded={abierto} aria-controls="menu-lateral" onClick={() => setAbierto(true)}>
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <Link href="/central" className="marca">{sello}</Link>
      </header>
      {abierto && <div className="velo" onClick={() => setAbierto(false)} />}
      <aside id="menu-lateral" className={`lateral${abierto ? ' abierto' : ''}`}>
        <div className="lateral-cab">
          <Link href="/central" className="marca">{sello}</Link>
          <button type="button" className="cerrar" aria-label="Cerrar el menú" onClick={() => setAbierto(false)}>✕</button>
        </div>
        <nav aria-label="Secciones">
          {ENLACES.map(([h, t, i]) => (
            <Link key={h} href={h} className={activo(h) ? 'activo' : ''} aria-current={activo(h) ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONOS[i]} /></svg>
              {t}
            </Link>
          ))}
        </nav>
        <div className="lateral-pie">
          <BotonInstalar />
          <span className="quien-soy">{nombre}</span>
          <form action={salir}><button className="btn sec chico">Salir</button></form>
        </div>
      </aside>
    </>
  );
}
