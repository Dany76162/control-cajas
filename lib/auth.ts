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

// Segundo paso: después de la contraseña correcta se entrega un pase de 10 minutos que solo permite escribir el código.
const COOKIE_PASO2 = 'paso2';
export async function crearPaso2(usuarioId: number) {
  const token = randomBytes(32).toString('hex');
  await q(`delete from pasos2 where vence_at < now() or usuario_id = $1`, [usuarioId]);
  await q(`insert into pasos2 (token_hash, usuario_id, vence_at) values ($1, $2, now() + interval '10 minutes')`, [hash(token), usuarioId]);
  (await cookies()).set(COOKIE_PASO2, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600,
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_INSEGURA !== '1',
  });
}

// Cuenta el intento y devuelve a quién pertenece el pase; null si venció o ya se equivocó 5 veces.
export async function usarPaso2(): Promise<{ usuario_id: number; hash: string } | null> {
  const token = (await cookies()).get(COOKIE_PASO2)?.value;
  if (!token) return null;
  const [p] = await q<{ usuario_id: number }>(
    `update pasos2 set intentos = intentos + 1 where token_hash = $1 and vence_at > now() and intentos < 5 returning usuario_id`, [hash(token)]);
  return p ? { usuario_id: p.usuario_id, hash: hash(token) } : null;
}

export async function hayPaso2(): Promise<boolean> {
  const token = (await cookies()).get(COOKIE_PASO2)?.value;
  if (!token) return false;
  return (await q(`select 1 from pasos2 where token_hash = $1 and vence_at > now() and intentos < 5`, [hash(token)])).length > 0;
}

export async function cerrarPaso2(h?: string) {
  const c = await cookies();
  const token = c.get(COOKIE_PASO2)?.value;
  if (h ?? token) await q(`delete from pasos2 where token_hash = $1`, [h ?? hash(token!)]);
  c.delete(COOKIE_PASO2);
}
