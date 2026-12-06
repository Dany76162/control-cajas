import { Pool, types } from 'pg';

types.setTypeParser(1082, (v) => v); // date como 'YYYY-MM-DD'
types.setTypeParser(1700, (v) => Number(v)); // numeric

const g = globalThis as unknown as { __pool?: Pool };
export const pool: Pool =
  g.__pool ??
  (g.__pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
  }));

export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(text, params as any[])).rows as T[];
}

export const TZ = 'America/Argentina/Buenos_Aires';
export const HOY_SQL = `(now() at time zone '${TZ}')::date`;

// Columnas calculadas de un turno (alias t): cantidad y suma de tickets no anulados.
export const TICKETS_SQL = `(select count(*)::int from cargas g where g.turno_id = t.id and g.anulada_at is null) as tickets_n,
  (select coalesce(sum(g.monto), 0) from cargas g where g.turno_id = t.id and g.anulada_at is null) as tickets_suma`;

export async function getConfig(): Promise<{ monto_inicial: number; foto_obligatoria: boolean; presente_restringido: boolean; vacaciones_desde: number; vacaciones_tope: number | null }> {
  const r = Object.fromEntries((await q(`select clave, valor from config where clave not like 'logo\\_%'`)).map((x) => [x.clave, x.valor]));
  return { monto_inicial: Number(r.monto_inicial ?? 5000), foto_obligatoria: r.foto_obligatoria === '1', presente_restringido: r.presente_restringido === '1', vacaciones_desde: Number(r.vacaciones_desde ?? new Date().getFullYear()),
    vacaciones_tope: r.vacaciones_tope === undefined || r.vacaciones_tope === '' ? null : Number(r.vacaciones_tope) };
}
