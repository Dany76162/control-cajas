import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createHash, randomBytes } from 'crypto';
import { q } from './db';

export type Usuario = { id: number; nombre: string; usuario: string; rol: 'cajero' | 'central'; sucursal_id: number | null; caja_id: number | null };
const COOKIE = 'sesion';
const HORAS = 14;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

export const getSesion = cache(async (): Promise<Usuario | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const r = await q<Usuario>(
    `select u.id, u.nombre, u.usuario, u.rol, u.sucursal_id, u.caja_id from sesiones s join usuarios u on u.id = s.usuario_id
     where s.token_hash = $1 and s.expira_at > now() and u.activo`,
    [hash(token)],
  );
  return r[0] ?? null;
});

export async function exigir(rol: 'cajero' | 'central'): Promise<Usuario> {
  const u = await getSesion();
  if (!u) redirect('/login');
  if (u.rol !== rol) redirect('/');
  return u;
}

export async function crearSesion(usuarioId: number) {
  const token = randomBytes(32).toString('hex');
  await q(`delete from sesiones where expira_at < now()`);
  await q(`insert into sesiones (token_hash, usuario_id, expira_at) values ($1, $2, now() + interval '${HORAS} hours')`, [hash(token), usuarioId]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: HORAS * 3600,
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_INSEGURA !== '1',
  });
}

export async function cerrarSesion() {
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (token) await q(`delete from sesiones where token_hash = $1`, [hash(token)]);
  c.delete(COOKIE);
}
