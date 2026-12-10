import { minutosAR } from './fecha';

// Regla del conteo del mediodía: un turno abierto antes de las 13:00 debe tener conteo cargado a las 13:30.
export const CONTEO_APERTURA_ANTES = 13 * 60;
export const CONTEO_LIMITE = 13 * 60 + 30;
const GRACIA_SIN_CAJA_MS = 15 * 60 * 1000;

export type Turno = {
  id: number; fecha: string; usuario_id: number; sucursal_id: number; caja_id: number | null;
  presente_at: Date; apertura_at: Date | null; monto_inicial: number | null;
  conteo_at: Date | null; monto_conteo: number | null; cierre_at: Date | null; monto_cierre: number | null;
  cajero?: string; numero?: number | null; tickets_n?: number; tickets_suma?: number; tickets_todos?: number; dif_tipos?: number;
};
export type Estado = { tono: 'ok' | 'warn' | 'crit' | 'idle'; texto: string; pendiente: boolean };

// Si el turno tiene tickets cargados, lo recaudado es su suma. Si no, lo que declaró el cajero.
// "Tuvo tickets" cuenta también los anulados: si se anulan todos, lo recaudado es 0 y el cierre queda con diferencia a la vista.
const tuvoTickets = (t: Turno) => !!(t.tickets_n || t.tickets_todos);
export function recaudado(t: Turno): number {
  if (tuvoTickets(t)) return t.tickets_suma ?? 0;
  return t.monto_cierre ?? t.monto_conteo ?? 0;
}
// Diferencia entre el total declarado al cierre y la suma de tickets (null si no aplica).
export function diferencia(t: Turno): number | null {
  if (!t.cierre_at || !tuvoTickets(t) || t.monto_cierre === null) return null;
  return Math.round((t.monto_cierre - (t.tickets_suma ?? 0)) * 100) / 100;
}

// Hay diferencia si el total no coincide o, con cierre por tipo, si algún tipo no coincide (aunque se compensen entre sí).
export function conDiferencia(t: Turno): boolean {
  return !!diferencia(t) || (!!t.cierre_at && tuvoTickets(t) && !!t.dif_tipos);
}

export function estadoTurno(t: Turno, hoy: string, ahora: Date = new Date()): Estado {
  if (t.cierre_at) {
    if (conDiferencia(t)) return { tono: 'warn', texto: 'Cerrado con diferencia', pendiente: true };
    return { tono: 'idle', texto: t.caja_id ? 'Cerrado' : 'Salida registrada', pendiente: false };
  }
  if (t.fecha < hoy) return { tono: 'crit', texto: 'Sin cerrar', pendiente: true };
  if (!t.caja_id) {
    return ahora.getTime() - t.presente_at.getTime() > GRACIA_SIN_CAJA_MS
      ? { tono: 'warn', texto: 'Presente sin caja', pendiente: true }
      : { tono: 'ok', texto: 'Presente', pendiente: false };
  }
  if (!t.conteo_at && t.apertura_at && minutosAR(t.apertura_at) < CONTEO_APERTURA_ANTES && minutosAR(ahora) >= CONTEO_LIMITE)
    return { tono: 'warn', texto: 'Falta conteo', pendiente: true };
  return { tono: 'ok', texto: 'Abierta', pendiente: false };
}
