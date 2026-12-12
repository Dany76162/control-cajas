import { q, HOY_SQL } from './db';
import { equipoActual } from './equipo';
import type { Usuario } from './auth';

export async function sucursalTransferencia(u: Usuario): Promise<{ id: number; nombre: string } | null> {
  const [turno] = await q<{ id: number; nombre: string }>(
    'select s.id, s.nombre from turnos t join sucursales s on s.id=t.sucursal_id where t.usuario_id=$1 and t.fecha='+HOY_SQL+' and t.cierre_at is null and s.activa order by t.id desc limit 1', [u.id]);
  if (turno) return turno;
  const equipo = await equipoActual();
  const id = equipo?.sucursal_id ?? u.sucursal_id;
  if (id) {
    const [s] = await q<{ id: number; nombre: string }>('select id,nombre from sucursales where id=$1 and activa',[id]);
    if (s) return s;
  }
  return null;
}
