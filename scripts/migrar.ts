// Crea las tablas (idempotente) y, si no hay ningún usuario de la central, crea el primero
// con ADMIN_USUARIO / ADMIN_PASSWORD.
import { readFileSync } from 'fs';
import { join } from 'path';
import bcrypt from 'bcryptjs';
import { pool, q } from '../lib/db';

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
  console.log('Migración lista.');
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
