import { getSesion } from '@/lib/auth';
import { esFecha } from '@/lib/fecha';
import { construirExcel } from '@/lib/excel';

export async function GET(req: Request) {
  const u = await getSesion();
  if (!u || u.rol !== 'central') return new Response('No autorizado', { status: 401 });
  const sp = new URL(req.url).searchParams;
  const desde = sp.get('desde'), hasta = sp.get('hasta');
  if (!esFecha(desde) || !esFecha(hasta) || desde > hasta) return new Response('Elegí un rango de fechas válido.', { status: 400 });
  return new Response(new Uint8Array(await construirExcel(desde, hasta)), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="cajas_${desde}_${hasta}.xlsx"`,
    },
  });
}
