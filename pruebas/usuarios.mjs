// Editar un usuario: después de guardar, el formulario tiene que mostrar lo que quedó guardado.
import { createRequire } from 'module';
import assert from 'node:assert';
const req = createRequire(import.meta.url);
const { chromium } = req('playwright');
const pg = req(process.cwd() + '/node_modules/pg');
const B = process.env.BASE || 'http://localhost:3100';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const u = (await db.query(`select u.id, u.caja_id, u.sucursal_id from usuarios u where rol = 'cajero' and caja_id is not null and not exists (select 1 from turnos t where t.usuario_id = u.id and t.cierre_at is null) order by id limit 1`)).rows[0];
const otra = (await db.query(`select c.id, c.sucursal_id from cajas c where c.sucursal_id <> $1 and c.activa and not exists (select 1 from usuarios x where x.caja_id = c.id) order by c.id limit 1`, [u.sucursal_id])).rows[0]
  ?? (await db.query(`select c.id, c.sucursal_id from cajas c where c.sucursal_id <> $1 and c.activa order by c.id desc limit 1`, [u.sucursal_id])).rows[0];
const b = await chromium.launch();
const p = await b.newPage();
await p.goto(B + '/login');
await p.fill('#usuario', 'central'); await p.fill('#password', 'central1234'); await p.click('main button.btn');
await p.waitForURL('**/central');
await p.goto(B + '/central/admin');
const det = p.locator(`details:has(#uc${u.id})`);
await det.locator('summary').click();
await p.selectOption(`#uc${u.id}`, String(otra.id));
await det.locator('button:text-is("Guardar")').click();
await det.locator('text=Usuario guardado.').waitFor();
const fila = (await db.query(`select caja_id, sucursal_id from usuarios where id = $1`, [u.id])).rows[0];
assert.equal(fila.caja_id, otra.id); assert.equal(fila.sucursal_id, otra.sucursal_id);
assert.equal(await p.inputValue(`#uc${u.id}`), String(otra.id), 'el desplegable de caja muestra la caja guardada');
assert.equal(await p.inputValue(`#us${u.id}`), String(otra.sucursal_id), 'el desplegable de sucursal muestra la sucursal guardada');
// Guardar de nuevo sin tocar nada no tiene que cambiar la caja.
await det.locator('button:text-is("Guardar")').click();
await p.waitForTimeout(800);
assert.equal((await db.query(`select caja_id from usuarios where id = $1`, [u.id])).rows[0].caja_id, otra.id);
await db.query(`update usuarios set caja_id = $2, sucursal_id = $3 where id = $1`, [u.id, u.caja_id, u.sucursal_id]);
await b.close(); await db.end();
console.log('Edición de usuarios: 3 verificaciones OK');
