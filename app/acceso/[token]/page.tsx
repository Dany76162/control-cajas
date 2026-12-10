import { createHash } from 'crypto';
import { q } from '@/lib/db';
import { FormAccion } from '@/componentes/FormAccion';
import { activarAcceso } from '../../acciones';
import { Clave } from '@/componentes/Clave';

export default async function Acceso({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [u] = await q(
    `select u.nombre, u.usuario from invitaciones i join usuarios u on u.id = i.usuario_id
     where i.token_hash = $1 and i.usada_at is null and i.expira_at > now() and u.activo`,
    [createHash('sha256').update(token).digest('hex')]);
  if (!u)
    return (
      <section className="panel angosto">
        <h1>Enlace vencido</h1>
        <p>Este enlace venció o ya se usó. Pedile uno nuevo a la central. Si ya elegiste tu contraseña, <a href="/login">ingresá con tu usuario</a>.</p>
      </section>
    );
  return (
    <section className="panel angosto">
      <h1>Hola, {u.nombre}</h1>
      <p>Tu usuario es <b>{u.usuario}</b>. Elegí una contraseña para ingresar.</p>
      <FormAccion accion={activarAcceso} boton="Guardar e ingresar">
        <input type="hidden" name="token" value={token} />
        <label htmlFor="password">Contraseña (8 caracteres o más)<Clave id="password" name="password" autoComplete="new-password" minLength={8} required /></label>
        <label htmlFor="password2">Repetí la contraseña<Clave id="password2" name="password2" autoComplete="new-password" minLength={8} required /></label>
      </FormAccion>
    </section>
  );
}
