'use client';

import { useActionState } from 'react';

type R = { error?: string; wa?: string; enlace?: string } | null;

export function FormEquipo({ accion, sucursalId }: { accion: (prev: R, f: FormData) => Promise<R>; sucursalId: number }) {
  const [estado, formAction, pendiente] = useActionState(accion, null);
  return (
    <form action={formAction} className="form">
      <input type="hidden" name="sucursal_id" value={sucursalId} />
      <label htmlFor={`eq${sucursalId}`}>Habilitar un equipo nuevo
        <input id={`eq${sucursalId}`} name="nombre" placeholder="Ej.: PC caja 1" required minLength={2} />
      </label>
      <button className="btn sec" disabled={pendiente}>{pendiente ? 'Generando…' : 'Generar enlace'}</button>
      {estado?.error && <p className="err" role="alert">{estado.error}</p>}
      {estado?.enlace && (
        <>
          <p className="ayuda">Abrí este enlace en esa computadora y tocá "Habilitar este equipo". Vence en 1 hora y sirve una sola vez:</p>
          <p className="enlace" data-enlace>{estado.enlace}</p>
          <a className="btn sec" href={estado.wa} target="_blank" rel="noreferrer">Mandarlo por WhatsApp</a>
        </>
      )}
    </form>
  );
}
