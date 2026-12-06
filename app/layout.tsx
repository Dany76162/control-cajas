import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { getSesion } from '@/lib/auth';
import { salir } from './acciones';

export const metadata: Metadata = { title: 'Control de cajas', description: 'Presentismo y recaudación por sucursal' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const u = await getSesion();
  return (
    <html lang="es">
      <body>
        <div className="wrap">
          <header className="top">
            <Link href="/" className="marca">Control de cajas</Link>
            {u && (
              <div className="quien">
                {u.rol === 'central' && (
                  <nav>
                    <Link href="/central">Panel</Link>
                    <Link href="/central/presentismo">Presentismo</Link>
                    <Link href="/central/licencias">Licencias y feriados</Link>
                    <Link href="/central/admin">Administración</Link>
                  </nav>
                )}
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
