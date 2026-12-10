import ExcelJS from 'exceljs';
import { q, TICKETS_SQL, boletas, boletasPorEmpleado, getConfig } from './db';
import { hora, hoyAR, fechaCorta } from './fecha';
import { estadoTurno, recaudado, diferencia, type Turno } from './estado';
import { trabaja } from './dias';
import { anioVacaciones } from './vacaciones';
import { calcularSaldos } from './saldos';

// Arma el Excel de un rango de fechas: turnos, tickets, presentismo y resumen por sucursal.
export async function construirExcel(desde: string, hasta: string): Promise<Buffer> {
  const turnos = await q<Turno & { sucursal: string; direccion: string; localidad: string }>(
    `select t.*, ${TICKETS_SQL}, u.nombre as cajero, c.numero, s.nombre as sucursal, s.direccion, s.localidad from turnos t
     join usuarios u on u.id = t.usuario_id join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id
     where t.fecha between $1 and $2 order by t.fecha, s.nombre, c.numero nulls last, t.presente_at`, [desde, hasta]);
  const hoy = hoyAR();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Turnos');
  ws.columns = [
    { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Sucursal', key: 'sucursal', width: 16 }, { header: 'Dirección', key: 'dir', width: 24 },
    { header: 'Localidad', key: 'loc', width: 18 }, { header: 'Caja', key: 'caja', width: 7 }, { header: 'Cajero', key: 'cajero', width: 24 },
    { header: 'Presente', key: 'pres', width: 10 }, { header: 'Apertura', key: 'ap', width: 10 }, { header: 'Cambio inicial', key: 'ini', width: 15 },
    { header: 'Hora conteo', key: 'hc', width: 12 }, { header: 'Conteo mediodía', key: 'conteo', width: 16 }, { header: 'Hora cierre', key: 'hci', width: 12 },
    { header: 'Total cierre', key: 'cierre', width: 15 }, { header: 'Recaudado', key: 'rec', width: 15 }, { header: 'Estado', key: 'estado', width: 22 },
    { header: 'Tickets', key: 'tn', width: 9 }, { header: 'Suma tickets', key: 'ts', width: 15 }, { header: 'Diferencia', key: 'dif', width: 13 },
  ];
  for (const t of turnos)
    ws.addRow({
      fecha: fechaCorta(t.fecha), sucursal: t.sucursal, dir: t.direccion, loc: t.localidad, caja: t.numero ?? '', cajero: t.cajero,
      pres: hora(t.presente_at), ap: hora(t.apertura_at), ini: t.monto_inicial, hc: hora(t.conteo_at), conteo: t.monto_conteo,
      hci: hora(t.cierre_at), cierre: t.monto_cierre, rec: t.caja_id ? recaudado(t) : null, estado: estadoTurno(t, hoy).texto,
      tn: t.caja_id ? t.tickets_n : null, ts: t.tickets_n ? t.tickets_suma : null, dif: diferencia(t),
    });
  const tk = wb.addWorksheet('Tickets');
  tk.columns = [{ header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Sucursal', key: 'sucursal', width: 16 }, { header: 'Caja', key: 'caja', width: 7 }, { header: 'Cajero', key: 'cajero', width: 24 }, { header: 'Hora', key: 'hora', width: 8 }, { header: 'Tipo', key: 'tipo', width: 18 }, { header: 'Monto', key: 'monto', width: 15 }, { header: 'Foto', key: 'foto', width: 7 }, { header: 'Anulado', key: 'anulado', width: 30 }];
  const cargas = await q(`select g.*, t.fecha, u.nombre as cajero, c.numero, s.nombre as sucursal from cargas g join turnos t on t.id = g.turno_id
    join usuarios u on u.id = t.usuario_id join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id
    where t.fecha between $1 and $2 order by t.fecha, s.nombre, c.numero, g.creado_at`, [desde, hasta]);
  for (const g of cargas) tk.addRow({ fecha: fechaCorta(g.fecha), sucursal: g.sucursal, caja: g.numero, cajero: g.cajero, hora: hora(g.creado_at), tipo: g.tipo ?? '', monto: g.monto, foto: g.foto ? 'Sí' : 'No', anulado: g.anulada_at ? g.anulada_motivo : '' });
  tk.getColumn('monto').numFmt = '#,##0.00';
  // Recaudación de tickets por tipo, por día y sucursal.
  const pt = wb.addWorksheet('Por tipo de ticket');
  pt.columns = [{ header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Sucursal', key: 'sucursal', width: 16 }, { header: 'Tipo', key: 'tipo', width: 18 }, { header: 'Tickets', key: 'n', width: 9 }, { header: 'Monto', key: 'monto', width: 16 }, { header: 'Contado al cierre', key: 'contado', width: 18 }, { header: 'Diferencia', key: 'dif', width: 14 }];
  // "Contado" y "Diferencia" comparan solo los turnos que se cerraron por tipo (los abiertos o cerrados por total no entran en la diferencia).
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const cerradosPorTipo = new Set<number>((await q(`select distinct k.turno_id from cierres_tipo k join turnos t on t.id = k.turno_id where t.fecha between $1 and $2`, [desde, hasta])).map((x) => x.turno_id));
  const gt = new Map<string, any>();
  for (const g of cargas) {
    if (g.anulada_at) continue;
    const k = `${g.fecha}|${g.sucursal}|${g.tipo ?? ''}`;
    const x = gt.get(k) ?? { fecha: fechaCorta(g.fecha), sucursal: g.sucursal, tipo: g.tipo ?? 'Sin tipo', n: 0, monto: 0, base: 0 };
    x.n++; x.monto = r2(x.monto + g.monto);
    if (cerradosPorTipo.has(g.turno_id)) x.base = r2(x.base + g.monto);
    gt.set(k, x);
  }
  // Como en las pantallas: un turno sin ningún ticket no genera diferencia.
  const cierres = await q(`select t.fecha, s.nombre as sucursal, k.tipo, sum(k.monto) as contado,
      sum(k.monto) filter (where exists (select 1 from cargas g where g.turno_id = t.id)) as comparable
    from cierres_tipo k join turnos t on t.id = k.turno_id join sucursales s on s.id = t.sucursal_id where t.fecha between $1 and $2 group by 1, 2, 3`, [desde, hasta]);
  for (const k of cierres) {
    const clave = `${k.fecha}|${k.sucursal}|${k.tipo === 'Sin tipo' ? '' : k.tipo}`;
    const x = gt.get(clave) ?? { fecha: fechaCorta(k.fecha), sucursal: k.sucursal, tipo: k.tipo, n: 0, monto: 0, base: 0 };
    x.contado = k.contado; x.dif = r2((k.comparable ?? 0) - x.base);
    gt.set(clave, x);
  }
  for (const x of gt.values()) pt.addRow(x);
  for (const c of ['monto', 'contado', 'dif']) pt.getColumn(c).numFmt = '#,##0.00';
  // Cantidad de boletas de cada empleado por tipo, con lo que corresponde pagarle si se cargó el pago por boleta.
  const be = wb.addWorksheet('Boletas por empleado');
  be.columns = [{ header: 'Empleado', key: 'nombre', width: 26 }, { header: 'Sucursal', key: 'sucursal', width: 16 }, { header: 'Tipo', key: 'tipo', width: 20 }, { header: 'Boletas', key: 'n', width: 10 }, { header: 'Monto', key: 'monto', width: 16 }, { header: 'Pago por boleta', key: 'precio', width: 16 }, { header: 'A pagar', key: 'pago', width: 15 }];
  const { precios } = await getConfig();
  const tot = { n: 0, monto: 0, pago: 0 };
  for (const e of boletasPorEmpleado(await boletas(desde, hasta), precios)) {
    for (const [tipo, x] of Object.entries(e.porTipo)) be.addRow({ nombre: e.nombre, sucursal: e.sucursal ?? '', tipo, n: x.n, monto: x.suma, precio: precios[tipo] ?? null, pago: precios[tipo] ? x.n * precios[tipo] : null });
    be.addRow({ nombre: e.nombre, sucursal: e.sucursal ?? '', tipo: 'Total', n: e.n, monto: e.suma, pago: e.pago || null }).font = { bold: true };
    tot.n += e.n; tot.monto = Math.round((tot.monto + e.suma) * 100) / 100; tot.pago = Math.round((tot.pago + e.pago) * 100) / 100;
  }
  be.addRow({ nombre: 'Todos los empleados', tipo: 'Total', n: tot.n, monto: tot.monto, pago: tot.pago || null }).font = { bold: true };
  for (const c of ['monto', 'precio', 'pago']) be.getColumn(c).numFmt = '#,##0.00';
  const pr = wb.addWorksheet('Presentismo');
  pr.columns = [{ header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Sucursal', key: 'sucursal', width: 16 }, { header: 'Empleado', key: 'cajero', width: 24 }, { header: 'Entrada', key: 'entrada', width: 10 }, { header: 'Salida', key: 'salida', width: 10 }, { header: 'Estado', key: 'estado', width: 30 }];
  const asist = new Map<string, any>();
  for (const t of turnos) {
    const k = `${t.fecha}|${t.sucursal_id}|${t.usuario_id}`;
    const g = asist.get(k) ?? { fecha: fechaCorta(t.fecha), sucursal: t.sucursal, cajero: t.cajero, e: t.presente_at, s: t.cierre_at, abierto: false };
    if (t.presente_at < g.e) g.e = t.presente_at;
    if (!t.cierre_at) g.abierto = true; else if (!g.s || t.cierre_at > g.s) g.s = t.cierre_at;
    asist.set(k, g);
  }
  for (const g of asist.values()) pr.addRow({ ...g, entrada: hora(g.e), salida: g.abierto ? '' : hora(g.s), estado: 'Presente' });
  // Quienes tenían que trabajar y no marcaron: ausentes (o sin marcar, si es hoy).
  const cajeros = await q(`select u.id, u.nombre, u.dias, u.sucursal_id, s.nombre as sucursal, (u.creado_at at time zone 'America/Argentina/Buenos_Aires')::date::text as alta
    from usuarios u join sucursales s on s.id = u.sucursal_id where u.rol = 'cajero' and u.activo order by s.nombre, u.nombre`);
  const vino = new Set(turnos.map((t) => `${t.fecha}|${t.usuario_id}`));
  const lics = await q(`select usuario_id, tipo, desde::text, hasta::text from licencias where desde <= $2 and hasta >= $1`, [desde, hasta]);
  const listaFeriados = await q(`select fecha::text, nombre, sucursal_id from feriados where fecha between $1 and $2`, [desde, hasta]);
  const feriadoDe = (f: string, sucursalId: number): string | null =>
    (listaFeriados.find((x) => x.fecha === f && x.sucursal_id === sucursalId) ?? listaFeriados.find((x) => x.fecha === f && !x.sucursal_id))?.nombre ?? null;
  const fin = hasta < hoy ? hasta : hoy;
  for (let d = new Date(desde + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= fin; d.setUTCDate(d.getUTCDate() + 1)) {
    const f = d.toISOString().slice(0, 10);
    for (const c of cajeros)
      if (c.alta <= f && !vino.has(`${f}|${c.id}`)) {
        const l = lics.find((x) => x.usuario_id === c.id && x.desde <= f && x.hasta >= f);
        if (l) pr.addRow({ fecha: fechaCorta(f), sucursal: c.sucursal, cajero: c.nombre, entrada: '', salida: '', estado: l.tipo });
        else if (trabaja(c.dias, f) && feriadoDe(f, c.sucursal_id)) pr.addRow({ fecha: fechaCorta(f), sucursal: c.sucursal, cajero: c.nombre, entrada: '', salida: '', estado: `Feriado: ${feriadoDe(f, c.sucursal_id)}` });
        else if (trabaja(c.dias, f)) pr.addRow({ fecha: fechaCorta(f), sucursal: c.sucursal, cajero: c.nombre, entrada: '', salida: '', estado: f === hoy ? 'Sin marcar' : 'Ausente' });
      }
  }
  const res = wb.addWorksheet('Resumen por sucursal');
  res.columns = [{ header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Sucursal', key: 'sucursal', width: 16 }, { header: 'Dirección', key: 'dir', width: 24 }, { header: 'Localidad', key: 'loc', width: 18 }, { header: 'Turnos de caja', key: 'n', width: 15 }, { header: 'Recaudado', key: 'rec', width: 16 }];
  const grupos = new Map<string, any>();
  for (const t of turnos) {
    const k = t.fecha + '|' + t.sucursal_id;
    const g = grupos.get(k) ?? { fecha: fechaCorta(t.fecha), sucursal: t.sucursal, dir: t.direccion, loc: t.localidad, n: 0, rec: 0 };
    if (t.caja_id) { g.n++; g.rec = Math.round((g.rec + recaudado(t)) * 100) / 100; }
    grupos.set(k, g);
  }
  for (const g of grupos.values()) res.addRow(g);
  // Saldo de vacaciones de los años que toca el rango pedido.
  const sv = wb.addWorksheet('Saldo de vacaciones');
  sv.columns = [{ header: 'Año', key: 'anio', width: 8 }, { header: 'Sucursal', key: 'sucursal', width: 16 }, { header: 'Empleado', key: 'nombre', width: 24 }, { header: 'Ingreso', key: 'ingreso', width: 12 },
    { header: 'De años anteriores', key: 'arrastre', width: 18 }, { header: 'Corresponden', key: 'corresponden', width: 14 }, { header: 'Tomados', key: 'usados', width: 10 }, { header: 'Saldo', key: 'saldo', width: 9 }, { header: 'Observación', key: 'obs', width: 48 }];
  for (let a = anioVacaciones(desde); a <= anioVacaciones(hasta); a++)
    for (const c of (await calcularSaldos(a)).saldos)
      sv.addRow({ anio: a, sucursal: c.sucursal ?? '', nombre: c.nombre, ingreso: c.fecha_ingreso ? fechaCorta(c.fecha_ingreso) : '', arrastre: c.arrastre, corresponden: c.corresponden, usados: c.usados, saldo: c.saldo,
        obs: [c.saldo === null ? 'Falta cargar ingreso o días' : c.aMano ? 'Días fijados a mano' : '', c.vencidos > 0 ? `Vencieron ${c.vencidos} días por el tope` : '', c.topePropio ? c.topePropio.charAt(0).toUpperCase() + c.topePropio.slice(1) : ''].filter(Boolean).join('. ') });
  for (const h of [ws, tk, pt, be, pr, sv, res]) {
    h.getRow(1).font = { bold: true };
    h.views = [{ state: 'frozen', ySplit: 1 }];
  }
  for (const k of ['ini', 'conteo', 'cierre', 'rec', 'ts', 'dif']) ws.getColumn(k).numFmt = '#,##0.00';
  res.getColumn('rec').numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
