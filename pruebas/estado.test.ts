import assert from 'node:assert/strict';
import { estadoTurno, recaudado, diferencia, type Turno } from '../lib/estado';

// Horas de Argentina (UTC-3) escritas en UTC.
const ar = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 7, h + 3, m));
const base: Turno = { id: 1, fecha: '2026-12-07', usuario_id: 1, sucursal_id: 1, caja_id: 1, presente_at: ar(8), apertura_at: ar(8, 5), monto_inicial: 30000, conteo_at: null, monto_conteo: null, cierre_at: null, monto_cierre: null };
const hoy = '2026-12-07';

assert.equal(estadoTurno(base, hoy, ar(12)).texto, 'Abierta');
assert.equal(estadoTurno(base, hoy, ar(13, 29)).texto, 'Abierta');
assert.equal(estadoTurno(base, hoy, ar(13, 30)).texto, 'Falta conteo');
assert.equal(estadoTurno({ ...base, conteo_at: ar(12, 50), monto_conteo: 5 }, hoy, ar(15)).texto, 'Abierta');
assert.equal(estadoTurno({ ...base, apertura_at: ar(14) }, hoy, ar(16)).texto, 'Abierta', 'turno de la tarde no pide conteo');
assert.equal(estadoTurno({ ...base, cierre_at: ar(18), monto_cierre: 9 }, hoy, ar(19)).texto, 'Cerrado');
assert.equal(estadoTurno(base, '2026-12-08', ar(30)).texto, 'Sin cerrar');
const sinCaja = { ...base, caja_id: null, apertura_at: null };
assert.equal(estadoTurno(sinCaja, hoy, ar(8, 10)).texto, 'Presente');
assert.equal(estadoTurno(sinCaja, hoy, ar(8, 20)).texto, 'Presente sin caja');
assert.equal(estadoTurno({ ...sinCaja, cierre_at: ar(9) }, hoy, ar(10)).texto, 'Salida registrada');
assert.equal(recaudado(base), 0);
assert.equal(recaudado({ ...base, monto_conteo: 300 }), 300);
assert.equal(recaudado({ ...base, monto_conteo: 300, monto_cierre: 900 }), 900);
console.log('estado: 13 casos OK');
const conTickets = { ...base, tickets_n: 2, tickets_suma: 300 };
assert.equal(recaudado({ ...conTickets, monto_conteo: 999 }), 300, 'con tickets manda la suma');
assert.equal(estadoTurno({ ...conTickets, cierre_at: ar(18), monto_cierre: 300 }, hoy, ar(19)).texto, 'Cerrado');
assert.equal(estadoTurno({ ...conTickets, cierre_at: ar(18), monto_cierre: 250 }, hoy, ar(19)).texto, 'Cerrado con diferencia');
const cerrado = { ...base, cierre_at: ar(18), monto_cierre: 300, tickets_n: 2, tickets_suma: 300 };
assert.equal(estadoTurno({ ...cerrado, dif_tipos: 0 }, hoy, ar(19)).texto, 'Cerrado');
assert.equal(estadoTurno({ ...cerrado, dif_tipos: 200 }, hoy, ar(19)).texto, 'Cerrado con diferencia', 'diferencias por tipo que se compensan en el total');
console.log('estado con tickets: 3 casos OK');

// Si se anulan todos los tickets de un turno cerrado, lo recaudado es 0 y la diferencia queda a la vista.
{
  const t = { id: 9, fecha: '2026-12-01', usuario_id: 1, sucursal_id: 1, caja_id: 1, presente_at: new Date(), apertura_at: new Date(), monto_inicial: 0, conteo_at: null, monto_conteo: null,
    cierre_at: new Date(), monto_cierre: 1000, tickets_n: 0, tickets_suma: 0, tickets_todos: 1 } as Turno;
  assert.equal(recaudado(t), 0); assert.equal(diferencia(t), 1000); assert.equal(estadoTurno(t, '2026-12-01').texto, 'Cerrado con diferencia');
  assert.equal(recaudado({ ...t, tickets_todos: 0 }), 1000); assert.equal(diferencia({ ...t, tickets_todos: 0 }), null);
  console.log('estado con todos los tickets anulados: 5 casos OK');
}
