import { getSesion } from '@/lib/auth';
import { construirInforme, archivoInforme, esMes } from '@/lib/informe';

export async function GET(req: Request) {
  const u = await getSesion();
  if (!u || u.rol !== 'central') return new Response('No autorizado', { status: 401 });
  const mes = new URL(req.url).searchParams.get('mes');
  if (!esMes(mes)) return new Response('Elegí un mes válido.', { status: 400 });
  return new Response(new Uint8Array(await construirInforme(mes)), {
    headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${archivoInforme(mes)}"` },
  });
}
