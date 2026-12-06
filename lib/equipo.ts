import { cookies } from 'next/headers';
import { createHash } from 'crypto';
import { q } from './db';

export const COOKIE_EQUIPO = 'equipo';
export const hashEquipo = (t: string) => createHash('sha256').update(t).digest('hex');

// El equipo habilitado desde el que se está usando el sistema, si lo hay.
export async function equipoActual(): Promise<{ id: number; sucursal_id: number; nombre: string; sucursal: string } | null> {
  const token = (await cookies()).get(COOKIE_EQUIPO)?.value;
  if (!token) return null;
  const [e] = await q(
    `select e.id, e.sucursal_id, e.nombre, s.nombre as sucursal from equipos e join sucursales s on s.id = e.sucursal_id
     where e.token_hash = $1 and e.revocado_at is null`, [hashEquipo(token)]);
  return e ?? null;
}
