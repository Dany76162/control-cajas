// Crea las tablas (idempotente) y, si no hay ningún usuario de la central, crea el primero
// con ADMIN_USUARIO / ADMIN_PASSWORD.
import { readFileSync } from 'fs';
import { join } from 'path';
import bcrypt from 'bcryptjs';
import { rm } from 'fs/promises';
import { pool, q, HOY_SQL } from '../lib/db';
import { FOTOS_DIR } from '../lib/fotos';

// Limpieza de un solo uso para entregar el sistema en cero. Se pide con la variable
// LIMPIAR_DATOS=BORRAR-AAAA-MM-DD (la fecha de hoy en Argentina). Solo corre ese día y una única vez,
// así que no pasa nada si la variable queda puesta. Conserva los usuarios de la central y la configuración.
async function limpiarSiSePidio() {
  const pedido = process.env.LIMPIAR_DATOS;
  if (!pedido) return;
  const [{ hoy }] = await q<{ hoy: string }>(`select ${HOY_SQL}::text as hoy`);
  if (pedido !== `BORRAR-${hoy}`) return console.log(`LIMPIAR_DATOS ignorada: para borrar hoy tiene que valer BORRAR-${hoy}.`);
  const [hecha] = await q(`select valor from config where clave = 'limpieza_hecha'`);
  if (hecha?.valor === pedido) return console.log('LIMPIAR_DATOS ignorada: esa limpieza ya se hizo.');
  const cli = await pool.connect();
  try {
    await cli.query('begin');
    await cli.query(`truncate cargas, correcciones, turnos, licencias, feriados, equipos, invitaciones, sesiones restart identity cascade`);
    await cli.query(`delete from usuarios where rol <> 'central'`);
    await cli.query(`update usuarios set sucursal_id = null, caja_id = null`);
    await cli.query(`delete from cajas`);
    await cli.query(`delete from sucursales`);
    await cli.query(`alter sequence cajas_id_seq restart; alter sequence sucursales_id_seq restart`);
    await cli.query(`insert into config (clave, valor) values ('limpieza_hecha', $1) on conflict (clave) do update set valor = excluded.valor`, [pedido]);
    await cli.query('commit');
  } catch (e) {
    await cli.query('rollback');
    throw e;
  } finally {
    cli.release();
  }
  await rm(FOTOS_DIR, { recursive: true, force: true });
  console.log('Datos borrados: turnos, tickets, fotos, licencias, feriados, equipos, cajeros, sucursales y cajas. Se conservan los usuarios de la central y la configuración.');
}

async function main() {
  await pool.query(readFileSync(join(process.cwd(), 'db/schema.sql'), 'utf8'));
  const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from usuarios where rol = 'central'`);
  if (n === 0) {
    const usuario = process.env.ADMIN_USUARIO, pass = process.env.ADMIN_PASSWORD;
    if (!usuario || !pass || pass.length < 8) {
      console.log('Sin usuario de la central: definí ADMIN_USUARIO y ADMIN_PASSWORD (8 caracteres o más) y volvé a correr la migración.');
    } else {
      await q(`insert into usuarios (nombre, usuario, password_hash, rol) values ($1, $2, $3, 'central')`, ['Administrador', usuario.toLowerCase(), await bcrypt.hash(pass, 10)]);
      console.log(`Usuario de la central creado: ${usuario.toLowerCase()}`);
    }
  }
  await limpiarSiSePidio();
  console.log('Migración lista.');
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
