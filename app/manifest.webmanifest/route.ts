import { getMarca, NOMBRE_APP } from '@/lib/marca';

export const dynamic = 'force-dynamic';

// Hace que el sistema se pueda instalar como app en la computadora o el celular, con el nombre y el logo de la empresa.
export async function GET() {
  const m = await getMarca();
  const nombre = m.empresa || NOMBRE_APP;
  return Response.json({
    name: m.empresa ? `${m.empresa} · ${NOMBRE_APP}` : NOMBRE_APP,
    short_name: nombre.slice(0, 24),
    description: 'Presentismo y recaudación por sucursal',
    lang: 'es',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    share_target: {
      action: '/transferencias/compartir', method: 'POST', enctype: 'multipart/form-data',
      params: { files: [{ name: 'comprobante', accept: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', '.pdf', '.jpg', '.jpeg', '.png', '.webp'] }] },
    },
    background_color: '#f3f5f7',
    theme_color: '#0b5d78',
    icons: [192, 512].map((t) => ({ src: `/icono/${t}?v=${m.version}`, sizes: `${t}x${t}`, type: 'image/png', purpose: 'any' })),
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' } });
}
