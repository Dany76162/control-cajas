import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';
import { getSesion } from '@/lib/auth';
import { salir } from './acciones';
import { getMarca, NOMBRE_APP } from '@/lib/marca';
import { BotonInstalar } from '@/componentes/BotonInstalar';
import { RegistroCompartir } from '@/componentes/RegistroCompartir';
import { Menu } from '@/componentes/Menu';

export const viewport: Viewport = { themeColor: '#0b5d78' };

export async function generateMetadata(): Promise<Metadata> {
  const m = await getMarca();
  const titulo = m.empresa ? `${m.empresa} · ${NOMBRE_APP}` : NOMBRE_APP;
  const icono = `/icono/192?v=${m.version}`;
  return {
    title: titulo, description: 'Presentismo y recaudación por sucursal', manifest: '/manifest.webmanifest',
    icons: { icon: icono, apple: icono }, appleWebApp: { capable: true, title: m.empresa || NOMBRE_APP },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [u, m] = await Promise.all([getSesion(), getMarca()]);
  const logo = m.conLogo ? `/icono/192?v=${m.version}` : null;
  const central = u?.rol === 'central';
  return (
    <html lang="es">
      <body className={central ? 'con-menu' : ''}>
        <RegistroCompartir />
        {central && <Menu marca={m.empresa || NOMBRE_APP} logo={logo} nombre={u.nombre} salir={salir} />}
        <div className="wrap">
          {!central && (
            <header className="top">
              <Link href="/" className="marca">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logo && <img src={logo} alt="" width={32} height={32} className="logo" />}
                {m.empresa || NOMBRE_APP}
              </Link>
              {!u && <BotonInstalar />}
              {u && (
                <div className="quien">
                  <BotonInstalar />
                  <span>{u.nombre}</span>
                  <form action={salir}><button className="btn sec chico">Salir</button></form>
                </div>
              )}
            </header>
          )}
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
