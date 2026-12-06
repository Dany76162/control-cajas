import { readFile } from 'fs/promises';
import { join } from 'path';
import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
import { FOTOS_DIR } from '@/lib/fotos';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getSesion();
  if (!u) return new Response('No autorizado', { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return new Response('No encontrada', { status: 404 });
  const [c] = await q(`select g.foto, t.usuario_id from cargas g join turnos t on t.id = g.turno_id where g.id = $1`, [id]);
  if (!c?.foto || (u.rol !== 'central' && c.usuario_id !== u.id)) return new Response('No encontrada', { status: 404 });
  try {
    const buf = await readFile(join(/*turbopackIgnore: true*/ FOTOS_DIR, c.foto));
    return new Response(new Uint8Array(buf), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
  } catch {
    return new Response('No encontrada', { status: 404 });
  }
}
