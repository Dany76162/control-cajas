import { ZipArchive } from 'archiver';
import { existsSync } from 'fs';
import { join } from 'path';
import { Readable } from 'stream';
import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
import { esFecha, hora } from '@/lib/fecha';
import { construirExcel } from '@/lib/excel';
import { FOTOS_DIR } from '@/lib/fotos';

const limpio = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').trim();

// Carpeta comprimida del día: el Excel y las fotos de los tickets ordenadas por sucursal y caja.
export async function GET(req: Request) {
  const u = await getSesion();
  if (!u || u.rol !== 'central') return new Response('No autorizado', { status: 401 });
  const fecha = new URL(req.url).searchParams.get('fecha');
  if (!esFecha(fecha)) return new Response('Elegí una fecha válida.', { status: 400 });
  // Con ?sucursal= baja solo las fotos de esa sucursal (el Excel del día va completo: cada hoja dice la sucursal).
  const suc = Number(new URL(req.url).searchParams.get('sucursal')) || null;
  const [sucursal] = suc ? await q<{ nombre: string }>(`select nombre from sucursales where id = $1`, [suc]) : [];
  if (suc && !sucursal) return new Response('Sucursal inválida.', { status: 400 });
  const excel = await construirExcel(fecha, fecha);
  const fotos = await q(
    `select g.id, g.foto, g.monto, g.creado_at, g.anulada_at, c.numero, s.nombre as sucursal from cargas g join turnos t on t.id = g.turno_id
     join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id where t.fecha = $1 and g.foto is not null and ($2::int is null or t.sucursal_id = $2) order by g.creado_at`, [fecha, suc]);
  const zip = new ZipArchive({ store: true });
  const raiz = sucursal ? `Cajas ${fecha} - ${limpio(sucursal.nombre)}` : `Cajas ${fecha}`;
  zip.append(excel, { name: `${raiz}/Resumen ${fecha}.xlsx` });
  for (const g of fotos) {
    const origen = join(/*turbopackIgnore: true*/ FOTOS_DIR, g.foto);
    if (!existsSync(origen)) continue;
    const nombre = `${hora(g.creado_at).replace(':', '.')} - $${g.monto} - ticket ${g.id}${g.anulada_at ? ' (anulado)' : ''}.jpg`;
    zip.file(origen, { name: `${raiz}/Fotos/${limpio(g.sucursal)}/${g.numero ? `Caja ${g.numero}` : "Sin caja"}/${nombre}` });
  }
  zip.finalize();
  return new Response(Readable.toWeb(zip) as ReadableStream, {
    headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="cajas_${fecha}${suc ? `_sucursal_${suc}` : ''}.zip"` },
  });
}
