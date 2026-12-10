import ExcelJS from 'exceljs';
import { q, TICKETS_SQL } from './db';
import { hoyAR, fechaCorta, diaHora } from './fecha';
import { recaudado, diferencia, type Turno, conDiferencia } from './estado';
import { trabaja } from './dias';
import { getMarca, NOMBRE_APP } from './marca';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function esMes(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}
export function nombreMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1]} de ${a}`;
}
export function mesAnterior(hoy: string = hoyAR()): string {
  const [a, m] = hoy.split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}
function rango(mes: string): { desde: string; hasta: string } {
  const [a, m] = mes.split('-').map(Number);
  return { desde: `${mes}-01`, hasta: `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}` };
}

export type FilaSucursal = { id: number; sucursal: string; direccion: string; localidad: string; dias: number; turnos: number; tickets: number; recaudado: number; conDiferencia: number; sumaDiferencias: number; sinCerrar: number };
export type FilaPersonal = { id: number; nombre: string; sucursal: string; debia: number; trabajados: number; ausencias: number; vacaciones: number; medica: number; otras: number; feriados: number; horas: number };
export type Informe = {
  mes: string; desde: string; hasta: string; parcial: boolean;
  sucursales: FilaSucursal[]; porDia: { fecha: string; sucursal: string; turnos: number; recaudado: number }[]; personal: FilaPersonal[];
  licencias: { nombre: string; sucursal: string; tipo: string; desde: string; hasta: string; dias: number; nota: string }[];
  diferencias: { fecha: string; sucursal: string; caja: number | null; cajero: string; tickets: number; cierre: number; diferencia: number; detalle: string }[];
  correcciones: { cuando: Date; fecha: string; sucursal: string; caja: number | null; cajero: string; campo: string; anterior: number | null; nuevo: number | null; motivo: string; quien: string }[];
  total: { recaudado: number; turnos: number; tickets: number; conDiferencia: number; sumaDiferencias: number };
  porTipo: { sucursal: string; tipo: string; n: number; suma: number }[];
};

const CAMPOS: Record<string, string> = { monto_inicial: 'Cambio inicial', monto_conteo: 'Conteo del mediodía', monto_cierre: 'Total de cierre' };
const redondo = (n: number) => Math.round(n * 100) / 100;

// Junta todo lo del mes que le sirve al contador: recaudación por sucursal y por día, personal, licencias,
// diferencias de caja y correcciones. Si el mes no terminó, cuenta hasta hoy.
export async function datosInforme(mes: string): Promise<Informe> {
  const { desde, hasta } = rango(mes);
  const hoy = hoyAR();
  const fin = hasta < hoy ? hasta : hoy;
  const turnos = await q<Turno & { sucursal: string; direccion: string; localidad: string; cajero: string }>(
    `select t.*, ${TICKETS_SQL}, u.nombre as cajero, c.numero, s.nombre as sucursal, s.direccion, s.localidad from turnos t
     join usuarios u on u.id = t.usuario_id join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id
     where t.fecha between $1 and $2 order by t.fecha, s.nombre, c.numero nulls last, t.presente_at`, [desde, hasta]);

  const sucs = new Map<number, FilaSucursal & { fechas: Set<string> }>();
  const dias = new Map<string, { fecha: string; sucursal: string; turnos: number; recaudado: number }>();
  const diferencias: Informe['diferencias'] = [];
  // Cierres por tipo que no coinciden con sus tickets, para explicar cada diferencia.
  const detalleDif = new Map<number, string>();
  const contadoTipo = await q<{ turno_id: number; tipo: string; monto: number }>(
    `select k.turno_id, k.tipo, k.monto from cierres_tipo k join turnos t on t.id = k.turno_id where t.fecha between $1 and $2`, [desde, hasta]);
  const ticketsTipo = await q<{ turno_id: number; tipo: string; suma: number }>(
    `select g.turno_id, coalesce(g.tipo, 'Sin tipo') as tipo, sum(g.monto) as suma from cargas g join turnos t on t.id = g.turno_id
     where g.anulada_at is null and t.fecha between $1 and $2 group by 1, 2`, [desde, hasta]);
  for (const turnoId of new Set(contadoTipo.map((x) => x.turno_id))) {
    const tipos = [...new Set([...contadoTipo, ...ticketsTipo].filter((x) => x.turno_id === turnoId).map((x) => x.tipo))].sort();
    const partes: string[] = [];
    for (const tipo of tipos) {
      const d = redondo((contadoTipo.find((x) => x.turno_id === turnoId && x.tipo === tipo)?.monto ?? 0) - (ticketsTipo.find((x) => x.turno_id === turnoId && x.tipo === tipo)?.suma ?? 0));
      if (d) partes.push(`${tipo}: ${d > 0 ? 'sobran' : 'faltan'} ${Math.abs(d)}`);
    }
    if (partes.length) detalleDif.set(turnoId, partes.join('; '));
  }
  for (const t of turnos) {
    const s = sucs.get(t.sucursal_id) ?? { id: t.sucursal_id, sucursal: t.sucursal, direccion: t.direccion, localidad: t.localidad, dias: 0, turnos: 0, tickets: 0, recaudado: 0, conDiferencia: 0, sumaDiferencias: 0, sinCerrar: 0, fechas: new Set<string>() };
    sucs.set(t.sucursal_id, s);
    if (!t.caja_id) continue;
    const k = `${t.fecha}|${t.sucursal_id}`;
    const d = dias.get(k) ?? { fecha: t.fecha, sucursal: t.sucursal, turnos: 0, recaudado: 0 };
    dias.set(k, d);
    const rec = recaudado(t), dif = diferencia(t);
    s.fechas.add(t.fecha); s.turnos++; s.tickets += t.tickets_n ?? 0; s.recaudado += rec;
    d.turnos++; d.recaudado += rec;
    if (!t.cierre_at && t.fecha < hoy) s.sinCerrar++;
    if (conDiferencia(t)) {
      s.conDiferencia++; s.sumaDiferencias += dif ?? 0;
      diferencias.push({ fecha: t.fecha, sucursal: t.sucursal, caja: t.numero ?? null, cajero: t.cajero, tickets: t.tickets_suma ?? 0, cierre: t.monto_cierre ?? 0, diferencia: dif ?? 0, detalle: detalleDif.get(t.id) ?? '' });
    }
  }
  const sucursales = [...sucs.values()].map(({ fechas, ...s }) => ({ ...s, dias: fechas.size, recaudado: redondo(s.recaudado), sumaDiferencias: redondo(s.sumaDiferencias) })).sort((a, b) => a.sucursal.localeCompare(b.sucursal));

  // Personal: empleados activos con sucursal, más cualquiera que haya trabajado en el mes.
  const empleados = await q(`select u.id, u.nombre, u.dias, u.sucursal_id, u.activo, coalesce(s.nombre, '') as sucursal, (u.creado_at at time zone 'America/Argentina/Buenos_Aires')::date::text as alta
    from usuarios u left join sucursales s on s.id = u.sucursal_id
    where u.rol = 'cajero' and ((u.activo and u.sucursal_id is not null) or exists (select 1 from turnos t where t.usuario_id = u.id and t.fecha between $1 and $2))
    order by s.nombre nulls last, u.nombre`, [desde, hasta]);
  const lics = await q(`select l.usuario_id, l.tipo, l.desde::text, l.hasta::text, coalesce(l.nota, '') as nota, u.nombre, coalesce(s.nombre, '') as sucursal
    from licencias l join usuarios u on u.id = l.usuario_id left join sucursales s on s.id = u.sucursal_id
    where l.desde <= $2 and l.hasta >= $1 order by l.desde, u.nombre`, [desde, hasta]);
  const feriados = await q(`select fecha::text, sucursal_id from feriados where fecha between $1 and $2`, [desde, hasta]);
  const esFeriado = (f: string, suc: number | null) => feriados.some((x) => x.fecha === f && (!x.sucursal_id || x.sucursal_id === suc));
  const vino = new Map<number, Set<string>>(), ms = new Map<number, number>();
  for (const t of turnos) {
    vino.set(t.usuario_id, (vino.get(t.usuario_id) ?? new Set<string>()).add(t.fecha));
    // Un turno cerrado otro día (olvido, o cierre desde la central) cuenta horas solo hasta el final de su propio día.
    if (t.cierre_at) {
      const finDia = new Date(`${t.fecha}T23:59:59-03:00`).getTime();
      ms.set(t.usuario_id, (ms.get(t.usuario_id) ?? 0) + Math.max(0, Math.min(t.cierre_at.getTime(), finDia) - t.presente_at.getTime()));
    }
  }
  const fechas: string[] = [];
  for (let d = new Date(desde + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= fin; d.setUTCDate(d.getUTCDate() + 1)) fechas.push(d.toISOString().slice(0, 10));
  const personal: FilaPersonal[] = empleados.map((e) => {
    const f: FilaPersonal = { id: e.id, nombre: e.nombre, sucursal: e.sucursal, debia: 0, trabajados: vino.get(e.id)?.size ?? 0, ausencias: 0, vacaciones: 0, medica: 0, otras: 0, feriados: 0, horas: Math.round((ms.get(e.id) ?? 0) / 360000) / 10 };
    // A un empleado dado de baja no se le cuentan ausencias después de su último día trabajado.
    const ultimo = e.activo ? null : [...(vino.get(e.id) ?? [])].sort().pop() ?? '';
    for (const dia of fechas) {
      if (dia < e.alta || (ultimo !== null && dia > ultimo)) continue;
      const l = lics.find((x) => x.usuario_id === e.id && x.desde <= dia && x.hasta >= dia);
      if (l) { if (l.tipo === 'Vacaciones') f.vacaciones++; else if (l.tipo === 'Licencia médica') f.medica++; else f.otras++; continue; }
      if (!trabaja(e.dias, dia)) continue;
      if (esFeriado(dia, e.sucursal_id)) { f.feriados++; continue; }
      f.debia++;
      if (!vino.get(e.id)?.has(dia) && dia < hoy) f.ausencias++;
    }
    return f;
  });
  const licencias = lics.map((l) => {
    const a = l.desde < desde ? desde : l.desde, b = l.hasta > hasta ? hasta : l.hasta;
    return { nombre: l.nombre, sucursal: l.sucursal, tipo: l.tipo, desde: l.desde, hasta: l.hasta, dias: Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1, nota: l.nota };
  });
  const correcciones = (await q(`select k.creado_at as cuando, t.fecha::text as fecha, s.nombre as sucursal, c.numero as caja, u.nombre as cajero, k.campo, k.anterior, k.nuevo, k.motivo, a.nombre as quien
    from correcciones k join turnos t on t.id = k.turno_id join sucursales s on s.id = t.sucursal_id join usuarios u on u.id = t.usuario_id
    join usuarios a on a.id = k.usuario_id left join cajas c on c.id = t.caja_id where t.fecha between $1 and $2 order by k.creado_at`, [desde, hasta]))
    .map((k) => ({ ...k, campo: CAMPOS[k.campo] ?? (k.campo.startsWith('cierre:') ? `Cierre de ${k.campo.slice(7)}` : k.campo.startsWith('boletas:') ? `Cantidad de boletas de ${k.campo.slice(8)}` : k.campo) }));
  const porTipo = await q<{ sucursal: string; tipo: string; n: number; suma: number }>(
    `select s.nombre as sucursal, coalesce(g.tipo, 'Sin tipo') as tipo, count(*)::int as n, sum(g.monto) as suma from cargas g join turnos t on t.id = g.turno_id
     join sucursales s on s.id = t.sucursal_id where g.anulada_at is null and t.fecha between $1 and $2 group by 1, 2 order by 1, 2`, [desde, hasta]);
  const suma = (f: (s: FilaSucursal) => number) => redondo(sucursales.reduce((n, s) => n + f(s), 0));
  return {
    mes, desde, hasta, parcial: hoy <= hasta, sucursales, porDia: [...dias.values()].map((d) => ({ ...d, recaudado: redondo(d.recaudado) })), personal, licencias, diferencias, correcciones, porTipo,
    total: { recaudado: suma((s) => s.recaudado), turnos: suma((s) => s.turnos), tickets: suma((s) => s.tickets), conDiferencia: suma((s) => s.conDiferencia), sumaDiferencias: suma((s) => s.sumaDiferencias) },
  };
}

export function archivoInforme(mes: string): string { return `informe_contador_${mes}.xlsx`; }

export async function construirInforme(mes: string): Promise<Buffer> {
  const [i, marca] = await Promise.all([datosInforme(mes), getMarca()]);
  const wb = new ExcelJS.Workbook();
  const plata = '#,##0.00';
  const r = wb.addWorksheet('Resumen');
  r.columns = [{ width: 26 }, { width: 26 }, { width: 18 }, { width: 14 }, { width: 14 }, { width: 10 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 12 }];
  r.addRow([marca.empresa || NOMBRE_APP]).font = { bold: true, size: 14 };
  r.addRow([`Informe mensual: ${nombreMes(mes)}`]).font = { bold: true };
  r.addRow([`Período: ${fechaCorta(i.desde)} al ${fechaCorta(i.hasta)}${i.parcial ? ' (mes en curso: datos hasta hoy)' : ''}`]);
  r.addRow([`Generado el ${diaHora(new Date())}`]);
  r.addRow([]);
  r.addRow(['Recaudación por sucursal']).font = { bold: true };
  r.addRow(['Sucursal', 'Dirección', 'Localidad', 'Días con caja', 'Turnos de caja', 'Tickets', 'Recaudado', 'Turnos con diferencia', 'Suma de diferencias', 'Sin cerrar']).font = { bold: true };
  for (const s of i.sucursales) r.addRow([s.sucursal, s.direccion, s.localidad, s.dias, s.turnos, s.tickets, s.recaudado, s.conDiferencia, s.sumaDiferencias, s.sinCerrar]);
  r.addRow(['Total', '', '', '', i.total.turnos, i.total.tickets, i.total.recaudado, i.total.conDiferencia, i.total.sumaDiferencias, '']).font = { bold: true };
  r.getColumn(7).numFmt = plata; r.getColumn(9).numFmt = plata;
  r.addRow([]);
  if (i.porTipo.some((x) => x.tipo !== 'Sin tipo')) {
    r.addRow(['Tickets por tipo']).font = { bold: true };
    r.addRow(['Sucursal', 'Tipo', '', '', '', 'Tickets', 'Monto']).font = { bold: true };
    for (const x of i.porTipo) r.addRow([x.sucursal, x.tipo, '', '', '', x.n, x.suma]);
    const tipos = [...new Set(i.porTipo.map((x) => x.tipo))];
    for (const tp of tipos) r.addRow([`Total ${tp}`, '', '', '', '', i.porTipo.filter((x) => x.tipo === tp).reduce((n, x) => n + x.n, 0), redondo(i.porTipo.filter((x) => x.tipo === tp).reduce((n, x) => n + x.suma, 0))]).font = { bold: true };
    r.addRow([]);
  }
  r.addRow(['Recaudado es el dinero cobrado en las cajas. No descuenta rendiciones ni incluye sueldos, gastos o comisiones.']).font = { italic: true };

  const hoja = (nombre: string, columnas: Partial<ExcelJS.Column>[]) => {
    const h = wb.addWorksheet(nombre);
    h.columns = columnas;
    h.getRow(1).font = { bold: true };
    h.views = [{ state: 'frozen', ySplit: 1 }];
    return h;
  };
  const d = hoja('Recaudación por día', [{ header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Sucursal', key: 'sucursal', width: 24 }, { header: 'Turnos de caja', key: 'turnos', width: 15 }, { header: 'Recaudado', key: 'recaudado', width: 16 }]);
  for (const x of i.porDia) d.addRow({ ...x, fecha: fechaCorta(x.fecha) });
  d.getColumn('recaudado').numFmt = plata;
  const p = hoja('Personal', [{ header: 'Sucursal', key: 'sucursal', width: 22 }, { header: 'Empleado', key: 'nombre', width: 26 }, { header: 'Días que debía trabajar', key: 'debia', width: 22 }, { header: 'Días trabajados', key: 'trabajados', width: 16 },
    { header: 'Ausencias', key: 'ausencias', width: 11 }, { header: 'Vacaciones (días)', key: 'vacaciones', width: 17 }, { header: 'Licencia médica (días)', key: 'medica', width: 21 }, { header: 'Otras licencias (días)', key: 'otras', width: 21 },
    { header: 'Feriados', key: 'feriados', width: 10 }, { header: 'Horas registradas', key: 'horas', width: 17 }]);
  for (const x of i.personal) p.addRow(x);
  const l = hoja('Licencias', [{ header: 'Empleado', key: 'nombre', width: 26 }, { header: 'Sucursal', key: 'sucursal', width: 22 }, { header: 'Tipo', key: 'tipo', width: 22 }, { header: 'Desde', key: 'desde', width: 12 }, { header: 'Hasta', key: 'hasta', width: 12 }, { header: 'Días en el mes', key: 'dias', width: 15 }, { header: 'Nota', key: 'nota', width: 40 }]);
  for (const x of i.licencias) l.addRow({ ...x, desde: fechaCorta(x.desde), hasta: fechaCorta(x.hasta) });
  const f = hoja('Diferencias de caja', [{ header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Sucursal', key: 'sucursal', width: 22 }, { header: 'Caja', key: 'caja', width: 7 }, { header: 'Cajero', key: 'cajero', width: 26 }, { header: 'Suma de tickets', key: 'tickets', width: 16 }, { header: 'Total contado al cierre', key: 'cierre', width: 22 }, { header: 'Diferencia', key: 'diferencia', width: 14 }, { header: 'Detalle por tipo', key: 'detalle', width: 50 }]);
  for (const x of i.diferencias) f.addRow({ ...x, fecha: fechaCorta(x.fecha) });
  for (const k of ['tickets', 'cierre', 'diferencia']) f.getColumn(k).numFmt = plata;
  const c = hoja('Correcciones', [{ header: 'Corregido el', key: 'cuando', width: 22 }, { header: 'Fecha del turno', key: 'fecha', width: 15 }, { header: 'Sucursal', key: 'sucursal', width: 22 }, { header: 'Caja', key: 'caja', width: 7 }, { header: 'Cajero', key: 'cajero', width: 26 },
    { header: 'Dato corregido', key: 'campo', width: 20 }, { header: 'Valor anterior', key: 'anterior', width: 15 }, { header: 'Valor nuevo', key: 'nuevo', width: 15 }, { header: 'Motivo', key: 'motivo', width: 40 }, { header: 'Corrigió', key: 'quien', width: 22 }]);
  for (const x of i.correcciones) c.addRow({ ...x, cuando: diaHora(x.cuando), fecha: fechaCorta(x.fecha) });
  for (const k of ['anterior', 'nuevo']) c.getColumn(k).numFmt = plata;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
