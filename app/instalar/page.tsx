import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { FormAccion } from '@/componentes/FormAccion';
import { instalar } from '../acciones';
import { Clave } from '@/componentes/Clave';

export const dynamic = 'force-dynamic';

export default async function Instalar() {
  const [{ hay }] = await q<{ hay: boolean }>(`select exists (select 1 from usuarios where rol = 'central') as hay`);
  if (hay) redirect('/login');
  return (
    <section className="panel angosto">
      <h1>Instalación</h1>
      <p>El sistema está funcionando. Creá el usuario de la central: es el que ve todas las sucursales y administra cajas y empleados.</p>
      <FormAccion accion={instalar} boton="Crear usuario y entrar">
        <label htmlFor="nombre">Nombre<input id="nombre" name="nombre" autoComplete="name" required /></label>
        <label htmlFor="usuario">Usuario<input id="usuario" name="usuario" autoComplete="username" autoCapitalize="none" required /></label>
        <label htmlFor="password">Contraseña (8 caracteres o más)<Clave id="password" name="password" autoComplete="new-password" minLength={8} required /></label>
        <label htmlFor="password2">Repetir la contraseña<Clave id="password2" name="password2" autoComplete="new-password" minLength={8} required /></label>
      </FormAccion>
    </section>
  );
}
