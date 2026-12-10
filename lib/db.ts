import { Pool, types } from 'pg';

types.setTypeParser(1082, (v) => v); // date como 'YYYY-MM-DD'
types.setTypeParser(1700, (v) => Number(v)); // numeric

const g = globalThis as unknown as { __pool?: Pool };
export const pool: Pool =
  g.__pool ??
  (g.__pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 20_000, // si no hay conexión libre, falla con error en vez de quedar esperando para siempre
  }));

export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(text, params as any[])).rows as T[];
}

export const TZ = 'America/Argentina/Buenos_Aires';
export const HOY_SQL = `(now() at time zone '${TZ}')::date`;

// Columnas calculadas de un turno (alias t): cantidad y suma de tickets no anulados.
export const TICKETS_SQL = `(select count(*)::int from cargas g where g.turno_id = t.id and g.anulada_at is null) as tickets_n,
  (select coalesce(sum(g.monto), 0) from cargas g where g.turno_id = t.id and g.anulada_at is null) as tickets_suma,
  (select count(*)::int from cargas g where g.turno_id = t.id) as tickets_todos,
  (select coalesce(sum(abs(coalesce(k.monto, 0) - coalesce(x.suma, 0))), 0)
     from (select tipo, monto from cierres_tipo where turno_id = t.id) k
     full join (select coalesce(tipo, 'Sin tipo') as tipo, sum(monto) as suma from cargas where turno_id = t.id and anulada_at is null group by 1) x using (tipo)
     where exists (select 1 from cierres_tipo where turno_id = t.id)) as dif_tipos`;

export async function getConfig(): Promise<{ monto_inicial: number; foto_obligatoria: boolean; presente_restringido: boolean; vacaciones_desde: number; vacaciones_tope: number | null; tipos_ticket: string[]; pedir_cantidad: boolean; precios: Record<string, number> }> {
  const r = Object.fromEntries((await q(`select clave, valor from config where clave not like 'logo\\_%'`)).map((x) => [x.clave, x.valor]));
  return { monto_inicial: Number(r.monto_inicial ?? 5000), foto_obligatoria: r.foto_obligatoria === '1', presente_restringido: r.presente_restringido === '1', vacaciones_desde: Number(r.vacaciones_desde ?? new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()).slice(0, 4)),
    vacaciones_tope: r.vacaciones_tope === undefined || r.vacaciones_tope === '' ? null : Number(r.vacaciones_tope), tipos_ticket: leerTipos(r.tipos_ticket ?? ''), pedir_cantidad: r.pedir_cantidad !== '0', precios: leerPrecios(r.precios_ticket) };
}

// Tipos de ticket: texto separado por comas, hasta 8. No se repiten aunque cambien mayúsculas, acentos o espacios,
// y "Sin tipo" queda reservado para los tickets sin tipo.
const sinMarcas = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
export function leerTipos(texto: string): string[] {
  const vistos = new Set<string>(['sin tipo']), tipos: string[] = [];
  for (const crudo of texto.split(/[,\n]/)) {
    const t = crudo.trim().replace(/\s+/g, ' ').slice(0, 30), k = sinMarcas(t);
    if (!t || vistos.has(k)) continue;
    vistos.add(k); tipos.push(t);
  }
  return tipos.slice(0, 8);
}
export type PorTipo = { tipo: string; n: number; suma: number };
// Cantidad y suma de tickets no anulados por tipo, para los turnos que cumplan la condición (alias t).
export async function ticketsPorTipo(condicion: string, params: unknown[]): Promise<PorTipo[]> {
  return q<PorTipo>(`select coalesce(g.tipo, 'Sin tipo') as tipo, count(*)::int as n, sum(g.monto) as suma from cargas g join turnos t on t.id = g.turno_id
    where g.anulada_at is null and ${condicion} group by 1 order by 3 desc`, params);
}

export type CierreTipo = { tipo: string; n: number; suma: number; contado: number | null };
// Por cada tipo de un turno: tickets cargados y lo contado al cierre (null si todavía no se cerró por tipo).
// Los tipos son los de la configuración más los que ya tenga el turno en sus tickets o en su cierre.
export async function cierrePorTipo(turnoId: number, tipos: string[]): Promise<CierreTipo[]> {
  const tk = await ticketsPorTipo('t.id = $1', [turnoId]);
  const ci = await q<{ tipo: string; monto: number }>(`select tipo, monto from cierres_tipo where turno_id = $1`, [turnoId]);
  const todos = [...new Set([...tipos, ...tk.map((x) => x.tipo), ...ci.map((x) => x.tipo)])];
  return todos.map((tipo) => {
    const a = tk.find((x) => x.tipo === tipo), b = ci.find((x) => x.tipo === tipo);
    return { tipo, n: a?.n ?? 0, suma: a?.suma ?? 0, contado: b ? b.monto : null };
  });
}

// Pago por boleta de cada tipo (lo que la empresa le paga al empleado), guardado como JSON en la configuración.
export function leerPrecios(texto: string | undefined): Record<string, number> {
  try {
    const o = JSON.parse(texto || '{}');
    return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' && v > 0)) as Record<string, number>;
  } catch { return {}; }
}

export type BoletasFila = { usuario_id: number; nombre: string; sucursal: string | null; tipo: string; n: number; suma: number };
// Boletas (tickets no anulados) por empleado y tipo en un rango de fechas. Con usuarioId, solo las de ese empleado.
export async function boletas(desde: string, hasta: string, usuarioId?: number): Promise<BoletasFila[]> {
  // Se decide turno por turno: si el turno tiene boletas declaradas al cierre, valen esas. Si no tiene (turnos de antes de que
  // existiera la declaración, o cerrados sin ella), cada ticket cuenta como una boleta. Un turno todavía abierto, cuando la
  // cantidad se pide al cierre, cuenta 0 hasta que se cierre.
  const declarada = (await q(`select valor from config where clave = 'pedir_cantidad'`))[0]?.valor !== '0';
  return q<BoletasFila>(`with tk as (
      select t.id as turno, coalesce(g.tipo, 'Sin tipo') as tipo, count(*)::int as n, sum(g.monto) as suma
      from cargas g join turnos t on t.id = g.turno_id where g.anulada_at is null and t.fecha between $1 and $2 group by 1, 2),
    bt as (select t.id as turno, b.tipo, b.cantidad from boletas_turno b join turnos t on t.id = b.turno_id where t.fecha between $1 and $2),
    z as (select turno, tipo, coalesce(tk.suma, 0) as suma,
        case when exists (select 1 from boletas_turno x where x.turno_id = turno) then coalesce(bt.cantidad, 0)
             when $4 and (select cierre_at from turnos where id = turno) is null then 0
             else coalesce(tk.n, 0) end as n
      from tk full join bt using (turno, tipo))
    select u.id as usuario_id, u.nombre, s.nombre as sucursal, z.tipo, sum(z.n)::int as n, sum(z.suma) as suma
    from z join turnos t on t.id = z.turno join usuarios u on u.id = t.usuario_id left join sucursales s on s.id = u.sucursal_id
    where ($3::int is null or u.id = $3) group by u.id, u.nombre, s.nombre, z.tipo having sum(z.n) > 0 or sum(z.suma) > 0 order by u.nombre, z.tipo`, [desde, hasta, usuarioId ?? null, declarada]);
}
// Boletas declaradas al cierre de un turno, por tipo.
export async function boletasTurno(turnoId: number): Promise<Record<string, number>> {
  return Object.fromEntries((await q(`select tipo, cantidad from boletas_turno where turno_id = $1`, [turnoId])).map((x) => [x.tipo, x.cantidad]));
}
export type BoletasEmpleado = { usuario_id: number; nombre: string; sucursal: string | null; porTipo: Record<string, { n: number; suma: number }>; n: number; suma: number; pago: number };
// Agrupa por empleado, con el total de boletas, el monto y lo que corresponde pagarle según el precio de cada tipo.
export function boletasPorEmpleado(filas: BoletasFila[], precios: Record<string, number>): BoletasEmpleado[] {
  const m = new Map<number, BoletasEmpleado>();
  for (const f of filas) {
    const e = m.get(f.usuario_id) ?? { usuario_id: f.usuario_id, nombre: f.nombre, sucursal: f.sucursal, porTipo: {}, n: 0, suma: 0, pago: 0 };
    e.porTipo[f.tipo] = { n: f.n, suma: f.suma };
    e.n += f.n; e.suma = Math.round((e.suma + f.suma) * 100) / 100; e.pago = Math.round((e.pago + f.n * (precios[f.tipo] ?? 0)) * 100) / 100;
    m.set(f.usuario_id, e);
  }
  return [...m.values()];
}
