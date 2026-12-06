import { redirect } from 'next/navigation';
import { getSesion } from '@/lib/auth';
import { FormAccion } from '@/componentes/FormAccion';
import { ingresar } from '../acciones';

export default async function Login() {
  if (await getSesion()) redirect('/');
  return (
    <section className="panel angosto">
      <h1>Ingresar</h1>
      <FormAccion accion={ingresar} boton="Ingresar">
        <label htmlFor="usuario">Usuario<input id="usuario" name="usuario" autoComplete="username" autoCapitalize="none" required /></label>
        <label htmlFor="password">Contraseña<input id="password" name="password" type="password" autoComplete="current-password" required /></label>
      </FormAccion>
    </section>
  );
}
