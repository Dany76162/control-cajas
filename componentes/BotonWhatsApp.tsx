'use client';

import { useActionState } from 'react';

type R = { error?: string; wa?: string; enlace?: string } | null;

export function BotonWhatsApp({ accion, usuarioId }: { accion: (prev: R, f: FormData) => Promise<R>; usuarioId: number }) {
  const [estado, formAction, pendiente] = useActionState(accion, null);
  return (
    <form action={formAction} className="form wa">
      <input type="hidden" name="usuario_id" value={usuarioId} />
      {!estado?.wa && <button className="btn sec" disabled={pendiente}>{pendiente ? 'Generando…' : 'Mandar acceso por WhatsApp'}</button>}
      {estado?.error && <p className="err" role="alert">{estado.error}</p>}
      {estado?.wa && (
        <>
          <a className="btn" href={estado.wa} target="_blank" rel="noreferrer">Abrir WhatsApp con el mensaje</a>
          <p className="ayuda">Se abre el chat con el mensaje escrito; solo falta tocar enviar. El enlace vence en 48 horas y sirve una vez: <span className="enlace">{estado.enlace}</span></p>
        </>
      )}
    </form>
  );
}
