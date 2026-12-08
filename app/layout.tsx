import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';
import { getSesion } from '@/lib/auth';
import { salir } from './acciones';
import { getMarca, NOMBRE_APP } from '@/lib/marca';
import { BotonInstalar } from '@/componentes/BotonInstalar';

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
  return (
    <html lang="es">
      <body>
        <div className="wrap">
          <header className="top">
            <Link href="/" className="marca">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {m.conLogo && <img src={`/icono/192?v=${m.version}`} alt="" width={32} height={32} className="logo" />}
              {m.empresa || NOMBRE_APP}
            </Link>
            {!u && <BotonInstalar />}
            {u && (
              <div className="quien">
                {u.rol === 'central' && (
                  <nav>
                    <Link href="/central">Panel</Link>
                    <Link href="/central/presentismo">Presentismo</Link>
                    <Link href="/central/boletas">Boletas</Link>
                    <Link href="/central/licencias">Licencias y feriados</Link>
                    <Link href="/central/informe">Contador</Link>
                    <Link href="/central/admin">Administración</Link>
                  </nav>
                )}
                <BotonInstalar />
                <span>{u.nombre}</span>
                <form action={salir}><button className="btn sec chico">Salir</button></form>
              </div>
            )}
          </header>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
