'use client';

import { useActionState, type ReactNode } from 'react';

type Resultado = { error?: string; ok?: string } | null;

export function FormAccion({ accion, children, boton, clase, secundario }: {
  accion: (prev: Resultado, f: FormData) => Promise<Resultado>;
  children?: ReactNode; boton: string; clase?: string; secundario?: boolean;
}) {
  const [estado, formAction, pendiente] = useActionState(accion, null);
  return (
    <form action={formAction} className={clase ?? 'form'}>
      {children}
      <button className={secundario ? 'btn sec' : 'btn'} disabled={pendiente}>{pendiente ? 'Guardando…' : boton}</button>
      {estado?.error && <p className="err" role="alert">{estado.error}</p>}
      {estado?.ok && <p className="okmsg" role="status">{estado.ok}</p>}
    </form>
  );
}
