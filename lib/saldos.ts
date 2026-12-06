import { q, getConfig } from './db';
import { diasCorridos, saldoAcumulado, topeDe } from './vacaciones';

export type Saldo = {
  id: number; nombre: string; sucursal: string | null; fecha_ingreso: string | null;
  arrastre: number | null; corresponden: number | null; usados: number; saldo: number | null; vencidos: number; aMano: boolean; topePropio: string | null;
};

// Saldo de vacaciones de cada cajero activo para un año, con lo acumulado de años anteriores.
export async function calcularSaldos(anio: number): Promise<{ desde: number; tope: number | null; saldos: Saldo[] }> {
  const { vacaciones_desde: desde, vacaciones_tope: tope } = await getConfig();
  const cajeros = await q(`select u.id, u.nombre, u.fecha_ingreso::text, u.vacaciones_dias, u.vacaciones_inicial, u.vacaciones_tope, u.vacaciones_sin_tope, s.nombre as sucursal from usuarios u
    left join sucursales s on s.id = u.sucursal_id where u.rol = 'cajero' and u.activo order by s.nombre nulls last, u.nombre`);
  const tomadas = await q(`select usuario_id, anio, desde::text, hasta::text from licencias where tipo = 'Vacaciones' and anio between $1 and $2`, [Math.min(desde, anio), anio]);
  const saldos = cajeros.map((c) => {
    const porAnio = new Map<number, number>();
    for (const t of tomadas) if (t.usuario_id === c.id) porAnio.set(t.anio, (porAnio.get(t.anio) ?? 0) + diasCorridos(t.desde, t.hasta));
    return { id: c.id, nombre: c.nombre, sucursal: c.sucursal, fecha_ingreso: c.fecha_ingreso, aMano: c.vacaciones_dias !== null,
      topePropio: c.vacaciones_sin_tope ? 'sin tope' : c.vacaciones_tope !== null ? `tope propio de ${c.vacaciones_tope}` : null,
      ...saldoAcumulado(c, porAnio, desde, anio, topeDe(c, tope)) };
  });
  return { desde, tope, saldos };
}
