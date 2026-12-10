import { redirect } from 'next/navigation';
import { getSesion, hayPaso2 } from '@/lib/auth';
import { FormAccion } from '@/componentes/FormAccion';
import { ingresarCodigo, cancelarCodigo } from '../../acciones';

// Segundo paso del ingreso: solo se llega acá después de escribir bien la contraseña.
export default async function Codigo() {
  if (await getSesion()) redirect('/');
  if (!(await hayPaso2())) redirect('/login');
  return (
    <section className="panel angosto">
      <h1>Código del celular</h1>
      <p className="ayuda">Abrí la app de códigos en tu celular (Google Authenticator o la que hayas usado) y escribí los 6 números que muestra ahora.</p>
      <FormAccion accion={ingresarCodigo} boton="Entrar">
        <label htmlFor="codigo">Código de 6 números<input id="codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} autoFocus required className="codigo" /></label>
      </FormAccion>
      <form action={cancelarCodigo}><button className="btn sec chico">Volver al inicio</button></form>
      <p className="ayuda">¿No tenés el celular? Otro usuario de la central puede quitarte el segundo paso desde Administración.</p>
    </section>
  );
}
