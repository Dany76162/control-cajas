// Crea las tablas (idempotente) y, si no hay ningún usuario de la central, crea el primero
// con ADMIN_USUARIO / ADMIN_PASSWORD.
import { readFileSync } from 'fs';
import { join } from 'path';
import bcrypt from 'bcryptjs';
import { rm } from 'fs/promises';
import { pool, q, HOY_SQL } from '../lib/db';
import { FOTOS_DIR } from '../lib/fotos';
import { existsSync } from 'fs';
import { writeFile } from 'fs/promises';
import { COPIAS_DIR, copiaDeResguardo, restaurarCopia } from '../lib/copias';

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
    await cli.query(`truncate boletas_turno, cierres_tipo, cargas, correcciones, turnos, licencias, feriados, equipos, invitaciones, informe_enlaces, sesiones restart identity cascade`);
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

// Recuperar el acceso de la central cuando se perdió el usuario o la contraseña: con RESTABLECER_CENTRAL=1,
// el usuario ADMIN_USUARIO queda como central, activo y con la contraseña ADMIN_PASSWORD (se crea si no existe).
// Hay que borrar la variable después de entrar; mientras esté puesta, la contraseña se vuelve a pisar en cada arranque.
async function restablecerCentral() {
  if (process.env.RESTABLECER_CENTRAL !== '1') return;
  const usuario = (process.env.ADMIN_USUARIO ?? '').trim().toLowerCase(), pass = process.env.ADMIN_PASSWORD ?? '';
  if (!usuario || pass.length < 8) return console.log('RESTABLECER_CENTRAL ignorada: faltan ADMIN_USUARIO o ADMIN_PASSWORD (8 caracteres o más).');
  await q(
    `insert into usuarios (nombre, usuario, password_hash, rol) values ('Administrador', $1, $2, 'central')
     on conflict (usuario) do update set password_hash = excluded.password_hash, rol = 'central', activo = true, sucursal_id = null, caja_id = null`,
    [usuario, await bcrypt.hash(pass, 10)]);
  await q(`delete from sesiones where usuario_id = (select id from usuarios where usuario = $1)`, [usuario]);
  console.log(`Acceso de la central restablecido para el usuario ${usuario}. Borrá la variable RESTABLECER_CENTRAL.`);
}

// Volver a una copia de seguridad: RESTAURAR_COPIA=AAAA-MM-DD (el día de la copia). Reemplaza todos los datos
// por los de esa copia. Corre una sola vez por copia (deja una marca), así que no pasa nada si la variable queda puesta.
// Antes guarda el estado actual en un archivo antes_de_restaurar_... por si hay que volver atrás.
async function restaurarSiSePidio() {
  const dia = process.env.RESTAURAR_COPIA;
  if (!dia) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return console.log('RESTAURAR_COPIA ignorada: tiene que ser el día de la copia, por ejemplo 2026-12-07.');
  const archivo = `copia_${dia}.jsonl.gz`, marca = join(COPIAS_DIR, `${archivo}.restaurada`);
  if (!existsSync(join(COPIAS_DIR, archivo))) return console.log(`RESTAURAR_COPIA ignorada: no existe la copia del ${dia}.`);
  if (existsSync(marca)) return console.log(`RESTAURAR_COPIA ignorada: la copia del ${dia} ya se restauró. Borrá la variable.`);
  const resguardo = await copiaDeResguardo();
  const cuenta = await restaurarCopia(archivo);
  await writeFile(marca, new Date().toISOString());
  console.log(`Copia del ${dia} restaurada (${Object.entries(cuenta).map(([t, n]) => `${t}: ${n}`).join(', ')}). El estado anterior quedó en ${resguardo}. Borrá la variable RESTAURAR_COPIA.`);
}

async function main() {
  await pool.query(readFileSync(join(process.cwd(), 'db/schema.sql'), 'utf8'));
  const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from usuarios where rol = 'central'`);
  if (n === 0) {
    const usuario = process.env.ADMIN_USUARIO, pass = process.env.ADMIN_PASSWORD;
    if (!usuario || !pass || pass.length < 8) {
      console.log('Sin usuario de la central: se crea al abrir el sistema por primera vez (pantalla de instalación).');
    } else {
      await q(`insert into usuarios (nombre, usuario, password_hash, rol) values ($1, $2, $3, 'central')`, ['Administrador', usuario.toLowerCase(), await bcrypt.hash(pass, 10)]);
      console.log(`Usuario de la central creado: ${usuario.toLowerCase()}`);
    }
  }
  await restaurarSiSePidio();
  await restablecerCentral();
  await limpiarSiSePidio();
  console.log('Migración lista.');
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
