import { q } from '@/lib/db';
import { hashEquipo, equipoActual } from '@/lib/equipo';
import { FormAccion } from '@/componentes/FormAccion';
import { habilitarEquipo } from '../../acciones';

export default async function Habilitar({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (token === 'listo') {
    const e = await equipoActual();
    return (
      <section className="panel angosto">
        <h1>{e ? 'Equipo habilitado' : 'Equipo sin habilitar'}</h1>
        {e ? <p>Este equipo quedó habilitado como <b>{e.nombre}</b> de <b>{e.sucursal}</b>. Desde acá ya se puede marcar presente.</p> : <p>Este equipo no está habilitado. Pedile un enlace a la central.</p>}
        <p><a href="/login">Ir al ingreso</a></p>
      </section>
    );
  }
  const [e] = await q(
    `select e.nombre, s.nombre as sucursal, s.direccion, s.localidad from equipos e join sucursales s on s.id = e.sucursal_id
     where e.enlace_hash = $1 and e.enlace_expira_at > now() and e.revocado_at is null`, [hashEquipo(token)]);
  if (!e)
    return (
      <section className="panel angosto">
        <h1>Enlace vencido</h1>
        <p>Este enlace venció o ya se usó. Pedile uno nuevo a la central.</p>
      </section>
    );
  return (
    <section className="panel angosto">
      <h1>Habilitar este equipo</h1>
      <p>Vas a habilitar este equipo como <b>{e.nombre}</b> de <b>{e.sucursal}</b> ({e.direccion}, {e.localidad}) para marcar presente.</p>
      <p className="ayuda">Hacelo solo en la computadora de la sucursal. El enlace sirve una única vez.</p>
      <FormAccion accion={habilitarEquipo} boton="Habilitar este equipo">
        <input type="hidden" name="token" value={token} />
      </FormAccion>
    </section>
  );
}
