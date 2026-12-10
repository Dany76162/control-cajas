// Conteo de boletas por empleado: se decide turno por turno. Necesita DATABASE_URL (usa fechas de 2035 y las borra al terminar).
import assert from 'node:assert/strict';
import { q, pool, boletas, boletasPorEmpleado, leerTipos } from '../lib/db';
import { esFecha } from '../lib/fecha';

assert.deepEqual(leerTipos('Pago Fácil, pago facil,  PAGO   FÁCIL , Western Union, Sin tipo, sin TIPO'), ['Pago Fácil', 'Western Union']);
assert.equal(esFecha('2026-02-30'), false); assert.equal(esFecha('2026-02-28'), true); assert.equal(esFecha('2026-13-01'), false);

async function main() {
const limpiar = async () => {
  await q(`delete from boletas_turno where turno_id in (select id from turnos where fecha between '2035-01-01' and '2035-01-31')`);
  await q(`delete from cargas where turno_id in (select id from turnos where fecha between '2035-01-01' and '2035-01-31')`);
  await q(`delete from turnos where fecha between '2035-01-01' and '2035-01-31'`);
};
await limpiar();
const [u] = await q(`select u.id, u.sucursal_id from usuarios u where u.rol = 'cajero' and u.sucursal_id is not null order by u.id limit 1`);
const turno = async (dia: string, cerrado: boolean) => (await q(`insert into turnos (fecha, usuario_id, sucursal_id, presente_at, cierre_at) values ($1, $2, $3, $1::date + time '09:00', $4) returning id`,
  [dia, u.id, u.sucursal_id, cerrado ? `${dia} 18:00` : null]))[0].id as number;
const ticket = (t: number, tipo: string, monto: number, anulado = false) => q(`insert into cargas (turno_id, monto, tipo, anulada_at, anulada_motivo) values ($1, $2, $3, $4, $5)`, [t, monto, tipo, anulado ? new Date() : null, anulado ? 'prueba' : null]);
const pedir = (v: string) => q(`insert into config (clave, valor) values ('pedir_cantidad', $1) on conflict (clave) do update set valor = excluded.valor`, [v]);
const [antes] = await q(`select valor from config where clave = 'pedir_cantidad'`);
try {
  // Turno A: cerrado con boletas declaradas (120 PF, 0 WU aunque tenga un ticket de WU).
  const a = await turno('2035-01-05', true);
  await ticket(a, 'Pago Fácil', 1000.10); await ticket(a, 'Western Union', 200.20); await ticket(a, 'Pago Fácil', 999, true);
  await q(`insert into boletas_turno (turno_id, tipo, cantidad) values ($1, 'Pago Fácil', 120), ($1, 'Western Union', 0)`, [a]);
  // Turno B: cerrado sin declarar (anterior a la función): cada ticket vale una boleta.
  const b = await turno('2035-01-06', true);
  await ticket(b, 'Pago Fácil', 50); await ticket(b, 'Pago Fácil', 60);
  // Turno C: abierto, con un ticket.
  const c = await turno('2035-01-20', false);
  await ticket(c, 'Western Union', 300);
  const ver = async (d: string, h: string) => Object.fromEntries((await boletas(d, h, u.id)).map((x) => [x.tipo, [x.n, x.suma]]));

  await pedir('1');
  assert.deepEqual(await ver('2035-01-01', '2035-01-15'), { 'Pago Fácil': [122, 1110.1], 'Western Union': [0, 200.2] }, 'declaradas en A + tickets en B; el anulado no cuenta');
  assert.deepEqual(await ver('2035-01-16', '2035-01-31'), { 'Western Union': [0, 300] }, 'turno abierto: 0 boletas hasta el cierre, pero el monto se ve');
  await pedir('0');
  assert.deepEqual(await ver('2035-01-01', '2035-01-15'), { 'Pago Fácil': [122, 1110.1], 'Western Union': [0, 200.2] }, 'apagar la opción no reescribe lo ya declarado');
  assert.deepEqual(await ver('2035-01-16', '2035-01-31'), { 'Western Union': [1, 300] }, 'sin declaración al cierre, el ticket del turno abierto cuenta como boleta');
  const [e] = boletasPorEmpleado(await boletas('2035-01-01', '2035-01-31', u.id), { 'Pago Fácil': 10.5, 'Western Union': 100 });
  assert.equal(e.n, 123); assert.equal(e.suma, 1610.3); assert.equal(e.pago, 122 * 10.5 + 100);
  console.log('boletas por empleado: 9 casos OK');
} finally {
  await limpiar();
  if (antes) await pedir(antes.valor); else await q(`delete from config where clave = 'pedir_cantidad'`);
  await pool.end();
}
}
main().catch((e) => { console.error(e); process.exit(1); });
