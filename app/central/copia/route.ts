import { createReadStream, existsSync } from 'fs';
import { join } from 'path';
import { Readable } from 'stream';
import { getSesion } from '@/lib/auth';
import { COPIAS_DIR, esArchivoCopia } from '@/lib/copias';

// Descarga de una copia de seguridad, para guardarla fuera del servidor.
export async function GET(req: Request) {
  const u = await getSesion();
  if (!u || u.rol !== 'central') return new Response('No autorizado', { status: 401 });
  const archivo = new URL(req.url).searchParams.get('archivo');
  if (!esArchivoCopia(archivo)) return new Response('Copia no válida.', { status: 400 });
  const ruta = join(/*turbopackIgnore: true*/ COPIAS_DIR, archivo);
  if (!existsSync(ruta)) return new Response('Esa copia ya no existe.', { status: 404 });
  return new Response(Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
    headers: { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="${archivo}"` },
  });
}
