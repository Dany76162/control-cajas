'use client';

import { useActionState } from 'react';

type R = { error?: string; wa?: string; gmail?: string; correo?: string; enlace?: string } | null;

// Genera el enlace de descarga del informe y deja listos los mensajes para el contador por WhatsApp y por correo.
export function EnviarInforme({ accion, mes }: { accion: (prev: R, f: FormData) => Promise<R>; mes: string }) {
  const [estado, formAction, pendiente] = useActionState(accion, null);
  return (
    <form action={formAction} className="form wa">
      <input type="hidden" name="mes" value={mes} />
      {!estado?.enlace && <button className="btn" disabled={pendiente}>{pendiente ? 'Preparando…' : 'Preparar envío al contador'}</button>}
      {estado?.error && <p className="err" role="alert">{estado.error}</p>}
      {estado?.enlace && (
        <>
          <div className="en-linea">
            {estado.wa && <a className="btn" href={estado.wa} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>}
            {estado.gmail && <a className="btn" href={estado.gmail} target="_blank" rel="noreferrer">Enviar por Gmail</a>}
            {estado.correo && <a className="btn sec" href={estado.correo}>Otro programa de correo</a>}
          </div>
          <p className="ayuda">Se abre el mensaje ya escrito para el contador; solo falta tocar enviar. Lleva este enlace, que descarga el Excel y vale 30 días: <span className="enlace">{estado.enlace}</span></p>
        </>
      )}
    </form>
  );
}
