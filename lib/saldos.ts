import { q } from './db';
import { diasPorAntiguedad, diasCorridos } from './vacaciones';

export type Saldo = {
  id: number; nombre: string; sucursal: string | null; fecha_ingreso: string | null;
  corresponden: number | null; usados: number; saldo: number | null; aMano: boolean;
};

// Saldo de vacaciones de cada cajero activo para un año.
export async function calcularSaldos(anio: number): Promise<Saldo[]> {
  const cajeros = await q(`select u.id, u.nombre, u.fecha_ingreso::text, u.vacaciones_dias, s.nombre as sucursal from usuarios u
    left join sucursales s on s.id = u.sucursal_id where u.rol = 'cajero' and u.activo order by s.nombre nulls last, u.nombre`);
  const tomadas = await q(`select usuario_id, desde::text, hasta::text from licencias where tipo = 'Vacaciones' and anio = $1`, [anio]);
  return cajeros.map((c) => {
    const corresponden: number | null = c.vacaciones_dias ?? diasPorAntiguedad(c.fecha_ingreso, anio);
    const usados = tomadas.filter((t) => t.usuario_id === c.id).reduce((a, t) => a + diasCorridos(t.desde, t.hasta), 0);
    return { id: c.id, nombre: c.nombre, sucursal: c.sucursal, fecha_ingreso: c.fecha_ingreso, corresponden, usados,
      saldo: corresponden === null ? null : corresponden - usados, aMano: c.vacaciones_dias !== null };
  });
}
