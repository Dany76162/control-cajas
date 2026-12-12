import { redirect } from 'next/navigation';
import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
import { FormAccion } from '@/componentes/FormAccion';
import { ingresar } from '../acciones';
import { Clave } from '@/componentes/Clave';

export default async function Login({searchParams}:{searchParams:Promise<{compartido?:string}>}) {
  const sp=await searchParams;
  const compartido=typeof sp.compartido==='string'&&/^[a-f0-9-]{36}$/.test(sp.compartido)?sp.compartido:'';
  if (await getSesion()) redirect('/');
  const [{ hay }] = await q<{ hay: boolean }>(`select exists (select 1 from usuarios where rol = 'central') as hay`);
  if (!hay) redirect('/instalar');
  return (
    <section className="panel angosto">
      <h1>Ingresar</h1>
      <FormAccion accion={ingresar} boton="Ingresar">
        {compartido&&<input type="hidden" name="compartido" value={compartido}/> }
        <label htmlFor="usuario">Usuario<input id="usuario" name="usuario" autoComplete="username" autoCapitalize="none" required /></label>
        <label htmlFor="password">Contraseña<Clave id="password" name="password" autoComplete="current-password" required /></label>
      </FormAccion>
    </section>
  );
}
