// Carga datos de ejemplo para probar: 6 sucursales con 8 cajas y un cajero por caja.
// Usuarios: s1c1 ... s6c8, todos con la contraseña de DEMO_PASSWORD (por defecto "cajero1234").
import bcrypt from 'bcryptjs';
import { pool, q } from '../lib/db';

const SUC = [
  ['Sucursal 1', 'Olavarría 400', 'Villa Celina'], ['Sucursal 2', 'San Cristóbal 500', 'Villa Madero'],
  ['Sucursal 3', 'Av. Crovara 1200', 'La Tablada'], ['Sucursal 4', 'Arieta 2100', 'San Justo'],
  ['Sucursal 5', 'Av. Rivadavia 14500', 'Ramos Mejía'], ['Sucursal 6', 'Av. San Martín 3300', 'Lomas del Mirador'],
];
async function main() {
  const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from sucursales`);
  if (n > 0) { console.log('Ya hay sucursales cargadas; no se cargan datos de ejemplo.'); return pool.end(); }
  const h = await bcrypt.hash(process.env.DEMO_PASSWORD || 'cajero1234', 10);
  for (let s = 0; s < SUC.length; s++) {
    const [{ id }] = await q<{ id: number }>(`insert into sucursales (nombre, direccion, localidad) values ($1,$2,$3) returning id`, SUC[s]);
    for (let c = 1; c <= 8; c++) {
      const [caja] = await q<{ id: number }>(`insert into cajas (sucursal_id, numero) values ($1,$2) returning id`, [id, c]);
      await q(`insert into usuarios (nombre, usuario, password_hash, rol, sucursal_id, caja_id) values ($1,$2,$3,'cajero',$4,$5)`, [`Cajero ${s + 1}-${c}`, `s${s + 1}c${c}`, h, id, caja.id]);
    }
  }
  console.log('Datos de ejemplo cargados.');
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
